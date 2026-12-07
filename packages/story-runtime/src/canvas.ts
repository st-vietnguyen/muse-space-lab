import { type Effect, EffectType, sceneStartsMs, type Story } from "@musespace/story-schema";
import { gsap } from "gsap";

import type { Overlay, Rect } from "./fit.js";
import { positionAt } from "./timeline.js";

export type Frame = { view: Rect; overlay: Overlay | null; caption: string | null };
export type StoryCanvas = { frameAt(timeMs: number): Frame; dispose(): void };

const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };
const VIEW_EASE = "power2.inOut";
const LONG_FADE_MS = 1_500;
const SHORT_SCENE_MS = 6_000;

// The view a scene ends on, given the view it starts from.
function endViewOf(effect: Effect, startView: Rect): Rect {
  switch (effect.type) {
    case EffectType.CinematicFocus:
      return effect.params.region;
    case EffectType.FinalReveal:
      return WHOLE;
    case EffectType.MemoryReveal:
      return startView;
  }
}

// Spec 004 FR-009–FR-011: the view each scene ends on; the first scene starts from the whole artwork.
// The moving picture (`createStoryCanvas`) and the still one (`reducedFrameAt`) both end each scene on these views.
export const sceneEndViews = (story: Story): Rect[] =>
  story.scenes.reduce<Rect[]>((views, scene) => [...views, endViewOf(scene.effect, views.at(-1) ?? WHOLE)], []);

/** The archival image a Memory Reveal shows, at the given opacity; `null` for every other effect. */
export const overlayOf = (effect: Effect, opacity: number): Overlay | null =>
  effect.type === EffectType.MemoryReveal
    ? { assetId: effect.params.assetId, placement: effect.params.placement, opacity }
    : null;

// GSAP's ticker keeps a timer alive for as long as the page lives; asleep, seeks still render at once.
// It sleeps from the moment this module loads (GSAP wakes it when it loads in a page), and again after each use below.
gsap.ticker.sleep();

// Spec 004 FR-007–FR-012, FR-015, FR-016: what the picture shows at a story time (HLD §6.5).
// One paused GSAP timeline over a plain object, seeked to the time; the frame depends only on the story and the time.
export function createStoryCanvas(story: Story): StoryCanvas {
  const state = { ...WHOLE, opacity: 0 };
  const timeline = gsap.timeline({ paused: true });
  const starts = sceneStartsMs(story);
  const endViews = sceneEndViews(story);

  // Every tween is a fromTo with both ends known now, so the result does not depend on the order of seeks.
  story.scenes.forEach((scene, index) => {
    const at = starts[index]! / 1000;
    const duration = scene.durationMs / 1000;
    const effect = scene.effect;
    const viewTween = {
      ...endViews[index]!,
      duration,
      ease: effect.type === EffectType.MemoryReveal ? "none" : VIEW_EASE,
      immediateRender: false,
    };
    timeline.fromTo(state, { ...(endViews[index - 1] ?? WHOLE) }, viewTween, at);
    if (effect.type === EffectType.MemoryReveal) {
      const fade = (scene.durationMs < SHORT_SCENE_MS ? scene.durationMs / 4 : LONG_FADE_MS) / 1000;
      const fadeOptions = { duration: fade, ease: "none", immediateRender: false };
      timeline.fromTo(state, { opacity: 0 }, { opacity: 1, ...fadeOptions }, at);
      timeline.fromTo(state, { opacity: 1 }, { opacity: 0, ...fadeOptions }, at + duration - fade);
    }
  });

  gsap.ticker.sleep();

  return {
    frameAt(timeMs) {
      const position = positionAt(story, timeMs);
      timeline.time(position.timeMs / 1000, false);
      gsap.ticker.sleep();
      const scene = story.scenes[position.sceneIndex]!;
      return {
        view: { x: state.x, y: state.y, width: state.width, height: state.height },
        overlay: overlayOf(scene.effect, state.opacity),
        caption: scene.caption ?? null,
      };
    },
    dispose() {
      timeline.kill();
      gsap.ticker.sleep();
    },
  };
}
