import { describe, expect, test } from "vitest";

import { mp3FrameSecondsOf } from "../../apps/api/src/media/measure-audio-worker.js";
import {
  apeTagOf,
  id3v1TagOf,
  id3v2TagOf,
  m4aOf,
  MP3_BIT_RATES,
  MP3_FRAME_SAMPLES,
  MP3_IN_WAV_FORMAT,
  mp3Of,
  type MpegVersion,
  REFERENCE_NARRATION,
  SAMPLE_RATE,
  wavFileOf,
} from "../audio.js";
import { NOISE } from "../noise.js";

// Spec 012 FR-005 (the owner's answer "a" on #25), plan "The MP3 frame length": an MP3's length is what its layer III
// frames add up to, whatever an encoder's information frame (Xing, Info) claims; that frame counts as one frame. Before
// the frames only ID3v2 tags and then zero bytes; after them at most one ID3v1 tag, exactly the last 128 bytes and
// right after the last frame, or else zero bytes, or a last frame cut short. Anything else, between or around the
// frames, could hide frames a browser still plays, so the file is unreadable (FR-003): no length. FR-008: the reader
// parses untrusted bytes in one pass, and 20 MiB of the smallest frames is read in well under a second.

/** The length of `frames` frames of one version at one sample rate. */
const secondsOf = ({
  frames,
  version = "1",
  sampleRate = SAMPLE_RATE,
}: {
  frames: number;
  version?: MpegVersion;
  sampleRate?: number;
}) => (frames * MP3_FRAME_SAMPLES[version]) / sampleRate;

/** `count` frames cycling through every bit rate of the version's table: a variable bit rate. */
const mixedBitRatesOf = (count: number, version: MpegVersion = "1") =>
  Array.from({ length: Math.ceil(count / MP3_BIT_RATES[version].length) }, () => MP3_BIT_RATES[version])
    .flat()
    .slice(0, count);

const MIXED_BIT_RATES = mixedBitRatesOf(1000);

/** 1,000 frames of 128 kbit/s at 44.1 kHz: 417 bytes each. */
const CONSTANT_BIT_RATES = Array.from({ length: 1000 }, () => 128);
const CONSTANT_FRAME_BYTES = 417;

/** A copy of `file` whose frame header starting at `frameStart` has its byte `index` set to `value`. */
const withHeaderByte = ({
  file,
  frameStart,
  index,
  value,
}: {
  file: Buffer;
  frameStart: number;
  index: number;
  value: number;
}) => {
  const copy = Buffer.from(file);
  copy[frameStart + index] = value;
  return copy;
};

