import { describe, expect, test } from "vitest";

import { SoundEvent } from "../../apps/web/src/enums/index.js";
import {
  type RecordFrame,
  type RecordMoment,
  type RecordReport,
  type RunRecord,
  runRecordLines,
} from "../../apps/web/src/timing-check/record.js";

// Spec 005 FR-031, plan "The timing check's record": how the record the run collected becomes the last lines of the
// text to copy. Shapes decided by the tests:
// - a frame is the row's reading plus when it was read: { atMs, storyMs, narrationMs, isSeeking } (`atMs` and the
//   story time as the run reads them, the narration position as the element gives it);
// - a report is { atMs, event, narrationMs, storyBeforeMs, storyAfterMs }: when the element fired it, the event's name
//   (`SoundEvent`), the element's position, and the clock's story time right before and right after the control
//   passed it on;
// - a moment (start, resume, each seek) is { commandAtMs, baseMs, hasEnoughData, frames, reports }: when its command
//   was given, the narration position the command asks for, and whether the element could play on at the command;
// - the resume adds { pause, isPositionSet }: the input of the pause's two older values ("moved while paused", "off an
//   unbroken continuation") and whether the control set the position;
// - the paused time is { commandAtMs, pausedAtMs, beforeResumeMs, reports };
// - the record is { narrationStartMs, start?, paused?, resume?, seeks }; a part the run never reached is absent.
// Lines: per moment a head line and one indented line of entries in time order; one line for the paused time. Times
// count from the command, positions from the base (the paused line: from 0), the clock's position is its story time
// − S; everything in whole milliseconds.

/** The narrated sample's narration start `S`. */
const S = 5_000;

const recordWith = (parts: Partial<RunRecord>): RunRecord => ({ narrationStartMs: S, seeks: [], ...parts });

/** A moment from its command at `commandAtMs`, with the frames and reports given. */
const momentOf = (moment: Partial<RecordMoment> & { commandAtMs: number }): RecordMoment => ({
  baseMs: 0,
  hasEnoughData: true,
  frames: [],
  reports: [],
  ...moment,
});

/** `count` frames 10 ms apart from the command on, narration and clock in step, from the base on. */
const framesInStep = (count: number, { commandAtMs, baseMs }: { commandAtMs: number; baseMs: number }) =>
  Array.from({ length: count }, (_, index): RecordFrame => ({
    atMs: commandAtMs + index * 10,
    storyMs: S + baseMs + index * 10,
    narrationMs: baseMs + index * 10,
    isSeeking: false,
  }));

/** The entry of a frame of `framesInStep` as its line lists it. */
const inStepEntry = (index: number) => `${index * 10} ${index * 10}/${index * 10}`;

/** `count` position reports 10 ms apart from the command on, narration and clock in step. */
const reportsInStep = (count: number, commandAtMs: number) =>
  Array.from({ length: count }, (_, index): RecordReport => ({
    atMs: commandAtMs + index * 10,
    event: SoundEvent.TimeUpdate,
    narrationMs: index * 10,
    storyBeforeMs: S + index * 10,
    storyAfterMs: S + index * 10,
  }));

/** Frames of a start: in step, then 16 ms off, then 50 ms off while the element was seeking. */
const STARTING_FRAMES: RecordFrame[] = [
  { atMs: 1_000, storyMs: 5_000, narrationMs: 0, isSeeking: false },
  { atMs: 1_016, storyMs: 5_016, narrationMs: 0, isSeeking: false },
  { atMs: 1_033, storyMs: 5_063, narrationMs: 13, isSeeking: true },
];
const STARTING_REPORTS: RecordReport[] = [
  { atMs: 1_008, event: SoundEvent.Play, narrationMs: 0, storyBeforeMs: 5_008, storyAfterMs: 5_008 },
  { atMs: 1_020, event: SoundEvent.Playing, narrationMs: 0, storyBeforeMs: 5_020, storyAfterMs: 5_000 },
];
const STARTING_ENTRIES = "  0 0/0; 8 play 0/8>8; 16 0/16; 20 playing 0/20>0; 33 13/63 seeking";

