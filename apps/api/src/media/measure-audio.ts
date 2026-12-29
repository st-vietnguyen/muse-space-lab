import { Worker } from "node:worker_threads";

import { AudioType } from "@musespace/contracts";
import { durationMsOf } from "@musespace/domain";

import type { MeasuredContent } from "./measure-audio-worker.js";
import { type TimeLeft, timeLeftOrThrow } from "./time-left.js";

/** The reader's heap (FR-008): the worst file of 20 MB passes it within seconds, a valid MP3 of 20 MB stays under it. */
const AUDIO_READER_HEAP_MB = 48;

/** Node runs the worker's TypeScript itself, under tsx, Vitest and the server alike. */
const WORKER_URL = new URL("./measure-audio-worker.ts", import.meta.url);

/** The code of a worker stopped by its memory limit: the file is unreadable (FR-008). */
const OUT_OF_MEMORY_CODE = "ERR_WORKER_OUT_OF_MEMORY";

/** The error music-metadata gives for content it recognises but cannot read as audio: another type (FR-003). */
const UNSUPPORTED_TYPE_ERROR = "UnsupportedFileTypeError";

/** music-metadata's names of MPEG audio layer III, in its MPEG container. */
const MPEG_CONTAINER = "MPEG";
const MPEG_LAYER_III_CODECS: readonly string[] = ["MPEG 1 Layer 3", "MPEG 2 Layer 3", "MPEG 2.5 Layer 3"];
/** The start of music-metadata's codec names of AAC (`MPEG-4/AAC`, `MPEG-4/AAC+SBR` and the like). */
const AAC_CODEC_PREFIX = "MPEG-4/AAC";

/** What a stored audio original is, as its content says, and its length in whole milliseconds. */
export type MeasuredAudio = { format: string | undefined; durationMs: number | undefined };

type RecognisedContent = Exclude<MeasuredContent, { errorName: string }>;

/** The length of each audio type: our own reader's of that type (FR-005). */
const SECONDS_OF = {
  [AudioType.Mpeg]: (content: RecognisedContent) => content.mp3Seconds,
  [AudioType.Mp4]: (content: RecognisedContent) => content.m4aSeconds,
} as const satisfies Record<AudioType, (content: RecognisedContent) => number | undefined>;

const AUDIO_TYPES: readonly string[] = Object.values(AudioType);

const isAudioType = (format: string | undefined): format is AudioType =>
  format !== undefined && AUDIO_TYPES.includes(format);

/** The audio type of recognised content, or its codec's name: content with video is never M4A (FR-003). */
const formatOf = ({ codec, container, hasVideo }: RecognisedContent): string | undefined => {
  if (codec === undefined) return undefined;
  if (container === MPEG_CONTAINER && MPEG_LAYER_III_CODECS.includes(codec)) return AudioType.Mpeg;
  if (codec.startsWith(AAC_CODEC_PREFIX) && !hasVideo) return AudioType.Mp4;
  return hasVideo ? `${codec} with video` : codec;
};

/**
 * The worker's facts about `original`, or `undefined` when its reader ran out of memory. The worker is given a copy of
 * the bytes, so `original` stays whole; it is stopped when `timeLimitMs` passes, and then, like any other error of the
 * worker, this rejects (FR-006).
 */
const contentOf = ({ original, timeLimitMs }: { original: Buffer; timeLimitMs: number }) =>
  new Promise<MeasuredContent | undefined>((resolve, reject) => {
    const worker = new Worker(WORKER_URL, {
      workerData: original,
      resourceLimits: { maxOldGenerationSizeMb: AUDIO_READER_HEAP_MB },
    });
    const deadline = setTimeout(() => {
      void worker.terminate();
      reject(new Error("The audio measurement passed its deadline"));
    }, timeLimitMs);
    worker.once("message", (content: MeasuredContent) => {
      clearTimeout(deadline);
      resolve(content);
    });
    worker.once("error", (error: Error & { code?: string }) => {
      clearTimeout(deadline);
      if (error.code === OUT_OF_MEMORY_CODE) resolve(undefined);
      else reject(error);
    });
    // After a message or an error this changes nothing; a worker that ends without either gives no answer to wait for.
    worker.once("exit", () => {
      clearTimeout(deadline);
      reject(new Error("The audio reader ended without an answer"));
    });
  });

/**
 * Reads a stored audio original in a worker thread of its own, within its memory limit and the attempt's deadline
 * (FR-008, FR-006): what its content is (FR-003) and its length as our own reader of that type measures it (FR-005).
 * Content no reader recognises, or that takes the reader past its memory limit, has no format. With no time left it
 * throws before a worker starts.
 */
export const measureAudio = async ({
  original,
  timeLeftMs,
}: {
  original: Buffer;
  timeLeftMs: TimeLeft;
}): Promise<MeasuredAudio> => {
  const timeLimitMs = timeLeftOrThrow(timeLeftMs);
  const content = await contentOf({ original, timeLimitMs });
  if (content === undefined) return { format: undefined, durationMs: undefined };
  if ("errorName" in content) {
    return {
      format: content.errorName === UNSUPPORTED_TYPE_ERROR ? content.errorName : undefined,
      durationMs: undefined,
    };
  }
  const format = formatOf(content);
  return { format, durationMs: isAudioType(format) ? durationMsOf(SECONDS_OF[format](content)) : undefined };
};
