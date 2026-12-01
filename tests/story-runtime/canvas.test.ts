import { describe, expect, test } from "vitest";

import { createStoryCanvas, type Frame } from "../../packages/story-runtime/src/index.js";
import { parseStory, type Story } from "../../packages/story-schema/src/story.js";
import { referenceTiming } from "./stories.js";

// Spec 004 FR-007–FR-012, FR-015, FR-016, FR-017: the frame depends only on the story and the time (AC-13).
const WHOLE = { x: 0, y: 0, width: 1, height: 1 };
const REGION = { x: 0.4, y: 0.35, width: 0.3, height: 0.4 };
const KEYS = ["x", "y", "width", "height"] as const;

const focus = (region: object = REGION) => ({ type: "cinematic-focus", params: { region } });
const memory = (assetId = "archival-photo", placement = "beside") => ({
  type: "memory-reveal",
  params: { assetId, placement },
});
const reveal = { type: "final-reveal", params: {} };

function read(scenes: object[]): Story {
  const result = parseStory({ schemaVersion: 1, scenes });
  if (!result.ok) throw new Error(`Test story is invalid: ${JSON.stringify(result.errors)}`);
  return result.story;
}

function viewAt(story: Story, timeMs: number) {
  return createStoryCanvas(story).frameAt(timeMs).view;
}

function halfway(a: typeof WHOLE, b: typeof WHOLE) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, width: (a.width + b.width) / 2, height: (a.height + b.height) / 2 };
}

function expectView(actual: typeof WHOLE, expected: typeof WHOLE, digits = 9) {
  for (const key of KEYS) expect(actual[key]).toBeCloseTo(expected[key], digits);
}

describe("createStoryCanvas at the start", () => {
  test("should show the whole artwork, no overlay and no caption at time 0 of the reference story", () => {
    const frame = createStoryCanvas(referenceTiming).frameAt(0);
    expect(frame).toEqual({ view: WHOLE, overlay: null, caption: null });
  });

  test("should show the first scene's caption at time 0", () => {
    const story = read([{ id: "a", durationMs: 10_000, caption: "First words", effect: focus() }]);
    expect(createStoryCanvas(story).frameAt(0)).toEqual({ view: WHOLE, overlay: null, caption: "First words" });
  });
});

describe("createStoryCanvas Cinematic Focus (scene 0 to 15 000 ms)", () => {
  const canvas = createStoryCanvas(referenceTiming);

  test("should end exactly on the region at the scene's end", () => {
    expectView(canvas.frameAt(14_999.999999).view, REGION, 5);
    expect(viewAt(referenceTiming, 15_000)).toEqual(REGION);
  });

  test("should have each of x, y, width and height halfway at the middle", () => {
    expectView(canvas.frameAt(7_500).view, halfway(WHOLE, REGION), 10);
  });

  test("should start slowly: at a quarter each value is between the start and halfway and closer to the start", () => {
    const quarter = canvas.frameAt(3_750).view;
    const mid = halfway(WHOLE, REGION);
    for (const key of KEYS) {
      const start = WHOLE[key];
      const lo = Math.min(start, mid[key]);
      const hi = Math.max(start, mid[key]);
      expect(quarter[key]).toBeGreaterThan(lo);
      expect(quarter[key]).toBeLessThan(hi);
      expect(Math.abs(quarter[key] - start)).toBeLessThan(Math.abs(quarter[key] - mid[key]));
    }
  });

  test("should move each value in one direction only over 20 steps", () => {
    const frames = Array.from({ length: 21 }, (_, i) => canvas.frameAt((15_000 * i) / 20).view);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i]!.x).toBeGreaterThanOrEqual(frames[i - 1]!.x);
      expect(frames[i]!.y).toBeGreaterThanOrEqual(frames[i - 1]!.y);
      expect(frames[i]!.width).toBeLessThanOrEqual(frames[i - 1]!.width);
      expect(frames[i]!.height).toBeLessThanOrEqual(frames[i - 1]!.height);
    }
  });
});

