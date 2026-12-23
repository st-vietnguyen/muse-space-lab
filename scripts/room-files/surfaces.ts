import { RoomSurface } from "./enums/index.js";
import { type Field, fractalNoise } from "./noise.js";

// The textures of a realistic room's surfaces (spec 007b FR-005): a grey detail the surface's colour multiplies, a
// normal map for its grain and a roughness map for its sheen, all from seeded noise. One noise drawn at two sizes gives
// the base and the sharp texture the same pattern and the same mean brightness (plan, "Loading").

/** 8-bit pixels row by row, as sharp takes raw pixels. */
export type Pixels = { width: number; height: number; channels: 1 | 3; data: Uint8Array };

type SurfaceRecipe = {
  /** The seed of the grain; the sheen's noise takes the next one (mapSeedsOf). */
  seed: number;
  cells: number;
  octaves: number;
  /** How far the detail swings around its mean, as a share of white. */
  contrast: number;
  /** How steep the grain stands out in the normal map. */
  bump: number;
  /** How far the roughness drops below 1 where the sheen is. */
  sheen: number;
};

/** How each surface's textures are made: plaster walls, polished concrete floor, a matt ceiling. */
export const SURFACE_RECIPES = {
  [RoomSurface.Wall]: { seed: 11, cells: 6, octaves: 6, contrast: 0.16, bump: 0.6, sheen: 0.15 },
  [RoomSurface.Floor]: { seed: 23, cells: 4, octaves: 6, contrast: 0.24, bump: 0.3, sheen: 0.45 },
  [RoomSurface.Ceiling]: { seed: 37, cells: 8, octaves: 5, contrast: 0.1, bump: 0.5, sheen: 0.1 },
} as const satisfies Record<RoomSurface, SurfaceRecipe>;

// The detail's mean, as a share of white: bright, so the surface keeps the colour of the room's data.
const DETAIL_MEAN = 0.8;
// The sheen's noise is coarser than the grain.
const SHEEN_OCTAVES = 3;

/** A share of white, 0–1 (clamped), as an 8-bit value. */
export const toByte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);

// A grey image, its three channels equal, from one share of white per pixel.
const greyOf = ({ width, height, values }: Field): Pixels => ({
  width,
  height,
  channels: 3,
  data: Uint8Array.from({ length: values.length * 3 }, (_, index) => toByte(values[Math.floor(index / 3)] ?? 0)),
});

// The normals of a height field, from the slope between a pixel's neighbours; the field wraps, as the texture repeats.
const normalsOf = ({ width, height, values }: Field, steepness: number): Pixels => {
  const heightAt = (column: number, row: number) =>
    values[((row + height) % height) * width + ((column + width) % width)] ?? 0;
  const normals = Array.from({ length: width * height }, (_, index) => {
    const column = index % width;
    const row = Math.floor(index / width);
    const slopeAcross = ((heightAt(column + 1, row) - heightAt(column - 1, row)) * width) / 2;
    const slopeDown = ((heightAt(column, row + 1) - heightAt(column, row - 1)) * height) / 2;
    const normal = [-slopeAcross * steepness, slopeDown * steepness, 1];
    const length = Math.hypot(...normal);
    return normal.map((part) => (part / length + 1) / 2);
  });
  return { width, height, channels: 3, data: Uint8Array.from(normals.flat(), toByte) };
};

/** The seed of each map of a surface: the detail and the normals show the grain, the roughness the sheen. */
export const mapSeedsOf = (surface: RoomSurface) => {
  const { seed } = SURFACE_RECIPES[surface];
  return { detail: seed, normal: seed, roughness: seed + 1 } as const;
};

/** The detail, normal and roughness pixels of a surface, square, `size` pixels a side. */
export const surfaceOf = ({ surface, size }: { surface: RoomSurface; size: number }) => {
  const { cells, octaves, contrast, bump, sheen } = SURFACE_RECIPES[surface];
  const seeds = mapSeedsOf(surface);
  const grain = fractalNoise({ seed: seeds.detail, width: size, height: size, cells, octaves });
  const shine = fractalNoise({ seed: seeds.roughness, width: size, height: size, cells, octaves: SHEEN_OCTAVES });
  return {
    detail: greyOf({ ...grain, values: grain.values.map((value) => DETAIL_MEAN + contrast * (value - 0.5)) }),
    normal: normalsOf(grain, bump / cells),
    roughness: greyOf({ ...shine, values: shine.values.map((value) => 1 - sheen * value) }),
  };
};
