import sharp, { type Exif, type FormatEnum } from "sharp";

import { ImageType } from "../packages/contracts/src/index.js";

// Test images for spec 011, built in memory with sharp: one colour, so they are small and quick to make. The accepted
// types, and two the server must refuse.

/** The media types the helper writes: the three a creator may upload, and two more the server must refuse. */
export type TestImageType = ImageType | "image/gif" | "image/tiff";

/** The colour of every image, and of the first frame of an animated one. */
export const IMAGE_COLOUR = { r: 200, g: 30, b: 30 };

/** The colour of the second frame of an animated image. */
const SECOND_FRAME_COLOUR = { r: 30, g: 30, b: 200 };

/** How opaque a transparent image is. */
const HALF_OPAQUE = 0.5;

const FORMATS = {
  [ImageType.Jpeg]: "jpeg",
  [ImageType.Png]: "png",
  [ImageType.Webp]: "webp",
  "image/gif": "gif",
  "image/tiff": "tiff",
} as const satisfies Record<TestImageType, keyof FormatEnum>;

/** The colour spaces an original can be stored in that the copies must not keep. */
type StoredColourSpace = "cmyk" | "rgb16";

type ImageSpecification = {
  type: TestImageType;
  /** The stored pixels, before the orientation tag turns them. */
  width: number;
  height: number;
  /** The EXIF orientation tag, 1 to 8. */
  orientation?: number;
  colourSpace?: StoredColourSpace;
  /** Half see-through, with an alpha channel. */
  isTransparent?: boolean;
  /** Two frames of `width` × `height`, the first in `IMAGE_COLOUR`. */
  isAnimated?: boolean;
  exif?: Exif;
};

const frameOf = ({ width, height, colour }: { width: number; height: number; colour: typeof IMAGE_COLOUR }) =>
  sharp({ create: { width, height, channels: 3, background: colour } });

const picturesOf = async ({ width, height, isTransparent, isAnimated }: ImageSpecification) => {
  if (isTransparent) {
    return sharp({ create: { width, height, channels: 4, background: { ...IMAGE_COLOUR, alpha: HALF_OPAQUE } } });
  }
  if (!isAnimated) return frameOf({ width, height, colour: IMAGE_COLOUR });
  const frames = await Promise.all(
    [IMAGE_COLOUR, SECOND_FRAME_COLOUR].map((colour) => frameOf({ width, height, colour }).png().toBuffer()),
  );
  return sharp(frames, { join: { animated: true } });
};

/** An image file of the given type and size, with what else the test asks for. */
export const imageOf = async (specification: ImageSpecification) => {
  const { type, orientation, colourSpace, exif } = specification;
  const pictures = await picturesOf(specification);
  const turned = orientation === undefined ? pictures : pictures.withMetadata({ orientation });
  const coloured = colourSpace === undefined ? turned : turned.toColourspace(colourSpace);
  const tagged = exif === undefined ? coloured : coloured.withExif(exif);
  return tagged.toFormat(FORMATS[type]).toBuffer();
};

/** An SVG drawing of the given size. */
export const svgOf = ({ width, height }: { width: number; height: number }) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="red"/></svg>`,
  );

/** The marker that starts a baseline JPEG's frame header, where its height and then its width are written. */
const START_OF_FRAME = [0xff, 0xc0];
const HEIGHT_OFFSET = 5;
const WIDTH_OFFSET = 7;

/**
 * A small JPEG whose header says it is `width` × `height`: reading the header gives that size, decoding it fails. For a
 * size too large to build in a test.
 */
export const jpegClaiming = async ({ width, height }: { width: number; height: number }) => {
  const jpeg = Buffer.from(await imageOf({ type: ImageType.Jpeg, width: 64, height: 48 }));
  const frameStart = jpeg.indexOf(Buffer.from(START_OF_FRAME));
  if (frameStart < 0) throw new Error("The JPEG has no baseline frame header.");
  jpeg.writeUInt16BE(height, frameStart + HEIGHT_OFFSET);
  jpeg.writeUInt16BE(width, frameStart + WIDTH_OFFSET);
  return jpeg;
};
