import { describe, expect, test } from "vitest";

import { TimingRow, TimingVerdict } from "../../apps/web/src/enums/index.js";
import {
  closeResult,
  inStepResult,
  largestGapMs,
  pauseDistancesMs,
  pauseResult,
  seekResult,
  stallResult,
  startResult,
  type TimingRecord,
  timingReportText,
  type TimingResult,
  timingResultTexts,
} from "../../apps/web/src/timing-check/measure.js";

// Spec 005 FR-024 to FR-026, AC-07: how the timing check's measurements become rows with "pass", "fail" or "not
// measured". Shapes decided by the tests:
// - a record is one frame: { storyMs, narrationMs, isSeeking } (the story time, the narration position, and whether
//   the narration was still seeking);
// - the gap of a record is |storyMs − (S + narrationMs)|; `largestGapMs` takes every record it is given and gives
//   `undefined` for "not measured"; start and in step count every record, also a seeking one; only the seek row leaves
//   out the records taken while the narration was still seeking;
// - a check of the narration after close is { sinceCloseMs, isPaused, positionMs }; it is silent when the element is
//   paused and its position is not ahead of the check before it (the first check: of the position at close); the
//   value needs a last check at least 300 ms after the first check from which every check is silent;
// - a stall's wait is { waitingStoryMs, playingStoryMs }: the story time of the last frame before the narration's
//   `waiting` report, and of the first frame after its `playing` report;
// - a result is { row, valueMs, limitMs, verdict, isRefused }, `valueMs` `undefined` when there is no value;
// - a value at its limit passes, anything above it fails.

/** The narrated sample's narration start `S`. */
const S = 5000;

/**
 * Records one frame (16 ms) apart inside the span: the story time of each is `gapsMs[index]` ahead of S + its
 * narration position (behind when negative).
 */
const recordsOf = (gapsMs: number[], isSeeking = false): TimingRecord[] =>
  gapsMs.map((gapMs, index) => ({
    storyMs: 20_000 + index * 16 + gapMs,
    narrationMs: 15_000 + index * 16,
    isSeeking,
  }));

type ExpectedResult = Omit<TimingResult, "isRefused"> & { isRefused?: boolean };

const resultOf = ({ isRefused = false, ...result }: ExpectedResult): TimingResult => ({ ...result, isRefused });

/** The verdicts around a limit of 100 ms: just under, at, half a millisecond over, one over. */
const AROUND_100: [number, TimingVerdict][] = [
  [99, TimingVerdict.Pass],
  [100, TimingVerdict.Pass],
  [100.5, TimingVerdict.Fail],
  [101, TimingVerdict.Fail],
];

/** Records in step 20 ms apart with one record still seeking, 101 ms off, among them. */
const withSeekingRecordOff101 = (): TimingRecord[] => [
  ...recordsOf([20, -20]),
  ...recordsOf([101], true),
  ...recordsOf([20, -20]),
];

describe("largestGapMs", () => {
  test("should give 0 for records in step", () => {
    expect(largestGapMs(recordsOf([0, 0, 0, 0]), S)).toBe(0);
  });

  test("should give 101 for one record 101 ms ahead among others 20 ms apart", () => {
    expect(largestGapMs(recordsOf([20, -20, 101, 20, -20]), S)).toBe(101);
  });

  test("should give 101 for one record 101 ms behind among others 20 ms apart", () => {
    expect(largestGapMs(recordsOf([20, -20, -101, 20, -20]), S)).toBe(101);
  });

  test("should count a record taken while the narration was seeking", () => {
    expect(largestGapMs(withSeekingRecordOff101(), S)).toBe(101);
  });

  test("should measure from the S it is given", () => {
    expect(largestGapMs(recordsOf([0, 0]), 3000)).toBe(2000);
  });

  test("should give not measured for an empty list", () => {
    expect(largestGapMs([], S)).toBeUndefined();
  });
});

