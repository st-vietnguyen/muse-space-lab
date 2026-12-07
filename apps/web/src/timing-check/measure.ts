import { TimingRow, TimingVerdict } from "../enums/index.js";
import i18n from "../i18n.js";

// Spec 005 FR-024 to FR-026: how the timing check's measurements become rows with a value, a limit and "pass", "fail"
// or "not measured". Everything but the text to copy is plain calculation: no DOM, no clock, no browser. A value at
// its limit passes ("no more than", "within"). Values are in milliseconds and kept to a tenth of one, so that the
// value shown and the verdict it got agree.

/** One frame of a run: the story time, the narration's position, and whether the narration was still seeking. */
export type TimingRecord = { storyMs: number; narrationMs: number; isSeeking: boolean };

/** One check of the narration after close. */
export type CloseCheck = { sinceCloseMs: number; isPaused: boolean; positionMs: number };

/** One wait of the narration: the story time of the last frame before it, and of the first frame after it ended. */
export type StallWait = { waitingStoryMs: number; playingStoryMs: number };

export type TimingResult = {
  row: TimingRow;
  /** `undefined` when the row has no value: not measured, or a fail that has none. */
  valueMs: number | undefined;
  limitMs: number;
  verdict: TimingVerdict;
  /** The browser refused to start the narration (start row) or to resume it (pause row). */
  isRefused: boolean;
};

const TIMING_LIMITS_MS = {
  [TimingRow.Start]: 100,
  [TimingRow.InStep]: 100,
  [TimingRow.Pause]: 50,
  [TimingRow.Seek]: 100,
  [TimingRow.Close]: 200,
  [TimingRow.Stall]: 100,
} as const satisfies Record<TimingRow, number>;

const TIMING_ROW_KEYS = {
  [TimingRow.Start]: "timingCheck.rows.start",
  [TimingRow.InStep]: "timingCheck.rows.inStep",
  [TimingRow.Pause]: "timingCheck.rows.pause",
  [TimingRow.Seek]: "timingCheck.rows.seek",
  [TimingRow.Close]: "timingCheck.rows.close",
  [TimingRow.Stall]: "timingCheck.rows.stall",
} as const satisfies Record<TimingRow, string>;

const VERDICT_KEYS = {
  [TimingVerdict.Pass]: "timingCheck.verdicts.pass",
  [TimingVerdict.Fail]: "timingCheck.verdicts.fail",
  [TimingVerdict.NotMeasured]: "timingCheck.verdicts.notMeasured",
} as const satisfies Record<TimingVerdict, string>;

/** How long the narration must be seen silent after close before the close row has a value ("and stays so"). */
const SILENT_FOR_MS = 300;
/** FR-024 asks for at least three seeks. */
const SEEK_COUNT = 3;

const toTenth = (valueMs: number): number => Math.round(valueMs * 10) / 10;

/** A row's result from its value; a refused start or resume fails, whatever its value. */
const resultOf = (row: TimingRow, valueMs: number | undefined, isRefused = false): TimingResult => {
  const limitMs = TIMING_LIMITS_MS[row];
  const value = valueMs === undefined ? undefined : toTenth(valueMs);
  const verdict = isRefused
    ? TimingVerdict.Fail
    : value === undefined
      ? TimingVerdict.NotMeasured
      : value <= limitMs
        ? TimingVerdict.Pass
        : TimingVerdict.Fail;
  return { row, valueMs: value, limitMs, verdict, isRefused };
};

const largestOf = (valuesMs: number[]): number | undefined =>
  valuesMs.length === 0 ? undefined : Math.max(...valuesMs);

/** |story time − (S + narration position)| of one record. */
export const gapMs = ({ storyMs, narrationMs }: TimingRecord, narrationStartMs: number): number =>
  Math.abs(storyMs - (narrationStartMs + narrationMs));

/** The largest gap of the records; `undefined` without records. */
export const largestGapMs = (records: TimingRecord[], narrationStartMs: number): number | undefined =>
  largestOf(records.map((record) => gapMs(record, narrationStartMs)));

/** The records a seek counts: those read after the narration finished seeking (FR-024). */
export const settledRecords = <Frame extends TimingRecord>(records: Frame[]): Frame[] =>
  records.filter(({ isSeeking }) => !isSeeking);

type GapInput = { records: TimingRecord[]; narrationStartMs: number };

/** A row that fails whatever its value: a narration that never went silent after close. */
const failed = (result: TimingResult): TimingResult => ({ ...result, verdict: TimingVerdict.Fail });

/** The first second of the narration; a refused start fails, whatever its gap. */
export const startResult = ({ records, narrationStartMs, isRefused }: GapInput & { isRefused: boolean }) =>
  resultOf(TimingRow.Start, largestGapMs(records, narrationStartMs), isRefused);

export const inStepResult = ({ records, narrationStartMs }: GapInput): TimingResult =>
  resultOf(TimingRow.InStep, largestGapMs(records, narrationStartMs));

export type PauseInput = {
  /** The narration's position right after the pause. */
  pausedAtMs: number;
  /** Its position right before the resume. */
  beforeResumeMs: number;
  /** Its position `resumedForMs` after the resume. */
  afterResumeMs: number;
  resumedForMs: number;
};

