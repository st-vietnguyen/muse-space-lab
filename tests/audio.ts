// Test audio for spec 012, built in memory byte by byte: MPEG-4 audio files (M4A) whose sample table, header and boxes
// the test chooses, and single boxes for the files the server must refuse. The box names are the format's own codes.
// Also MP3 files of silent layer III frames with the tags and bytes around them the test chooses, the worst MP3 for a
// reader's memory, a WAV file around the data the test gives or of silent PCM, and the repo's own encoded narration.

import { readFileSync } from "node:fs";

/** The sample entries of `stsd` the helper writes: AAC, and Apple Lossless, which the server must refuse. */
export type M4aCodec = "mp4a" | "alac";

/** One entry of a sample table's `stts`: `count` samples of `delta` ticks each. */
export type SampleRun = { count: number; delta: number };

/** The audio samples one AAC frame decodes to (2,048 for HE-AAC). */
export const AAC_FRAME_SAMPLES = 1024;

/** The sample rate of every file unless the test gives another; also its timescale by default. */
export const SAMPLE_RATE = 44_100;

/** The boxes of a sound track's sample table a test may leave out. */
type OmissibleBox = "stts" | "stsz";

type M4aSpecification = {
  /** The length the samples add up to, and the header's unless `headerSeconds` is given. */
  seconds: number;
  /** The length the sound track's `mdhd` states. */
  headerSeconds?: number;
  /** The `stts` entries, in place of the frames of `AAC_FRAME_SAMPLES` built from `seconds` (the last one shorter). */
  sampleDeltas?: readonly SampleRun[];
  /** A video track before the sound tracks. */
  hasVideo?: boolean;
  /** The sound track's sample entry, `mp4a` by default. */
  codec?: M4aCodec;
  /** The sound track's ticks per second in `mdhd`, the sample rate by default. */
  timescale?: number;
  /** The sample rate of the sample entry. */
  sampleRate?: number;
  /** The version of the sound track's `mdhd`: 0 writes 32-bit times, any other the 64-bit layout of version 1. */
  headerVersion?: number;
  /** The sound track's `mdhd` body cut to this many bytes. */
  headerBodyBytes?: number;
  /** How many identical sound tracks, 1 by default. */
  soundTracks?: number;
  /** The entry count `stts` states, by default the number of its entries. */
  sttsEntryCount?: number;
  /** The sample count `stsz` states, by default the samples of `stts`. */
  stszSampleCount?: number;
  omittedBoxes?: readonly OmissibleBox[];
  /** More boxes, written at the end of each sound track's `stbl`. */
  stblBoxes?: readonly Uint8Array[];
  /** More boxes, written at the end of `moov`. */
  moovBoxes?: readonly Uint8Array[];
  /** Every box written with a 64-bit size. */
  hasLargeSizes?: boolean;
  /** `moov` written last, with size 0: it runs to the end of the file. */
  isMoovOpenEnded?: boolean;
};

type BoxWriter = (type: string, ...bodies: Uint8Array[]) => Buffer;

/** The bytes of the 32-bit size field and of the type. */
const COMPACT_HEADER_BYTES = 8;
/** The bytes of a header whose 64-bit size follows the type. */
const LARGE_HEADER_BYTES = 16;
/** The 32-bit size that says a 64-bit size follows. */
const LARGE_SIZE_MARK = 1;

/** The bytes of the media data, whose content no reader of the sample table looks at. */
const MEDIA_DATA_BYTES = 4096;
/** Every sample the same size, so `stsz` holds no table. */
const SAMPLE_BYTES = 4;
/** The ticks per second of the movie header and of a video track. */
const MOVIE_TIMESCALE = 1000;
/** A video track's frames: 25 a second. */
const VIDEO_FRAME_TICKS = 40;
const CHANNELS = 2;
const SAMPLE_BITS = 16;
/** 1.0 in the 16.16 fixed-point numbers of the format. */
const FIXED_ONE = 0x1_0000;
/** The language code of "und". */
const UNDETERMINED_LANGUAGE = 0x55c4;
/** The sample rates an AAC decoder configuration names by their index. */
const AAC_SAMPLE_RATES = [96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8000];
const AAC_LOW_COMPLEXITY = 2;
const IDENTITY_MATRIX = [FIXED_ONE, 0, 0, 0, FIXED_ONE, 0, 0, 0, 0x4000_0000];