describe("runRecordLines, a moment", () => {
  test("should give a start its head line and its entries in time order: frames, reports and the seeking mark", () => {
    const start = momentOf({ commandAtMs: 1_000, frames: STARTING_FRAMES, reports: STARTING_REPORTS });

    expect(runRecordLines(recordWith({ start }))).toEqual([
      "start: largest gap 50 ms at 33 ms, enough of the file yes",
      STARTING_ENTRIES,
    ]);
  });

  test("should give a seek the largest gap of the frames read while not seeking only, and say no for too little of the file", () => {
    const seek = momentOf({
      commandAtMs: 1_000,
      hasEnoughData: false,
      frames: STARTING_FRAMES,
      reports: STARTING_REPORTS,
    });

    expect(runRecordLines(recordWith({ seeks: [seek] }))).toEqual([
      "seek 1: largest gap 16 ms at 16 ms, enough of the file no",
      STARTING_ENTRIES,
    ]);
  });

  test("should count times from the command and positions from the base, also behind it", () => {
    const seek = momentOf({
      commandAtMs: 16_500,
      baseMs: 20_020,
      frames: [
        { atMs: 16_510, storyMs: 25_030, narrationMs: 19_900, isSeeking: true },
        { atMs: 16_520, storyMs: 25_040, narrationMs: 20_000, isSeeking: false },
        { atMs: 16_530, storyMs: 25_050, narrationMs: 20_030, isSeeking: false },
      ],
      reports: [
        { atMs: 16_525, event: SoundEvent.Seeked, narrationMs: 20_005, storyBeforeMs: 25_045, storyAfterMs: 25_025 },
      ],
    });

    expect(runRecordLines(recordWith({ seeks: [seek] }))).toEqual([
      "seek 1: largest gap 40 ms at 20 ms, enough of the file yes",
      "  10 -120/10 seeking; 20 -20/20; 25 seeked -15/25>5; 30 10/30",
    ]);
  });

  test("should write times, positions and the gap in whole milliseconds, rounded", () => {
    const start = momentOf({
      commandAtMs: 1_000,
      frames: [{ atMs: 1_140.6, storyMs: 5_140.4, narrationMs: 120.5, isSeeking: false }],
      reports: [
        { atMs: 1_100.4, event: SoundEvent.TimeUpdate, narrationMs: 99.6, storyBeforeMs: 5_100, storyAfterMs: 5_099.4 },
      ],
    });

    expect(runRecordLines(recordWith({ start }))).toEqual([
      "start: largest gap 20 ms at 141 ms, enough of the file yes",
      "  100 timeupdate 100/100>99; 141 121/140",
    ]);
  });

  test("should list the first 30 frames and then the frame with the largest gap when it comes later", () => {
    const frames = framesInStep(35, { commandAtMs: 1_000, baseMs: 0 }).map((frame, index) =>
      index === 32 ? { ...frame, storyMs: frame.storyMs + 70 } : frame,
    );

    const [head, entries] = runRecordLines(recordWith({ start: momentOf({ commandAtMs: 1_000, frames }) }));

    expect(head).toBe("start: largest gap 70 ms at 320 ms, enough of the file yes");
    expect(entries).toBe(
      `  ${[...Array.from({ length: 30 }, (_, index) => inStepEntry(index)), "320 320/390"].join("; ")}`,
    );
  });

  test("should list the frame with the largest gap once when it is among the first 30", () => {
    const frames = framesInStep(35, { commandAtMs: 1_000, baseMs: 0 }).map((frame, index) =>
      index === 5 ? { ...frame, storyMs: frame.storyMs + 70 } : frame,
    );

    const [head, entries] = runRecordLines(recordWith({ start: momentOf({ commandAtMs: 1_000, frames }) }));

    expect(head).toBe("start: largest gap 70 ms at 50 ms, enough of the file yes");
    expect(entries).toBe(
      `  ${Array.from({ length: 30 }, (_, index) => (index === 5 ? "50 50/120" : inStepEntry(index))).join("; ")}`,
    );
  });

  test("should list for a seek the frame with the largest gap of those read while not seeking, not the seeking one", () => {
    const frames = framesInStep(40, { commandAtMs: 16_500, baseMs: 20_020 }).map((frame, index) => {
      if (index === 32) return { ...frame, storyMs: frame.storyMs + 500, isSeeking: true };
      return index === 35 ? { ...frame, storyMs: frame.storyMs + 70 } : frame;
    });

    const [head, entries] = runRecordLines(
      recordWith({ seeks: [momentOf({ commandAtMs: 16_500, baseMs: 20_020, frames })] }),
    );

    expect(head).toBe("seek 1: largest gap 70 ms at 350 ms, enough of the file yes");
    expect(entries).toBe(
      `  ${[...Array.from({ length: 30 }, (_, index) => inStepEntry(index)), "350 350/420"].join("; ")}`,
    );
  });

  test("should list the first 40 of 45 reports and say that 5 more were cut", () => {
    const start = momentOf({ commandAtMs: 1_000, reports: reportsInStep(45, 1_000) });

    expect(runRecordLines(recordWith({ start }))).toEqual([
      "start: largest gap – at –, enough of the file yes",
      `  ${[
        ...Array.from(
          { length: 40 },
          (_, index) => `${index * 10} timeupdate ${index * 10}/${index * 10}>${index * 10}`,
        ),
        "cut: 5 more reports",
      ].join("; ")}`,
    ]);
  });

  test("should list 40 reports without a cut", () => {
    const [, entries] = runRecordLines(
      recordWith({ start: momentOf({ commandAtMs: 1_000, reports: reportsInStep(40, 1_000) }) }),
    );

    expect(entries?.split("; ")).toHaveLength(40);
    expect(entries).not.toContain("cut");
  });
});

