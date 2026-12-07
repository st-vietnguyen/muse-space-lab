import {
  ClockStatus,
  createStoryClock,
  createStoryPlayback,
  type NarrationElement,
  type Reading,
  type StoryClock,
  type StoryPlayback,
} from "@musespace/story-runtime";

import { SoundEvent, TimingPhase, TimingRow } from "../enums/index.js";
import {
  type CloseCheck,
  closeResult,
  inStepResult,
  type PauseInput,
  pauseResult,
  seekResult,
  stallResult,
  type StallWait,
  startResult,
  type TimingResult,
} from "./measure.js";
import type { NarratedSample } from "./narrated-sample.js";
import type { RecordFrame, RecordMoment, RecordReport, RunRecord } from "./record.js";

// Spec 005 FR-023 to FR-025, plan "The timing check's run": the run drives the clock and the narration control the
// player uses, and reads every step from one frame loop that compares the time with the step's planned time; nothing
// is scheduled with a timer (CLAUDE.md §3 rule 8). Each frame records one clock reading and the sound element's
// position; `measure.ts` turns the records into rows. What the run needs from the browser comes in as one parameter,
// so that the tests drive the frames and the time themselves. The run also collects the record of FR-031 from the same
// frames and the element's own reports, and puts it into the state with the result that ends the main run.

type TimingResults = Partial<Record<TimingRow, TimingResult>>;
export type TimingState = { phase: TimingPhase; results: TimingResults; record?: RunRecord };

/**
 * A sound element of the run: what the narration control uses, whether it seeks, how much of its file it holds, and
 * how its file is given up.
 */
export type TimingAudio = NarrationElement & {
  readonly seeking: boolean;
  readonly readyState: number;
  removeAttribute(name: string): void;
  load(): void;
};

/** What the run takes from the browser; the page gives the browser's own, the tests simulated ones. */
export type TimingRunBrowser = {
  /** A new sound element that loads the file at `url`. */
  createAudio: (url: string) => TimingAudio;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (request: number) => void;
  /** The time in milliseconds, as `performance.now()` gives it. */
  now: () => number;
  /** The page's address, against which the sound file's address is read. */
  pageUrl: string;
  /** A value the stall step's address has never had, so that the browser loads the file afresh (FR-025). */
  uniqueValue: () => string;
};

export type TimingRun = {
  /** Loads the sound file and runs the main steps: start, in step, pause, seek, close. */
  start(): void;
  /** After a refused start: plays on (a user action), measures the first second again and goes on. */
  continueAfterRefusal(): void;
  /** Loads the sound file afresh, plays it from `S` and measures every wait for data until `endStall`. */
  measureStall(): void;
  skipStall(): void;
  endStall(): void;
  /** Stops the frame loop, silences the sound element in use and gives its file up. */
  dispose(): void;
};

type TimingRunInput = {
  sample: NarratedSample;
  browser: TimingRunBrowser;
  onChange: (state: TimingState) => void;
};

/** A step of the main run: it starts with `begin` and is asked at every frame whether it is done. */
type Step = { begin: (nowMs: number) => void; isDoneAt: (nowMs: number) => boolean };
/** The steps of the main run still to come, the current one first. */
type Steps = [Step, ...Step[]];

/** The narration in use: its element, the control that keeps it on the clock, and how the run lets it go. */
type Narration = { audio: TimingAudio; playback: StoryPlayback; release: () => void };

type Listener = [string, () => void];
/** The run's listeners on a narration's element: those added before the narration control, and those after it. */
type NarrationListeners = { before: Listener[]; after: Listener[] };

/** The record's reports: where they go now (`undefined`: nowhere), and its listeners on the element. */
type ReportLog = {
  collectInto: (reports: RecordReport[] | undefined) => void;
  listenersOf: (audio: TimingAudio, clock: StoryClock) => NarrationListeners;
};

/** The resume's moment from its command on, before its 1 500 ms have passed. */
type Resumed = RecordMoment & { isPositionSet: boolean };

/** A wait of the stall step: the story time before it, and whether the narration has played again since. */
type OpenWait = { waitingStoryMs: number; hasPlayedAgain: boolean };

/** The story time the start step seeks to before `S`. */
const LEAD_IN_MS = 1_000;
/** The start row's records: the narration's first second. */
const FIRST_SECOND_MS = 1_000;
const IN_STEP_MS = 10_000;
const PAUSED_MS = 3_000;
const RESUMED_MS = 1_500;
/** The seek targets as narration positions: forwards, past the middle, and backwards; one not on a whole second. */
const SEEK_TARGETS_MS = [20_020, 41_000, 7_500];
const SEEK_STEP_MS = 1_500;
/** How long the narration is checked after close at most, when it does not go silent and stay so before. */
const CLOSE_LOOK_MS = 1_000;
const STALL_STEP_MS = 60_000;
/** The query that makes the stall step's address one the browser has not loaded before. */
const STALL_QUERY = "stall";

