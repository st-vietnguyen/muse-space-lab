// Spec 012 FR-005 (the owner's answer 1 on #25), plan "The M4A sample length": an M4A's length is what the samples of
// its one sound track add up to in its sample table, never what its header states. The file is untrusted: every box's
// size is checked against its parent before the box is used, only the boxes on the way to the sample table are entered
// (a fixed depth), and the table is read in place, keeping a few numbers whatever its size (FR-008). Anything the reader
// cannot walk this way gives no length (FR-003, unreadable).
// Plan "The MP3 frame length" (the owner's answer "a" on #25): an MP3's length is what its layer III frames add up to,
// never what an encoder's information frame claims (that frame counts as one). The frames are walked once from the
// first to the last, each header read within the file, and only a few numbers are kept. Bytes before, between or
// after the frames that are neither a tag nor zero padding could hide frames a browser still plays, so they give no
// length. Node runs this file as TypeScript itself: no enum.
//
// Plan "Measuring" (FR-003, FR-008): loaded as a worker thread, the file reads the bytes it is given with music-metadata,
// which recognises what the content is, and with both length readers, and posts these plain facts back; music-metadata's
// own length is never posted (it trusts the headers). `measure-audio.ts` sets the thread's memory limit and deadline.

import { isMainThread, parentPort, workerData } from "node:worker_threads";

import { parseBuffer } from "music-metadata";

/** A part of the file holding boxes: the file itself, or a box's body. */
type Span = { bodyStart: number; end: number };

/** One box: its four-character type, and where its body starts and the box ends in the file. */
type Box = Span & { type: string };

/** How many boxes of one type a parent holds, and the last of them. */
type Matches = { count: number; box?: Box };

type MediaHeader = { timescale: number; durationTicks: bigint };

/**
 * What the sound track's sample table says: every sample but the last is one frame of `frameTicks`, which no delta
 * gives when there is one sample only.
 */
type SampleTable = { sampleRate: number; samples: number; frameTicks: number | undefined; lastTicks: number };

/** Where an `mdhd` keeps its timescale and duration, and how many body bytes it needs, by its version. */
type MediaHeaderLayout = {
  bodyBytes: number;
  timescaleOffset: number;
  durationAt: (view: DataView, bodyStart: number) => bigint;
};

/** The bytes of a 32-bit size and the type. */
const COMPACT_HEADER_BYTES = 8;
/** The bytes of a header whose 64-bit size follows the type. */
const LARGE_HEADER_BYTES = 16;
/** The 32-bit size that says a 64-bit size follows the type. */
const LARGE_SIZE_MARK = 1;
/** The 32-bit size of a box that runs to the end of its parent. */
const TO_END_SIZE = 0;

/** The body of an `mdhd` of version 0, the shorter of the two versions read. */
const SHORT_MEDIA_HEADER_BYTES = 24;

/**
 * The bytes of the fields read from each box before its children or table: a box shorter than them is refused like a
 * box shorter than its header, so no field is read past its box.
 */
const FIXED_FIELD_BYTES = new Map([
  ["mdhd", SHORT_MEDIA_HEADER_BYTES],
  ["hdlr", 12],
  ["stsd", 8],
  ["mp4a", 28],
  ["stts", 8],
  ["stsz", 12],
]);

const MEDIA_HEADER_LAYOUTS = new Map<number, MediaHeaderLayout>([
  [
    0,
    {
      bodyBytes: SHORT_MEDIA_HEADER_BYTES,
      timescaleOffset: 12,
      durationAt: (view, bodyStart) => BigInt(view.getUint32(bodyStart + 16)),
    },
  ],
  [1, { bodyBytes: 36, timescaleOffset: 20, durationAt: (view, bodyStart) => view.getBigUint64(bodyStart + 24) }],
]);