describe("startResult", () => {
  test.each(AROUND_100)("should give a gap of %s ms the verdict %s", (gapMs, verdict) => {
    expect(startResult({ records: recordsOf([20, gapMs, -20]), narrationStartMs: S, isRefused: false })).toEqual(
      resultOf({ row: TimingRow.Start, valueMs: gapMs, limitMs: 100, verdict }),
    );
  });

  // FR-024: every record in the first second of the narration counts, also one taken while it was seeking.
  test("should fail a gap of 101 ms on a record taken while the narration was seeking", () => {
    expect(startResult({ records: withSeekingRecordOff101(), narrationStartMs: S, isRefused: false })).toEqual(
      resultOf({ row: TimingRow.Start, valueMs: 101, limitMs: 100, verdict: TimingVerdict.Fail }),
    );
  });

  test("should fail a refused start whose gap is 0, and say that the browser refused", () => {
    expect(startResult({ records: recordsOf([0, 0]), narrationStartMs: S, isRefused: true })).toEqual(
      resultOf({ row: TimingRow.Start, valueMs: 0, limitMs: 100, verdict: TimingVerdict.Fail, isRefused: true }),
    );
  });

  test("should fail a refused start without records", () => {
    expect(startResult({ records: [], narrationStartMs: S, isRefused: true })).toEqual(
      resultOf({
        row: TimingRow.Start,
        valueMs: undefined,
        limitMs: 100,
        verdict: TimingVerdict.Fail,
        isRefused: true,
      }),
    );
  });

  test("should give not measured for a start without records", () => {
    expect(startResult({ records: [], narrationStartMs: S, isRefused: false })).toEqual(
      resultOf({ row: TimingRow.Start, valueMs: undefined, limitMs: 100, verdict: TimingVerdict.NotMeasured }),
    );
  });
});

describe("inStepResult", () => {
  test.each(AROUND_100)("should give a gap of %s ms the verdict %s", (gapMs, verdict) => {
    expect(inStepResult({ records: recordsOf([20, -20, gapMs, 20]), narrationStartMs: S })).toEqual(
      resultOf({ row: TimingRow.InStep, valueMs: gapMs, limitMs: 100, verdict }),
    );
  });

  // FR-024: every record while the narration plays counts, also one taken while it was seeking.
  test("should fail a gap of 101 ms on a record taken while the narration was seeking", () => {
    expect(inStepResult({ records: withSeekingRecordOff101(), narrationStartMs: S })).toEqual(
      resultOf({ row: TimingRow.InStep, valueMs: 101, limitMs: 100, verdict: TimingVerdict.Fail }),
    );
  });

  test("should give not measured without records", () => {
    expect(inStepResult({ records: [], narrationStartMs: S })).toEqual(
      resultOf({ row: TimingRow.InStep, valueMs: undefined, limitMs: 100, verdict: TimingVerdict.NotMeasured }),
    );
  });
});

