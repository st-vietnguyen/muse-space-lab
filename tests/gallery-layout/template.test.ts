import { describe, expect, test } from "vitest";

import {
  artworkPose,
  DARK_1,
  findTemplate,
  type GalleryTemplate,
  overviewPose,
  type Point3,
  type RealisticLook,
  type Slot,
} from "../../packages/gallery-layout/src/index.js";
import { dark, hungOne, minimal, slotOf } from "./rooms.js";

// Spec 006 FR-001–FR-003, FR-010: the room `minimal` version 1 is fixed data, found by its id and version (AC-13).
// Spec 007b FR-001, FR-003, FR-004, FR-008: the realistic room `dark` version 1 is fixed data beside it, with its
// look (surfaces, spotlights, frame, reflection, glow) as numbers and colours; minimal@1 gains none of it (AC-17).
// The whole room written out: a change to the data fails here and has to become a new version (FR-003).
const MINIMAL_1 = {
  id: "minimal",
  version: 1,
  room: { width: 12, depth: 8, height: 4 },
  surfaces: { wall: "#e9e5de", floor: "#9a8470", ceiling: "#f4f2ee" },
  light: { sky: "#fffbf2", ground: "#8c7f70", intensity: 2 },
  camera: { verticalFovDegrees: 50, fill: 0.7, wallMargin: 0.5 },
  slots: [
    { id: "left-1", center: { x: -6, y: 1.6, z: 0 }, normal: { x: 1, y: 0, z: 0 }, maxWidth: 2.4, maxHeight: 1.8 },
    { id: "back-1", center: { x: -4, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 2.4, maxHeight: 1.8 },
    { id: "back-2", center: { x: 0, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 2.4, maxHeight: 1.8 },
    { id: "back-3", center: { x: 4, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 2.4, maxHeight: 1.8 },
    { id: "right-1", center: { x: 6, y: 1.6, z: 0 }, normal: { x: -1, y: 0, z: 0 }, maxWidth: 2.4, maxHeight: 1.8 },
  ],
};

// Every object reachable from a value, the value included.
function objectsIn(value: unknown): object[] {
  if (typeof value !== "object" || value === null) return [];
  return [value, ...Object.values(value).flatMap(objectsIn)];
}

// The wall a slot's centre lies on: its plane, and the horizontal axis that runs along it with the wall's half length.
type Wall = { name: string; along: "x" | "z"; halfLength: number };

function wallsOf(template: GalleryTemplate, slot: Slot): Wall[] {
  const { width, depth } = template.room;
  return [
    { name: "back", isOn: slot.center.z === -depth / 2, along: "x" as const, halfLength: width / 2 },
    { name: "left", isOn: slot.center.x === -width / 2, along: "z" as const, halfLength: depth / 2 },
    { name: "right", isOn: slot.center.x === width / 2, along: "z" as const, halfLength: depth / 2 },
  ]
    .filter((wall) => wall.isOn)
    .map(({ name, along, halfLength }) => ({ name, along, halfLength }));
}

function wallOf(template: GalleryTemplate, slot: Slot): Wall {
  const walls = wallsOf(template, slot);
  if (walls.length !== 1) throw new Error(`Slot ${slot.id} lies on ${walls.length} walls`);
  return walls[0] as Wall;
}

// Spec 007b FR-002: the whole room dark@1 written out, with the detail the corner's measurement on the reference
// laptop allowed (T005, notes.md "Measurements"); a change to the data fails here and has to become dark@2.
const DARK_1_SLOT_SIZE = { maxWidth: 2.2, maxHeight: 1.7 };
const DARK_1_SPOTLIGHT_BEAM = { coneDegrees: 32, softness: 0.35, brightness: 1 };
const WRITTEN_DARK_1 = {
  id: "dark",
  version: 1,
  room: { width: 14, depth: 9, height: 4.2 },
  surfaces: { wall: "#2b2a2e", floor: "#3a3836", ceiling: "#1e1d20" },
  light: { sky: "#d8d4cc", ground: "#2a2826", intensity: 0.6 },
  camera: { verticalFovDegrees: 50, fill: 0.7, wallMargin: 0.5 },
  slots: [
    { id: "left-1", center: { x: -7, y: 1.6, z: 1.5 }, normal: { x: 1, y: 0, z: 0 }, ...DARK_1_SLOT_SIZE },
    { id: "left-2", center: { x: -7, y: 1.6, z: -1.5 }, normal: { x: 1, y: 0, z: 0 }, ...DARK_1_SLOT_SIZE },
    { id: "back-1", center: { x: -4.5, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...DARK_1_SLOT_SIZE },
    { id: "back-2", center: { x: 0, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...DARK_1_SLOT_SIZE },
    { id: "back-3", center: { x: 4.5, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...DARK_1_SLOT_SIZE },
    { id: "right-1", center: { x: 7, y: 1.6, z: -1.5 }, normal: { x: -1, y: 0, z: 0 }, ...DARK_1_SLOT_SIZE },
    { id: "right-2", center: { x: 7, y: 1.6, z: 1.5 }, normal: { x: -1, y: 0, z: 0 }, ...DARK_1_SLOT_SIZE },
  ],
  realism: {
    surfaces: {
      wall: { colour: "#2b2a2e", roughness: 0.9, metalness: 0 },
      floor: { colour: "#3a3836", roughness: 0.35, metalness: 0 },
      ceiling: { colour: "#1e1d20", roughness: 0.95, metalness: 0 },
    },
    spotlights: [
      { slotId: "left-1", position: { x: -5.8, y: 4.1, z: 1.5 }, target: { x: -7, y: 1.6, z: 1.5 } },
      { slotId: "left-2", position: { x: -5.8, y: 4.1, z: -1.5 }, target: { x: -7, y: 1.6, z: -1.5 } },
      { slotId: "back-1", position: { x: -4.5, y: 4.1, z: -3.3 }, target: { x: -4.5, y: 1.6, z: -4.5 } },
      { slotId: "back-2", position: { x: 0, y: 4.1, z: -3.3 }, target: { x: 0, y: 1.6, z: -4.5 } },
      { slotId: "back-3", position: { x: 4.5, y: 4.1, z: -3.3 }, target: { x: 4.5, y: 1.6, z: -4.5 } },
      { slotId: "right-1", position: { x: 5.8, y: 4.1, z: -1.5 }, target: { x: 7, y: 1.6, z: -1.5 } },
      { slotId: "right-2", position: { x: 5.8, y: 4.1, z: 1.5 }, target: { x: 7, y: 1.6, z: 1.5 } },
    ].map((spotlight) => ({ ...spotlight, ...DARK_1_SPOTLIGHT_BEAM })),
    roomBrightness: 0.12,
    edgeDarkening: { width: 0.6, strength: 0.45 },
    environmentIntensity: 0.05,
    frame: { border: 0.05, depth: 0.04, colour: "#1a1816", shadow: { spread: 0.08, drop: 0.05, strength: 0.7 } },
    reflection: { strength: 0.25 },
    glow: { strength: 0.6, radius: 0.4, threshold: 0.85 },
  },
};

// Spec 007b FR-002: the camera views of dark@1 at 16:9, worked out once from the rules of 006 (plan.md) with the room
// above: the overview, and for each place the pose facing an artwork of the place's largest size, 2.2 × 1.7, at which
// an image of 2200 × 1700 hangs. A change to the room's data or to the camera rules fails here.
const LARGEST_IMAGE = { width: 2200, height: 1700 };
const DARK_1_OVERVIEW = { position: { x: 0, y: 2.1, z: 12.943995999506388 }, target: { x: 0, y: 2.1, z: -4.5 } };
const DARK_1_POSES: Array<[string, Point3, Point3]> = [
  ["left-1", { x: -4.395955882238393, y: 1.6, z: 1.5 }, { x: -7, y: 1.6, z: 1.5 }],
  ["left-2", { x: -4.395955882238393, y: 1.6, z: -1.5 }, { x: -7, y: 1.6, z: -1.5 }],
  ["back-1", { x: -4.5, y: 1.6, z: -1.8959558822383928 }, { x: -4.5, y: 1.6, z: -4.5 }],
  ["back-2", { x: 0, y: 1.6, z: -1.8959558822383928 }, { x: 0, y: 1.6, z: -4.5 }],
  ["back-3", { x: 4.5, y: 1.6, z: -1.8959558822383928 }, { x: 4.5, y: 1.6, z: -4.5 }],
  ["right-1", { x: 4.395955882238393, y: 1.6, z: -1.5 }, { x: 7, y: 1.6, z: -1.5 }],
  ["right-2", { x: 4.395955882238393, y: 1.6, z: 1.5 }, { x: 7, y: 1.6, z: 1.5 }],
];
// How many decimal places a written view must match: the views are worked out with a tangent.
const VIEW_DIGITS = 9;

// The realistic look of dark@1, for tests that need it to exist.
function realismOfDark(): RealisticLook {
  const { realism } = dark();
  if (realism === undefined) throw new Error("The room dark@1 has no realistic look");
  return realism;
}

// Every number inside a value, each with the path that leads to it.
function numbersIn(value: unknown, path = ""): { path: string; value: number }[] {
  if (typeof value === "number") return [{ path, value }];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => numbersIn(inner, `${path}.${key}`));
}

// Every number inside a value with the path that leads to it, each to be matched within VIEW_DIGITS, for `toEqual`.
function nearNumbersOf(value: unknown) {
  return numbersIn(value).map(({ path, value: number }) => ({ path, value: expect.closeTo(number, VIEW_DIGITS) }));
}

describe("findTemplate for minimal@1", () => {
  test("should return the room minimal@1 with every value written out here", () => {
    expect(findTemplate("minimal", 1)).toEqual(MINIMAL_1);
  });

  test("should give minimal@1 no realistic look", () => {
    expect(Object.keys(minimal())).not.toContain("realism");
  });
});

describe("findTemplate for dark@1", () => {
  test("should return the room DARK_1, named dark in version 1", () => {
    const template = findTemplate("dark", 1);
    expect(template).toBe(DARK_1);
    expect([template?.id, template?.version]).toEqual(["dark", 1]);
  });

  test("should return the room dark@1 with every value written out here", () => {
    expect(findTemplate("dark", 1)).toEqual(WRITTEN_DARK_1);
  });
});

describe("the views of dark@1 are fixed (FR-002)", () => {
  test("should give the overview at 16:9 at the numbers written here", () => {
    expect(numbersIn(overviewPose(dark(), 16 / 9))).toEqual(nearNumbersOf(DARK_1_OVERVIEW));
  });

  test.each(DARK_1_POSES)(
    "should face an artwork of 2.2 × 1.7 in %s at 16:9 from the numbers written here",
    (slotId, position, target) => {
      const template = dark();
      const artwork = hungOne(template, { artworkId: `artwork-in-${slotId}`, slotId, image: LARGEST_IMAGE });
      expect(numbersIn(artworkPose(template, artwork, 16 / 9))).toEqual(nearNumbersOf({ position, target }));
    },
  );
});

describe.each([
  { name: "minimal@1", id: "minimal", room: minimal, written: MINIMAL_1 },
  { name: "dark@1", id: "dark", room: dark, written: WRITTEN_DARK_1 },
])("the data of $name cannot be changed by a caller", ({ id, room, written }) => {
  test.each([
    ["the room's data", (template: GalleryTemplate) => template],
    ["its room", (template: GalleryTemplate) => template.room],
    ["its camera", (template: GalleryTemplate) => template.camera],
    ["its slots list", (template: GalleryTemplate) => template.slots],
    ["its first slot", (template: GalleryTemplate) => template.slots[0] ?? {}],
  ])("should freeze %s", (_, part) => {
    expect(Object.isFrozen(part(room()))).toBe(true);
  });

  test("should freeze every object inside the room's data", () => {
    const unfrozen = objectsIn(room()).filter((object) => !Object.isFrozen(object));
    expect(unfrozen).toEqual([]);
  });

  test("should refuse a caller's changes and give the same values on the next call", () => {
    const template = room();
    const slot = template.slots[2];
    const attempts = [
      Reflect.set(template, "version", 2),
      Reflect.set(template.room, "width", 20),
      Reflect.set(template.camera, "fill", 1),
      Reflect.set(template.slots, "length", 0),
      Reflect.set(template.slots, 0, template.slots[4]),
      Reflect.set(slot?.center ?? {}, "x", 3),
      Reflect.set(template.surfaces, "wall", "#000000"),
    ];
    expect(attempts).toEqual([false, false, false, false, false, false, false]);
    expect(findTemplate(id, 1)).toEqual(written);
  });
});

describe("findTemplate for a room that does not exist", () => {
  test.each([
    ["minimal", 2],
    ["minimal", 0],
    ["minimal", -1],
    ["minimal", 1.5],
    ["minimal", 1.4],
    ["minimal", 0.5],
    ["minimal", Number.NaN],
    ["minimal", Number.POSITIVE_INFINITY],
    ["Minimal", 1],
    ["MINIMAL", 1],
    [" minimal", 1],
    ["minimal ", 1],
    ["minimal@1", 1],
    ["", 1],
    ["dark", 2],
    ["dark", 0],
    ["__proto__", 1],
    ["constructor", 1],
    ["toString", 1],
    ["hasOwnProperty", 1],
  ])("should give undefined for (%j, %d)", (id, version) => {
    expect(findTemplate(id, version)).toBeUndefined();
  });
});

// A room that does not exist gives no tests per slot; its other tests fail on the missing room.
describe.each([
  { name: "minimal@1", id: "minimal", room: minimal },
  { name: "dark@1", id: "dark", room: dark },
])("the slots of $name", ({ id, room }) => {
  const slotIds = findTemplate(id, 1)?.slots.map((slot) => slot.id) ?? [];

  test("should have at least five slots", () => {
    expect(room().slots.length).toBeGreaterThanOrEqual(5);
  });

  test("should give each slot an id no other slot has", () => {
    const ids = room().slots.map((slot) => slot.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe.each(slotIds)("slot %s", (slotId) => {
    const template = room();
    const { width, depth, height } = template.room;
    const slot = slotOf(template, slotId);

    test("should face a direction of length 1", () => {
      const { x, y, z } = slot.normal;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    });

    test("should face into the room: a step from the centre along the direction stays inside the room", () => {
      const step = 0.01;
      const point = {
        x: slot.center.x + slot.normal.x * step,
        y: slot.center.y + slot.normal.y * step,
        z: slot.center.z + slot.normal.z * step,
      };
      expect(Math.abs(point.x)).toBeLessThan(width / 2);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(height);
      expect(Math.abs(point.z)).toBeLessThan(depth / 2);
    });

    test("should have its centre on exactly one wall: the back, the left or the right wall", () => {
      expect(wallsOf(template, slot)).toHaveLength(1);
    });

    test("should fit its largest rectangle inside its wall, between floor and ceiling and between the wall's ends", () => {
      const wall = wallOf(template, slot);
      const along = slot.center[wall.along];
      expect(along - slot.maxWidth / 2).toBeGreaterThanOrEqual(-wall.halfLength);
      expect(along + slot.maxWidth / 2).toBeLessThanOrEqual(wall.halfLength);
      expect(slot.center.y - slot.maxHeight / 2).toBeGreaterThanOrEqual(0);
      expect(slot.center.y + slot.maxHeight / 2).toBeLessThanOrEqual(height);
      expect(slot.maxWidth).toBeGreaterThan(0);
      expect(slot.maxHeight).toBeGreaterThan(0);
    });
  });

  test("should keep apart, by more than 0, the largest rectangles of any two slots on the same wall", () => {
    const template = room();
    const pairs = template.slots.flatMap((first, index) =>
      template.slots.slice(index + 1).map((second) => [first, second] as const),
    );
    const overlapping = pairs
      .filter(([first, second]) => wallOf(template, first).name === wallOf(template, second).name)
      .filter(([first, second]) => {
        const { along } = wallOf(template, first);
        const horizontalGap =
          Math.abs(first.center[along] - second.center[along]) - (first.maxWidth + second.maxWidth) / 2;
        const verticalGap = Math.abs(first.center.y - second.center.y) - (first.maxHeight + second.maxHeight) / 2;
        return horizontalGap <= 0 && verticalGap <= 0;
      })
      .map(([first, second]) => `${first.id} and ${second.id}`);
    expect(overlapping).toEqual([]);
  });
});

describe("the slots of dark@1 beside those of minimal@1", () => {
  test("should have at least as many slots as minimal@1", () => {
    expect(dark().slots.length).toBeGreaterThanOrEqual(minimal().slots.length);
  });
});

describe("the spotlights of dark@1", () => {
  test("should give exactly one spotlight per slot, in the slots' order", () => {
    expect(realismOfDark().spotlights.map((spotlight) => spotlight.slotId)).toEqual(
      dark().slots.map((slot) => slot.id),
    );
  });

  test("should aim each spotlight at its slot's centre", () => {
    const template = dark();
    const aims = realismOfDark().spotlights.map(({ slotId, target }) => ({ slotId, target }));
    expect(aims).toEqual(template.slots.map(({ id, center }) => ({ slotId: id, target: center })));
  });

  test("should place each spotlight higher than its slot's centre and inside the room", () => {
    const template = dark();
    const { width, depth, height } = template.room;
    const misplaced = realismOfDark()
      .spotlights.filter(({ slotId, position }) => {
        const isAboveSlot = position.y > slotOf(template, slotId).center.y;
        const isInsideRoom =
          Math.abs(position.x) <= width / 2 && position.y <= height && Math.abs(position.z) <= depth / 2;
        return !isAboveSlot || !isInsideRoom;
      })
      .map(({ slotId }) => slotId);
    expect(misplaced).toEqual([]);
  });
});

describe("the realistic look of dark@1", () => {
  test("should give every number of the look as a finite number", () => {
    const numbers = numbersIn(realismOfDark());
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.filter(({ value }) => !Number.isFinite(value)).map(({ path }) => path)).toEqual([]);
  });

  test("should keep every share of the look within 0 and 1", () => {
    const { roomBrightness, edgeDarkening, reflection, frame, surfaces } = realismOfDark();
    const shares = {
      roomBrightness,
      edgeDarkening: edgeDarkening.strength,
      reflection: reflection.strength,
      frameShadow: frame.shadow.strength,
      wallRoughness: surfaces.wall.roughness,
      wallMetalness: surfaces.wall.metalness,
      floorRoughness: surfaces.floor.roughness,
      floorMetalness: surfaces.floor.metalness,
      ceilingRoughness: surfaces.ceiling.roughness,
      ceilingMetalness: surfaces.ceiling.metalness,
    };
    const outside = Object.entries(shares).filter(([, share]) => !(share >= 0 && share <= 1));
    expect(outside).toEqual([]);
  });

  test("should give the frame a border and a depth above 0", () => {
    const { border, depth } = realismOfDark().frame;
    expect({ isBorderAboveZero: border > 0, isDepthAboveZero: depth > 0 }).toEqual({
      isBorderAboveZero: true,
      isDepthAboveZero: true,
    });
  });

  test("should write every colour of the room as #rrggbb", () => {
    const template = dark();
    const { surfaces, frame } = realismOfDark();
    const colours = {
      wall: template.surfaces.wall,
      floor: template.surfaces.floor,
      ceiling: template.surfaces.ceiling,
      sky: template.light.sky,
      ground: template.light.ground,
      wallLook: surfaces.wall.colour,
      floorLook: surfaces.floor.colour,
      ceilingLook: surfaces.ceiling.colour,
      frame: frame.colour,
    };
    const malformed = Object.entries(colours).filter(([, colour]) => !/^#[0-9a-f]{6}$/i.test(colour));
    expect(malformed).toEqual([]);
  });
});
