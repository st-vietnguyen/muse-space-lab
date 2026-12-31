import { describe, expect, test } from "vitest";

// The module by its file: the package's index also loads Three.js, which does not run in Node.
import {
  endRun,
  type FrameWatch,
  newFrameWatch,
  watchFrames,
} from "../../packages/gallery-engine/src/frame-rate-watch.js";

// Spec 007b T004, FR-017, FR-018 (plan.md "The frame-rate watch"): the watch takes each drawn frame with its time and
// whether it is the first of a run (the frame before it was not drawn for a move under way). The time up to a first
// frame is not counted, however long; every other interval is. `framesPerSecond` is the frames over the last second of
// counted time (an interval that ends in it counts as one frame); `isSlow` turns true once the counted time reaches
// 3 000 ms and the frames over the last 3 000 ms of it are fewer than 55 per second, and then stays true.
// API (decided by the tests): `newFrameWatch()` gives a watch with no frame; `watchFrames(watch, { now, isFirstOfRun })`
// gives the next watch, and leaves the one it is given unchanged.

type Frame = { now: number; isFirstOfRun: boolean };
type Run = { startsAt: number; framesPerSecond: number; durationMs: number };

const FRAME_RATE_TOLERANCE = 1;

/** The frames of one run: the first at `startsAt`, then one every 1 000 / `framesPerSecond` ms up to `durationMs`. */
const runOf = ({ startsAt, framesPerSecond, durationMs }: Run): Frame[] => {
  const count = Math.round((durationMs * framesPerSecond) / 1000);
  return Array.from({ length: count + 1 }, (_, index) => ({
    now: startsAt + (index * 1000) / framesPerSecond,
    isFirstOfRun: index === 0,
  }));
};

/** The frames of a run that goes on from the last frame of `frames`, with no rest, at another rate. */
const goOn = (frames: readonly Frame[], framesPerSecond: number, durationMs: number): Frame[] => {
  const last = frames.at(-1);
  if (last === undefined) throw new Error("No frame to go on from");
  return [...frames, ...runOf({ startsAt: last.now, framesPerSecond, durationMs }).slice(1)];
};

/** Every watch state after each frame, from `watch`. */
const statesFrom = (watch: FrameWatch, frames: readonly Frame[]): FrameWatch[] =>
  frames.reduce<FrameWatch[]>((states, frame) => [...states, watchFrames(states.at(-1) ?? watch, frame)], []);

/** Every watch state after each frame, from a new watch. */
const statesAfter = (frames: readonly Frame[]): FrameWatch[] => statesFrom(newFrameWatch(), frames);

/** The frames of a run that the camera rig goes on feeding as one run: none of them is the first of a run. */
const asSameRun = (frames: readonly Frame[]): Frame[] => frames.map(({ now }) => ({ now, isFirstOfRun: false }));

const lastStateAfter = (frames: readonly Frame[]): FrameWatch => {
  const last = statesAfter(frames).at(-1);
  if (last === undefined) throw new Error("No frame was watched");
  return last;
};

describe("framesPerSecond", () => {
  test.each([60, 8])("should be %i over a steady %i frames per second", (framesPerSecond) => {
    const watch = lastStateAfter(runOf({ startsAt: 0, framesPerSecond, durationMs: 2000 }));

    expect(Math.abs(watch.framesPerSecond - framesPerSecond)).toBeLessThanOrEqual(FRAME_RATE_TOLERANCE);
  });

  test("should not count the time up to the first frame of a run: two runs at 60 with a 2 s rest give 60", () => {
    const frames = [
      ...runOf({ startsAt: 0, framesPerSecond: 60, durationMs: 1000 }),
      ...runOf({ startsAt: 3000, framesPerSecond: 60, durationMs: 500 }),
    ];

    expect(Math.abs(lastStateAfter(frames).framesPerSecond - 60)).toBeLessThanOrEqual(FRAME_RATE_TOLERANCE);
  });

  test("should count a frame at the same time as the one before once", () => {
    const frames = runOf({ startsAt: 0, framesPerSecond: 50, durationMs: 1200 }).flatMap((frame) => [
      frame,
      { now: frame.now, isFirstOfRun: false },
    ]);

    expect(Math.abs(lastStateAfter(frames).framesPerSecond - 50)).toBeLessThanOrEqual(FRAME_RATE_TOLERANCE);
  });

  test("should leave the watch it is given unchanged", () => {
    const [first, second] = runOf({ startsAt: 0, framesPerSecond: 8, durationMs: 3000 });
    if (first === undefined || second === undefined) throw new Error("The run has fewer than two frames");
    const watch = watchFrames(newFrameWatch(), first);
    const before = structuredClone(watch);

    watchFrames(watch, second);

    expect(watch).toEqual(before);
  });
});

