import { describe, expect, test } from "vitest";

import { m4aSampleSecondsOf } from "../../apps/api/src/media/measure-audio-worker.js";
import { AAC_FRAME_SAMPLES, boxOf, m4aOf, SAMPLE_RATE, type SampleRun } from "../audio.js";
import { NOISE } from "../noise.js";

// Spec 012 FR-005 (the owner's answer 1 on #25), plan "The M4A sample length": an M4A's length is what the samples of
// its one sound track add up to in its sample table (`stts`), never what its header (`mdhd`) states. Every sample is
// one AAC frame of 1,024 or 2,048 audio samples, the same for the whole track; only the last may be shorter. A header
// more than one frame off the samples, a table whose deltas are not frames, and any file the reader cannot walk safely
// (FR-003, unreadable) give no length. FR-008: the reader parses untrusted bytes, so every size is checked against its
// parent and the file, and the largest table that fits in 20 MB is read in well under a second.

/** One frame's ticks when the timescale is the sample rate. */
const FRAME_TICKS = AAC_FRAME_SAMPLES;

/** The length of `ticks` at the default timescale, the sample rate. */
const secondsOf = (ticks: number) => ticks / SAMPLE_RATE;

/** `count` frames of `delta` ticks each, at the default timescale. */
const runOf = (count: number, delta: number): SampleRun => ({ count, delta });

// Twenty MPEG-1 layer III frames of 128 kbit/s at 44.1 kHz (417 bytes each), silent.
const MP3_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x44]), Buffer.alloc(413)]);
const MP3 = Buffer.concat(Array.from({ length: 20 }, () => MP3_FRAME));

/** A box header that states `size` (or a 64-bit `largeSize`), followed by `bodyBytes` zero bytes. */
const boxClaiming = ({
  type,
  size,
  largeSize,
  bodyBytes,
}: {
  type: string;
  size: number;
  largeSize?: bigint;
  bodyBytes: number;
}) => {
  const header = Buffer.alloc(largeSize === undefined ? 8 : 16);
  header.writeUInt32BE(size);
  header.write(type, 4, "latin1");
  if (largeSize !== undefined) header.writeBigUInt64BE(largeSize, 8);
  return Buffer.concat([header, Buffer.alloc(bodyBytes)]);
};

/** The `hdlr` of a sound track: version and flags, a reserved field, "soun", three reserved fields and a name. */
const SOUND_HANDLER = boxOf(
  "hdlr",
  Buffer.alloc(8),
  Buffer.from("soun", "latin1"),
  Buffer.alloc(12),
  Buffer.from("Sound\0"),
);

