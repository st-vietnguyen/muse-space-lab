import sharp, { type Metadata, type Sharp } from "sharp";
import { afterEach, describe, expect, test, vi } from "vitest";

import { processImage } from "../../apps/api/src/media/process-image.js";
import { ImageFailure, ImageType, ImageVariant } from "../../packages/contracts/src/index.js";
import { IMAGE_COLOUR, imageOf, jpegClaiming, svgOf } from "../images.js";

// Spec 011 FR-003 to FR-005: the server reads a stored original as sharp sees its content, never as declared. It refuses
// it with FR-003's reason (through the domain's `checkOriginal`), or makes three WebP copies whose long edge is at most
// 400, 2048 and 4096 px, never enlarged, upright, in 8-bit sRGB, one frame, without the original's metadata; the
// image's width and height are the upright ones, and a long edge under 2048 px carries the warning. The pixel count
// comes from the header, before anything is decoded. The limits are written here as plain numbers.
// FR-006, FR-014: the attempt's deadline bounds every sharp step. The time left is read before the metadata and before
// each copy: with none left nothing more is read or decoded and the call throws. Each copy sets sharp's timeout from the
// time then left (sharp times only the copies). Sharp stops up to 1 s before the deadline, so an error while a copy is
// made with less than 1,000 ms left is thrown on (retryable), never answered as unreadable (final).

const QUOTA_BYTES = 200 * 1024 * 1024;

// Every sharp instance, the ones `processImage` makes included, takes its methods from this prototype: a spy on it sees
// their calls.
const SHARP_PROTOTYPE: Sharp = Object.getPrototypeOf(sharp());

// Bytes that are no image format.
const NOISE = Buffer.from(Array.from({ length: 4096 }, (_, index) => (index * 7919 + 13) % 256));

// How far a copy's colour may be from the original's after the copy is encoded.
const COLOUR_TOLERANCE = 32;

type Processed = Awaited<ReturnType<typeof processImage>>;

// An attempt's whole 10 minutes, more than any test here takes.
const AMPLE_TIME_MS = 600_000;

const processOriginal = (original: Buffer, declaredType: ImageType, usedBytesOthers = 0) =>
  processImage({ original, declaredType, usedBytesOthers, timeLeftMs: () => AMPLE_TIME_MS });

const copy = (width: number, height: number) => ({ body: expect.any(Buffer), width, height });

// What `processImage` answers for a ready 3000 × 2000 image: the original's size and three copies.
const READY_LANDSCAPE = {
  width: 3000,
  height: 2000,
  isSoft: false,
  copies: {
    [ImageVariant.Thumb]: copy(400, 267),
    [ImageVariant.Gallery]: copy(2048, 1365),
    [ImageVariant.Story]: copy(3000, 2000),
  },
};

// What `processImage` answers for a ready 1500 × 1000 image: soft, and copies never larger than it.
const READY_SOFT = {
  width: 1500,
  height: 1000,
  isSoft: true,
  copies: {
    [ImageVariant.Thumb]: copy(400, 267),
    [ImageVariant.Gallery]: copy(1500, 1000),
    [ImageVariant.Story]: copy(1500, 1000),
  },
};

const VARIANTS = Object.values(ImageVariant);

const copiesOf = (processed: Processed) => {
  if (!("copies" in processed)) throw new Error(`The image is not ready: ${JSON.stringify(processed)}`);
  return processed.copies;
};

/** The copies' metadata as sharp reads it from their bytes, in the order thumb, gallery, story. */
const copyMetadataOf = (processed: Processed) =>
  Promise.all(VARIANTS.map((variant) => sharp(copiesOf(processed)[variant].body).metadata()));

const formatAndSizeOf = ({ format, width, height }: Metadata) => ({ format, width, height });

const CHANNELS = ["r", "g", "b"] as const;

