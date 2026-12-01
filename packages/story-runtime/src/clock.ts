import { type Story, totalDurationMs } from "@musespace/story-schema";

import { ClockStatus } from "./enums/index.js";
import { narrationMsAt, type Position, positionAt } from "./timeline.js";

// What the narration tells the clock; the types are the names of the audio events (HLD 6.5). `positionMs` is the
// narration's own position, from 0 to its duration.
export type NarrationReport = { type: "playing" | "seeked" | "timeupdate"; positionMs: number } | { type: "waiting" };
export type Reading = Position & { status: ClockStatus; narrationMs?: number };

export type StoryClock = {
  read(): Reading;
  play(): void;
  pause(): void;
  seek(timeMs: number): void;
  restart(): void;
  onFinished(listener: () => void): () => void;
  report(report: NarrationReport): void;
};

// Spec 003 FR-003 to FR-009 and spec 003b: the master clock. It never reads the time source when it is created; a
// read or a command reads it at most once (`onFinished`, an ignored seek and a position report that is not a number
// do not read it) and nothing is scheduled. Inside the narration span a report from the narration sets its time or
// stops it (buffering); outside the span, and without narration, reports are ignored. The story must be one that
// `parseStory` accepted: the clock does not validate it.
export function createStoryClock(story: Story, now: () => number): StoryClock {
  const length = totalDurationMs(story);
  const listeners = new Set<() => void>();
  let playing = false;
  let finished = false;
  // The narration is waiting for data.
  let stalled = false;
  // The anchor: the story time and the time-source value at which it held.
  let anchorMs = 0;
  let anchorSource = 0;

  // The span guards (`inSpan` in `currentMs` and in the status, `finished` in `report`) mirror FR-002 and plan.md; the
  // other rules already imply them: `stalled` is set only inside the span and cleared when the time leaves it, and a
  // finished clock sits at the length, which is never inside the span.
  const inSpan = (timeMs: number): boolean => narrationMsAt(story, timeMs) !== undefined;
  // `at` is the one reading of the time source that a public call takes.
  const currentMs = (at: number): number =>
    playing && !finished && !(stalled && inSpan(anchorMs)) ? anchorMs + (at - anchorSource) : anchorMs;

  const finish = (): void => {
    finished = true;
    anchorMs = length;
    // The listeners registered now that are still registered when their turn comes.
    for (const listener of [...listeners]) if (listeners.has(listener)) listener();
  };

  // Brings the clock up to date: if the end passed since the last call, it is reported first.
  const sync = (at: number): void => {
    if (!finished && playing && currentMs(at) >= length) finish();
  };

  const setTime = (timeMs: number, at: number): void => {
    anchorMs = Math.min(Math.max(timeMs, 0), length);
    anchorSource = at;
    if (!inSpan(anchorMs)) stalled = false;
    if (anchorMs === length && !finished) finish();
  };

  return {
    read() {
      const at = now();
      sync(at);
      const timeMs = currentMs(at);
      const status: ClockStatus = finished
        ? ClockStatus.Finished
        : !playing
          ? ClockStatus.Paused
          : stalled && inSpan(timeMs)
            ? ClockStatus.Buffering
            : ClockStatus.Playing;
      const narrationMs = narrationMsAt(story, timeMs);
      return { ...positionAt(story, timeMs), status, ...(narrationMs === undefined ? {} : { narrationMs }) };
    },
    play() {
      const at = now();
      sync(at);
      if (finished || playing) return;
      anchorSource = at;
      playing = true;
    },
    pause() {
      const at = now();
      sync(at);
      if (finished || !playing) return;
      anchorMs = currentMs(at);
      playing = false;
    },
    seek(timeMs) {
      if (typeof timeMs !== "number" || Number.isNaN(timeMs)) return;
      const at = now();
      sync(at);
      if (finished && timeMs < length) {
        finished = false;
        playing = false;
      }
      setTime(timeMs, at);
    },
    restart() {
      const at = now();
      sync(at);
      finished = false;
      playing = true;
      setTime(0, at);
    },
    report(report) {
      if (report.type !== "waiting" && (typeof report.positionMs !== "number" || Number.isNaN(report.positionMs)))
        return;
      const at = now();
      sync(at);
      const { narration } = story;
      if (finished || !narration || !inSpan(currentMs(at))) return;
      if (report.type === "waiting") {
        anchorMs = currentMs(at);
        anchorSource = at;
        stalled = true;
        return;
      }
      if (report.type === "playing") stalled = false;
      setTime(narration.startAtMs + Math.min(Math.max(report.positionMs, 0), narration.durationMs), at);
    },
    onFinished(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