describe("m4aSampleSecondsOf, the length", () => {
  test("should give 42.5 s for an M4A of 42.5 s whose header agrees", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5 }))).toBe(42.5);
  });

  test("should give the sum of frames of 1,024 ticks with a shorter last frame", () => {
    const ticks = 300 * FRAME_TICKS + 17;
    const file = m4aOf({ seconds: secondsOf(ticks), sampleDeltas: [runOf(300, FRAME_TICKS), runOf(1, 17)] });

    expect(m4aSampleSecondsOf(file)).toBe(secondsOf(ticks));
  });

  test("should give the sum of frames of 2,048 ticks at a timescale equal to the sample rate", () => {
    const ticks = 400 * 2048 + 1000;
    const file = m4aOf({ seconds: secondsOf(ticks), sampleDeltas: [runOf(400, 2048), runOf(1, 1000)] });

    expect(m4aSampleSecondsOf(file)).toBe(secondsOf(ticks));
  });

  test("should give the frames' length at a timescale other than the sample rate", () => {
    // At 48 kHz and a timescale of 90,000, a frame of 1,024 audio samples is 1,920 ticks: 100 frames and one of 960.
    const file = m4aOf({ seconds: 2.144, timescale: 90_000, sampleRate: 48_000 });

    expect(m4aSampleSecondsOf(file)).toBe(192_960 / 90_000);
  });

  test("should give the samples' length when the header states one frame more", () => {
    const file = m4aOf({ seconds: 42.5, headerSeconds: 42.5 + secondsOf(FRAME_TICKS) });

    expect(m4aSampleSecondsOf(file)).toBe(42.5);
  });

  test("should give the samples' length when the header states one frame less", () => {
    const file = m4aOf({ seconds: 42.5, headerSeconds: 42.5 - secondsOf(FRAME_TICKS) });

    expect(m4aSampleSecondsOf(file)).toBe(42.5);
  });

  test("should give no length when the header states one tick more than a frame above the samples", () => {
    const file = m4aOf({ seconds: 42.5, headerSeconds: 42.5 + secondsOf(FRAME_TICKS + 1) });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length when the header states one tick more than a frame below the samples", () => {
    const file = m4aOf({ seconds: 42.5, headerSeconds: 42.5 - secondsOf(FRAME_TICKS + 1) });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  // The tolerance is the track's frame, never 1,024 ticks nor the shorter last delta.
  const HE_AAC_TICKS = 400 * 2048 + 1500;
  const heAacOf = (headerTicks: number) =>
    m4aOf({
      seconds: secondsOf(HE_AAC_TICKS),
      headerSeconds: secondsOf(headerTicks),
      sampleDeltas: [runOf(400, 2048), runOf(1, 1500)],
    });

  test("should give the samples' length when the header states one frame of 2,048 ticks more", () => {
    expect(m4aSampleSecondsOf(heAacOf(HE_AAC_TICKS + 2048))).toBe(secondsOf(HE_AAC_TICKS));
  });

  test("should give no length when the header states 2,049 ticks more than frames of 2,048", () => {
    expect(m4aSampleSecondsOf(heAacOf(HE_AAC_TICKS + 2049))).toBeUndefined();
  });

  // At 48 kHz and a timescale of 90,000, a frame is 1,920 ticks; the samples are 192,960 ticks.
  const ninetyKilohertzOf = (headerTicks: number) =>
    m4aOf({ seconds: 2.144, headerSeconds: headerTicks / 90_000, timescale: 90_000, sampleRate: 48_000 });

  test("should give the samples' length when the header states one frame of 1,920 ticks more", () => {
    expect(m4aSampleSecondsOf(ninetyKilohertzOf(192_960 + 1920))).toBe(192_960 / 90_000);
  });

  test("should give no length when the header states 1,921 ticks more than frames of 1,920", () => {
    expect(m4aSampleSecondsOf(ninetyKilohertzOf(192_960 + 1921))).toBeUndefined();
  });

  test("should give no length for a header of 60 s over samples of 1,800 s", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 1800, headerSeconds: 60 }))).toBeUndefined();
  });

  test("should give no length for a header of 1,800 s over samples of 60 s", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 60, headerSeconds: 1800 }))).toBeUndefined();
  });

  test("should read the length from an mdhd of version 1", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, headerVersion: 1 }))).toBe(42.5);
  });

  test("should read a file whose boxes have 64-bit sizes", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, hasLargeSizes: true }))).toBe(42.5);
  });

  test("should read a moov that is the last box with size 0", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, isMoovOpenEnded: true }))).toBe(42.5);
  });
});

