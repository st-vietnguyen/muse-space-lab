import { describe, expect, test } from "vitest";

import { findTemplate, type GalleryTemplate, type Slot } from "../../packages/gallery-layout/src/index.js";

// Spec 006 FR-001–FR-003, FR-010: the room `minimal` version 1 is fixed data, found by its id and version (AC-13).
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

function minimal(): GalleryTemplate {
  const template = findTemplate("minimal", 1);
  if (template === undefined) throw new Error("The room minimal@1 is missing");
  return template;
}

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

describe("findTemplate for minimal@1", () => {
  test("should return the room minimal@1 with every value written out here", () => {
    expect(findTemplate("minimal", 1)).toEqual(MINIMAL_1);
  });
});

describe("the data of minimal@1 cannot be changed by a caller", () => {
  test.each([
    ["the room's data", (template: GalleryTemplate) => template],
    ["its room", (template: GalleryTemplate) => template.room],
    ["its camera", (template: GalleryTemplate) => template.camera],
    ["its slots list", (template: GalleryTemplate) => template.slots],
    ["its first slot", (template: GalleryTemplate) => template.slots[0] ?? {}],
  ])("should freeze %s", (_, part) => {
    expect(Object.isFrozen(part(minimal()))).toBe(true);
  });

  test("should freeze every object inside the room's data", () => {
    const unfrozen = objectsIn(minimal()).filter((object) => !Object.isFrozen(object));
    expect(unfrozen).toEqual([]);
  });

  test("should refuse a caller's changes and give the same values on the next call", () => {
    const template = minimal();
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
    expect(findTemplate("minimal", 1)).toEqual(MINIMAL_1);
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
    ["dark", 1],
    ["__proto__", 1],
    ["constructor", 1],
    ["toString", 1],
    ["hasOwnProperty", 1],
  ])("should give undefined for (%j, %d)", (id, version) => {
    expect(findTemplate(id, version)).toBeUndefined();
  });
});

describe("the slots of minimal@1", () => {
  const template = minimal();
  const { width, depth, height } = template.room;
  const slotIds = template.slots.map((slot) => slot.id);

  test("should have at least five slots", () => {
    expect(template.slots.length).toBeGreaterThanOrEqual(5);
  });

  test("should give each slot an id no other slot has", () => {
    expect(new Set(slotIds).size).toBe(slotIds.length);
  });

  describe.each(slotIds)("slot %s", (slotId) => {
    const slot = template.slots.find((candidate) => candidate.id === slotId) as Slot;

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