/** Where a full box's version and flags end and its own fields begin. */
const FULL_BOX_FIELDS_START = 4;
/** Where `hdlr` names the track's kind. */
const HANDLER_TYPE_OFFSET = 8;
/** Where an audio sample entry keeps its sample rate, a 16.16 number whose whole part is read. */
const SAMPLE_RATE_OFFSET = 24;
/** Where `stsd` ends its entry count and its entries begin. */
const SAMPLE_ENTRIES_START = 8;
/** Where `stts` ends its entry count and its entries of a sample count and a delta begin. */
const TIME_TO_SAMPLE_ENTRIES_START = 8;
const TIME_TO_SAMPLE_ENTRY_BYTES = 8;
/** Where `stsz` keeps its sample count. */
const SAMPLE_COUNT_OFFSET = 8;

const SOUND_HANDLER = "soun";
/** The audio samples one AAC frame decodes to: 1,024, or 2,048 for HE-AAC. */
const AAC_FRAME_SAMPLES = [1024, 2048] as const;

const NO_MATCHES: Matches = { count: 0 };

/** The `length` bytes at `offset` read as Latin-1 text; the caller has checked they are in the file. */
const textAt = (view: DataView, offset: number, length: number) =>
  String.fromCharCode(...Array.from({ length }, (_, index) => view.getUint8(offset + index)));

/** A box's four-character type. */
const typeAt = (view: DataView, offset: number) => textAt(view, offset, 4);

/** The 64-bit size, or one beyond `room` when it is larger, so it is refused without losing precision. */
const largeBoxBytesAt = (view: DataView, offset: number, room: number) => {
  const largeSize = view.getBigUint64(offset + COMPACT_HEADER_BYTES);
  return largeSize > BigInt(room) ? room + 1 : Number(largeSize);
};

const sizeAt = (view: DataView, offset: number, room: number) => {
  const size = view.getUint32(offset);
  switch (size) {
    case TO_END_SIZE:
      return { headerBytes: COMPACT_HEADER_BYTES, boxBytes: room };
    case LARGE_SIZE_MARK:
      return {
        headerBytes: LARGE_HEADER_BYTES,
        boxBytes: room < LARGE_HEADER_BYTES ? 0 : largeBoxBytesAt(view, offset, room),
      };
    default:
      return { headerBytes: COMPACT_HEADER_BYTES, boxBytes: size };
  }
};

/** The box at `offset`, or `undefined` when it is shorter than its header and fields or runs past its parent. */
const boxAt = (view: DataView, offset: number, parentEnd: number): Box | undefined => {
  const room = parentEnd - offset;
  if (room < COMPACT_HEADER_BYTES) return undefined;
  const type = typeAt(view, offset + 4);
  const { headerBytes, boxBytes } = sizeAt(view, offset, room);
  if (boxBytes < headerBytes + (FIXED_FIELD_BYTES.get(type) ?? 0) || boxBytes > room) return undefined;
  return { type, bodyStart: offset + headerBytes, end: offset + boxBytes };
};

/** Every box of `parent`, one after another, folded into a state; `undefined` when a box is malformed or a step says so. */
const reduceChildren = <State>({
  view,
  parent,
  initial,
  step,
}: {
  view: DataView;
  parent: Span;
  initial: State;
  step: (state: State, box: Box) => State | undefined;
}) => {
  let state: State | undefined = initial;
  let offset = parent.bodyStart;
  while (state !== undefined && offset < parent.end) {
    const box = boxAt(view, offset, parent.end);
    if (box === undefined) return undefined;
    state = step(state, box);
    offset = box.end;
  }
  return state;
};

const matchedOf = (matches: Matches, box: Box): Matches => ({ count: matches.count + 1, box });

/** The one box of `type` in `parent`; `undefined` when there is none, more than one, or a malformed box. */
const onlyChildOf = (view: DataView, parent: Span, type: string) => {
  const matches = reduceChildren({
    view,
    parent,
    initial: NO_MATCHES,
    step: (found, box) => (box.type === type ? matchedOf(found, box) : found),
  });
  return matches?.count === 1 ? matches.box : undefined;
};

const handlerOf = (view: DataView, media: Box) => {
  const handler = onlyChildOf(view, media, "hdlr");
  return handler && typeAt(view, handler.bodyStart + HANDLER_TYPE_OFFSET);
};

