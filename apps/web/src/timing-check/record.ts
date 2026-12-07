import type { SoundEvent } from "../enums/index.js";
import i18n from "../i18n.js";
import {
  gapMs,
  largestGapMs,
  pauseDistancesMs,
  type PauseInput,
  settledRecords,
  type TimingRecord,
} from "./measure.js";

// Spec 005 FR-031, plan "The timing check's record": what the run collected about the moments the start, pause and
// seek rows measure, and the lines the text to copy ends with. The lines are a plain calculation from the collected
// data: no DOM, no clock, no browser. Times count from a moment's command, positions from its base, in whole
// milliseconds; the largest gap of a moment is the row's own rule from `measure.ts`.

/** A frame the run read: when, and the row's reading. */
export type RecordFrame = TimingRecord & { atMs: number };

/** A report of the sound element, with the clock's story time right before and right after the control passed it on. */
export type RecordReport = {
  atMs: number;
  event: SoundEvent;
  /** The element's position after the control passed the report on. */
  narrationMs: number;
  storyBeforeMs: number;
  storyAfterMs: number;
};

/** The start, the resume or a seek: from its command on. */
export type RecordMoment = {
  commandAtMs: number;
  /** The narration position the command asks for. */
  baseMs: number;
  /** Whether the element could play on when the command was given (`readyState` `HAVE_FUTURE_DATA` or more). */
  hasEnoughData: boolean;
  frames: RecordFrame[];
  reports: RecordReport[];
};

export type ResumeMoment = RecordMoment & {
  /** The input of the pause's two older values, "moved while paused" and "off an unbroken continuation". */
  pause: PauseInput;
  /** Whether the control set the element's position before it played again. */
  isPositionSet: boolean;
};

/** The time between the run's pause and its play; positions are the narration's own. */
export type PausedTime = { commandAtMs: number; pausedAtMs: number; beforeResumeMs: number; reports: RecordReport[] };

/** The record of a main run; a part the run never reached is absent. */
export type RunRecord = {
  narrationStartMs: number;
  start?: RecordMoment;
  paused?: PausedTime;
  resume?: ResumeMoment;
  seeks: RecordMoment[];
};

/** Where a moment's times and positions count from. */
type Origin = { commandAtMs: number; baseMs: number; narrationStartMs: number };

/** What a moment's head needs beyond the moment: its name and the frames its largest gap is taken over. */
type MomentSummary = { name: string; counted: RecordFrame[]; narrationStartMs: number };

/** An entry of a moment's line and the time it is listed at. */
type Entry = { atMs: number; text: string };

const LISTED_FRAMES = 30;
const LISTED_REPORTS = 40;

/** The texts of a moment's or the paused time's entries, joined by the record's separator. */
const joinedEntries = (texts: string[]): string => texts.join(i18n.t("timingCheck.record.separator"));

const millisecondsText = (valueMs: number): string =>
  i18n.t("timingCheck.milliseconds", { value: Math.round(valueMs) });

const yesNoText = (isYes: boolean): string => i18n.t(isYes ? "timingCheck.record.yes" : "timingCheck.record.no");

/** The parts of an entry against the origin: time, the element's position and a story time as narration positions. */
const timeOf = (atMs: number, { commandAtMs }: Origin): number => Math.round(atMs - commandAtMs);
const positionOf = (narrationMs: number, { baseMs }: Origin): number => Math.round(narrationMs - baseMs);
const clockOf = (storyMs: number, origin: Origin): number => positionOf(storyMs - origin.narrationStartMs, origin);

const frameEntry = ({ atMs, storyMs, narrationMs, isSeeking }: RecordFrame, origin: Origin): Entry => ({
  atMs,
  text: i18n.t(isSeeking ? "timingCheck.record.seekingFrame" : "timingCheck.record.frame", {
    time: timeOf(atMs, origin),
    narration: positionOf(narrationMs, origin),
    clock: clockOf(storyMs, origin),
  }),
});