// FR-024 as changed on 2026-12-07: the pause row is the larger of how far the narration moved while paused and the
// largest gap of the frames read in the 1 500 ms after the resume. Its input is { pausedAtMs, beforeResumeMs, records,
// narrationStartMs }: the narration's position right after the pause and right before the resume, and the resumed
// time's frames, every one of them counted.
describe("pauseResult", () => {
  const PAUSED_AT_MS = 6_300;

  /** A pause whose narration moved `movedMs` while paused, with the resumed time's frames given. */
  const pauseWith = (movedMs: number, records: TimingRecord[]) =>
    pauseResult({ pausedAtMs: PAUSED_AT_MS, beforeResumeMs: PAUSED_AT_MS + movedMs, records, narrationStartMs: S });

  /** A pause whose narration moved `movedMs` while paused and whose resumed time's frames have the gaps given. */
  const pauseOf = (movedMs: number, resumedGapsMs: number[]) => pauseWith(movedMs, recordsOf(resumedGapsMs));

  /** Frames of a resumed time in step (gap 0). */
  const IN_STEP = [0, 0, 0];

  const pauseRowOf = (valueMs: number | undefined, verdict: TimingVerdict) =>
    resultOf({ row: TimingRow.Pause, valueMs, limitMs: 50, verdict });

  test.each([
    [49, TimingVerdict.Pass],
    [50, TimingVerdict.Pass],
    [50.5, TimingVerdict.Fail],
    [51, TimingVerdict.Fail],
  ])("should give a narration that moved %s ms while paused the verdict %s", (movedMs, verdict) => {
    expect(pauseOf(movedMs, IN_STEP)).toEqual(pauseRowOf(movedMs, verdict));
  });

  test("should count a move backwards while paused", () => {
    expect(pauseOf(-51, IN_STEP)).toEqual(pauseRowOf(51, TimingVerdict.Fail));
  });

  test.each([
    [50, TimingVerdict.Pass],
    [51, TimingVerdict.Fail],
    [-50, TimingVerdict.Pass],
    [-51, TimingVerdict.Fail],
  ])("should measure a largest gap of %s ms after the resume (negative: story time behind) as %s", (gapMs, verdict) => {
    expect(pauseOf(0, [20, gapMs, -20])).toEqual(pauseRowOf(Math.abs(gapMs), verdict));
  });

  test("should count the first frame of the resumed time", () => {
    expect(pauseOf(0, [51, 0, 0])).toEqual(pauseRowOf(51, TimingVerdict.Fail));
  });

  test("should fail a largest gap of 50.1 ms after the resume", () => {
    expect(pauseOf(0, [20, 50.1, -20])).toEqual(pauseRowOf(50.1, TimingVerdict.Fail));
  });

  test("should take the larger of the two when the largest gap after resume is larger", () => {
    expect(pauseOf(20, [10, 45, -10])).toEqual(pauseRowOf(45, TimingVerdict.Pass));
  });

  test("should take the larger of the two when the move while paused is larger", () => {
    expect(pauseOf(45, [10, 20, -10])).toEqual(pauseRowOf(45, TimingVerdict.Pass));
  });

  // Safari 18.6, 2026-12-07: the narration did not move while paused and made sound again 73 ms after the resume, so
  // 1 500 ms later it stood 73 ms behind an unbroken continuation; the clock followed it, 48 ms apart at most. Since
  // 2026-12-07 the distance from an unbroken continuation is not part of the row.
  test("should give Safari's resume, 73 ms behind an unbroken continuation with a largest gap of 48 ms, 48 and a pass", () => {
    const resumed: TimingRecord[] = [
      { storyMs: 11_300, narrationMs: 6_300, isSeeking: false },
      { storyMs: 11_316, narrationMs: 6_300, isSeeking: false },
      { storyMs: 11_332, narrationMs: 6_300, isSeeking: false },
      { storyMs: 11_348, narrationMs: 6_300, isSeeking: false },
      // The control brings the clock to the narration, which still stands at the paused position.
      { storyMs: 11_300, narrationMs: 6_300, isSeeking: false },
      // From 73 ms on the narration plays, and the clock with it.
      { storyMs: 11_307, narrationMs: 6_307, isSeeking: false },
      { storyMs: 12_727, narrationMs: 7_727, isSeeking: false },
    ];

    expect(pauseWith(0, resumed)).toEqual(pauseRowOf(48, TimingVerdict.Pass));
  });

  test("should count a frame of the resumed time read while the narration was seeking", () => {
    expect(pauseWith(0, withSeekingRecordOff101())).toEqual(pauseRowOf(101, TimingVerdict.Fail));
  });

  test.each([0, 51])(
    "should give a resumed time without a frame not measured, for a narration that moved %s ms while paused",
    (movedMs) => {
      expect(pauseWith(movedMs, [])).toEqual(pauseRowOf(undefined, TimingVerdict.NotMeasured));
    },
  );
});

