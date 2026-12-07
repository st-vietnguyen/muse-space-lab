import { describe, expect, test } from "vitest";

import {
  createStoryCanvas,
  type ReducedFrame,
  reducedFrameAt,
  sceneEndViews,
} from "../../packages/story-runtime/src/index.js";
import type { Story } from "../../packages/story-schema/src/story.js";
import reference from "../fixtures/stories/the-chair-by-the-window.json" with { type: "json" };
import { readStory } from "../story-schema/read-story.js";
import { singleScene } from "./stories.js";

// Spec 005 FR-019 to FR-022, SC-004: the Reduced Motion picture is a pure function of the story and the time.
// The reference story: Cinematic Focus 0–15 000 ms, Memory Reveal (beside) 15 000–40 000 ms,
// Final Reveal 40 000–65 000 ms. Each scene after the first starts with a fade of 1 000 ms,
// or half the scene when it is shorter than 2 000 ms. Expected values are worked out by hand from the stories.
const referenceStory: Story = readStory(reference);

const WHOLE = { x: 0, y: 0, width: 1, height: 1 };
const REFERENCE_REGION = { x: 0.38, y: 0.42, width: 0.3, height: 0.4 };
const REGION_A = { x: 0.4, y: 0.35, width: 0.3, height: 0.4 };
const REGION_B = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };

const FOCUS_A = { type: "cinematic-focus", params: { region: REGION_A } };
const FOCUS_B = { type: "cinematic-focus", params: { region: REGION_B } };
const REVEAL = { type: "final-reveal", params: {} };
const MEMORY_ONE_OVER = { type: "memory-reveal", params: { assetId: "photo-one", placement: "over" } };
const MEMORY_TWO_BESIDE = { type: "memory-reveal", params: { assetId: "photo-two", placement: "beside" } };

const CAPTION_1 = "Morning light on the chair by the window.";
const CAPTION_2 = "She read her letters here every morning.";
const CAPTION_3 = "The whole room, and the empty chair.";

// The three still pictures of the reference story.
const STILL_FOCUS = { view: REFERENCE_REGION, overlay: null };
const STILL_MEMORY = {
  view: REFERENCE_REGION,
  overlay: { assetId: "reference-archival-photo", placement: "beside", opacity: 1 },
};
const STILL_REVEAL = { view: WHOLE, overlay: null };

describe("sceneEndViews", () => {
  test("should give the region, the region again and the whole artwork for the reference story", () => {
    expect(sceneEndViews(referenceStory)).toEqual([REFERENCE_REGION, REFERENCE_REGION, WHOLE]);
  });

  test("should give the view each scene ends on in a story of every effect, a Memory Reveal holding the view before it", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "a", durationMs: 10_000, effect: FOCUS_A },
        { id: "b", durationMs: 10_000, effect: MEMORY_ONE_OVER },
        { id: "c", durationMs: 10_000, effect: FOCUS_B },
        { id: "d", durationMs: 10_000, effect: REVEAL },
        { id: "e", durationMs: 10_000, effect: MEMORY_TWO_BESIDE },
      ],
    });
    expect(sceneEndViews(story)).toEqual([REGION_A, REGION_A, REGION_B, WHOLE, WHOLE]);
  });

  test("should give the whole artwork for a Memory Reveal as the first scene", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "m", durationMs: 10_000, effect: MEMORY_ONE_OVER },
        { id: "f", durationMs: 10_000, effect: FOCUS_A },
      ],
    });
    expect(sceneEndViews(story)).toEqual([WHOLE, REGION_A]);
  });

  test("should give one view for a story of one scene", () => {
    expect(sceneEndViews(singleScene)).toEqual([WHOLE]);
  });

  test("should equal the moving picture's view at the end of each scene, value for value", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "m", durationMs: 4_000, effect: MEMORY_ONE_OVER },
        { id: "a", durationMs: 10_000, effect: FOCUS_A },
        { id: "b", durationMs: 6_000, effect: MEMORY_TWO_BESIDE },
        { id: "c", durationMs: 8_000, effect: FOCUS_B },
        { id: "d", durationMs: 12_000, effect: REVEAL },
      ],
    });
    const ends = [4_000, 14_000, 20_000, 28_000, 40_000];
    const canvas = createStoryCanvas(story);
    expect(sceneEndViews(story)).toEqual(ends.map((timeMs) => canvas.frameAt(timeMs).view));
    const referenceCanvas = createStoryCanvas(referenceStory);
    expect(sceneEndViews(referenceStory)).toEqual(
      [15_000, 40_000, 65_000].map((timeMs) => referenceCanvas.frameAt(timeMs).view),
    );
  });
});

