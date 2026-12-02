import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createStoryCanvas } from "../../packages/story-runtime/src/index.js";
import { referenceTiming } from "./stories.js";

// Spec 004 FR-017, CLAUDE.md §3 rule 8: no timers. This file builds no canvas outside a test, so fake timers
// are on before GSAP is first used; GSAP's own ticker would then show up in the timer count.
describe("createStoryCanvas timers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("should leave no timer after the module is loaded in a page", async () => {
    // A fresh load of the module and of GSAP; GSAP wakes its ticker on load only when a window exists.
    vi.resetModules();
    vi.stubGlobal("window", {});
    await import("../../packages/story-runtime/src/canvas.js");
    expect(vi.getTimerCount()).toBe(0);
  });

  test("should leave no timer after creating a canvas", () => {
    const canvas = createStoryCanvas(referenceTiming);
    expect(vi.getTimerCount()).toBe(0);
    canvas.dispose();
  });

  test("should leave no timer after seeks forwards and backwards", () => {
    const canvas = createStoryCanvas(referenceTiming);
    for (const t of [0, 20_000, 65_000, 5_000, 40_000, 15_000, 0]) {
      canvas.frameAt(t);
      expect(vi.getTimerCount()).toBe(0);
    }
    canvas.dispose();
  });

  test("should leave no timer after dispose", () => {
    const canvas = createStoryCanvas(referenceTiming);
    canvas.frameAt(30_000);
    canvas.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
