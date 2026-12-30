import {
  type AudioLibrary,
  AudioType,
  type AudioUpload,
  type AudioUploadRequest,
  type MediaAudio,
  MediaFault,
  MediaStatus,
} from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { AUDIO_EXTENSIONS, audioTypeOf } from "./audio-type.js";
import { AudioCard } from "./AudioCard.js";
import { AUDIO_MUTATIONS, audioQueryOf } from "./media-api.js";
import { MediaPicker } from "./MediaPicker.js";
import { StorageUsed } from "./StorageUsed.js";
import { UnavailableNotice } from "./UnavailableNotice.js";
import { UploadAlert } from "./UploadAlert.js";
import { type MediaUploadKind, uploadRequestOf, useMediaUpload } from "./useMediaUpload.js";

/** The types and extensions the picker offers (FR-018); a browser that gives no type is read by the extension. */
const ACCEPTED_TYPES = [...Object.values(AudioType), ...AUDIO_EXTENSIONS.map((extension) => `.${extension}`)].join(",");

/** A narration file's upload: a picked file is declared as MP3 or M4A by its browser type or extension (FR-019). */
const AUDIO_UPLOAD: MediaUploadKind<AudioUploadRequest, AudioUpload, MediaAudio> = {
  mutations: AUDIO_MUTATIONS,
  requestOf: (file) => uploadRequestOf(file, audioTypeOf(file)),
  storedFileOf: ({ audio }) => audio,
};

/** What the page says of a refused upload request; the server answers a request with no other fault (FR-001, FR-009). */
const AUDIO_FAULT_KEYS = {
  [MediaFault.UnsupportedType]: "audioFault.unsupportedType",
  [MediaFault.TooLarge]: "audioFault.tooLarge",
  [MediaFault.OverQuota]: "audioFault.overQuota",
  [MediaFault.Invalid]: "audioFault.invalid",
  [MediaFault.NotFound]: "studio.audio.notUploaded",
  [MediaFault.NotUploaded]: "studio.audio.notUploaded",
  [MediaFault.AlreadyProcessed]: "studio.audio.notUploaded",
  [MediaFault.Processing]: "studio.audio.notUploaded",
  [MediaFault.NotRetryable]: "studio.audio.notUploaded",
  [MediaFault.NotReady]: "studio.audio.notUploaded",
} as const satisfies Record<MediaFault, string>;

type AudioListProps = {
  library: AudioLibrary;
  processingIds: string[];
  onRetry: (id: string) => void;
};

/** `audio` as the page shows it: processing while its confirm or retry is on its way (FR-019). */
const shownAudioOf = (audio: MediaAudio, processingIds: string[]): MediaAudio =>
  processingIds.includes(audio.id)
    ? { ...audio, status: MediaStatus.Processing, failure: null, durationMs: null, variants: null }
    : audio;

// FR-018: the storage used out of the quota, and the creator's narration files, most recent first, or the empty text.
const AudioList = ({ library: { audio, usedBytes, quotaBytes }, processingIds, onRetry }: AudioListProps) => {
  const { t } = useTranslation();

  return (
    <>
      <StorageUsed usedBytes={usedBytes} quotaBytes={quotaBytes} />
      {audio.length > 0 ? (
        <ul>
          {audio.map((file) => (
            <AudioCard key={file.id} audio={shownAudioOf(file, processingIds)} onRetry={onRetry} />
          ))}
        </ul>
      ) : (
        <p>{t("studio.audio.empty")}</p>
      )}
    </>
  );
};

type AudioPageProps = {
  session: Session;
};

// Spec 012 FR-018 to FR-022: the narration page at /studio/audio: the file picker, disabled while an upload runs, what
// became of the last upload, and the list. Nothing while the list loads or when the sign-in is refused, which the
// creator area shows (spec 010 FR-020).
export const AudioPage = ({ session }: AudioPageProps) => {
  const { t } = useTranslation();
  const { data, refetch } = useQuery(audioQueryOf(session));
  const { upload, isRunning, processingIds, handlePick, handleRetry } = useMediaUpload(session, AUDIO_UPLOAD);

  if (data === undefined || "refusal" in data) return null;
  return (
    <section>
      <h2>{t("studio.audio.title")}</h2>
      <MediaPicker
        label={t("studio.audio.upload")}
        accept={ACCEPTED_TYPES}
        isDisabled={isRunning}
        onPick={(file) => void handlePick(file)}
      />
      <UploadAlert
        upload={upload}
        refusalOf={(fault) => t(AUDIO_FAULT_KEYS[fault])}
        notUploaded={t("studio.audio.notUploaded")}
      />
      {"audio" in data ? (
        <AudioList library={data} processingIds={processingIds} onRetry={handleRetry} />
      ) : (
        <UnavailableNotice message={t("studio.audio.cannotBeLoaded")} onTryAgain={() => void refetch()} />
      )}
    </section>
  );
};
