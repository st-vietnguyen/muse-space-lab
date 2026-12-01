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

const isRefusal = (outcome: HungArtwork | LayoutRefusal): outcome is LayoutRefusal => "fault" in outcome;

const isAboveZero = (size: number): boolean => Number.isFinite(size) && size > 0;

// Spec 006 FR-004–FR-006: one placement, checked against the room and the placements before it.
const hangOne = (
  template: GalleryTemplate,
  earlier: readonly Placement[],
  { artworkId, slotId, image }: Placement,
): HungArtwork | LayoutRefusal => {
  const slot = template.slots.find((candidate) => candidate.id === slotId);
  if (slot === undefined) return { fault: LayoutFault.UnknownSlot, artworkId };
  if (earlier.some((other) => other.slotId === slotId)) return { fault: LayoutFault.SlotTaken, artworkId };
  if (earlier.some((other) => other.artworkId === artworkId)) return { fault: LayoutFault.ArtworkTwice, artworkId };
  if (!isAboveZero(image.width) || !isAboveZero(image.height)) return { fault: LayoutFault.ImageSize, artworkId };
  // The largest size that keeps the image's proportions and fits the slot in both directions.
  const scale = Math.min(slot.maxWidth / image.width, slot.maxHeight / image.height);
  return {
    artworkId,
    slotId,
    width: image.width * scale,
    height: image.height * scale,
    center: slot.center,
    normal: slot.normal,
  };
};

// Hangs every placement, in the list's order, or refuses the whole list with its first fault.
export const hangArtworks = (
  template: GalleryTemplate,
  placements: readonly Placement[],
): { ok: true; artworks: HungArtwork[] } | ({ ok: false } & LayoutRefusal) => {
  const outcomes = placements.map((placement, index) => hangOne(template, placements.slice(0, index), placement));
  const refusal = outcomes.find(isRefusal);
  if (refusal !== undefined) return { ok: false, ...refusal };
  return { ok: true, artworks: outcomes.filter((outcome): outcome is HungArtwork => !isRefusal(outcome)) };
};