describe("m4aSampleSecondsOf, a file that is no M4A", () => {
  test("should give no length for empty bytes", () => {
    expect(m4aSampleSecondsOf(new Uint8Array(0))).toBeUndefined();
  });

  test("should give no length for random bytes", () => {
    expect(m4aSampleSecondsOf(NOISE)).toBeUndefined();
  });

  test("should give no length for an MP3", () => {
    expect(m4aSampleSecondsOf(MP3)).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, the movie and its tracks", () => {
  test("should give no length for a file without moov", () => {
    const file = Buffer.concat([boxOf("ftyp", Buffer.from("M4A ")), boxOf("mdat", Buffer.alloc(4096))]);

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a file with two moov", () => {
    const file = Buffer.concat([m4aOf({ seconds: 42.5 }), boxOf("moov", boxOf("free"))]);

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a fragmented file, whose moov holds an mvex", () => {
    const file = m4aOf({ seconds: 42.5, moovBoxes: [boxOf("mvex", boxOf("trex", Buffer.alloc(24)))] });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a file with no sound track", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, hasVideo: true, soundTracks: 0 }))).toBeUndefined();
  });

  test("should give no length for a file with two sound tracks", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, soundTracks: 2 }))).toBeUndefined();
  });

  test("should give no length for a second sound track with a box past its mdia", () => {
    // The trak holds a sound mdia, then a box that states 64 bytes and holds 16: the trak cannot be walked.
    const brokenTrack = boxOf(
      "trak",
      boxOf("mdia", SOUND_HANDLER),
      boxClaiming({ type: "free", size: 64, bodyBytes: 8 }),
    );

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [brokenTrack] }))).toBeUndefined();
  });

  test("should give no length for a track whose child runs past the track", () => {
    const brokenTrack = boxOf("trak", boxClaiming({ type: "free", size: 64, bodyBytes: 8 }));

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [brokenTrack] }))).toBeUndefined();
  });

  test("should give no length for a track with two mdia", () => {
    const doubledTrack = boxOf("trak", boxOf("mdia", SOUND_HANDLER), boxOf("mdia", SOUND_HANDLER));

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [doubledTrack] }))).toBeUndefined();
  });

  test("should give no length for a track whose hdlr is shorter than its fields", () => {
    // An hdlr of 8 bytes, its header only: the kind it names would be read from the bytes after it.
    const shortHandlerTrack = boxOf("trak", boxOf("mdia", boxOf("hdlr")));

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [shortHandlerTrack] }))).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, the sound track's header and sample entry", () => {
  test("should give no length for an mdhd of version 2", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, headerVersion: 2 }))).toBeUndefined();
  });

  test("should give no length for an mdhd of version 1 cut to the 24 bytes of version 0", () => {
    // Its duration would be read from the 8 bytes after it, the header of hdlr: 45 × 2³² + "hdlr" ticks, which these
    // 190,454,043 frames of 1,024 ticks come within one frame of.
    const file = m4aOf({
      seconds: 0,
      headerVersion: 1,
      headerBodyBytes: 24,
      sampleDeltas: [runOf(190_454_043, FRAME_TICKS)],
    });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a timescale of 0", () => {
    // Deltas of 0 ticks are frames at a timescale of 0, and the header of 0 ticks agrees: only the timescale is wrong.
    const file = m4aOf({ seconds: 0, timescale: 0, sampleDeltas: [runOf(100, 0)] });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length when stsd holds no mp4a entry", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, codec: "alac" }))).toBeUndefined();
  });

  test("should give no length for a sample rate of 0", () => {
    const ticks = 100 * FRAME_TICKS;
    const file = m4aOf({
      seconds: secondsOf(ticks),
      timescale: SAMPLE_RATE,
      sampleRate: 0,
      sampleDeltas: [runOf(100, FRAME_TICKS)],
    });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, deltas that are not frames", () => {
  test.each([
    ["1 tick per frame", [runOf(44_100, 1)]],
    ["1,023 ticks per frame", [runOf(100, FRAME_TICKS - 1)]],
    ["1,025 ticks per frame", [runOf(100, FRAME_TICKS + 1)]],
    ["frames of 1,024 mixed with 2,048", [runOf(50, FRAME_TICKS), runOf(50, 2048)]],
    ["a last delta longer than a frame", [runOf(100, FRAME_TICKS), runOf(1, 1500)]],
    ["a short sample between frames", [runOf(100, FRAME_TICKS), runOf(1, 500), runOf(100, FRAME_TICKS)]],
    ["a last entry of 50 samples of 1 tick", [runOf(100, FRAME_TICKS), runOf(50, 1)]],
  ])("should give no length for %s, the header agreeing", (_, sampleDeltas) => {
    const ticks = sampleDeltas.reduce((sum, run) => sum + run.count * run.delta, 0);

    expect(m4aSampleSecondsOf(m4aOf({ seconds: secondsOf(ticks), sampleDeltas }))).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, the sample table", () => {
  test("should give no length without stts", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, omittedBoxes: ["stts"] }))).toBeUndefined();
  });

  test.each([
    ["no entries", []],
    ["entries of 0 samples each", [runOf(0, FRAME_TICKS), runOf(0, FRAME_TICKS)]],
  ])("should give no length for an stts with %s", (_, sampleDeltas) => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 0, sampleDeltas }))).toBeUndefined();
  });

  test.each([
    ["one entry past its box", 3],
    ["the largest count", 0xffff_ffff],
  ])("should give no length for an stts whose entry count runs %s", (_, sttsEntryCount) => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, sttsEntryCount }))).toBeUndefined();
  });

  test("should give no length without stsz", () => {
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, omittedBoxes: ["stsz"] }))).toBeUndefined();
  });

  test.each([
    ["one fewer", -1],
    ["one more", 1],
  ])("should give no length when stsz counts %s samples than stts", (_, difference) => {
    // 42.5 s is 1,830 full frames and a shorter one.
    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, stszSampleCount: 1831 + difference }))).toBeUndefined();
  });
});

