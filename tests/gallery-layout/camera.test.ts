import { describe, expect, test } from "vitest";

import {
  artworkPose,
  type GalleryTemplate,
  type HungArtwork,
  overviewPose,
  type Point3,
  type Pose,
} from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";
import { artworkCorners, difference, dot, projectPoint } from "./projection.js";
import { dark, minimal, slotOf } from "./rooms.js";

// Spec 006 FR-003, FR-007, FR-008, FR-010, SC-003: the camera faces a hung artwork from the nearest distance at
// which the whole artwork lies in the middle 70% of the view, staying inside the room; the overview shows the whole
// front opening from outside it (AC-13).

const DIGITS = 9;
const TOLERANCE = 1e-9;
const TAN_25 = Math.tan((25 * Math.PI) / 180);

const ASPECTS = [
  { name: "16:9", aspect: 16 / 9 },
  { name: "4:3", aspect: 4 / 3 },
  { name: "21:9", aspect: 21 / 9 },
  { name: "9:16", aspect: 9 / 16 },
];

// The hung sizes of the sample's three images (1600 × 1000, 1000 × 1400, 1200 × 1200) in a slot of 2.4 × 1.8.
const SAMPLE_SIZES = [
  { name: "2.4 × 1.5", width: 2.4, height: 1.5 },
  { name: "1.2857… × 1.8", width: 9 / 7, height: 1.8 },
  { name: "1.8 × 1.8", width: 1.8, height: 1.8 },
];

// An artwork of the given size in metres, hung in a slot of the room.
function hungIn(template: GalleryTemplate, slotId: string, size: { width: number; height: number }): HungArtwork {
  const { center, normal } = slotOf(template, slotId);
  return { artworkId: `artwork-in-${slotId}`, slotId, ...size, center, normal };
}

// A point whose coordinates are each close to the given ones, for `toEqual`.
function near({ x, y, z }: Point3) {
  return { x: expect.closeTo(x, DIGITS), y: expect.closeTo(y, DIGITS), z: expect.closeTo(z, DIGITS) };
}

// How far the camera is from the artwork's centre, along the artwork's facing direction.
function distanceAlongNormal(pose: Pose, artwork: HungArtwork): number {
  return dot(difference(pose.position, artwork.center), artwork.normal);
}

// minimal@1 with other camera settings.
function withCamera(camera: GalleryTemplate["camera"]): GalleryTemplate {
  return { ...minimal(), camera };
}

