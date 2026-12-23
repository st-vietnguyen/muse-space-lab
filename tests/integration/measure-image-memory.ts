import { performance } from "node:perf_hooks";

import sharp from "sharp";

import { type ImageCopyFile, type ProcessedImage, processImage } from "../../apps/api/src/media/process-image.js";
import { ImageType, ImageVariant, PROCESSING_TIMEOUT_MS } from "../../packages/contracts/src/index.js";

// Spec 011 T003, the child process of image-memory.test.ts (FR-015): `tsx measure-image-memory.ts <width> <height>`.
// It builds a JPEG of that size in memory, runs `processImage` on it as the server does (the module's sharp settings
// included), samples its resident memory meanwhile and prints one JSON line, an `ImageMemoryMeasurement`.

/** How often the resident memory is read while the image is processed (plan.md "Processing"). */
const SAMPLE_INTERVAL_MS = 20;

/**
 * The picture: noise of this spread in each colour, so that a 50-megapixel JPEG at sharp's default quality is 15 to
 * 20 MiB, as a large photograph is (about 17.5 MiB; a smooth gradient compresses to far less, full noise to 29 MB).
 */
const NOISE = { type: "gaussian", mean: 128, sigma: 28 } as const;
const CHANNELS = 3;
/** Sharp's types ask for a background; with noise it is not drawn. */
const BACKGROUND = { r: 128, g: 128, b: 128 };

/** The size of one copy. */
type CopySize = Omit<ImageCopyFile, "body">;

type ReadyImage = Extract<ProcessedImage, { copies: unknown }>;

/** What `processImage` gave, without the copies' bytes. */
type ProcessedSize =
  Exclude<ProcessedImage, ReadyImage> | (Omit<ReadyImage, "copies"> & { copies: Record<ImageVariant, CopySize> });

/** The line the child prints: the JPEG's size, what processing gave, and its memory and time. */
export type ImageMemoryMeasurement = {
  originalBytes: number;
  result: ProcessedSize;
  /** The resident memory just before `processImage` was called. */
  rssBeforeBytes: number;
  /** The highest resident memory read while it ran. */
  peakRssBytes: number;
  processingMs: number;
};

const sizeOf = ({ width, height }: ImageCopyFile): CopySize => ({ width, height });

const dimensionsOf = (args: string[]) => {
  const [width, height] = args.map(Number);
  if (width === undefined || height === undefined || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error("Usage: measure-image-memory.ts <width> <height>");
  }
  return { width, height };
};

const { width, height } = dimensionsOf(process.argv.slice(2));
const original = await sharp({ create: { width, height, channels: CHANNELS, noise: NOISE, background: BACKGROUND } })
  .jpeg()
  .toBuffer();

const rssBeforeBytes = process.memoryUsage().rss;
let peakRssBytes = rssBeforeBytes;
const sampler = setInterval(() => {
  peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
}, SAMPLE_INTERVAL_MS);

const startedAt = performance.now();
const deadline = startedAt + PROCESSING_TIMEOUT_MS;
const processed = await processImage({
  original,
  declaredType: ImageType.Jpeg,
  usedBytesOthers: 0,
  timeLeftMs: () => deadline - performance.now(),
});
const processingMs = Math.round(performance.now() - startedAt);
clearInterval(sampler);

const result: ProcessedSize =
  "failure" in processed
    ? processed
    : {
        width: processed.width,
        height: processed.height,
        isSoft: processed.isSoft,
        copies: {
          [ImageVariant.Thumb]: sizeOf(processed.copies[ImageVariant.Thumb]),
          [ImageVariant.Gallery]: sizeOf(processed.copies[ImageVariant.Gallery]),
          [ImageVariant.Story]: sizeOf(processed.copies[ImageVariant.Story]),
        },
      };

const measurement: ImageMemoryMeasurement = {
  originalBytes: original.length,
  result,
  rssBeforeBytes,
  peakRssBytes,
  processingMs,
};
console.log(JSON.stringify(measurement));
