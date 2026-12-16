import { beforeAll, describe, expect, test } from "vitest";

import {
  IMAGE_MAX_BYTES,
  IMAGE_MAX_PIXELS,
  ImageVariant,
  PROCESSING_TIMEOUT_MS,
} from "../../packages/contracts/src/index.js";
import { environmentWith, runTsx } from "../support/processes.js";
import type { ImageMemoryMeasurement } from "./measure-image-memory.js";

// Spec 011 T003: the memory of processing the largest image a creator may upload (FR-015, SC-001, SC-002). A child
// process, so nothing else of the test run counts in its memory, builds a JPEG of `WIDTH` × `HEIGHT` (the pixel limit)
// in memory, runs `processImage` on it as the server does, and prints one JSON line: the JPEG's size, what
// `processImage` gave without the copies' bytes, its resident memory just before `processImage`, its highest resident
// memory while processing and how long that took.
// It needs no setting. Over 350 MB the pixel limit is lowered: a hand-over (OQ-11, HLD §9.2).

const SCRIPT_FILE = "tests/integration/measure-image-memory.ts";

const BYTES_PER_MB = 1024 * 1024;
const WIDTH = 10_000;
const HEIGHT = IMAGE_MAX_PIXELS / WIDTH;
// The JPEG is a real upload's size: at least 15 MB, and within the upload limit.
const ORIGINAL_MIN_BYTES = 15 * BYTES_PER_MB;
const PEAK_LIMIT_BYTES = 350 * BYTES_PER_MB;
// The child may build its JPEG for up to two minutes, and then processes it within the 10 minutes of an attempt.
const BUILD_LIMIT_MS = 120_000;
const CHILD_LIMIT_MS = BUILD_LIMIT_MS + PROCESSING_TIMEOUT_MS;
const SETUP_LIMIT_MS = CHILD_LIMIT_MS + 10_000;

let run: Awaited<ReturnType<typeof runTsx>>;

beforeAll(async () => {
  run = await runTsx({
    args: [SCRIPT_FILE, String(WIDTH), String(HEIGHT)],
    env: environmentWith({}),
    timeLimitMs: CHILD_LIMIT_MS,
  });
}, SETUP_LIMIT_MS);

// The child's measurement, once it ended by itself with exit code 0 and nothing on stderr.
const measured = () => {
  const { exitCode, hasTimedOut, stderr, stdout } = run;
  expect({ exitCode, hasTimedOut, stderr }).toEqual({ exitCode: 0, hasTimedOut: false, stderr: "" });
  return JSON.parse(stdout) as ImageMemoryMeasurement;
};

const inMegabytes = (bytes: number) => `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;

describe("the memory measurement of a 50-megapixel image", () => {
  test("should process a JPEG of 15 to 20 MB", () => {
    const { originalBytes } = measured();

    expect(originalBytes).toBeGreaterThanOrEqual(ORIGINAL_MIN_BYTES);
    expect(originalBytes).toBeLessThanOrEqual(IMAGE_MAX_BYTES);
  });

  test("should make the image ready at its full size with its three copies", () => {
    expect(measured().result).toEqual({
      width: WIDTH,
      height: HEIGHT,
      isSoft: false,
      copies: {
        [ImageVariant.Story]: { width: 4096, height: 2048 },
        [ImageVariant.Gallery]: { width: 2048, height: 1024 },
        [ImageVariant.Thumb]: { width: 400, height: 200 },
      },
    });
  });

  test("should write its peak memory and its time, and peak at no more than 350 MB", () => {
    const { rssBeforeBytes, peakRssBytes, processingMs } = measured();
    console.info(`Processing a 50-megapixel image: peak ${inMegabytes(peakRssBytes)}, ${processingMs} ms`);

    // Decoding the image takes memory, so a peak sampled while it is processed is above the memory just before.
    expect(peakRssBytes).toBeGreaterThan(rssBeforeBytes);
    expect(peakRssBytes).toBeLessThanOrEqual(PEAK_LIMIT_BYTES);
  });

  test("should have the image ready within the 10 minutes of an attempt", () => {
    const { processingMs } = measured();

    expect(processingMs).toBeGreaterThan(0);
    expect(processingMs).toBeLessThanOrEqual(PROCESSING_TIMEOUT_MS);
  });
});