// A room other than minimal@1 in its shape and field of view, with one slot on its back wall.
function otherRoom(): GalleryTemplate {
  return {
    id: "other-room",
    version: 1,
    room: { width: 10, depth: 6, height: 3 },
    surfaces: { wall: "#ffffff", floor: "#808080", ceiling: "#ffffff" },
    light: { sky: "#ffffff", ground: "#808080", intensity: 1 },
    camera: { verticalFovDegrees: 40, fill: 0.7, wallMargin: 0.5 },
    slots: [{ id: "back", center: { x: 1, y: 1.2, z: -3 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 3, maxHeight: 2 }],
  };
}

describe("artworkPose: the distance", () => {
  test("should face an artwork of 2.4 × 1.5 in back-2 at 16:9 from the distance its height decides", () => {
    const template = minimal();
    expect(artworkPose(template, hungIn(template, "back-2", { width: 2.4, height: 1.5 }), 16 / 9)).toEqual({
      position: near({ x: 0, y: 1.6, z: -4 + 1.5 / 2 / (0.7 * TAN_25) }),
      target: { x: 0, y: 1.6, z: -4 },
    });
  });

  test("should face the same artwork at 9:16 from the distance its width decides", () => {
    const template = minimal();
    expect(artworkPose(template, hungIn(template, "back-2", { width: 2.4, height: 1.5 }), 9 / 16)).toEqual({
      position: near({ x: 0, y: 1.6, z: -4 + 2.4 / 2 / (0.7 * TAN_25 * 0.5625) }),
      target: { x: 0, y: 1.6, z: -4 },
    });
  });
});

describe("artworkPose: the whole artwork in the middle 70% of the view (SC-003)", () => {
  const template = minimal();
  const cases = template.slots.flatMap((slot) =>
    SAMPLE_SIZES.flatMap((size) =>
      ASPECTS.map(({ name, aspect }) => ({ label: `${size.name} in ${slot.id} at ${name}`, slot, size, aspect })),
    ),
  );

  describe.each(cases)("$label", ({ slot, size, aspect }) => {
    const artwork = hungIn(template, slot.id, size);

    test("should look at the artwork's centre from the line along its facing direction", () => {
      const pose = artworkPose(template, artwork, aspect);
      const distance = distanceAlongNormal(pose, artwork);
      expect(pose.target).toEqual(artwork.center);
      expect(distance).toBeGreaterThan(0);
      expect(pose.position).toEqual(
        near({
          x: artwork.center.x + artwork.normal.x * distance,
          y: artwork.center.y + artwork.normal.y * distance,
          z: artwork.center.z + artwork.normal.z * distance,
        }),
      );
    });

    test("should project the four corners within ±0.7 and touch ±0.7 in one direction", () => {
      const pose = artworkPose(template, artwork, aspect);
      const corners = artworkCorners(artwork).map((point) =>
        projectPoint({ point, pose, verticalFovDegrees: 50, aspect }),
      );
      const widest = Math.max(...corners.map((corner) => Math.abs(corner.x)));
      const tallest = Math.max(...corners.map((corner) => Math.abs(corner.y)));
      expect(corners.map((corner) => corner.isInFront)).toEqual([true, true, true, true]);
      expect(widest).toBeLessThanOrEqual(0.7 + TOLERANCE);
      expect(tallest).toBeLessThanOrEqual(0.7 + TOLERANCE);
      expect(Math.max(widest, tallest)).toBeCloseTo(0.7, DIGITS);
    });

    test("should keep the camera inside the room, at least 0.5 from every wall and not beyond the front", () => {
      const { position } = artworkPose(template, artwork, aspect);
      expect(Math.abs(position.x)).toBeLessThanOrEqual(5.5 + TOLERANCE);
      expect(position.y).toBeGreaterThanOrEqual(0.5);
      expect(position.y).toBeLessThanOrEqual(3.5);
      expect(position.z).toBeGreaterThanOrEqual(-3.5 - TOLERANCE);
      expect(position.z).toBeLessThanOrEqual(4 + TOLERANCE);
    });
  });
});

describe("artworkPose: a view too narrow for the room (aspect 0.2)", () => {
  // The width would need a distance of more than 18 m; the room is 12 m wide and 8 m deep.
  test.each([
    ["left-1", { x: 5.5, y: 1.6, z: 0 }],
    ["back-1", { x: -4, y: 1.6, z: 4 }],
    ["back-2", { x: 0, y: 1.6, z: 4 }],
    ["back-3", { x: 4, y: 1.6, z: 4 }],
    ["right-1", { x: -5.5, y: 1.6, z: 0 }],
  ])("should stop the camera facing %s at the limit %o and still look at the centre", (slotId, position) => {
    const template = minimal();
    const artwork = hungIn(template, slotId, { width: 2.4, height: 1.5 });
    expect(artworkPose(template, artwork, 0.2)).toEqual({ position: near(position), target: artwork.center });
  });
});

describe("artworkPose: an artwork small enough to be seen from nearer than the wall margin", () => {
  // 2.4 × 0.0024 at aspect 8 would be faced from 1.2 / (0.7 × tan 25° × 8) ≈ 0.4595, nearer than 0.5 to its wall.
  test.each([
    ["back-2", { x: 0, y: 1.6, z: -3.5 }],
    ["left-1", { x: -5.5, y: 1.6, z: 0 }],
  ])("should keep the camera facing %s 0.5 from the artwork's own wall, at %o", (slotId, position) => {
    const template = minimal();
    const artwork = hungIn(template, slotId, { width: 2.4, height: 0.0024 });
    expect(artworkPose(template, artwork, 8)).toEqual({ position: near(position), target: artwork.center });
  });
});

describe("overviewPose", () => {
  test("should see the front opening at 16:9 from the distance its width decides", () => {
    expect(overviewPose(minimal(), 16 / 9)).toEqual({
      position: near({ x: 0, y: 2, z: 4 + 6 / ((TAN_25 * 16) / 9) }),
      target: { x: 0, y: 2, z: -4 },
    });
  });

  test("should see the front opening at 9:16 from the larger distance its width decides", () => {
    expect(overviewPose(minimal(), 9 / 16)).toEqual({
      position: near({ x: 0, y: 2, z: 4 + 6 / ((TAN_25 * 9) / 16) }),
      target: { x: 0, y: 2, z: -4 },
    });
  });

  test("should see the front opening at aspect 4 from the distance its height decides", () => {
    expect(overviewPose(minimal(), 4)).toEqual({
      position: near({ x: 0, y: 2, z: 4 + 2 / TAN_25 }),
      target: { x: 0, y: 2, z: -4 },
    });
  });

  const frontCorners: Point3[] = [
    { x: -6, y: 0, z: 4 },
    { x: 6, y: 0, z: 4 },
    { x: -6, y: 4, z: 4 },
    { x: 6, y: 4, z: 4 },
  ];

  describe.each([...ASPECTS, { name: "4:1", aspect: 4 }, { name: "1:5", aspect: 0.2 }])("at $name", ({ aspect }) => {
    test("should project the front opening's corners within ±1 and touch ±1 in one direction", () => {
      const pose = overviewPose(minimal(), aspect);
      const corners = frontCorners.map((point) => projectPoint({ point, pose, verticalFovDegrees: 50, aspect }));
      const widest = Math.max(...corners.map((corner) => Math.abs(corner.x)));
      const tallest = Math.max(...corners.map((corner) => Math.abs(corner.y)));
      expect(corners.map((corner) => corner.isInFront)).toEqual([true, true, true, true]);
      expect(widest).toBeLessThanOrEqual(1 + TOLERANCE);
      expect(tallest).toBeLessThanOrEqual(1 + TOLERANCE);
      expect(Math.max(widest, tallest)).toBeCloseTo(1, DIGITS);
    });

    test("should project every slot's centre inside the view", () => {
      const pose = overviewPose(minimal(), aspect);
      const outside = minimal()
        .slots.map((slot) => ({
          slotId: slot.id,
          seen: projectPoint({ point: slot.center, pose, verticalFovDegrees: 50, aspect }),
        }))
        .filter(({ seen }) => !seen.isInFront || Math.abs(seen.x) >= 1 || Math.abs(seen.y) >= 1)
        .map(({ slotId }) => slotId);
      expect(outside).toEqual([]);
    });
  });
});

describe("the views of minimal@1 are fixed (FR-003)", () => {
  // Worked out once from the rules of plan.md; a change to the room's data or to the rules fails here.
  test("should give the overview at 16:9 at the numbers written here", () => {
    expect(overviewPose(minimal(), 16 / 9)).toEqual({
      position: near({ x: 0, y: 2, z: 11.23771085671976 }),
      target: near({ x: 0, y: 2, z: -4 }),
    });
  });

  test.each([
    ["left-1", { x: -3.24277681648771, y: 1.6, z: 0 }, { x: -6, y: 1.6, z: 0 }],
    ["back-1", { x: -4, y: 1.6, z: -1.24277681648771 }, { x: -4, y: 1.6, z: -4 }],
    ["back-2", { x: 0, y: 1.6, z: -1.24277681648771 }, { x: 0, y: 1.6, z: -4 }],
    ["back-3", { x: 4, y: 1.6, z: -1.24277681648771 }, { x: 4, y: 1.6, z: -4 }],
    ["right-1", { x: 3.24277681648771, y: 1.6, z: 0 }, { x: 6, y: 1.6, z: 0 }],
  ])("should face an artwork of 2.4 × 1.8 in %s at 16:9 from the numbers written here", (slotId, position, target) => {
    const template = minimal();
    expect(artworkPose(template, hungIn(template, slotId, { width: 2.4, height: 1.8 }), 16 / 9)).toEqual({
      position: near(position),
      target: near(target),
    });
  });
});

describe("the camera settings come from the room", () => {
  const settings = { verticalFovDegrees: 50, fill: 0.5, wallMargin: 1 };

  test.each(["left-1", "back-2", "right-1"])(
    "should face an artwork in %s with fill 0.5 from 0.7 / 0.5 times the distance of minimal@1",
    (slotId) => {
      const artwork = hungIn(minimal(), slotId, { width: 2.4, height: 1.5 });
      const usual = distanceAlongNormal(artworkPose(minimal(), artwork, 16 / 9), artwork);
      const filled = distanceAlongNormal(artworkPose(withCamera(settings), artwork, 16 / 9), artwork);
      expect(filled / usual).toBeCloseTo(0.7 / 0.5, DIGITS);
    },
  );

  test.each([
    ["left-1", { x: 5, y: 1.6, z: 0 }],
    ["right-1", { x: -5, y: 1.6, z: 0 }],
    ["back-2", { x: 0, y: 1.6, z: 4 }],
  ])("should stop the camera facing %s in a narrow view at a wall margin of 1: %o", (slotId, position) => {
    const template = withCamera(settings);
    const artwork = hungIn(template, slotId, { width: 2.4, height: 1.5 });
    expect(artworkPose(template, artwork, 0.2)).toEqual({ position: near(position), target: artwork.center });
  });

  test("should take another room's shape and field of view for the overview", () => {
    expect(overviewPose(otherRoom(), 16 / 9)).toEqual({
      position: near({ x: 0, y: 1.5, z: 10.727280242216125 }),
      target: near({ x: 0, y: 1.5, z: -3 }),
    });
  });

  test("should take another room's field of view for the pose facing an artwork", () => {
    const template = otherRoom();
    expect(artworkPose(template, hungIn(template, "back", { width: 2.4, height: 1.5 }), 16 / 9)).toEqual({
      position: near({ x: 1, y: 1.2, z: -0.056274193441475884 }),
      target: { x: 1, y: 1.2, z: -3 },
    });
  });

  test("should stop the camera facing another room's back slot in a narrow view at that room's open front (z = 3)", () => {
    const template = otherRoom();
    expect(artworkPose(template, hungIn(template, "back", { width: 2.4, height: 1.5 }), 0.2)).toEqual({
      position: near({ x: 1, y: 1.2, z: 3 }),
      target: { x: 1, y: 1.2, z: -3 },
    });
  });
});

describe("artworkPose and overviewPose: the inputs", () => {
  test("should give the same poses for the same inputs and leave the inputs as they were", () => {
    const template = otherRoom();
    const artwork = hungIn(template, "back", { width: 2.4, height: 1.5 });
    const first = [artworkPose(template, artwork, 4 / 3), overviewPose(template, 4 / 3)];
    const second = [artworkPose(template, artwork, 4 / 3), overviewPose(template, 4 / 3)];
    expect(second).toEqual(first);
    expect(template).toEqual(otherRoom());
    expect(artwork).toEqual(hungIn(otherRoom(), "back", { width: 2.4, height: 1.5 }));
  });

  test("should accept a frozen room and a frozen artwork and give the same poses", () => {
    const artwork = hungIn(otherRoom(), "back", { width: 2.4, height: 1.5 });
    const frozenRoom = deepFreeze(otherRoom());
    const frozenArtwork = deepFreeze(hungIn(otherRoom(), "back", { width: 2.4, height: 1.5 }));
    expect([artworkPose(frozenRoom, frozenArtwork, 0.2), overviewPose(frozenRoom, 0.2)]).toEqual([
      artworkPose(otherRoom(), artwork, 0.2),
      overviewPose(otherRoom(), 0.2),
    ]);
  });
});

// Spec 007b FR-001, FR-009: the camera rules of 006 hold in the realistic room dark@1 as in minimal@1 (AC-17).
describe.each([
  { name: "minimal@1", room: minimal },
  { name: "dark@1", room: dark },
])("the camera in $name at 16:9", ({ room }) => {
  // The places a camera position leaves: inside the side walls, floor and ceiling, each by the wall margin.
  function wallsTooNear(template: GalleryTemplate, { x, y }: Point3): string[] {
    const { width, height } = template.room;
    const { wallMargin } = template.camera;
    return [
      { wall: "left", isTooNear: x < -width / 2 + wallMargin - TOLERANCE },
      { wall: "right", isTooNear: x > width / 2 - wallMargin + TOLERANCE },
      { wall: "floor", isTooNear: y < wallMargin - TOLERANCE },
      { wall: "ceiling", isTooNear: y > height - wallMargin + TOLERANCE },
    ]
      .filter(({ isTooNear }) => isTooNear)
      .map(({ wall }) => wall);
  }

  test("should keep the overview between the side walls, the floor and the ceiling, at least the wall margin from each", () => {
    const template = room();
    expect(wallsTooNear(template, overviewPose(template, 16 / 9).position)).toEqual([]);
  });

  test("should face an artwork of the largest size in each slot from inside the room, at least the wall margin from every wall and not beyond the front", () => {
    const template = room();
    const { depth } = template.room;
    const { wallMargin } = template.camera;
    const outside = template.slots
      .map((slot) => {
        const artwork = hungIn(template, slot.id, { width: slot.maxWidth, height: slot.maxHeight });
        const { position } = artworkPose(template, artwork, 16 / 9);
        const walls = [
          ...wallsTooNear(template, position),
          ...(position.z < -depth / 2 + wallMargin - TOLERANCE ? ["back"] : []),
          ...(position.z > depth / 2 + TOLERANCE ? ["front"] : []),
        ];
        return { slotId: slot.id, walls };
      })
      .filter(({ walls }) => walls.length > 0);
    expect(outside).toEqual([]);
  });
});
