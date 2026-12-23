import { describe, expect, test } from "vitest";

import type { GalleryTemplate, Point3, RealisticLook, Slot } from "../../../packages/gallery-layout/src/index.js";
import { RoomPlane } from "../../../scripts/room-files/enums/index.js";
import { lightmapOf, pointOfTexel } from "../../../scripts/room-files/lightmap.js";
import { dark, slotOf } from "../../gallery-layout/rooms.js";

// Spec 007b T002, FR-005, FR-008: the brightness-only lightmap of each wall, the floor and the ceiling of dark@1,
// worked out from the spotlights, the room's dim light and a darkening where two surfaces meet. plan.md names no
// function shape. Here: `lightmapOf({ template, plane, width, height })` gives `{ width, height, values }`, one value
// per texel, row by row; `pointOfTexel({ template, plane, width, height, column, row })` gives the point in the room
// at a texel's centre. A texel lies where a Three.js plane facing into the room shows it: row 0 at the plane's top
// (v = 1), column 0 at its left (u = 0). For a wall, the top is the ceiling's side and the left is the left as seen
// from inside the room; the floor's top is at the back wall; the ceiling's top is at the open front (a plane turned
// up to face down). T003 draws the lightmaps on planes with these coordinates.
// The tests use 10 texels per metre, so a texel's centre is 5 cm from its edges.

const TEXELS_PER_METRE = 10;
// A slot's centre is at least this many times as bright as the wall midway between it and its neighbour.
const SPOTLIGHT_FACTOR = 2;
// How far from the line where two surfaces meet the "near" spot is, and how far the spot to compare it with.
const NEAR_LINE = 0.05;
const AWAY_FROM_LINE = NEAR_LINE + 1;

const WALLS = [RoomPlane.LeftWall, RoomPlane.BackWall, RoomPlane.RightWall] as const;
type Wall = (typeof WALLS)[number];

// The wall each slot hangs on, by the direction the slot faces.
const WALL_FACING: readonly { wall: Wall; normal: Point3 }[] = [
  { wall: RoomPlane.LeftWall, normal: { x: 1, y: 0, z: 0 } },
  { wall: RoomPlane.BackWall, normal: { x: 0, y: 0, z: 1 } },
  { wall: RoomPlane.RightWall, normal: { x: -1, y: 0, z: 0 } },
];

function wallOf(slot: Slot): Wall {
  const facing = WALL_FACING.find(
    ({ normal }) => normal.x === slot.normal.x && normal.y === slot.normal.y && normal.z === slot.normal.z,
  );
  if (facing === undefined) throw new Error(`The slot ${slot.id} hangs on no wall`);
  return facing.wall;
}

function lookOf(template: GalleryTemplate): RealisticLook {
  if (template.realism === undefined) throw new Error(`The room ${template.id} has no realistic look`);
  return template.realism;
}

// dark@1 with some of its look changed.
const darkWith = (changes: Partial<RealisticLook>): GalleryTemplate => ({
  ...dark(),
  realism: { ...lookOf(dark()), ...changes },
});

// The size of a plane's lightmap in the tests: 10 texels per metre of the plane.
function sizeOf(template: GalleryTemplate, plane: RoomPlane) {
  const { width, depth, height } = template.room;
  const metres = {
    [RoomPlane.LeftWall]: { across: depth, up: height },
    [RoomPlane.BackWall]: { across: width, up: height },
    [RoomPlane.RightWall]: { across: depth, up: height },
    [RoomPlane.Floor]: { across: width, up: depth },
    [RoomPlane.Ceiling]: { across: width, up: depth },
  } satisfies Record<RoomPlane, { across: number; up: number }>;
  return {
    width: Math.round(metres[plane].across * TEXELS_PER_METRE),
    height: Math.round(metres[plane].up * TEXELS_PER_METRE),
  };
}

const lightmapIn = (template: GalleryTemplate, plane: RoomPlane) =>
  lightmapOf({ template, plane, ...sizeOf(template, plane) });

