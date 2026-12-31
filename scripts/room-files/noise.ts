import { smoothStep } from "./smooth-step.js";

// Seeded noise for the room's textures (spec 007b FR-002): the same seed gives the same values on every run, so the
// files the script makes only change when the room does.

/** Values from 0 to 1, one per pixel, row by row. */
export type Field = { width: number; height: number; values: Float32Array };

type NoiseRequest = {
  seed: number;
  width: number;
  height: number;
  /** Noise cells across the width at the coarsest octave; the cells are square. */
  cells: number;
  /** How many octaves are summed, each with twice the cells and half the weight of the one before. */
  octaves: number;
};

// mulberry32: a small seeded generator of numbers from 0 to 1.
const randomOf = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};

type Lattice = { across: number; down: number; values: Float32Array };

const mix = (from: number, to: number, share: number) => from + (to - from) * share;

// The lattice's value at a corner; the lattice wraps, so the texture repeats without a seam.
const cornerOf = ({ across, down, values }: Lattice, column: number, row: number) =>
  values[(row % down) * across + (column % across)] ?? 0;

// Value noise at a point of the texture, from 0 to 1 across and down.
const valueAt = (lattice: Lattice, across: number, down: number) => {
  const latticeAcross = across * lattice.across;
  const latticeDown = down * lattice.down;
  const column = Math.floor(latticeAcross);
  const row = Math.floor(latticeDown);
  // Smoothed, so the noise has no creases at the cells' edges.
  const shareAcross = smoothStep(0, 1, latticeAcross - column);
  const shareDown = smoothStep(0, 1, latticeDown - row);
  const top = mix(cornerOf(lattice, column, row), cornerOf(lattice, column + 1, row), shareAcross);
  const bottom = mix(cornerOf(lattice, column, row + 1), cornerOf(lattice, column + 1, row + 1), shareAcross);
  return mix(top, bottom, shareDown);
};

/** Fractal value noise: octaves of value noise summed, each finer and weaker, scaled back to 0–1. */
export const fractalNoise = ({ seed, width, height, cells, octaves }: NoiseRequest): Field => {
  const random = randomOf(seed);
  const cellsDown = Math.max(1, Math.round((cells * height) / width));
  const lattices = Array.from({ length: octaves }, (_, octave): Lattice => {
    const across = cells * 2 ** octave;
    const down = cellsDown * 2 ** octave;
    return { across, down, values: Float32Array.from({ length: across * down }, random) };
  });
  const totalWeight = lattices.reduce((sum, _, octave) => sum + 0.5 ** octave, 0);
  const values = Float32Array.from({ length: width * height }, (_, index) => {
    const across = ((index % width) + 0.5) / width;
    const down = (Math.floor(index / width) + 0.5) / height;
    const sum = lattices.reduce((total, lattice, octave) => total + valueAt(lattice, across, down) * 0.5 ** octave, 0);
    return sum / totalWeight;
  });
  return { width, height, values };
};
