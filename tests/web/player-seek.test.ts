import { describe, expect, test } from "vitest";

import { isSeekKey, keySeekTargetMs, skipTargetMs } from "../../apps/web/src/ui/player-seek.js";
import { referenceTiming, singleScene } from "../story-runtime/stories.js";

// T002b: where Skip and the keys of the progress bar seek to, taken out of the player (spec 004, unchanged).
// Reference timing: scenes of 15 000, 25 000 and 25 000 ms, length 65 000 ms.
const LENGTH = 65_000;

describe("skipTargetMs", () => {
  test.each([
    [0, 15_000],
    [1, 40_000],
  ])("should give the start of the next scene from scene %i: %i ms", (sceneIndex, expected) => {
    expect(skipTargetMs(referenceTiming, sceneIndex)).toBe(expected);
  });

  test("should give the story's length from the last scene", () => {
    expect(skipTargetMs(referenceTiming, 2)).toBe(LENGTH);
  });

  test("should give the story's length in a story of one scene", () => {
    expect(skipTargetMs(singleScene, 0)).toBe(10_000);
  });
});

describe("keySeekTargetMs", () => {
  test("should seek 5 000 ms forward with ArrowRight", () => {
    expect(keySeekTargetMs("ArrowRight", 10_000, LENGTH)).toBe(15_000);
  });

  test("should seek 5 000 ms back with ArrowLeft", () => {
    expect(keySeekTargetMs("ArrowLeft", 10_000, LENGTH)).toBe(5_000);
  });

  // The clock limits a seek to the story (003 FR-007); the function does not.
  test("should give a time before 0 with ArrowLeft near the start, unlimited", () => {
    expect(keySeekTargetMs("ArrowLeft", 2_000, LENGTH)).toBe(-3_000);
  });

  test("should give a time after the length with ArrowRight near the end, unlimited", () => {
    expect(keySeekTargetMs("ArrowRight", 63_000, LENGTH)).toBe(68_000);
  });

  test("should seek to 0 with Home", () => {
    expect(keySeekTargetMs("Home", 30_000, LENGTH)).toBe(0);
  });

  test("should seek to the length with End", () => {
    expect(keySeekTargetMs("End", 30_000, LENGTH)).toBe(LENGTH);
  });

  test.each(["ArrowUp", "PageDown", "a", "Enter", ""])("should give no target for the key %j", (key) => {
    expect(keySeekTargetMs(key, 30_000, LENGTH)).toBeUndefined();
  });

  // No keyboard sends these; a plain object lookup would find an inherited property (notes.md, "Deviations").
  test.each(["constructor", "__proto__", "toString"])("should give no target for the key %j", (key) => {
    expect(keySeekTargetMs(key, 30_000, LENGTH)).toBeUndefined();
  });
});

describe("isSeekKey", () => {
  test.each(["ArrowLeft", "ArrowRight", "Home", "End"])("should say the key %j seeks", (key) => {
    expect(isSeekKey(key)).toBe(true);
  });

  test.each(["ArrowUp", "PageDown", "a", "Enter", "", "Escape"])("should say the key %j does not seek", (key) => {
    expect(isSeekKey(key)).toBe(false);
  });

  // No keyboard sends these; a plain object lookup would find an inherited property.
  test.each(["constructor", "__proto__", "toString"])("should say the key %j does not seek", (key) => {
    expect(isSeekKey(key)).toBe(false);
  });
});
