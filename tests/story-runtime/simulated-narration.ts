import { clamp } from "../../packages/story-runtime/src/clamp.js";
import { type NarrationReport, NarrationReportType } from "../../packages/story-runtime/src/index.js";

// How a simulated narration keeps its position against a time source: it runs on that source while running and
// holds still otherwise, always within 0 to `lengthMs`. Shared by the simulated narration below and the simulated
// sound element of `simulated-audio.ts`.
export type SimulatedPosition = {
  /** The position now, 0 to `lengthMs`. */
  current(): number;
  isRunning(): boolean;
  /** Runs on from the position now. */
  run(): void;
  /** Holds at the position now. */
  hold(): void;
  /** Jumps to `positionMs`, limited to 0 to `lengthMs`; running or holding stays as it was. */
  moveTo(positionMs: number): void;
};

export function createSimulatedPosition(now: () => number, lengthMs: number): SimulatedPosition {
  let base = 0;
  let anchorSource = 0;
  let isRunning = false;

  const current = (): number => clamp(isRunning ? base + (now() - anchorSource) : base, 0, lengthMs);
  const freeze = (): void => {
    base = current();
    anchorSource = now();
  };

  return {
    current,
    isRunning: () => isRunning,
    run() {
      freeze();
      isRunning = true;
    },
    hold() {
      freeze();
      isRunning = false;
    },
    moveTo(positionMs) {
      base = clamp(positionMs, 0, lengthMs);
      anchorSource = now();
    },
  };
}

// A simulated narration for the clock tests (spec 003b, US2): it keeps its own position against the same time
// source as the clock and sends the matching reports. No audio, no timer, no waiting: time is a variable the test sets.
export type SimulatedNarration = {
  /** The narration's own position, 0 to `durationMs`. */
  position(): number;
  /** Starts (or resumes) playing and reports "started playing" at its position. */
  start(): void;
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
  const position = createSimulatedPosition(now, durationMs);

  return {
    position: position.current,
    start() {
      position.run();
      clock.report({ type: NarrationReportType.Playing, positionMs: position.current() });
    },
    wait() {
      position.hold();
      clock.report({ type: NarrationReportType.Waiting });
    },
    update() {
      if (!position.isRunning()) return;
      const positionMs = position.current();
      if (positionMs >= durationMs) position.hold();
      clock.report({ type: NarrationReportType.TimeUpdate, positionMs });
    },
    seekTo(positionMs, offByMs = 0) {
      position.moveTo(positionMs + offByMs);
      clock.report({ type: NarrationReportType.Seeked, positionMs: position.current() });
    },
  };
}