/** The `mdia` of the movie's one sound track; `undefined` for a fragmented movie (`mvex`, its samples elsewhere). */
const soundMediaOf = (view: DataView, movie: Box) => {
  const soundMedia = reduceChildren({
    view,
    parent: movie,
    initial: NO_MATCHES,
    step: (found, box) => {
      switch (box.type) {
        case "mvex":
          return undefined;
        case "trak": {
          // Every track is walked: one without exactly one mdia and one hdlr, or with a malformed box, ends the walk.
          const media = onlyChildOf(view, box, "mdia");
          const handler = media && handlerOf(view, media);
          if (media === undefined || handler === undefined) return undefined;
          return handler === SOUND_HANDLER ? matchedOf(found, media) : found;
        }
        default:
          return found;
      }
    },
  });
  return soundMedia?.count === 1 ? soundMedia.box : undefined;
};

const mediaHeaderOf = (view: DataView, media: Box): MediaHeader | undefined => {
  const header = onlyChildOf(view, media, "mdhd");
  const layout = header && MEDIA_HEADER_LAYOUTS.get(view.getUint8(header.bodyStart));
  if (header === undefined || layout === undefined || header.end - header.bodyStart < layout.bodyBytes) {
    return undefined;
  }
  return {
    timescale: view.getUint32(header.bodyStart + layout.timescaleOffset),
    durationTicks: layout.durationAt(view, header.bodyStart),
  };
};

/** The sample rate of the one `mp4a` entry of `stsd`. */
const sampleRateOf = (view: DataView, sampleTable: Box) => {
  const descriptions = onlyChildOf(view, sampleTable, "stsd");
  const entries = descriptions && { bodyStart: descriptions.bodyStart + SAMPLE_ENTRIES_START, end: descriptions.end };
  const entry = entries && onlyChildOf(view, entries, "mp4a");
  return entry && view.getUint16(entry.bodyStart + SAMPLE_RATE_OFFSET);
};

const sampleCountOf = (view: DataView, sampleTable: Box) => {
  const sizes = onlyChildOf(view, sampleTable, "stsz");
  return sizes && view.getUint32(sizes.bodyStart + SAMPLE_COUNT_OFFSET);
};

/**
 * The samples of `stts`, read in place: their number, the one delta every sample but the last has (a frame), and the
 * last sample's delta; `undefined` when an entry runs past the box, when the deltas before the last differ, or when
 * there are no samples. With one sample, no delta is a frame.
 */
const framesOf = (view: DataView, sampleTable: Box) => {
  const timeToSample = onlyChildOf(view, sampleTable, "stts");
  if (timeToSample === undefined) return undefined;
  const entriesStart = timeToSample.bodyStart + TIME_TO_SAMPLE_ENTRIES_START;
  const entryCount = view.getUint32(timeToSample.bodyStart + FULL_BOX_FIELDS_START);
  if (entryCount > (timeToSample.end - entriesStart) / TIME_TO_SAMPLE_ENTRY_BYTES) return undefined;
  let samples = 0;
  let frameTicks: number | undefined;
  let lastTicks: number | undefined;
  const isFrame = (delta: number) => {
    frameTicks ??= delta;
    return delta === frameTicks;
  };
  // An index loop over the table in the file: an array of its entries would cost memory per entry (FR-008).
  for (let entry = 0; entry < entryCount; entry += 1) {
    const entryStart = entriesStart + entry * TIME_TO_SAMPLE_ENTRY_BYTES;
    const count = view.getUint32(entryStart);
    const delta = view.getUint32(entryStart + 4);
    if (count === 0) continue;
    // Samples follow, so the last sample before them is a frame, and so is every sample of this entry but its last.
    const hasOnlyFrames = (lastTicks === undefined || isFrame(lastTicks)) && (count === 1 || isFrame(delta));
    if (!hasOnlyFrames) return undefined;
    samples += count;
    lastTicks = delta;
  }
  return lastTicks === undefined ? undefined : { samples, frameTicks, lastTicks };
};

