import { describe, expect, test } from "vitest";

import { RoomSurface } from "../../../scripts/room-files/enums/index.js";
import { SURFACE_RECIPES, surfaceOf } from "../../../scripts/room-files/surfaces.js";
import { meanOf, spreadOf } from "./statistics.js";

// Spec 007b T002, FR-002, FR-005: the textures of the wall, the floor and the ceiling of dark@1, made from seeded
// noise: a grey detail the surface's colour multiplies, a normal map and a roughness map. plan.md names no function
// shape. Here: `surfaceOf({ surface, size })` gives `{ detail, normal, roughness }`, each square, as
// `{ width, height, channels, data }` with `data` the 8-bit pixels row by row, as sharp takes raw pixels.
// The sizes are smaller than the room's (512 px base, 2048 px sharp, plan "File sizes") so the tests stay quick; the
// base and the sharp size keep the room's ratio of 1 to 4.

const SIZE = 64;
const BASE_SIZE = 128;
const SHARP_SIZE = 512;

const SURFACES = Object.values(RoomSurface);

// The detail's mean, as a share of white: bright enough that the colour of the data stays the surface's colour.
const DETAIL_MEAN = { lowest: 0.7, highest: 0.9 };
// A base and a sharp size of one surface differ in mean brightness by less than this share (no flash when one
// replaces the other, plan "Loading").
const MEAN_DIFFERENCE = 0.02;
// Below this standard deviation, in 8-bit levels, the detail is taken as flat: no grain.
const SMALLEST_DETAIL_SPREAD = 2;
// A normal decoded from 8 bits is of length 1 within this.
const NORMAL_LENGTH_TOLERANCE = 0.02;
// Below this standard deviation, in 8-bit levels, the roughness is taken as flat: no sheen.
const SMALLEST_ROUGHNESS_SPREAD = 1;
// Half an 8-bit level, the most a value moves when it is rounded to 8 bits.
const ROUNDING = 0.5 / 255;

type Pixels = { width: number; height: number; channels: number; data: Uint8Array };

// The pixels of one image, each as the list of its channels.
const pixelsOf = ({ channels, data }: Pixels): number[][] =>
  Array.from({ length: data.length / channels }, (_, index) =>
    Array.from(data.subarray(index * channels, (index + 1) * channels)),
  );

// A normal stored as 8 bits per channel, back to −1–1.
const decoded = (pixel: readonly number[]) => pixel.map((channel) => (channel / 255) * 2 - 1);

describe.each(SURFACES)("surfaceOf, the surface %s", (surface) => {
  test.each(["detail", "normal", "roughness"] as const)("should give %s pixels of the asked size", (map) => {
    const pixels = surfaceOf({ surface, size: SIZE })[map];

    expect({ width: pixels.width, height: pixels.height, count: pixels.data.length }).toEqual({
      width: SIZE,
      height: SIZE,
      count: SIZE * SIZE * pixels.channels,
    });
  });

  test("should give a detail that is grey, its three channels equal", () => {
    const { detail } = surfaceOf({ surface, size: SIZE });

    expect(detail.channels).toBe(3);
    expect(pixelsOf(detail).filter(([red, green, blue]) => red !== green || green !== blue)).toEqual([]);
  });

  test("should give a detail whose mean is within the written band", () => {
    const mean = meanOf(surfaceOf({ surface, size: SIZE }).detail.data) / 255;

    expect(mean).toBeGreaterThanOrEqual(DETAIL_MEAN.lowest);
    expect(mean).toBeLessThanOrEqual(DETAIL_MEAN.highest);
  });

  test("should give a detail with grain, not one flat grey", () => {
    expect(spreadOf(surfaceOf({ surface, size: SIZE }).detail.data)).toBeGreaterThan(SMALLEST_DETAIL_SPREAD);
  });

  test("should give a base and a sharp detail whose mean brightness differs by less than 2%", () => {
    const base = meanOf(surfaceOf({ surface, size: BASE_SIZE }).detail.data);
    const sharp = meanOf(surfaceOf({ surface, size: SHARP_SIZE }).detail.data);

    expect(Math.abs(sharp - base) / base).toBeLessThan(MEAN_DIFFERENCE);
  });

  test("should give normals of length 1 within rounding, facing out of the surface", () => {
    const { normal } = surfaceOf({ surface, size: SIZE });
    const normals = pixelsOf(normal).map(decoded);

    expect(normal.channels).toBe(3);
    expect(
      normals.filter(([x = 0, y = 0, z = 0]) => Math.abs(Math.hypot(x, y, z) - 1) > NORMAL_LENGTH_TOLERANCE || z <= 0),
    ).toEqual([]);
  });

  test("should keep the roughness between 1 less the surface's sheen and 1, varying across the pixels", () => {
    const { data } = surfaceOf({ surface, size: SIZE }).roughness;
    const shares = Array.from(data, (byte) => byte / 255);

    expect(Math.min(...shares)).toBeGreaterThanOrEqual(1 - SURFACE_RECIPES[surface].sheen - ROUNDING);
    expect(Math.max(...shares)).toBeLessThanOrEqual(1);
    expect(spreadOf(data)).toBeGreaterThan(SMALLEST_ROUGHNESS_SPREAD);
  });

  test("should give normals that follow the grain, not one flat normal", () => {
    const { normal } = surfaceOf({ surface, size: SIZE });

    expect(new Set(pixelsOf(normal).map((pixel) => pixel.join())).size).toBeGreaterThan(1);
  });

  test("should give the same bytes on every run", () => {
    const first = surfaceOf({ surface, size: SIZE });
    const second = surfaceOf({ surface, size: SIZE });

    expect([second.detail.data, second.normal.data, second.roughness.data]).toEqual([
      first.detail.data,
      first.normal.data,
      first.roughness.data,
    ]);
  });
});

describe("surfaceOf, the surfaces together", () => {
  test("should give each surface its own detail", () => {
    const details = SURFACES.map((surface) => surfaceOf({ surface, size: SIZE }).detail.data.join());

    expect(new Set(details).size).toBe(SURFACES.length);
  });
});
