import type { GalleryTemplate } from "../template.js";

const SLOT_SIZE = { maxWidth: 2.4, maxHeight: 1.8 } as const;

// Spec 006 FR-001: 12 m × 8 m × 4 m, open at the front, five places at 1.6 m.
export const MINIMAL_1: GalleryTemplate = {
  id: "minimal",
  version: 1,
  room: { width: 12, depth: 8, height: 4 },
  surfaces: { wall: "#e9e5de", floor: "#9a8470", ceiling: "#f4f2ee" },
  light: { sky: "#fffbf2", ground: "#8c7f70", intensity: 2 },
  camera: { verticalFovDegrees: 50, fill: 0.7, wallMargin: 0.5 },
  slots: [
    { id: "left-1", center: { x: -6, y: 1.6, z: 0 }, normal: { x: 1, y: 0, z: 0 }, ...SLOT_SIZE },
    { id: "back-1", center: { x: -4, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
    { id: "back-2", center: { x: 0, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
    { id: "back-3", center: { x: 4, y: 1.6, z: -4 }, normal: { x: 0, y: 0, z: 1 }, ...SLOT_SIZE },
    { id: "right-1", center: { x: 6, y: 1.6, z: 0 }, normal: { x: -1, y: 0, z: 0 }, ...SLOT_SIZE },
  ],
};
