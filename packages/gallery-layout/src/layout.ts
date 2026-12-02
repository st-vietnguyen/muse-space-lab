import { LayoutFault } from "./enums/index.js";
import type { GalleryTemplate, Point3 } from "./template.js";

// An artwork to hang: the slot it goes in and its image's size in pixels.
export type Placement = { artworkId: string; slotId: string; image: { width: number; height: number } };

// An artwork as it hangs: its size in metres, at its slot's centre and facing the slot's way.
export type HungArtwork = {
  artworkId: string;
  slotId: string;
  width: number;
  height: number;
  center: Point3;
  normal: Point3;
};

type LayoutRefusal = { fault: LayoutFault; artworkId: string };

// The slots and artworks of the placements already hung.
type HungIds = { slotIds: ReadonlySet<string>; artworkIds: ReadonlySet<string> };

const isRefusal = (outcome: HungArtwork | LayoutRefusal): outcome is LayoutRefusal => "fault" in outcome;

const isAboveZero = (size: number): boolean => Number.isFinite(size) && size > 0;

// Spec 006 FR-004–FR-006: one placement, checked against the room and the placements hung before it.
const hangOne = (
  template: GalleryTemplate,
  earlier: HungIds,
  { artworkId, slotId, image }: Placement,
): HungArtwork | LayoutRefusal => {
  const slot = template.slots.find((candidate) => candidate.id === slotId);
  if (slot === undefined) return { fault: LayoutFault.UnknownSlot, artworkId };
  if (earlier.slotIds.has(slotId)) return { fault: LayoutFault.SlotTaken, artworkId };
  if (earlier.artworkIds.has(artworkId)) return { fault: LayoutFault.ArtworkTwice, artworkId };
  if (!isAboveZero(image.width) || !isAboveZero(image.height)) return { fault: LayoutFault.ImageSize, artworkId };
  // The largest size that keeps the image's proportions and fits the slot in both directions. The side that limits
  // can round one step above its limit (1.8 / 50 × 50 = 1.8000000000000003), so each side is held to its limit.
  const scale = Math.min(slot.maxWidth / image.width, slot.maxHeight / image.height);
  return {
    artworkId,
    slotId,
    width: Math.min(image.width * scale, slot.maxWidth),
    height: Math.min(image.height * scale, slot.maxHeight),
    center: slot.center,
    normal: slot.normal,
  };
};

// Hangs every placement, in the list's order, or refuses the whole list with its first fault.
// One walk over the list, which has no upper bound in a snapshot.
export const hangArtworks = (
  template: GalleryTemplate,
  placements: readonly Placement[],
): { ok: true; artworks: HungArtwork[] } | ({ ok: false } & LayoutRefusal) => {
  const slotIds = new Set<string>();
  const artworkIds = new Set<string>();
  const artworks: HungArtwork[] = [];
  for (const placement of placements) {
    const outcome = hangOne(template, { slotIds, artworkIds }, placement);
    if (isRefusal(outcome)) return { ok: false, ...outcome };
    slotIds.add(outcome.slotId);
    artworkIds.add(outcome.artworkId);
    artworks.push(outcome);
  }
  return { ok: true, artworks };
};
