import { describe, expect, test } from "vitest";

import { firstPlace, MOVE_MS, transformOnto } from "../../apps/web/src/ui/picture-move.js";
import { type Box, fitView, type Size, stageSize } from "../../packages/story-runtime/src/index.js";

// Spec 007 FR-004: the opening move takes the story-size picture from the artwork's frame to the story's first place,
// the whole artwork as the player shows it at story time 0 (004 FR-013), over 600 ms. The image is placed at its
// natural size with `transform-origin: 0 0`, so a box is a translation and one scale.

const ARTWORK: Size = { width: 1600, height: 1000 };
const WHOLE_ARTWORK = { x: 0, y: 0, width: 1, height: 1 };

/** The box the player's picture takes at story time 0: `fitView` of the whole artwork on the stage of a window. */
const boxAtStoryStart = (window: Size, artwork: Size): Box => {
  const { scale, left, top } = fitView(WHOLE_ARTWORK, artwork, stageSize(window, null));
  return { left, top, width: artwork.width * scale, height: artwork.height * scale };
};

describe("transformOnto", () => {
  test("should place the natural-size picture on a box of its own proportions", () => {
    expect(transformOnto({ left: 236.8, top: 108, width: 806.4, height: 504 }, ARTWORK)).toBe(
      "translate(236.8px, 108px) scale(0.504)",
    );
  });

  test("should give the picture the width of a box of other proportions, centred on it", () => {
    expect(transformOnto({ left: 100, top: 100, width: 800, height: 400 }, ARTWORK)).toBe(
      "translate(100px, 50px) scale(0.5)",
    );
  });
});

describe("firstPlace", () => {
  test("should give the whole artwork's place at story time 0 in a window of 1280 × 720", () => {
    expect(firstPlace({ width: 1280, height: 720 }, ARTWORK)).toEqual({
      left: expect.closeTo(121.6, 9),
      top: expect.closeTo(36, 9),
      width: expect.closeTo(1036.8, 9),
      height: expect.closeTo(648, 9),
    });
  });

  test.each([
    { window: { width: 1100, height: 900 }, artwork: ARTWORK },
    { window: { width: 1920, height: 1080 }, artwork: { width: 800, height: 1200 } },
    { window: { width: 1000, height: 1200 }, artwork: { width: 3000, height: 1000 } },
  ])(
    "should equal the place of the whole artwork on the stage in a window of $window.width × $window.height for an artwork of $artwork.width × $artwork.height",
    ({ window, artwork }) => {
      const expected = boxAtStoryStart(window, artwork);

      expect(firstPlace(window, artwork)).toEqual({
        left: expect.closeTo(expected.left, 9),
        top: expect.closeTo(expected.top, 9),
        width: expect.closeTo(expected.width, 9),
        height: expect.closeTo(expected.height, 9),
      });
    },
  );

  test.each([
    { width: 0, height: 720 },
    { width: 1280, height: 0 },
  ])("should give a box of zeros for a window of $width × $height", (window) => {
    expect(firstPlace(window, ARTWORK)).toEqual({ left: 0, top: 0, width: 0, height: 0 });
  });
});

describe("MOVE_MS", () => {
  test("should be 600 ms", () => {
    expect(MOVE_MS).toBe(600);
  });
});
