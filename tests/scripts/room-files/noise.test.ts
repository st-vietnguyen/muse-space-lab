import { describe, expect, test } from "vitest";

import { fractalNoise } from "../../../scripts/room-files/noise.js";
import { spreadOf } from "./statistics.js";

// Spec 007b T002, FR-002: the room's files come from seeded noise, so the script makes the same bytes on every run.
// plan.md names a seeded generator with value-noise fractal sums and no function shape. Here:
// `fractalNoise({ seed, width, height, cells, octaves })` gives `{ width, height, values }`, one value per pixel, row
// by row; `cells` is the number of noise cells across the width at the coarsest octave, so two sizes of one surface
// draw the same pattern.

const NOISE = { seed: 7, width: 64, height: 32, cells: 8, octaves: 4 };

// Below this standard deviation the values are taken as flat: no grain at all.
const SMALLEST_SPREAD = 0.05;

describe("fractalNoise", () => {
  test("should give the same values for the same seed", () => {
    expect(Array.from(fractalNoise(NOISE).values)).toEqual(Array.from(fractalNoise(NOISE).values));
  });

  test("should give different values for two seeds", () => {
    const first = Array.from(fractalNoise(NOISE).values);
    const second = Array.from(fractalNoise({ ...NOISE, seed: 8 }).values);

    expect(second).not.toEqual(first);
  });

  test("should keep every value within 0–1", () => {
    const { values } = fractalNoise(NOISE);

    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
  });

  test("should vary across the pixels of one result", () => {
    expect(spreadOf(fractalNoise(NOISE).values)).toBeGreaterThan(SMALLEST_SPREAD);
  });

  test.each([
    [64, 32],
    [17, 5],
  ])("should give one value per pixel of %i × %i", (width, height) => {
    const noise = fractalNoise({ ...NOISE, width, height });

    expect({ width: noise.width, height: noise.height, count: noise.values.length }).toEqual({
      width,
      height,
      count: width * height,
    });
  });
});