describe("createStoryCanvas Memory Reveal (scene 15 000 to 40 000 ms)", () => {
  const canvas = createStoryCanvas(referenceTiming);
  const overlayAt = (t: number) => canvas.frameAt(t).overlay;

  test("should keep the view of the scene's start at five times in the scene", () => {
    for (const t of [15_000, 20_000, 27_500, 35_000, 39_999]) expectView(canvas.frameAt(t).view, REGION, 9);
  });

  test("should fade in from 0 to 1 over 1 500 ms and name the scene's asset and placement", () => {
    expect(overlayAt(15_000)).toEqual({ assetId: "archival-photo", placement: "beside", opacity: 0 });
    expect(overlayAt(15_750)?.opacity).toBeCloseTo(0.5, 9);
    expect(overlayAt(16_500)?.opacity).toBeCloseTo(1, 9);
  });

  test("should hold at 1 in the middle", () => {
    expect(overlayAt(27_500)?.opacity).toBe(1);
  });

  test("should fade out: 0.5 at 750 ms before the end and 0 at the end of the scene", () => {
    expect(overlayAt(39_250)?.opacity).toBeCloseTo(0.5, 9);
    expect(overlayAt(39_999.999)?.opacity).toBeCloseTo(0, 5);
  });

  test("should fade over a quarter of a scene shorter than 6 000 ms (4 000 ms: fades of 1 000 ms)", () => {
    const short = createStoryCanvas(
      read([
        { id: "m", durationMs: 4_000, effect: memory() },
        { id: "r", durationMs: 1_000, effect: reveal },
      ]),
    );
    expect(short.frameAt(500).overlay?.opacity).toBeCloseTo(0.5, 9);
    expect(short.frameAt(1_000).overlay?.opacity).toBeCloseTo(1, 9);
    expect(short.frameAt(3_000).overlay?.opacity).toBeCloseTo(1, 9);
  });

  test("should give a placement 'over' when the scene says so", () => {
    const story = read([{ id: "m", durationMs: 10_000, effect: memory("other", "over") }]);
    expect(createStoryCanvas(story).frameAt(5_000).overlay).toEqual({
      assetId: "other",
      placement: "over",
      opacity: 1,
    });
  });

  test("should show the whole artwork throughout when Memory Reveal is the first scene", () => {
    const story = read([
      { id: "m", durationMs: 10_000, effect: memory() },
      { id: "f", durationMs: 10_000, effect: focus() },
    ]);
    const canvas2 = createStoryCanvas(story);
    for (const t of [0, 2_500, 5_000, 9_999]) expect(canvas2.frameAt(t).view).toEqual(WHOLE);
  });
});

describe("createStoryCanvas Final Reveal (scene 40 000 to 65 000 ms)", () => {
  const canvas = createStoryCanvas(referenceTiming);

  test("should end exactly on the whole artwork at the scene's end", () => {
    expect(canvas.frameAt(65_000).view).toEqual(WHOLE);
  });

  test("should have each value halfway between the region and the whole artwork in the middle", () => {
    expectView(canvas.frameAt(52_500).view, halfway(REGION, WHOLE), 10);
  });
});

describe("createStoryCanvas scene boundaries", () => {
  const canvas = createStoryCanvas(referenceTiming);

  test.each([15_000, 40_000])("should have no jump in the view at %s ms", (t) => {
    expectView(canvas.frameAt(t).view, canvas.frameAt(t - 0.001).view, 6);
  });

  test("should give the captions and the overlay of the scene that starts at the boundary", () => {
    const story = read([
      { id: "a", durationMs: 10_000, caption: "One", effect: focus() },
      { id: "b", durationMs: 10_000, caption: "Two", effect: memory() },
      { id: "c", durationMs: 10_000, effect: reveal },
    ]);
    const c = createStoryCanvas(story);
    expect(c.frameAt(9_999).caption).toBe("One");
    expect(c.frameAt(10_000).caption).toBe("Two");
    expect(c.frameAt(10_000).overlay).toEqual({ assetId: "archival-photo", placement: "beside", opacity: 0 });
    expect(c.frameAt(20_000).caption).toBeNull();
    expect(c.frameAt(20_000).overlay).toBeNull();
  });
});