describe("reducedFrameAt in the first scene (Cinematic Focus, 0 to 15 000 ms)", () => {
  test.each([0, 1, 7_000, 14_999])("should show the region still, without fade, at %s ms", (timeMs) => {
    expect(reducedFrameAt(referenceStory, timeMs)).toEqual({
      still: STILL_FOCUS,
      previous: null,
      mix: 1,
      caption: CAPTION_1,
    });
  });
});

describe("reducedFrameAt in the second scene (Memory Reveal beside, 15 000 to 40 000 ms)", () => {
  test("should start the fade at the boundary: the first scene's still underneath and mix 0", () => {
    expect(reducedFrameAt(referenceStory, 15_000)).toEqual({
      still: STILL_MEMORY,
      previous: STILL_FOCUS,
      mix: 0,
      caption: CAPTION_2,
    });
  });

  test("should be halfway through the fade at 15 500 ms", () => {
    expect(reducedFrameAt(referenceStory, 15_500)).toEqual({
      still: STILL_MEMORY,
      previous: STILL_FOCUS,
      mix: 0.5,
      caption: CAPTION_2,
    });
  });

  test("should be nearly through the fade at 15 999 ms, the first scene's still still underneath", () => {
    const frame = reducedFrameAt(referenceStory, 15_999);
    expect(frame.previous).toEqual(STILL_FOCUS);
    expect(frame.mix).toBeCloseTo(0.999, 9);
  });

  test.each([16_000, 20_000, 27_500, 39_000, 39_999])(
    "should show the region with the archival image fully shown, alone, at %s ms",
    (timeMs) => {
      expect(reducedFrameAt(referenceStory, timeMs)).toEqual({
        still: STILL_MEMORY,
        previous: null,
        mix: 1,
        caption: CAPTION_2,
      });
    },
  );
});

describe("reducedFrameAt in the third scene (Final Reveal, 40 000 to 65 000 ms)", () => {
  test("should fade from the Memory Reveal's still, archival image included, at 40 000 ms", () => {
    expect(reducedFrameAt(referenceStory, 40_000)).toEqual({
      still: STILL_REVEAL,
      previous: STILL_MEMORY,
      mix: 0,
      caption: CAPTION_3,
    });
  });

  test("should have mix 0.25 at 40 250 ms", () => {
    expect(reducedFrameAt(referenceStory, 40_250)).toEqual({
      still: STILL_REVEAL,
      previous: STILL_MEMORY,
      mix: 0.25,
      caption: CAPTION_3,
    });
  });

  test.each([41_000, 52_500, 64_999, 65_000])("should show the whole artwork alone at %s ms", (timeMs) => {
    expect(reducedFrameAt(referenceStory, timeMs)).toEqual({
      still: STILL_REVEAL,
      previous: null,
      mix: 1,
      caption: CAPTION_3,
    });
  });
});

describe("reducedFrameAt fade length", () => {
  // Starts: a 0, b 10 000 (1 200 ms), c 11 200 (2 000 ms), d 13 200 (1 999 ms), e 15 199 (1 ms); end 15 200.
  const story = readStory({
    schemaVersion: 1,
    scenes: [
      { id: "a", durationMs: 10_000, effect: FOCUS_A },
      { id: "b", durationMs: 1_200, effect: REVEAL },
      { id: "c", durationMs: 2_000, effect: FOCUS_B },
      { id: "d", durationMs: 1_999, effect: REVEAL },
      { id: "e", durationMs: 1, effect: FOCUS_A },
    ],
  });
  const stillA = { view: REGION_A, overlay: null };
  const stillB = { view: REGION_B, overlay: null };
  const stillWhole = { view: WHOLE, overlay: null };

  test("should fade over 600 ms in a scene of 1 200 ms: mix 0.5 at 300 ms, alone from 600 ms", () => {
    expect(reducedFrameAt(story, 10_300)).toEqual({ still: stillWhole, previous: stillA, mix: 0.5, caption: null });
    const lastOfFade = reducedFrameAt(story, 10_599);
    expect(lastOfFade.previous).toEqual(stillA);
    expect(lastOfFade.mix).toBeCloseTo(599 / 600, 9);
    expect(reducedFrameAt(story, 10_600)).toEqual({ still: stillWhole, previous: null, mix: 1, caption: null });
  });

  test("should fade over 1 000 ms in a scene of 2 000 ms: mix 0.5 at 500 ms, alone from 1 000 ms", () => {
    expect(reducedFrameAt(story, 11_700)).toEqual({ still: stillB, previous: stillWhole, mix: 0.5, caption: null });
    expect(reducedFrameAt(story, 12_199).previous).toEqual(stillWhole);
    expect(reducedFrameAt(story, 12_200)).toEqual({ still: stillB, previous: null, mix: 1, caption: null });
  });

  test("should fade over 999.5 ms in a scene of 1 999 ms", () => {
    const nearEnd = reducedFrameAt(story, 14_199);
    expect(nearEnd.previous).toEqual(stillB);
    expect(nearEnd.mix).toBeCloseTo(999 / 999.5, 9);
    expect(reducedFrameAt(story, 14_199.5)).toEqual({ still: stillWhole, previous: null, mix: 1, caption: null });
  });

  test("should fade over half a millisecond in a scene of 1 ms, and end the story on its still alone", () => {
    expect(reducedFrameAt(story, 15_199)).toEqual({ still: stillA, previous: stillWhole, mix: 0, caption: null });
    expect(reducedFrameAt(story, 15_199.25)).toEqual({ still: stillA, previous: stillWhole, mix: 0.5, caption: null });
    expect(reducedFrameAt(story, 15_199.5)).toEqual({ still: stillA, previous: null, mix: 1, caption: null });
    expect(reducedFrameAt(story, 15_200)).toEqual({ still: stillA, previous: null, mix: 1, caption: null });
  });
});

