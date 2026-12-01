import { MINIMAL_1 } from "./templates/minimal-1.js";

// Metres. x runs from left to right as seen from the overview, y up from the floor, z towards the Visitor:
// the back wall is at z = −depth / 2, the open front at z = +depth / 2.
export type Point3 = { x: number; y: number; z: number };

export type Slot = { id: string; center: Point3; normal: Point3; maxWidth: number; maxHeight: number };

export type GalleryTemplate = {
  id: string;
  version: number;
  room: { width: number; depth: number; height: number };
  // Colours of the room's surfaces.
  surfaces: { wall: string; floor: string; ceiling: string };
  // One hemisphere light.
  light: { sky: string; ground: string; intensity: number };
  // fill: the share of the view an artwork may take; wallMargin: how near a wall the camera may come.
  camera: { verticalFovDegrees: number; fill: number; wallMargin: number };
  // In visiting order.
  slots: readonly Slot[];
};

const freezeDeep = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
};

// A room's data never changes once released (CLAUDE.md §3 rule 9); a change is a new version.
const TEMPLATES: readonly GalleryTemplate[] = Object.freeze([MINIMAL_1].map(freezeDeep));

export const findTemplate = (id: string, version: number): GalleryTemplate | undefined =>
  TEMPLATES.find((template) => template.id === id && template.version === version);