/** How far the first pixel of the thumbnail is from `IMAGE_COLOUR`, on the channel where it is farthest. */
const thumbColourDistanceOf = async (processed: Processed) => {
  const pixels = await sharp(copiesOf(processed)[ImageVariant.Thumb].body).raw().toBuffer();
  return Math.max(...CHANNELS.map((channel, index) => Math.abs(pixels.readUInt8(index) - IMAGE_COLOUR[channel])));
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("processImage of an accepted image", () => {
  test.each([
    { name: "JPEG", type: ImageType.Jpeg, isTransparent: false },
    { name: "PNG with transparency", type: ImageType.Png, isTransparent: true },
    { name: "WebP", type: ImageType.Webp, isTransparent: false },
  ])("should make WebP copies of 400, 2048 and 3000 px of a 3000 × 2000 $name", async ({ type, isTransparent }) => {
    const original = await imageOf({ type, width: 3000, height: 2000, isTransparent });

    const processed = await processOriginal(original, type);

    expect(processed).toEqual(READY_LANDSCAPE);
    expect((await copyMetadataOf(processed)).map(formatAndSizeOf)).toEqual([
      { format: "webp", width: 400, height: 267 },
      { format: "webp", width: 2048, height: 1365 },
      { format: "webp", width: 3000, height: 2000 },
    ]);
  });

  test("should make a 1500 px image ready with the warning and copies never larger than it", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });

    const processed = await processOriginal(original, ImageType.Jpeg);

    expect(processed).toEqual(READY_SOFT);
    expect((await copyMetadataOf(processed)).map(formatAndSizeOf)).toEqual([
      { format: "webp", width: 400, height: 267 },
      { format: "webp", width: 1500, height: 1000 },
      { format: "webp", width: 1500, height: 1000 },
    ]);
  });

  test("should turn a JPEG with orientation 6 upright, in its size and in its copies", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 3000, height: 2000, orientation: 6 });

    const processed = await processOriginal(original, ImageType.Jpeg);

    expect(processed).toEqual({
      width: 2000,
      height: 3000,
      isSoft: false,
      copies: {
        [ImageVariant.Thumb]: copy(267, 400),
        [ImageVariant.Gallery]: copy(1365, 2048),
        [ImageVariant.Story]: copy(2000, 3000),
      },
    });
    expect((await copyMetadataOf(processed)).map(formatAndSizeOf)).toEqual([
      { format: "webp", width: 267, height: 400 },
      { format: "webp", width: 1365, height: 2048 },
      { format: "webp", width: 2000, height: 3000 },
    ]);
  });

  test.each([
    { name: "a CMYK JPEG", type: ImageType.Jpeg, colourSpace: "cmyk" as const },
    { name: "a 16-bit PNG", type: ImageType.Png, colourSpace: "rgb16" as const },
  ])("should make 8-bit sRGB copies of $name in its colour", async ({ type, colourSpace }) => {
    const original = await imageOf({ type, width: 1500, height: 1000, colourSpace });

    const processed = await processOriginal(original, type);

    expect(processed).toEqual(READY_SOFT);
    expect((await copyMetadataOf(processed)).map(({ space, depth, channels }) => ({ space, depth, channels }))).toEqual(
      VARIANTS.map(() => ({ space: "srgb", depth: "uchar", channels: 3 })),
    );
    expect(await thumbColourDistanceOf(processed)).toBeLessThan(COLOUR_TOLERANCE);
  });

  test("should make one-frame copies of an animated WebP, from its first frame", async () => {
    const original = await imageOf({ type: ImageType.Webp, width: 1500, height: 1000, isAnimated: true });

    const processed = await processOriginal(original, ImageType.Webp);

    expect(processed).toEqual(READY_SOFT);
    expect((await copyMetadataOf(processed)).map(({ pages, height }) => ({ pages, height }))).toEqual([
      { pages: undefined, height: 267 },
      { pages: undefined, height: 1000 },
      { pages: undefined, height: 1000 },
    ]);
    expect(await thumbColourDistanceOf(processed)).toBeLessThan(COLOUR_TOLERANCE);
  });

  test("should make copies without the EXIF of a JPEG that carries a location", async () => {
    const original = await imageOf({
      type: ImageType.Jpeg,
      width: 1500,
      height: 1000,
      exif: { IFD3: { GPSLatitudeRef: "N", GPSLatitude: "10/1 30/1 0/1" } },
    });
    expect((await sharp(original).metadata()).exif).toBeInstanceOf(Buffer);

    const processed = await processOriginal(original, ImageType.Jpeg);

    expect(processed).toEqual(READY_SOFT);
    expect((await copyMetadataOf(processed)).map(({ exif }) => exif)).toEqual([undefined, undefined, undefined]);
  });

  test("should count the original's real size against the quota with the creator's other files", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });

    expect(await processOriginal(original, ImageType.Jpeg, QUOTA_BYTES - original.length)).toEqual(READY_SOFT);
    expect(await processOriginal(original, ImageType.Jpeg, QUOTA_BYTES - original.length + 1)).toEqual({
      failure: ImageFailure.OverQuota,
    });
  });
});

