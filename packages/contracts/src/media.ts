import { type ImageFailure, ImageFault, type ImageType, ImageVariant, type MediaStatus } from "./enums/index.js";

/** The largest image file, 20 MiB (spec 011 FR-001, FR-003, OQ-11). */
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** The most pixels an image may have (FR-003, OQ-11). */
export const IMAGE_MAX_PIXELS = 50_000_000;

/** The shortest long edge an image may have, in pixels (FR-003, OQ-02). */
export const IMAGE_MIN_LONG_EDGE = 1200;

/** Below this long edge a ready image carries the warning that it may look soft when zoomed (FR-005, OQ-02). */
export const IMAGE_SHARP_LONG_EDGE = 2048;

/** The longest edge of each copy, in pixels (FR-004). */
export const VARIANT_LONG_EDGES = {
  [ImageVariant.Thumb]: 400,
  [ImageVariant.Gallery]: 2048,
  [ImageVariant.Story]: 4096,
} as const satisfies Record<ImageVariant, number>;

/** What one creator may store, 200 MiB (FR-008, OQ-11). */
export const STORAGE_QUOTA_BYTES = 200 * 1024 * 1024;

/** The longest file name, in UTF-16 code units (FR-001). */
export const FILE_NAME_MAX_LENGTH = 255;

/** How long an upload address works (FR-002). */
export const UPLOAD_EXPIRY_SECONDS = 900;

/** How long after its address expired an upload may still land, before the image is found never uploaded (FR-003). */
export const UPLOAD_SETTLE_MARGIN_MS = 900_000;

/** How long an attempt may take, its wait for its turn included, before the image is failed (FR-006, FR-014). */
export const PROCESSING_TIMEOUT_MS = 600_000;

/** The body of an upload request (FR-001). */
export type ImageUploadRequest = { fileName: string; type: ImageType; size: number };

/** One copy of a ready image, at its public address (FR-004). */
export type ImageCopy = { url: string; width: number; height: number };

/** One image of the signed-in creator; `variants` only when ready (FR-010, FR-012); `createdAt` is an ISO time. */
export type MediaImage = {
  id: string;
  fileName: string;
  status: MediaStatus;
  failure: ImageFailure | null;
  isSoft: boolean;
  width: number | null;
  height: number | null;
  variants: Record<ImageVariant, ImageCopy> | null;
  createdAt: string;
};

/** The answer to an accepted upload request: the waiting image and where to send the file (FR-002). */
export type ImageUpload = { image: MediaImage; upload: { url: string; headers: Record<string, string> } };

/** The creator's images, most recent first, with the storage used and the quota (FR-010). */
export type ImageLibrary = { images: MediaImage[]; usedBytes: number; quotaBytes: number };

/** The body of a refused image request: its code and nothing more. */
export type ImageRefused = { error: ImageFault };

/** The HTTP status that comes with each image fault: sent by the server, checked by the website. */
export const IMAGE_FAULT_STATUS_CODES = {
  [ImageFault.NotFound]: 404,
  [ImageFault.Invalid]: 400,
  [ImageFault.UnsupportedType]: 415,
  [ImageFault.TooLarge]: 413,
  [ImageFault.OverQuota]: 409,
  [ImageFault.NotUploaded]: 409,
  [ImageFault.AlreadyProcessed]: 409,
  [ImageFault.Processing]: 409,
  [ImageFault.NotRetryable]: 409,
  [ImageFault.NotReady]: 409,
} as const satisfies Record<ImageFault, number>;
