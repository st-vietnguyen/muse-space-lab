import {
  ClockStatus,
  createStoryClock,
  createStoryPlayback,
  type NarrationElement,
  NarrationReportType,
  type Reading,
  type StoryPlayback,
} from "@musespace/story-runtime";

import { TimingPhase, TimingRow } from "../enums/index.js";
import {
  type CloseCheck,
  closeResult,
  inStepResult,
  pauseResult,
  seekResult,
  stallResult,
  type StallWait,
  startResult,
  type TimingRecord,
  type TimingResult,
} from "./measure.js";
import type { NarratedSample } from "./narrated-sample.js";

// Spec 005 FR-023 to FR-025, plan "The timing check's run": the run drives the clock and the narration control the
// player uses, and reads every step from one frame loop that compares the time with the step's planned time; nothing
// is scheduled with a timer (CLAUDE.md §3 rule 8). Each frame records one clock reading and the sound element's
// position; `measure.ts` turns the records into rows. What the run needs from the browser comes in as one parameter,
// so that the tests drive the frames and the time themselves.

export type TimingResults = Partial<Record<TimingRow, TimingResult>>;
export type TimingState = { phase: TimingPhase; results: TimingResults };

/** A sound element of the run: what the narration control uses, whether it seeks, and how its file is given up. */
export type TimingAudio = NarrationElement & {
  readonly seeking: boolean;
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

const positionMsOf = (audio: TimingAudio): number => audio.currentTime * 1_000;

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
  const keep = (result: TimingResult): void => update({ results: { ...state.results, [result.row]: result } });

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
  const openNarration = (url: string, listeners: [string, () => void][]): Narration => {
    const audio = browser.createAudio(url);
    const clock = createStoryClock(story, now);
    const playback = createStoryPlayback(story, clock, audio);
    const allListeners: [string, () => void][] = [["error", handleError], ...listeners];
    allListeners.forEach(([type, listener]) => audio.addEventListener(type, listener));
    const release = (): void => {
      allListeners.forEach(([type, listener]) => audio.removeEventListener(type, listener));
      playback.dispose();
      audio.removeAttribute("src");
      audio.load();
    };
    narration = { audio, playback, release };
    return narration;
  };

  const mainSteps = ({ audio, playback, release }: Narration): Steps => {
    const recordOf = (reading: Reading): TimingRecord => ({
      storyMs: reading.timeMs,
      narrationMs: positionMsOf(audio),
      isSeeking: audio.seeking,
    });

    let isRefused = false;
    let startRecords: TimingRecord[] = [];
    let narrationFromMs: number | undefined;
    const start: Step = {
      // After a refusal the clock stands where the control paused it, and "Continue" plays on from there.
      begin: () => {
        if (!isRefused) playback.seek(narrationStartMs - LEAD_IN_MS);
        startRecords = [];
        narrationFromMs = undefined;
        playback.play();
      },
      isDoneAt: (nowMs) => {
        const reading = playback.read();
        // The control pauses the clock when the browser refuses to start the narration (FR-010).
        if (reading.status === ClockStatus.Paused) {
          isRefused = true;
          keep(startResult({ records: startRecords, narrationStartMs, isRefused }));
          stopFrames();
          update({ phase: TimingPhase.Refused });
          return false;
        }
        if (reading.narrationMs === undefined) return false;
        narrationFromMs ??= nowMs;
        startRecords.push(recordOf(reading));
        if (nowMs - narrationFromMs < FIRST_SECOND_MS) return false;
        keep(startResult({ records: startRecords, narrationStartMs, isRefused }));
        return true;
      },
    };

    const inStepRecords: TimingRecord[] = [];
    let inStepFromMs = 0;
    const inStep: Step = {
      begin: (nowMs) => {
        inStepFromMs = nowMs;
      },
      isDoneAt: (nowMs) => {
        inStepRecords.push(recordOf(playback.read()));
        if (nowMs - inStepFromMs < IN_STEP_MS) return false;
        keep(inStepResult({ records: inStepRecords, narrationStartMs }));
        return true;
      },
    };

    let pausedFromMs = 0;
    let pausedAtMs = 0;
    let beforeResumeMs = 0;
    let resumedFromMs: number | undefined;
    const pause: Step = {
      begin: (nowMs) => {
        playback.pause();
        pausedAtMs = positionMsOf(audio);
        pausedFromMs = nowMs;
      },
      isDoneAt: (nowMs) => {
        playback.read();
        if (resumedFromMs === undefined) {
          if (nowMs - pausedFromMs >= PAUSED_MS) {
            beforeResumeMs = positionMsOf(audio);
            playback.play();
            resumedFromMs = nowMs;
          }
          return false;
        }
        const resumedForMs = nowMs - resumedFromMs;
        if (resumedForMs < RESUMED_MS) return false;
        keep(pauseResult({ pausedAtMs, beforeResumeMs, afterResumeMs: positionMsOf(audio), resumedForMs }));
        return true;
      },
    };

    const seeks: TimingRecord[][] = [];
    const targetsMs = [...SEEK_TARGETS_MS];
    let seekRecords: TimingRecord[] = [];
    let seekFromMs = 0;
    // Seeks to the next target; false when every target is done.
    const seekNext = (nowMs: number): boolean => {
      const targetMs = targetsMs.shift();
      if (targetMs === undefined) return false;
      seekRecords = [];
      seeks.push(seekRecords);
      seekFromMs = nowMs;
      playback.seek(narrationStartMs + targetMs);
      return true;
    };
    const seek: Step = {
      begin: seekNext,
      isDoneAt: (nowMs) => {
        seekRecords.push(recordOf(playback.read()));
        if (nowMs - seekFromMs < SEEK_STEP_MS || seekNext(nowMs)) return false;
        keep(seekResult({ seeks, narrationStartMs }));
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
        release();
        narration = null;
        checkSilence(nowMs);
      },
      isDoneAt: (nowMs) => {
        checkSilence(nowMs);
        const result = closeResult({ positionAtCloseMs, checks });
        if (result.valueMs === undefined && nowMs - closedFromMs < CLOSE_LOOK_MS) return false;
        keep(result);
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
      const handleCanPlay = (): void => {
        // The element fires `canplay` again after every seek; the run starts once.
        opened.audio.removeEventListener("canplay", handleCanPlay);
        steps = mainSteps(opened);
        update({ phase: TimingPhase.Running });
        steps[0].begin(now());
        runFrames(handleMainFrame);
      };
      const opened = openNarration(narrationUrl, [["canplay", handleCanPlay]]);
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
      const { playback } = openNarration(url.href, [
        [NarrationReportType.Waiting, handleWaiting],
        [NarrationReportType.Playing, handlePlaying],
      ]);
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
