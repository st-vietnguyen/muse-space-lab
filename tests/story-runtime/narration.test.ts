import { afterEach, describe, expect, test, vi } from "vitest";

import { createStoryClock, type NarrationReport, NarrationReportType } from "../../packages/story-runtime/src/index.js";
import { parseStory } from "../../packages/story-schema/src/story.js";
import reference from "../fixtures/stories/the-chair-by-the-window.json" with { type: "json" };
import { createSimulatedNarration } from "./simulated-narration.js";
import { narrationFromZero, narrationToEnd, referenceTiming, withoutNarration } from "./stories.js";

// Spec 003b US1, US2 / FR-001 to FR-010: the clock follows the narration's reports.
// Time is a variable the test sets; no test waits. Reference timing: scenes 15 s + 25 s + 25 s = 65 000 ms,
// narration from S = 5 000 ms lasting D = 55 000 ms (span 5 000 to 60 000 ms).
const S = 5_000;
const D = 55_000;

function setup(story = referenceTiming) {
  let source = 0;
  const clock = createStoryClock(story, () => source);
  const finished = vi.fn();
  clock.onFinished(finished);
  return {
    clock,
    finished,
    now: () => source,
    advance: (ms: number) => {
      source += ms;
    },
  };
}

// A clock played and moved on to `timeMs`; no report has been sent yet.
function playingAt(timeMs: number, story = referenceTiming) {
  const t = setup(story);
  t.clock.play();
  t.advance(timeMs);
  return t;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the lead-in", () => {
  test("should run on the time source alone: 4 999 ms after play the time is 4 999", () => {
    const { clock, advance } = setup();
    clock.play();
    advance(4_999);
    expect(clock.read().timeMs).toBe(4_999);
  });

  test.each<[string, NarrationReport]>([
    ["started playing", { type: NarrationReportType.Playing, positionMs: 0 }],
    ["finished seeking", { type: NarrationReportType.Seeked, positionMs: 0 }],
    ["position update", { type: NarrationReportType.TimeUpdate, positionMs: 1_234 }],
    ["waiting for data", { type: NarrationReportType.Waiting }],
  ])("should ignore a %s report before 5 000 ms and keep advancing", (_name, report) => {
    const { clock, advance } = setup();
    clock.play();
    advance(4_999);
    clock.report(report);
    expect(clock.read()).toMatchObject({ timeMs: 4_999, status: "playing" });
    advance(1);
    expect(clock.read()).toMatchObject({ timeMs: 5_000, status: "playing" });
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 6_000, status: "playing" });
  });
});

describe("re-anchoring on a report", () => {
  test("should set the time to 5 000 when the narration reports it started playing at 0 and clock at 5 080", () => {
    const { clock, advance } = setup();
    clock.play();
    advance(5_080);
    clock.report({ type: NarrationReportType.Playing, positionMs: 0 });
    expect(clock.read().timeMs).toBe(5_000);
    advance(250);
    expect(clock.read().timeMs).toBe(5_250);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 250 });
    const reading = clock.read();
    expect(reading.timeMs).toBe(5_250);
    expect(reading.status).toBe("playing");
    expect(reading.narrationMs).toBe(250);
  });

  test.each([
    ["101 ms ahead", 101],
    ["5 000 ms ahead", 5_000],
    ["101 ms behind", -101],
    ["100 ms ahead", 100],
    ["30 ms ahead", 30],
  ])("should set the time to exactly 5 000 + P after a position update when the clock is %s", (_name, ahead) => {
    const { clock, advance } = playingAt(20_000);
    const narrationMs = 15_000 - ahead;
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: narrationMs });
    expect(clock.read().timeMs).toBe(5_000 + narrationMs);
    advance(10);
    expect(clock.read().timeMs).toBe(5_010 + narrationMs);
  });
});

