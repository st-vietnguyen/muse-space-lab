import { AUDIO_MAX_BYTES, AudioType, MediaFailure } from "@musespace/contracts";
import { checkAudio } from "@musespace/domain";

import { measureAudio } from "./measure-audio.js";
import type { TimeLeft } from "./time-left.js";

/** An audio original rejected with FR-003's reason, or ready with its length in whole milliseconds (FR-005). */
export type ProcessedAudio = { failure: MediaFailure } | { durationMs: number };

/**
 * Checks a stored audio original in spec 012 FR-003's order: its real size first, so a file over 20 MB is never handed
 * to the reader; then what `measureAudio` reads of its content and length, judged by the domain with the quota. A
 * measure that throws (the deadline, a worker that fails) is thrown on: the attempt fails, never the file (FR-006).
 */
export const processAudio = async ({
  original,
  declaredType,
  usedBytesOthers,
  timeLeftMs,
}: {
  original: Buffer;
  declaredType: AudioType;
  usedBytesOthers: number;
  timeLeftMs: TimeLeft;
}): Promise<ProcessedAudio> => {
  if (original.length > AUDIO_MAX_BYTES) return { failure: MediaFailure.TooLarge };
  const { format, durationMs } = await measureAudio({ original, timeLeftMs });
  const check = checkAudio({ declaredType, size: original.length, format, durationMs, usedBytesOthers });
  if ("failure" in check) return check;
  // The domain allows only a whole length of at least 1 ms, so it is a number here.
  return { durationMs: Number(durationMs) };
};
