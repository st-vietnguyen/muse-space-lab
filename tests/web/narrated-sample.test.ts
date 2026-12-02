import { describe, expect, test } from "vitest";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };
import narratedJson from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import { narratedSampleOf } from "../../apps/web/src/timing-check/narrated-sample.js";
import { readSnapshot } from "../../apps/web/src/visitor-experience/snapshot.js";

// Spec 005 FR-023, FR-028: the timing check runs the story and the narration of the narrated sample's snapshot.

const PAGE_URL = "https://muse.example/timing-check";
const NARRATION_URL = "/snapshots/media/the-chair-by-the-window-narration.mp3";

/** A snapshot file read through the check every snapshot passes, as the loader gives it. */
const checked = (input: unknown) => {
  const result = readSnapshot(input, PAGE_URL);
  if (!result.ok) throw new Error(`the test snapshot is refused: ${result.reason}`);
  return result.snapshot;
};

describe("narratedSampleOf", () => {
  test("should give the narrated sample's story, its narration's start and its sound file", () => {
    const snapshot = checked(narratedJson);

    expect(narratedSampleOf(snapshot)).toEqual({
      story: snapshot.artworks[0]?.story,
      narrationStartMs: 5_000,
      narrationUrl: NARRATION_URL,
    });
  });

  test("should give nothing for a snapshot without an artwork with narration", () => {
    expect(narratedSampleOf(checked(sampleJson))).toBeUndefined();
  });

  test("should give nothing when the narration's asset is missing", () => {
    const snapshot = checked(narratedJson);

    expect(narratedSampleOf({ ...snapshot, assets: {} })).toBeUndefined();
  });

  test("should take the artwork with narration when an artwork without one comes first", () => {
    const narrated = checked(narratedJson);
    const silent = checked(sampleJson);
    const artworks = [...silent.artworks.map((artwork) => ({ ...artwork, id: "silent" })), ...narrated.artworks];

    expect(narratedSampleOf({ ...narrated, artworks })?.narrationUrl).toBe(NARRATION_URL);
  });
});
