import { describe, expect, test } from "vitest";

import { archivalAssetIds } from "../../packages/story-schema/src/story.js";
import { readStory } from "./read-story.js";
import { narration, reveal, story, transcript } from "./sample-story.js";

// Spec 005 T002: the ids of a story's archival images, shared by the player and the snapshot check.

const [focusScene] = story.scenes;

function memoryScene(id: string, assetId: string) {
  return { id, durationMs: 10_000, effect: { type: "memory-reveal", params: { assetId, placement: "beside" } } };
}

describe("archivalAssetIds", () => {
  test("should give the asset ids of two Memory Reveal scenes in scene order, and nothing for the other effects", () => {
    const input = readStory({
      schemaVersion: 1,
      scenes: [
        focusScene,
        memoryScene("later-photo", "zebra-photo"),
        { id: "reveal", durationMs: 10_000, effect: reveal },
        memoryScene("earlier-photo", "apple-letter"),
      ],
    });

    expect(archivalAssetIds(input)).toEqual(["zebra-photo", "apple-letter"]);
  });

  test("should give an asset used by two Memory Reveal scenes once, at its first scene", () => {
    const input = readStory({
      schemaVersion: 1,
      scenes: [memoryScene("first", "letter"), memoryScene("second", "photo"), memoryScene("third", "letter")],
    });

    expect(archivalAssetIds(input)).toEqual(["letter", "photo"]);
  });

  test("should give an empty list for a narrated story without a Memory Reveal, leaving out the narration's asset", () => {
    const input = readStory({
      schemaVersion: 1,
      narration,
      transcript,
      scenes: [focusScene, { id: "reveal", durationMs: 50_000, effect: reveal }],
    });

    expect(archivalAssetIds(input)).toEqual([]);
  });
});
