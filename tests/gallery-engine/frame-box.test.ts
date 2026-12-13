import { describe, expect, test } from "vitest";

// The module by its file: the package's index also loads Three.js, which does not run in Node.
import { type FrameBox, frameBoxOf } from "../../packages/gallery-engine/src/frame-box.js";
import { artworkPose, type GalleryTemplate, type HungArtwork } from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";
import { projectedArtworkRect } from "../gallery-layout/projection.js";
import { hungOne, minimal } from "../gallery-layout/rooms.js";

// Spec 007 FR-003: for a room, a hung artwork and the 3D view's box on screen, the gallery engine gives the rectangle
// the artwork covers on screen when the camera has the pose facing it for that view's shape (006 FR-007), as a pure
// calculation. For every place of minimal@1 and every view shape the rectangle is upright, has the artwork's
// proportions and its centre is the view's centre (AC-13).

// Pixels agree to 1e-6.
const PIXEL_DIGITS = 6;
// Proportions agree to 1e-9.
const PROPORTION_DIGITS = 9;

// The sample's three images (1600 × 1000, 1000 × 1400, 1200 × 1200), hung in a slot of 2.4 × 1.8.
const SAMPLE_IMAGES = [
  { name: "1600 × 1000", width: 1600, height: 1000 },
  { name: "1000 × 1400", width: 1000, height: 1400 },
  { name: "1200 × 1200", width: 1200, height: 1200 },
];

const VIEW_BOXES = [
  { name: "16:9", left: 0, top: 0, width: 1280, height: 720 },
  { name: "4:3", left: 0, top: 0, width: 1024, height: 768 },
  { name: "21:9", left: 0, top: 0, width: 2520, height: 1080 },
  { name: "9:16", left: 0, top: 0, width: 720, height: 1280 },
];

// A box whose members are each close to the given ones, for `toEqual`.
function nearBox({ left, top, width, height }: FrameBox) {
  return {
    left: expect.closeTo(left, PIXEL_DIGITS),
    top: expect.closeTo(top, PIXEL_DIGITS),
    width: expect.closeTo(width, PIXEL_DIGITS),
    height: expect.closeTo(height, PIXEL_DIGITS),
  };
}

