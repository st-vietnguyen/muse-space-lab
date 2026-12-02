import { describe, expect, test } from "vitest";

import { TimingPhase, TimingRow, TimingVerdict } from "../../apps/web/src/enums/index.js";
import type { TimingResult } from "../../apps/web/src/timing-check/measure.js";
import {
  createTimingRun,
  type TimingAudio,
  type TimingRunBrowser,
  type TimingState,
} from "../../apps/web/src/timing-check/timing-run.js";
import { NarrationReportType } from "../../packages/story-runtime/src/index.js";
import { createSimulatedAudio, type SimulatedAudio } from "../story-runtime/simulated-audio.js";
import { referenceTiming } from "../story-runtime/stories.js";

// Spec 005 FR-023 to FR-025, plan "The timing check's run": the run's steps, their times and what each row gets, on
// simulated frames and time. The browser's pieces are simulated: the test runs every frame the run requests, one each
// 10 ms, and the sound elements are the simulated element of the narration control's tests, which moves only on that
// time and fires an event only when the test says so. Reference timing: S = 5 000 ms; the run seeks to S − 1 000.

const S = 5_000;
const FRAME_MS = 10;
/** Longer than every position the run asks for. */
const FILE_MS = 55_000;
const PAGE_URL = "https://muse.example/timing-check";
const NARRATION_URL = "/media/narration.mp3";
const UNIQUE_VALUE = "1764633600000";
const SAMPLE = { story: referenceTiming, narrationStartMs: S, narrationUrl: NARRATION_URL };

/** The planned times of the main run when the element can play at 0 and frames come every 10 ms. */
const NARRATION_STARTS_AT = 1_000; // the lead-in of 1 000 ms
const IN_STEP_FROM = 2_000; // after the narration's first second
const PAUSED_AT = 12_000; // after 10 s in step
const RESUMED_AT = 15_000; // after 3 s paused
const SEEKS_AT = [16_500, 18_000, 19_500] as const; // 1 500 ms after the resume, then 1 500 ms each
const CLOSED_AT = 21_000;
const MAIN_RUN_ENDS_AT = 21_300; // silent at close and stays so for 300 ms

type SoundCall = { call: "play" | "pause" | "position" | "remove-src" | "load"; atMs: number; seconds?: number };

/** A simulated sound element as the run gets it, with every call the run made on it and the address it loads. */
type TestAudio = TimingAudio & {
  url: string;
  sound: SimulatedAudio;
  calls: SoundCall[];
  /** Whether the element is seeking; the test sets it, the simulated element has none. */
  seeking: boolean;
  /** Fires an event the simulated element does not know (`canplay`, `error`). */
  fire(type: string): void;
};