describe("createStoryCanvas overlay and captions", () => {
  test("should have a null overlay outside Memory Reveal", () => {
    const canvas = createStoryCanvas(referenceTiming);
    for (const t of [0, 7_500, 40_000, 52_500, 65_000]) expect(canvas.frameAt(t).overlay).toBeNull();
  });

  test("should show each Memory Reveal's own asset in a story with two", () => {
    const story = read([
      { id: "f", durationMs: 10_000, effect: focus() },
      { id: "m1", durationMs: 10_000, effect: memory("photo-one", "over") },
      { id: "m2", durationMs: 10_000, effect: memory("photo-two", "beside") },
    ]);
    const canvas = createStoryCanvas(story);
    expect(canvas.frameAt(15_000).overlay).toEqual({ assetId: "photo-one", placement: "over", opacity: 1 });
    expect(canvas.frameAt(25_000).overlay).toEqual({ assetId: "photo-two", placement: "beside", opacity: 1 });
  });

  test("should give a null caption during a scene without one", () => {
    const story = read([
      { id: "a", durationMs: 10_000, caption: "Words", effect: focus() },
      { id: "b", durationMs: 10_000, effect: reveal },
    ]);
    const canvas = createStoryCanvas(story);
    expect(canvas.frameAt(5_000).caption).toBe("Words");
    expect(canvas.frameAt(15_000).caption).toBeNull();
  });

  test("should start the second of two Cinematic Focus scenes at the first region and end at its own", () => {
    const second = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
    const story = read([
      { id: "a", durationMs: 10_000, effect: focus() },
      { id: "b", durationMs: 10_000, effect: focus(second) },
    ]);
    const canvas = createStoryCanvas(story);
    expectView(canvas.frameAt(10_000).view, REGION, 9);
    expectView(canvas.frameAt(15_000).view, halfway(REGION, second), 9);
    expect(canvas.frameAt(20_000).view).toEqual(second);
  });
});

describe("createStoryCanvas seek", () => {
  const times = [0, 3_000, 9_000, 14_999, 15_000, 16_000, 27_500, 39_000, 40_000, 47_000, 60_000, 65_000];

  function framesAt(canvas: ReturnType<typeof createStoryCanvas>, order: number[]) {
    return new Map<number, Frame>(order.map((t) => [t, canvas.frameAt(t)]));
  }

  test("should give the same frames in rising, shuffled and falling order, on one canvas and on a new one", () => {
    const shuffled = [47_000, 3_000, 65_000, 15_000, 0, 27_500, 60_000, 9_000, 40_000, 14_999, 39_000, 16_000];
    const falling = [...times].reverse();
    const canvas = createStoryCanvas(referenceTiming);
    const rising = framesAt(canvas, times);
    const again = framesAt(canvas, shuffled);
    const down = framesAt(canvas, falling);
    const fresh = framesAt(createStoryCanvas(referenceTiming), shuffled);
    for (const t of times) {
      expect(again.get(t)).toEqual(rising.get(t));
      expect(down.get(t)).toEqual(rising.get(t));
      expect(fresh.get(t)).toEqual(rising.get(t));
    }
  });

  test("should give the frames at 0 and at the end for times below 0 and beyond the end", () => {
    const canvas = createStoryCanvas(referenceTiming);
    expect(canvas.frameAt(-500)).toEqual(canvas.frameAt(0));
    expect(canvas.frameAt(-Infinity)).toEqual(canvas.frameAt(0));
    expect(canvas.frameAt(70_000)).toEqual(canvas.frameAt(65_000));
    expect(canvas.frameAt(Infinity)).toEqual(canvas.frameAt(65_000));
  });
});

describe("createStoryCanvas frame", () => {
  test("should return a copy: changing a frame does not change the next one", () => {
    const canvas = createStoryCanvas(referenceTiming);
    const first = canvas.frameAt(20_000);
    first.view.x = 99;
    first.view.width = -5;
    if (first.overlay) first.overlay.opacity = 7;
    first.caption = "changed";
    const second = canvas.frameAt(20_000);
    expect(second.view.x).toBeCloseTo(REGION.x, 9);
    expect(second.view.width).toBeCloseTo(REGION.width, 9);
    expect(second.overlay?.opacity).toBe(1);
    expect(second.caption).toBeNull();
  });

  test("should have no field besides view, overlay and caption, and only x, y, width and height in the view", () => {
    const frame = createStoryCanvas(referenceTiming).frameAt(20_000);
    expect(Object.keys(frame).sort()).toEqual(["caption", "overlay", "view"]);
    expect(Object.keys(frame.view).sort()).toEqual(["height", "width", "x", "y"]);
    expect(Object.keys(frame.overlay ?? {}).sort()).toEqual(["assetId", "opacity", "placement"]);
  });
});