describe("isSlow", () => {
  test("should stay false over 5 s at 60 frames per second", () => {
    const states = statesAfter(runOf({ startsAt: 0, framesPerSecond: 60, durationMs: 5000 }));

    expect(states.filter(({ isSlow }) => isSlow)).toHaveLength(0);
  });

  test("should turn true at 3 s of counted time at 40 frames per second, not before", () => {
    const frames = runOf({ startsAt: 0, framesPerSecond: 40, durationMs: 4000 });
    const states = statesAfter(frames);

    expect(frames[states.findIndex(({ isSlow }) => isSlow)]?.now).toBe(3000);
  });

  test("should turn true after 3 s at 8 frames per second", () => {
    expect(lastStateAfter(runOf({ startsAt: 0, framesPerSecond: 8, durationMs: 3000 })).isSlow).toBe(true);
  });

  test("should turn true only during the third of three runs of 1.2 s at 40 frames per second with rests between", () => {
    const runs = [0, 3200, 6400].map((startsAt) => runOf({ startsAt, framesPerSecond: 40, durationMs: 1200 }));
    const states = statesAfter(runs.flat());
    const [firstRun = [], secondRun = []] = runs;
    const firstSlowAt = runs.flat()[states.findIndex(({ isSlow }) => isSlow)]?.now;

    expect(states.slice(0, firstRun.length + secondRun.length).some(({ isSlow }) => isSlow)).toBe(false);
    // The third run's counted time starts at 2 400 ms, so 3 000 ms of counted time is 600 ms into it.
    expect(firstSlowAt).toBe(6400 + 600);
  });

  test("should stay false over a mean of 56 frames per second in 3 s, with one second at 48", () => {
    const atSixty = runOf({ startsAt: 0, framesPerSecond: 60, durationMs: 1000 });
    const frames = goOn(goOn(goOn(atSixty, 48, 1000), 60, 1000), 60, 500);
    const states = statesAfter(frames);

    expect(frames.at(-1)?.now).toBeGreaterThan(3000);
    expect(states.filter(({ isSlow }) => isSlow)).toHaveLength(0);
  });

  test("should stay true once true, over 5 s at 60 frames per second after", () => {
    const frames = goOn(runOf({ startsAt: 0, framesPerSecond: 8, durationMs: 3000 }), 60, 5000);
    const states = statesAfter(frames);
    const firstSlow = states.findIndex(({ isSlow }) => isSlow);

    expect(firstSlow).toBeGreaterThan(-1);
    expect(states.slice(firstSlow).every(({ isSlow }) => isSlow)).toBe(true);
    expect(states.at(-1)?.framesPerSecond).toBeGreaterThan(55);
  });

  test("should count a frame at the same time as the one before once: 50 frames per second, each fed twice, is slow", () => {
    const frames = runOf({ startsAt: 0, framesPerSecond: 50, durationMs: 3000 }).flatMap((frame) => [
      frame,
      { now: frame.now, isFirstOfRun: false },
    ]);

    expect(lastStateAfter(frames).isSlow).toBe(true);
  });
});

// Spec 007b, review of the whole branch (edge case "The page is hidden…", FR-017): `endRun(watch)` gives the watch with
// its run ended from outside the drawing (the page was hidden, the room did one-off work), so the time up to the next
// frame is not counted, even when that frame is fed as one that goes on the run; what was counted before stays.
describe("endRun", () => {
  test("should not count the time up to the next frame: 60 per second for 2.5 s, ended, a 3 s gap and 1 s more at 60 is never slow and reads 60", () => {
    const before = runOf({ startsAt: 0, framesPerSecond: 60, durationMs: 2500 });
    const after = asSameRun(runOf({ startsAt: 5500, framesPerSecond: 60, durationMs: 1000 }));

    const states = statesFrom(endRun(lastStateAfter(before)), after);

    expect(states.filter(({ isSlow }) => isSlow)).toHaveLength(0);
    expect(Math.abs((states.at(-1)?.framesPerSecond ?? 0) - 60)).toBeLessThanOrEqual(FRAME_RATE_TOLERANCE);
  });

  test("should keep what was counted before: 40 per second for 2 s, ended, then 40 per second after a 3 s gap turns slow at 3 s of counted time", () => {
    const before = runOf({ startsAt: 0, framesPerSecond: 40, durationMs: 2000 });
    const after = asSameRun(runOf({ startsAt: 5000, framesPerSecond: 40, durationMs: 2000 }));

    const states = statesFrom(endRun(lastStateAfter(before)), after);

    // 2 000 ms were counted before the gap, so 3 000 ms of counted time is 1 000 ms after the first frame after it.
    expect(after[states.findIndex(({ isSlow }) => isSlow)]?.now).toBe(6000);
  });
});