function createTestAudio(url: string, now: () => number): TestAudio {
  const sound = createSimulatedAudio(now, FILE_MS);
  const calls: SoundCall[] = [];
  const listeners = new Map<string, Set<() => void>>();
  const note = (call: SoundCall["call"], seconds?: number) =>
    calls.push(seconds === undefined ? { call, atMs: now() } : { call, atMs: now(), seconds });
  return {
    url,
    sound,
    calls,
    get currentTime() {
      return sound.currentTime;
    },
    set currentTime(seconds: number) {
      note("position", seconds);
      sound.currentTime = seconds;
    },
    get paused() {
      return sound.paused;
    },
    get ended() {
      return sound.ended;
    },
    seeking: false,
    play() {
      note("play");
      return sound.play();
    },
    pause() {
      note("pause");
      sound.pause();
    },
    addEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
      sound.addEventListener(type, listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
      sound.removeEventListener(type, listener);
    },
    removeAttribute(name) {
      if (name === "src") note("remove-src");
    },
    load() {
      note("load");
    },
    fire(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
  };
}

/** A run on simulated frames and time; every state it reports is kept with the time it was reported at. */
function setup() {
  let nowMs = 0;
  const now = () => nowMs;
  let frame: { request: number; callback: () => void } | undefined;
  let requests = 0;
  const elements: TestAudio[] = [];
  const states: (TimingState & { atMs: number })[] = [];
  const browser: TimingRunBrowser = {
    createAudio: (url) => {
      const element = createTestAudio(url, now);
      elements.push(element);
      return element;
    },
    requestFrame: (callback) => {
      requests += 1;
      frame = { request: requests, callback };
      return requests;
    },
    cancelFrame: (request) => {
      if (frame?.request === request) frame = undefined;
    },
    now,
    pageUrl: PAGE_URL,
    uniqueValue: () => UNIQUE_VALUE,
  };
  const run = createTimingRun({ sample: SAMPLE, browser, onChange: (state) => states.push({ ...state, atMs: now() }) });

  /** Lets time pass up to `toMs`, running the frame the run requested every 10 ms, and what each frame left to do. */
  const advanceTo = async (toMs: number) => {
    while (nowMs < toMs) {
      nowMs = Math.min(nowMs + FRAME_MS, toMs);
      const due = frame;
      frame = undefined;
      due?.callback();
      await Promise.resolve();
    }
  };
  /** Lets `ms` pass without a frame: what the test does next happens between two frames. */
  const passTime = (ms: number) => {
    nowMs += ms;
  };
  const element = (index: number): TestAudio => {
    const found = elements[index];
    if (!found) throw new Error(`no sound element ${index}`);
    return found;
  };
  const last = () => states.at(-1);
  /** When the row first had a result. */
  const keptAt = (row: TimingRow) => states.find(({ results }) => results[row] !== undefined)?.atMs;

  /** Starts the run and lets the element say it can play at 0. */
  const start = () => {
    run.start();
    element(0).fire("canplay");
  };
  /** Starts the run and lets the main run end; the narration plays undisturbed. */
  const runMainSteps = async () => {
    start();
    await advanceTo(MAIN_RUN_ENDS_AT);
  };

  return {
    run,
    elements,
    states,
    element,
    advanceTo,
    passTime,
    start,
    runMainSteps,
    keptAt,
    phase: () => last()?.phase,
    results: () => last()?.results ?? {},
    isFrameRequested: () => frame !== undefined,
  };
}

const rowOf = (row: TimingRow, valueMs: number | undefined, verdict: TimingVerdict, isRefused = false) => {
  const limitsMs = {
    [TimingRow.Start]: 100,
    [TimingRow.InStep]: 100,
    [TimingRow.Pause]: 50,
    [TimingRow.Seek]: 100,
    [TimingRow.Close]: 200,
    [TimingRow.Stall]: 100,
  };
  return { row, valueMs, limitMs: limitsMs[row], verdict, isRefused } satisfies TimingResult;
};

/** The element let go: no sound, no listener of the run, its file given up. */
const expectReleased = (audio: TestAudio) => {
  expect(audio.paused).toBe(true);
  expect(audio.sound.listenerTypes()).toEqual([]);
  expect(audio.calls.slice(-2).map(({ call }) => call)).toEqual(["remove-src", "load"]);
};

describe("createTimingRun, main run", () => {
  test("should load the narration's file and wait for it to be able to play", async () => {
    const timing = setup();

    timing.run.start();
    await timing.advanceTo(500);

    expect(timing.elements.map(({ url }) => url)).toEqual([NARRATION_URL]);
    expect(timing.phase()).toBe(TimingPhase.Loading);
    expect(timing.isFrameRequested()).toBe(false);
    expect(timing.element(0).calls).toEqual([]);
  });

  test("should run its steps at their planned times: lead-in, first second, 10 s in step, pause 3 s and 1.5 s, three seeks of 1.5 s, close", async () => {
    const timing = setup();

    await timing.runMainSteps();

    expect(timing.element(0).calls).toEqual([
      { call: "position", atMs: NARRATION_STARTS_AT, seconds: 0 },
      { call: "play", atMs: NARRATION_STARTS_AT },
      { call: "pause", atMs: PAUSED_AT },
      { call: "position", atMs: RESUMED_AT, seconds: (PAUSED_AT - NARRATION_STARTS_AT) / 1_000 },
      { call: "play", atMs: RESUMED_AT },
      { call: "position", atMs: SEEKS_AT[0], seconds: 20.02 },
      { call: "position", atMs: SEEKS_AT[1], seconds: 41 },
      { call: "position", atMs: SEEKS_AT[2], seconds: 7.5 },
      { call: "pause", atMs: CLOSED_AT },
      { call: "remove-src", atMs: CLOSED_AT },
      { call: "load", atMs: CLOSED_AT },
    ]);
    expect(
      [TimingRow.Start, TimingRow.InStep, TimingRow.Pause, TimingRow.Seek, TimingRow.Close].map(timing.keptAt),
    ).toEqual([IN_STEP_FROM, PAUSED_AT, SEEKS_AT[0], CLOSED_AT, MAIN_RUN_ENDS_AT]);
  });

  test("should end the main run by offering the stall step, with no frame requested and the narration let go", async () => {
    const timing = setup();

    await timing.runMainSteps();

    expect(timing.states.map(({ phase }) => phase).filter((phase, index, all) => phase !== all[index - 1])).toEqual([
      TimingPhase.Loading,
      TimingPhase.Running,
      TimingPhase.StallOffered,
    ]);
    expect(timing.keptAt(TimingRow.Stall)).toBeUndefined();
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(0));
  });

  test("should give each row what measure.ts makes of the readings of its step", async () => {
    const timing = setup();
    timing.start();
    const { sound } = timing.element(0);
    /** The element reports its position, so the clock takes it and the two are in step again. */
    const inStepAgain = () => sound.emit(NarrationReportType.TimeUpdate);

    await timing.advanceTo(1_500);
    sound.slip(20); // the start row: 20 ms behind in the narration's first second
    await timing.advanceTo(IN_STEP_FROM);
    inStepAgain();
    await timing.advanceTo(7_000);
    sound.slip(120); // the in-step row: 120 ms behind
    await timing.advanceTo(PAUSED_AT - FRAME_MS);
    inStepAgain();
    await timing.advanceTo(13_000);
    sound.slip(30); // the pause row: the narration moved 30 ms while paused
    await timing.advanceTo(17_000);
    sound.slip(25); // the seek row: 25 ms behind after the first seek
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 20, TimingVerdict.Pass),
      [TimingRow.InStep]: rowOf(TimingRow.InStep, 120, TimingVerdict.Fail),
      [TimingRow.Pause]: rowOf(TimingRow.Pause, 30, TimingVerdict.Pass),
      [TimingRow.Seek]: rowOf(TimingRow.Seek, 25, TimingVerdict.Pass),
      [TimingRow.Close]: rowOf(TimingRow.Close, 0, TimingVerdict.Pass),
    });
  });

  test("should leave the frames taken while the narration seeks out of the seek row", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(SEEKS_AT[0]);
    audio.seeking = true;
    audio.sound.slip(300); // 300 ms behind while the first seek runs
    await timing.advanceTo(SEEKS_AT[0] + 100);
    audio.seeking = false;
    audio.sound.slip(-260); // 300 − 260 = 40 ms behind once seeking ended
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Seek]).toEqual(rowOf(TimingRow.Seek, 40, TimingVerdict.Pass));
  });

  test("should count the frames taken while the narration seeks in the start and the in-step row", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);
    /** The element seeks for 100 ms from `fromMs`, `behindMs` behind, and is in step again after. */
    const seekFor100Ms = async (fromMs: number, behindMs: number) => {
      await timing.advanceTo(fromMs);
      audio.seeking = true;
      audio.sound.slip(behindMs);
      await timing.advanceTo(fromMs + 100);
      audio.sound.slip(-behindMs);
      audio.seeking = false;
    };

    await seekFor100Ms(1_500, 30);
    await seekFor100Ms(7_000, 120);
    await timing.advanceTo(PAUSED_AT);

    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 30, TimingVerdict.Pass),
      [TimingRow.InStep]: rowOf(TimingRow.InStep, 120, TimingVerdict.Fail),
    });
  });

  test("should start once when the element says again that it can play", async () => {
    const timing = setup();

    timing.start();
    await timing.advanceTo(500);
    timing.element(0).fire("canplay");
    await timing.advanceTo(NARRATION_STARTS_AT);

    expect(timing.element(0).calls).toEqual([
      { call: "position", atMs: NARRATION_STARTS_AT, seconds: 0 },
      { call: "play", atMs: NARRATION_STARTS_AT },
    ]);
  });

  test("should give a close that is still not silent after 1 000 ms a fail without a value", async () => {
    const timing = setup();

    timing.start();
    await timing.advanceTo(CLOSED_AT);
    void timing.element(0).sound.play(); // the narration sounds on after close
    await timing.advanceTo(CLOSED_AT + 990);

    expect(timing.keptAt(TimingRow.Close)).toBeUndefined();
    await timing.advanceTo(CLOSED_AT + 1_000);
    expect(timing.results()[TimingRow.Close]).toEqual(rowOf(TimingRow.Close, undefined, TimingVerdict.Fail));
    expect(timing.keptAt(TimingRow.Close)).toBe(CLOSED_AT + 1_000);
    expect(timing.phase()).toBe(TimingPhase.StallOffered);
  });
});

