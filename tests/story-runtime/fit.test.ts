import { describe, expect, test } from "vitest";

import { fitView, overlayBox, stageSize } from "../../packages/story-runtime/src/index.js";
import { RevealPlacement } from "../../packages/story-schema/src/story.js";

// Spec 004 FR-010 (stage and place of the archival image), FR-013 (focus fit), SC-002, AC-13.
const whole = { x: 0, y: 0, width: 1, height: 1 };
const art = { width: 1600, height: 1000 };
const stage = { width: 1920, height: 1080 };

function regionEdges(
  view: { x: number; y: number; width: number; height: number },
  artwork: { width: number; height: number },
  p: { scale: number; left: number; top: number },
) {
  return {
    left: p.left + view.x * artwork.width * p.scale,
    right: p.left + (view.x + view.width) * artwork.width * p.scale,
    top: p.top + view.y * artwork.height * p.scale,
    bottom: p.top + (view.y + view.height) * artwork.height * p.scale,
  };
}

describe("fitView with the whole artwork", () => {
  test("should scale 1600 x 1000 to 0.972 in 1920 x 1080 and centre it", () => {
    const p = fitView(whole, art, stage);
    expect(p.scale).toBeCloseTo(0.972, 9);
    expect(p.left).toBeCloseTo(182.4, 9);
    expect(p.top).toBeCloseTo(54, 9);
  });

  test("should give the same result for a region as large as the artwork", () => {
    expect(fitView({ x: 0, y: 0, width: 1, height: 1 }, art, { width: 800, height: 600 })).toEqual(
      fitView(whole, art, { width: 800, height: 600 }),
    );
  });

  test("should centre an artwork narrower than the stage", () => {
    const p = fitView(whole, { width: 1000, height: 1000 }, { width: 2000, height: 1000 });
    expect(p.scale).toBeCloseTo(0.9, 9);
    expect(p.left).toBeCloseTo(550, 9);
    expect(p.top).toBeCloseTo(50, 9);
  });
});

describe("fitView with a region in the middle", () => {
  const view = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
  const stages = [
    { name: "16:9", width: 1920, height: 1080 },
    { name: "4:3", width: 1024, height: 768 },
    { name: "21:9", width: 2520, height: 1080 },
    { name: "9:16", width: 540, height: 960 },
    { name: "1000 x 300", width: 1000, height: 300 },
  ];

  test.each(stages)("should keep a 5% margin and touch it where it decides in $name", (s) => {
    const p = fitView(view, art, s);
    const expectedScale = Math.min(
      (0.9 * s.width) / (view.width * art.width),
      (0.9 * s.height) / (view.height * art.height),
    );
    expect(p.scale).toBeCloseTo(expectedScale, 9);
    const e = regionEdges(view, art, p);
    const eps = 1e-6;
    expect(e.left).toBeGreaterThanOrEqual(0.05 * s.width - eps);
    expect(e.right).toBeLessThanOrEqual(0.95 * s.width + eps);
    expect(e.top).toBeGreaterThanOrEqual(0.05 * s.height - eps);
    expect(e.bottom).toBeLessThanOrEqual(0.95 * s.height + eps);
    const widthDecides = (0.9 * s.width) / (view.width * art.width) < (0.9 * s.height) / (view.height * art.height);
    if (widthDecides) {
      expect(e.left).toBeCloseTo(0.05 * s.width, 6);
      expect(e.right).toBeCloseTo(0.95 * s.width, 6);
    } else {
      expect(e.top).toBeCloseTo(0.05 * s.height, 6);
      expect(e.bottom).toBeCloseTo(0.95 * s.height, 6);
    }
  });

  test("should let the width decide for a wide region in a tall stage", () => {
    const v = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    const p = fitView(v, art, { width: 600, height: 1000 });
    expect(p.scale).toBeCloseTo(0.675, 9);
  });

  test("should let the height decide for a tall region in a wide stage", () => {
    const v = { x: 0.25, y: 0.1, width: 0.2, height: 0.8 };
    const p = fitView(v, art, stage);
    expect(p.scale).toBeCloseTo(1.215, 9);
  });
});