describe("processImage of a refused image", () => {
  test("should reject an image whose long edge is 1199 px as too small", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1199, height: 800 });

    expect(await processOriginal(original, ImageType.Jpeg)).toEqual({ failure: ImageFailure.TooSmall });
  });

  test.each([
    { name: "an SVG", build: async () => svgOf({ width: 1600, height: 1200 }) },
    { name: "a GIF", build: () => imageOf({ type: "image/gif", width: 1600, height: 1200 }) },
    { name: "a TIFF", build: () => imageOf({ type: "image/tiff", width: 1600, height: 1200 }) },
  ])("should reject $name declared as a JPEG as an unsupported type", async ({ build }) => {
    expect(await processOriginal(await build(), ImageType.Jpeg)).toEqual({ failure: ImageFailure.UnsupportedType });
  });

  test("should reject a PNG declared as a JPEG as a type mismatch", async () => {
    const original = await imageOf({ type: ImageType.Png, width: 1600, height: 1200 });

    expect(await processOriginal(original, ImageType.Jpeg)).toEqual({ failure: ImageFailure.TypeMismatch });
  });

  test("should reject bytes of no image format as unreadable", async () => {
    expect(await processOriginal(NOISE, ImageType.Jpeg)).toEqual({ failure: ImageFailure.Unreadable });
  });

  test("should reject a JPEG cut in half as unreadable", async () => {
    const image = await imageOf({ type: ImageType.Jpeg, width: 3000, height: 2000 });

    expect(await processOriginal(image.subarray(0, Math.floor(image.length / 2)), ImageType.Jpeg)).toEqual({
      failure: ImageFailure.Unreadable,
    });
  });

  test.each([
    { name: "10,000 × 5,001", width: 10_000, height: 5001 },
    { name: "20,000 × 15,000, over sharp's own pixel limit", width: 20_000, height: 15_000 },
  ])("should reject a JPEG whose header says $name as too many pixels without decoding it", async (size) => {
    const original = await jpegClaiming(size);
    const decoding = vi.spyOn(SHARP_PROTOTYPE, "toBuffer");

    expect(await processOriginal(original, ImageType.Jpeg)).toEqual({ failure: ImageFailure.TooManyPixels });
    expect(decoding).not.toHaveBeenCalled();
  });

  test.each(["width", "height"] as const)(
    "should reject an image whose metadata has no %s as unreadable",
    async (side) => {
      const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
      const metadata = await sharp(original).metadata();
      Reflect.deleteProperty(metadata, side);
      Reflect.deleteProperty(metadata.autoOrient, side);
      vi.spyOn(SHARP_PROTOTYPE, "metadata").mockResolvedValue(metadata);
      const resizing = vi.spyOn(SHARP_PROTOTYPE, "resize");

      expect(await processOriginal(original, ImageType.Jpeg)).toEqual({ failure: ImageFailure.Unreadable });
      expect(resizing).not.toHaveBeenCalled();
    },
  );
});

/**
 * A deadline whose time left depends on how many sharp steps (the metadata, each copy) have started: `timeLeft[0]`
 * before the first, the last value once all of them are used. The spies on the two steps come with it.
 */
const deadlineBySteps = (timeLeft: number[]) => {
  const reading = vi.spyOn(SHARP_PROTOTYPE, "metadata");
  const decoding = vi.spyOn(SHARP_PROTOTYPE, "toBuffer");
  const stepsStarted = () => reading.mock.calls.length + decoding.mock.calls.length;
  const timeLeftMs = () => timeLeft.at(Math.min(stepsStarted(), timeLeft.length - 1)) ?? 0;
  return { reading, decoding, timeLeftMs };
};

describe("processImage within its deadline", () => {
  test("should set sharp's timeout before each copy, in whole seconds rounded down, at least 1", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
    const { timeLeftMs } = deadlineBySteps([9_999, 5_500, 2_000, 400]);
    const timeout = vi.spyOn(SHARP_PROTOTYPE, "timeout");

    expect(await processImage({ original, declaredType: ImageType.Jpeg, usedBytesOthers: 0, timeLeftMs })).toEqual(
      READY_SOFT,
    );
    expect(timeout.mock.calls).toEqual([[{ seconds: 5 }], [{ seconds: 2 }], [{ seconds: 1 }]]);
  });

  test.each([0, -1])("should throw and read nothing when %i ms are left before the metadata", async (left) => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
    const { reading, decoding, timeLeftMs } = deadlineBySteps([left]);

    await expect(
      processImage({ original, declaredType: ImageType.Jpeg, usedBytesOthers: 0, timeLeftMs }),
    ).rejects.toThrow();
    expect(reading).not.toHaveBeenCalled();
    expect(decoding).not.toHaveBeenCalled();
  });

  test("should throw and decode no further copy when no time is left before the second copy", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
    const { decoding, timeLeftMs } = deadlineBySteps([AMPLE_TIME_MS, AMPLE_TIME_MS, 0]);

    await expect(
      processImage({ original, declaredType: ImageType.Jpeg, usedBytesOthers: 0, timeLeftMs }),
    ).rejects.toThrow();
    expect(decoding).toHaveBeenCalledTimes(1);
  });

  test.each([999, 0])(
    "should throw on sharp's error while a copy is made, never answer unreadable, when %i ms are left after it",
    async (left) => {
      const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
      const { decoding, timeLeftMs } = deadlineBySteps([AMPLE_TIME_MS, AMPLE_TIME_MS, left]);
      const timedOut = new Error("timeout: 1s");
      decoding.mockRejectedValueOnce(timedOut);

      await expect(
        processImage({ original, declaredType: ImageType.Jpeg, usedBytesOthers: 0, timeLeftMs }),
      ).rejects.toBe(timedOut);
    },
  );

  test("should answer unreadable for the same sharp error when 1,000 ms are left after it", async () => {
    const original = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
    const { decoding, timeLeftMs } = deadlineBySteps([AMPLE_TIME_MS, AMPLE_TIME_MS, 1_000]);
    decoding.mockRejectedValueOnce(new Error("timeout: 1s"));

    expect(await processImage({ original, declaredType: ImageType.Jpeg, usedBytesOthers: 0, timeLeftMs })).toEqual({
      failure: ImageFailure.Unreadable,
    });
  });
});