const reportEntry = ({ atMs, event, narrationMs, storyBeforeMs, storyAfterMs }: RecordReport, origin: Origin) => ({
  atMs,
  text: i18n.t("timingCheck.record.report", {
    time: timeOf(atMs, origin),
    event,
    narration: positionOf(narrationMs, origin),
    before: clockOf(storyBeforeMs, origin),
    after: clockOf(storyAfterMs, origin),
  }),
});

/** The first 40 reports as entries, and the texts that say how many more were cut. */
const listedReports = (reports: RecordReport[], origin: Origin) => ({
  entries: reports.slice(0, LISTED_REPORTS).map((report) => reportEntry(report, origin)),
  cut:
    reports.length > LISTED_REPORTS
      ? [i18n.t("timingCheck.record.cut", { more: reports.length - LISTED_REPORTS })]
      : [],
});

/** A moment's head and its entries in time order: the first 30 frames, the worst frame, the first 40 reports. */
const momentLines = (moment: RecordMoment, { name, counted, narrationStartMs }: MomentSummary): [string, string] => {
  const origin = { ...moment, narrationStartMs };
  const largestMs = largestGapMs(counted, narrationStartMs);
  const worst = counted.find((frame) => gapMs(frame, narrationStartMs) === largestMs);
  const firstFrames = moment.frames.slice(0, LISTED_FRAMES);
  const frames = worst && !firstFrames.includes(worst) ? [...firstFrames, worst] : firstFrames;
  const reports = listedReports(moment.reports, origin);
  const entries = [...frames.map((frame) => frameEntry(frame, origin)), ...reports.entries]
    .sort((first, second) => first.atMs - second.atMs)
    .map(({ text }) => text);
  const noValue = i18n.t("timingCheck.noValue");
  return [
    i18n.t("timingCheck.record.head", {
      name,
      gap: largestMs === undefined ? noValue : millisecondsText(largestMs),
      at: worst ? millisecondsText(worst.atMs - moment.commandAtMs) : noValue,
      hasEnoughData: yesNoText(moment.hasEnoughData),
    }),
    i18n.t("timingCheck.record.entries", { entries: joinedEntries([...entries, ...reports.cut]) }),
  ];
};

const resumeLines = (resume: ResumeMoment, narrationStartMs: number): string[] => {
  const [head, entries] = momentLines(resume, {
    name: i18n.t("timingCheck.record.names.resume"),
    counted: resume.frames,
    narrationStartMs,
  });
  const { movedWhilePausedMs, offContinuationMs } = pauseDistancesMs(resume.pause);
  return [
    i18n.t("timingCheck.record.resumeHead", {
      head,
      moved: millisecondsText(movedWhilePausedMs),
      off: millisecondsText(offContinuationMs),
      isPositionSet: yesNoText(resume.isPositionSet),
    }),
    entries,
  ];
};

const pausedLine = ({ commandAtMs, pausedAtMs, beforeResumeMs, reports }: PausedTime, narrationStartMs: number) => {
  const listed = listedReports(reports, { commandAtMs, baseMs: 0, narrationStartMs });
  const texts = [...listed.entries.map(({ text }) => text), ...listed.cut];
  return i18n.t("timingCheck.record.paused", {
    name: i18n.t("timingCheck.record.names.paused"),
    pausedAt: millisecondsText(pausedAtMs),
    beforeResume: millisecondsText(beforeResumeMs),
    reports: texts.length > 0 ? joinedEntries(texts) : i18n.t("timingCheck.noValue"),
  });
};

/** The record's lines in the order of the run: start, paused, resume, the seeks; nothing for a part not reached. */
export const runRecordLines = ({ narrationStartMs, start, paused, resume, seeks }: RunRecord): string[] => [
  ...(start
    ? momentLines(start, { name: i18n.t("timingCheck.record.names.start"), counted: start.frames, narrationStartMs })
    : []),
  ...(paused ? [pausedLine(paused, narrationStartMs)] : []),
  ...(resume ? resumeLines(resume, narrationStartMs) : []),
  ...seeks.flatMap((seek, index) =>
    momentLines(seek, {
      name: i18n.t("timingCheck.record.names.seek", { number: index + 1 }),
      counted: settledRecords(seek.frames),
      narrationStartMs,
    }),
  ),
];