describe("pause", () => {
  test.each<NarrationReport["type"]>([
    NarrationReportType.Playing,
    NarrationReportType.Seeked,
    NarrationReportType.TimeUpdate,
  ])("should take 5 000 + P and stay paused on a %s report while paused inside the span", (type) => {
    const { clock, advance } = playingAt(20_000);
    clock.pause();
    advance(3_000);
    clock.report({ type, positionMs: 12_345 } as NarrationReport);
    expect(clock.read()).toMatchObject({ timeMs: 17_345, status: "paused" });
    advance(3_000);
    expect(clock.read()).toMatchObject({ timeMs: 17_345, status: "paused" });
  });

  test("should stay paused on a started-playing report when paused and waiting, and play to playing, not buffering", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.pause();
    clock.report({ type: NarrationReportType.Playing, positionMs: 15_000 });
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "paused" });
    clock.play();
    expect(clock.read().status).toBe("playing");
    advance(500);
    expect(clock.read().timeMs).toBe(20_500);
  });

  test("should move the time by 0 ms (limit 50) after a 10-minute pause of clock and narration together", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 15_000 });
    clock.pause();
    advance(600_000);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 15_000 });
    clock.play();
    clock.report({ type: NarrationReportType.Playing, positionMs: 15_000 });
    const moved = Math.abs(clock.read().timeMs - 20_000);
    expect(moved).toBeLessThanOrEqual(50);
    expect(moved).toBe(0);
    expect(clock.read().status).toBe("playing");
  });
});

describe("buffering", () => {
  test("should stop the time and show buffering on waiting, then continue from the stopped time on started playing", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    advance(3_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "buffering" });
    clock.report({ type: NarrationReportType.Playing, positionMs: 15_000 });
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "playing" });
    advance(100);
    expect(clock.read().timeMs).toBe(20_100);
  });

  test.each<NarrationReport["type"]>([NarrationReportType.Seeked, NarrationReportType.TimeUpdate])(
    "should move the time on a %s report while buffering and keep it stopped",
    (type) => {
      const { clock, advance } = playingAt(20_000);
      clock.report({ type: NarrationReportType.Waiting });
      clock.report({ type, positionMs: 16_000 } as NarrationReport);
      advance(2_000);
      expect(clock.read()).toMatchObject({ timeMs: 21_000, status: "buffering" });
    },
  );

  test("should be paused when paused while buffering, and buffering again when played, until started playing", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.pause();
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "paused" });
    clock.play();
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "buffering" });
    clock.report({ type: NarrationReportType.Playing, positionMs: 15_000 });
    expect(clock.read().status).toBe("playing");
  });

  test("should stay stopped on a seek inside the span while buffering", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.seek(30_000);
    advance(2_000);
    expect(clock.read()).toMatchObject({ timeMs: 30_000, status: "buffering", narrationMs: 25_000 });
  });

  test("should run again after a seek to the lead-in while buffering", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.seek(2_000);
    advance(500);
    expect(clock.read()).toMatchObject({ timeMs: 2_500, status: "playing" });
    advance(4_500);
    expect(clock.read()).toMatchObject({ timeMs: 7_000, status: "playing" });
  });

  test("should run again after a seek past the span to 62 000 while buffering", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.seek(62_000);
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 63_000, status: "playing" });
  });

  test("should run again after a restart (narration from 5 000) while buffering", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.restart();
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 1_000, status: "playing" });
    advance(5_000);
    expect(clock.read()).toMatchObject({ timeMs: 6_000, status: "playing" });
  });

  test("should finish once on a seek to 65 000 while buffering", () => {
    const { clock, finished } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.seek(65_000);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finished).toHaveBeenCalledTimes(1);
  });

  test("should run again from 60 000 on a position report at D while buffering", () => {
    const { clock, advance, finished } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: D });
    expect(clock.read()).toMatchObject({ timeMs: 60_000, status: "playing" });
    advance(1_000);
    expect(clock.read().timeMs).toBe(61_000);
    expect(finished).not.toHaveBeenCalled();
  });

  test("should become buffering when played after a waiting report received while paused", () => {
    const { clock, advance } = playingAt(20_000);
    clock.pause();
    clock.report({ type: NarrationReportType.Waiting });
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "paused" });
    clock.play();
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "buffering" });
  });

  test.each<[string, boolean]>([
    ["playing", false],
    ["buffering", true],
  ])(
    "should finish once at 65 000 on a position report at D when the narration ends with the story, %s",
    (_n, stall) => {
      const { clock, finished } = playingAt(30_000, narrationToEnd);
      if (stall) clock.report({ type: NarrationReportType.Waiting });
      clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 60_000 });
      expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
      expect(finished).toHaveBeenCalledTimes(1);
    },
  );

  test("should be at time 0 and still buffering after a restart while buffering when the narration starts at 0", () => {
    const { clock, advance } = playingAt(10_000, narrationFromZero);
    clock.report({ type: NarrationReportType.Waiting });
    clock.restart();
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 0, status: "buffering" });
    clock.report({ type: NarrationReportType.Playing, positionMs: 0 });
    expect(clock.read().status).toBe("playing");
    advance(1_000);
    expect(clock.read().timeMs).toBe(1_000);
  });
});

