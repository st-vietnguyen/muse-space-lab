import type { Story } from "@musespace/story-schema";

import type { NarrationReport, Reading, StoryClock } from "./clock.js";
import { ClockStatus, NarrationReportType } from "./enums/index.js";

// The part of the browser's sound element the narration control uses; `HTMLAudioElement` fits it. `currentTime` is in
// seconds.
export type NarrationElement = {
  currentTime: number;
  readonly paused: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

export type StoryPlayback = {
  /** The clock's reading; also starts or silences the narration as the reading asks. */
  read(): Reading;
  play(): void;
  pause(): void;
  seek(timeMs: number): void;
  restart(): void;
  /** Silences the narration and stops listening to it; the clock is the caller's and stays as it is. */
  dispose(): void;
};

// The types of the reports that carry the element's position.
type PositionReportType = Exclude<NarrationReport["type"], NarrationReportType.Waiting>;

// The name of the rejection a browser gives when it refuses to start sound without a user action.
const REFUSED_START_ERROR = "NotAllowedError";

// How far the element may stand from the reading's narration position and still start where it stands. Writing the
// position is a seek, after which a browser holds the position for a while (about 80 ms in the test browser); within
// the tolerance the element is not moved, and its `playing` report brings the clock to it. 50 ms is half of AC-07's
// limit of 100 ms for narration and picture in step.
const START_POSITION_TOLERANCE_MS = 50;

// How far the clock may run from the playing element before a reading brings it to the element (HLD 6.5, spec 005
// FR-032). A browser can hold the element's position for a while after a start, a resume or a seek without saying that
// it waits, and reports it only every 250 ms (Safari), so the clock ran on alone in between. The owner chose 50 ms so
// that no frame shows picture and narration further apart (answer of 2026-12-07).
const FOLLOW_TOLERANCE_MS = 50;

// Whether the narration may sound while the clock has this status.
const IS_AUDIBLE_STATUS = {
  [ClockStatus.Paused]: false,
  [ClockStatus.Playing]: true,
  [ClockStatus.Buffering]: true,
  [ClockStatus.Finished]: false,
} as const satisfies Record<ClockStatus, boolean>;

// Spec 005 FR-001 to FR-008, FR-010: keeps a sound element in line with the story clock (HLD 6.5). The element's
// events go to the clock as reports; every reading and every command starts the element when the reading wants the
// narration and it is paused, pauses it when the reading does not, and, while the story plays and the element plays,
// reports the element's position to the clock when the two are further apart than the follow tolerance (FR-032).
// Nothing is scheduled (CLAUDE.md §3 rule 8).
// Without narration, or without an element, the commands and readings are the clock's and no element is touched.
export function createStoryPlayback(
  story: Story,
  clock: StoryClock,
  narration: NarrationElement | null,
): StoryPlayback {
  if (!story.narration || !narration) {
    return {
      read: () => clock.read(),
      play: () => clock.play(),
      pause: () => clock.pause(),
      seek: (timeMs) => clock.seek(timeMs),
      restart: () => clock.restart(),
      dispose: () => undefined,
    };
  }

  const element = narration;
  const { startAtMs } = story.narration;
  const reportPosition = (type: PositionReportType) => () =>
    clock.report({ type, positionMs: element.currentTime * 1_000 });
  const reportTimeUpdate = reportPosition(NarrationReportType.TimeUpdate);
  const listeners: [NarrationReportType, () => void][] = [
    [NarrationReportType.Playing, reportPosition(NarrationReportType.Playing)],
    [NarrationReportType.Seeked, reportPosition(NarrationReportType.Seeked)],
    [NarrationReportType.TimeUpdate, reportTimeUpdate],
    [NarrationReportType.Waiting, () => clock.report({ type: NarrationReportType.Waiting })],
  ];
  listeners.forEach(([type, listener]) => element.addEventListener(type, listener));

  const handleRefusedStart = (error: unknown): void => {
    if (error instanceof Error && error.name === REFUSED_START_ERROR) clock.pause();
  };

  const distanceMs = (narrationMs: number): number => Math.abs(element.currentTime * 1_000 - narrationMs);

  // The one rule: the narration sounds inside the span while the story plays or waits for it, until its file ended.
  // Before it starts, the element is moved only when it stands further from the reading than the start tolerance; a
  // start is not followed in the same call, since that tolerance has just been applied. While both play, the clock is
  // brought to the element when they are further apart than the follow tolerance; the element is only read.
  const follow = (reading: Reading): Reading => {
    const { narrationMs } = reading;
    const isWanted = narrationMs !== undefined && IS_AUDIBLE_STATUS[reading.status] && !element.ended;
    if (isWanted && element.paused) {
      if (distanceMs(narrationMs) > START_POSITION_TOLERANCE_MS) element.currentTime = narrationMs / 1_000;
      element.play().catch(handleRefusedStart);
    } else if (!isWanted && !element.paused) element.pause();
    else if (isWanted && reading.status === ClockStatus.Playing && distanceMs(narrationMs) > FOLLOW_TOLERANCE_MS) {
      reportTimeUpdate();
      return clock.read();
    }
    return reading;
  };

  const command = (action: () => void): void => {
    action();
    follow(clock.read());
  };

  return {
    read: () => follow(clock.read()),
    play: () => command(() => clock.play()),
    pause: () => command(() => clock.pause()),
    // Inside the span the element goes to the matching position; in the lead-in to the start of its file, which also
    // ends `ended`, so a narration that reached the end of its file sounds again at S. An element already at 0 is not
    // written, since a write is a seek. After the span nothing moves.
    seek: (timeMs) =>
      command(() => {
        clock.seek(timeMs);
        const reading = clock.read();
        if (reading.narrationMs !== undefined) element.currentTime = reading.narrationMs / 1_000;
        else if (reading.timeMs < startAtMs && element.currentTime !== 0) element.currentTime = 0;
      }),
    // The element goes back to the start of its file, which also ends `ended`, so the narration sounds again at S.
    restart: () =>
      command(() => {
        clock.restart();
        element.currentTime = 0;
      }),
    dispose: () => {
      listeners.forEach(([type, listener]) => element.removeEventListener(type, listener));
      element.pause();
    },
  };
}