describe("reducedFrameAt scenes in a row", () => {
  test("should show a Memory Reveal as the first scene on the whole artwork with its image from time 0, without fade", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "m", durationMs: 10_000, effect: MEMORY_ONE_OVER },
        { id: "f", durationMs: 10_000, effect: FOCUS_A },
      ],
    });
    const memoryStill = { view: WHOLE, overlay: { assetId: "photo-one", placement: "over", opacity: 1 } };
    for (const timeMs of [0, 500, 5_000, 9_999]) {
      expect(reducedFrameAt(story, timeMs)).toEqual({ still: memoryStill, previous: null, mix: 1, caption: null });
    }
    expect(reducedFrameAt(story, 10_000)).toEqual({
      still: { view: REGION_A, overlay: null },
      previous: memoryStill,
      mix: 0,
      caption: null,
    });
  });

  test("should fade from the first region to the second in two Cinematic Focus scenes in a row", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "a", durationMs: 10_000, effect: FOCUS_A },
        { id: "b", durationMs: 10_000, effect: FOCUS_B },
      ],
    });
    expect(reducedFrameAt(story, 9_999)).toEqual({
      still: { view: REGION_A, overlay: null },
      previous: null,
      mix: 1,
      caption: null,
    });
    expect(reducedFrameAt(story, 10_500)).toEqual({
      still: { view: REGION_B, overlay: null },
      previous: { view: REGION_A, overlay: null },
      mix: 0.5,
      caption: null,
    });
  });

  test("should show both archival images during the fade of two Memory Reveals in a row, then the second alone", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "a", durationMs: 10_000, effect: FOCUS_A },
        { id: "m1", durationMs: 10_000, effect: MEMORY_ONE_OVER },
        { id: "m2", durationMs: 10_000, effect: MEMORY_TWO_BESIDE },
      ],
    });
    const firstStill = { view: REGION_A, overlay: { assetId: "photo-one", placement: "over", opacity: 1 } };
    const secondStill = { view: REGION_A, overlay: { assetId: "photo-two", placement: "beside", opacity: 1 } };
    expect(reducedFrameAt(story, 20_000)).toEqual({ still: secondStill, previous: firstStill, mix: 0, caption: null });
    expect(reducedFrameAt(story, 20_500)).toEqual({
      still: secondStill,
      previous: firstStill,
      mix: 0.5,
      caption: null,
    });
    expect(reducedFrameAt(story, 21_000)).toEqual({ still: secondStill, previous: null, mix: 1, caption: null });
    expect(reducedFrameAt(story, 29_999)).toEqual({ still: secondStill, previous: null, mix: 1, caption: null });
  });

  test("should show a story of one scene as its still alone from start to end", () => {
    for (const timeMs of [0, 500, 5_000, 10_000]) {
      expect(reducedFrameAt(singleScene, timeMs)).toEqual({
        still: { view: WHOLE, overlay: null },
        previous: null,
        mix: 1,
        caption: null,
      });
    }
  });
});

