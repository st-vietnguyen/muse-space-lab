import { sceneStartsMs, type Story } from "@musespace/story-schema";

import { overlayOf, sceneEndViews } from "./canvas.js";
import type { Overlay, Rect } from "./fit.js";
import { positionAt } from "./timeline.js";

/** A scene's still picture: the view it ends on, and a Memory Reveal's archival image fully shown. */
export type Still = { view: Rect; overlay: Overlay | null };
/** `previous` is the still of the scene before during a fade, under `still` shown at opacity `mix`. */
export type ReducedFrame = { still: Still; previous: Still | null; mix: number; caption: string | null };

const LONGEST_FADE_MS = 1_000;

// Spec 005 FR-019–FR-022: the Reduced Motion picture at a story time (HLD §6.7). Each scene shows a still
// picture; a scene after the first fades in over the one before. Pure: no clock, no tween, nothing kept between calls.
export function reducedFrameAt(story: Story, timeMs: number): ReducedFrame {
  const { timeMs: timeInStory, sceneIndex } = positionAt(story, timeMs);
  const endViews = sceneEndViews(story);
  const stillOf = (index: number): Still => ({
    view: { ...endViews[index]! },
    overlay: overlayOf(story.scenes[index]!.effect, 1),
  });
  const scene = story.scenes[sceneIndex]!;
  const sinceStartMs = timeInStory - sceneStartsMs(story)[sceneIndex]!;
  const fadeMs = Math.min(LONGEST_FADE_MS, scene.durationMs / 2);
  const isFading = sceneIndex > 0 && sinceStartMs < fadeMs;
  return {
    still: stillOf(sceneIndex),
    previous: isFading ? stillOf(sceneIndex - 1) : null,
    mix: isFading ? sinceStartMs / fadeMs : 1,
    caption: scene.caption ?? null,
  };
}
