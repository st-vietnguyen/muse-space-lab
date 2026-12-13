import type { HungArtwork, Point3, Pose } from "../../packages/gallery-layout/src/index.js";

// Where a point appears in a camera's view: x from −1 (left edge) to 1 (right edge), y from −1 (bottom) to 1 (top).
export type ViewPoint = { x: number; y: number; isInFront: boolean };

// A point seen by a camera at a pose, with a vertical field of view and a view of width ÷ height `aspect`.
export type Projection = { point: Point3; pose: Pose; verticalFovDegrees: number; aspect: number };

const WORLD_UP: Point3 = { x: 0, y: 1, z: 0 };

// The step from `origin` to `point`.
export function difference(point: Point3, origin: Point3): Point3 {
  return { x: point.x - origin.x, y: point.y - origin.y, z: point.z - origin.z };
}

export function dot(first: Point3, second: Point3): number {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

function cross(first: Point3, second: Point3): Point3 {
  return {
    x: first.y * second.z - first.z * second.y,
    y: first.z * second.x - first.x * second.z,
    z: first.x * second.y - first.y * second.x,
  };
}

export function normalised(vector: Point3): Point3 {
  const length = Math.sqrt(dot(vector, vector));
  return { x: vector.x / length, y: vector.y / length, z: vector.z / length };
}

// A perspective camera at the pose's position looking at its target, with the world's up (0, 1, 0) as its up
// (the same projection as a Three.js perspective camera). Tests of the 3D view scale the result to the canvas's box.
export function projectPoint({ point, pose, verticalFovDegrees, aspect }: Projection): ViewPoint {
  const forward = normalised(difference(pose.target, pose.position));
  const right = normalised(cross(forward, WORLD_UP));
  const up = cross(right, forward);
  const offset = difference(point, pose.position);
  const depth = dot(offset, forward);
  const focal = 1 / Math.tan((verticalFovDegrees * Math.PI) / 360);
  return {
    x: (dot(offset, right) * focal) / (aspect * depth),
    y: (dot(offset, up) * focal) / depth,
    isInFront: depth > 0,
  };
}

// The four corners of a hung artwork: it lies flat on its wall, its width along the wall and its height upright.
export function artworkCorners({ center, normal, width, height }: HungArtwork): Point3[] {
  const along = normalised(cross(WORLD_UP, normal));
  return [-1, 1].flatMap((side) =>
    [-1, 1].map((upright) => ({
      x: center.x + (along.x * side * width) / 2,
      y: center.y + (upright * height) / 2,
      z: center.z + (along.z * side * width) / 2,
    })),
  );
}

/** A point on screen, in CSS pixels. */
export type ScreenPoint = { x: number; y: number };
/** A box on screen: its left and top edge and its size, in CSS pixels (the shape of Playwright's `boundingBox`). */
export type ScreenBox = { x: number; y: number; width: number; height: number };
/** The box a hung artwork takes on the screen. */
export type ScreenRect = { left: number; right: number; top: number; bottom: number };
/** A camera at a pose with a vertical field of view, its view drawn into a box on screen. */
export type ScreenView = { box: ScreenBox; pose: Pose; verticalFovDegrees: number };

/** Where a point of the room shows on screen: the projection scaled to the view's box. */
export function projectToScreen({ box, pose, verticalFovDegrees }: ScreenView, point: Point3): ScreenPoint {
  const { x, y, isInFront } = projectPoint({ point, pose, verticalFovDegrees, aspect: box.width / box.height });
  if (!isInFront) throw new Error("The point is behind the camera");
  return { x: box.x + ((x + 1) / 2) * box.width, y: box.y + ((1 - y) / 2) * box.height };
}

/** The box around a hung artwork's four corners on screen. */
export function projectedArtworkRect(view: ScreenView, artwork: HungArtwork): ScreenRect {
  const corners = artworkCorners(artwork).map((corner) => projectToScreen(view, corner));
  const cornerXs = corners.map(({ x }) => x);
  const cornerYs = corners.map(({ y }) => y);
  return {
    left: Math.min(...cornerXs),
    right: Math.max(...cornerXs),
    top: Math.min(...cornerYs),
    bottom: Math.max(...cornerYs),
  };
}
