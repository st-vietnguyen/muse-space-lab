import {
  type ImageLibrary,
  ImageType,
  type ImageUpload,
  type ImageUploadRequest,
  MediaFault,
  type MediaImage,
  MediaStatus,
} from "@musespace/contracts";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import type { Session } from "../auth/session.js";
import { ImageCard } from "./ImageCard.js";
import { IMAGE_MUTATIONS, imagesQueryOf } from "./media-api.js";
import { MediaPicker } from "./MediaPicker.js";
import { StorageUsed } from "./StorageUsed.js";
import { UnavailableNotice } from "./UnavailableNotice.js";
import { UploadAlert } from "./UploadAlert.js";
import { type MediaUploadKind, uploadRequestOf, useMediaUpload } from "./useMediaUpload.js";

/** The types the picker offers (FR-018). */
const ACCEPTED_TYPES = Object.values(ImageType).join(",");

const imageTypeSchema = z.enum(ImageType);

/** An image's upload: a picked file is declared with its browser type when that is one the server takes (FR-001). */
const IMAGE_UPLOAD: MediaUploadKind<ImageUploadRequest, ImageUpload, MediaImage> = {
  mutations: IMAGE_MUTATIONS,
  requestOf: (file) => uploadRequestOf(file, imageTypeSchema.safeParse(file.type).data),
  storedFileOf: ({ image }) => image,
};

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
      <StorageUsed usedBytes={usedBytes} quotaBytes={quotaBytes} />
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
  const { upload, isRunning, processingIds, handlePick, handleRetry } = useMediaUpload(session, IMAGE_UPLOAD);

  if (data === undefined || "refusal" in data) return null;
  return (
    <section>
      <h2>{t("studio.images.title")}</h2>
      <MediaPicker
        label={t("studio.images.upload")}
        accept={ACCEPTED_TYPES}
        isDisabled={isRunning}
        onPick={(file) => void handlePick(file)}
      />
      <UploadAlert
        upload={upload}
        refusalOf={(fault) => t(IMAGE_FAULT_KEYS[fault])}
        notUploaded={t("studio.images.notUploaded")}
      />
      {"images" in data ? (
        <ImageList library={data} processingIds={processingIds} onRetry={handleRetry} />
      ) : (
        <UnavailableNotice message={t("studio.images.cannotBeLoaded")} onTryAgain={() => void refetch()} />
      )}
    </section>
  );
};
