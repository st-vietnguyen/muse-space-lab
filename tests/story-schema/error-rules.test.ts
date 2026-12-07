import { describe, expect, test } from "vitest";

import { parseStory, StoryRule } from "../../packages/story-schema/src/story.js";
import { memory, narration, story, transcript } from "./sample-story.js";

// Spec 005 T002: the rule each of these errors names today, pinned before `ruleOf` is rewritten.

const [focusScene, memoryScene, revealScene] = story.scenes;

function errorsOf(input: unknown) {
  const result = parseStory(input);
  return result.ok ? [] : result.errors.map(({ rule, path }) => ({ rule, path }));
}

function withMemoryScene(scene: object) {
  return { ...story, scenes: [focusScene, scene, revealScene] };
}

describe("the rule of an error inside one field", () => {
  test("should name the narration rule for a narration starting at -1 ms", () => {
    const input = { ...story, narration: { ...narration, startAtMs: -1 }, transcript };

    expect(errorsOf(input)).toEqual([{ rule: StoryRule.Narration, path: "narration.startAtMs" }]);
  });

  test("should name the narration rule for a narration without an asset", () => {
    const { startAtMs, durationMs } = narration;
    const input = { ...story, narration: { startAtMs, durationMs }, transcript };

    expect(errorsOf(input)).toEqual([{ rule: StoryRule.Narration, path: "narration.assetId" }]);
  });

  test("should name the format rule for scenes that are an object instead of a list", () => {
    expect(errorsOf({ ...story, scenes: { focus: focusScene } })).toEqual([{ rule: StoryRule.Format, path: "scenes" }]);
  });

  test("should name the scene-id rule for a scene with an empty id", () => {
    expect(errorsOf(withMemoryScene({ ...memoryScene, id: "" }))).toEqual([
      { rule: StoryRule.SceneId, path: "scenes[1].id" },
    ]);
  });

  test("should name the format rule for an effect with a field the format does not define", () => {
    expect(errorsOf(withMemoryScene({ ...memoryScene, effect: { ...memory, speed: 2 } }))).toEqual([
      { rule: StoryRule.Format, path: "scenes[1].effect" },
    ]);
  });

  test("should name the schema-version rule when the version reads 1 for the upgrade and 2 for the format check", () => {
    let reads = 0;
    const input = {
      ...story,
      get schemaVersion() {
        reads += 1;
        return reads === 1 ? 1 : 2;
      },
    };

    expect(errorsOf(input)).toEqual([{ rule: StoryRule.SchemaVersion, path: "schemaVersion" }]);
  });
});