// Review of the whole branch, RF2 (FR-024): a resume the browser refused fails the pause row whatever its two values,
// as a refused start fails the start row; with clock and narration both standing still the values alone would pass.
// The rule learns of it from `isRefused` in its input, as `startResult` does; it is optional, and absent means allowed.
describe("pauseResult, a refused resume", () => {
  const PAUSED_AT_MS = 6_300;

  const refusedPauseWith = (movedMs: number, records: TimingRecord[]) =>
    pauseResult({
      pausedAtMs: PAUSED_AT_MS,
      beforeResumeMs: PAUSED_AT_MS + movedMs,
      records,
      narrationStartMs: S,
      isRefused: true,
    });

  test("should fail a refused resume that did not move while paused and is in step after, with the value 0", () => {
    expect(refusedPauseWith(0, recordsOf([0, 0, 0]))).toEqual(
      resultOf({ row: TimingRow.Pause, valueMs: 0, limitMs: 50, verdict: TimingVerdict.Fail, isRefused: true }),
    );
  });

  test("should fail a refused resume with the larger of its two values, 51 ms", () => {
    expect(refusedPauseWith(20, recordsOf([0, 51, 0]))).toEqual(
      resultOf({ row: TimingRow.Pause, valueMs: 51, limitMs: 50, verdict: TimingVerdict.Fail, isRefused: true }),
    );
  });

  test("should fail a refused resume without a frame after it, without a value", () => {
    expect(refusedPauseWith(0, [])).toEqual(
      resultOf({ row: TimingRow.Pause, valueMs: undefined, limitMs: 50, verdict: TimingVerdict.Fail, isRefused: true }),
    );
  });

  test("should pass an allowed resume in step, given as isRefused false", () => {
    expect(
      pauseResult({
        pausedAtMs: PAUSED_AT_MS,
        beforeResumeMs: PAUSED_AT_MS,
        records: recordsOf([0, 0, 0]),
        narrationStartMs: S,
        isRefused: false,
      }),
    ).toEqual(resultOf({ row: TimingRow.Pause, valueMs: 0, limitMs: 50, verdict: TimingVerdict.Pass }));
  });
});

// Spec 005 FR-031: the record's resume shows the two older values of the pause, "moved while paused" and "off an
// unbroken continuation" (until 2026-12-07 the pause row was the larger of them), from one helper.
describe("pauseDistancesMs", () => {
  test("should give a narration that moved 45 ms while paused and is 20 ms ahead of its continuation 45 and 20", () => {
    expect(
      pauseDistancesMs({ pausedAtMs: 6_300, beforeResumeMs: 6_345, afterResumeMs: 7_820, resumedForMs: 1_500 }),
    ).toEqual({ movedWhilePausedMs: 45, offContinuationMs: 20 });
  });

  test("should give a narration that moved 30 ms backwards while paused and is 90 ms behind its continuation 30 and 90", () => {
    expect(
      pauseDistancesMs({ pausedAtMs: 6_300, beforeResumeMs: 6_270, afterResumeMs: 7_726, resumedForMs: 1_516 }),
    ).toEqual({ movedWhilePausedMs: 30, offContinuationMs: 90 });
  });
});

describe("seekResult", () => {
  const seeksWith = (seekGapsMs: number[]): TimingRecord[][] => seekGapsMs.map((gapMs) => recordsOf([20, gapMs, -20]));

  const seekRowOf = (valueMs: number | undefined, verdict: TimingVerdict) =>
    resultOf({ row: TimingRow.Seek, valueMs, limitMs: 100, verdict });

  test.each(AROUND_100)("should give a largest gap of %s ms the verdict %s", (gapMs, verdict) => {
    expect(seekResult({ seeks: seeksWith([30, gapMs, 60]), narrationStartMs: S })).toEqual(seekRowOf(gapMs, verdict));
  });

  test("should take the largest gap of its three seeks, whichever seek has it", () => {
    expect(seekResult({ seeks: seeksWith([30, 60, 101]), narrationStartMs: S })).toEqual(
      seekRowOf(101, TimingVerdict.Fail),
    );
    expect(seekResult({ seeks: seeksWith([101, 60, 30]), narrationStartMs: S })).toEqual(
      seekRowOf(101, TimingVerdict.Fail),
    );
  });

  test("should count only the records after the narration finished seeking", () => {
    const seeks = [
      [...recordsOf([15_000, 3_000], true), ...recordsOf([20, 40])],
      [...recordsOf([-20_000], true), ...recordsOf([-30, 10])],
      [...recordsOf([500, 200, 150], true), ...recordsOf([0, 25])],
    ];

    expect(seekResult({ seeks, narrationStartMs: S })).toEqual(seekRowOf(40, TimingVerdict.Pass));
  });

  test("should give not measured when no seek has a record", () => {
    expect(seekResult({ seeks: [[], [], []], narrationStartMs: S })).toEqual(
      seekRowOf(undefined, TimingVerdict.NotMeasured),
    );
  });

  // FR-024 asks for three seeks; one that never finished seeking leaves the row unmeasured instead of passing it on two.
  test("should give not measured when one seek has no record after it finished seeking", () => {
    const seeks = [recordsOf([10, 20]), recordsOf([5_000, 4_000], true), recordsOf([30])];

    expect(seekResult({ seeks, narrationStartMs: S })).toEqual(seekRowOf(undefined, TimingVerdict.NotMeasured));
  });

  test("should give not measured for two measured seeks, fewer than the three FR-024 asks for", () => {
    expect(seekResult({ seeks: seeksWith([10, 20]), narrationStartMs: S })).toEqual(
      seekRowOf(undefined, TimingVerdict.NotMeasured),
    );
  });
});

