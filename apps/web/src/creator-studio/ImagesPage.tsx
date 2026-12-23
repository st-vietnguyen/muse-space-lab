import { type ImageLibrary, ImageType, MediaFault, type MediaImage, MediaStatus } from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ChangeEvent } from "react";
import { useTranslation } from "react-i18next";

import type { Session } from "../auth/session.js";
import { UploadStep } from "../enums/index.js";
import type { UploadState } from "./image-upload.js";
import { ImageCard } from "./ImageCard.js";
import { imagesQueryOf } from "./media-api.js";
import { UnavailableNotice } from "./UnavailableNotice.js";
import { useImageUpload } from "./useImageUpload.js";

/** The types the picker offers (FR-018). */
const ACCEPTED_TYPES = Object.values(ImageType).join(",");
/** The storage is shown in MiB (spec 011, "Assumptions"). */
const BYTES_PER_MB = 1024 * 1024;

/** What the page says of a refused upload request; the server answers a request with no other fault (FR-001, FR-008). */
const IMAGE_FAULT_KEYS = {
  [MediaFault.UnsupportedType]: "imageFault.unsupportedType",
  [MediaFault.TooLarge]: "imageFault.tooLarge",
  [MediaFault.OverQuota]: "imageFault.overQuota",
  [MediaFault.Invalid]: "imageFault.invalid",
  [MediaFault.NotFound]: "studio.images.notUploaded",
  [MediaFault.NotUploaded]: "studio.images.notUploaded",
  [MediaFault.AlreadyProcessed]: "studio.images.notUploaded",
  [MediaFault.Processing]: "studio.images.notUploaded",
  [MediaFault.NotRetryable]: "studio.images.notUploaded",
  [MediaFault.NotReady]: "studio.images.notUploaded",
} as const satisfies Record<MediaFault, string>;

type UploadAlertProps = {
  upload: UploadState;
};

// FR-019, FR-021: a refused upload with its reason, or an upload that could not be made; nothing while one runs or
// after it ended.
const UploadAlert = ({ upload }: UploadAlertProps) => {
  const { t } = useTranslation();

  if (upload.step === UploadStep.Refused) return <p role="alert">{t(IMAGE_FAULT_KEYS[upload.fault])}</p>;
  return upload.step === UploadStep.Failed && <p role="alert">{t("studio.images.notUploaded")}</p>;
};

type ImageListProps = {
  library: ImageLibrary;
  processingIds: string[];
  onRetry: (id: string) => void;
};

/** `image` as the page shows it: processing while its confirm or retry is on its way (FR-019). */
const shownImageOf = (image: MediaImage, processingIds: string[]): MediaImage =>
  processingIds.includes(image.id)
    ? { ...image, status: MediaStatus.Processing, failure: null, isSoft: false, variants: null }
    : image;

// FR-018: the storage used out of the quota, and the creator's images, most recent first, or the empty text.
const ImageList = ({ library: { images, usedBytes, quotaBytes }, processingIds, onRetry }: ImageListProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p>{t("studio.images.used", { used: usedBytes / BYTES_PER_MB, quota: quotaBytes / BYTES_PER_MB })}</p>
      {images.length > 0 ? (
        <ul>
          {images.map((image) => (
            <ImageCard key={image.id} image={shownImageOf(image, processingIds)} onRetry={onRetry} />
          ))}
        </ul>
      ) : (
        <p>{t("studio.images.empty")}</p>
      )}
    </>
  );
};

type ImagesPageProps = {
  session: Session;
};

// Spec 011 FR-018 to FR-022: the images page at /studio/images: the file picker, disabled while an upload runs, what
// became of the last upload, and the list. Nothing while the list loads or when the sign-in is refused, which the
// creator area shows (spec 010 FR-020).
export const ImagesPage = ({ session }: ImagesPageProps) => {
  const { t } = useTranslation();
  const { data, refetch } = useQuery(imagesQueryOf(session));
  const { upload, isRunning, processingIds, handlePick, handleRetry } = useImageUpload(session);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Emptied, so the same file can be picked again.
    event.target.value = "";
    if (file !== undefined) void handlePick(file);
  };

  if (data === undefined || "refusal" in data) return null;
  return (
    <section>
      <h2>{t("studio.images.title")}</h2>
      <label>
        {t("studio.images.upload")}
        <input type="file" accept={ACCEPTED_TYPES} disabled={isRunning} onChange={handleChange} />
      </label>
      <UploadAlert upload={upload} />
      {"images" in data ? (
        <ImageList library={data} processingIds={processingIds} onRetry={handleRetry} />
      ) : (
        <UnavailableNotice message={t("studio.images.cannotBeLoaded")} onTryAgain={() => void refetch()} />
      )}
    </section>
  );
};