// The brightness of the texel of a plane nearest to a point, in dark@1 unless another room is given.
function brightnessAt(plane: RoomPlane, point: Point3, template: GalleryTemplate = dark()): number {
  const { width, height } = sizeOf(template, plane);
  const distances = Array.from({ length: width * height }, (_, index) => {
    const centre = pointOfTexel({
      template,
      plane,
      width,
      height,
      column: index % width,
      row: Math.floor(index / width),
    });
    return Math.hypot(centre.x - point.x, centre.y - point.y, centre.z - point.z);
  });
  const nearest = distances.indexOf(Math.min(...distances));
  const value = lightmapIn(template, plane).values[nearest];
  if (value === undefined) throw new Error(`The lightmap of ${plane} has no texel ${nearest}`);
  return value;
}

// Each slot of dark@1 with the next one on the same wall, in slot order.
const NEIGHBOURS = WALLS.flatMap((wall) => {
  const slots = dark().slots.filter((slot) => wallOf(slot) === wall);
  return slots.flatMap((first, index) => {
    const second = slots[index + 1];
    return second === undefined ? [] : [{ wall, first, second }];
  });
});

const midwayOf = (first: Point3, second: Point3): Point3 => ({
  x: (first.x + second.x) / 2,
  y: (first.y + second.y) / 2,
  z: (first.z + second.z) / 2,
});

// A point moved along a direction.
const along = (point: Point3, direction: Point3, distance: number): Point3 => ({
  x: point.x + direction.x * distance,
  y: point.y + direction.y * distance,
  z: point.z + direction.z * distance,
});

const PLANES = Object.values(RoomPlane);

describe("pointOfTexel in dark@1", () => {
  test.each([
    [RoomPlane.BackWall, { x: -6.95, y: 4.15, z: -4.5 }, { x: 6.95, y: 0.05, z: -4.5 }],
    [RoomPlane.LeftWall, { x: -7, y: 4.15, z: 4.45 }, { x: -7, y: 0.05, z: -4.45 }],
    [RoomPlane.RightWall, { x: 7, y: 4.15, z: -4.45 }, { x: 7, y: 0.05, z: 4.45 }],
    [RoomPlane.Floor, { x: -6.95, y: 0, z: -4.45 }, { x: 6.95, y: 0, z: 4.45 }],
    [RoomPlane.Ceiling, { x: -6.95, y: 4.2, z: 4.45 }, { x: 6.95, y: 4.2, z: -4.45 }],
  ])("should put the first and the last texel of the %s at the written corners", (plane, first, last) => {
    const template = dark();
    const { width, height } = sizeOf(template, plane);
    const corners = [
      pointOfTexel({ template, plane, width, height, column: 0, row: 0 }),
      pointOfTexel({ template, plane, width, height, column: width - 1, row: height - 1 }),
    ];

    [first, last].forEach((expected, index) => {
      expect(corners[index]?.x).toBeCloseTo(expected.x, 6);
      expect(corners[index]?.y).toBeCloseTo(expected.y, 6);
      expect(corners[index]?.z).toBeCloseTo(expected.z, 6);
    });
  });
});