const uint8 = (value: number) => Buffer.from([value]);

/** How a number is written: big-endian (MPEG-4, MPEG audio) unless little-endian (WAV, APEv2) is asked for. */
type ByteOrder = { isLittleEndian?: boolean };

/** The byte order of WAV and APEv2 numbers. */
const LITTLE_ENDIAN: ByteOrder = { isLittleEndian: true };

const uint16 = (value: number, { isLittleEndian = false }: ByteOrder = {}) => {
  const bytes = Buffer.alloc(2);
  if (isLittleEndian) bytes.writeUInt16LE(value);
  else bytes.writeUInt16BE(value);
  return bytes;
};

const uint32 = (value: number, { isLittleEndian = false }: ByteOrder = {}) => {
  const bytes = Buffer.alloc(4);
  if (isLittleEndian) bytes.writeUInt32LE(value);
  else bytes.writeUInt32BE(value);
  return bytes;
};

const uint64 = (value: bigint) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(value);
  return bytes;
};

const text = (value: string) => Buffer.from(value, "latin1");

/** The version and flags that start a full box. */
const fullBoxHeader = (version: number, flags = 0) =>
  Buffer.from([version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]);

const matrix = () => Buffer.concat(IDENTITY_MATRIX.map((value) => uint32(value)));

const boxWith = ({
  type,
  bodies,
  hasLargeSize = false,
  isOpenEnded = false,
}: {
  type: string;
  bodies: readonly Uint8Array[];
  hasLargeSize?: boolean;
  isOpenEnded?: boolean;
}) => {
  if (text(type).length !== 4) throw new Error(`A box type has four characters: "${type}".`);
  const body = Buffer.concat(bodies);
  if (isOpenEnded) return Buffer.concat([uint32(0), text(type), body]);
  if (hasLargeSize) {
    return Buffer.concat([uint32(LARGE_SIZE_MARK), text(type), uint64(BigInt(LARGE_HEADER_BYTES + body.length)), body]);
  }
  return Buffer.concat([uint32(COMPACT_HEADER_BYTES + body.length), text(type), body]);
};

/** One box of `type` holding `bodies`, with a 32-bit size. */
export const boxOf: BoxWriter = (type, ...bodies) => boxWith({ type, bodies });

/** The `stts` entries of frames of `AAC_FRAME_SAMPLES` that add up to `seconds`, the last one shorter. */
const framesOf = ({ seconds, timescale, sampleRate }: { seconds: number; timescale: number; sampleRate: number }) => {
  const frameTicks = (AAC_FRAME_SAMPLES * timescale) / sampleRate;
  if (!Number.isInteger(frameTicks) || frameTicks <= 0) {
    throw new Error(`A frame is not a whole number of ticks: give the sample deltas (${frameTicks}).`);
  }
  const totalTicks = Math.round(seconds * timescale);
  const lastTicks = totalTicks % frameTicks;
  return [
    { count: Math.floor(totalTicks / frameTicks), delta: frameTicks },
    { count: 1, delta: lastTicks },
  ].filter((run) => run.count > 0 && run.delta > 0);
};

/** `stts` written into one buffer, so a table of millions of entries is quick to build. */
const timeToSampleOf = ({
  box,
  runs,
  entryCount,
}: {
  box: BoxWriter;
  runs: readonly SampleRun[];
  entryCount: number;
}) => {
  const table = Buffer.alloc(runs.length * 8);
  runs.forEach((run, index) => {
    table.writeUInt32BE(run.count, index * 8);
    table.writeUInt32BE(run.delta, index * 8 + 4);
  });
  return box("stts", fullBoxHeader(0), uint32(entryCount), table);
};

