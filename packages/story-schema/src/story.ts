import { z } from "zod";

import { EffectType, RevealPlacement, StoryRule } from "./enums/index.js";
import { migrate } from "./migrate.js";

export * from "./enums/index.js";

// Story format, version 1 (spec 002, plan "Format"). Every object is strict: unknown fields are rejected (FR-010).

// x + (1 - x) can round above 1 in floating point.
const EDGE_TOLERANCE = 1e-9;

const region = z
  .strictObject({
    x: z.number().min(0),
    y: z.number().min(0),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .refine((r) => r.x + r.width <= 1 + EDGE_TOLERANCE && r.y + r.height <= 1 + EDGE_TOLERANCE, {
    message: "Focus region must stay inside the image",
    when: (payload) => payload.issues.length === 0, // one bad field gives one error, not two
  });

const effect = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal(EffectType.CinematicFocus), params: z.strictObject({ region }) }),
  z.strictObject({
    type: z.literal(EffectType.MemoryReveal),
    params: z.strictObject({ assetId: z.string().min(1), placement: z.enum(RevealPlacement) }),
  }),
  z.strictObject({ type: z.literal(EffectType.FinalReveal), params: z.strictObject({}) }),
]);

const scene = z.strictObject({
  id: z.string().min(1),
  durationMs: z.int().positive(),
  caption: z.string().min(1).optional(),
  effect,
});

const storySchema = z.strictObject({
  schemaVersion: z.literal(1),
  narration: z
    .strictObject({ assetId: z.string().min(1), startAtMs: z.int().min(0), durationMs: z.int().positive() })
    .optional(),
  transcript: z.string().regex(/\S/, "Transcript must not be blank").optional(),
  scenes: z.array(scene).min(1).max(12),
});

export type Story = z.infer<typeof storySchema>;
export type Scene = Story["scenes"][number];
export type Effect = Scene["effect"];

const MAX_STORY_MS = 5 * 60_000;

export type StoryError = { rule: StoryRule; path: string; scene?: { index: number; id?: string }; message: string };

// Upgrades the story to the current format, then validates it. Input that is not an object is left to the schema.
export function parseStory(input: unknown): { ok: true; story: Story } | { ok: false; errors: StoryError[] } {
  const upgraded =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? migrate(input as Record<string, unknown>)
      : { ok: true as const, story: input };
  if (!upgraded.ok) return upgraded;
  const result = storySchema.safeParse(upgraded.story);
  const errors = result.success
    ? crossFieldErrors(result.data)
    : result.error.issues.map((issue) => ({ rule: ruleOf(issue), path: issue.path, message: issue.message }));
  if (errors.length === 0 && result.success) return { ok: true, story: result.data };
  return { ok: false, errors: errors.map((error) => toStoryError(error, upgraded.story)) };
}

type RawError = { rule: StoryRule; path: PropertyKey[]; message: string };

// Rules across fields (FR-003, FR-006, FR-007, FR-009), run only once every field is valid.
function crossFieldErrors(story: Story): RawError[] {
  const errors: RawError[] = [];
  const seen = new Set<string>();
  story.scenes.forEach(({ id }, index) => {
    if (seen.has(id))
      errors.push({ rule: StoryRule.SceneId, path: ["scenes", index, "id"], message: "Scene id is repeated" });
    seen.add(id);
  });
  const total = totalDurationMs(story);
  if (total > MAX_STORY_MS)
    errors.push({
      rule: StoryRule.StoryLength,
      path: ["scenes"],
      message: `Story lasts ${total} ms, more than ${MAX_STORY_MS} ms`,
    });
  const { narration } = story;
  if (narration && narration.startAtMs + narration.durationMs > total)
    errors.push({ rule: StoryRule.Narration, path: ["narration"], message: "Narration ends after the story" });
  if (narration && story.transcript === undefined)
    errors.push({
      rule: StoryRule.Transcript,
      path: ["transcript"],
      message: "A story with narration needs a transcript",
    });
  return errors;
}

// The rule of an issue in one of these fields of a story, or of a scene. A Map, so a path key is never looked up
// on an object's prototype.
const STORY_FIELD_RULES = new Map<PropertyKey | undefined, StoryRule>([
  // migrate checks the version first; Zod reads it again, so a version that changes between reads ends here.
  ["schemaVersion", StoryRule.SchemaVersion],
  ["narration", StoryRule.Narration],
  ["transcript", StoryRule.Transcript],
]);
const SCENE_FIELD_RULES = new Map<PropertyKey | undefined, StoryRule>([
  ["id", StoryRule.SceneId],
  ["durationMs", StoryRule.SceneDuration],
]);

// The rule follows from where Zod found the issue (plan "Error rules").
function ruleOf(issue: z.core.$ZodIssue): StoryRule {
  const [top, , field, sub, param] = issue.path;
  const storyFieldRule = STORY_FIELD_RULES.get(top);
  if (storyFieldRule) return storyFieldRule;
  if (top !== "scenes") return StoryRule.Format;
  if (issue.path.length === 1)
    return issue.code === "too_small" || issue.code === "too_big" ? StoryRule.SceneCount : StoryRule.Format;
  const sceneFieldRule = SCENE_FIELD_RULES.get(field);
  if (sceneFieldRule) return sceneFieldRule;
  if (field !== "effect") return StoryRule.Format;
  if (sub === undefined || sub === "type")
    return issue.code === "unrecognized_keys" ? StoryRule.Format : StoryRule.EffectUnknown;
  return param === "region" ? StoryRule.FocusRegion : StoryRule.EffectParams;
}

function toStoryError({ rule, path, message }: RawError, input: unknown): StoryError {
  const error: StoryError = { rule, path: formatPath(path), message };
  const [top, index] = path;
  if (top === "scenes" && typeof index === "number") {
    // Check the type again on this second read: a getter may return something else the second time.
    const scenes: unknown = (input as { scenes?: unknown }).scenes;
    const scene: unknown = Array.isArray(scenes) ? scenes[index] : undefined;
    const id = typeof scene === "object" && scene !== null ? (scene as { id?: unknown }).id : undefined;
    error.scene = typeof id === "string" ? { index, id } : { index };
  }
  return error;
}

function formatPath(path: PropertyKey[]): string {
  return path.map((key, i) => (typeof key === "number" ? `[${key}]` : `${i === 0 ? "" : "."}${String(key)}`)).join("");
}

// FR-008: start times and total are computed from durations, never stored.
type Timed = { scenes: readonly { durationMs: number }[] };

export function sceneStartsMs(story: Timed): number[] {
  let start = 0;
  return story.scenes.map(({ durationMs }) => {
    const at = start;
    start += durationMs;
    return at;
  });
}

export function totalDurationMs(story: Timed): number {
  return story.scenes.reduce((sum, { durationMs }) => sum + durationMs, 0);
}

// The assets of the story's archival images: each Memory Reveal asset once, in scene order; not the narration's.
export function archivalAssetIds(story: Story): string[] {
  const ids = story.scenes.flatMap(({ effect }) =>
    effect.type === EffectType.MemoryReveal ? [effect.params.assetId] : [],
  );
  return [...new Set(ids)];
}
