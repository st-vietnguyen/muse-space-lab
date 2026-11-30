import type { Snapshot } from "@musespace/contracts";
import { effectType, parseStory, type Story, type StoryError } from "@musespace/story-schema";
import { z } from "zod";
import { snapshotReason, type SnapshotReason } from "../enums/index.js";

// Spec 004 FR-004, FR-005: nothing from a snapshot is used before it passes this check.
export type SnapshotResult =
  | { ok: true; snapshot: Snapshot<Story> }
  | { ok: false; reason: Exclude<SnapshotReason, typeof snapshotReason.invalidStory> }
  | { ok: false; reason: typeof snapshotReason.invalidStory; storyErrors: StoryError[] };

// A snapshot file exists only when the answer is OK and declared as JSON (a static host answers a missing file with its page).
export function isSnapshotAnswer(ok: boolean, contentType: string | null): boolean {
  return ok && typeof contentType === "string" && /^application\/json\s*(?:;|$)/i.test(contentType);
}

const snapshotSchema = z.strictObject({
  snapshotVersion: z.literal(1),
  exhibition: z.strictObject({ title: z.string(), lang: z.string() }),
  artworks: z.array(
    z.strictObject({
      id: z.string(),
      title: z.string(),
      image: z.strictObject({ url: z.string(), width: z.int().positive(), height: z.int().positive() }),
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
  for (const { effect } of story.scenes) if (effect.type === effectType.memoryReveal) ids.push(effect.params.assetId);
  return ids;
}

export function readSnapshot(input: unknown, pageUrl: string): SnapshotResult {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    return { ok: false, reason: snapshotReason.notObject };
  if ((input as { snapshotVersion?: unknown }).snapshotVersion !== 1) {
    return { ok: false, reason: snapshotReason.version };
  }
  const shape = snapshotSchema.safeParse(input);
  if (!shape.success) {
    return {
      ok: false,
      reason:
        shape.error.issues[0]?.code === "unrecognized_keys" ? snapshotReason.unknownField : snapshotReason.invalidField,
    };
  }
  const raw = shape.data;
  // The page finds the artwork to play by its id, so two artworks with one id would play the first one's story.
  if (new Set(raw.artworks.map((art) => art.id)).size !== raw.artworks.length) {
    return { ok: false, reason: snapshotReason.invalidField };
  }
  const artworks: Snapshot<Story>["artworks"] = [];
  for (const art of raw.artworks) {
    const { story: rawStory, ...rest } = art;
    if (rawStory === undefined) {
      artworks.push(rest);
      continue;
    }
    const parsed = parseStory(rawStory);
    if (!parsed.ok) {
      return { ok: false, reason: snapshotReason.invalidStory, storyErrors: parsed.errors };
    }
    for (const id of assetIds(parsed.story)) {
      // "__proto__" is never an asset: it would reach the object's prototype instead of a stored entry.
      if (id === "__proto__" || !Object.hasOwn(raw.assets, id)) {
        return { ok: false, reason: snapshotReason.missingAsset };
      }
    }
    artworks.push({ ...rest, story: parsed.story });
  }
  const urls = [...raw.artworks.map((a) => a.image.url), ...Object.values(raw.assets).map((a) => a.url)];
  if (!urls.every((url) => isAllowedAddress(url, pageUrl))) return { ok: false, reason: snapshotReason.badAddress };
  return { ok: true, snapshot: { snapshotVersion: 1, exhibition: raw.exhibition, artworks, assets: raw.assets } };
}
