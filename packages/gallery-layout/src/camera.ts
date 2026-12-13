import type { HungArtwork } from "./layout.js";
import type { GalleryTemplate, Point3 } from "./template.js";

// Where the camera is and the point it looks at.
export type Pose = { position: Point3; target: Point3 };

// tan of half the room's vertical field of view: at distance d the view is 2 × d × this high.
export const halfFovTangent = (template: GalleryTemplate): number =>
  Math.tan((template.camera.verticalFovDegrees * Math.PI) / 360);

// How far one may go from `start` along `direction` (one coordinate of each) before leaving [lowest, highest].
const reachAlong = ({
  start,
  direction,
  lowest,
  highest,
}: {
  start: number;
  direction: number;
  lowest: number;
  highest: number;
}): number => {
  if (direction === 0) return Number.POSITIVE_INFINITY;
  return Math.max((lowest - start) / direction, (highest - start) / direction);
};

// Spec 006 FR-007: from the nearest distance at which the whole artwork takes at most `fill` of the view in both
// directions, on the line along its facing direction; never nearer than `wallMargin` to a wall, the artwork's own
// wall included, and never beyond the open front.
export const artworkPose = (template: GalleryTemplate, hung: HungArtwork, aspect: number): Pose => {
  const { fill, wallMargin } = template.camera;
  const { width, depth } = template.room;
  const { center, normal } = hung;
  const tangent = halfFovTangent(template);
  const wanted = Math.max(wallMargin, hung.height / 2 / (fill * tangent), hung.width / 2 / (fill * tangent * aspect));
  const distance = Math.min(
    wanted,
    reachAlong({
      start: center.x,
      direction: normal.x,
      lowest: wallMargin - width / 2,
      highest: width / 2 - wallMargin,
    }),
    reachAlong({ start: center.z, direction: normal.z, lowest: wallMargin - depth / 2, highest: depth / 2 }),
  );
  return {
    position: {
      x: center.x + normal.x * distance,
      y: center.y + normal.y * distance,
      z: center.z + normal.z * distance,
    },
    target: center,
  };
};

// Spec 006 FR-008: on the room's middle line, outside the open front, from the nearest distance at which the whole
// front opening is in the view, looking at the middle of the back wall.
export const overviewPose = (template: GalleryTemplate, aspect: number): Pose => {
  const { width, depth, height } = template.room;
  const tangent = halfFovTangent(template);
  const distance = Math.max(height / 2 / tangent, width / 2 / (tangent * aspect));
  return {
    position: { x: 0, y: height / 2, z: depth / 2 + distance },
    target: { x: 0, y: height / 2, z: -depth / 2 },
  };
};
