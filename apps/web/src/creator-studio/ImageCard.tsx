import { MediaFailure, type MediaImage, MediaStatus } from "@musespace/contracts";
import { useTranslation } from "react-i18next";

type ImageCardProps = {
  image: MediaImage;
  onRetry: (id: string) => void;
};

/** The word for each state of an image or a narration file (spec 011 FR-018, spec 012 FR-018). */
export const MEDIA_STATUS_KEYS = {
  [MediaStatus.Pending]: "mediaStatus.pending",
  [MediaStatus.Processing]: "mediaStatus.processing",
  [MediaStatus.Ready]: "mediaStatus.ready",
  [MediaStatus.Failed]: "mediaStatus.failed",
} as const satisfies Record<MediaStatus, string>;

/** Why an image failed, in words (FR-018). */
const IMAGE_FAILURE_KEYS = {
  [MediaFailure.NotUploaded]: "imageFailure.notUploaded",
  [MediaFailure.UnsupportedType]: "imageFailure.unsupportedType",
  [MediaFailure.TypeMismatch]: "imageFailure.typeMismatch",
  [MediaFailure.Unreadable]: "imageFailure.unreadable",
  [MediaFailure.TooLarge]: "imageFailure.tooLarge",
  [MediaFailure.TooManyPixels]: "imageFailure.tooManyPixels",
  [MediaFailure.TooSmall]: "imageFailure.tooSmall",
  [MediaFailure.OverQuota]: "imageFailure.overQuota",
  // Only audio is rejected for its length (spec 012); an image never gets it.
  [MediaFailure.TooLong]: "imageFailure.unreadable",
  [MediaFailure.ProcessingFailed]: "imageFailure.processingFailed",
} as const satisfies Record<MediaFailure, string>;

// Spec 011 FR-018, FR-020, FR-022: one image: its thumbnail when ready (the file name beside it says what it shows),
// its file name as text, its state word, the warning of a soft image, why it failed, and "Try again" for one failed in
// processing.
export const ImageCard = ({ image, onRetry }: ImageCardProps) => {
  const { t } = useTranslation();
  const { id, fileName, status, failure, isSoft, variants } = image;

  return (
    <li>
      {variants !== null && <img src={variants.thumb.url} alt="" />}
      <span>{fileName}</span> <span>{t(MEDIA_STATUS_KEYS[status])}</span>
      {isSoft && <p>{t("studio.images.soft")}</p>}
      {failure !== null && <p>{t(IMAGE_FAILURE_KEYS[failure])}</p>}
      {failure === MediaFailure.ProcessingFailed && (
        <button type="button" onClick={() => onRetry(id)}>
          {t("studio.tryAgain")}
        </button>
      )}
    </li>
  );
};
