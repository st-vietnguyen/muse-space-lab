import {
  AUDIO_MAX_BYTES,
  AUDIO_MAX_DURATION_MS,
  AudioType,
  IMAGE_MAX_BYTES,
  IMAGE_MAX_PIXELS,
  IMAGE_MIN_LONG_EDGE,
  IMAGE_SHARP_LONG_EDGE,
  ImageType,
  MediaFailure,
  MediaFault,
  MediaKind,
  MediaStatus,
  PROCESSING_TIMEOUT_MS,
  STORAGE_QUOTA_BYTES,
  UPLOAD_SETTLE_MARGIN_MS,
} from "@musespace/contracts";

import { decideForOwner, type Decision, type OwnerRequest } from "./ownership.js";

/** What the rules need of a stored media file; `undefined` where no row has the id. There is no deletion in 011. */
export type StoredMedia = {
  kind: MediaKind;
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

/** A request for one media file of the kind asked for, by the signed-in creator. */
export type MediaRequest = OwnerRequest<StoredMedia> & { kind: MediaKind };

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

/**
 * What the server read from a stored audio original (spec 012 FR-003): `format` is the type read from its content, a
 * name that is not an `AudioType` for other content, `undefined` if no reader knows it; `durationMs` its length.
 */
export type AudioFacts = {
  declaredType: AudioType;
  size: number;
  format: string | undefined;
  durationMs: number | undefined;
  usedBytesOthers: number;
};

/** Whether an audio original may become ready, or the one reason it is rejected (spec 012 FR-003). */
export type AudioCheck = { isAllowed: true } | { failure: MediaFailure };

const IMAGE_TYPES: readonly string[] = Object.values(ImageType);

const isImageType = (value: string): value is ImageType => IMAGE_TYPES.includes(value);

const AUDIO_TYPES: readonly string[] = Object.values(AudioType);

/**
 * What each kind may be uploaded as (FR-001, FR-009; spec 012 FR-001): its types, its size limit, and the room its
 * public copies need beside the original: an audio file's one copy is the original's size; an image's copies are not
 * known before processing.
 */
const UPLOAD_LIMITS = {
  [MediaKind.Image]: { types: IMAGE_TYPES, maxBytes: IMAGE_MAX_BYTES, copiesBytesOf: () => 0 },
  [MediaKind.Audio]: { types: AUDIO_TYPES, maxBytes: AUDIO_MAX_BYTES, copiesBytesOf: (size: number) => size },
} as const satisfies Record<
  MediaKind,
  { types: readonly string[]; maxBytes: number; copiesBytesOf: (size: number) => number }
>;

/**
 * Whether a file of the kind and `size` takes the storage over the quota beside `usedBytesOthers`, the creator's other
 * files (FR-008; spec 012 FR-009): with room for the copies the kind needs. The upload request, the check of a stored
 * original and the storing of a ready result all ask this.
 */
export const isOverQuota = ({
  kind,
  size,
  usedBytesOthers,
}: {
  kind: MediaKind;
  size: number;
  usedBytesOthers: number;
}) => usedBytesOthers + size + UPLOAD_LIMITS[kind].copiesBytesOf(size) > STORAGE_QUOTA_BYTES;

/** The owner's file, of the kind asked for: anything else is not found, before any other rule (spec 012 FR-012). */
const decideForKind = (
  { kind, ...request }: MediaRequest,
  decide: (owned: StoredMedia) => MediaDecision,
): MediaDecision =>
  decideForOwner(request, MediaFault.NotFound, (owned) =>
    owned.kind === kind ? decide(owned) : { fault: MediaFault.NotFound },
  );

/** An image left processing for more than 10 minutes is failed, and can be retried (FR-006). */
export const statusAt = (stored: StoredMedia, now: Date): MediaState =>
  stored.status === MediaStatus.Processing &&
  stored.processingStartedAt !== null &&
  now.getTime() - stored.processingStartedAt.getTime() > PROCESSING_TIMEOUT_MS
    ? { status: MediaStatus.Failed, failure: MediaFailure.ProcessingFailed }
    : { status: stored.status, failure: stored.failure };

/** The owner reads their media file of the kind asked for, whatever its state (FR-010, FR-011). */
export const decideMediaRead = (request: MediaRequest): MediaDecision =>
  decideForKind(request, () => ({ isAllowed: true }));

/**
 * An upload request of a kind, before anything is stored (FR-001, FR-008; spec 012 FR-001, FR-009): the type first, so
 * any type the page sends that is not one of the kind's is unsupported; then a whole size of at least 1 byte, the
 * kind's size limit and the quota, with room for the copies the file will get. The file name's rules are the route
 * schema's.
 */
export const decideUploadRequest = ({
  kind,
  request: { type, size },
  usedBytes,
}: {
  kind: MediaKind;
  request: { type: string; size: number };
  usedBytes: number;
}): MediaDecision => {
  const { types, maxBytes } = UPLOAD_LIMITS[kind];
  if (!types.includes(type)) return { fault: MediaFault.UnsupportedType };
  if (!Number.isInteger(size) || size < 1) return { fault: MediaFault.Invalid };
  if (size > maxBytes) return { fault: MediaFault.TooLarge };
  if (isOverQuota({ kind, size, usedBytesOthers: usedBytes })) return { fault: MediaFault.OverQuota };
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

/** A confirm (`isRetry` false) or a retry of the owner's file of the kind asked for, in its state at `now` (FR-006, FR-007). */
export const decideProcessing = ({
  now,
  isRetry,
  ...request
}: MediaRequest & { now: Date; isRetry: boolean }): MediaDecision =>
  decideForKind(request, (owned): MediaDecision => {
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
  if (isOverQuota({ kind: MediaKind.Image, size, usedBytesOthers })) return { failure: MediaFailure.OverQuota };
  return { isAllowed: true, isSoft: longEdge < IMAGE_SHARP_LONG_EDGE };
};

/**
 * The checks of a stored audio original, in spec 012 FR-003's order: its real size, its content read as audio, its type
 * read from its content, the declared type, its length; then the quota with the creator's other files, counting the
 * original and its public copy of the same size (FR-009).
 */
export const checkAudio = ({ declaredType, size, format, durationMs, usedBytesOthers }: AudioFacts): AudioCheck => {
  if (size > AUDIO_MAX_BYTES) return { failure: MediaFailure.TooLarge };
  if (format === undefined) return { failure: MediaFailure.Unreadable };
  if (!AUDIO_TYPES.includes(format)) return { failure: MediaFailure.UnsupportedType };
  if (format !== declaredType) return { failure: MediaFailure.TypeMismatch };
  if (durationMs === undefined || !Number.isInteger(durationMs) || durationMs < 1) {
    return { failure: MediaFailure.Unreadable };
  }
  if (durationMs > AUDIO_MAX_DURATION_MS) return { failure: MediaFailure.TooLong };
  if (isOverQuota({ kind: MediaKind.Audio, size, usedBytesOthers })) return { failure: MediaFailure.OverQuota };
  return { isAllowed: true };
};

/**
 * A length in seconds as whole milliseconds, rounded to the nearest (spec 012 FR-005); `undefined` for a length that is
 * not a finite number above 0, or that rounds to 0.
 */
export const durationMsOf = (seconds: number | undefined): number | undefined => {
  if (seconds === undefined || !Number.isFinite(seconds)) return undefined;
  const milliseconds = Math.round(seconds * 1000);
  return milliseconds >= 1 ? milliseconds : undefined;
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

/**
 * The one rule for the features that use media (013 to 016): only the owner's ready file of the kind asked for (FR-012;
 * spec 012 FR-013).
 */
export const decideUse = ({ now, ...request }: MediaRequest & { now: Date }): MediaDecision =>
  decideForKind(request, (owned): MediaDecision =>
    statusAt(owned, now).status === MediaStatus.Ready ? { isAllowed: true } : { fault: MediaFault.NotReady },
  );
