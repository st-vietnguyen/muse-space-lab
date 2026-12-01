import type { HungArtwork } from "./layout.js";
import type { GalleryTemplate } from "./template.js";

// Spec 006 FR-009: the artworks' ids in the order of their slots in the room.
export const visitOrder = (template: GalleryTemplate, artworks: readonly HungArtwork[]): string[] =>
  template.slots.flatMap((slot) =>
    artworks.filter((artwork) => artwork.slotId === slot.id).map((artwork) => artwork.artworkId),
  );

// Spec 006 FR-009: the artwork Next (step 1) or Previous (step −1) leads to, in a circle. `null`, or an id not in the
// order, is the overview: Next leads to the first artwork and Previous to the last. An empty order leads nowhere.
export const neighbour = (order: readonly string[], current: string | null, step: 1 | -1): string | null => {
  const index = current === null ? -1 : order.indexOf(current);
  // The overview sits just before the first artwork when stepping forward and just after the last when stepping back.
  const from = index === -1 && step === -1 ? order.length : index;
  // In an empty order the position is NaN, which names no artwork.
  return order[(from + step + order.length) % order.length] ?? null;
};