/** The narration's positions right after the pause and right before the resume. */
type PausedPositions = Pick<PauseInput, "pausedAtMs" | "beforeResumeMs">;

const movedWhilePausedMsOf = ({ pausedAtMs, beforeResumeMs }: PausedPositions): number =>
  Math.abs(beforeResumeMs - pausedAtMs);

/**
 * The record's two values of the pause: how far the narration moved while paused, and how far it is from an unbroken
 * continuation after the resume (until 2026-12-07 the pause row was the larger of them).
 */
export const pauseDistancesMs = ({ pausedAtMs, beforeResumeMs, afterResumeMs, resumedForMs }: PauseInput) => ({
  movedWhilePausedMs: movedWhilePausedMsOf({ pausedAtMs, beforeResumeMs }),
  offContinuationMs: Math.abs(afterResumeMs - (pausedAtMs + resumedForMs)),
});

/**
 * The pause row's input: the paused positions, the frames read in the 1 500 ms after the resume, and whether the
 * browser refused the resume (absent: it did not). Optional here, where `startResult` requires it, because the older
 * reviewed tests of the pause row give none.
 */
type PauseRowInput = PausedPositions & GapInput & { isRefused?: boolean };

/**
 * The larger of how far the narration moved while paused and the largest gap of the frames after the resume, every
 * frame counted (FR-024 since 2026-12-07); without a frame after the resume, not measured. A refused resume fails,
 * whatever its value, as a refused start does.
 */
export const pauseResult = ({
  records,
  narrationStartMs,
  isRefused = false,
  ...positions
}: PauseRowInput): TimingResult => {
  const resumedGapMs = largestGapMs(records, narrationStartMs);
  return resultOf(
    TimingRow.Pause,
    resumedGapMs === undefined ? undefined : Math.max(movedWhilePausedMsOf(positions), resumedGapMs),
    isRefused,
  );
};

/** The largest gap after each seek, counting only records after the narration finished seeking. */
export const seekResult = ({ seeks, narrationStartMs }: { seeks: TimingRecord[][]; narrationStartMs: number }) => {
  const gapsMs = seeks.flatMap((records) => {
    const seekGapMs = largestGapMs(settledRecords(records), narrationStartMs);
    return seekGapMs === undefined ? [] : [seekGapMs];
  });
  const isEverySeekMeasured = seeks.length >= SEEK_COUNT && gapsMs.length === seeks.length;
  return resultOf(TimingRow.Seek, isEverySeekMeasured ? largestOf(gapsMs) : undefined);
};

/**
 * The time from close until the narration is silent and stays so. A check is silent when the element is paused and its
 * position is not ahead of the check before it (the first check: of the position at close). The value needs a last
 * check at least 300 ms after the first check from which every check is silent.
 */
export const closeResult = ({ positionAtCloseMs, checks }: { positionAtCloseMs: number; checks: CloseCheck[] }) => {
  if (checks.length === 0) return resultOf(TimingRow.Close, undefined);
  const isSilent = checks.map(
    ({ isPaused, positionMs }, index) => isPaused && positionMs <= (checks[index - 1]?.positionMs ?? positionAtCloseMs),
  );
  const silentSinceMs = checks.slice(isSilent.lastIndexOf(false) + 1).map(({ sinceCloseMs }) => sinceCloseMs);
  if (silentSinceMs.length === 0) return failed(resultOf(TimingRow.Close, undefined));
  const firstSilentMs = Math.min(...silentSinceMs);
  const hasStayedSilent = Math.max(...silentSinceMs) - firstSilentMs >= SILENT_FOR_MS;
  return resultOf(TimingRow.Close, hasStayedSilent ? firstSilentMs : undefined);
};

/** The largest move of the story time across the narration's waits; no wait is "not measured". */
export const stallResult = (waits: StallWait[]): TimingResult =>
  resultOf(
    TimingRow.Stall,
    largestOf(waits.map(({ waitingStoryMs, playingStoryMs }) => Math.abs(playingStoryMs - waitingStoryMs))),
  );

/** A row's label and limit, from the app's translation file: the table shows them also before the row has a result. */
export const timingRowTexts = (row: TimingRow) => ({
  row: i18n.t(TIMING_ROW_KEYS[row]),
  limit: i18n.t("timingCheck.milliseconds", { value: TIMING_LIMITS_MS[row] }),
});

/** The texts of a row with its result: the table shows them, the text to copy holds them. */
export const timingResultTexts = ({ row, valueMs, verdict, isRefused }: TimingResult) => {
  const value =
    valueMs === undefined ? i18n.t("timingCheck.noValue") : i18n.t("timingCheck.milliseconds", { value: valueMs });
  return {
    ...timingRowTexts(row),
    value: isRefused
      ? i18n.t(row === TimingRow.Pause ? "timingCheck.refusedResumeValue" : "timingCheck.refusedValue", { value })
      : value,
    verdict: i18n.t(VERDICT_KEYS[verdict]),
  };
};

/** The browser's description and one line per row, to copy in one piece (FR-026). */
export const timingReportText = ({ browser, results }: { browser: string; results: TimingResult[] }): string =>
  [
    i18n.t("timingCheck.reportTitle"),
    i18n.t("timingCheck.reportBrowser", { browser }),
    ...results.map((result) => i18n.t("timingCheck.reportLine", timingResultTexts(result))),
  ].join("\n");