const sampleTableOf = ({
  box,
  entry,
  runs,
  sttsEntryCount = runs.length,
  stszSampleCount,
  omittedBoxes = [],
  extraBoxes = [],
}: {
  box: BoxWriter;
  entry: Buffer;
  runs: readonly SampleRun[];
  sttsEntryCount?: number;
  stszSampleCount?: number;
  omittedBoxes?: readonly OmissibleBox[];
  extraBoxes?: readonly Uint8Array[];
}) => {
  const samples = runs.reduce((sum, run) => sum + run.count, 0);
  const boxes = {
    stts: timeToSampleOf({ box, runs, entryCount: sttsEntryCount }),
    stsz: box("stsz", fullBoxHeader(0), uint32(SAMPLE_BYTES), uint32(stszSampleCount ?? samples)),
  } satisfies Record<OmissibleBox, Buffer>;
  return box(
    "stbl",
    box("stsd", fullBoxHeader(0), uint32(1), entry),
    omittedBoxes.includes("stts") ? Buffer.alloc(0) : boxes.stts,
    box("stsc", fullBoxHeader(0), uint32(1), uint32(1), uint32(Math.max(samples, 1)), uint32(1)),
    omittedBoxes.includes("stsz") ? Buffer.alloc(0) : boxes.stsz,
    box("stco", fullBoxHeader(0), uint32(1), uint32(0)),
    ...extraBoxes,
  );
};

const trackHeaderOf = ({ trackId, isAudio }: { trackId: number; isAudio: boolean }) =>
  Buffer.concat([
    fullBoxHeader(0, 3),
    uint32(0),
    uint32(0),
    uint32(trackId),
    uint32(0),
    uint32(0),
    Buffer.alloc(8),
    uint16(0),
    uint16(0),
    uint16(isAudio ? 0x0100 : 0),
    uint16(0),
    matrix(),
    uint32(isAudio ? 0 : 640 * FIXED_ONE),
    uint32(isAudio ? 0 : 360 * FIXED_ONE),
  ]);

const mediaHeaderOf = ({ version, timescale, ticks }: { version: number; timescale: number; ticks: number }) =>
  version === 0
    ? Buffer.concat([
        fullBoxHeader(0),
        uint32(0),
        uint32(0),
        uint32(timescale),
        uint32(ticks),
        uint16(UNDETERMINED_LANGUAGE),
        uint16(0),
      ])
    : Buffer.concat([
        fullBoxHeader(version),
        uint64(0n),
        uint64(0n),
        uint32(timescale),
        uint64(BigInt(ticks)),
        uint16(UNDETERMINED_LANGUAGE),
        uint16(0),
      ]);

const handlerOf = ({ handler, name }: { handler: string; name: string }) =>
  Buffer.concat([fullBoxHeader(0), uint32(0), text(handler), Buffer.alloc(12), text(`${name}\0`)]);

const dataInformationOf = (box: BoxWriter) =>
  box("dinf", box("dref", fullBoxHeader(0), uint32(1), box("url ", fullBoxHeader(0, 1))));

/** An AAC decoder configuration: low complexity, the sample rate's index, stereo. */
const decoderConfigurationOf = (box: BoxWriter, sampleRate: number) => {
  const rateIndex = Math.max(AAC_SAMPLE_RATES.indexOf(sampleRate), 0);
  const audioConfiguration = (AAC_LOW_COMPLEXITY << 11) | (rateIndex << 7) | (CHANNELS << 3);
  const decoderSpecific = Buffer.concat([uint8(0x05), uint8(2), uint16(audioConfiguration)]);
  const decoderConfiguration = Buffer.concat([
    uint8(0x04),
    uint8(13 + decoderSpecific.length),
    uint8(0x40),
    uint8(0x15),
    Buffer.alloc(3),
    uint32(128_000),
    uint32(128_000),
    decoderSpecific,
  ]);
  const syncLayer = Buffer.from([0x06, 1, 0x02]);
  const elementaryStream = Buffer.concat([
    uint8(0x03),
    uint8(3 + decoderConfiguration.length + syncLayer.length),
    uint16(1),
    uint8(0),
    decoderConfiguration,
    syncLayer,
  ]);
  return box("esds", fullBoxHeader(0), elementaryStream);
};

/** Apple Lossless's own configuration: frames of 4,096 samples, 16 bits, stereo. */
const losslessConfigurationOf = (box: BoxWriter, sampleRate: number) =>
  box(
    "alac",
    fullBoxHeader(0),
    uint32(4096),
    Buffer.from([0, SAMPLE_BITS, 40, 10, 14, CHANNELS]),
    uint16(255),
    uint32(0),
    uint32(0),
    uint32(sampleRate),
  );

const CODEC_CONFIGURATIONS = {
  mp4a: decoderConfigurationOf,
  alac: losslessConfigurationOf,
} as const satisfies Record<M4aCodec, (box: BoxWriter, sampleRate: number) => Buffer>;