describe("createTimingRun, refused start", () => {
  /** The browser refuses the first `play()`, at the narration's start. */
  async function refusedRun() {
    const timing = setup();
    timing.run.start();
    timing.element(0).sound.refusePlay("NotAllowedError");
    timing.element(0).fire("canplay");
    await timing.advanceTo(NARRATION_STARTS_AT + FRAME_MS);
    return timing;
  }

  test("should fail the start row as refused and hold the run with no frame requested", async () => {
    const timing = await refusedRun();

    expect(timing.phase()).toBe(TimingPhase.Refused);
    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 0, TimingVerdict.Fail, true),
    });
    expect(timing.isFrameRequested()).toBe(false);
  });

  test("should make no call on the narration while it waits for Continue", async () => {
    const timing = await refusedRun();
    const callCount = timing.element(0).calls.length;

    await timing.advanceTo(5_000);

    expect(timing.element(0).calls).toHaveLength(callCount);
    expect(timing.phase()).toBe(TimingPhase.Refused);
  });

  test("should play on Continue from where it stood, measure the first second into the failed start row, then go on", async () => {
    const timing = await refusedRun();
    const audio = timing.element(0);
    await timing.advanceTo(5_000);

    audio.sound.allowPlay();
    timing.run.continueAfterRefusal();
    const continuedCalls = audio.calls.slice(2);
    await timing.advanceTo(5_500);
    audio.sound.slip(50); // 50 ms behind in the first second after Continue
    await timing.advanceTo(6_010);
    audio.sound.emit(NarrationReportType.TimeUpdate);
    await timing.advanceTo(25_310);

    expect(continuedCalls).toEqual([
      { call: "position", atMs: 5_000, seconds: 0 },
      { call: "play", atMs: 5_000 },
    ]);
    expect(timing.keptAt(TimingRow.InStep)).toBe(16_010);
    expect(audio.calls.find(({ call, atMs }) => call === "pause" && atMs > 5_000)?.atMs).toBe(16_010);
    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 50, TimingVerdict.Fail, true),
      [TimingRow.InStep]: rowOf(TimingRow.InStep, 0, TimingVerdict.Pass),
      [TimingRow.Pause]: rowOf(TimingRow.Pause, 0, TimingVerdict.Pass),
      [TimingRow.Seek]: rowOf(TimingRow.Seek, 0, TimingVerdict.Pass),
      [TimingRow.Close]: rowOf(TimingRow.Close, 0, TimingVerdict.Pass),
    });
    expect(timing.phase()).toBe(TimingPhase.StallOffered);
  });
});

