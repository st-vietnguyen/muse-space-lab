import { DARK_1 } from "./templates/dark-1.js";
import { MINIMAL_1 } from "./templates/minimal-1.js";

// Metres. x runs from left to right as seen from the overview, y up from the floor, z towards the Visitor:
// the back wall is at z = −depth / 2, the open front at z = +depth / 2.
export type Point3 = { x: number; y: number; z: number };

export type Slot = { id: string; center: Point3; normal: Point3; maxWidth: number; maxHeight: number };

// A surface of a realistic room: its base colour, which its lightmap multiplies, and its material.
export type SurfaceLook = { colour: string; roughness: number; metalness: number };

// A spotlight above a slot, aimed at the slot's centre. coneDegrees: the cone's full angle; softness: the share of
// the cone's edge that fades out, 0–1.
export type Spotlight = {
  slotId: string;
  position: Point3;
  target: Point3;
  coneDegrees: number;
  softness: number;
  brightness: number;
};

// The look of a realistic room (spec 007b). Brightness from the room's light is kept apart from colour: the
// lightmaps made from these numbers hold brightness only, the colour is the surface's (FR-008).
export type RealisticLook = {
  surfaces: { wall: SurfaceLook; floor: SurfaceLook; ceiling: SurfaceLook };
  // One per slot, in slot order.
  spotlights: readonly Spotlight[];
  // The dim light of the room in the lightmaps, 0–1.
  roomBrightness: number;
  // Where two surfaces meet: how far the darkening reaches, in metres, and how dark it gets, 0–1.
  edgeDarkening: { width: number; strength: number };
  environmentIntensity: number;
  // Metres; the shadow's strength 0–1.
  frame: { border: number; depth: number; colour: string; shadow: { spread: number; drop: number; strength: number } };
  // The floor's reflection, 0–1.
  reflection: { strength: number };
  glow: { strength: number; radius: number; threshold: number };
};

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
  // Only a realistic room has one; minimal@1 has none (spec 007b FR-003).
  realism?: RealisticLook;
};

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

// A room's data never changes once released (CLAUDE.md §3 rule 9); a change is a new version.
const TEMPLATES: readonly GalleryTemplate[] = Object.freeze([MINIMAL_1, DARK_1].map(deepFreeze));

export const findTemplate = (id: string, version: number): GalleryTemplate | undefined =>
  TEMPLATES.find((template) => template.id === id && template.version === version);