describe("closeResult", () => {
  /** Where the narration stood when the check closed it. */
  const AT_CLOSE_MS = 30_000;

  /** A check of a narration that still sounds: playing, its position grown by the time since close. */
  const soundingAt = (sinceCloseMs: number) => ({
    sinceCloseMs,
    isPaused: false,
    positionMs: AT_CLOSE_MS + sinceCloseMs,
  });
  /** A check of a narration that is paused and stands where it stood at `positionMs`. */
  const pausedAt = (sinceCloseMs: number, positionMs = AT_CLOSE_MS) => ({ sinceCloseMs, isPaused: true, positionMs });

  /** Checks of the narration after close: sounding before `silentFromMs`, paused where it stood from then on. */
  const checksSilentFrom = (silentFromMs: number) => {
    const sounding = silentFromMs === 0 ? [] : [soundingAt(0), soundingAt(silentFromMs / 2)];
    // It stopped right after the last check that heard it, so the first silent check finds it where that one did.
    const stoodAtMs = AT_CLOSE_MS + silentFromMs / 2;
    return [
      ...sounding,
      pausedAt(silentFromMs, stoodAtMs),
      pausedAt(silentFromMs + 150, stoodAtMs),
      pausedAt(silentFromMs + 300, stoodAtMs),
    ];
  };

  const closeRowOf = (valueMs: number | undefined, verdict: TimingVerdict) =>
    resultOf({ row: TimingRow.Close, valueMs, limitMs: 200, verdict });

  test.each([
    [0, TimingVerdict.Pass],
    [199, TimingVerdict.Pass],
    [200, TimingVerdict.Pass],
    [200.5, TimingVerdict.Fail],
    [201, TimingVerdict.Fail],
  ])("should give a narration silent %s ms after close the verdict %s", (silentFromMs, verdict) => {
    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks: checksSilentFrom(silentFromMs) })).toEqual(
      closeRowOf(silentFromMs, verdict),
    );
  });

  test("should count from when the narration went silent and stayed so", () => {
    const checks = [pausedAt(0), soundingAt(50), pausedAt(120, AT_CLOSE_MS + 50), pausedAt(270, AT_CLOSE_MS + 50)];

    expect(
      closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks: [...checks, pausedAt(420, AT_CLOSE_MS + 50)] }),
    ).toEqual(closeRowOf(120, TimingVerdict.Pass));
  });

  test("should not count a paused narration whose position still grows as silent", () => {
    const checks = [pausedAt(0), pausedAt(50, AT_CLOSE_MS + 40), pausedAt(120, AT_CLOSE_MS + 40)];

    expect(
      closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks: [...checks, pausedAt(420, AT_CLOSE_MS + 40)] }),
    ).toEqual(closeRowOf(120, TimingVerdict.Pass));
  });

  test("should not count a first check paused ahead of the position at close as silent", () => {
    const checks = [pausedAt(0, AT_CLOSE_MS + 10), pausedAt(80, AT_CLOSE_MS + 10), pausedAt(380, AT_CLOSE_MS + 10)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(closeRowOf(80, TimingVerdict.Pass));
  });

  test("should not count a narration that plays without moving as silent", () => {
    const checks = [pausedAt(0), { sinceCloseMs: 60, isPaused: false, positionMs: AT_CLOSE_MS }];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks: [...checks, pausedAt(90), pausedAt(390)] })).toEqual(
      closeRowOf(90, TimingVerdict.Pass),
    );
  });

  // The page drops the narration's file after close, and the element's position falls back to 0.
  test("should count a paused narration whose position fell back to 0 as silent", () => {
    const checks = [soundingAt(0), pausedAt(80, 0), pausedAt(230, 0), pausedAt(380, 0)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(closeRowOf(80, TimingVerdict.Pass));
  });

  // FR-024 "and stays so", plan: checked for 300 ms more. A check that did not look that long cannot say it stayed so.
  test("should give not measured without a value when the silence is seen only at the last check", () => {
    const checks = [soundingAt(0), soundingAt(150), pausedAt(300, AT_CLOSE_MS + 150)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(
      closeRowOf(undefined, TimingVerdict.NotMeasured),
    );
  });

  test("should give not measured without a value when the last check is 299 ms after the first silent one", () => {
    const checks = [soundingAt(0), pausedAt(100), pausedAt(250), pausedAt(399)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(
      closeRowOf(undefined, TimingVerdict.NotMeasured),
    );
  });

  test("should give the value when the last check is 300 ms after the first silent one", () => {
    const checks = [soundingAt(0), pausedAt(100), pausedAt(250), pausedAt(400)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(closeRowOf(100, TimingVerdict.Pass));
  });

  test("should fail a narration that never went silent, without a value", () => {
    const checks = [soundingAt(0), soundingAt(300)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(closeRowOf(undefined, TimingVerdict.Fail));
  });

  test("should fail a narration that sounds again at the last check, without a value", () => {
    const checks = [pausedAt(0), pausedAt(150), soundingAt(300)];

    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks })).toEqual(closeRowOf(undefined, TimingVerdict.Fail));
  });

  test("should give not measured without checks", () => {
    expect(closeResult({ positionAtCloseMs: AT_CLOSE_MS, checks: [] })).toEqual(
      closeRowOf(undefined, TimingVerdict.NotMeasured),
    );
  });
});

