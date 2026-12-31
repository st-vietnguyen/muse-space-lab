import { afterEach, describe, expect, test, vi } from "vitest";

import { measureAudio } from "../../apps/api/src/media/measure-audio.js";
import { processAudio } from "../../apps/api/src/media/process-audio.js";
import { AudioType, MediaFailure } from "../../packages/contracts/src/index.js";
import { m4aOf, MIXED_MP3, mp3Of } from "../audio.js";
import { AMPLE_TIME_MS, WORKER_TEST_LIMIT_MS } from "./support.js";

// Spec 012 FR-003, FR-005, FR-006, plan "Measuring": `processAudio` checks a stored audio original in FR-003's order.
// Its real size comes first: a file over 20 MB is never handed to the reader. Then `measureAudio` reads its content and
// length, and the domain's `checkAudio` decides: `{ failure }` with FR-003's reason, or `{ durationMs }`. The quota
// counts the original's real size twice (it and its public copy) with the creator's other files. A measure that throws
// (the deadline, a reader that cannot load) is thrown on: the attempt fails `processing-failed`, retryable, never a
// failure of the file's content. The limits are written here as plain numbers.

// The real `measureAudio`, watched: a test sees whether it ran, or makes it throw.
vi.mock("../../apps/api/src/media/measure-audio.js", { spy: true });

const MAX_BYTES = 20 * 1024 * 1024;
const QUOTA_BYTES = 200 * 1024 * 1024;

/** `MIXED_MP3` followed by zero bytes up to `size`: the zero bytes after the last frame leave its length as it is. */
const mp3Sized = (size: number) => Buffer.concat([MIXED_MP3, Buffer.alloc(size - MIXED_MP3.length)]);

const processOriginal = ({
  original,
  declaredType = AudioType.Mpeg,
  usedBytesOthers = 0,
}: {
  original: Buffer;
  declaredType?: AudioType;
  usedBytesOthers?: number;
}) => processAudio({ original, declaredType, usedBytesOthers, timeLeftMs: () => AMPLE_TIME_MS });

afterEach(() => {
  vi.mocked(measureAudio).mockReset();
});

describe("processAudio of the file's size", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should reject a file one byte over 20 MB as too large without measuring it", async () => {
    expect(await processOriginal({ original: mp3Sized(MAX_BYTES + 1) })).toEqual({ failure: MediaFailure.TooLarge });
    expect(measureAudio).not.toHaveBeenCalled();
  });

  test("should measure a file of exactly 20 MB and make it ready with its length", async () => {
    expect(await processOriginal({ original: mp3Sized(MAX_BYTES) })).toEqual({ durationMs: 26_122 });
    expect(measureAudio).toHaveBeenCalledTimes(1);
  });
});

describe("processAudio of the file's content", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should reject an M4A declared as an MP3 as a type mismatch", async () => {
    expect(await processOriginal({ original: m4aOf({ seconds: 42.5 }), declaredType: AudioType.Mpeg })).toEqual({
      failure: MediaFailure.TypeMismatch,
    });
  });

  test("should reject an M4A whose header is two frames longer than its samples as unreadable", async () => {
    const original = m4aOf({ seconds: 42.5, headerSeconds: 42.5 + 2048 / 44_100 });

    expect(await processOriginal({ original, declaredType: AudioType.Mp4 })).toEqual({
      failure: MediaFailure.Unreadable,
    });
  });

  test("should make an MP3 of 12,500 frames at 48 kHz ready with exactly 300,000 ms", async () => {
    const original = mp3Of({ sampleRate: 48_000, bitRates: Array.from({ length: 12_500 }, () => 32) });

    expect(await processOriginal({ original })).toEqual({ durationMs: 300_000 });
  });

  test("should reject an M4A of 300,001 ms as too long", async () => {
    // MP3 frames of one version and sample rate give no length that rounds to 300,001 ms; the samples of an M4A do.
    expect(await processOriginal({ original: m4aOf({ seconds: 300.001 }), declaredType: AudioType.Mp4 })).toEqual({
      failure: MediaFailure.TooLong,
    });
  });
});

describe("processAudio and the quota", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should make a file ready when it and its copy fill the quota exactly with the other files", async () => {
    const usedBytesOthers = QUOTA_BYTES - 2 * MIXED_MP3.length;

    expect(await processOriginal({ original: MIXED_MP3, usedBytesOthers })).toEqual({ durationMs: 26_122 });
  });

  test("should reject a file as over the quota when it and its copy pass it by one byte", async () => {
    const usedBytesOthers = QUOTA_BYTES - 2 * MIXED_MP3.length + 1;

    expect(await processOriginal({ original: MIXED_MP3, usedBytesOthers })).toEqual({
      failure: MediaFailure.OverQuota,
    });
  });
});

describe("processAudio when measuring throws", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should throw the measure's error, never answer a failure", async () => {
    const readerFailed = new Error("The reader could not load");
    vi.mocked(measureAudio).mockRejectedValueOnce(readerFailed);

    await expect(processOriginal({ original: MIXED_MP3 })).rejects.toBe(readerFailed);
  });

  test("should throw when no time is left for the measure", async () => {
    await expect(
      processAudio({ original: MIXED_MP3, declaredType: AudioType.Mpeg, usedBytesOthers: 0, timeLeftMs: () => 0 }),
    ).rejects.toThrow();
  });
});
