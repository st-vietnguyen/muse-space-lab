import { findTemplate, type GalleryTemplate, type Slot } from "../../packages/gallery-layout/src/index.js";

// The room minimal@1, for tests that need it to exist.
export function minimal(): GalleryTemplate {
  const template = findTemplate("minimal", 1);
  if (template === undefined) throw new Error("The room minimal@1 is missing");
  return template;
}

// The slot of a room with the given id, for tests that need it to exist.
export function slotOf(template: GalleryTemplate, slotId: string): Slot {
  const slot = template.slots.find((candidate) => candidate.id === slotId);
  if (slot === undefined) throw new Error(`The room has no slot ${slotId}`);
  return slot;
}