describe("stallResult", () => {
  /** A wait that began at 13 100 ms of story time, during which the story time moved `movedMs`. */
  const waitOf = (movedMs: number) => ({ waitingStoryMs: 13_100, playingStoryMs: 13_100 + movedMs });

  const stallRowOf = (valueMs: number | undefined, verdict: TimingVerdict) =>
    resultOf({ row: TimingRow.Stall, valueMs, limitMs: 100, verdict });

  test.each([
    [0, TimingVerdict.Pass],
    [99, TimingVerdict.Pass],
    [100, TimingVerdict.Pass],
    [100.5, TimingVerdict.Fail],
    [101, TimingVerdict.Fail],
  ])("should give a story time that moved %s ms in a wait the verdict %s", (movedMs, verdict) => {
    expect(stallResult([waitOf(movedMs)])).toEqual(stallRowOf(movedMs, verdict));
  });

  test("should count the largest of several waits", () => {
    expect(stallResult([waitOf(30), waitOf(101), waitOf(60)])).toEqual(stallRowOf(101, TimingVerdict.Fail));
  });

  test("should count a story time that moved backwards in a wait", () => {
    expect(stallResult([waitOf(10), waitOf(-101)])).toEqual(stallRowOf(101, TimingVerdict.Fail));
  });

  // A value is kept to a tenth of a millisecond before its verdict, so the value shown and its verdict agree.
  test("should keep 100.04 ms as a value of 100 and pass it", () => {
    expect(stallResult([waitOf(100.04)])).toEqual(stallRowOf(100, TimingVerdict.Pass));
  });

  test("should keep 100.06 ms as a value of 100.1 and fail it", () => {
    expect(stallResult([waitOf(100.06)])).toEqual(stallRowOf(100.1, TimingVerdict.Fail));
  });

  // The page gives no wait both when the narration never waited and when the tester skipped the step.
  test("should give not measured when no wait was seen or the step was skipped", () => {
    expect(stallResult([])).toEqual(stallRowOf(undefined, TimingVerdict.NotMeasured));
  });
});

