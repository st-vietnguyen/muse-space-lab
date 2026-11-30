import type { NarrationReport } from "../../packages/story-runtime/src/index.js";

// A simulated narration for the clock tests (spec 003b, US2): it keeps its own position against the same time
// source as the clock and sends the matching reports. No audio, no timer, no waiting: time is a variable the test sets.
export type SimulatedNarration = {
  /** The narration's own position, 0 to `durationMs`. */
  position(): number;
  isPlaying(): boolean;
  /** Starts (or resumes) playing and reports "started playing" at its position. */
  start(): void;
  /** Stops playing; sends no report. */
  pause(): void;
  /** Stops for lack of data and reports "waiting for data". */
  wait(): void;
  /** Sends a position update when playing; the end of the narration is reported once, at `durationMs`. */
  update(): void;
  /** Moves to `positionMs` plus `offByMs` (a seek that lands a few ms off) and reports "finished seeking" there. */
  seekTo(positionMs: number, offByMs?: number): void;
};

export function createSimulatedNarration(
  clock: { report(report: NarrationReport): void },
  now: () => number,
  durationMs: number,
): SimulatedNarration {
  let base = 0;
  let anchorSource = 0;
  let playing = false;

  const position = (): number => {
    const raw = playing ? base + (now() - anchorSource) : base;
    return Math.min(Math.max(raw, 0), durationMs);
  };
  const freeze = (): void => {
    base = position();
    anchorSource = now();
  };

  return {
    position,
    isPlaying: () => playing,
    start() {
      freeze();
      playing = true;
      anchorSource = now();
      clock.report({ type: "playing", positionMs: base });
    },
    pause() {
      freeze();
      playing = false;
    },
    wait() {
      freeze();
      playing = false;
      clock.report({ type: "waiting" });
    },
    update() {
      if (!playing) return;
      const p = position();
      if (p >= durationMs) {
        freeze();
        playing = false;
      }
      clock.report({ type: "timeupdate", positionMs: p });
    },
    seekTo(positionMs, offByMs = 0) {
      const wasPlaying = playing;
      base = Math.min(Math.max(positionMs + offByMs, 0), durationMs);
      anchorSource = now();
      playing = wasPlaying;
      clock.report({ type: "seeked", positionMs: base });
    },
  };
}
