import type * as WorkerThreads from "node:worker_threads";

import { beforeEach, describe, expect, test, vi } from "vitest";

import { measureAudio } from "../../apps/api/src/media/measure-audio.js";
import { AudioType, ImageType } from "../../packages/contracts/src/index.js";
import {
  boxOf,
  id3v2TagOf,
  m4aOf,
  MIXED_MP3,
  mixedBitRatesOf,
  mp3Of,
  REFERENCE_NARRATION,
  wavOf,
  worstMp3Of,
} from "../audio.js";
import { imageOf } from "../images.js";
import { NOISE } from "../noise.js";
import { AMPLE_TIME_MS, WORKER_TEST_LIMIT_MS } from "./support.js";

// Spec 012 FR-003, FR-005, FR-006, FR-008, plan "Measuring": `measureAudio` reads a stored original in a worker thread
// of its own, with a memory limit and the attempt's deadline, and gives what its content is and its length in whole
// milliseconds. The content decides the format: MPEG layer III is `audio/mpeg`, AAC in an MPEG-4 file with no video is
// `audio/mp4`, any other recognised content is a name that is not an audio type, content no reader recognises (or that
// takes the reader past its memory limit) is no format. The length is our own readers' (MP3 frames, M4A sample table),
// never music-metadata's, which trusts an MP3's information frame and an M4A's header; a file they cannot read has no
// length. No time left: it throws before a worker starts; a deadline that passes while the worker runs: it throws; a
// worker that fails for any other reason (its reader cannot load) throws.

// Every worker `measureAudio` starts, seen through a stand-in for the constructor that builds the real one; when a test
// sets `loadFailure.script`, the worker started runs that script in place of the one asked for.
const { startedWorkers, loadFailure } = vi.hoisted(() => ({
  startedWorkers: [] as WorkerThreads.Worker[],
  loadFailure: { script: undefined as string | undefined },
}));

vi.mock("node:worker_threads", async (importOriginal) => {
  const threads = await importOriginal<typeof WorkerThreads>();
  const Worker = new Proxy(threads.Worker, {
    construct: (target, parameters: ConstructorParameters<typeof WorkerThreads.Worker>) => {
      const worker = Reflect.construct(
        target,
        loadFailure.script === undefined ? parameters : [loadFailure.script, { eval: true }],
      );
      startedWorkers.push(worker);
      return worker;
    },
  });
  return { ...threads, Worker };
});

// The worst file must be stopped by the memory limit well within this (the trial: 3 s); the test may take twice it.
const WORST_FILE_LIMIT_MS = 30_000;

// Enough `0xFF` bytes after two frames to take the reader past its memory limit (the trial: 1,048,495 warnings).
const WORST_FILLER_BYTES = 2 * 1024 * 1024;

// A worker whose deadline passed is stopped right away, long before the worst file would stop it by its memory.
const TERMINATION_LIMIT_MS = 1000;

/** A worker script that fails as it loads, as one whose reader cannot be imported does. */
const FAILING_LOAD_SCRIPT = 'throw new Error("The reader could not load");';

const measure = (original: Buffer) => measureAudio({ original, timeLeftMs: () => AMPLE_TIME_MS });

const AUDIO_TYPES: readonly string[] = Object.values(AudioType);

beforeEach(() => {
  startedWorkers.splice(0);
  loadFailure.script = undefined;
});

describe("measureAudio of an MP3", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should give audio/mpeg and the exact length of 1,000 frames of mixed bit rates without a header", async () => {
    expect(await measure(MIXED_MP3)).toEqual({ format: AudioType.Mpeg, durationMs: 26_122 });
  });

  test.each(["Xing", "Info"] as const)(
    "should give the frames' length, the %s frame as one, when that frame claims 500 frames and the stream's bytes",
    async (tag) => {
      // music-metadata takes 13,061 ms from the claim; 1,001 frames are 26,149 ms.
      const file = mp3Of({ bitRates: mixedBitRatesOf(1000), header: { tag, frames: 500 } });

      expect(await measure(file)).toEqual({ format: AudioType.Mpeg, durationMs: 26_149 });
    },
  );

  test.each([
    { version: "2", sampleRate: 24_000, durationMs: 24_000 },
    { version: "2.5", sampleRate: 8000, durationMs: 72_000 },
  ] as const)(
    "should give audio/mpeg and the frames' length of 1,000 MPEG-$version frames at $sampleRate Hz",
    async ({ version, sampleRate, durationMs }) => {
      const file = mp3Of({ version, sampleRate, bitRates: mixedBitRatesOf(1000, version) });

      expect(await measure(file)).toEqual({ format: AudioType.Mpeg, durationMs });
    },
  );

  test("should give audio/mpeg and no length for an MP3 with bytes between its frames", async () => {
    const file = mp3Of({
      bitRates: mixedBitRatesOf(1000),
      between: { afterFrame: 499, bytes: Buffer.alloc(10, 0x55) },
    });

    expect(await measure(file)).toEqual({ format: AudioType.Mpeg });
  });

  test("should give the reference narration 54,988 ms", async () => {
    expect(await measure(REFERENCE_NARRATION)).toEqual({ format: AudioType.Mpeg, durationMs: 54_988 });
  });
});