describe("reducedFrameAt captions", () => {
  const story = readStory({
    schemaVersion: 1,
    scenes: [
      { id: "a", durationMs: 10_000, caption: "One", effect: FOCUS_A },
      { id: "b", durationMs: 10_000, effect: MEMORY_ONE_OVER },
      { id: "c", durationMs: 10_000, caption: "Three", effect: REVEAL },
    ],
  });

  test.each([
    [0, "One"],
    [9_999, "One"],
    [10_000, null],
    [10_500, null],
    [15_000, null],
    [20_000, "Three"],
    [20_500, "Three"],
    [30_000, "Three"],
  ])("should give at %s ms the caption of the scene the time is in, also during its fade: %s", (timeMs, caption) => {
    expect(reducedFrameAt(story, timeMs).caption).toBe(caption);
  });
});

describe("reducedFrameAt outside the story", () => {
  test.each([-1, -500, -Infinity])("should give the frame at 0 for %s ms", (timeMs) => {
    expect(reducedFrameAt(referenceStory, timeMs)).toEqual({
      still: STILL_FOCUS,
      previous: null,
      mix: 1,
      caption: CAPTION_1,
    });
  });

  test.each([65_001, 70_000, Infinity])("should give the frame at the end for %s ms, without previous", (timeMs) => {
    expect(reducedFrameAt(referenceStory, timeMs)).toEqual({
      still: STILL_REVEAL,
      previous: null,
      mix: 1,
      caption: CAPTION_3,
    });
  });

  test("should limit a time below 0 in a story whose first scene is short: no fade before the start", () => {
    const story = readStory({
      schemaVersion: 1,
      scenes: [
        { id: "a", durationMs: 500, effect: FOCUS_A },
        { id: "b", durationMs: 500, effect: FOCUS_B },
      ],
    });
    expect(reducedFrameAt(story, -100)).toEqual({
      still: { view: REGION_A, overlay: null },
      previous: null,
      mix: 1,
      caption: null,
    });
  });
});

describe("reducedFrameAt seek equals playback (SC-004)", () => {
  // Every scene, both boundaries, the start, middle and end of both fades, and the story's end.
  const TIMES = [
    0, 7_000, 14_999, 15_000, 15_500, 15_999, 16_000, 27_500, 39_999, 40_000, 40_500, 41_000, 52_500, 65_000,
  ];

  function framesAt(order: number[]): Map<number, ReducedFrame> {
    return new Map(order.map((timeMs) => [timeMs, reducedFrameAt(referenceStory, timeMs)]));
  }

  test("should give the frame that playing reaches, frame by frame from 0, after a seek in falling and shuffled order", () => {
    // Playing: one reading per millisecond from 0 to the end; the frames at the tested times are kept.
    const played = new Map<number, ReducedFrame>();
    Array.from({ length: 65_001 }, (_, timeMs) => timeMs).forEach((timeMs) => {
      const frame = reducedFrameAt(referenceStory, timeMs);
      if (TIMES.includes(timeMs)) played.set(timeMs, frame);
    });
    const falling = framesAt([...TIMES].reverse());
    const shuffled = framesAt([
      40_500, 15_999, 65_000, 0, 27_500, 15_000, 41_000, 7_000, 39_999, 16_000, 52_500, 14_999, 40_000, 15_500,
    ]);
    expect(played.size).toBe(14);
    TIMES.forEach((timeMs) => {
      expect(falling.get(timeMs)).toEqual(played.get(timeMs));
      expect(shuffled.get(timeMs)).toEqual(played.get(timeMs));
    });
  });
});

describe("reducedFrameAt result", () => {
  test("should return a new object each time: changing a frame changes neither the next frame nor the story", () => {
    const storyBefore = structuredClone(referenceStory);
    const inFade = reducedFrameAt(referenceStory, 15_500);
    expect(reducedFrameAt(referenceStory, 15_500)).not.toBe(inFade);
    inFade.still.view.x = 99;
    inFade.previous!.view.width = -5;
    inFade.still.overlay!.opacity = 7;
    inFade.mix = 3;
    inFade.caption = "changed";
    const whole = reducedFrameAt(referenceStory, 50_000);
    whole.still.view.height = 42;

    expect(referenceStory).toEqual(storyBefore);
    expect(reducedFrameAt(referenceStory, 15_500)).toEqual({
      still: STILL_MEMORY,
      previous: STILL_FOCUS,
      mix: 0.5,
      caption: CAPTION_2,
    });
    expect(reducedFrameAt(referenceStory, 50_000).still.view).toEqual(WHOLE);
    expect(reducedFrameAt(referenceStory, 5_000).still.view).toEqual(REFERENCE_REGION);
  });
});