/** The sample table of the sound track's `mdia`, whose `stsz` counts as many samples as its `stts`. */
const sampleTableOf = (view: DataView, media: Box): SampleTable | undefined => {
  const information = onlyChildOf(view, media, "minf");
  const sampleTable = information && onlyChildOf(view, information, "stbl");
  const sampleRate = sampleTable && sampleRateOf(view, sampleTable);
  const frames = sampleTable && framesOf(view, sampleTable);
  const sampleCount = sampleTable && sampleCountOf(view, sampleTable);
  return sampleRate && frames !== undefined && frames.samples === sampleCount ? { sampleRate, ...frames } : undefined;
};

/**
 * The length in seconds of the samples of an M4A's one sound track, or `undefined` when the file is not one this reader
 * can read: not exactly one `moov` and one sound track, a fragmented movie, no `mp4a` entry, a timescale or sample rate
 * of 0, samples that are not AAC frames of one size (only the last may be shorter), or a header more than one frame off
 * the samples. One sample is one frame at most: its frame is the shorter of the AAC frames that holds it.
 */
export const m4aSampleSecondsOf = (bytes: Uint8Array): number | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const movie = onlyChildOf(view, { bodyStart: 0, end: bytes.byteLength }, "moov");
  const media = movie && soundMediaOf(view, movie);
  const header = media && mediaHeaderOf(view, media);
  const sampleTable = media && sampleTableOf(view, media);
  if (!header?.timescale || sampleTable === undefined) return undefined;
  const { timescale, durationTicks } = header;
  const { sampleRate, samples, frameTicks, lastTicks } = sampleTable;
  // Ticks at the timescale against a frame's audio samples at the sample rate, as whole numbers: no frame is rounded.
  const isWithinFrame = (ticks: bigint, frameSamples: number) =>
    ticks * BigInt(sampleRate) <= BigInt(frameSamples) * BigInt(timescale);
  const frameSamples =
    frameTicks === undefined
      ? AAC_FRAME_SAMPLES.find((candidate) => isWithinFrame(BigInt(lastTicks), candidate))
      : AAC_FRAME_SAMPLES.find((candidate) => frameTicks * sampleRate === candidate * timescale);
  const sampleTicks = BigInt(samples - 1) * BigInt(frameTicks ?? 0) + BigInt(lastTicks);
  const headerOffTicks = durationTicks > sampleTicks ? durationTicks - sampleTicks : sampleTicks - durationTicks;
  const isReadable =
    frameSamples !== undefined &&
    isWithinFrame(BigInt(lastTicks), frameSamples) &&
    isWithinFrame(headerOffTicks, frameSamples);
  return isReadable ? Number(sampleTicks) / timescale : undefined;
};

/** What one MPEG version's layer III frame headers name. */
type MpegVersion = {
  /** The bit rates, in kbit/s, of the bit rate indexes 1 to 14 (0, free format, and 15 name none). */
  bitRates: readonly number[];
  /** The sample rates of the sample rate indexes 0 to 2 (3 is reserved). */
  sampleRates: readonly number[];
  /** The audio samples one frame decodes to. */
  frameSamples: number;
};

/** One frame: its bytes, padding included, and what it decodes to. */
type Mp3Frame = { bytes: number; frameSamples: number; sampleRate: number };