// The box around the artwork's four corners, projected from `artworkPose` for the view box's shape and scaled to it:
// worked out here by the tests' own projection, not by the code under test.
function projectedBox(template: GalleryTemplate, artwork: HungArtwork, viewBox: FrameBox): FrameBox {
  const { left, top, width, height } = viewBox;
  const rect = projectedArtworkRect(
    {
      box: { x: left, y: top, width, height },
      pose: artworkPose(template, artwork, width / height),
      verticalFovDegrees: template.camera.verticalFovDegrees,
    },
    artwork,
  );
  return { left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
}

describe("frameBoxOf: an artwork of 2.4 × 1.5 in back-2", () => {
  test("should give 806.4 × 504 at left 236.8, top 108 in a view box of 1280 × 720, where the height decides", () => {
    const template = minimal();
    const artwork = hungOne(template, { artworkId: "artwork", slotId: "back-2", image: { width: 1600, height: 1000 } });
    expect(frameBoxOf({ template, artwork, viewBox: { left: 0, top: 0, width: 1280, height: 720 } })).toEqual(
      nearBox({ left: 236.8, top: 108, width: 806.4, height: 504 }),
    );
  });

  test("should give 504 × 315 at left 108, top 482.5 in a view box of 720 × 1280, where the width decides", () => {
    const template = minimal();
    const artwork = hungOne(template, { artworkId: "artwork", slotId: "back-2", image: { width: 1600, height: 1000 } });
    expect(frameBoxOf({ template, artwork, viewBox: { left: 0, top: 0, width: 720, height: 1280 } })).toEqual(
      nearBox({ left: 108, top: 482.5, width: 504, height: 315 }),
    );
  });

  test("should move the frame by (100, 50) in a view box that starts at left 100, top 50", () => {
    const template = minimal();
    const artwork = hungOne(template, { artworkId: "artwork", slotId: "back-2", image: { width: 1600, height: 1000 } });
    expect(frameBoxOf({ template, artwork, viewBox: { left: 100, top: 50, width: 1280, height: 720 } })).toEqual(
      nearBox({ left: 336.8, top: 158, width: 806.4, height: 504 }),
    );
  });
});

describe("frameBoxOf: every slot of minimal@1, every sample image, every view shape", () => {
  const template = minimal();
  const cases = template.slots.flatMap((slot) =>
    SAMPLE_IMAGES.flatMap((image) =>
      VIEW_BOXES.map((viewBox) => ({ label: `${image.name} in ${slot.id} at ${viewBox.name}`, slot, image, viewBox })),
    ),
  );

  describe.each(cases)("$label", ({ slot, image, viewBox }) => {
    const artwork = hungOne(template, { artworkId: "artwork", slotId: slot.id, image });
    const frame = () => frameBoxOf({ template, artwork, viewBox });

    test("should equal the box around the four corners projected from the artwork's pose", () => {
      expect(frame()).toEqual(nearBox(projectedBox(template, artwork, viewBox)));
    });

    test("should have the artwork's proportions", () => {
      const { width, height } = frame();
      expect(width / height).toBeCloseTo(artwork.width / artwork.height, PROPORTION_DIGITS);
    });

    test("should have its centre at the view box's centre", () => {
      const { left, top, width, height } = frame();
      expect(left + width / 2).toBeCloseTo(viewBox.left + viewBox.width / 2, PIXEL_DIGITS);
      expect(top + height / 2).toBeCloseTo(viewBox.top + viewBox.height / 2, PIXEL_DIGITS);
    });
  });
});

describe("frameBoxOf: a view so narrow that the camera stops at its limit (width ÷ height 0.2)", () => {
  const template = minimal();
  const artwork = hungOne(template, { artworkId: "artwork", slotId: "back-2", image: { width: 1600, height: 1000 } });
  const viewBox = { left: 0, top: 0, width: 200, height: 1000 };

  test("should give a frame wider than 70% of the view box", () => {
    expect(frameBoxOf({ template, artwork, viewBox }).width).toBeGreaterThan(0.7 * viewBox.width);
  });

  test("should still equal the box around the projected corners", () => {
    expect(frameBoxOf({ template, artwork, viewBox })).toEqual(nearBox(projectedBox(template, artwork, viewBox)));
  });
});

describe("frameBoxOf: a pure calculation", () => {
  test("should give the same result for the same inputs", () => {
    const template = minimal();
    const artwork = hungOne(template, { artworkId: "artwork", slotId: "left-1", image: { width: 1000, height: 1400 } });
    const viewBox = { left: 10, top: 20, width: 1024, height: 768 };
    expect(frameBoxOf({ template, artwork, viewBox })).toEqual(frameBoxOf({ template, artwork, viewBox }));
  });

  test("should leave its inputs unchanged", () => {
    const template = structuredClone(minimal());
    const artwork = hungOne(template, {
      artworkId: "artwork",
      slotId: "right-1",
      image: { width: 1200, height: 1200 },
    });
    const viewBox = { left: 10, top: 20, width: 1024, height: 768 };
    const before = structuredClone({ template, artwork, viewBox });
    frameBoxOf({ template, artwork, viewBox });
    expect({ template, artwork, viewBox }).toEqual(before);
  });

  test("should accept frozen inputs and give the same result as for unfrozen ones", () => {
    const template = minimal();
    const artwork = hungOne(template, {
      artworkId: "artwork",
      slotId: "right-1",
      image: { width: 1200, height: 1200 },
    });
    const viewBox = { left: 10, top: 20, width: 1024, height: 768 };
    const frozen = deepFreeze(structuredClone({ template, artwork, viewBox }));
    expect(frameBoxOf(frozen)).toEqual(frameBoxOf({ template, artwork, viewBox }));
  });
});
