import { sceneStartsMs, type Story, totalDurationMs } from "@musespace/story-schema";

import { clamp } from "./clamp.js";

export type Position = {
  timeMs: number;
  sceneIndex: number;
  sceneId: string;
  sceneProgress: number;
  storyProgress: number;
};

// Spec 003 FR-001, FR-002: where the story is at a time. Pure: the result depends only on the story and the time.
// The story must be one that `parseStory` accepted: this function does not validate it.
export function positionAt(story: Story, timeMs: number): Position {
  const length = totalDurationMs(story);
  const timeInStory = clamp(timeMs, 0, length);
  const starts = sceneStartsMs(story);
  // The last scene that has started: a boundary belongs to the scene starting there, the end to the last scene.
  const sceneIndex = starts.findLastIndex((start) => start <= timeInStory);
  const scene = story.scenes[sceneIndex]!;
  return {
    timeMs: timeInStory,
    sceneIndex,
    sceneId: scene.id,
    sceneProgress: (timeInStory - starts[sceneIndex]!) / scene.durationMs,
    storyProgress: timeInStory / length,
  };
}

// Spec 003b FR-002, FR-008: where the narration should be at a story time, or undefined outside its span
// (and for a story without narration). Pure.
export function narrationMsAt(story: Story, timeMs: number): number | undefined {
  const { narration } = story;
  if (!narration) return undefined;
  if (timeMs < narration.startAtMs || timeMs >= narration.startAtMs + narration.durationMs) return undefined;
  return timeMs - narration.startAtMs;
}
