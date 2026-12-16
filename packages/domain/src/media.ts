import {
  IMAGE_MAX_BYTES,
  IMAGE_MAX_PIXELS,
  IMAGE_MIN_LONG_EDGE,
  IMAGE_SHARP_LONG_EDGE,
  ImageFailure,
  ImageFault,
  ImageType,
  MediaStatus,
  PROCESSING_TIMEOUT_MS,
  STORAGE_QUOTA_BYTES,
  UPLOAD_SETTLE_MARGIN_MS,
} from "@musespace/contracts";

import { decideForOwner, type Decision, type OwnerRequest } from "./ownership.js";

/** What the rules need of a stored image; `undefined` where no row has the id. There is no deletion in 011. */
export type StoredImage = {
  ownerId: string;
  status: MediaStatus;
  failure: ImageFailure | null;
  declaredSize: number;
  size: number | null;
  variantsSize: number;
  processingStartedAt: Date | null;
  uploadExpiresAt: Date;
  isDeleted?: never;
};

/** A request for one image, by the signed-in creator. */
export type ImageRequest = OwnerRequest<StoredImage>;

/** Whether a request may go ahead, or the one fault it is refused with. */
export type ImageDecision = Decision<ImageFault>;

/** An image's state as the creator is told it at a moment (FR-006). */
export type ImageState = { status: MediaStatus; failure: ImageFailure | null };

/** What the server read from a stored original: `format` is the type read from its content, `undefined` if none. */
export type OriginalFacts = {
  declaredType: ImageType;
  size: number;
  format: string | undefined;
  width: number;
  height: number;
  usedBytesOthers: number;
};

/** Whether an original may become ready, with the warning of FR-005, or the one reason it is rejected (FR-003). */
export type OriginalCheck = { isAllowed: true; isSoft: boolean } | { failure: ImageFailure };

const IMAGE_TYPES: readonly string[] = Object.values(ImageType);

const isImageType = (value: string): value is ImageType => IMAGE_TYPES.includes(value);

/** An image left processing for more than 10 minutes is failed, and can be retried (FR-006). */
export const statusAt = (stored: StoredImage, now: Date): ImageState =>
  stored.status === MediaStatus.Processing &&
  stored.processingStartedAt !== null &&
  now.getTime() - stored.processingStartedAt.getTime() > PROCESSING_TIMEOUT_MS
    ? { status: MediaStatus.Failed, failure: ImageFailure.ProcessingFailed }
    : { status: stored.status, failure: stored.failure };

/** The owner reads their image, whatever its state (FR-010, FR-011). */
export const decideImageRead = (request: ImageRequest): ImageDecision =>
  decideForOwner(request, ImageFault.NotFound, () => ({ isAllowed: true }));

/**
 * An upload request, before anything is stored (FR-001, FR-008): the type first, so any type the page sends that is
 * not JPEG, PNG or WebP is unsupported; then a whole size of at least 1 byte, the size limit and the quota. The file
 * name's rules are the route schema's.
 */
export const decideUploadRequest = ({
  request: { type, size },
  usedBytes,
}: {
  request: { type: string; size: number };
  usedBytes: number;
}): ImageDecision => {
  if (!isImageType(type)) return { fault: ImageFault.UnsupportedType };
  if (!Number.isInteger(size) || size < 1) return { fault: ImageFault.Invalid };
  if (size > IMAGE_MAX_BYTES) return { fault: ImageFault.TooLarge };
  if (usedBytes + size > STORAGE_QUOTA_BYTES) return { fault: ImageFault.OverQuota };
  return { isAllowed: true };
};

/** FR-007's answer to a confirm or a retry by the owner, for each state the image is told in. */
const PROCESSING_DECISIONS = {
  [MediaStatus.Pending]: ({ isRetry }) => (isRetry ? { fault: ImageFault.NotUploaded } : { isAllowed: true }),
  [MediaStatus.Processing]: () => ({ fault: ImageFault.Processing }),
  [MediaStatus.Ready]: () => ({ fault: ImageFault.AlreadyProcessed }),
  [MediaStatus.Failed]: ({ failure, isRetry }) => {
    if (failure !== ImageFailure.ProcessingFailed) return { fault: ImageFault.NotRetryable };
    return isRetry ? { isAllowed: true } : { fault: ImageFault.AlreadyProcessed };
  },
} as const satisfies Record<
  MediaStatus,
  (situation: { failure: ImageFailure | null; isRetry: boolean }) => ImageDecision
