import type { GalleryTemplate, Slot, Spotlight } from "../template.js";

// The surfaces' base colours, which the lightmaps multiply: one value each, for `surfaces` and the realistic look.
const COLOURS = { wall: "#2b2a2e", floor: "#3a3836", ceiling: "#1e1d20" } as const;

const SLOT_SIZE = { maxWidth: 2.2, maxHeight: 1.7 } as const;

// The spotlights hang from the ceiling, this far into the room from the wall they light, and this high.
const SPOTLIGHT_REACH = 1.2;
const SPOTLIGHT_HEIGHT = 4.1;

const SLOTS: readonly Slot[] = [
  { id: "left-1", center: { x: -7, y: 1.6, z: 1.5 }, normal: { x: 1, y: 0, z: 0 }, ...SLOT_SIZE },
  { id: "left-2", center: { x: -7, y: 1.6, z: -1.5 }, normal: { x: 1, y: 0, z: 0 }, ...SLOT_SIZE },
  { id: "back-1", center: { x: -4.5, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
  { id: "back-2", center: { x: 0, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
  { id: "back-3", center: { x: 4.5, y: 1.6, z: -4.5 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
  { id: "right-1", center: { x: 7, y: 1.6, z: -1.5 }, normal: { x: -1, y: 0, z: 0 }, ...SLOT_SIZE },
  { id: "right-2", center: { x: 7, y: 1.6, z: 1.5 }, normal: { x: -1, y: 0, z: 0 }, ...SLOT_SIZE },
];

// A spotlight on the ceiling in front of a slot, aimed at the slot's centre.
const spotlightOf = ({ id, center, normal }: Slot): Spotlight => ({
  slotId: id,
  position: {
    x: center.x + normal.x * SPOTLIGHT_REACH,
    y: SPOTLIGHT_HEIGHT,
    z: center.z + normal.z * SPOTLIGHT_REACH,
  },
  target: center,
  coneDegrees: 32,
  softness: 0.35,
  brightness: 1,
});

// Spec 007b FR-001: 14 m × 9 m × 4.2 m, open at the front, seven places at 1.6 m, dark walls lit by a spotlight per
// place. Frozen (FR-002, T008): tests write out every value, the views and each file's fingerprint; a change to any
// of them becomes dark@2.
export const DARK_1: GalleryTemplate = {
  id: "dark",
  version: 1,
  room: { width: 14, depth: 9, height: 4.2 },
  surfaces: COLOURS,
  light: { sky: "#d8d4cc", ground: "#2a2826", intensity: 0.6 },
  camera: { verticalFovDegrees: 50, fill: 0.7, wallMargin: 0.5 },
  slots: SLOTS,
  realism: {
    surfaces: {
      wall: { colour: COLOURS.wall, roughness: 0.9, metalness: 0 },
      floor: { colour: COLOURS.floor, roughness: 0.35, metalness: 0 },
      ceiling: { colour: COLOURS.ceiling, roughness: 0.95, metalness: 0 },
    },
    spotlights: SLOTS.map(spotlightOf),
    roomBrightness: 0.12,
    edgeDarkening: { width: 0.6, strength: 0.45 },
    environmentIntensity: 0.05,
    frame: { border: 0.05, depth: 0.04, colour: "#1a1816", shadow: { spread: 0.08, drop: 0.05, strength: 0.7 } },
    reflection: { strength: 0.25 },
    glow: { strength: 0.6, radius: 0.4, threshold: 0.85 },
  },
};