describe("mp3FrameSecondsOf, the length", () => {
  test("should give the length of 1,000 frames of mixed bit rates at 44.1 kHz without an information frame", () => {
    expect(mp3FrameSecondsOf(mp3Of({ bitRates: MIXED_BIT_RATES }))).toBe(secondsOf({ frames: 1000 }));
  });

  test.each(["Xing", "Info"] as const)(
    "should count the frames, the %s frame as one, when that frame claims 500 frames and the stream's bytes",
    (tag) => {
      const file = mp3Of({ bitRates: MIXED_BIT_RATES, header: { tag, frames: 500 } });

      expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1001 }));
    },
  );

  test("should give the length of MPEG-2 frames of 576 samples at 24 kHz", () => {
    const file = mp3Of({ version: "2", sampleRate: 24_000, bitRates: mixedBitRatesOf(1000, "2") });

    expect(mp3FrameSecondsOf(file)).toBe(24);
  });

  test("should give the length of MPEG-2.5 frames of 576 samples at 8 kHz", () => {
    const file = mp3Of({ version: "2.5", sampleRate: 8000, bitRates: mixedBitRatesOf(1000, "2.5") });

    expect(mp3FrameSecondsOf(file)).toBe(72);
  });

  test("should read the padding byte of every frame whose padding bit is set", () => {
    const paddedFrames = Array.from({ length: 1000 }, (_, index) => index).filter((index) => index % 3 !== 0);
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, paddedFrames });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should give exactly 300 s for 12,500 frames at 48 kHz", () => {
    const file = mp3Of({ sampleRate: 48_000, bitRates: Array.from({ length: 12_500 }, () => 128) });

    expect(mp3FrameSecondsOf(file)).toBe(300);
  });

  test("should give the same length for frames protected by a checksum", () => {
    // The protection bit is 0 (header byte 0xFA): 2 bytes of checksum follow the header, inside the frame.
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, hasChecksum: true });

    expect(file[1]).toBe(0xfa);
    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should give the length of a single frame", () => {
    expect(mp3FrameSecondsOf(mp3Of({ bitRates: [128] }))).toBe(1152 / 44_100);
  });

  test("should skip an ID3v2 tag before the first frame by its syncsafe size", () => {
    // 2,000 bytes are 0x00 0x00 0x0F 0x50 syncsafe; read as a plain number they would be 3,920.
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, before: [id3v2TagOf({ bodyBytes: 2000 })] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should skip an ID3v2 tag with its footer flag, the 10 bytes of the footer included", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, before: [id3v2TagOf({ bodyBytes: 500, hasFooter: true })] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should skip two ID3v2 tags in a row before the first frame", () => {
    const file = mp3Of({
      bitRates: MIXED_BIT_RATES,
      before: [id3v2TagOf({ bodyBytes: 500 }), id3v2TagOf({ bodyBytes: 600, hasFooter: true })],
    });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should skip zero bytes after an ID3v2 tag before the first frame", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, before: [id3v2TagOf({ bodyBytes: 500 }), Buffer.alloc(700)] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should leave out an ID3v1 tag right after the last frame", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, after: [id3v1TagOf()] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should skip zero bytes before the first frame with no ID3v2 tag in front", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, before: [Buffer.alloc(700)] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should leave out zero bytes after the last frame", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, after: [Buffer.alloc(1000)] });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 1000 }));
  });

  test("should give the length of the whole frames before a last frame cut short at the end of the file", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, lastFrameBytes: 100 });

    expect(mp3FrameSecondsOf(file)).toBe(secondsOf({ frames: 999 }));
  });

  test("should give 54.98775… s for the reference narration, 54,988 ms once rounded", () => {
    const seconds = mp3FrameSecondsOf(REFERENCE_NARRATION);

    expect(seconds).toBe(secondsOf({ frames: 2105 }));
    expect(Math.round((seconds ?? 0) * 1000)).toBe(54_988);
  });
});