describe("createTimingRun, a sound element that fails", () => {
  test("should stop the main run on the element's error, request no frame and give the file up", async () => {
    const timing = setup();
    timing.start();
    await timing.advanceTo(5_000);
    const resultsBefore = timing.results();

    timing.element(0).fire("error");
    await timing.advanceTo(8_000);

    expect(timing.phase()).toBe(TimingPhase.RunFailed);
    expect(timing.results()).toEqual(resultsBefore);
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(0));
  });

  test("should stop the stall step on the element's error, request no frame, give the file up and leave the stall row empty", async () => {
    const timing = setup();
    await timing.runMainSteps();
    timing.run.measureStall();
    await timing.advanceTo(MAIN_RUN_ENDS_AT + 2_000);

    timing.element(1).fire("error");
    await timing.advanceTo(MAIN_RUN_ENDS_AT + 4_000);

    expect(timing.phase()).toBe(TimingPhase.RunFailed);
    expect(timing.results()[TimingRow.Stall]).toBeUndefined();
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(1));
  });
});

describe("createTimingRun, stall step", () => {
  /** The main run, then the stall step started at 22 000 ms; returns the stall step's simulated element. */
  async function stallStep() {
    const timing = setup();
    await timing.runMainSteps();
    await timing.advanceTo(22_000);
    timing.run.measureStall();
    return { timing, sound: timing.element(1).sound };
  }

  test("should load the file afresh, at its address with a stall query of a value never used, and play it from S", async () => {
    const { timing } = await stallStep();

    expect(timing.element(1).url).toBe(`https://muse.example/media/narration.mp3?stall=${UNIQUE_VALUE}`);
    expect(timing.element(1).calls.slice(-2)).toEqual([
      { call: "position", atMs: 22_000, seconds: 0 },
      { call: "play", atMs: 22_000 },
    ]);
    expect(timing.phase()).toBe(TimingPhase.Stalling);
    expect(timing.isFrameRequested()).toBe(true);
  });

  test("should not count a wait before the narration first played", async () => {
    const { timing, sound } = await stallStep();

    sound.stall(); // the file has not loaded yet
    await timing.advanceTo(22_500);
    sound.slip(-200); // the story time moves 200 ms over the wait
    sound.resume(); // the first `playing`
    await timing.advanceTo(25_000);
    timing.run.endStall();

    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, undefined, TimingVerdict.NotMeasured));
  });

  test("should measure a wait from the last frame before it to the first frame after the narration played again", async () => {
    const { timing, sound } = await stallStep();
    sound.emit(NarrationReportType.Playing);
    await timing.advanceTo(24_000); // the last frame before the wait

    timing.passTime(5);
    sound.stall(); // between two frames, 5 ms after the last one
    await timing.advanceTo(25_000);
    sound.slip(-70); // the data arrives 70 ms further on
    sound.resume();
    await timing.advanceTo(26_000);
    timing.run.endStall();

    // 5 ms from the last frame to `waiting`, 70 ms from the jump and 10 ms to the frame after `playing`: 5 + 70 + 10.
    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, 85, TimingVerdict.Pass));
  });

  test("should count the largest of two waits in one step", async () => {
    const { timing, sound } = await stallStep();
    sound.emit(NarrationReportType.Playing);
    await timing.advanceTo(24_000);

    sound.stall();
    await timing.advanceTo(25_000);
    sound.slip(-150);
    sound.resume();
    await timing.advanceTo(27_000);
    sound.stall();
    await timing.advanceTo(28_000);
    sound.slip(-30);
    sound.resume();
    await timing.advanceTo(29_000);
    timing.run.endStall();

    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, 160, TimingVerdict.Fail));
  });

  test("should keep a wait open when the narration waits again in the frame it played again", async () => {
    const { timing, sound } = await stallStep();
    sound.emit(NarrationReportType.Playing);
    await timing.advanceTo(24_000); // the last frame before the wait

    timing.passTime(5);
    sound.stall(); // 5 ms after that frame; the frames in the wait read the story time it stands still at
    await timing.advanceTo(24_500);
    sound.resume();
    sound.stall(); // before the next frame
    await timing.advanceTo(25_000);
    sound.slip(-80);
    sound.resume();
    await timing.advanceTo(26_000);
    timing.run.endStall();

    // One wait, from the frame at 24 000 ms: 5 ms to the first `waiting`, 80 ms from the jump and 10 ms to the frame
    // after `playing`: 5 + 80 + 10. Taken from the last frame before the second `waiting`, it would be 90.
    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, 95, TimingVerdict.Pass));
  });

  test("should end by itself 60 s after it began, with no frame requested and the file given up", async () => {
    const { timing, sound } = await stallStep();
    sound.emit(NarrationReportType.Playing);

    await timing.advanceTo(22_000 + 59_990);
    expect(timing.phase()).toBe(TimingPhase.Stalling);
    await timing.advanceTo(22_000 + 60_000);

    expect(timing.phase()).toBe(TimingPhase.Done);
    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, undefined, TimingVerdict.NotMeasured));
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(1));
  });

  test("should end on End, with no frame requested and the file given up", async () => {
    const { timing, sound } = await stallStep();
    sound.emit(NarrationReportType.Playing);
    await timing.advanceTo(25_000);

    timing.run.endStall();

    expect(timing.phase()).toBe(TimingPhase.Done);
    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, undefined, TimingVerdict.NotMeasured));
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(1));
  });

  test("should leave the stall row not measured on Skip, without loading the file again", async () => {
    const timing = setup();
    await timing.runMainSteps();

    timing.run.skipStall();

    expect(timing.phase()).toBe(TimingPhase.Done);
    expect(timing.results()[TimingRow.Stall]).toEqual(rowOf(TimingRow.Stall, undefined, TimingVerdict.NotMeasured));
    expect(timing.elements).toHaveLength(1);
    expect(timing.isFrameRequested()).toBe(false);
  });
});

