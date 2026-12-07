import { type NarrationElement, NarrationReportType } from "../../packages/story-runtime/src/index.js";
import { createSimulatedPosition } from "./simulated-narration.js";

// A simulated sound element for the narration control's tests (spec 005 FR-011): it fits `NarrationElement`, keeps its
// position on the same simulated time as the clock and behaves like the browser's element where the control depends
// on it. `play()` resolves at once, or rejects with the error the test chose and leaves the element paused; a paused
// element that reached the end of its file is `ended`, and `play()` on it starts the file again from 0; setting
// `currentTime` moves the position at once and ends `ended`. The element fires no event by itself: the test fires
// them with `emit`, `stall` and `resume`. No timer and no waiting.
export type SimulatedAudio = NarrationElement & {
  /** Fires an event of the element to its listeners. */
  emit(type: NarrationReportType): void;
  /** Runs out of loaded data: holds the position and fires `waiting`. */
  stall(): void;
  /** The data arrives: runs on and fires `playing` when the element is not paused. */
  resume(): void;
  /** Moves the position back by `ms` (forward when negative) without an event: the element falls behind. */
  slip(ms: number): void;
  /** From now on `play()` rejects with an error of this name (`NotAllowedError`, `AbortError`). */
  refusePlay(errorName: string): void;
  /** From now on `play()` plays. */
  allowPlay(): void;
  /** The types the element has listeners for, sorted; one entry per listener. */
  listenerTypes(): string[];
  playCount(): number;
  pauseCount(): number;
  /** How often `currentTime` was set. */
  positionSetCount(): number;
};

export function createSimulatedAudio(now: () => number, fileMs: number): SimulatedAudio {
  const position = createSimulatedPosition(now, fileMs);
  const listeners = new Map<string, Set<() => void>>();
  let isPaused = true;
  let hasData = true;
  let refusal: string | undefined;
  let plays = 0;
  let pauses = 0;
  let positionSets = 0;

  const hasEnded = (): boolean => position.current() >= fileMs;
  // The element pauses itself at the end of its file; it is brought up to date before every use.
  const settle = (): void => {
    if (!isPaused && hasEnded()) {
      isPaused = true;
      position.hold();
    }
  };
  const runIfPlaying = (): void => {
    if (!isPaused && hasData) position.run();
    else position.hold();
  };
  const emit = (type: NarrationReportType): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener();
  };

  return {
    get currentTime() {
      settle();
      return position.current() / 1_000;
    },
    set currentTime(seconds: number) {
      settle();
      positionSets += 1;
      position.moveTo(seconds * 1_000);
    },
    get paused() {
      settle();
      return isPaused;
    },
    get ended() {
      settle();
      return hasEnded();
    },
    play() {
      settle();
      plays += 1;
      if (refusal !== undefined) return Promise.reject(new DOMException("play() was refused", refusal));
      if (hasEnded()) position.moveTo(0);
      isPaused = false;
      runIfPlaying();
      return Promise.resolve();
    },
    pause() {
      settle();
      pauses += 1;
      isPaused = true;
      runIfPlaying();
    },
    addEventListener(type: string, listener: () => void) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
    emit,
    stall() {
      settle();
      hasData = false;
      runIfPlaying();
      emit(NarrationReportType.Waiting);
    },
    resume() {
      settle();
      hasData = true;
      runIfPlaying();
      if (!isPaused) emit(NarrationReportType.Playing);
    },
    slip(ms: number) {
      position.moveTo(position.current() - ms);
    },
    refusePlay(errorName: string) {
      refusal = errorName;
    },
    allowPlay() {
      refusal = undefined;
    },
    listenerTypes: () => [...listeners].flatMap(([type, typeListeners]) => [...typeListeners].map(() => type)).sort(),
    playCount: () => plays,
    pauseCount: () => pauses,
    positionSetCount: () => positionSets,
  };
}