describe("lightmapOf in dark@1", () => {
  test.each(PLANES)("should give the %s one value per texel, each within 0–1", (plane) => {
    const { width, height } = sizeOf(dark(), plane);
    const lightmap = lightmapIn(dark(), plane);

    expect({ width: lightmap.width, height: lightmap.height, count: lightmap.values.length }).toEqual({
      width,
      height,
      count: width * height,
    });
    expect(Math.min(...lightmap.values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...lightmap.values)).toBeLessThanOrEqual(1);
  });

  test.each(
    NEIGHBOURS.flatMap(({ wall, first, second }) => [
      { wall, slot: first, neighbour: second },
      { wall, slot: second, neighbour: first },
    ]),
  )(
    "should light the centre of $slot.id at least twice as bright as the $wall midway to $neighbour.id",
    ({ wall, slot, neighbour }) => {
      const pool = brightnessAt(wall, slot.center);
      const between = brightnessAt(wall, midwayOf(slot.center, neighbour.center));

      expect(pool).toBeGreaterThanOrEqual(between * SPOTLIGHT_FACTOR);
      expect(pool).toBeGreaterThan(0);
    },
  );

  // With its spotlights, and with the room's light as the only source: there, "near < away" holds exactly when the
  // darkening is there, whatever the spotlights' cones reach.
  const LIGHTINGS = [
    { lighting: "with its spotlights", template: dark() },
    { lighting: "with the room's light only", template: darkWith({ spotlights: [] }) },
  ];

  describe.each(NEIGHBOURS.flatMap((neighbours) => LIGHTINGS.map((lighting) => ({ ...neighbours, ...lighting }))))(
    "between $first.id and $second.id, $lighting",
    ({ wall, first, second, template }) => {
      const midway = midwayOf(first.center, second.center);
      const { height } = template.room;
      const into = first.normal;

      test("should darken the wall near the floor, against the wall 1 m higher", () => {
        expect(brightnessAt(wall, { ...midway, y: NEAR_LINE }, template)).toBeLessThan(
          brightnessAt(wall, { ...midway, y: AWAY_FROM_LINE }, template),
        );
      });

      test("should darken the wall near the ceiling, against the wall 1 m lower", () => {
        expect(brightnessAt(wall, { ...midway, y: height - NEAR_LINE }, template)).toBeLessThan(
          brightnessAt(wall, { ...midway, y: height - AWAY_FROM_LINE }, template),
        );
      });

      test("should darken the floor near the wall, against the floor 1 m into the room", () => {
        const foot = { ...midway, y: 0 };

        expect(brightnessAt(RoomPlane.Floor, along(foot, into, NEAR_LINE), template)).toBeLessThan(
          brightnessAt(RoomPlane.Floor, along(foot, into, AWAY_FROM_LINE), template),
        );
      });

      test("should darken the ceiling near the wall, against the ceiling 1 m into the room", () => {
        const top = { ...midway, y: height };

        expect(brightnessAt(RoomPlane.Ceiling, along(top, into, NEAR_LINE), template)).toBeLessThan(
          brightnessAt(RoomPlane.Ceiling, along(top, into, AWAY_FROM_LINE), template),
        );
      });
    },
  );

  test.each(PLANES)("should give every texel of the %s 0 with no room light and no spotlight", (plane) => {
    const template = darkWith({ roomBrightness: 0, spotlights: [] });

    expect(new Set(lightmapIn(template, plane).values)).toEqual(new Set([0]));
  });

  test.each(lookOf(dark()).spotlights.map((spotlight, index) => ({ index, slotId: spotlight.slotId })))(
    "should never darken a texel when the spotlight of $slotId is twice as bright",
    ({ index, slotId }) => {
      const { spotlights } = lookOf(dark());
      const brighter = darkWith({
        spotlights: spotlights.map((spotlight, at) =>
          at === index ? { ...spotlight, brightness: spotlight.brightness * 2 } : spotlight,
        ),
      });
      const slot = slotOf(dark(), slotId);

      PLANES.forEach((plane) => {
        const before = lightmapIn(dark(), plane).values;
        const after = lightmapIn(brighter, plane).values;
        expect(Array.from(after).filter((value, texel) => value < (before[texel] ?? 0))).toEqual([]);
      });
      const ownWallBefore = lightmapIn(dark(), wallOf(slot)).values;
      const ownWallAfter = lightmapIn(brighter, wallOf(slot)).values;
      expect(Array.from(ownWallAfter).some((value, texel) => value > (ownWallBefore[texel] ?? 0))).toBe(true);
    },
  );

  test("should keep every texel at most 1 under a spotlight bright enough to go past it", () => {
    const [first, ...others] = lookOf(dark()).spotlights;
    if (first === undefined) throw new Error("dark@1 has no spotlight");
    const glaring = darkWith({ spotlights: [{ ...first, brightness: first.brightness * 10 }, ...others] });
    const ownWall = wallOf(slotOf(dark(), first.slotId));

    expect(Math.max(...lightmapIn(glaring, ownWall).values)).toBe(1);
    PLANES.forEach((plane) => {
      expect(Math.max(...lightmapIn(glaring, plane).values)).toBeLessThanOrEqual(1);
    });
  });

  test.each(PLANES)("should give the %s the same brightness whatever the surfaces' colours (FR-008)", (plane) => {
    const look = lookOf(dark());
    const recoloured = {
      ...darkWith({
        surfaces: {
          wall: { ...look.surfaces.wall, colour: "#ffffff" },
          floor: { ...look.surfaces.floor, colour: "#ff0000" },
          ceiling: { ...look.surfaces.ceiling, colour: "#00ff00" },
        },
      }),
      surfaces: { wall: "#ffffff", floor: "#ff0000", ceiling: "#00ff00" },
    };

    expect(Array.from(lightmapIn(recoloured, plane).values)).toEqual(Array.from(lightmapIn(dark(), plane).values));
  });
});