describe("createTimingRun, dispose", () => {
  test("should stop in the middle of the main run: no frame, the narration silent, its file given up, no later change", async () => {
    const timing = setup();
    timing.start();
    await timing.advanceTo(5_000);
    const stateCount = timing.states.length;

    timing.run.dispose();
    timing.element(0).fire("canplay");
    timing.element(0).fire("error");
    await timing.advanceTo(30_000);

    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(0));
    expect(timing.states).toHaveLength(stateCount);
  });

  test("should stop in the middle of the stall step: no frame, the narration silent, its file given up, no later change", async () => {
    const timing = setup();
    await timing.runMainSteps();
    timing.run.measureStall();
    timing.element(1).sound.emit(NarrationReportType.Playing);
    await timing.advanceTo(25_000);
    const stateCount = timing.states.length;

    timing.run.dispose();
    timing.element(1).sound.stall();
    timing.element(1).fire("error");
    await timing.advanceTo(90_000);

    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(timing.element(1));
    expect(timing.states).toHaveLength(stateCount);
  });

  test("should make no call on the narration it let go at close when disposed with the stall step offered", async () => {
    const timing = setup();
    await timing.runMainSteps();
    const callCount = timing.element(0).calls.length;
    const stateCount = timing.states.length;

    timing.run.dispose();

    expect(timing.element(0).calls).toHaveLength(callCount);
    expect(timing.elements).toHaveLength(1);
    expect(timing.isFrameRequested()).toBe(false);
    expect(timing.states).toHaveLength(stateCount);
  });

  test("should do nothing before the run started", () => {
    const timing = setup();

    timing.run.dispose();

    expect(timing.elements).toEqual([]);
    expect(timing.states).toEqual([]);
    expect(timing.isFrameRequested()).toBe(false);
  });
});