const audioEntryOf = ({ box, codec, sampleRate }: { box: BoxWriter; codec: M4aCodec; sampleRate: number }) =>
  box(
    codec,
    Buffer.alloc(6),
    uint16(1),
    Buffer.alloc(8),
    uint16(CHANNELS),
    uint16(SAMPLE_BITS),
    uint16(0),
    uint16(0),
    uint32(sampleRate * FIXED_ONE),
    CODEC_CONFIGURATIONS[codec](box, sampleRate),
  );

const videoEntryOf = (box: BoxWriter) =>
  box(
    "avc1",
    Buffer.alloc(6),
    uint16(1),
    Buffer.alloc(16),
    uint16(640),
    uint16(360),
    uint32(72 * FIXED_ONE),
    uint32(72 * FIXED_ONE),
    uint32(0),
    uint16(1),
    Buffer.alloc(32),
    uint16(24),
    uint16(0xffff),
  );

const videoTrackOf = ({ box, trackId, seconds }: { box: BoxWriter; trackId: number; seconds: number }) => {
  const frames = Math.max(Math.round((seconds * MOVIE_TIMESCALE) / VIDEO_FRAME_TICKS), 1);
  return box(
    "trak",
    box("tkhd", trackHeaderOf({ trackId, isAudio: false })),
    box(
      "mdia",
      box("mdhd", mediaHeaderOf({ version: 0, timescale: MOVIE_TIMESCALE, ticks: frames * VIDEO_FRAME_TICKS })),
      box("hdlr", handlerOf({ handler: "vide", name: "VideoHandler" })),
      box(
        "minf",
        box("vmhd", fullBoxHeader(0, 1), Buffer.alloc(8)),
        dataInformationOf(box),
        sampleTableOf({ box, entry: videoEntryOf(box), runs: [{ count: frames, delta: VIDEO_FRAME_TICKS }] }),
      ),
    ),
  );
};

/**
 * An M4A file: `ftyp`, `moov` (a movie header, an optional video track, the sound tracks, `moovBoxes`) and `mdat`.
 * Each sound track's samples add up to `seconds` and its `mdhd` states `headerSeconds`, unless the test gives its own
 * sample deltas.
 */
export const m4aOf = (specification: M4aSpecification) => {
  const {
    seconds,
    headerSeconds = seconds,
    hasVideo = false,
    codec = "mp4a",
    sampleRate = SAMPLE_RATE,
    timescale = sampleRate,
    headerVersion = 0,
    soundTracks = 1,
    moovBoxes = [],
    hasLargeSizes = false,
    isMoovOpenEnded = false,
  } = specification;
  const box: BoxWriter = (type, ...bodies) => boxWith({ type, bodies, hasLargeSize: hasLargeSizes });
  const runs = specification.sampleDeltas ?? framesOf({ seconds, timescale, sampleRate });
  const firstSoundTrackId = hasVideo ? 2 : 1;
  const soundTrackOf = (trackId: number) =>
    box(
      "trak",
      box("tkhd", trackHeaderOf({ trackId, isAudio: true })),
      box(
        "mdia",
        box(
          "mdhd",
          mediaHeaderOf({ version: headerVersion, timescale, ticks: Math.round(headerSeconds * timescale) }).subarray(
            0,
            specification.headerBodyBytes,
          ),
        ),
        box("hdlr", handlerOf({ handler: "soun", name: "SoundHandler" })),
        box(
          "minf",
          box("smhd", fullBoxHeader(0), uint16(0), uint16(0)),
          dataInformationOf(box),
          sampleTableOf({
            box,
            entry: audioEntryOf({ box, codec, sampleRate }),
            runs,
            sttsEntryCount: specification.sttsEntryCount,
            stszSampleCount: specification.stszSampleCount,
            omittedBoxes: specification.omittedBoxes,
            extraBoxes: specification.stblBoxes,
          }),
        ),
      ),
    );
  const movieHeader = box(
    "mvhd",
    fullBoxHeader(0),
    uint32(0),
    uint32(0),
    uint32(MOVIE_TIMESCALE),
    uint32(Math.round(headerSeconds * MOVIE_TIMESCALE)),
    uint32(FIXED_ONE),
    uint16(0x0100),
    Buffer.alloc(10),
    matrix(),
    Buffer.alloc(24),
    uint32(firstSoundTrackId + soundTracks),
  );
  const movieBoxes = [
    movieHeader,
    ...(hasVideo ? [videoTrackOf({ box, trackId: 1, seconds })] : []),
    ...Array.from({ length: soundTracks }, (_, index) => soundTrackOf(firstSoundTrackId + index)),
    ...moovBoxes,
  ];
  const fileType = box("ftyp", text("M4A "), uint32(0), text("M4A "), text("mp42"), text("isom"));
  const mediaData = box("mdat", Buffer.alloc(MEDIA_DATA_BYTES));
  if (isMoovOpenEnded) {
    return Buffer.concat([fileType, mediaData, boxWith({ type: "moov", bodies: movieBoxes, isOpenEnded: true })]);
  }
  return Buffer.concat([fileType, box("moov", ...movieBoxes), mediaData]);
};

