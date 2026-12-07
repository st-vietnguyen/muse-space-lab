import { sceneStartsMs, type Story, totalDurationMs } from "@musespace/story-schema";

const KEY_SEEK_MS = 5000;

// Keyed by the browser's key values. A `Map`, so a key named like an object property (`constructor`) finds nothing.
const KEY_SEEK_TARGETS = new Map<string, (timeMs: number, lengthMs: number) => number>([
  ["ArrowLeft", (timeMs) => timeMs - KEY_SEEK_MS],
  ["ArrowRight", (timeMs) => timeMs + KEY_SEEK_MS],
  ["Home", () => 0],
  ["End", (_timeMs, lengthMs) => lengthMs],
]);

/** Where Skip seeks to from a scene: the next scene's start, or the story's end from the last scene. */
export const skipTargetMs = (story: Story, sceneIndex: number): number =>
  sceneStartsMs(story)[sceneIndex + 1] ?? totalDurationMs(story);

/** Where a key on the progress bar seeks to, unlimited (the clock keeps a seek inside the story); `undefined` for a key that does not seek. */
export const keySeekTargetMs = (key: string, timeMs: number, lengthMs: number): number | undefined =>
  KEY_SEEK_TARGETS.get(key)?.(timeMs, lengthMs);

/** Whether a key of the progress bar seeks (and so is kept from the browser). */
export const isSeekKey = (key: string): boolean => KEY_SEEK_TARGETS.has(key);