describe("the limits of a report", () => {
  test("should limit a position of -5 to 5 000", () => {
    const { clock } = playingAt(20_000);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: -5 });
    expect(clock.read().timeMs).toBe(5_000);
  });

  test("should limit a position of -Infinity to 5 000", () => {
    const { clock } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Seeked, positionMs: Number.NEGATIVE_INFINITY });
    expect(clock.read().timeMs).toBe(5_000);
  });

  test.each([D + 1_000, Number.POSITIVE_INFINITY])(
    "should limit a position of %s to 60 000, after which the clock runs alone",
    (positionMs) => {
      const { clock, advance, finished } = playingAt(20_000);
      clock.report({ type: NarrationReportType.TimeUpdate, positionMs });
      expect(clock.read().timeMs).toBe(60_000);
      advance(2_000);
      expect(clock.read()).toMatchObject({ timeMs: 62_000, status: "playing" });
      advance(3_000);
      expect(clock.read().status).toBe("finished");
      expect(finished).toHaveBeenCalledTimes(1);
    },
  );

  test.each<NarrationReport["type"]>([
    NarrationReportType.Playing,
    NarrationReportType.Seeked,
    NarrationReportType.TimeUpdate,
  ])("should ignore a %s report whose position is not a number", (type) => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type, positionMs: Number.NaN } as NarrationReport);
    advance(100);
    expect(clock.read()).toMatchObject({ timeMs: 20_100, status: "playing" });
  });

  test("should not end buffering on a started-playing report whose position is not a number", () => {
    const { clock, advance } = playingAt(20_000);
    clock.report({ type: NarrationReportType.Waiting });
    clock.report({ type: NarrationReportType.Playing, positionMs: Number.NaN });
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 20_000, status: "buffering" });
  });
});

describe("the reading", () => {
  test("should give the expected narration position: none at 4 999, 0 at 5 000, 25 000 at 30 000, none at 60 000", () => {
    const { clock, advance } = setup();
    clock.play();
    advance(4_999);
    expect(clock.read()).not.toHaveProperty("narrationMs");
    advance(1);
    expect(clock.read().narrationMs).toBe(0);
    advance(25_000);
    expect(clock.read().narrationMs).toBe(25_000);
    advance(30_000);
    expect(clock.read().timeMs).toBe(60_000);
    expect(clock.read()).not.toHaveProperty("narrationMs");
  });

  test("should have no expected narration position for a story without narration", () => {
    const { clock, advance } = setup(withoutNarration);
    clock.play();
    advance(30_000);
    expect(clock.read()).not.toHaveProperty("narrationMs");
  });

  test("should give exactly the fields of spec 003 for a story without narration", () => {
    const { clock, advance } = setup(withoutNarration);
    clock.play();
    advance(27_500);
    expect(clock.read()).toEqual({
      timeMs: 27_500,
      sceneIndex: 1,
      sceneId: "memory",
      sceneProgress: 0.5,
      storyProgress: 27_500 / 65_000,
      status: "playing",
    });
  });
});