describe("runRecordLines, the pause", () => {
  const resumeWith = (isPositionSet: boolean) => ({
    ...momentOf({
      commandAtMs: 15_000,
      baseMs: 11_000,
      frames: [{ atMs: 15_010, storyMs: 16_010, narrationMs: 11_000, isSeeking: false }],
      reports: [
        { atMs: 15_005, event: SoundEvent.Play, narrationMs: 11_000, storyBeforeMs: 16_005, storyAfterMs: 16_005 },
      ],
    }),
    // Moved 30 ms backwards while paused; 90 ms ahead of an unbroken continuation 1 500 ms after the resume.
    pause: { pausedAtMs: 11_000, beforeResumeMs: 10_970, afterResumeMs: 12_590, resumedForMs: 1_500 },
    isPositionSet,
  });

  test("should give the resume the pause's two older values, moved while paused and off an unbroken continuation, and say that the position was set", () => {
    expect(runRecordLines(recordWith({ resume: resumeWith(true) }))).toEqual([
      "resume: largest gap 10 ms at 10 ms, enough of the file yes, moved while paused 30 ms, off an unbroken continuation 90 ms, position set yes",
      "  5 play 0/5>5; 10 0/10",
    ]);
  });

  test("should say that the position was not set at the resume", () => {
    expect(runRecordLines(recordWith({ resume: resumeWith(false) }))[0]).toBe(
      "resume: largest gap 10 ms at 10 ms, enough of the file yes, moved while paused 30 ms, off an unbroken continuation 90 ms, position set no",
    );
  });

  // FR-031 since 2026-12-07: the resume's largest gap is the pause row's second value, so it counts every frame of the
  // resumed time, also one read while the element was seeking (a seek's head leaves those out).
  test("should count a frame read while the element was seeking in the resume's largest gap", () => {
    const resume = {
      ...resumeWith(true),
      frames: [
        { atMs: 15_010, storyMs: 16_010, narrationMs: 11_000, isSeeking: false },
        { atMs: 15_020, storyMs: 16_080, narrationMs: 11_000, isSeeking: true },
      ],
    };

    expect(runRecordLines(recordWith({ resume }))[0]).toBe(
      "resume: largest gap 80 ms at 20 ms, enough of the file yes, moved while paused 30 ms, off an unbroken continuation 90 ms, position set yes",
    );
  });

  test("should give the paused time one line: the position at the pause, each report, the position before the resume", () => {
    const paused = {
      commandAtMs: 12_000,
      pausedAtMs: 11_000.4,
      beforeResumeMs: 11_089.6,
      reports: [
        { atMs: 12_003, event: SoundEvent.Pause, narrationMs: 11_000, storyBeforeMs: 16_000, storyAfterMs: 16_000 },
        {
          atMs: 13_000,
          event: SoundEvent.TimeUpdate,
          narrationMs: 11_050,
          storyBeforeMs: 16_000,
          storyAfterMs: 16_050,
        },
      ],
    };

    expect(runRecordLines(recordWith({ paused }))).toEqual([
      "paused: position at the pause 11000 ms, before the resume 11090 ms, reports 3 pause 11000/11000>11000; 1000 timeupdate 11050/11000>11050",
    ]);
  });

  test("should give a paused time without reports a dash for them and no word on the file", () => {
    const paused = { commandAtMs: 12_000, pausedAtMs: 11_000, beforeResumeMs: 11_000, reports: [] };

    const lines = runRecordLines(recordWith({ paused }));

    expect(lines).toEqual(["paused: position at the pause 11000 ms, before the resume 11000 ms, reports –"]);
    expect(lines.join("\n")).not.toContain("enough");
  });
});

describe("runRecordLines, a whole run", () => {
  /** A busy moment: 150 frames and 50 reports. */
  const busy = (commandAtMs: number, baseMs: number) =>
    momentOf({
      commandAtMs,
      baseMs,
      frames: framesInStep(150, { commandAtMs, baseMs }),
      reports: reportsInStep(50, commandAtMs),
    });

  const WHOLE_RUN = recordWith({
    start: busy(1_000, 0),
    paused: { commandAtMs: 12_000, pausedAtMs: 11_000, beforeResumeMs: 11_000, reports: reportsInStep(50, 12_000) },
    resume: {
      ...busy(15_000, 11_000),
      pause: { pausedAtMs: 11_000, beforeResumeMs: 11_000, afterResumeMs: 12_500, resumedForMs: 1_500 },
      isPositionSet: false,
    },
    seeks: [busy(16_500, 20_020), busy(18_000, 41_000), busy(19_500, 7_500)],
  });

  test("should give no line for a record the run never filled", () => {
    expect(runRecordLines(recordWith({}))).toEqual([]);
  });

  test("should give no lines for the moments the run never reached", () => {
    const lines = runRecordLines(recordWith({ start: busy(1_000, 0) }));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^start: /);
  });

  test("should give a whole run at most 40 lines, the heads in the order of the run, each name once", () => {
    const lines = runRecordLines(WHOLE_RUN);
    const heads = lines.filter((line) => !line.startsWith(" "));

    expect(lines).toHaveLength(11);
    expect(lines.every((line) => !line.includes("\n"))).toBe(true);
    expect(heads.map((line) => line.split(": ")[0])).toEqual([
      "start",
      "paused",
      "resume",
      "seek 1",
      "seek 2",
      "seek 3",
    ]);
  });
});
