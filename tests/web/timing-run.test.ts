import { describe, expect, test } from "vitest";

import { SoundEvent, TimingPhase, TimingRow, TimingVerdict } from "../../apps/web/src/enums/index.js";
import type { TimingResult } from "../../apps/web/src/timing-check/measure.js";
import type { RecordFrame, RecordReport } from "../../apps/web/src/timing-check/record.js";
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

/** The element's `readyState` values the record tells apart: it can play on from `HAVE_FUTURE_DATA`. */
const HAVE_METADATA = 1;
const HAVE_CURRENT_DATA = 2;
const HAVE_FUTURE_DATA = 3;
const HAVE_ENOUGH_DATA = 4;

type SoundCall = { call: "play" | "pause" | "position" | "remove-src" | "load"; atMs: number; seconds?: number };

/** A simulated sound element as the run gets it, with every call the run made on it and the address it loads. */
type TestAudio = TimingAudio & {
  url: string;
  sound: SimulatedAudio;
  calls: SoundCall[];
  /** Whether the element is seeking; the test sets it, the simulated element has none. */
  seeking: boolean;
  /** How much of the file the element holds (`HTMLMediaElement.readyState`); the test sets it. */
  readyState: number;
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
    readyState: HAVE_ENOUGH_DATA,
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

/**
 * A run on simulated frames and time; every state it reports is kept with the time it was reported at. The sound
 * elements are `createTestAudio`'s unless a test gives another maker.
 */
function setup(createElement: (url: string, now: () => number) => TestAudio = createTestAudio) {
  let nowMs = 0;
  const now = () => nowMs;
  let frame: { request: number; callback: () => void } | undefined;
  let requests = 0;
  const elements: TestAudio[] = [];
  const states: (TimingState & { atMs: number })[] = [];
  const browser: TimingRunBrowser = {
    createAudio: (url) => {
      const element = createElement(url, now);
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

/**
 * The first sound element's position stands still from the frame at `fromMs` on: after each of `count` frames, 10 ms
 * apart, it moves back by the frame's 10 ms.
 */
const standStill = async (timing: ReturnType<typeof setup>, fromMs: number, count: number) => {
  for (const atMs of Array.from({ length: count }, (_, index) => fromMs + index * FRAME_MS)) {
    await timing.advanceTo(atMs);
    timing.element(0).sound.slip(FRAME_MS);
  }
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
      { call: "play", atMs: NARRATION_STARTS_AT },
      { call: "pause", atMs: PAUSED_AT },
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
    sound.slip(45); // the in-step row: 45 ms behind, within the 50 ms the control leaves alone (FR-032)
    await timing.advanceTo(PAUSED_AT - FRAME_MS);
    inStepAgain();
    await timing.advanceTo(13_000);
    sound.slip(30); // the pause row: the narration moved 30 ms while paused
    await timing.advanceTo(17_000);
    sound.slip(25); // the seek row: 25 ms behind after the first seek
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 20, TimingVerdict.Pass),
      [TimingRow.InStep]: rowOf(TimingRow.InStep, 45, TimingVerdict.Pass),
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
    audio.sound.slip(45); // 45 ms behind while the first seek runs, within the 50 ms the control leaves alone
    await timing.advanceTo(SEEKS_AT[0] + 100);
    audio.seeking = false;
    audio.sound.slip(-25); // 45 − 25 = 20 ms behind once seeking ended
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Seek]).toEqual(rowOf(TimingRow.Seek, 20, TimingVerdict.Pass));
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
    await seekFor100Ms(7_000, 45); // within the 50 ms the control leaves alone (FR-032)
    await timing.advanceTo(PAUSED_AT);

    expect(timing.results()).toEqual({
      [TimingRow.Start]: rowOf(TimingRow.Start, 30, TimingVerdict.Pass),
      [TimingRow.InStep]: rowOf(TimingRow.InStep, 45, TimingVerdict.Pass),
    });
  });

  // T011 (FR-032), Safari's record of 2026-12-07: the narration's position stands still after the start and after each
  // seek without any report of the element, so only the control's comparison at every frame brings the clock to it.
  test("should give a start and a seek row of 50 ms for a narration that stands 100 ms after its start and 180 ms after each seek", async () => {
    const timing = setup();
    timing.start();

    await standStill(timing, NARRATION_STARTS_AT, 11);
    for (const seekAtMs of SEEKS_AT) await standStill(timing, seekAtMs, 18);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Start]).toEqual(rowOf(TimingRow.Start, 50, TimingVerdict.Pass));
    expect(timing.results()[TimingRow.Seek]).toEqual(rowOf(TimingRow.Seek, 50, TimingVerdict.Pass));
  });

  // T012 (FR-024 as changed on 2026-12-07), Safari's record: the narration makes sound again 73 ms after the resume. The
  // pause row measures picture and narration in step after the resume, not the distance from an unbroken continuation.
  test("should give a pause row of 50 ms for a narration that resumes 80 ms late and is followed by the clock", async () => {
    const timing = setup();
    timing.start();

    await standStill(timing, RESUMED_AT, 8);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Pause]).toEqual(rowOf(TimingRow.Pause, 50, TimingVerdict.Pass));
  });

  // The control writes the position of a narration more than 50 ms off before it plays it again, so the resumed frames
  // are in step and only the move while paused gives the row its value.
  test("should give a pause row of 60 ms, a fail, for a narration that moved 60 ms while paused", async () => {
    const timing = setup();
    timing.start();
    const { sound } = timing.element(0);

    await timing.advanceTo(PAUSED_AT + 1_000);
    sound.slip(60); // 60 ms back while paused, between the pause and the resume
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Pause]).toEqual(rowOf(TimingRow.Pause, 60, TimingVerdict.Fail));
  });

  test("should count in the pause row a frame of the resume's last 10 ms, though the narration is in step again at its end", async () => {
    const timing = setup();
    timing.start();
    const { sound } = timing.element(0);

    await timing.advanceTo(RESUMED_AT + 1_480);
    sound.slip(45); // 45 ms behind at the frame 1 490 ms after the resume, within the 50 ms the control leaves alone
    await timing.advanceTo(RESUMED_AT + 1_490);
    sound.slip(-45); // in step again at the resume's last frame, 1 500 ms after it
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(timing.results()[TimingRow.Pause]).toEqual(rowOf(TimingRow.Pause, 45, TimingVerdict.Pass));
  });

  test("should start once when the element says again that it can play", async () => {
    const timing = setup();

    timing.start();
    await timing.advanceTo(500);
    timing.element(0).fire("canplay");
    await timing.advanceTo(NARRATION_STARTS_AT);

    expect(timing.element(0).calls).toEqual([{ call: "play", atMs: NARRATION_STARTS_AT }]);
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
    const callsBeforeContinue = audio.calls.length;
    timing.run.continueAfterRefusal();
    const continuedCalls = audio.calls.slice(callsBeforeContinue);
    await timing.advanceTo(5_500);
    audio.sound.slip(50); // 50 ms behind in the first second after Continue
    await timing.advanceTo(6_010);
    audio.sound.emit(NarrationReportType.TimeUpdate);
    await timing.advanceTo(25_310);

    expect(audio.calls.slice(0, callsBeforeContinue)).toEqual([{ call: "play", atMs: NARRATION_STARTS_AT }]);
    expect(continuedCalls).toEqual([{ call: "play", atMs: 5_000 }]);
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

// Review of the whole branch, RF2 (FR-024): the browser accepts the start and refuses the resume's `play()`; the control
// then pauses the clock, so clock and narration both stand still. The pause row fails as refused, and the run goes on.
describe("createTimingRun, refused resume", () => {
  test("should fail the pause row as refused with the value 0 and run on to the stall step's offer", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(RESUMED_AT - FRAME_MS);
    audio.sound.refusePlay("NotAllowedError");
    await timing.advanceTo(RESUMED_AT + FRAME_MS);
    audio.sound.allowPlay();
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(audio.calls.filter(({ call }) => call === "play")).toEqual([
      { call: "play", atMs: NARRATION_STARTS_AT },
      { call: "play", atMs: RESUMED_AT },
    ]);
    expect(timing.results()[TimingRow.Start]).toEqual(rowOf(TimingRow.Start, 0, TimingVerdict.Pass));
    expect(timing.results()[TimingRow.Pause]).toEqual(rowOf(TimingRow.Pause, 0, TimingVerdict.Fail, true));
    expect([TimingRow.Pause, TimingRow.Seek, TimingRow.Close].map(timing.keptAt)).toEqual([
      SEEKS_AT[0],
      CLOSED_AT,
      MAIN_RUN_ENDS_AT,
    ]);
    expect(timing.phase()).toBe(TimingPhase.StallOffered);
    expect(timing.isFrameRequested()).toBe(false);
    expectReleased(audio);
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

// Spec 005 FR-031, plan "The timing check's record": what the run collects for the record and when it reaches the
// state. The record's shapes are those of tests/web/timing-record.test.ts; here frames and reports are compared as
// whole numbers, [time, story time, element position, seeking] and [time, event, element position, story time before,
// story time after], times as `now()` gives them.
describe("createTimingRun, the record", () => {
  /** How many frames the narration's position stands still at: the start's command and the 140 ms after it. */
  const HELD_FRAME_COUNT = 15;

  /** The record in the latest state; fails when there is none. */
  const recordOf = (timing: ReturnType<typeof setup>) => {
    const record = timing.states.at(-1)?.record;
    if (!record) throw new Error("no record in the state");
    return record;
  };

  /** A part of the record the run reached; fails when it is not there. */
  const reached = <Part>(part: Part | undefined): Part => {
    if (part === undefined) throw new Error("a part of the record is missing");
    return part;
  };

  const framesOf = (frames: RecordFrame[]) =>
    frames.map(({ atMs, storyMs, narrationMs, isSeeking }) => [
      atMs,
      Math.round(storyMs),
      Math.round(narrationMs),
      isSeeking,
    ]);

  const reportsOf = (reports: RecordReport[]) =>
    reports.map(({ atMs, event, narrationMs, storyBeforeMs, storyAfterMs }) => [
      atMs,
      event,
      Math.round(narrationMs),
      Math.round(storyBeforeMs),
      Math.round(storyAfterMs),
    ]);

  /**
   * The main run with a narration whose position stands still for 140 ms after its start (it moves back after every
   * frame by the frame's 10 ms) and that then reports `playing` at 0. One report comes in the lead-in, before the start,
   * and two in the start's first second. The control brings the clock back to the narration at the frames that find the
   * two more than 50 ms apart, 1 070 and 1 130 ms (FR-032).
   */
  async function lateStart() {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);
    await timing.advanceTo(500);
    audio.fire(SoundEvent.Seeking);
    await standStill(timing, NARRATION_STARTS_AT, HELD_FRAME_COUNT);
    audio.fire(SoundEvent.Playing);
    await timing.advanceTo(1_500);
    audio.fire(SoundEvent.Pause);
    audio.fire(SoundEvent.Seeking);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);
    return timing;
  }

  test("should hold the start's reports in the order fired, with the clock before and after the control passed each on", async () => {
    const start = reached(recordOf(await lateStart()).start);

    expect([start.commandAtMs, start.baseMs]).toEqual([NARRATION_STARTS_AT, 0]);
    expect(reportsOf(start.reports)).toEqual([
      [1_140, SoundEvent.Playing, 0, S + 20, S],
      [1_500, SoundEvent.Pause, 360, S + 360, S + 360],
      [1_500, SoundEvent.Seeking, 360, S + 360, S + 360],
    ]);
  });

  test("should show in the start's frames a narration that stands still while the clock runs, in the start row's frames", async () => {
    const timing = await lateStart();
    const start = reached(recordOf(timing).start);

    // The clock runs on from the start until a frame finds it 60 ms ahead, which shows it back at the narration.
    const clockAheadMs = [10, 20, 30, 40, 50, 60, 10, 20, 30, 40, 50, 60, 10, 20];
    expect(framesOf(start.frames.slice(0, 16))).toEqual([
      [1_000, S, 0, false],
      ...clockAheadMs.map((aheadMs, index) => [NARRATION_STARTS_AT + (index + 1) * FRAME_MS, S + aheadMs, 10, false]),
      [1_150, S + 10, 10, false],
    ]);
    // Every frame of the narration's first second, 1 000 to 2 000 ms, as the start row counts them.
    expect(start.frames).toHaveLength(101);
    expect(timing.results()[TimingRow.Start]).toEqual(rowOf(TimingRow.Start, 50, TimingVerdict.Pass));
  });

  test("should mark the frames read while the element was seeking in their seek's frames", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(SEEKS_AT[0]);
    audio.seeking = true;
    await timing.advanceTo(SEEKS_AT[0] + 30);
    audio.seeking = false;
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    const [firstSeek] = recordOf(timing).seeks;
    expect(
      reached(firstSeek)
        .frames.slice(0, 4)
        .map(({ atMs, isSeeking }) => [atMs, isSeeking]),
    ).toEqual([
      [16_510, true],
      [16_520, true],
      [16_530, true],
      [16_540, false],
    ]);
  });

  test("should give each seek its own command time, its target as base, and the reports of its own 1 500 ms only", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(17_500);
    audio.fire(SoundEvent.Seeking);
    await timing.advanceTo(18_500);
    audio.fire(SoundEvent.Seeking);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    const { seeks } = recordOf(timing);
    expect(seeks.map(({ commandAtMs, baseMs }) => [commandAtMs, baseMs])).toEqual([
      [SEEKS_AT[0], 20_020],
      [SEEKS_AT[1], 41_000],
      [SEEKS_AT[2], 7_500],
    ]);
    expect(seeks.map(({ reports }) => reports.map(({ atMs }) => atMs))).toEqual([[17_500], [18_500], []]);
    expect(seeks.map(({ frames }) => [frames[0]?.atMs, frames.length])).toEqual([
      [16_510, 150],
      [18_010, 150],
      [19_510, 150],
    ]);
  });

  test("should say whether the element could play on at each command: yes from HAVE_FUTURE_DATA, no below", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    audio.readyState = HAVE_CURRENT_DATA;
    await timing.advanceTo(NARRATION_STARTS_AT);
    audio.readyState = HAVE_ENOUGH_DATA;
    await timing.advanceTo(SEEKS_AT[0] - FRAME_MS);
    audio.readyState = HAVE_FUTURE_DATA;
    await timing.advanceTo(SEEKS_AT[0]);
    audio.readyState = HAVE_CURRENT_DATA;
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    const { start, resume, seeks } = recordOf(timing);
    expect([start, resume, ...seeks].map((moment) => reached(moment).hasEnoughData)).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  test("should hold the paused time's reports between the run's pause and its play, and the resume from the play on", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(11_500);
    audio.fire(SoundEvent.Seeking); // in step, before the pause
    await timing.advanceTo(PAUSED_AT);
    audio.fire(SoundEvent.Pause);
    await timing.advanceTo(13_000);
    audio.fire(SoundEvent.Seeking);
    await timing.advanceTo(RESUMED_AT);
    audio.fire(SoundEvent.Play);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    const { paused, resume } = recordOf(timing);
    const { reports, ...pausedAt } = reached(paused);
    expect(pausedAt).toEqual({ commandAtMs: PAUSED_AT, pausedAtMs: 11_000, beforeResumeMs: 11_000 });
    expect(reportsOf(reports)).toEqual([
      [PAUSED_AT, SoundEvent.Pause, 11_000, 16_000, 16_000],
      [13_000, SoundEvent.Seeking, 11_000, 16_000, 16_000],
    ]);
    const { commandAtMs, baseMs, frames, pause, isPositionSet } = reached(resume);
    expect({ commandAtMs, baseMs, pause, isPositionSet }).toEqual({
      commandAtMs: RESUMED_AT,
      baseMs: 11_000,
      pause: { pausedAtMs: 11_000, beforeResumeMs: 11_000, afterResumeMs: 12_500, resumedForMs: 1_500 },
      isPositionSet: false,
    });
    expect(reportsOf(reached(resume).reports)).toEqual([[RESUMED_AT, SoundEvent.Play, 11_000, 16_000, 16_000]]);
    expect([framesOf(frames.slice(0, 1)), frames.length]).toEqual([[[15_010, 16_010, 11_010, false]], 150]);
  });

  /**
   * A sound element whose position write acts as a browser's does; this describe's own. The write makes it seek and
   * hold no more than the file's metadata at once, and both are over by the next frame: only a read in the same frame,
   * after the write, sees them.
   */
  function createSeekingTestAudio(url: string, now: () => number): TestAudio {
    const audio = createTestAudio(url, now);
    const position = Object.getOwnPropertyDescriptor(audio, "currentTime");
    let positionWrittenAtMs: number | undefined;
    const isPositionJustWritten = () => positionWrittenAtMs === now();
    return Object.defineProperties(audio, {
      currentTime: {
        get: position?.get,
        set(seconds: number) {
          positionWrittenAtMs = now();
          position?.set?.call(audio, seconds);
        },
      },
      seeking: { get: isPositionJustWritten },
      readyState: { get: () => (isPositionJustWritten() ? HAVE_METADATA : HAVE_ENOUGH_DATA) },
    });
  }

  test("should read whether the element could play on before the control writes its position: yes at each seek and at a resume that sets it", async () => {
    const timing = setup(createSeekingTestAudio);
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(13_000);
    audio.sound.slip(60); // more than 50 ms off the clock at the resume, so the control writes the position there
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(audio.calls.filter(({ call }) => call === "position").map(({ atMs }) => atMs)).toEqual([
      RESUMED_AT,
      ...SEEKS_AT,
    ]);
    const { start, resume, seeks } = recordOf(timing);
    expect([start, resume, ...seeks].map((moment) => reached(moment).hasEnoughData)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  test.each([
    [60, true],
    [40, false],
  ])(
    "should say for an element %s ms off the clock at the resume whether the position was set: %s",
    async (offMs, isPositionSet) => {
      const timing = setup(createSeekingTestAudio);
      timing.start();

      await timing.advanceTo(13_000);
      timing.element(0).sound.slip(offMs); // the element moves back while paused
      await timing.advanceTo(MAIN_RUN_ENDS_AT);

      const isPositionWritten = timing
        .element(0)
        .calls.some(({ call, atMs }) => call === "position" && atMs === RESUMED_AT);
      expect(isPositionWritten).toBe(isPositionSet);
      expect(reached(recordOf(timing).resume).isPositionSet).toBe(isPositionSet);
    },
  );

  test("should put the record into the state with the result that ends the main run, without an extra state", async () => {
    const timing = setup();

    await timing.runMainSteps();
    timing.run.skipStall();

    expect(timing.states.map(({ record }) => record !== undefined)).toEqual([
      false, // loading
      false, // running
      false, // start
      false, // in step
      false, // pause
      false, // seek
      true, // close
      true, // stall offered
      true, // stall skipped
      true, // done
    ]);
    expect(timing.states[6]?.results[TimingRow.Close]).toEqual(rowOf(TimingRow.Close, 0, TimingVerdict.Pass));
  });

  test("should listen to each of the element's seven events twice during the run, next to the control's own listeners", async () => {
    const timing = setup();
    timing.start();
    await timing.advanceTo(5_000);
    const typesDuringRun = timing.element(0).sound.listenerTypes();

    // The record's two for every event, and the control's one for the four reports it passes to the clock.
    expect(
      Object.fromEntries(
        Object.values(SoundEvent).map((event) => [event, typesDuringRun.filter((type) => type === event).length]),
      ),
    ).toEqual({
      [SoundEvent.Play]: 2,
      [SoundEvent.Playing]: 3,
      [SoundEvent.Pause]: 2,
      [SoundEvent.Waiting]: 3,
      [SoundEvent.Seeking]: 2,
      [SoundEvent.Seeked]: 3,
      [SoundEvent.TimeUpdate]: 3,
    });
  });

  test("should read the clock for a report without the control, so a report makes no call on the element", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(1_500);
    audio.sound.pause(); // the element stops by itself while the clock wants the narration; the control plays it at the next read
    const callCount = audio.calls.length;
    audio.fire(SoundEvent.Pause);
    const callsOfReport = audio.calls.slice(callCount);
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    expect(callsOfReport).toEqual([]);
    expect(reached(recordOf(timing).start).reports.map(({ atMs, event }) => [atMs, event])).toEqual([
      [1_500, SoundEvent.Pause],
    ]);
  });

  test("should file no report of the lead-in, the 10 s in step or the close under a moment, and give the start only its first second's", async () => {
    const timing = setup();
    timing.start();
    const audio = timing.element(0);

    await timing.advanceTo(500);
    audio.fire(SoundEvent.Seeking); // the lead-in, before the narration starts
    await timing.advanceTo(1_500);
    audio.fire(SoundEvent.Pause); // the start's first second
    await timing.advanceTo(5_000);
    audio.fire(SoundEvent.Waiting); // the 10 s in step
    await timing.advanceTo(CLOSED_AT + 100);
    audio.fire(SoundEvent.Playing); // after close
    await timing.advanceTo(MAIN_RUN_ENDS_AT);

    const { start, paused, resume, seeks } = recordOf(timing);
    expect(
      [start, paused, resume, ...seeks].map((part) => reached(part).reports.map(({ atMs, event }) => [atMs, event])),
    ).toEqual([[[1_500, SoundEvent.Pause]], [], [], [], [], []]);
  });
});
