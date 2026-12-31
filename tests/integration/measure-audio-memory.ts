import { measureAudio, type MeasuredAudio } from "../../apps/api/src/media/measure-audio.js";
import { processAudio, type ProcessedAudio } from "../../apps/api/src/media/process-audio.js";
import { AUDIO_MAX_BYTES, AudioType } from "../../packages/contracts/src/index.js";
import { mp3Of, worstMp3Of } from "../audio.js";
import { measuredRun, timeLeftFromNow } from "./measure-memory.js";

// Spec 012 T006, the child process of audio-memory.test.ts (FR-008): `tsx measure-audio-memory.ts <worst|valid>`.
// It builds that file in memory, runs `processAudio` on it as the server does, samples its resident memory meanwhile,
// then reads the file's length with `measureAudio`, and prints one JSON line, an `AudioMemoryMeasurement`.

/** The bit rate of the valid file's frames, in kbit/s: the smallest MPEG-1 frames, so the most a file can hold. */
const VALID_BIT_RATE = 32;

/** The worst file: its two frames, then `0xFF` bytes up to exactly the upload limit, so it is read and not refused. */
const worstFile = () => worstMp3Of({ fillerBytes: AUDIO_MAX_BYTES - worstMp3Of({ fillerBytes: 0 }).length });

/** A valid MP3 of as many frames as the upload limit holds. */
const validFile = () => {
  const frames = Math.floor(AUDIO_MAX_BYTES / mp3Of({ bitRates: [VALID_BIT_RATE] }).length);
  return mp3Of({ bitRates: Array.from({ length: frames }, () => VALID_BIT_RATE) });
};

const FILES = { worst: worstFile, valid: validFile } as const satisfies Record<string, () => Buffer>;

/** The line the child prints: the file's size, what processing and measuring gave, and its memory and time. */
export type AudioMemoryMeasurement = {
  originalBytes: number;
  result: ProcessedAudio;
  /** What `measureAudio` read of the file, after the measured processing. */
  measured: MeasuredAudio;
  /** The resident memory just before `processAudio` was called. */
  rssBeforeBytes: number;
  /** The highest resident memory read while it ran. */
  peakRssBytes: number;
  processingMs: number;
};

const isFileName = (name: string | undefined): name is keyof typeof FILES =>
  name !== undefined && Object.hasOwn(FILES, name);

const [fileName] = process.argv.slice(2);
if (!isFileName(fileName)) throw new Error("Usage: measure-audio-memory.ts <worst|valid>");
const original = FILES[fileName]();

const { result, rssBeforeBytes, peakRssBytes, processingMs } = await measuredRun((timeLeftMs) =>
  processAudio({ original, declaredType: AudioType.Mpeg, usedBytesOthers: 0, timeLeftMs }),
);
// Read once more, outside the measured run, for the length processing does not give.
const measured = await measureAudio({ original, timeLeftMs: timeLeftFromNow() });

const measurement: AudioMemoryMeasurement = {
  originalBytes: original.length,
  result,
  measured,
  rssBeforeBytes,
  peakRssBytes,
  processingMs,
};
console.log(JSON.stringify(measurement));