describe("a seek", () => {
  test.each([0, 40])(
    "should leave clock and narration within 100 ms (here 0) when the narration seeks %s ms off the expected position",
    (offBy) => {
      const { clock, advance, now } = setup();
      const narration = createSimulatedNarration(clock, now, D);
      clock.play();
      advance(5_000);
      narration.start();
      advance(5_000);
      clock.seek(30_000);
      const expected = clock.read().narrationMs;
      expect(expected).toBe(25_000);
      narration.seekTo(expected as number, offBy);
      expect(Math.abs(clock.read().timeMs - S - narration.position())).toBeLessThanOrEqual(100);
      expect(clock.read().timeMs).toBe(30_000 + offBy);
      expect(Math.abs(clock.read().timeMs - S - narration.position())).toBe(0);
      advance(1_000);
      expect(clock.read().timeMs).toBe(31_000 + offBy);
      expect(Math.abs(clock.read().timeMs - S - narration.position())).toBe(0);
    },
  );
});

describe("outside the span", () => {
  test("should change nothing on reports after 60 000 and finish at 65 000 on the time source", () => {
    const { clock, advance, finished } = playingAt(61_000);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 10_000 });
    clock.report({ type: NarrationReportType.Playing, positionMs: 10_000 });
    clock.report({ type: NarrationReportType.Seeked, positionMs: 10_000 });
    clock.report({ type: NarrationReportType.Waiting });
    expect(clock.read()).toMatchObject({ timeMs: 61_000, status: "playing" });
    advance(3_999);
    expect(clock.read().timeMs).toBe(64_999);
    expect(finished).not.toHaveBeenCalled();
    advance(1);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finished).toHaveBeenCalledTimes(1);
  });

  test("should ignore a finished-seeking report at 0 that arrives after a seek back into the lead-in", () => {
    const { clock } = playingAt(30_000);
    clock.seek(1_000);
    clock.report({ type: NarrationReportType.Seeked, positionMs: 0 });
    expect(clock.read()).toMatchObject({ timeMs: 1_000, status: "playing" });
  });

  test.each<NarrationReport>([
    { type: NarrationReportType.Playing, positionMs: 1_000 },
    { type: NarrationReportType.Seeked, positionMs: 1_000 },
    { type: NarrationReportType.TimeUpdate, positionMs: 1_000 },
    { type: NarrationReportType.Waiting },
  ])("should ignore a $type report on a finished clock and not call the listener again", (report) => {
    const { clock, advance, finished } = playingAt(64_000);
    advance(1_000);
    expect(clock.read().status).toBe("finished");
    clock.report(report);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finished).toHaveBeenCalledTimes(1);
  });

  test.each<NarrationReport>([
    { type: NarrationReportType.Playing, positionMs: 1_000 },
    { type: NarrationReportType.Seeked, positionMs: 1_000 },
    { type: NarrationReportType.TimeUpdate, positionMs: 1_000 },
    { type: NarrationReportType.Waiting },
  ])("should ignore a $type report for a story without narration", (report) => {
    const { clock, advance } = playingAt(20_000, withoutNarration);
    clock.report(report);
    advance(1_000);
    expect(clock.read()).toMatchObject({ timeMs: 21_000, status: "playing" });
  });

  test("should count a report at time 0 when the narration starts at 0", () => {
    const { clock, advance } = setup(narrationFromZero);
    clock.play();
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 700 });
    expect(clock.read()).toMatchObject({ timeMs: 700, narrationMs: 700 });
    advance(300);
    expect(clock.read().timeMs).toBe(1_000);
  });

  test("should run through the span to the end when the narration never reports", () => {
    const { clock, advance, finished } = setup();
    clock.play();
    advance(64_999);
    expect(clock.read()).toMatchObject({ timeMs: 64_999, status: "playing" });
    advance(1);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finished).toHaveBeenCalledTimes(1);
  });

  test("should report the end once and ignore the report when the end passed before it", () => {
    const { clock, advance, finished } = playingAt(64_000);
    advance(5_000);
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: 10_000 });
    expect(finished).toHaveBeenCalledTimes(1);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finished).toHaveBeenCalledTimes(1);
  });
});

