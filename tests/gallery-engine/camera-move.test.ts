import { describe, expect, test } from "vitest";

// The module by its file: the package's index also loads Three.js, which does not run in Node.
import { MOVE_MS, poseDuring } from "../../packages/gallery-engine/src/camera-move.js";
import type { Pose } from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 006 FR-018: during a change of view the camera moves from the pose it has to the goal's pose over 1 200 ms,
// slowly at the start and at the end, continuously, and is exactly at the goal at the end; the pose is a pure
// calculation from the start pose, the goal pose and the time since the move began (AC-13).

// A steady move is at a quarter of the way at 300 ms and at three quarters at 900 ms; a slow start and a slow end are
// short of these by more than this.
const TOLERANCE = 1e-9;
const DIGITS = 12;
const STEPS = 24;
const LARGEST_STEP_SHARE = 0.15;

// From the overview towards an artwork on the left wall: all six coordinates change, some up and some down.
const START: Pose = { position: { x: 0, y: 2, z: 12 }, target: { x: 0, y: 2, z: -4 } };
const GOAL: Pose = { position: { x: -4.5, y: 1.6, z: 3 }, target: { x: -6, y: 1.6, z: 0 } };

// Coordinates one rounding step apart from each other or from the goal: `from + (to − from) × eased` ends at 6 (or
// 5.999999999999998) instead of 5.999999999999999 for these.
const ROUNDING_START: Pose = {
  position: { x: -4, y: 1.6, z: 5.999999999999999 },
  target: { x: -4.5, y: 2, z: 5.999999999999999 },
};
const ROUNDING_GOAL: Pose = {
  position: { x: 5.999999999999999, y: 5.999999999999999, z: 6 },
  target: { x: 5.999999999999999, y: -4, z: 6 },
};

// The six numbers of a pose, position first.
function coordinates({ position, target }: Pose): number[] {
  return [position.x, position.y, position.z, target.x, target.y, target.z];
}

// How far each coordinate of `pose` has come from `from` towards `to`: 0 at the start, 1 at the goal.
function progress(from: Pose, to: Pose, pose: Pose): number[] {
  const goal = coordinates(to);
  const current = coordinates(pose);
  return coordinates(from).map(
    (start, index) => ((current[index] ?? Number.NaN) - start) / ((goal[index] ?? 0) - start),
  );
}

describe("MOVE_MS", () => {
  test("should be 1200 ms", () => {
    expect(MOVE_MS).toBe(1200);
  });
});

describe("poseDuring at the ends of a move", () => {
  test("should give the start pose, value for value, at 0 ms", () => {
    expect(poseDuring(START, GOAL, 0)).toEqual(START);
  });

  test("should give the goal pose, value for value, at MOVE_MS", () => {
    expect(poseDuring(START, GOAL, MOVE_MS)).toEqual(GOAL);
  });

  test("should give the start pose exactly at 0 ms for coordinates one rounding step apart", () => {
    expect(poseDuring(ROUNDING_START, ROUNDING_GOAL, 0)).toEqual(ROUNDING_START);
  });

  test("should give the goal pose exactly at MOVE_MS for coordinates one rounding step apart", () => {
    expect(poseDuring(ROUNDING_START, ROUNDING_GOAL, MOVE_MS)).toEqual(ROUNDING_GOAL);
  });

  test.each([{ elapsedMs: -50 }, { elapsedMs: -1 }])("should give the start pose at $elapsedMs ms", ({ elapsedMs }) => {
    expect(poseDuring(START, GOAL, elapsedMs)).toEqual(START);
  });

  test.each([{ elapsedMs: 1201 }, { elapsedMs: 10_000 }])(
    "should give the goal pose after the end, at $elapsedMs ms",
    ({ elapsedMs }) => {
      expect(poseDuring(START, GOAL, elapsedMs)).toEqual(GOAL);
      expect(poseDuring(ROUNDING_START, ROUNDING_GOAL, elapsedMs)).toEqual(ROUNDING_GOAL);
    },
  );

  test("should give the goal pose for a time that is not a number", () => {
    expect(poseDuring(START, GOAL, Number.NaN)).toEqual(GOAL);
  });
});

describe("poseDuring along the way", () => {
  test("should put every coordinate exactly halfway at 600 ms", () => {
    const halfway = coordinates(START).map((start, index) => (start + (coordinates(GOAL)[index] ?? 0)) / 2);
    expect(coordinates(poseDuring(START, GOAL, 600))).toEqual(halfway);
  });

  test("should move every coordinate less than a steady move would by 300 ms (a slow start)", () => {
    progress(START, GOAL, poseDuring(START, GOAL, 300)).forEach((share) => {
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThan(0.25 - TOLERANCE);
    });
  });

  test("should move every coordinate more than a steady move would by 900 ms (a slow end)", () => {
    progress(START, GOAL, poseDuring(START, GOAL, 900)).forEach((share) => {
      expect(share).toBeGreaterThan(0.75 + TOLERANCE);
      expect(share).toBeLessThan(1);
    });
  });

  test("should mirror the slow start in the slow end", () => {
    const early = progress(START, GOAL, poseDuring(START, GOAL, 300));
    const late = progress(START, GOAL, poseDuring(START, GOAL, 900));
    expect(late.map((share) => 1 - share)).toEqual(early.map((share) => expect.closeTo(share, DIGITS)));
  });

  test("should move every coordinate in one direction only and by at most 15% of the way per step over 24 steps", () => {
    const shares = Array.from({ length: STEPS + 1 }, (_, step) =>
      progress(START, GOAL, poseDuring(START, GOAL, (MOVE_MS * step) / STEPS)),
    );
    shares.slice(1).forEach((current, step) => {
      const previous = shares[step] ?? [];
      current.forEach((share, index) => {
        const change = share - (previous[index] ?? Number.NaN);
        expect(change).toBeGreaterThanOrEqual(0);
        expect(change).toBeLessThanOrEqual(LARGEST_STEP_SHARE);
      });
    });
  });

  test.each([-50, 0, 300, 600, 900, MOVE_MS, 10_000, Number.NaN])(
    "should stay at the pose when start and goal are equal, at %s ms",
    (elapsedMs) => {
      const pose = poseDuring(GOAL, structuredClone(GOAL), elapsedMs);
      expect(coordinates(pose)).toEqual(coordinates(GOAL).map((value) => expect.closeTo(value, DIGITS)));
    },
  );
});

describe("poseDuring when the goal changes during a move", () => {
  test("should start a new move at the pose the camera has at 500 ms of the old one", () => {
    const current = poseDuring(START, GOAL, 500);
    expect(poseDuring(current, START, 0)).toEqual(current);
  });
});

describe("poseDuring and its inputs", () => {
  test.each([-50, 0, 300, 600, MOVE_MS, Number.NaN])(
    "should accept frozen inputs and change none, at %s ms",
    (elapsedMs) => {
      const from = deepFreeze(structuredClone(START));
      const to = deepFreeze(structuredClone(GOAL));
      poseDuring(from, to, elapsedMs);
      expect(from).toEqual(START);
      expect(to).toEqual(GOAL);
    },
  );

  test.each([-50, 0, 600, MOVE_MS, Number.NaN])("should return a new object each time, at %s ms", (elapsedMs) => {
    const first = poseDuring(START, GOAL, elapsedMs);
    const second = poseDuring(START, GOAL, elapsedMs);
    expect(first).not.toBe(START);
    expect(first).not.toBe(GOAL);
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});