// Spec 012 edge case "A very short file (one frame): accepted with its length". With one sample no other delta gives the
// frame, so the frames the plan allows (1,024 or 2,048 audio samples) are taken from the timescale and the sample rate:
// the one delta is at most the larger of them, and the header within the shorter one that holds the delta.
describe("m4aSampleSecondsOf, one sample", () => {
  /** An M4A of one sample of `ticks`, whose header states `headerTicks`, at the default timescale. */
  const oneSampleOf = (ticks: number, headerTicks = ticks) =>
    m4aOf({ seconds: secondsOf(ticks), headerSeconds: secondsOf(headerTicks), sampleDeltas: [runOf(1, ticks)] });

  test("should give 1,024 / 44,100 s for one sample of one frame of 1,024 ticks", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(FRAME_TICKS))).toBe(1024 / 44_100);
  });

  test("should give 2,048 / 44,100 s for one sample of one frame of 2,048 ticks", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(2048))).toBe(2048 / 44_100);
  });

  test("should give 500 / 44,100 s for one sample shorter than a frame", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(500))).toBe(500 / 44_100);
  });

  test("should give no length for one sample of 2,049 ticks, longer than the largest frame", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(2049))).toBeUndefined();
  });

  // At 48 kHz and a timescale of 90,000, the frames are 1,920 and 3,840 ticks.
  const ninetyKilohertzSampleOf = (ticks: number) =>
    m4aOf({ seconds: ticks / 90_000, timescale: 90_000, sampleRate: 48_000, sampleDeltas: [runOf(1, ticks)] });

  test("should give 3,840 / 90,000 s for one sample of the largest frame at a timescale other than the sample rate", () => {
    expect(m4aSampleSecondsOf(ninetyKilohertzSampleOf(3840))).toBe(3840 / 90_000);
  });

  test("should give no length for one sample of 3,841 ticks at a timescale of 90,000 and 48 kHz", () => {
    expect(m4aSampleSecondsOf(ninetyKilohertzSampleOf(3841))).toBeUndefined();
  });

  test("should give the sample's length when the header states 1,024 ticks more than a sample of 1,024", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(FRAME_TICKS, 2 * FRAME_TICKS))).toBe(1024 / 44_100);
  });

  test("should give no length when the header states 1,025 ticks more than a sample of 1,024", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(FRAME_TICKS, 2 * FRAME_TICKS + 1))).toBeUndefined();
  });

  test("should give the sample's length when the header states 2,048 ticks more than a sample of 1,500", () => {
    // 1,500 ticks are more than the frame of 1,024: the shorter frame that holds the sample is the one of 2,048.
    expect(m4aSampleSecondsOf(oneSampleOf(1500, 1500 + 2048))).toBe(1500 / 44_100);
  });

  test("should give no length when the header states 2,049 ticks more than a sample of 1,500", () => {
    expect(m4aSampleSecondsOf(oneSampleOf(1500, 1500 + 2049))).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, box sizes", () => {
  test("should give no length for a box whose size is below its header", () => {
    const file = m4aOf({ seconds: 42.5, moovBoxes: [boxClaiming({ type: "free", size: 7, bodyBytes: 8 })] });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a box whose 64-bit size is below its header", () => {
    const largeBox = boxClaiming({ type: "free", size: 1, largeSize: 15n, bodyBytes: 8 });

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [largeBox] }))).toBeUndefined();
  });

  test("should give no length for a file that ends in fewer bytes than a box header", () => {
    // Four bytes after mdat: a size with no type.
    const file = Buffer.concat([m4aOf({ seconds: 42.5 }), Buffer.alloc(4)]);

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a 64-bit size mark with fewer than 16 bytes left in the file", () => {
    // moov runs to the end of the file; its last box is a 12-byte header of size 1, with no room for the 64-bit size.
    const file = m4aOf({
      seconds: 42.5,
      isMoovOpenEnded: true,
      moovBoxes: [boxClaiming({ type: "free", size: 1, bodyBytes: 4 })],
    });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test.each(["stts", "stsz"] as const)(
    "should give no length for a %s of 8 bytes, shorter than its fields, at the end of the file",
    (type) => {
      const file = m4aOf({ seconds: 42.5, isMoovOpenEnded: true, omittedBoxes: [type], stblBoxes: [boxOf(type)] });

      expect(m4aSampleSecondsOf(file)).toBeUndefined();
    },
  );

  test("should give no length for a box that runs past its parent but not past the file", () => {
    // The last box of moov states 64 bytes and holds 16; the 4 KiB of mdat follow moov.
    const file = m4aOf({ seconds: 42.5, moovBoxes: [boxClaiming({ type: "free", size: 64, bodyBytes: 8 })] });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a box in stbl that runs past stbl but not past moov", () => {
    // The last box of the sound track's stbl states 64 bytes and holds 16; a box of 72 bytes follows the track in moov.
    const file = m4aOf({
      seconds: 42.5,
      stblBoxes: [boxClaiming({ type: "free", size: 64, bodyBytes: 8 })],
      moovBoxes: [boxOf("free", Buffer.alloc(64))],
    });

    expect(m4aSampleSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for a file whose last box runs past its end", () => {
    // mdat, after a whole moov, loses its last 100 bytes.
    const file = m4aOf({ seconds: 42.5 });

    expect(m4aSampleSecondsOf(file.subarray(0, file.length - 100))).toBeUndefined();
  });

  test("should give no length for a box whose 64-bit size runs past the file", () => {
    const largeBox = boxClaiming({ type: "free", size: 1, largeSize: 2n ** 63n, bodyBytes: 8 });

    expect(m4aSampleSecondsOf(m4aOf({ seconds: 42.5, moovBoxes: [largeBox] }))).toBeUndefined();
  });
});

describe("m4aSampleSecondsOf, bounds", () => {
  test("should read an stts of 2,000,000 entries (16 MB) within 1 s", () => {
    const entries = 2_000_000;
    const oneFrame = runOf(1, FRAME_TICKS);
    const file = m4aOf({
      seconds: secondsOf(entries * FRAME_TICKS),
      sampleDeltas: Array.from({ length: entries }, () => oneFrame),
    });
    const startedAt = performance.now();

    const seconds = m4aSampleSecondsOf(file);

    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(seconds).toBe(secondsOf(entries * FRAME_TICKS));
  });

  test("should leave the bytes given unchanged", () => {
    const file = m4aOf({ seconds: 42.5 });
    const before = Buffer.from(file);

    m4aSampleSecondsOf(file);

    expect(file).toEqual(before);
  });

  test("should read only the bytes of a view into a larger buffer", () => {
    // The file sits at byte 3 of a larger buffer, with zeros before it and noise after it.
    const file = m4aOf({ seconds: 42.5 });
    const whole = new Uint8Array(file.length + 100);
    whole.set(NOISE.subarray(0, whole.length - 3 - file.length), 3 + file.length);
    whole.set(file, 3);

    expect(m4aSampleSecondsOf(whole.subarray(3, 3 + file.length))).toBe(42.5);
  });
});