>;

/** A confirm (`isRetry` false) or a retry of the owner's image, in the state it has at `now` (FR-006, FR-007). */
export const decideProcessing = ({
  now,
  isRetry,
  ...request
}: ImageRequest & { now: Date; isRetry: boolean }): ImageDecision =>
  decideForOwner(request, ImageFault.NotFound, (owned): ImageDecision => {
    const { status, failure } = statusAt(owned, now);
    return PROCESSING_DECISIONS[status]({ failure, isRetry });
  });

/**
 * The checks of a stored original, in FR-003's order: its real size, its type read from its content, its pixels and its
 * long edge; then the quota with the creator's other files (FR-008). A ready image under 2048 px is soft (FR-005).
 */
export const checkOriginal = ({
  declaredType,
  size,
  format,
  width,
  height,
  usedBytesOthers,
}: OriginalFacts): OriginalCheck => {
  const longEdge = Math.max(width, height);
  if (size > IMAGE_MAX_BYTES) return { failure: ImageFailure.TooLarge };
  if (format === undefined) return { failure: ImageFailure.Unreadable };
  if (!isImageType(format)) return { failure: ImageFailure.UnsupportedType };
  if (format !== declaredType) return { failure: ImageFailure.TypeMismatch };
  if (width * height > IMAGE_MAX_PIXELS) return { failure: ImageFailure.TooManyPixels };
  if (longEdge < IMAGE_MIN_LONG_EDGE) return { failure: ImageFailure.TooSmall };
  if (usedBytesOthers + size > STORAGE_QUOTA_BYTES) return { failure: ImageFailure.OverQuota };
  return { isAllowed: true, isSoft: longEdge < IMAGE_SHARP_LONG_EDGE };
};

/** The size of a copy fitted inside `longEdge`: never enlarged, rounded, at least 1 px on each side (FR-004). */
export const copySizeOf = ({ width, height, longEdge }: { width: number; height: number; longEdge: number }) => {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  const sideOf = (side: number) => Math.max(1, Math.round(side * scale));
  return { width: sideOf(width), height: sideOf(height) };
};

const isNeverUploaded = (image: StoredImage) =>
  image.status === MediaStatus.Failed && image.failure === ImageFailure.NotUploaded;

const copiesSizeOf = (image: StoredImage) => (image.status === MediaStatus.Ready ? image.variantsSize : 0);

/**
 * The storage one image counts against the quota (FR-008): its real size, or its declared size while that is not
 * stored (a pending image, whatever its expiry), and the copies of a ready image; nothing for one never uploaded.
 */
const storedBytesOf = (image: StoredImage) =>
  isNeverUploaded(image) ? 0 : (image.size ?? image.declaredSize) + copiesSizeOf(image);

/** The storage a creator uses, counted over all their images (FR-008). */
export const usedBytesOf = (images: readonly StoredImage[]) =>
  images.reduce((total, image) => total + storedBytesOf(image), 0);

/**
 * Whether a pending image's upload can no longer land: its address expired, and an upload begun before that, or let in
 * by a storage clock behind the server's, has had `UPLOAD_SETTLE_MARGIN_MS` more (FR-003, FR-008).
 */
export const isUploadOver = (stored: StoredImage, now: Date) =>
  stored.status === MediaStatus.Pending && stored.uploadExpiresAt.getTime() + UPLOAD_SETTLE_MARGIN_MS <= now.getTime();

/** The one rule for the features that use images (013 to 016): only the owner's ready image (FR-012). */
export const decideUse = ({ now, ...request }: ImageRequest & { now: Date }): ImageDecision =>
  decideForOwner(request, ImageFault.NotFound, (owned): ImageDecision =>
    statusAt(owned, now).status === MediaStatus.Ready ? { isAllowed: true } : { fault: ImageFault.NotReady },
  );
