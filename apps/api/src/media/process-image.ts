import { ImageFailure, ImageType, ImageVariant, VARIANT_LONG_EDGES } from "@musespace/contracts";
import { checkOriginal, copySizeOf } from "@musespace/domain";
import sharp, { type FormatEnum, type SharpOptions } from "sharp";

import { MS_PER_SECOND } from "../time.js";

// Memory (FR-015): libvips works on one thread and keeps no decoded image between calls.
sharp.concurrency(1);
sharp.cache(false);

// The pixel limit is the domain's, read from the header before any decoding, so sharp's own limit is off; a damaged
// file fails rather than coming out grey; an animated image is read as its first frame.
const READ_OPTIONS = { limitInputPixels: false, failOn: "error", animated: false } as const satisfies SharpOptions;

const WEBP_QUALITY = 82;

/**
 * Sharp stops a copy once the whole seconds it has run reach its timeout, so it may give up to this long before the
 * deadline: an error with less time left may be its timeout, which can be retried (FR-006).
 */
const SHARP_TIMEOUT_MARGIN_MS = 1000;

/** The image type of each format sharp reads that a creator may upload; any other format is passed on by its name. */
const IMAGE_TYPES_BY_FORMAT: Partial<Record<keyof FormatEnum, ImageType>> = {
  jpeg: ImageType.Jpeg,
  png: ImageType.Png,
  webp: ImageType.Webp,
};

/** One WebP copy of a ready image, and its size. */
export type ImageCopyFile = { body: Buffer; width: number; height: number };

/** An original rejected with FR-003's reason, or ready with its upright size, the warning of FR-005 and its copies. */
export type ProcessedImage =
  | { failure: ImageFailure }
  | { width: number; height: number; isSoft: boolean; copies: Record<ImageVariant, ImageCopyFile> };

type TimeLeft = () => number;

const timeLeftOrThrow = (timeLeftMs: TimeLeft) => {
  const left = timeLeftMs();
  if (left <= 0) throw new Error("No time left for the processing attempt");
  return left;
};

const readMetadata = async (original: Buffer) => {
  try {
    return await sharp(original, READ_OPTIONS).metadata();
  } catch {
    return undefined;
  }
};

/** One copy fitted inside its long edge (FR-004): upright, sRGB, WebP, without the original's metadata. */
const copyOf = async ({
  original,
  size,
  timeLeftMs,
}: {
  original: Buffer;
  size: { width: number; height: number };
  timeLeftMs: TimeLeft;
}): Promise<ImageCopyFile> => {
  const seconds = Math.max(1, Math.floor(timeLeftOrThrow(timeLeftMs) / MS_PER_SECOND));
  const { data, info } = await sharp(original, READ_OPTIONS)
    .timeout({ seconds })
    .rotate()
    .resize({ ...size, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb")
    .webp({ quality: WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { body: data, width: info.width, height: info.height };
};

/** The three copies, one at a time and the largest first, so only one decoded image is held at once (FR-015). */
const copiesOf = async ({
  original,
  width,
  height,
  timeLeftMs,
}: {
  original: Buffer;
  width: number;
  height: number;
  timeLeftMs: TimeLeft;
}): Promise<Record<ImageVariant, ImageCopyFile>> => {
  const copy = (variant: ImageVariant) =>
    copyOf({ original, size: copySizeOf({ width, height, longEdge: VARIANT_LONG_EDGES[variant] }), timeLeftMs });
  const story = await copy(ImageVariant.Story);
  const gallery = await copy(ImageVariant.Gallery);
  const thumb = await copy(ImageVariant.Thumb);
  return { [ImageVariant.Thumb]: thumb, [ImageVariant.Gallery]: gallery, [ImageVariant.Story]: story };
};

/**
 * Checks a stored original as its content says (FR-003) and makes its copies (FR-004, FR-005), within the attempt's
 * deadline (FR-006, FR-014): with no time left before a step it throws, and so does a copy that fails with less than
 * `SHARP_TIMEOUT_MARGIN_MS` left; any other failure to read the file is `Unreadable`.
 */
export const processImage = async ({
  original,
  declaredType,
  usedBytesOthers,
  timeLeftMs,
}: {
  original: Buffer;
  declaredType: ImageType;
  usedBytesOthers: number;
  timeLeftMs: TimeLeft;
}): Promise<ProcessedImage> => {
  timeLeftOrThrow(timeLeftMs);
  const metadata = await readMetadata(original);
  if (metadata === undefined) return { failure: ImageFailure.Unreadable };
  // The size as shown, after the orientation tag; a reader that gives no whole size is not trusted with the checks.
  const { width, height } = metadata.autoOrient;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return { failure: ImageFailure.Unreadable };
  const check = checkOriginal({
    declaredType,
    size: original.length,
    format: IMAGE_TYPES_BY_FORMAT[metadata.format] ?? metadata.format,
    width,
    height,
    usedBytesOthers,
  });
  if (!("isAllowed" in check)) return check;
  try {
    const copies = await copiesOf({ original, width, height, timeLeftMs });
    return { width, height, isSoft: check.isSoft, copies };
  } catch (error) {
    if (timeLeftMs() < SHARP_TIMEOUT_MARGIN_MS) throw error;
    return { failure: ImageFailure.Unreadable };
  }
};
