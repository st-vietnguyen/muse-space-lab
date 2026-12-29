import { beforeAll, describe, expect, test } from "vitest";

import { AUDIO_MAX_BYTES, AudioType, MediaFailure } from "../../packages/contracts/src/index.js";
import { environmentWith, runTsx } from "../support/processes.js";
import type { AudioMemoryMeasurement } from "./measure-audio-memory.js";
import { inMegabytes, measurementOf, PEAK_LIMIT_BYTES } from "./media-support.js";

// Spec 012 T006: the memory and time of processing the worst audio file a creator may upload (FR-008, SC-002). A
// child process per file, so nothing else of the test run, nor the other file, counts in its memory, builds the file
// in memory, runs `processAudio` on it as the server does, and prints one JSON line: the file's size, what
// `processAudio` gave, what `measureAudio` read of it, its resident memory just before `processAudio`, its highest
// resident memory while processing and how long that took.
// The files (plan.md "Measuring"): the worst one found while planning, two MPEG frames and then `0xFF` bytes up to the
// upload limit (a byte more and it is rejected too large without being read); and a valid MP3 as large as the limit
// allows, of MPEG-1 frames of 32 kbit/s at 44,100 Hz (104 bytes each). No MP3 of 20 MB made of frames alone is 5
// minutes or shorter (a tag or zero padding may fill the rest of a shorter one), and this one has the most frames a
// 20 MiB file can hold: the heaviest valid file to measure. So it is measured to its full length and rejected too long.
// It needs no setting. Over 350 MB: a hand-over (FR-008, HLD §9.2).

const SCRIPT_FILE = "tests/integration/measure-audio-memory.ts";

/** The files the child builds, named by its one argument. */
const WORST_FILE = "worst";
const VALID_FILE = "valid";

// floor(AUDIO_MAX_BYTES / 104) = 201,649 frames of 104 bytes, of 1,152 samples each at 44,100 Hz: 5,267,565.7 ms.
const VALID_BYTES = 20_971_496;
const VALID_DURATION_MS = 5_267_566;
// Each file is processed well within the 10 minutes of an attempt (the trial: 3 s and 0.7 s).
const PROCESSING_LIMIT_MS = 60_000;
// The child builds its file within a minute, processes it, and measures it once more for its length.
const CHILD_LIMIT_MS = 60_000 + 2 * PROCESSING_LIMIT_MS;
const SETUP_LIMIT_MS = 2 * CHILD_LIMIT_MS + 10_000;

type ChildRun = Awaited<ReturnType<typeof runTsx>>;

let worstRun: ChildRun;
let validRun: ChildRun;

const measureIn = (file: string) =>
  runTsx({ args: [SCRIPT_FILE, file], env: environmentWith({}), timeLimitMs: CHILD_LIMIT_MS });

beforeAll(async () => {
  // One after the other, so neither file's time counts the other's work.
  worstRun = await measureIn(WORST_FILE);
  validRun = await measureIn(VALID_FILE);
}, SETUP_LIMIT_MS);

const measuredOf = (run: ChildRun) => measurementOf<AudioMemoryMeasurement>(run);

describe("the memory measurement of the worst audio file", () => {
  test("should process a file of exactly the upload limit, 20 MiB", () => {
    expect(measuredOf(worstRun).originalBytes).toBe(AUDIO_MAX_BYTES);
  });

  test("should reject it as unreadable, with no format read", () => {
    const { result, measured } = measuredOf(worstRun);

    expect(result).toEqual({ failure: MediaFailure.Unreadable });
    expect(measured).toEqual({ format: undefined, durationMs: undefined });
  });

  test("should write its peak memory and its time, and peak at no more than 350 MB", () => {
    const { rssBeforeBytes, peakRssBytes, processingMs } = measuredOf(worstRun);
    console.info(`Processing the worst audio file: peak ${inMegabytes(peakRssBytes)}, ${processingMs} ms`);

    // The worker takes a copy of the file and reads it until its memory limit, so the peak is above the memory before.
    expect(peakRssBytes).toBeGreaterThan(rssBeforeBytes);
    expect(peakRssBytes).toBeLessThanOrEqual(PEAK_LIMIT_BYTES);
  });

  test("should end within 60 s", () => {
    const { processingMs } = measuredOf(worstRun);

    expect(processingMs).toBeGreaterThan(0);
    expect(processingMs).toBeLessThanOrEqual(PROCESSING_LIMIT_MS);
  });
});

describe("the memory measurement of a valid MP3 of 20 MiB", () => {
  test("should process 201,649 frames, 20,971,496 bytes, within the upload limit", () => {
    expect(measuredOf(validRun).originalBytes).toBe(VALID_BYTES);
  });

  test("should measure it as an MP3 of its full length, and reject it as too long", () => {
    const { result, measured } = measuredOf(validRun);

    expect(measured).toEqual({ format: AudioType.Mpeg, durationMs: VALID_DURATION_MS });
    expect(result).toEqual({ failure: MediaFailure.TooLong });
  });

  test("should write its peak memory and its time, and peak at no more than 350 MB", () => {
    const { rssBeforeBytes, peakRssBytes, processingMs } = measuredOf(validRun);
    console.info(`Processing a valid 20 MiB MP3: peak ${inMegabytes(peakRssBytes)}, ${processingMs} ms`);

    expect(peakRssBytes).toBeGreaterThan(rssBeforeBytes);
    expect(peakRssBytes).toBeLessThanOrEqual(PEAK_LIMIT_BYTES);
  });

  test("should end within 60 s", () => {
    const { processingMs } = measuredOf(validRun);

    expect(processingMs).toBeGreaterThan(0);
    expect(processingMs).toBeLessThanOrEqual(PROCESSING_LIMIT_MS);
  });
});