describe("fitView with a region near the artwork's edge", () => {
  const square = { width: 1000, height: 1000 };
  const s = { width: 1000, height: 1000 };

  test("should keep the margin for a region at the left edge and show background only that far", () => {
    const p = fitView({ x: 0, y: 0.4, width: 0.5, height: 0.2 }, square, s);
    expect(p.scale).toBeCloseTo(1.8, 9);
    expect(p.left).toBeCloseTo(50, 9);
    expect(p.top).toBeCloseTo(-400, 9);
  });

  test("should keep the margin on both axes for a region in the top left corner", () => {
    const p = fitView({ x: 0, y: 0, width: 0.5, height: 0.5 }, square, s);
    expect(p.scale).toBeCloseTo(1.8, 9);
    expect(p.left).toBeCloseTo(50, 9);
    expect(p.top).toBeCloseTo(50, 9);
  });

  test("should keep the margin for a region in the bottom right corner", () => {
    const p = fitView({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, square, s);
    expect(p.left).toBeCloseTo(-850, 9);
    expect(p.top).toBeCloseTo(-850, 9);
  });

  test("should shift the artwork exactly to the stage's edge when that hides background", () => {
    const p = fitView({ x: 0.7, y: 0.25, width: 0.2, height: 0.5 }, square, s);
    expect(p.scale).toBeCloseTo(1.8, 9);
    expect(p.left).toBeCloseTo(-800, 9);
    expect(p.top).toBeCloseTo(-400, 9);
  });

  test("should shift an artwork narrower than the stage only until the margin holds", () => {
    const p = fitView({ x: 0, y: 0.45, width: 0.95, height: 0.1 }, square, s);
    expect(p.scale).toBeCloseTo(900 / 950, 9);
    expect(p.left).toBeCloseTo(50, 9);
    expect(p.top).toBeCloseTo((1000 - 1000 * (900 / 950)) / 2, 9);
  });
});

describe("fitView with an artwork narrower than the stage in the direction that does not decide", () => {
  const narrow = { width: 950, height: 1000 };
  const s = { width: 1000, height: 1000 };

  test("should keep the artwork centred when the region is off-centre", () => {
    const p = fitView({ x: 0.5, y: 0.05, width: 0.3, height: 0.9 }, narrow, s);
    expect(p.scale).toBeCloseTo(1, 9);
    expect(p.left).toBeCloseTo(25, 9);
    expect(p.top).toBeCloseTo(0, 9);
  });

  test("should shift the artwork only until the region's right edge is at 950", () => {
    const p = fitView({ x: 0.6, y: 0.05, width: 0.4, height: 0.9 }, narrow, s);
    expect(p.scale).toBeCloseTo(1, 9);
    expect(p.left).toBeCloseTo(0, 9);
    expect(p.top).toBeCloseTo(0, 9);
  });
});

describe("fitView with unusable input", () => {
  test.each([
    { name: "zero width", s: { width: 0, height: 1080 } },
    { name: "zero height", s: { width: 1920, height: 0 } },
    { name: "negative size", s: { width: -100, height: -50 } },
  ])("should return scale 0, left 0 and top 0 for a stage of $name", ({ s }) => {
    expect(fitView({ x: 0.2, y: 0.2, width: 0.3, height: 0.3 }, art, s)).toEqual({
      scale: 0,
      left: 0,
      top: 0,
    });
  });

  test("should give equal results for the same inputs and accept frozen inputs", () => {
    const v = Object.freeze({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
    const a = Object.freeze({ ...art });
    const s = Object.freeze({ ...stage });
    expect(fitView(v, a, s)).toEqual(fitView(v, a, s));
    expect(fitView(v, a, s).scale).toBeCloseTo(2.43, 9);
  });
});

describe("stageSize", () => {
  test("should return the window when there is no overlay", () => {
    expect(stageSize(stage, null)).toEqual(stage);
  });

  test.each([0, 0.5, 1])("should return the window for an over overlay at opacity %s", (opacity) => {
    expect(stageSize(stage, { assetId: "a", placement: RevealPlacement.Over, opacity })).toEqual(stage);
  });

  test.each([
    { opacity: 0, width: 1920 },
    { opacity: 0.5, width: 1536 },
    { opacity: 1, width: 1152 },
  ])("should give width $width for a beside overlay at opacity $opacity", ({ opacity, width }) => {
    const r = stageSize(stage, { assetId: "a", placement: RevealPlacement.Beside, opacity });
    expect(r.width).toBeCloseTo(width, 9);
    expect(r.height).toBe(1080);
  });
});

describe("overlayBox over the stage", () => {
  const over = (opacity: number) => ({ assetId: "a", placement: RevealPlacement.Over, opacity });

  test("should size a 1000 x 500 image by the width (70% of 1920) and centre it", () => {
    const b = overlayBox(stage, over(1), { width: 1000, height: 500 });
    expect(b.width).toBeCloseTo(1344, 9);
    expect(b.height).toBeCloseTo(672, 9);
    expect(b.left).toBeCloseTo(288, 9);
    expect(b.top).toBeCloseTo(204, 9);
  });

  test("should size a 500 x 1000 image by the height and centre it", () => {
    const b = overlayBox(stage, over(1), { width: 500, height: 1000 });
    expect(b.width).toBeCloseTo(378, 9);
    expect(b.height).toBeCloseTo(756, 9);
    expect(b.left).toBeCloseTo(771, 9);
    expect(b.top).toBeCloseTo(162, 9);
  });

  test("should enlarge a small 100 x 100 image to 756 x 756", () => {
    const b = overlayBox(stage, over(1), { width: 100, height: 100 });
    expect(b.width).toBeCloseTo(756, 9);
    expect(b.height).toBeCloseTo(756, 9);
    expect(b.left).toBeCloseTo(582, 9);
    expect(b.top).toBeCloseTo(162, 9);
  });

  test.each([0.3, 1])("should give the same box at opacity %s", (opacity) => {
    expect(overlayBox(stage, over(opacity), { width: 1000, height: 500 })).toEqual(
      overlayBox(stage, over(0.7), { width: 1000, height: 500 }),
    );
  });
});

describe("overlayBox beside the stage", () => {
  const beside = (opacity: number) => ({ assetId: "a", placement: RevealPlacement.Beside, opacity });

  test("should centre a 600 x 800 image in the right part at full opacity", () => {
    const b = overlayBox(stage, beside(1), { width: 600, height: 800 });
    expect(b.width).toBeCloseTo(691.2, 9);
    expect(b.height).toBeCloseTo(921.6, 9);
    expect(b.left).toBeCloseTo(1190.4, 9);
    expect(b.top).toBeCloseTo(79.2, 9);
  });

  test("should let the width decide for a 1600 x 400 image", () => {
    const b = overlayBox(stage, beside(1), { width: 1600, height: 400 });
    expect(b.width).toBeCloseTo(691.2, 9);
    expect(b.height).toBeCloseTo(172.8, 9);
    expect(b.top).toBeCloseTo(453.6, 9);
  });

  test("should keep the box inside the part x 1536-1920 at opacity 0.5", () => {
    const b = overlayBox(stage, beside(0.5), { width: 600, height: 800 });
    expect(b.width).toBeCloseTo(345.6, 9);
    expect(b.height).toBeCloseTo(460.8, 9);
    expect(b.left).toBeCloseTo(1555.2, 9);
    expect(b.left).toBeGreaterThanOrEqual(1536 - 1e-9);
    expect(b.left + b.width).toBeLessThanOrEqual(1920 + 1e-9);
  });

  test("should give a box without width and height at opacity 0", () => {
    const b = overlayBox(stage, beside(0), { width: 600, height: 800 });
    expect(b.width).toBe(0);
    expect(b.height).toBe(0);
  });

  test.each([0, 0.25, 0.5, 1])(
    "should not overlap the stage and keep the image's proportions at opacity %s",
    (opacity) => {
      const b = overlayBox(stage, beside(opacity), { width: 600, height: 800 });
      expect(b.left).toBeGreaterThanOrEqual(stageSize(stage, beside(opacity)).width - 1e-9);
      if (b.height > 0) expect(b.width / b.height).toBeCloseTo(600 / 800, 9);
    },
  );
});

describe("overlayBox without area", () => {
  const over = { assetId: "a", placement: RevealPlacement.Over, opacity: 1 };

  test.each([
    { name: "a window of width 0", w: { width: 0, height: 1080 }, i: { width: 100, height: 100 } },
    { name: "a window of height 0", w: { width: 1920, height: 0 }, i: { width: 100, height: 100 } },
    { name: "an image of width 0", w: stage, i: { width: 0, height: 100 } },
    { name: "an image of height 0", w: stage, i: { width: 100, height: 0 } },
  ])("should give width 0 and height 0 for $name", ({ w, i }) => {
    const b = overlayBox(w, over, i);
    expect(b.width).toBe(0);
    expect(b.height).toBe(0);
  });
});
