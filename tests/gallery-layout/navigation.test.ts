import { describe, expect, test } from "vitest";

import {
  type GalleryTemplate,
  type HungArtwork,
  neighbour,
  visitOrder,
} from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";
import { minimal } from "./rooms.js";

// Spec 006 FR-009, FR-010: Next and Previous visit the artworks in the order of their places in the room, in a
// circle; from the overview Next goes to the first artwork and Previous to the last (AC-13).

// The hung artworks of the sample, as `hangArtworks` gives them, in the order the snapshot lists them.
const PEARS: HungArtwork = {
  artworkId: "three-pears",
  slotId: "right-1",
  width: 1.8,
  height: 1.8,
  center: { x: 6, y: 1.6, z: 0 },
  normal: { x: -1, y: 0, z: 0 },
};
const CHAIR: HungArtwork = {
  artworkId: "the-chair",
  slotId: "back-2",
  width: 2.4,
  height: 1.5,
  center: { x: 0, y: 1.6, z: -4 },
  normal: { x: 0, y: 0, z: 1 },
};
const HARBOUR: HungArtwork = {
  artworkId: "harbour",
  slotId: "left-1",
  width: 9 / 7,
  height: 1.8,
  center: { x: -6, y: 1.6, z: 0 },
  normal: { x: 1, y: 0, z: 0 },
};

// A room whose slots are listed neither from left to right nor by name.
function shuffledRoom(): GalleryTemplate {
  const [left, back1, back2, back3, right] = minimal().slots;
  if (left === undefined || back1 === undefined || back2 === undefined || back3 === undefined || right === undefined) {
    throw new Error("minimal@1 has fewer than five slots");
  }
  return { ...minimal(), id: "shuffled", slots: [back3, right, left, back2, back1] };
}

describe("visitOrder", () => {
  test("should visit artworks hung in right-1, back-2, left-1 in the order left-1, back-2, right-1", () => {
    expect(visitOrder(minimal(), [PEARS, CHAIR, HARBOUR])).toEqual(["harbour", "the-chair", "three-pears"]);
  });

  test("should follow the order of the room's slots, not their place or name", () => {
    expect(visitOrder(shuffledRoom(), [PEARS, CHAIR, HARBOUR])).toEqual(["three-pears", "harbour", "the-chair"]);
  });

  test("should give a list of one for one artwork", () => {
    expect(visitOrder(minimal(), [CHAIR])).toEqual(["the-chair"]);
  });

  test("should give an empty list for no artwork", () => {
    expect(visitOrder(minimal(), [])).toEqual([]);
  });

  test("should accept frozen inputs and leave them as they were", () => {
    const artworks = deepFreeze([PEARS, CHAIR, HARBOUR].map((artwork) => ({ ...artwork })));
    expect(visitOrder(minimal(), artworks)).toEqual(["harbour", "the-chair", "three-pears"]);
    expect(artworks.map((artwork) => artwork.artworkId)).toEqual(["three-pears", "the-chair", "harbour"]);
  });
});

describe("neighbour on an order of three", () => {
  const order = ["first", "second", "third"];

  test.each([
    ["first", 1, "second"],
    ["first", -1, "third"],
    ["second", 1, "third"],
    ["second", -1, "first"],
    ["third", 1, "first"],
    ["third", -1, "second"],
  ] as const)("should lead from %s with step %d to %s", (current, step, expected) => {
    expect(neighbour(order, current, step)).toBe(expected);
  });

  test.each([
    [1, "first"],
    [-1, "third"],
  ] as const)("should lead from the overview (null) with step %d to %s", (step, expected) => {
    expect(neighbour(order, null, step)).toBe(expected);
  });

  test.each([
    ["an id that is not in the order", "fourth", 1, "first"],
    ["an id that is not in the order", "fourth", -1, "third"],
    ["an empty id", "", 1, "first"],
    ["an id in other letter case", "Second", 1, "first"],
    ["a name of an object property", "constructor", -1, "third"],
  ] as const)("should treat %s (%j) as the overview: step %d leads to %s", (_, current, step, expected) => {
    expect(neighbour(order, current, step)).toBe(expected);
  });

  test("should leave a frozen order as it was", () => {
    const frozen = Object.freeze(["first", "second", "third"]);
    expect(neighbour(frozen, "third", 1)).toBe("first");
    expect(frozen).toEqual(["first", "second", "third"]);
  });
});

describe("neighbour on an order of one", () => {
  test.each([
    [null, 1],
    [null, -1],
    ["single", 1],
    ["single", -1],
  ] as const)("should lead from %s with step %d to the one artwork", (current, step) => {
    expect(neighbour(["single"], current, step)).toBe("single");
  });
});

describe("neighbour on an empty order", () => {
  test.each([
    [null, 1],
    [null, -1],
    ["gone", 1],
    ["gone", -1],
  ] as const)("should give null from %s with step %d", (current, step) => {
    expect(neighbour([], current, step)).toBeNull();
  });
});