describe("measureAudio of an M4A", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should give audio/mp4 and 42,500 ms for an M4A of 42.5 s", async () => {
    expect(await measure(m4aOf({ seconds: 42.5 }))).toEqual({ format: AudioType.Mp4, durationMs: 42_500 });
  });

  test("should give audio/mp4 and no length when the header states 60 s and the samples run 1,800 s", async () => {
    expect(await measure(m4aOf({ seconds: 1800, headerSeconds: 60 }))).toEqual({ format: AudioType.Mp4 });
  });
});

describe("measureAudio of other content", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test.each([
    ["a WAV", () => Promise.resolve(wavOf({ seconds: 1 }))],
    ["an MP4 with a video track", () => Promise.resolve(m4aOf({ seconds: 10, hasVideo: true }))],
    ["an Apple Lossless M4A", () => Promise.resolve(m4aOf({ seconds: 10, codec: "alac" }))],
    ["a JPEG", () => imageOf({ type: ImageType.Jpeg, width: 64, height: 48 })],
  ])("should give %s a format that is not an audio type", async (_, fileOf) => {
    const { format } = await measure(await fileOf());

    expect(format).toEqual(expect.any(String));
    expect(AUDIO_TYPES).not.toContain(format);
  });

  test("should give random bytes no format", async () => {
    expect((await measure(NOISE)).format).toBeUndefined();
  });

  test(
    "should give no format for the worst file, stopped by the memory limit within 30 s",
    { timeout: 2 * WORST_FILE_LIMIT_MS },
    async () => {
      const startedAt = performance.now();

      const { format } = await measure(worstMp3Of({ fillerBytes: WORST_FILLER_BYTES }));

      expect(performance.now() - startedAt).toBeLessThan(WORST_FILE_LIMIT_MS);
      expect(format).toBeUndefined();
    },
  );
});

describe("measureAudio within its deadline", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test.each([0, -1])("should throw without starting a worker when %i ms are left", async (left) => {
    await expect(measureAudio({ original: MIXED_MP3, timeLeftMs: () => left })).rejects.toThrow();
    expect(startedWorkers).toHaveLength(0);
  });

  test("should throw and stop the worker when the deadline passes while it reads the worst file", async () => {
    const original = worstMp3Of({ fillerBytes: WORST_FILLER_BYTES });

    await expect(measureAudio({ original, timeLeftMs: () => 1 })).rejects.toThrow();

    expect(startedWorkers).toHaveLength(1);
    // A worker that has ended has no thread id left.
    await vi.waitFor(() => expect(startedWorkers.map((worker) => worker.threadId)).toEqual([-1]), {
      timeout: TERMINATION_LIMIT_MS,
    });
  });
});

describe("measureAudio when its worker fails", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should throw, never answer no format, when the worker fails as it loads", async () => {
    loadFailure.script = FAILING_LOAD_SCRIPT;

    await expect(measure(MIXED_MP3)).rejects.toThrow();

    expect(startedWorkers).toHaveLength(1);
  });

  test("should throw long before the deadline when the worker ends without a message or an error", async () => {
    // The attempt has 10 minutes left; a worker that ends without an answer is known at once, not at the deadline.
    const settleLimitMs = 10_000;
    loadFailure.script = "process.exit(0)";
    const startedAt = performance.now();

    await expect(measure(MIXED_MP3)).rejects.toThrow();

    expect(performance.now() - startedAt).toBeLessThan(settleLimitMs);
    expect(startedWorkers).toHaveLength(1);
  });
});

describe("measureAudio and the bytes given", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should leave the bytes given unchanged and usable after the call", async () => {
    const original = Buffer.from(MIXED_MP3);

    await measure(original);

    expect(original).toEqual(MIXED_MP3);
    expect(await measure(original)).toEqual({ format: AudioType.Mpeg, durationMs: 26_122 });
  });

  test("should read only the bytes of a view into a larger buffer", async () => {
    // The file sits at byte 3 of a larger buffer, with noise before and after it.
    const whole = Buffer.concat([NOISE.subarray(0, 3), MIXED_MP3, NOISE.subarray(0, 97)]);

    expect(await measure(whole.subarray(3, 3 + MIXED_MP3.length))).toEqual({
      format: AudioType.Mpeg,
      durationMs: 26_122,
    });
  });
});

describe("measureAudio of content recognised without a codec", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test.each([
    ["an ID3v2 tag with no frames after it", id3v2TagOf({ bodyBytes: 500 })],
    [
      "an MPEG-4 file of only its file type box",
      boxOf("ftyp", Buffer.from("M4A "), Buffer.alloc(4), Buffer.from("M4A ")),
    ],
  ])("should give %s no format", async (_, file) => {
    expect(await measure(file)).toEqual({ format: undefined, durationMs: undefined });
  });
});
