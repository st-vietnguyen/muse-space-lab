// Test audio for spec 012, built in memory byte by byte: MPEG-4 audio files (M4A) whose sample table, header and boxes
// the test chooses, and single boxes for the files the server must refuse. The box names are the format's own codes.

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

const uint16 = (value: number) => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16BE(value);
  return bytes;
};

const uint32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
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

const matrix = () => Buffer.concat(IDENTITY_MATRIX.map(uint32));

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
