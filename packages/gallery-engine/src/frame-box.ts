import { artworkPose, type GalleryTemplate, halfFovTangent, type HungArtwork } from "@musespace/gallery-layout";

/** A rectangle on the page, in CSS pixels: the same shape as `Box` of `story-runtime`. */
export type FrameBox = { left: number; top: number; width: number; height: number };

type FrameInput = { template: GalleryTemplate; artwork: HungArtwork; viewBox: FrameBox };

/**
 * Spec 007 FR-003: the rectangle a hung artwork covers on screen when the camera rests at the pose facing it for the
 * view box's shape. That pose looks at the artwork's centre along its facing direction, so all four corners lie at the
 * same depth and the rectangle is upright and centred in the view box.
 */
export const frameBoxOf = ({ template, artwork, viewBox }: FrameInput): FrameBox => {
  const { position, target } = artworkPose(template, artwork, viewBox.width / viewBox.height);
  const depth = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z);
  // The pixels one metre at that depth covers, across and up alike.
  const pixelsPerMetre = viewBox.height / (2 * depth * halfFovTangent(template));
  const width = artwork.width * pixelsPerMetre;
  const height = artwork.height * pixelsPerMetre;
  return {
    left: viewBox.left + (viewBox.width - width) / 2,
    top: viewBox.top + (viewBox.height - height) / 2,
    width,
    height,
  };
};