/** The MPEG versions a layer III frame header can name. */
export type MpegVersion = "1" | "2" | "2.5";

/** What a frame header of one MPEG version names, and where an information frame's tag sits in it. */
type MpegVersionLayout = {
  /** The two version bits of the header. */
  bits: number;
  /** The bit rates, in kbit/s, of the bit rate indexes 1 to 14. */
  bitRates: readonly number[];
  /** The sample rates of the sample rate indexes 0 to 2. */
  sampleRates: readonly number[];
  /** The bytes of side information after the 4 header bytes of a stereo frame, where an information frame's tag starts. */
  sideInformationBytes: number;
  /** The bit rate of the information frame. */
  headerBitRate: number;
};

/** The audio samples one layer III frame decodes to. */
export const MP3_FRAME_SAMPLES = { "1": 1152, "2": 576, "2.5": 576 } as const satisfies Record<MpegVersion, number>;

const LOW_RATE_BIT_RATES = [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

const MPEG_VERSIONS = {
  "1": {
    bits: 0b11,
    bitRates: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    sampleRates: [SAMPLE_RATE, 48_000, 32_000],
    sideInformationBytes: 32,
    headerBitRate: 128,
  },
  "2": {
    bits: 0b10,
    bitRates: LOW_RATE_BIT_RATES,
    sampleRates: [22_050, 24_000, 16_000],
    sideInformationBytes: 17,
    headerBitRate: 64,
  },
  "2.5": {
    bits: 0b00,
    bitRates: LOW_RATE_BIT_RATES,
    sampleRates: [11_025, 12_000, 8000],
    sideInformationBytes: 17,
    headerBitRate: 64,
  },
} as const satisfies Record<MpegVersion, MpegVersionLayout>;

/** The layer III bit rates, in kbit/s, of each version, in the order of their index in the header. */
export const MP3_BIT_RATES = {
  "1": MPEG_VERSIONS["1"].bitRates,
  "2": MPEG_VERSIONS["2"].bitRates,
  "2.5": MPEG_VERSIONS["2.5"].bitRates,
} as const satisfies Record<MpegVersion, readonly number[]>;

/** The tags of the information frame an encoder writes first: Xing for a variable bit rate, Info for a constant one. */
export type Mp3HeaderTag = "Xing" | "Info";

/** The layer bits of layer III. */
const LAYER_III = 0b01;
/** The last header byte: joint stereo, an original. */
const MP3_MODE = 0x44;
/** The flags of an information frame that say the frame count and the stream's bytes follow. */
const MP3_FRAMES_AND_BYTES_FLAGS = 0x3;

type Mp3Specification = {
  /** One frame per bit rate, in kbit/s, from the version's table. */
  bitRates: readonly number[];
  /** MPEG-1 by default. */
  version?: MpegVersion;
  /** From the version's table; its first, 44,100 for MPEG-1, by default. */
  sampleRate?: number;
  /** The indexes, in `bitRates`, of the frames with the padding bit and its byte. */
  paddedFrames?: readonly number[];
  /** Every frame (the information frame aside) protected by a checksum: its 2 bytes follow the header. */
  hasChecksum?: boolean;
  /** An information frame before the frames, whose tag claims `frames` frames and the stream's byte count. */
  header?: { tag: Mp3HeaderTag; frames: number };
  /** Bytes before the first frame (tags, zero padding). */
  before?: readonly Uint8Array[];
  /** Bytes written after the frame of index `afterFrame` in `bitRates`. */
  between?: { afterFrame: number; bytes: Uint8Array };
  /** The last frame cut to this many bytes. */
  lastFrameBytes?: number;
  /** Bytes after the last frame (tags, zero padding). */
  after?: readonly Uint8Array[];
};

const indexIn = ({ values, value, name }: { values: readonly number[]; value: number; name: string }) => {
  const index = values.indexOf(value);
  if (index === -1) throw new Error(`No header names the ${name} ${value} in this MPEG version.`);
  return index;
};

/** The 4 header bytes of a layer III frame; its protection bit is 0 when a checksum follows. */
const mp3FrameHeaderOf = ({
  layout,
  bitRate,
  sampleRate,
  isPadded,
  hasChecksum = false,
}: {
  layout: MpegVersionLayout;
  bitRate: number;
  sampleRate: number;
  isPadded: boolean;
  hasChecksum?: boolean;
}) => {
  const bitRateIndex = indexIn({ values: layout.bitRates, value: bitRate, name: "bit rate" }) + 1;
  const sampleRateIndex = indexIn({ values: layout.sampleRates, value: sampleRate, name: "sample rate" });
  return [
    0xff,
    0xe0 | (layout.bits << 3) | (LAYER_III << 1) | (hasChecksum ? 0 : 1),
    (bitRateIndex << 4) | (sampleRateIndex << 2) | (isPadded ? 0b10 : 0),
    MP3_MODE,
  ];
};

/** A frame's bytes: the bit rate's share of its samples, rounded down, and the padding byte. */
const mp3FrameBytesOf = ({
  version,
  bitRate,
  sampleRate,
  isPadded,
}: {
  version: MpegVersion;
  bitRate: number;
  sampleRate: number;
  isPadded: boolean;
}) => Math.floor(((MP3_FRAME_SAMPLES[version] / 8) * bitRate * 1000) / sampleRate) + (isPadded ? 1 : 0);

/** The silent frames of `bitRates`, written into one buffer, and where each starts. */
const mp3FramesOf = ({
  version,
  bitRates,
  sampleRate,
  paddedFrames,
  hasChecksum,
}: {
  version: MpegVersion;
  bitRates: readonly number[];
  sampleRate: number;
  paddedFrames: ReadonlySet<number>;
  hasChecksum: boolean;
}) => {
  const layout = MPEG_VERSIONS[version];
  const starts: number[] = [];
  const totalBytes = bitRates.reduce((start, bitRate, index) => {
    starts.push(start);
    return start + mp3FrameBytesOf({ version, bitRate, sampleRate, isPadded: paddedFrames.has(index) });
  }, 0);
  const frames = Buffer.alloc(totalBytes);
  bitRates.forEach((bitRate, index) => {
    frames.set(
      mp3FrameHeaderOf({ layout, bitRate, sampleRate, isPadded: paddedFrames.has(index), hasChecksum }),
      starts[index],
    );
  });
  return { frames, starts };
};

/** An encoder's information frame: a silent frame whose tag states the frame count and the stream's byte count. */
const mp3HeaderFrameOf = ({
  version,
  sampleRate,
  header,
  streamBytesAfter,
}: {
  version: MpegVersion;
  sampleRate: number;
  header: { tag: Mp3HeaderTag; frames: number };
  streamBytesAfter: number;
}) => {
  const layout = MPEG_VERSIONS[version];
  const bitRate = layout.headerBitRate;
  const frame = Buffer.alloc(mp3FrameBytesOf({ version, bitRate, sampleRate, isPadded: false }));
  frame.set(mp3FrameHeaderOf({ layout, bitRate, sampleRate, isPadded: false }));
  frame.set(
    [
      ...text(header.tag),
      ...uint32(MP3_FRAMES_AND_BYTES_FLAGS),
      ...uint32(header.frames),
      ...uint32(frame.length + streamBytesAfter),
    ],
    4 + layout.sideInformationBytes,
  );
  return frame;
};

/**
 * An MP3 file: one silent layer III frame per bit rate given (kbit/s), MPEG-1 at 44,100 Hz unless the test chooses
 * another version and sample rate; before them, when `header` is given, an encoder's information frame; and the bytes
 * the test places before, between and after the frames.
 */
export const mp3Of = ({
  bitRates,
  version = "1",
  sampleRate = MPEG_VERSIONS[version].sampleRates[0],
  paddedFrames = [],
  hasChecksum = false,
  header,
  before = [],
  between,
  lastFrameBytes,
  after = [],
}: Mp3Specification) => {
  const { frames, starts } = mp3FramesOf({
    version,
    bitRates,
    sampleRate,
    paddedFrames: new Set(paddedFrames),
    hasChecksum,
  });
  const lastStart = starts.at(-1) ?? 0;
  const stream = frames.subarray(0, lastFrameBytes === undefined ? frames.length : lastStart + lastFrameBytes);
  const betweenAt = between === undefined ? stream.length : (starts[between.afterFrame + 1] ?? stream.length);
  const headerFrame =
    header === undefined
      ? Buffer.alloc(0)
      : mp3HeaderFrameOf({ version, sampleRate, header, streamBytesAfter: stream.length });
  return Buffer.concat([
    ...before,
    headerFrame,
    stream.subarray(0, betweenAt),
    between?.bytes ?? Buffer.alloc(0),
    stream.subarray(betweenAt),
    ...after,
  ]);
};

/** The flag of an ID3v2 tag that says a footer follows its body. */
const ID3V2_FOOTER_FLAG = 0x10;
/** What reads as the header of an MPEG-1 layer III frame of 128 kbit/s at 44.1 kHz: a cover picture may hold anything. */
const FRAME_LIKE_BYTES = [0xff, 0xfb, 0x90, 0x44];
/** The bytes of the frame that header names. */
const FRAME_LIKE_SPAN = 417;

/** A size in 4 bytes of 7 bits each, as an ID3v2 tag states it. */
const syncsafe = (value: number) =>
  Buffer.from([(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f]);

/**
 * An ID3v2.4 tag of `bodyBytes` (at least 417) whose body ends with what reads as a whole frame, so a reader that looks
 * for frames inside the tag finds one more; its header (and its footer, `3DI`, when `hasFooter`) states
 * `statedBodyBytes`, the body's size by default.
 */
export const id3v2TagOf = ({
  bodyBytes,
  hasFooter = false,
  statedBodyBytes = bodyBytes,
}: {
  bodyBytes: number;
  hasFooter?: boolean;
  statedBodyBytes?: number;
}) => {
  if (bodyBytes < FRAME_LIKE_SPAN) throw new Error(`A tag's body holds at least one frame: ${bodyBytes} bytes.`);
  const body = Buffer.alloc(bodyBytes);
  body.set(FRAME_LIKE_BYTES, bodyBytes - FRAME_LIKE_SPAN);
  const headerOf = (identifier: string) =>
    Buffer.concat([
      text(identifier),
      Buffer.from([4, 0, hasFooter ? ID3V2_FOOTER_FLAG : 0]),
      syncsafe(statedBodyBytes),
    ]);
  return Buffer.concat([headerOf("ID3"), body, hasFooter ? headerOf("3DI") : Buffer.alloc(0)]);
};

/** An ID3v1 tag: `TAG` and 125 bytes of fields, a title among them. */
export const id3v1TagOf = () => {
  const tag = Buffer.alloc(128);
  tag.write("TAG", 0, "latin1");
  tag.write("The chair by the window", 3, "latin1");
  return tag;
};

/** The flag of an APEv2 header or footer that says the tag has a header. */
const APE_HAS_HEADER = 0x8000_0000;
/** The flag of an APEv2 header that says it is the header. */
const APE_IS_HEADER = 0x2000_0000;
/** The version an APEv2 tag states. */
const APE_VERSION = 2000;
/** The bytes of an APEv2 header or footer. */
const APE_FRAME_BYTES = 32;

/** An APEv2 tag of one item, a title: its footer, and before its item its header when `hasHeader`. */
export const apeTagOf = ({ hasHeader }: { hasHeader: boolean }) => {
  const value = text("The chair by the window");
  const item = Buffer.concat([uint32(value.length, LITTLE_ENDIAN), uint32(0, LITTLE_ENDIAN), text("Title\0"), value]);
  const headerOrFooterOf = (flags: number) =>
    Buffer.concat([
      text("APETAGEX"),
      uint32(APE_VERSION, LITTLE_ENDIAN),
      uint32(item.length + APE_FRAME_BYTES, LITTLE_ENDIAN),
      uint32(1, LITTLE_ENDIAN),
      uint32(flags >>> 0, LITTLE_ENDIAN),
      Buffer.alloc(8),
    ]);
  const flags = hasHeader ? APE_HAS_HEADER : 0;
  return Buffer.concat([
    hasHeader ? headerOrFooterOf(flags | APE_IS_HEADER) : Buffer.alloc(0),
    item,
    headerOrFooterOf(flags),
  ]);
};

/** What a WAV file's `fmt ` chunk states. */
export type WavFormat = {
  /** The format code: 1 for plain PCM, 0x55 for MPEG layer III. */
  code: number;
  channels: number;
  sampleRate: number;
  bytesPerSecond: number;
  blockBytes: number;
  sampleBits: number;
};

/** The `fmt ` of MPEG layer III frames carried in a WAV file: stereo at 44.1 kHz, 128 kbit/s. */
export const MP3_IN_WAV_FORMAT: WavFormat = {
  code: 0x55,
  channels: 2,
  sampleRate: SAMPLE_RATE,
  bytesPerSecond: 16_000,
  blockBytes: 1,
  sampleBits: 0,
};

/** A WAV file: `RIFF`, `WAVE`, a `fmt ` chunk stating `format`, and a `data` chunk holding `data`. */
export const wavFileOf = ({ format, data }: { format: WavFormat; data: Uint8Array }) => {
  const chunkOf = (identifier: string, ...bodies: Uint8Array[]) => {
    const body = Buffer.concat(bodies);
    return Buffer.concat([text(identifier), uint32(body.length, LITTLE_ENDIAN), body]);
  };
  return chunkOf(
    "RIFF",
    text("WAVE"),
    chunkOf(
      "fmt ",
      uint16(format.code, LITTLE_ENDIAN),
      uint16(format.channels, LITTLE_ENDIAN),
      uint32(format.sampleRate, LITTLE_ENDIAN),
      uint32(format.bytesPerSecond, LITTLE_ENDIAN),
      uint16(format.blockBytes, LITTLE_ENDIAN),
      uint16(format.sampleBits, LITTLE_ENDIAN),
    ),
    chunkOf("data", data),
  );
};

/** The `fmt ` of plain PCM: stereo, 16 bits, at 44.1 kHz. */
const PCM_FORMAT: WavFormat = {
  code: 1,
  channels: CHANNELS,
  sampleRate: SAMPLE_RATE,
  bytesPerSecond: SAMPLE_RATE * CHANNELS * (SAMPLE_BITS / 8),
  blockBytes: CHANNELS * (SAMPLE_BITS / 8),
  sampleBits: SAMPLE_BITS,
};

/** A WAV file of `seconds` of silent PCM, which the server must refuse as another type. */
export const wavOf = ({ seconds }: { seconds: number }) =>
  wavFileOf({
    format: PCM_FORMAT,
    data: Buffer.alloc(Math.round(seconds * SAMPLE_RATE) * PCM_FORMAT.blockBytes),
  });

/** `count` frames cycling through every layer III bit rate of the version's table: a variable bit rate. */
export const mixedBitRatesOf = (count: number, version: MpegVersion = "1") =>
  Array.from({ length: Math.ceil(count / MP3_BIT_RATES[version].length) }, () => MP3_BIT_RATES[version])
    .flat()
    .slice(0, count);

/** 1,000 MPEG-1 frames of mixed bit rates at 44.1 kHz and no information frame: 1,000 × 1,152 / 44,100 s, 26,122 ms. */
export const MIXED_MP3 = mp3Of({ bitRates: mixedBitRatesOf(1000) });

/**
 * The worst file of plan 012 "Measuring": two frames, then `fillerBytes` of `0xFF`, each pair of which a reader that
 * scans for frames takes as the start of one more and warns about, holding every warning.
 */
export const worstMp3Of = ({ fillerBytes }: { fillerBytes: number }) =>
  Buffer.concat([mp3Of({ bitRates: [128, 128] }), Buffer.alloc(fillerBytes, 0xff)]);

/**
 * The repo's encoded narration (LAME, MPEG-1 layer III at 64 kbit/s and 44,100 Hz, frames padded as the bit rate
 * needs, no tag and no information frame): 2,105 frames, 54,988 ms.
 */
export const REFERENCE_NARRATION = readFileSync(
  new URL("../apps/web/public/snapshots/media/the-chair-by-the-window-narration.mp3", import.meta.url),
);
