import type { GalleryTemplate, Point3, RealisticLook, Spotlight } from "../../packages/gallery-layout/src/index.js";
import { RoomPlane } from "./enums/index.js";
import type { Field } from "./noise.js";
import { smoothStep } from "./smooth-step.js";

// The brightness-only lightmaps of a realistic room (spec 007b FR-005, FR-008): per texel of each wall, the floor and
// the ceiling, the room's dim light and each spotlight's cone, darkened where two surfaces meet. The surfaces' colours
// are not read: the lightmap holds brightness only and the material holds the colour.
// A texel lies where a Three.js plane facing into the room shows it: row 0 at the plane's top (v = 1), column 0 at its
// left (u = 0). A wall's top is at the ceiling and its left is the left as seen from inside; the floor's top is at the
// back wall; the ceiling's top is at the open front.

type LightmapRequest = { template: GalleryTemplate; plane: RoomPlane; width: number; height: number };

// A plane: the corner of its first texel's edge, the way along a row and the way down a column (each as long as the
// plane), and the direction it faces, into the room.
type PlaneShape = { corner: Point3; across: Point3; down: Point3; facing: Point3 };

const PLANE_SHAPES = {
  [RoomPlane.LeftWall]: ({ width, depth, height }) => ({
    corner: { x: -width / 2, y: height, z: depth / 2 },
    across: { x: 0, y: 0, z: -depth },
    down: { x: 0, y: -height, z: 0 },
    facing: { x: 1, y: 0, z: 0 },
  }),
  [RoomPlane.BackWall]: ({ width, depth, height }) => ({
    corner: { x: -width / 2, y: height, z: -depth / 2 },
    across: { x: width, y: 0, z: 0 },
    down: { x: 0, y: -height, z: 0 },
    facing: { x: 0, y: 0, z: 1 },
  }),
  [RoomPlane.RightWall]: ({ width, depth, height }) => ({
    corner: { x: width / 2, y: height, z: -depth / 2 },
    across: { x: 0, y: 0, z: depth },
    down: { x: 0, y: -height, z: 0 },
    facing: { x: -1, y: 0, z: 0 },
  }),
  [RoomPlane.Floor]: ({ width, depth }) => ({
    corner: { x: -width / 2, y: 0, z: -depth / 2 },
    across: { x: width, y: 0, z: 0 },
    down: { x: 0, y: 0, z: depth },
    facing: { x: 0, y: 1, z: 0 },
  }),
  [RoomPlane.Ceiling]: ({ width, depth, height }) => ({
    corner: { x: -width / 2, y: height, z: depth / 2 },
    across: { x: width, y: 0, z: 0 },
    down: { x: 0, y: 0, z: -depth },
    facing: { x: 0, y: -1, z: 0 },
  }),
} as const satisfies Record<RoomPlane, (room: GalleryTemplate["room"]) => PlaneShape>;

// How far a point is from each plane of the room; the open front has none.
const DISTANCES_TO = {
  [RoomPlane.LeftWall]: ({ width }, { x }) => x + width / 2,
  [RoomPlane.BackWall]: ({ depth }, { z }) => z + depth / 2,
  [RoomPlane.RightWall]: ({ width }, { x }) => width / 2 - x,
  [RoomPlane.Floor]: (_, { y }) => y,
  [RoomPlane.Ceiling]: ({ height }, { y }) => height - y,
} as const satisfies Record<RoomPlane, (room: GalleryTemplate["room"], point: Point3) => number>;

const plus = (first: Point3, second: Point3, times = 1): Point3 => ({
  x: first.x + second.x * times,
  y: first.y + second.y * times,
  z: first.z + second.z * times,
});

const dot = (first: Point3, second: Point3) => first.x * second.x + first.y * second.y + first.z * second.z;

const lengthOf = (vector: Point3) => Math.hypot(vector.x, vector.y, vector.z);

const lookOf = (template: GalleryTemplate): RealisticLook => {
  if (template.realism === undefined) throw new Error(`The room ${template.id}@${template.version} is not realistic`);
  return template.realism;
};

/** A lightmap's size in texels for a plane: its longer side `longestSide`, the other in the plane's proportion. */
export const lightmapSizeOf = ({
  template,
  plane,
  longestSide,
}: Omit<LightmapRequest, "width" | "height"> & { longestSide: number }) => {
  const { across, down } = PLANE_SHAPES[plane](template.room);
  const texelsPerMetre = longestSide / Math.max(lengthOf(across), lengthOf(down));
  return {
    width: Math.round(lengthOf(across) * texelsPerMetre),
    height: Math.round(lengthOf(down) * texelsPerMetre),
  };
};

/** The point in the room at the centre of a texel of a plane's lightmap. */
export const pointOfTexel = ({
  template,
  plane,
  width,
  height,
  column,
  row,
}: LightmapRequest & { column: number; row: number }) => {
  const { corner, across, down } = PLANE_SHAPES[plane](template.room);
  return plus(plus(corner, across, (column + 0.5) / width), down, (row + 0.5) / height);
};

// The light a spotlight casts on a point of a surface facing `facing`: full inside its cone, fading out over the
// cone's soft edge, falling off with the square of the distance (as bright as `brightness` at its target's distance)
// and with the angle at which it meets the surface.
const spotlightAt = (
  { position, target, coneDegrees, softness, brightness }: Spotlight,
  point: Point3,
  facing: Point3,
) => {
  const toLight = plus(position, point, -1);
  const distance = lengthOf(toLight);
  const axis = plus(target, position, -1);
  const targetDistance = lengthOf(axis);
  const cosine = -dot(toLight, axis) / (distance * targetDistance);
  const halfCone = (coneDegrees / 2) * (Math.PI / 180);
  const inCone = smoothStep(Math.cos(halfCone), Math.cos(halfCone * (1 - softness)), cosine);
  // A light behind the plane gives it nothing, rather than taking light away.
  const facingLight = Math.max(0, dot(toLight, facing) / distance);
  return (brightness * inCone * facingLight * targetDistance ** 2) / distance ** 2;
};

// The share of light kept near the lines where this plane meets another: less the nearer the line.
const edgeShareAt = ({ template, plane, point }: { template: GalleryTemplate; plane: RoomPlane; point: Point3 }) => {
  const { width, strength } = lookOf(template).edgeDarkening;
  const nearest = Math.min(
    ...Object.values(RoomPlane)
      .filter((other) => other !== plane)
      .map((other) => DISTANCES_TO[other](template.room, point)),
  );
  return 1 - strength * (1 - smoothStep(0, width, nearest));
};

/** The brightness of each texel of a plane, from 0 to 1, row by row. */
export const lightmapOf = ({ template, plane, width, height }: LightmapRequest): Field => {
  const { roomBrightness, spotlights } = lookOf(template);
  const { facing } = PLANE_SHAPES[plane](template.room);
  const values = Float32Array.from({ length: width * height }, (_, index) => {
    const point = pointOfTexel({
      template,
      plane,
      width,
      height,
      column: index % width,
      row: Math.floor(index / width),
    });
    const light = spotlights.reduce((sum, spotlight) => sum + spotlightAt(spotlight, point, facing), roomBrightness);
    return Math.min(1, light * edgeShareAt({ template, plane, point }));
  });
  return { width, height, values };
};