describe("timingReportText", () => {
  const BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) TestBrowser/123.4";
  const RESULTS: TimingResult[] = [
    resultOf({ row: TimingRow.Start, valueMs: 42, limitMs: 100, verdict: TimingVerdict.Pass }),
    resultOf({ row: TimingRow.InStep, valueMs: 17, limitMs: 100, verdict: TimingVerdict.Pass }),
    resultOf({ row: TimingRow.Pause, valueMs: 13, limitMs: 50, verdict: TimingVerdict.Pass }),
    resultOf({ row: TimingRow.Seek, valueMs: 100.5, limitMs: 100, verdict: TimingVerdict.Fail }),
    resultOf({ row: TimingRow.Close, valueMs: 3, limitMs: 200, verdict: TimingVerdict.Pass }),
    resultOf({ row: TimingRow.Stall, valueMs: undefined, limitMs: 100, verdict: TimingVerdict.NotMeasured }),
  ];

  /** The one line of the text that names a row; fails when there is none or more than one. */
  const lineOf = (text: string, label: string): string => {
    const lines = text.split("\n").filter((line) => line.includes(label));
    expect(lines).toHaveLength(1);
    return lines[0] ?? "";
  };

  const number = (value: number) => new RegExp(`(^|[^\\d.])${String(value).replace(".", "\\.")}($|[^\\d.])`);

  test("should hold the browser's description", () => {
    expect(timingReportText({ browser: BROWSER, results: RESULTS })).toContain(BROWSER);
  });

  test.each([
    ["Start", 42, 100, "pass"],
    ["In step", 17, 100, "pass"],
    ["Pause", 13, 50, "pass"],
    ["Seek", 100.5, 100, "fail"],
    ["Close", 3, 200, "pass"],
  ])("should give the row %s one line with its value %s, its limit %s and %s", (label, valueMs, limitMs, verdict) => {
    const line = lineOf(timingReportText({ browser: BROWSER, results: RESULTS }), label);

    expect(line).toMatch(number(valueMs));
    expect(line).toMatch(number(limitMs));
    expect(line).toContain(verdict);
    expect(line).not.toContain(verdict === "pass" ? "fail" : "pass");
  });

  test("should give a not measured row its limit and no value", () => {
    const line = lineOf(timingReportText({ browser: BROWSER, results: RESULTS }), "Stall");

    expect(line).toContain("not measured");
    expect(line).toMatch(number(100));
    expect(line.replace("100", "")).not.toMatch(/\d/);
  });

  test("should give a fail row without a value fail, its limit and no other number", () => {
    const neverSilent = resultOf({
      row: TimingRow.Close,
      valueMs: undefined,
      limitMs: 200,
      verdict: TimingVerdict.Fail,
    });
    const results = RESULTS.map((result) => (result.row === TimingRow.Close ? neverSilent : result));
    const line = lineOf(timingReportText({ browser: BROWSER, results }), "Close");

    expect(line).toContain("fail");
    expect(line).not.toContain("pass");
    expect(line).toMatch(number(200));
    expect(line.replace("200", "")).not.toMatch(/\d/);
  });

  test("should say in the start line that the browser refused", () => {
    const refused = [
      resultOf({ row: TimingRow.Start, valueMs: 0, limitMs: 100, verdict: TimingVerdict.Fail, isRefused: true }),
      ...RESULTS.slice(1),
    ];
    const line = lineOf(timingReportText({ browser: BROWSER, results: refused }), "Start");

    expect(line).toContain("refused");
    expect(line).toContain("fail");
  });

  // Review of the whole branch, RF2: a refused resume says so in the pause row, a refused start in the start row.
  test("should say in the pause row that the browser refused to resume, and in the start row that it refused to start", () => {
    const refusedPause = resultOf({
      row: TimingRow.Pause,
      valueMs: 0,
      limitMs: 50,
      verdict: TimingVerdict.Fail,
      isRefused: true,
    });
    const refusedStart = resultOf({
      row: TimingRow.Start,
      valueMs: 0,
      limitMs: 100,
      verdict: TimingVerdict.Fail,
      isRefused: true,
    });
    const text = timingReportText({ browser: BROWSER, results: [refusedStart, refusedPause] });

    expect(timingResultTexts(refusedPause).value).toBe("0 ms (the browser refused to resume the narration)");
    expect(timingResultTexts(refusedStart).value).toBe("0 ms (the browser refused to start the narration)");
    expect(lineOf(text, "Pause")).toBe("Pause: 0 ms (the browser refused to resume the narration), limit 50 ms, fail");
    expect(lineOf(text, "Start")).toBe("Start: 0 ms (the browser refused to start the narration), limit 100 ms, fail");
  });

  test("should not say refused for a start the browser allowed", () => {
    expect(lineOf(timingReportText({ browser: BROWSER, results: RESULTS }), "Start")).not.toContain("refused");
  });
});
