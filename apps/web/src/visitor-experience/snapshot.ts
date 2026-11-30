import type { Snapshot } from "@musespace/contracts";
import { parseStory, type Story, type StoryError } from "@musespace/story-schema";
import { z } from "zod";

// Spec 004 FR-004, FR-005: nothing from a snapshot is used before it passes this check.
export type SnapshotReason =
  "not-object" | "version" | "unknown-field" | "invalid-field" | "invalid-story" | "missing-asset" | "bad-address";

export type SnapshotResult =
  | { ok: true; snapshot: Snapshot<Story> }
  | { ok: false; reason: Exclude<SnapshotReason, "invalid-story">; path?: string }
  | { ok: false; reason: "invalid-story"; path?: string; storyErrors: StoryError[] };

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
  for (const { effect } of story.scenes) if (effect.type === "memory-reveal") ids.push(effect.params.assetId);
  return ids;
}

export function readSnapshot(input: unknown, pageUrl: string): SnapshotResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, reason: "not-object" };
  if ((input as { snapshotVersion?: unknown }).snapshotVersion !== 1) {
    return { ok: false, reason: "version", path: "snapshotVersion" };
  }
  const shape = snapshotSchema.safeParse(input);
  if (!shape.success) {
    const issue = shape.error.issues[0];
    return {
      ok: false,
      reason: issue?.code === "unrecognized_keys" ? "unknown-field" : "invalid-field",
      path: issue?.path.join("."),
    };
  }
  const raw = shape.data;
  const artworks: Snapshot<Story>["artworks"] = [];
  for (const [index, art] of raw.artworks.entries()) {
    const { story: rawStory, ...rest } = art;
    if (rawStory === undefined) {
      artworks.push(rest);
      continue;
    }
    const parsed = parseStory(rawStory);
    if (!parsed.ok) {
      return { ok: false, reason: "invalid-story", path: `artworks.${index}.story`, storyErrors: parsed.errors };
    }
    for (const id of assetIds(parsed.story)) {
      // "__proto__" is never an asset: it would reach the object's prototype instead of a stored entry.
      if (id === "__proto__" || !Object.hasOwn(raw.assets, id)) {
        return { ok: false, reason: "missing-asset", path: `artworks.${index}.story` };
      }
    }
    artworks.push({ ...rest, story: parsed.story });
  }
  const urls = [
    ...raw.artworks.map((a, i) => [`artworks.${i}.image.url`, a.image.url] as const),
    ...Object.entries(raw.assets).map(([id, a]) => [`assets.${id}.url`, a.url] as const),
  ];
  for (const [path, url] of urls) {
    if (!isAllowedAddress(url, pageUrl)) return { ok: false, reason: "bad-address", path };
  }
  return { ok: true, snapshot: { snapshotVersion: 1, exhibition: raw.exhibition, artworks, assets: raw.assets } };
}
