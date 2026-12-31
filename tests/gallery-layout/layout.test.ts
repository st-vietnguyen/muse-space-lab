import { describe, expect, test } from "vitest";

import {
  type GalleryTemplate,
  hangArtworks,
  LayoutFault,
  type Placement,
} from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";
import { dark, hung, hungOne, minimal, slotOf } from "./rooms.js";

// Spec 006 FR-004–FR-006, FR-010, SC-001, SC-002: artworks are hung in the room's slots, keeping their proportions,
// at the largest size the slot allows, at the slot's centre and facing its way; a list that names a slot twice,
// an artwork twice, a slot the room does not have or an image size not above 0 is refused as a whole (AC-03, AC-13).

const DIGITS = 9;
const TOLERANCE = 1e-9;

// A small room with slots of other sizes than minimal@1's 2.4 × 1.8.
function testRoom(): GalleryTemplate {
  return {
    id: "test-room",
    version: 1,
    room: { width: 10, depth: 4, height: 3 },
    surfaces: { wall: "#ffffff", floor: "#808080", ceiling: "#ffffff" },
    light: { sky: "#ffffff", ground: "#808080", intensity: 1 },
    camera: { verticalFovDegrees: 50, fill: 0.7, wallMargin: 0.5 },
    slots: [
      { id: "tall", center: { x: -3, y: 1.5, z: -2 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 1, maxHeight: 2 },
      { id: "wide", center: { x: 2, y: 1.5, z: -2 }, normal: { x: 0, y: 0, z: 1 }, maxWidth: 4, maxHeight: 1 },
      { id: "small", center: { x: 5, y: 1, z: 0 }, normal: { x: -1, y: 0, z: 0 }, maxWidth: 0.3, maxHeight: 0.2 },
    ],
  };
}

function placement(artworkId: string, slotId: string, image = { width: 1600, height: 1000 }): Placement {
  return { artworkId, slotId, image };
}

const SHAPES = [
  { name: "16:10", width: 1600, height: 1000 },
  { name: "10:14", width: 1000, height: 1400 },
  { name: "1:1", width: 1200, height: 1200 },
  { name: "10:1", width: 3000, height: 300 },
  { name: "1:10", width: 300, height: 3000 },
];

describe("hangArtworks: the hung size", () => {
  // [slot, image width, image height, hung width, hung height]
  test.each([
    ["back-2", 1600, 1000, 2.4, 1.5],
    ["back-2", 1000, 1400, 9 / 7, 1.8],
    ["back-2", 1200, 1200, 1.8, 1.8],
    ["back-2", 3000, 300, 2.4, 0.24],
    ["back-2", 300, 3000, 0.18, 1.8],
  ])("should hang an image of %s, %d × %d, in minimal@1 at %s × %s", (slotId, width, height, hungWidth, hungHeight) => {
    const artwork = hungOne(minimal(), placement("artwork", slotId, { width, height }));
    expect(artwork.width).toBeCloseTo(hungWidth, DIGITS);
    expect(artwork.height).toBeCloseTo(hungHeight, DIGITS);
  });

  // In a slot taller than wide (1 × 2) or much wider (4 × 1) the other direction decides for some of the same images.
  test.each([
    ["tall", 1600, 1000, 1, 0.625],
    ["tall", 1000, 1400, 1, 1.4],
    ["tall", 1200, 1200, 1, 1],
    ["tall", 3000, 300, 1, 0.1],
    ["tall", 300, 3000, 0.2, 2],
    ["wide", 1600, 1000, 1.6, 1],
    ["wide", 1000, 1400, 5 / 7, 1],
    ["wide", 1200, 1200, 1, 1],
    ["wide", 3000, 300, 4, 0.4],
    ["wide", 300, 3000, 0.1, 1],
  ])(
    "should hang an image in the test room's slot %s, %d × %d, at %s × %s",
    (slotId, width, height, hungWidth, hungHeight) => {
      const artwork = hungOne(testRoom(), placement("artwork", slotId, { width, height }));
      expect(artwork.width).toBeCloseTo(hungWidth, DIGITS);
      expect(artwork.height).toBeCloseTo(hungHeight, DIGITS);
    },
  );

  const cases = [minimal(), testRoom()].flatMap((template) =>
    template.slots.flatMap((slot) =>
      SHAPES.map((shape) => ({ label: `${template.id} ${slot.id}, ${shape.name}`, template, slot, shape })),
    ),
  );

  describe.each(cases)("$label", ({ template, slot, shape }) => {
    test("should keep the image's width ÷ height to 1e-9", () => {
      const artwork = hungOne(template, placement("artwork", slot.id, shape));
      expect(Math.abs(artwork.width / artwork.height - shape.width / shape.height)).toBeLessThanOrEqual(TOLERANCE);
    });

    test("should exceed neither the slot's largest width nor its largest height", () => {
      const artwork = hungOne(template, placement("artwork", slot.id, shape));
      expect(artwork.width).toBeLessThanOrEqual(slot.maxWidth + TOLERANCE);
      expect(artwork.height).toBeLessThanOrEqual(slot.maxHeight + TOLERANCE);
    });

    test("should reach the slot's limit in one direction", () => {
      const artwork = hungOne(template, placement("artwork", slot.id, shape));
      const reaches = [
        Math.abs(artwork.width - slot.maxWidth) <= TOLERANCE,
        Math.abs(artwork.height - slot.maxHeight) <= TOLERANCE,
      ];
      expect(reaches).toContain(true);
    });
  });

  // 1.8 / 50 × 50 and 2.4 / 37 × 37 round one step above the limit; the limiting side is the limit itself.
  test("should hang an image of 1 × 50 in minimal@1 at a height of exactly 1.8", () => {
    const artwork = hungOne(minimal(), placement("artwork", "back-2", { width: 1, height: 50 }));
    expect(artwork.height).toBe(1.8);
    expect(artwork.width).toBeLessThanOrEqual(2.4);
  });

  test("should hang an image of 37 × 1 in minimal@1 at a width of exactly 2.4", () => {
    const artwork = hungOne(minimal(), placement("artwork", "back-2", { width: 37, height: 1 }));
    expect(artwork.width).toBe(2.4);
    expect(artwork.height).toBeLessThanOrEqual(1.8);
  });

  test("should enlarge a small image (16 × 10) to the hung size of 1600 × 1000", () => {
    const small = hungOne(minimal(), placement("artwork", "back-2", { width: 16, height: 10 }));
    const large = hungOne(minimal(), placement("artwork", "back-2", { width: 1600, height: 1000 }));
    expect(small.width).toBeCloseTo(large.width, DIGITS);
    expect(small.height).toBeCloseTo(large.height, DIGITS);
  });
});

describe("hangArtworks: place and order", () => {
  test.each(minimal().slots.map((slot) => slot.id))(
    "should give the artwork in %s its slot's centre and facing direction, its own id and the slot's id",
    (slotId) => {
      const template = minimal();
      const slot = slotOf(template, slotId);
      expect(hung(template, [placement(`artwork-in-${slotId}`, slotId)])).toEqual([
        {
          artworkId: `artwork-in-${slotId}`,
          slotId,
          width: expect.closeTo(2.4, DIGITS),
          height: expect.closeTo(1.5, DIGITS),
          center: slot.center,
          normal: slot.normal,
        },
      ]);
    },
  );

  test("should hang three artworks in three slots, in the list's order", () => {
    const template = minimal();
    const artworks = hung(template, [
      placement("pears", "right-1", { width: 1000, height: 1400 }),
      placement("chair", "back-2", { width: 1600, height: 1000 }),
      placement("harbour", "left-1", { width: 1200, height: 1200 }),
    ]);
    expect(artworks).toEqual([
      {
        artworkId: "pears",
        slotId: "right-1",
        width: expect.closeTo(9 / 7, DIGITS),
        height: expect.closeTo(1.8, DIGITS),
        center: { x: 6, y: 1.6, z: 0 },
        normal: { x: -1, y: 0, z: 0 },
      },
      {
        artworkId: "chair",
        slotId: "back-2",
        width: expect.closeTo(2.4, DIGITS),
        height: expect.closeTo(1.5, DIGITS),
        center: { x: 0, y: 1.6, z: -4 },
        normal: { x: 0, y: 0, z: 1 },
      },
      {
        artworkId: "harbour",
        slotId: "left-1",
        width: expect.closeTo(1.8, DIGITS),
        height: expect.closeTo(1.8, DIGITS),
        center: { x: -6, y: 1.6, z: 0 },
        normal: { x: 1, y: 0, z: 0 },
      },
    ]);
  });

  test("should hang the test room's artworks at its own slots' centres and directions", () => {
    const artworks = hung(testRoom(), [placement("a", "small"), placement("b", "tall")]);
    expect(artworks.map(({ artworkId, slotId, center, normal }) => ({ artworkId, slotId, center, normal }))).toEqual([
      { artworkId: "a", slotId: "small", center: { x: 5, y: 1, z: 0 }, normal: { x: -1, y: 0, z: 0 } },
      { artworkId: "b", slotId: "tall", center: { x: -3, y: 1.5, z: -2 }, normal: { x: 0, y: 0, z: 1 } },
    ]);
  });

  test("should hang artworks whose ids are names of object properties, each once in its own slot", () => {
    const artworks = hung(minimal(), [
      placement("constructor", "back-1"),
      placement("__proto__", "back-2"),
      placement("toString", "back-3"),
    ]);
    expect(artworks.map(({ artworkId, slotId }) => ({ artworkId, slotId }))).toEqual([
      { artworkId: "constructor", slotId: "back-1" },
      { artworkId: "__proto__", slotId: "back-2" },
      { artworkId: "toString", slotId: "back-3" },
    ]);
  });

  test("should give an empty result for an empty list", () => {
    expect(hangArtworks(minimal(), [])).toEqual({ ok: true, artworks: [] });
  });
});

describe("hangArtworks: refused lists", () => {
  test.each([
    ["a slot the room does not have", "back-9"],
    ["an empty slot id", ""],
    ["__proto__", "__proto__"],
    ["constructor", "constructor"],
    ["toString", "toString"],
    ["a slot id in other letter case", "Back-2"],
    ["a slot id in upper case", "BACK-2"],
    ["a slot id with a space", " back-2"],
  ])("should refuse %s (%j) with UnknownSlot and nothing hung", (_, slotId) => {
    expect(hangArtworks(minimal(), [placement("first", "back-1"), placement("second", slotId)])).toEqual({
      ok: false,
      fault: LayoutFault.UnknownSlot,
      artworkId: "second",
    });
  });

  test("should refuse a slot of another room with UnknownSlot", () => {
    expect(hangArtworks(testRoom(), [placement("first", "back-2")])).toEqual({
      ok: false,
      fault: LayoutFault.UnknownSlot,
      artworkId: "first",
    });
  });

  test("should refuse the same slot twice in a row with SlotTaken, naming the second", () => {
    expect(hangArtworks(minimal(), [placement("first", "back-2"), placement("second", "back-2")])).toEqual({
      ok: false,
      fault: LayoutFault.SlotTaken,
      artworkId: "second",
    });
  });

  test("should refuse the same slot twice, apart in the list, with SlotTaken, naming the second", () => {
    expect(
      hangArtworks(minimal(), [
        placement("first", "left-1"),
        placement("second", "back-1"),
        placement("third", "left-1"),
      ]),
    ).toEqual({ ok: false, fault: LayoutFault.SlotTaken, artworkId: "third" });
  });

  test.each(["twice", "constructor", "__proto__", "toString"])(
    "should refuse the same artwork %j in two slots with ArtworkTwice",
    (artworkId) => {
      expect(
        hangArtworks(minimal(), [
          placement("first", "back-1"),
          placement(artworkId, "back-2"),
          placement(artworkId, "back-3"),
        ]),
      ).toEqual({ ok: false, fault: LayoutFault.ArtworkTwice, artworkId });
    },
  );

  test.each([
    ["a width of 0", { width: 0, height: 1000 }],
    ["a height of 0", { width: 1600, height: 0 }],
    ["a width of -0", { width: -0, height: 1000 }],
    ["a width below 0", { width: -1600, height: 1000 }],
    ["a height below 0", { width: 1600, height: -1 }],
    ["a width of NaN", { width: Number.NaN, height: 1000 }],
    ["a height of NaN", { width: 1600, height: Number.NaN }],
    ["a width of Infinity", { width: Number.POSITIVE_INFINITY, height: 1000 }],
    ["a height of Infinity", { width: 1600, height: Number.POSITIVE_INFINITY }],
    ["a width of -Infinity", { width: Number.NEGATIVE_INFINITY, height: 1000 }],
    ["both sides of Infinity", { width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY }],
  ])("should refuse an image with %s with ImageSize and nothing hung", (_, image) => {
    expect(hangArtworks(minimal(), [placement("first", "back-1"), placement("second", "back-2", image)])).toEqual({
      ok: false,
      fault: LayoutFault.ImageSize,
      artworkId: "second",
    });
  });

  test.each([
    [
      "an unknown slot before a bad image size",
      [placement("a", "back-1"), placement("b", "nowhere"), placement("c", "back-2", { width: 0, height: 1 })],
      { fault: LayoutFault.UnknownSlot, artworkId: "b" },
    ],
    [
      "a bad image size before an unknown slot",
      [placement("a", "back-1"), placement("b", "back-2", { width: 0, height: 1 }), placement("c", "nowhere")],
      { fault: LayoutFault.ImageSize, artworkId: "b" },
    ],
    [
      "a slot taken before an artwork twice",
      [placement("a", "back-1"), placement("b", "back-1"), placement("a", "back-2")],
      { fault: LayoutFault.SlotTaken, artworkId: "b" },
    ],
    [
      "an artwork twice before a slot taken",
      [placement("a", "back-1"), placement("a", "back-2"), placement("b", "back-1")],
      { fault: LayoutFault.ArtworkTwice, artworkId: "a" },
    ],
    [
      "a slot taken before an unknown slot",
      [placement("a", "back-1"), placement("b", "back-1"), placement("c", "nowhere")],
      { fault: LayoutFault.SlotTaken, artworkId: "b" },
    ],
  ])("should report the first fault in the list's order: %s", (_, placements, fault) => {
    expect(hangArtworks(minimal(), placements)).toEqual({ ok: false, ...fault });
  });

  // The snapshot's list has no upper bound. A check of each entry against all entries before it does quadratic work
  // and runs past the test's time limit on this list.
  test("should refuse 200 000 placements on one slot with SlotTaken, naming the second", () => {
    const placements = Array.from({ length: 200_000 }, (_, index) => placement(`artwork-${index}`, "back-2"));
    expect(hangArtworks(minimal(), placements)).toEqual({
      ok: false,
      fault: LayoutFault.SlotTaken,
      artworkId: "artwork-1",
    });
  });
});

describe("hangArtworks: one artwork per slot (SC-002)", () => {
  const slotIds = minimal().slots.map((slot) => slot.id);

  // Every list of 1 to 5 entries over the five slots of minimal@1, repeats allowed: 3905 lists.
  const lists = [1, 2, 3, 4, 5].flatMap((length) =>
    Array.from({ length }).reduce<string[][]>(
      (prefixes) => prefixes.flatMap((prefix) => slotIds.map((slotId) => [...prefix, slotId])),
      [[]],
    ),
  );
  const toPlacements = (slots: readonly string[]) =>
    slots.map((slotId, index) => placement(`artwork-${index}`, slotId));
  const firstRepeat = (slots: readonly string[]) => slots.findIndex((slotId, index) => slots.indexOf(slotId) < index);

  test("should refuse every list that names one slot twice with SlotTaken, naming the first entry that repeats", () => {
    const withRepeat = lists.filter((slots) => firstRepeat(slots) >= 0);
    const wrong = withRepeat
      .map((slots) => ({ slots, result: hangArtworks(minimal(), toPlacements(slots)) }))
      .filter(
        ({ slots, result }) =>
          result.ok || result.fault !== LayoutFault.SlotTaken || result.artworkId !== `artwork-${firstRepeat(slots)}`,
      )
      .map(({ slots }) => slots.join(" "));
    expect(withRepeat.length).toBeGreaterThan(3000);
    expect(wrong).toEqual([]);
  });

  test("should accept every list of different slots, each slot hung once and as given", () => {
    const withoutRepeat = lists.filter((slots) => firstRepeat(slots) < 0);
    const wrong = withoutRepeat
      .map((slots) => ({ slots, result: hangArtworks(minimal(), toPlacements(slots)) }))
      .filter(
        ({ slots, result }) => !result.ok || result.artworks.map((artwork) => artwork.slotId).join() !== slots.join(),
      )
      .map(({ slots }) => slots.join(" "));
    expect(withoutRepeat).toHaveLength(325);
    expect(wrong).toEqual([]);
  });
});

describe("hangArtworks: the inputs", () => {
  const placements = () => [
    placement("a", "tall", { width: 1000, height: 1400 }),
    placement("b", "wide", { width: 3000, height: 300 }),
  ];

  test("should leave the room and the placements as they were", () => {
    const template = testRoom();
    const given = placements();
    hangArtworks(template, given);
    expect(template).toEqual(testRoom());
    expect(given).toEqual(placements());
  });

  test("should leave a refused list as it was", () => {
    const given = [placement("a", "tall"), placement("b", "tall")];
    hangArtworks(testRoom(), given);
    expect(given).toEqual([placement("a", "tall"), placement("b", "tall")]);
  });

  test("should accept a frozen room and frozen placements and give the same result", () => {
    expect(hangArtworks(deepFreeze(testRoom()), deepFreeze(placements()))).toEqual({
      ok: true,
      artworks: hung(testRoom(), placements()),
    });
  });
});

// Spec 007b FR-001, FR-009: the hanging rules of 006 hold in the realistic room dark@1 (AC-17).
describe("hangArtworks in dark@1", () => {
  const placements = [
    placement("wide", "left-2", { width: 1600, height: 1000 }),
    placement("tall", "back-3", { width: 1000, height: 1400 }),
    placement("square", "right-2", { width: 1200, height: 1200 }),
  ];

  test("should hang a wide, a tall and a square artwork at their slots' centres, facing their slots' way", () => {
    const template = dark();
    expect(
      hung(template, placements).map(({ artworkId, slotId, center, normal }) => ({
        artworkId,
        center,
        normal,
        slotId,
      })),
    ).toEqual(
      placements.map(({ artworkId, slotId }) => ({
        artworkId,
        center: slotOf(template, slotId).center,
        normal: slotOf(template, slotId).normal,
        slotId,
      })),
    );
  });

  test.each(placements)(
    "should hang $artworkId within its slot's limits, reaching one of them, at its image's proportions",
    (given) => {
      const slot = slotOf(dark(), given.slotId);
      const artwork = hungOne(dark(), given);
      expect(artwork.width).toBeLessThanOrEqual(slot.maxWidth + TOLERANCE);
      expect(artwork.height).toBeLessThanOrEqual(slot.maxHeight + TOLERANCE);
      expect([
        Math.abs(artwork.width - slot.maxWidth) <= TOLERANCE,
        Math.abs(artwork.height - slot.maxHeight) <= TOLERANCE,
      ]).toContain(true);
      expect(artwork.width / artwork.height).toBeCloseTo(given.image.width / given.image.height, DIGITS);
    },
  );

  test("should refuse a slot dark@1 does not have (left-3) with UnknownSlot", () => {
    expect(hangArtworks(dark(), [...placements, placement("fourth", "left-3")])).toEqual({
      ok: false,
      fault: LayoutFault.UnknownSlot,
      artworkId: "fourth",
    });
  });
});
