import {
  findTemplate,
  type GalleryTemplate,
  hangArtworks,
  type HungArtwork,
  type Placement,
  type Slot,
} from "../../packages/gallery-layout/src/index.js";

// The room with the given id and version, for tests that need it to exist.
export function roomOf(id: string, version: number): GalleryTemplate {
  const template = findTemplate(id, version);
  if (template === undefined) throw new Error(`The room ${id}@${version} is missing`);
  return template;
}

// The room minimal@1, for tests that need it to exist.
export const minimal = (): GalleryTemplate => roomOf("minimal", 1);

// The realistic room dark@1, for tests that need it to exist.
export const dark = (): GalleryTemplate => roomOf("dark", 1);

// The slot of a room with the given id, for tests that need it to exist.
export function slotOf(template: GalleryTemplate, slotId: string): Slot {
  const slot = template.slots.find((candidate) => candidate.id === slotId);
  if (slot === undefined) throw new Error(`The room has no slot ${slotId}`);
  return slot;
}

// The artworks hung by a list of placements, for tests that need the list to be accepted.
export function hung(template: GalleryTemplate, placements: readonly Placement[]): HungArtwork[] {
  const result = hangArtworks(template, placements);
  if (!result.ok) throw new Error(`Refused: ${result.fault} for ${result.artworkId}`);
  return result.artworks;
}

// The one artwork hung by a single placement, for tests that need it to be accepted.
export function hungOne(template: GalleryTemplate, placement: Placement): HungArtwork {
  const [artwork] = hung(template, [placement]);
  if (artwork === undefined) throw new Error(`Nothing was hung in ${placement.slotId}`);
  return artwork;
}