describe("the time source", () => {
  test.each<[string, NarrationReport]>([
    ["started playing", { type: NarrationReportType.Playing, positionMs: 15_000 }],
    ["finished seeking", { type: NarrationReportType.Seeked, positionMs: 15_000 }],
    ["position update", { type: NarrationReportType.TimeUpdate, positionMs: 15_000 }],
  ])("should be read once by a %s report, with a source that moves on at every read", (_n, report) => {
    let reads = 0;
    const clock = createStoryClock(referenceTiming, () => {
      reads += 1;
      return reads * 7;
    });
    clock.play(); // source 7
    clock.seek(20_000); // source 14: into the span
    const before = reads;
    clock.report(report); // one read -> source 21, sets 20 000
    expect(reads - before).toBe(1);
    expect(clock.read().timeMs).toBe(20_007); // read -> source 28, 7 ms after the report
  });

  test("should be read once by a waiting report", () => {
    let reads = 0;
    const clock = createStoryClock(referenceTiming, () => {
      reads += 1;
      return reads * 7;
    });
    clock.play(); // source 7
    clock.seek(20_000); // source 14, anchor 20 000
    const before = reads;
    clock.report({ type: NarrationReportType.Waiting }); // source 21: the clock is at 20 007 and stops there
    expect(reads - before).toBe(1);
    expect(clock.read()).toMatchObject({ timeMs: 20_007, status: "buffering" });
  });

  test("should read the time source exactly once for a waiting report that is ignored", () => {
    let reads = 0;
    const clock = createStoryClock(withoutNarration, () => {
      reads += 1;
      return reads * 7;
    });
    clock.report({ type: NarrationReportType.Waiting });
    expect(reads).toBe(1);
  });

  test("should not read the time source for a position report whose position is not a number", () => {
    let reads = 0;
    const clock = createStoryClock(referenceTiming, () => {
      reads += 1;
      return reads * 7;
    });
    clock.report({ type: NarrationReportType.TimeUpdate, positionMs: Number.NaN });
    expect(reads).toBe(0);
  });
});

describe("the reference story with its simulated narration", () => {
  test("should change scene at 15 000 and 40 000, finish once at 65 000 and schedule no timer", () => {
    vi.useFakeTimers();
    const parsed = parseStory(reference);
    if (!parsed.ok) throw new Error("the reference story is invalid");
    let source = 0;
    const now = () => source;
    const clock = createStoryClock(parsed.story, now);
    const narration = createSimulatedNarration(clock, now, 55_000);
    const finishedAt: number[] = [];
    clock.onFinished(() => finishedAt.push(source));

    const sceneChanges: number[] = [];
    let lastScene = 0;
    const tick = () => {
      source += 250;
      narration.update();
      const reading = clock.read();
      if (reading.sceneIndex !== lastScene) {
        sceneChanges.push(reading.timeMs);
        lastScene = reading.sceneIndex;
      }
    };

    clock.play();
    while (source < 5_000) tick(); // lead-in
    narration.start();
    expect(clock.read().timeMs).toBe(5_000);
    while (clock.read().timeMs < 30_000) tick();
    narration.wait(); // a short wait for data
    source += 800;
    expect(clock.read()).toMatchObject({ timeMs: 30_000, status: "buffering" });
    narration.start();
    while (clock.read().status !== "finished" && source < 200_000) tick();

    expect(sceneChanges).toEqual([15_000, 40_000]);
    expect(clock.read()).toMatchObject({ timeMs: 65_000, status: "finished" });
    expect(finishedAt).toEqual([65_800]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