const MPEG_2_BIT_RATES = [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/**
 * The MPEG versions by the two version bits of a frame header: MPEG-1, MPEG-2 and MPEG-2.5 (0b01 is reserved). Their
 * sample rates are nine different numbers, so the sample rate alone says both the version and the rate of a frame.
 */
const MPEG_VERSIONS = new Map<number, MpegVersion>([
  [
    0b11,
    {
      bitRates: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
      sampleRates: [44_100, 48_000, 32_000],
      frameSamples: 1152,
    },
  ],
  [0b10, { bitRates: MPEG_2_BIT_RATES, sampleRates: [22_050, 24_000, 16_000], frameSamples: 576 }],
  [0b00, { bitRates: MPEG_2_BIT_RATES, sampleRates: [11_025, 12_000, 8000], frameSamples: 576 }],
]);

const FRAME_HEADER_BYTES = 4;
/** The 11 bits that start every frame header. */
const FRAME_SYNC = 0xffe0;
/** The layer bits of layer III. */
const LAYER_III = 0b01;
/** The bytes a second of one kbit/s: 1,000 bits of 8. */
const BYTES_PER_KILOBIT = 125;

const ID3V2_IDENTIFIER = "ID3";
/** An ID3v2 header, and its footer when the flag says one follows the body. */
const ID3V2_HEADER_BYTES = 10;
/** Where the major version and the revision are: neither may be 0xFF. */
const ID3V2_VERSION_OFFSETS = [3, 4];
const ID3V2_NO_VERSION = 0xff;
const ID3V2_FLAGS_OFFSET = 5;
const ID3V2_SIZE_OFFSET = 6;
const ID3V2_FOOTER_FLAG = 0x10;
/** The size is 4 bytes of 7 bits each (syncsafe). */
const ID3V2_SIZE_BYTES = 4;
const SYNCSAFE_BITS = 7;
/** Every size byte is below this: its top bit is 0. */
const SYNCSAFE_LIMIT = 0x80;

const ID3V1_IDENTIFIER = "TAG";
/** An ID3v1 tag is exactly the last 128 bytes of the file. */
const ID3V1_BYTES = 128;

/**
 * The frame whose header starts at `offset`, or `undefined` when no layer III frame header of a known version, bit rate
 * and sample rate is there, before `end`. Its length is at least 24 bytes (8 kbit/s at 24 kHz), so a walk always moves on.
 */
const mp3FrameAt = (view: DataView, offset: number, end: number): Mp3Frame | undefined => {
  if (end - offset < FRAME_HEADER_BYTES) return undefined;
  const syncVersionLayer = view.getUint16(offset);
  const rates = view.getUint8(offset + 2);
  const version = MPEG_VERSIONS.get((syncVersionLayer >> 3) & 0b11);
  const isLayerThree = ((syncVersionLayer >> 1) & 0b11) === LAYER_III;
  const bitRate = version?.bitRates[(rates >> 4) - 1];
  const sampleRate = version?.sampleRates[(rates >> 2) & 0b11];
  if ((syncVersionLayer & FRAME_SYNC) !== FRAME_SYNC || !isLayerThree || !version || !bitRate || !sampleRate) {
    return undefined;
  }
  const padding = (rates >> 1) & 1;
  const { frameSamples } = version;
  return {
    bytes: Math.floor((frameSamples * bitRate * BYTES_PER_KILOBIT) / sampleRate) + padding,
    frameSamples,
    sampleRate,
  };
};

/**
 * The end of the ID3v2 tag at `offset`, or `undefined` when no whole ID3v2 header is there: `ID3`, a major version
 * and a revision that are not 0xFF, the flags, and a size of 4 bytes of 7 bits each. A browser takes nothing else for
 * a tag and looks for frames in what follows, so neither may this reader skip it.
 */
const id3v2EndAt = (view: DataView, offset: number) => {
  if (
    view.byteLength - offset < ID3V2_HEADER_BYTES ||
    textAt(view, offset, ID3V2_IDENTIFIER.length) !== ID3V2_IDENTIFIER
  ) {
    return undefined;
  }
  const sizeBytes = Array.from({ length: ID3V2_SIZE_BYTES }, (_, index) =>
    view.getUint8(offset + ID3V2_SIZE_OFFSET + index),
  );
  const hasVersion = ID3V2_VERSION_OFFSETS.every((at) => view.getUint8(offset + at) !== ID3V2_NO_VERSION);
  if (!hasVersion || !sizeBytes.every((byte) => byte < SYNCSAFE_LIMIT)) return undefined;
  const size = sizeBytes.reduce((sum, byte) => (sum << SYNCSAFE_BITS) | byte, 0);
  const hasFooter = (view.getUint8(offset + ID3V2_FLAGS_OFFSET) & ID3V2_FOOTER_FLAG) !== 0;
  return offset + ID3V2_HEADER_BYTES + size + (hasFooter ? ID3V2_HEADER_BYTES : 0);
};

/** Where the bytes before the first frame end: after the ID3v2 tags, then zero bytes; `undefined` for a tag past the file. */
const mp3AudioStartOf = (bytes: Uint8Array, view: DataView) => {
  let offset = 0;
  let tagEnd = id3v2EndAt(view, offset);
  while (tagEnd !== undefined) {
    if (tagEnd > bytes.byteLength) return undefined;
    offset = tagEnd;
    tagEnd = id3v2EndAt(view, offset);
  }
  const zeroBytes = bytes.subarray(offset).findIndex((byte) => byte !== 0);
  return zeroBytes === -1 ? bytes.byteLength : offset + zeroBytes;
};

/**
 * The length in seconds of an MP3's layer III frames, or `undefined` when the file is not one this reader can read:
 * anything but ID3v2 tags and zero bytes before the first frame; a frame of another layer, a reserved version, a free
 * format or reserved bit rate, or a reserved sample rate; a version or sample rate other than the first frame's; any
 * bytes between two frames; after the last frame anything but an ID3v1 tag right after it, zero bytes, or a frame cut
 * short at the end of the file; no whole frame.
 */
export const mp3FrameSecondsOf = (bytes: Uint8Array): number | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = mp3AudioStartOf(bytes, view);
  const tagStart = bytes.byteLength - ID3V1_BYTES;
  const hasId3v1 = tagStart >= 0 && textAt(view, tagStart, ID3V1_IDENTIFIER.length) === ID3V1_IDENTIFIER;
  const end = hasId3v1 ? tagStart : bytes.byteLength;
  const first = start === undefined ? undefined : mp3FrameAt(view, start, end);
  if (start === undefined || first === undefined) return undefined;
  let offset = start;
  let frames = 0;
  let next: Mp3Frame | undefined = first;
  // The frames are walked in place, one header at a time: a list of them would cost memory per frame (FR-008).
  while (next?.sampleRate === first.sampleRate && offset + next.bytes <= end) {
    offset += next.bytes;
    frames += 1;
    next = mp3FrameAt(view, offset, end);
  }
  const isCutShort = !hasId3v1 && next?.sampleRate === first.sampleRate;
  const isRestReadable = hasId3v1 ? offset === end : isCutShort || bytes.subarray(offset).every((byte) => byte === 0);
  return frames > 0 && isRestReadable ? (frames * first.frameSamples) / first.sampleRate : undefined;
};

