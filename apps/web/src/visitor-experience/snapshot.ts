import type { Snapshot } from "@musespace/contracts";
import type { GalleryArtwork } from "@musespace/gallery-engine";
import { findTemplate, type GalleryTemplate, hangArtworks, type Placement } from "@musespace/gallery-layout";
import { EffectType, parseStory, type Story, type StoryError } from "@musespace/story-schema";
import { z } from "zod";

import { SnapshotReason } from "../enums/index.js";

// Spec 004 FR-004, FR-005: nothing from a snapshot is used before it passes this check.
export type SnapshotResult =
  | { ok: true; snapshot: Snapshot<Story> }
  | { ok: false; reason: Exclude<SnapshotReason, SnapshotReason.InvalidStory> }
  | { ok: false; reason: SnapshotReason.InvalidStory; storyErrors: StoryError[] };

type GalleryScene = { template: GalleryTemplate; artworks: GalleryArtwork[] };

// A snapshot file exists only when the answer is OK and declared as JSON (a static host answers a missing file with its page).
export function isSnapshotAnswer(ok: boolean, contentType: string | null): boolean {
  return ok && typeof contentType === "string" && /^application\/json\s*(?:;|$)/i.test(contentType);
}

// HLD §9.2: the gallery variant's long edge is at most 2048 px.
const GALLERY_IMAGE_EDGE_MAX = 2048;
const galleryImageEdge = z.int().positive().max(GALLERY_IMAGE_EDGE_MAX);

const snapshotSchema = z.strictObject({
  snapshotVersion: z.literal(1),
  exhibition: z.strictObject({ title: z.string(), lang: z.string() }),
  template: z.strictObject({ id: z.string(), version: z.int().positive() }),
  artworks: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      slotId: z.string(),
      image: z.strictObject({ url: z.string(), width: z.int().positive(), height: z.int().positive() }),
      galleryImage: z.strictObject({ url: z.string(), width: galleryImageEdge, height: galleryImageEdge }),
      story: z.unknown().optional(),
    }),
  ),
  assets: z.record(z.string(), z.strictObject({ url: z.string() })),
});

// The URL parser drops leading spaces, tabs and newlines and ignores letter case, as a browser does.
function isAllowedAddress(url: string, pageUrl: string): boolean {
  try {
    const { protocol } = new URL(url, pageUrl);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function assetIds(story: Story): string[] {
  const ids: string[] = [];
  if (story.narration) ids.push(story.narration.assetId);
  for (const { effect } of story.scenes) if (effect.type === EffectType.MemoryReveal) ids.push(effect.params.assetId);
  return ids;
}

// Spec 006 FR-011, FR-013: each artwork hangs in its slot by its gallery image.
export function placementsOf(
  artworks: Pick<Snapshot["artworks"][number], "id" | "slotId" | "galleryImage">[],
): Placement[] {
  return artworks.map(({ id, slotId, galleryImage }) => ({ artworkId: id, slotId, image: galleryImage }));
}

// Spec 006 FR-013: the snapshot's room with its artworks hung by their gallery images; `null` for a room or a layout
// that the check of the snapshot would have refused.
export function sceneOf({ template: { id, version }, artworks }: Snapshot): GalleryScene | null {
  const template = findTemplate(id, version);
  if (template === undefined) return null;
  const hung = hangArtworks(template, placementsOf(artworks));
  if (!hung.ok) return null;
  return {
    template,
    // `hangArtworks` gives one hung artwork per placement, in the list's order, so `artworks[index]` exists.
    artworks: hung.artworks.map((artwork, index) => ({ ...artwork, imageUrl: artworks[index]!.galleryImage.url })),
  };
}

export function readSnapshot(input: unknown, pageUrl: string): SnapshotResult {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return { ok: false, reason: SnapshotReason.NotObject };
  if ((input as { snapshotVersion?: unknown }).snapshotVersion !== 1) {
    return { ok: false, reason: SnapshotReason.Version };
  }
  const shape = snapshotSchema.safeParse(input);
  if (!shape.success) {
    return {
      ok: false,
      reason:
        shape.error.issues[0]?.code === "unrecognized_keys" ? SnapshotReason.UnknownField : SnapshotReason.InvalidField,
    };
  }
  const raw = shape.data;
  // The page finds the artwork to play by its id, so two artworks with one id would play the first one's story.
  if (new Set(raw.artworks.map((art) => art.id)).size !== raw.artworks.length) {
    return { ok: false, reason: SnapshotReason.InvalidField };
  }
  // Spec 006 FR-011: the room must exist, and the artworks must hang in it, one per slot.
  const template = findTemplate(raw.template.id, raw.template.version);
  if (template === undefined) return { ok: false, reason: SnapshotReason.UnknownTemplate };
  if (!hangArtworks(template, placementsOf(raw.artworks)).ok) return { ok: false, reason: SnapshotReason.BadLayout };
  const artworks: Snapshot<Story>["artworks"] = [];
  for (const art of raw.artworks) {
    const { story: rawStory, ...rest } = art;
    if (rawStory === undefined) {
      artworks.push(rest);
      continue;
    }
    const parsed = parseStory(rawStory);
    if (!parsed.ok) {
      return { ok: false, reason: SnapshotReason.InvalidStory, storyErrors: parsed.errors };
    }
    for (const id of assetIds(parsed.story)) {
      // "__proto__" is never an asset: it would reach the object's prototype instead of a stored entry.
      if (id === "__proto__" || !Object.hasOwn(raw.assets, id)) {
        return { ok: false, reason: SnapshotReason.MissingAsset };
      }
    }
    artworks.push({ ...rest, story: parsed.story });
  }
  const urls = [
    ...raw.artworks.flatMap((art) => [art.image.url, art.galleryImage.url]),
    ...Object.values(raw.assets).map((a) => a.url),
  ];
  if (!urls.every((url) => isAllowedAddress(url, pageUrl))) return { ok: false, reason: SnapshotReason.BadAddress };
  return {
    ok: true,
    snapshot: { snapshotVersion: 1, exhibition: raw.exhibition, template: raw.template, artworks, assets: raw.assets },
  };
}