describe("mp3FrameSecondsOf, files it cannot read", () => {
  test.each([
    ["empty bytes", new Uint8Array(0)],
    ["noise", NOISE],
    ["an M4A", m4aOf({ seconds: 42.5 })],
    [
      "a WAV header followed by MP3 frames",
      wavFileOf({ format: MP3_IN_WAV_FORMAT, data: mp3Of({ bitRates: MIXED_BIT_RATES }) }),
    ],
  ])("should give no length for %s", (_, file) => {
    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each([
    ["text", [Buffer.from("not a tag", "latin1")]],
    ["noise", [NOISE.subarray(0, 64)]],
    ["zero bytes and then an ID3v2 tag", [Buffer.alloc(16), id3v2TagOf({ bodyBytes: 500 })]],
    ["an ID3v2 tag and then text", [id3v2TagOf({ bodyBytes: 500 }), Buffer.from("not a tag", "latin1")]],
  ])("should give no length for %s before the first frame", (_, before) => {
    expect(mp3FrameSecondsOf(mp3Of({ bitRates: MIXED_BIT_RATES, before }))).toBeUndefined();
  });

  test("should give no length for an ID3v2 tag whose size runs past the file", () => {
    // The tag states 10,000,000 bytes and holds 500; the frames after it would still read.
    const tag = id3v2TagOf({ bodyBytes: 500, statedBodyBytes: 10_000_000 });

    expect(mp3FrameSecondsOf(mp3Of({ bitRates: MIXED_BIT_RATES, before: [tag] }))).toBeUndefined();
  });

  // An ID3v2 header is `ID3`, two version bytes (neither 0xFF), the flags and 4 size bytes of 7 bits each (each below
  // 0x80). A browser does not take bytes that break this as a tag and looks for frames in what follows them, so a
  // reader that skips such a "tag" by its size would miss frames that play.
  test.each([
    ["a first size byte of 0x80", 6, 0x80],
    ["a last size byte of 0xF4", 9, 0xf4],
    ["a major version byte of 0xFF", 3, 0xff],
    ["a revision byte of 0xFF", 4, 0xff],
  ])("should give no length for an ID3v2 header with %s before the frames", (_, index, value) => {
    // The tag's body is 500 bytes, size bytes 0x00 0x00 0x03 0x74: with the changed byte's top bit dropped, the size
    // still reads 500, so only a reader that checks the header refuses it.
    const tag = id3v2TagOf({ bodyBytes: 500 });
    tag[index] = value;

    expect(mp3FrameSecondsOf(mp3Of({ bitRates: MIXED_BIT_RATES, before: [tag] }))).toBeUndefined();
  });

  // The frames are 128 kbit/s MPEG-1 at 44.1 kHz: header bytes 0xFF 0xFB 0x90 0x44.
  const headerChanges = [
    ["a reserved version", 1, 0xeb],
    ["layer I", 1, 0xff],
    ["layer II", 1, 0xfd],
    ["a bit rate index of 0 (free format)", 2, 0x00],
    ["a bit rate index of 15", 2, 0xf0],
    ["a reserved sample rate", 2, 0x9c],
  ] as const;

  test.each(headerChanges)("should give no length when the first frame has %s", (_, index, value) => {
    const file = withHeaderByte({ file: mp3Of({ bitRates: CONSTANT_BIT_RATES }), frameStart: 0, index, value });

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each(headerChanges)("should give no length when the 501st frame has %s", (_, index, value) => {
    const file = withHeaderByte({
      file: mp3Of({ bitRates: CONSTANT_BIT_RATES }),
      frameStart: 500 * CONSTANT_FRAME_BYTES,
      index,
      value,
    });

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test("should give no length when frames of MPEG-2 follow frames of MPEG-1 with the same sample rate index", () => {
    // 48 kHz is index 1 in MPEG-1, 24 kHz index 1 in MPEG-2: only the version bits differ.
    const file = Buffer.concat([
      mp3Of({ sampleRate: 48_000, bitRates: CONSTANT_BIT_RATES }),
      mp3Of({ version: "2", sampleRate: 24_000, bitRates: mixedBitRatesOf(100, "2") }),
    ]);

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test("should give no length when frames at 48 kHz follow frames at 44.1 kHz", () => {
    const file = Buffer.concat([
      mp3Of({ bitRates: CONSTANT_BIT_RATES }),
      mp3Of({ sampleRate: 48_000, bitRates: CONSTANT_BIT_RATES }),
    ]);

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test("should give no length when the frame cut short at the end has another sample rate", () => {
    const file = Buffer.concat([
      mp3Of({ bitRates: CONSTANT_BIT_RATES }),
      mp3Of({ sampleRate: 48_000, bitRates: [128], lastFrameBytes: 100 }),
    ]);

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each([
    ["text", Buffer.from("not a frame", "latin1")],
    ["a run of 0xFF", Buffer.alloc(64, 0xff)],
    ["zero bytes", Buffer.alloc(64)],
    ["an ID3v1 tag", id3v1TagOf()],
  ])("should give no length for %s between two frames, then more frames", (_, bytes) => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, between: { afterFrame: 499, bytes } });

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each([
    ["text", [Buffer.from("not a tag", "latin1")]],
    ["an APEv2 tag with a header", [apeTagOf({ hasHeader: true })]],
    ["an APEv2 tag with only its footer", [apeTagOf({ hasHeader: false })]],
    ["an APEv2 tag with a header and an ID3v1 tag", [apeTagOf({ hasHeader: true }), id3v1TagOf()]],
    ["an APEv2 tag with only its footer and an ID3v1 tag", [apeTagOf({ hasHeader: false }), id3v1TagOf()]],
    ["an appended ID3v2 tag with its 3DI footer", [id3v2TagOf({ bodyBytes: 500, hasFooter: true })]],
    ["an ID3v1 tag and then a zero byte", [id3v1TagOf(), Buffer.alloc(1)]],
    ["two ID3v1 tags", [id3v1TagOf(), id3v1TagOf()]],
    ["zero bytes and then an ID3v1 tag", [Buffer.alloc(16), id3v1TagOf()]],
  ])("should give no length for %s after the last frame", (_, after) => {
    expect(mp3FrameSecondsOf(mp3Of({ bitRates: MIXED_BIT_RATES, after }))).toBeUndefined();
  });

  test("should give no length for an ID3v1 tag after a frame cut short", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, lastFrameBytes: 100, after: [id3v1TagOf()] });

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test("should give no length for audio bytes reading TAG 128 bytes before the end, where no frame ends", () => {
    // The last frame is 417 bytes: the bytes 128 before the end of the file are inside it.
    const file = mp3Of({ bitRates: CONSTANT_BIT_RATES });
    file.write("TAG", file.length - 128, "latin1");

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each([
    ["a single frame cut short", mp3Of({ bitRates: [128], lastFrameBytes: 100 })],
    ["an ID3v2 tag and zero bytes", Buffer.concat([id3v2TagOf({ bodyBytes: 500 }), Buffer.alloc(1000)])],
    ["only zero bytes", Buffer.alloc(1000)],
  ])("should give no length when no whole frame is found: %s", (_, file) => {
    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  // A reader that takes 4 header bytes, or 10 of an ID3v2 header, without checking they are in the file reads past
  // its end (a DataView throws a RangeError) instead of giving no length.
  test.each([
    ["1 byte", [0xff]],
    ["2 bytes", [0xff, 0xfb]],
    ["3 bytes", [0xff, 0xfb, 0x90]],
  ])("should give no length for %s of a frame header after the last whole frame", (_, bytes) => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, after: [Buffer.from(bytes)] });

    expect(mp3FrameSecondsOf(file)).toBeUndefined();
  });

  test.each([
    ["1 byte", [0xff]],
    ["2 bytes", [0xff, 0xfb]],
    ["3 bytes", [0xff, 0xfb, 0x90]],
  ])("should give no length for a file of %s of a frame header", (_, bytes) => {
    expect(mp3FrameSecondsOf(Buffer.from(bytes))).toBeUndefined();
  });

  const cutId3v2Header = Buffer.from("ID3\x04\x00", "latin1");

  test("should give no length for a file that is an ID3v2 header cut short", () => {
    expect(mp3FrameSecondsOf(cutId3v2Header)).toBeUndefined();
  });

  test("should give no length for an ID3v2 header cut short at the end, right after a whole ID3v2 tag", () => {
    expect(mp3FrameSecondsOf(Buffer.concat([id3v2TagOf({ bodyBytes: 500 }), cutId3v2Header]))).toBeUndefined();
  });
});

describe("mp3FrameSecondsOf, bounds", () => {
  test("should read 20 MiB of the smallest frames (24 bytes, MPEG-2 at 8 kbit/s and 24 kHz) within 1 s", () => {
    const frames = Math.floor((20 * 1024 * 1024) / 24);
    const file = mp3Of({ version: "2", sampleRate: 24_000, bitRates: Array.from({ length: frames }, () => 8) });
    const startedAt = performance.now();

    const seconds = mp3FrameSecondsOf(file);

    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(file.length).toBe(frames * 24);
    expect(seconds).toBe(secondsOf({ frames, version: "2", sampleRate: 24_000 }));
  });

  test("should leave the bytes given unchanged", () => {
    const file = mp3Of({ bitRates: MIXED_BIT_RATES, header: { tag: "Xing", frames: 500 }, after: [id3v1TagOf()] });
    const before = Buffer.from(file);

    mp3FrameSecondsOf(file);

    expect(file).toEqual(before);
  });

  test("should read only the bytes of a view into a larger buffer", () => {
    // The file sits at byte 3 of a larger buffer, with noise before and after it.
    const file = mp3Of({ bitRates: MIXED_BIT_RATES });
    const whole = new Uint8Array(file.length + 100);
    whole.set(NOISE.subarray(0, 3));
    whole.set(file, 3);
    whole.set(NOISE.subarray(0, 97), 3 + file.length);

    expect(mp3FrameSecondsOf(whole.subarray(3, 3 + file.length))).toBe(secondsOf({ frames: 1000 }));
  });
});
