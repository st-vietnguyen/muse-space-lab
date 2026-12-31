import { type MediaAudio, MediaFailure } from "@musespace/contracts";
import { useTranslation } from "react-i18next";

import { minutesAndSecondsOf } from "./audio-length.js";
import { MEDIA_STATUS_KEYS } from "./ImageCard.js";

type AudioCardProps = {
  audio: MediaAudio;
  onRetry: (id: string) => void;
};

/** Why a narration file failed, in words (FR-018). */
const AUDIO_FAILURE_KEYS = {
  [MediaFailure.NotUploaded]: "audioFailure.notUploaded",
  [MediaFailure.UnsupportedType]: "audioFailure.unsupportedType",
  [MediaFailure.TypeMismatch]: "audioFailure.typeMismatch",
  [MediaFailure.Unreadable]: "audioFailure.unreadable",
  [MediaFailure.TooLarge]: "audioFailure.tooLarge",
  // Only images are rejected for their pixels (spec 011); a narration file never gets these.
  [MediaFailure.TooManyPixels]: "audioFailure.unreadable",
  [MediaFailure.TooSmall]: "audioFailure.unreadable",
  [MediaFailure.TooLong]: "audioFailure.tooLong",
  [MediaFailure.OverQuota]: "audioFailure.overQuota",
  [MediaFailure.ProcessingFailed]: "audioFailure.processingFailed",
} as const satisfies Record<MediaFailure, string>;

// Spec 012 FR-018, FR-020, FR-022: one narration file: its file name as text, its state word, its length as m:ss when
// ready, why it failed, and "Try again" for one failed in processing.
export const AudioCard = ({ audio, onRetry }: AudioCardProps) => {
  const { t } = useTranslation();
  const { id, fileName, status, failure, durationMs } = audio;

  return (
    <li>
      <span>{fileName}</span> <span>{t(MEDIA_STATUS_KEYS[status])}</span>
      {durationMs !== null && <span> {t("studio.audio.length", minutesAndSecondsOf(durationMs))}</span>}
      {failure !== null && <p>{t(AUDIO_FAILURE_KEYS[failure])}</p>}
      {failure === MediaFailure.ProcessingFailed && (
        <button type="button" onClick={() => onRetry(id)}>
          {t("studio.tryAgain")}
        </button>
      )}
    </li>
  );
};
