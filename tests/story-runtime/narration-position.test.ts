import { describe, expect, test } from "vitest";

import { narrationMsAt } from "../../packages/story-runtime/src/index.js";
import { narrationFromZero, narrationToEnd, referenceTiming, withoutNarration } from "./stories.js";

// Spec 003b FR-002, FR-008: the expected narration position at a story time, none outside the span.
describe("narrationMsAt", () => {
  describe("the reference timing (narration 5 000 to 60 000 ms)", () => {
    test.each([
      [0, undefined],
      [4_999, undefined],
      [5_000, 0],
      [30_000, 25_000],
      [59_999, 54_999],
      [60_000, undefined],
      [65_000, undefined],
      [Number.POSITIVE_INFINITY, undefined],
      [-1, undefined],
      [Number.NEGATIVE_INFINITY, undefined],
    ])("should give %s ms -> %s", (timeMs, expected) => {
      expect(narrationMsAt(referenceTiming, timeMs)).toBe(expected);
    });
  });

  describe("a story without narration", () => {
    test.each([0, 30_000, 65_000])("should give none at %s ms", (timeMs) => {
      expect(narrationMsAt(withoutNarration, timeMs)).toBeUndefined();
    });
  });

  describe("narration from 0 lasting 30 000 ms", () => {
    test.each([
      [0, 0],
      [29_999, 29_999],
      [30_000, undefined],
    ])("should give %s ms -> %s", (timeMs, expected) => {
      expect(narrationMsAt(narrationFromZero, timeMs)).toBe(expected);
    });
  });

  describe("narration ending at the story's end", () => {
    test.each([
      [64_999, 59_999],
      [65_000, undefined],
    ])("should give %s ms -> %s", (timeMs, expected) => {
      expect(narrationMsAt(narrationToEnd, timeMs)).toBe(expected);
    });
  });

  test("should give the same answer when asked twice", () => {
    expect(narrationMsAt(referenceTiming, 12_345)).toBe(7_345);
    expect(narrationMsAt(referenceTiming, 12_345)).toBe(7_345);
  });
});