/**
 * What the worker posts back: the codec and container music-metadata recognised, whether there is video, and the length
 * each of our readers gives; or, when music-metadata cannot read the content, the name of its error.
 */
export type MeasuredContent =
  | {
      codec: string | undefined;
      container: string | undefined;
      hasVideo: boolean;
      mp3Seconds: number | undefined;
      m4aSeconds: number | undefined;
    }
  | { errorName: string };

/**
 * No type hint: the content decides. `duration` makes music-metadata read the whole MPEG stream, so the thread's memory
 * limit and deadline bound its full read; its length is not used.
 */
const READ_OPTIONS = { duration: true, skipCovers: true } as const;

const measuredContentOf = async (bytes: Uint8Array): Promise<MeasuredContent> => {
  try {
    const { format } = await parseBuffer(bytes, undefined, READ_OPTIONS);
    return {
      codec: format.codec,
      container: format.container,
      hasVideo: format.hasVideo === true,
      mp3Seconds: mp3FrameSecondsOf(bytes),
      m4aSeconds: m4aSampleSecondsOf(bytes),
    };
  } catch (error) {
    return { errorName: error instanceof Error ? error.name : typeof error };
  }
};

// The thread's entry: in the main thread (the readers' unit tests) the file only exports.
if (!isMainThread) parentPort?.postMessage(await measuredContentOf(workerData));
