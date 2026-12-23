import {
  IMAGE_MAX_BYTES,
  IMAGE_MAX_PIXELS,
  IMAGE_MIN_LONG_EDGE,
  IMAGE_SHARP_LONG_EDGE,
  ImageType,
  MediaFailure,
  MediaFault,
  MediaStatus,
  PROCESSING_TIMEOUT_MS,
  STORAGE_QUOTA_BYTES,
  UPLOAD_SETTLE_MARGIN_MS,
} from "@musespace/contracts";

import { decideForOwner, type Decision, type OwnerRequest } from "./ownership.js";

/** What the rules need of a stored media file; `undefined` where no row has the id. There is no deletion in 011. */
export type StoredMedia = {
  ownerId: string;
  status: MediaStatus;
  failure: MediaFailure | null;
  declaredSize: number;
  size: number | null;
  variantsSize: number;
  processingStartedAt: Date | null;
  uploadExpiresAt: Date;
  isDeleted?: never;
};

/** A request for one media file, by the signed-in creator. */
export type MediaRequest = OwnerRequest<StoredMedia>;

/** Whether a request may go ahead, or the one fault it is refused with. */
export type MediaDecision = Decision<MediaFault>;

/** A media file's state as the creator is told it at a moment (FR-006). */
export type MediaState = { status: MediaStatus; failure: MediaFailure | null };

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
export type OriginalCheck = { isAllowed: true; isSoft: boolean } | { failure: MediaFailure };

const IMAGE_TYPES: readonly string[] = Object.values(ImageType);

const isImageType = (value: string): value is ImageType => IMAGE_TYPES.includes(value);

/** An image left processing for more than 10 minutes is failed, and can be retried (FR-006). */
export const statusAt = (stored: StoredMedia, now: Date): MediaState =>
  stored.status === MediaStatus.Processing &&
  stored.processingStartedAt !== null &&
  now.getTime() - stored.processingStartedAt.getTime() > PROCESSING_TIMEOUT_MS
    ? { status: MediaStatus.Failed, failure: MediaFailure.ProcessingFailed }
    : { status: stored.status, failure: stored.failure };

/** The owner reads their media file, whatever its state (FR-010, FR-011). */
export const decideMediaRead = (request: MediaRequest): MediaDecision =>
  decideForOwner(request, MediaFault.NotFound, () => ({ isAllowed: true }));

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
}): MediaDecision => {
  if (!isImageType(type)) return { fault: MediaFault.UnsupportedType };
  if (!Number.isInteger(size) || size < 1) return { fault: MediaFault.Invalid };
  if (size > IMAGE_MAX_BYTES) return { fault: MediaFault.TooLarge };
  if (usedBytes + size > STORAGE_QUOTA_BYTES) return { fault: MediaFault.OverQuota };
  return { isAllowed: true };
};

/** FR-007's answer to a confirm or a retry by the owner, for each state the image is told in. */
const PROCESSING_DECISIONS = {
  [MediaStatus.Pending]: ({ isRetry }) => (isRetry ? { fault: MediaFault.NotUploaded } : { isAllowed: true }),
  [MediaStatus.Processing]: () => ({ fault: MediaFault.Processing }),
  [MediaStatus.Ready]: () => ({ fault: MediaFault.AlreadyProcessed }),
  [MediaStatus.Failed]: ({ failure, isRetry }) => {
    if (failure !== MediaFailure.ProcessingFailed) return { fault: MediaFault.NotRetryable };
    return isRetry ? { isAllowed: true } : { fault: MediaFault.AlreadyProcessed };
  },
} as const satisfies Record<
  MediaStatus,
  (situation: { failure: MediaFailure | null; isRetry: boolean }) => MediaDecision
>;

/** A confirm (`isRetry` false) or a retry of the owner's image, in the state it has at `now` (FR-006, FR-007). */
export const decideProcessing = ({
  now,
  isRetry,
  ...request
}: MediaRequest & { now: Date; isRetry: boolean }): MediaDecision =>
  decideForOwner(request, MediaFault.NotFound, (owned): MediaDecision => {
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
  if (size > IMAGE_MAX_BYTES) return { failure: MediaFailure.TooLarge };
  if (format === undefined) return { failure: MediaFailure.Unreadable };
  if (!isImageType(format)) return { failure: MediaFailure.UnsupportedType };
  if (format !== declaredType) return { failure: MediaFailure.TypeMismatch };
  if (width * height > IMAGE_MAX_PIXELS) return { failure: MediaFailure.TooManyPixels };
  if (longEdge < IMAGE_MIN_LONG_EDGE) return { failure: MediaFailure.TooSmall };
  if (usedBytesOthers + size > STORAGE_QUOTA_BYTES) return { failure: MediaFailure.OverQuota };
  return { isAllowed: true, isSoft: longEdge < IMAGE_SHARP_LONG_EDGE };
};

/** The size of a copy fitted inside `longEdge`: never enlarged, rounded, at least 1 px on each side (FR-004). */
export const copySizeOf = ({ width, height, longEdge }: { width: number; height: number; longEdge: number }) => {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  const sideOf = (side: number) => Math.max(1, Math.round(side * scale));
  return { width: sideOf(width), height: sideOf(height) };
};

const isNeverUploaded = (image: StoredMedia) =>
  image.status === MediaStatus.Failed && image.failure === MediaFailure.NotUploaded;

const copiesSizeOf = (image: StoredMedia) => (image.status === MediaStatus.Ready ? image.variantsSize : 0);

/**
 * The storage one image counts against the quota (FR-008): its real size, or its declared size while that is not
 * stored (a pending image, whatever its expiry), and the copies of a ready image; nothing for one never uploaded.
 */
const storedBytesOf = (image: StoredMedia) =>
  isNeverUploaded(image) ? 0 : (image.size ?? image.declaredSize) + copiesSizeOf(image);

/** The storage a creator uses, counted over all their images (FR-008). */
export const usedBytesOf = (images: readonly StoredMedia[]) =>
  images.reduce((total, image) => total + storedBytesOf(image), 0);

/**
 * Whether a pending image's upload can no longer land: its address expired, and an upload begun before that, or let in
 * by a storage clock behind the server's, has had `UPLOAD_SETTLE_MARGIN_MS` more (FR-003, FR-008).
 */
export const isUploadOver = (stored: StoredMedia, now: Date) =>
  stored.status === MediaStatus.Pending && stored.uploadExpiresAt.getTime() + UPLOAD_SETTLE_MARGIN_MS <= now.getTime();

/** The one rule for the features that use images (013 to 016): only the owner's ready image (FR-012). */
export const decideUse = ({ now, ...request }: MediaRequest & { now: Date }): MediaDecision =>
  decideForOwner(request, MediaFault.NotFound, (owned): MediaDecision =>
    statusAt(owned, now).status === MediaStatus.Ready ? { isAllowed: true } : { fault: MediaFault.NotReady },
  );