/** `HTMLMediaElement.HAVE_FUTURE_DATA`: from this `readyState` on, the element can play on. */
const HAVE_FUTURE_DATA = 3;

const positionMsOf = (audio: TimingAudio): number => audio.currentTime * 1_000;
const hasEnoughDataOf = (audio: TimingAudio): boolean => audio.readyState >= HAVE_FUTURE_DATA;

// The record's reports (plan "The timing check's record"): for each event one listener added before the narration
// control, which reads only the clock, and one added after it, which reads the element and the clock again. The
// browser calls them in the order they were added, so the pair brackets the control's own. Both read the clock
// through its own `read()`, never through the control's, which could write the position, play or pause.
const createReportLog = (now: () => number): ReportLog => {
  let collected: RecordReport[] | undefined;
  return {
    collectInto: (reports) => {
      collected = reports;
    },
    listenersOf: (audio, clock) => {
      const pairs = Object.values(SoundEvent).map((event): [Listener, Listener] => {
        let storyBeforeMs = 0;
        const readBefore = (): void => {
          storyBeforeMs = clock.read().timeMs;
        };
        const readAfter = (): void => {
          collected?.push({
            atMs: now(),
            event,
            narrationMs: positionMsOf(audio),
            storyBeforeMs,
            storyAfterMs: clock.read().timeMs,
          });
        };
        return [
          [event, readBefore],
          [event, readAfter],
        ];
      });
      return { before: pairs.map(([before]) => before), after: pairs.map(([, after]) => after) };
    },
  };
};

export const createTimingRun = ({
  sample: { story, narrationStartMs, narrationUrl },
  browser,
  onChange,
}: TimingRunInput): TimingRun => {
  const { now } = browser;
  let state: TimingState = { phase: TimingPhase.Ready, results: {} };
  let narration: Narration | null = null;
  let frameRequest = 0;
  let isLooping = false;

  const update = (change: Partial<TimingState>): void => {
    state = { ...state, ...change };
    onChange(state);
  };
  const keep = (result: TimingResult, change: Partial<TimingState> = {}): void =>
    update({ results: { ...state.results, [result.row]: result }, ...change });

  const runFrames = (handleFrame: (nowMs: number) => void): void => {
    const loop = (): void => {
      handleFrame(now());
      if (isLooping) frameRequest = browser.requestFrame(loop);
    };
    isLooping = true;
    frameRequest = browser.requestFrame(loop);
  };
  const stopFrames = (): void => {
    isLooping = false;
    browser.cancelFrame(frameRequest);
  };

  const releaseNarration = (): void => {
    narration?.release();
    narration = null;
  };

  const handleError = (): void => {
    stopFrames();
    releaseNarration();
    update({ phase: TimingPhase.RunFailed });
  };

  // A narration on a clock of its own; `release` silences it, stops its listeners and gives its file up (FR-008).
  const openNarration = (
    url: string,
    listenersOf: (audio: TimingAudio, clock: StoryClock) => NarrationListeners,
  ): Narration => {
    const audio = browser.createAudio(url);
    const clock = createStoryClock(story, now);
    const { before, after } = listenersOf(audio, clock);
    const addListeners = (listeners: Listener[]): void =>
      listeners.forEach(([type, listener]) => audio.addEventListener(type, listener));
    addListeners(before);
    const playback = createStoryPlayback(story, clock, audio);
    const listenersAfter: Listener[] = [["error", handleError], ...after];
    addListeners(listenersAfter);
    const allListeners = [...before, ...listenersAfter];
    const release = (): void => {
      allListeners.forEach(([type, listener]) => audio.removeEventListener(type, listener));
      playback.dispose();
      audio.removeAttribute("src");
      audio.load();
    };
    narration = { audio, playback, release };
    return narration;
  };

  const mainSteps = ({ audio, playback }: Narration, reportLog: ReportLog): Steps => {
    const record: RunRecord = { narrationStartMs, seeks: [] };
    const frameOf = (reading: Reading, nowMs: number): RecordFrame => ({
      atMs: nowMs,
      storyMs: reading.timeMs,
      narrationMs: positionMsOf(audio),
      isSeeking: audio.seeking,
    });
    /** A moment from its command at `nowMs`; its reports are collected from now on. */
    const momentFrom = (nowMs: number, baseMs: number, hasEnoughData: boolean): RecordMoment => {
      const moment: RecordMoment = { commandAtMs: nowMs, baseMs, hasEnoughData, frames: [], reports: [] };
      reportLog.collectInto(moment.reports);
      return moment;
    };

    let isRefused = false;
    let startFrames: RecordFrame[] = [];
    let narrationFromMs: number | undefined;
    const start: Step = {
      // After a refusal the clock stands where the control paused it, and "Continue" plays on from there.
      begin: () => {
        if (!isRefused) playback.seek(narrationStartMs - LEAD_IN_MS);
        startFrames = [];
        narrationFromMs = undefined;
        reportLog.collectInto(undefined);
        playback.play();
      },
      isDoneAt: (nowMs) => {
        // Read before the control acts on this frame's reading, which may be the narration's start.
        const hasEnoughData = hasEnoughDataOf(audio);
        const reading = playback.read();
        // The control pauses the clock when the browser refuses to start the narration (FR-010).
        if (reading.status === ClockStatus.Paused) {
          isRefused = true;
          keep(startResult({ records: startFrames, narrationStartMs, isRefused }));
          stopFrames();
          update({ phase: TimingPhase.Refused });
          return false;
        }
        if (reading.narrationMs === undefined) return false;
        if (narrationFromMs === undefined) {
          narrationFromMs = nowMs;
          record.start = momentFrom(nowMs, 0, hasEnoughData);
          startFrames = record.start.frames;
        }
        startFrames.push(frameOf(reading, nowMs));
        if (nowMs - narrationFromMs < FIRST_SECOND_MS) return false;
        keep(startResult({ records: startFrames, narrationStartMs, isRefused }));
        return true;
      },
    };

    const inStepFrames: RecordFrame[] = [];
    let inStepFromMs = 0;
    const inStep: Step = {
      begin: (nowMs) => {
        inStepFromMs = nowMs;
        reportLog.collectInto(undefined);
      },
      isDoneAt: (nowMs) => {
        inStepFrames.push(frameOf(playback.read(), nowMs));
        if (nowMs - inStepFromMs < IN_STEP_MS) return false;
        keep(inStepResult({ records: inStepFrames, narrationStartMs }));
        return true;
      },
    };

    let pausedFromMs = 0;
    let pausedAtMs = 0;
    let beforeResumeMs = 0;
    const pausedReports: RecordReport[] = [];
    let resumed: Resumed | undefined;
    // Nothing but a refused resume pauses the clock in the resumed time: the control pauses it then (FR-010, FR-024).
    let isResumeRefused = false;
    const pause: Step = {
      begin: (nowMs) => {
        playback.pause();
        pausedAtMs = positionMsOf(audio);
        pausedFromMs = nowMs;
        reportLog.collectInto(pausedReports);
      },
      isDoneAt: (nowMs) => {
        const reading = playback.read();
        if (resumed === undefined) {
          if (nowMs - pausedFromMs >= PAUSED_MS) {
            beforeResumeMs = positionMsOf(audio);
            record.paused = { commandAtMs: pausedFromMs, pausedAtMs, beforeResumeMs, reports: pausedReports };
            const moment = momentFrom(nowMs, pausedAtMs, hasEnoughDataOf(audio));
            playback.play();
            // Writing the position makes the element seek at once.
            resumed = { ...moment, isPositionSet: audio.seeking };
          }
          return false;
        }
        resumed.frames.push(frameOf(reading, nowMs));
        if (reading.status === ClockStatus.Paused) isResumeRefused = true;
        const resumedForMs = nowMs - resumed.commandAtMs;
        if (resumedForMs < RESUMED_MS) return false;
        const input: PauseInput = { pausedAtMs, beforeResumeMs, afterResumeMs: positionMsOf(audio), resumedForMs };
        record.resume = { ...resumed, pause: input };
        keep(
          pauseResult({
            pausedAtMs,
            beforeResumeMs,
            records: resumed.frames,
            narrationStartMs,
            isRefused: isResumeRefused,
          }),
        );
        return true;
      },
    };

    const targetsMs = [...SEEK_TARGETS_MS];
    let seekFrames: RecordFrame[] = [];
    let seekFromMs = 0;
    // Seeks to the next target; false when every target is done.
    const seekNext = (nowMs: number): boolean => {
      const targetMs = targetsMs.shift();
      if (targetMs === undefined) return false;
      const moment = momentFrom(nowMs, targetMs, hasEnoughDataOf(audio));
      record.seeks.push(moment);
      seekFrames = moment.frames;
      seekFromMs = nowMs;
      playback.seek(narrationStartMs + targetMs);
      return true;
    };
    const seek: Step = {
      begin: seekNext,
      isDoneAt: (nowMs) => {
        seekFrames.push(frameOf(playback.read(), nowMs));
        if (nowMs - seekFromMs < SEEK_STEP_MS || seekNext(nowMs)) return false;
        keep(seekResult({ seeks: record.seeks.map(({ frames }) => frames), narrationStartMs }));
        return true;
      },
    };

    const checks: CloseCheck[] = [];
    let positionAtCloseMs = 0;
    let closedFromMs = 0;
    const checkSilence = (nowMs: number): void => {
      checks.push({ sinceCloseMs: nowMs - closedFromMs, isPaused: audio.paused, positionMs: positionMsOf(audio) });
    };
    const close: Step = {
      begin: (nowMs) => {
        positionAtCloseMs = positionMsOf(audio);
        closedFromMs = nowMs;
        releaseNarration();
        checkSilence(nowMs);
      },
      isDoneAt: (nowMs) => {
        checkSilence(nowMs);
        const result = closeResult({ positionAtCloseMs, checks });
        if (result.valueMs === undefined && nowMs - closedFromMs < CLOSE_LOOK_MS) return false;
        // The record reaches the state once, with the result that ends the main run.
        keep(result, { record });
        return true;
      },
    };

    return [start, inStep, pause, seek, close];
  };

  // The main run's steps, one after the other: each frame asks the current step whether it is done; after the last one
  // the frame loop stops and the stall step is offered.
  let steps: Steps;
  const handleMainFrame = (nowMs: number): void => {
    const [step, nextStep, ...laterSteps] = steps;
    if (!step.isDoneAt(nowMs)) return;
    if (nextStep) {
      steps = [nextStep, ...laterSteps];
      nextStep.begin(nowMs);
      return;
    }
    stopFrames();
    update({ phase: TimingPhase.StallOffered });
  };

  // The stall step (FR-025): a wait runs from the story time of the last frame before the element's `waiting` to the
  // story time of the first frame after its `playing`.
  const waits: StallWait[] = [];
  const endStall = (): void => {
    stopFrames();
    releaseNarration();
    keep(stallResult(waits));
    update({ phase: TimingPhase.Done });
  };

  return {
    start: () => {
      update({ phase: TimingPhase.Loading });
      const reportLog = createReportLog(now);
      const handleCanPlay = (): void => {
        // The element fires `canplay` again after every seek; the run starts once.
        opened.audio.removeEventListener("canplay", handleCanPlay);
        steps = mainSteps(opened, reportLog);
        update({ phase: TimingPhase.Running });
        steps[0].begin(now());
        runFrames(handleMainFrame);
      };
      const opened = openNarration(narrationUrl, (audio, clock) => {
        const { before, after } = reportLog.listenersOf(audio, clock);
        return { before, after: [...after, ["canplay", handleCanPlay]] };
      });
    },
    continueAfterRefusal: () => {
      update({ phase: TimingPhase.Running });
      // Called from the tester's click, so the browser counts it as the user action it asked for.
      steps[0].begin(now());
      runFrames(handleMainFrame);
    },
    measureStall: () => {
      const url = new URL(narrationUrl, browser.pageUrl);
      url.searchParams.set(STALL_QUERY, browser.uniqueValue());
      // The browser reports `waiting` at once for a file it has not loaded, also on a fast connection; the player
      // never has that wait (it starts once the file can play), so a wait counts only after the narration has played.
      let hasPlayed = false;
      let openWait: OpenWait | undefined;
      let lastStoryMs = 0;
      const handleWaiting = (): void => {
        if (!hasPlayed) return;
        openWait = { waitingStoryMs: openWait?.waitingStoryMs ?? lastStoryMs, hasPlayedAgain: false };
      };
      const handlePlaying = (): void => {
        hasPlayed = true;
        if (openWait) openWait.hasPlayedAgain = true;
      };
      const { playback } = openNarration(url.href, () => ({
        before: [],
        after: [
          [SoundEvent.Waiting, handleWaiting],
          [SoundEvent.Playing, handlePlaying],
        ],
      }));
      update({ phase: TimingPhase.Stalling });
      // Played from the tester's click itself, so that a browser that wants a user action for sound accepts it.
      playback.seek(narrationStartMs);
      playback.play();
      lastStoryMs = playback.read().timeMs;
      const stallFromMs = now();
      runFrames((nowMs) => {
        const { timeMs } = playback.read();
        if (openWait?.hasPlayedAgain) {
          waits.push({ waitingStoryMs: openWait.waitingStoryMs, playingStoryMs: timeMs });
          openWait = undefined;
        }
        lastStoryMs = timeMs;
        if (nowMs - stallFromMs >= STALL_STEP_MS) endStall();
      });
    },
    skipStall: () => {
      keep(stallResult([]));
      update({ phase: TimingPhase.Done });
    },
    endStall,
    dispose: () => {
      stopFrames();
      releaseNarration();
    },
  };
};
