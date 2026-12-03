import { describe, expect, test } from "vitest";

// The module by its file: the package's index also loads Three.js, which does not run in Node.
import { MOVE_MS, poseDuring } from "../../packages/gallery-engine/src/camera-move.js";
import { artworkPose, overviewPose, type Point3, type Pose } from "../../packages/gallery-layout/src/index.js";
import { deepFreeze } from "../deep-freeze.js";
import { difference, dot, normalised } from "../gallery-layout/projection.js";
import { hung, minimal } from "../gallery-layout/rooms.js";

// Spec 006 FR-018: during a change of view the camera moves from the pose it has to the goal's pose over 1 200 ms,
// slowly at the start and at the end, continuously, and is exactly at the goal at the end; the pose is a pure
// calculation from the start pose, the goal pose and the time since the move began (AC-13). The position moves on a
// straight line; the direction of view turns from the start's to the goal's by the shorter way and never flips, and
// between opposite directions (exactly or within 1°) it turns through the direction it is given to turn through (the
// rig gives the overview's direction of view), or to the left when that does not decide (T009).
// `through` is a direction of any length above 0: the caller passes the overview's target minus its position.

// A steady move is at a quarter of the way at 300 ms and at three quarters at 900 ms; a slow start and a slow end are
// short of these by more than this.
const TOLERANCE = 1e-9;
const DIGITS = 12;
// Values worked out here by another formula than the code's agree to this many digits.
const NEAR_DIGITS = 9;
const STEPS = 24;
const LARGEST_STEP_SHARE = 0.15;
// T009: a move looked at in 48 equal steps of time. With smoothstep the fastest step turns 1.5 × the whole turn / 48.
const TURN_STEPS = 48;
const FASTEST_STEP_SHARE = 1.5 / TURN_STEPS;
// No step of a turn by 180° (or 180.5°) may turn by more than this; 1.5 × 180° / 48 is 5.6°.
const LARGEST_STEP_DEGREES = 6;
// How far the steps' angles may add up to more or less than the whole turn, and the half-time direction may be off.
const TURN_DEGREES_TOLERANCE = 1;
// How far a step may turn beyond the fastest share of the whole turn, and a view that should not turn may turn.
const STEP_DEGREES_TOLERANCE = 0.1;
// A start this far off the exact opposite of the goal still counts as opposite (FR-018: within 1°).
const NEARLY_OPPOSITE_DEGREES = 0.5;
// Starts this far off the exact opposite of the goal, turned towards the open side, lie outside FR-018's 1° and turn by
// the shorter way, 180° − the angle off, through the open side. The way through the overview's direction would add up
// to 180° + the angle off; at half time the shorter way has turned 90° − half the angle off from the start, so the view
// is half the angle off the open side and its part along it is cos 1° = 0.99985 (2° off) or cos 0.75° = 0.99991 (1.5°).
const OUTSIDE_LIMIT_CASES = [
  { offDegrees: 2, halfOpenSideShare: Math.cos(Math.PI / 180) },
  { offDegrees: 1.5, halfOpenSideShare: Math.cos((0.75 * Math.PI) / 180) },
];
// How far the steps' angles may add up to more or less than the shorter way's turn: under half the 3° or 4° between
// the two ways.
const SHORTER_WAY_DEGREES_TOLERANCE = 0.5;

// The overview's direction of view in minimal@1, into the room; the room is open at the front, towards +z.
const INTO_ROOM: Point3 = { x: 0, y: 0, z: -1 };
const OPEN_SIDE: Point3 = { x: 0, y: 0, z: 1 };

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

// The aspects at which the room's poses are taken: the page's 16:9 and a flat view.
const ASPECTS = [
  { aspectName: "16:9", aspect: 16 / 9 },
  { aspectName: "2.4", aspect: 2.4 },
];
const SIDE_WALL_SLOTS = ["left-1", "right-1"] as const;
// An image of the slots' proportions (2.4 × 1.8), so it fills its slot.
const FILLING_IMAGE = { width: 1200, height: 900 };

// Made-up poses for the turn to the left: `TIE_THROUGH` (not of length 1), the start looking along it and the goal
// looking the opposite way, each from its own position and distance.
const TIE_THROUGH: Point3 = { x: 3, y: 0, z: 4 };
const ALONG_THROUGH: Pose = { position: { x: 1, y: 1.6, z: 2 }, target: { x: 2.5, y: 1.6, z: 4 } };
const AGAINST_THROUGH: Pose = { position: { x: -1, y: 1.6, z: 0 }, target: { x: -3.4, y: 1.6, z: -3.2 } };

// Made-up poses from one position looking exactly opposite ways along z, and a direction to turn through along +x
// (not of length 1): the turn to the left would pass through −x from the first and through +x from the second.
const TOWARDS_MINUS_Z: Pose = { position: { x: 0, y: 1.6, z: 0 }, target: { x: 0, y: 1.6, z: -2 } };
const TOWARDS_PLUS_Z: Pose = { position: { x: 0, y: 1.6, z: 0 }, target: { x: 0, y: 1.6, z: 3 } };
const ALONG_PLUS_X: Point3 = { x: 3, y: 0, z: 0 };
// A direction to turn through 2° off −z towards +x, the right of −z seen from above: (sin 2°, 0, −cos 2°) ≈ (0.0349, 0,
// −0.9994), outside FR-018's 1° of the start's line, so it decides the way: the right, +x, not the left, −x.
const TWO_DEGREES_RIGHT_OF_MINUS_Z: Point3 = {
  x: Math.sin((2 * Math.PI) / 180),
  y: 0,
  z: -Math.cos((2 * Math.PI) / 180),
};

// The six numbers of a pose, position first.
function coordinates({ position, target }: Pose): number[] {
  return [position.x, position.y, position.z, target.x, target.y, target.z];
}

function positionCoordinates({ position }: Pose): number[] {
  return [position.x, position.y, position.z];
}

// How far each coordinate of the position of `pose` has come from `from` towards `to`: 0 at the start, 1 at the goal.
function progress(from: Pose, to: Pose, pose: Pose): number[] {
  const goal = positionCoordinates(to);
  const current = positionCoordinates(pose);
  return positionCoordinates(from).map(
    (start, index) => ((current[index] ?? Number.NaN) - start) / ((goal[index] ?? 0) - start),
  );
}

// The eased share of a move at a share of its time: smoothstep.
function eased(timeShare: number): number {
  return timeShare * timeShare * (3 - 2 * timeShare);
}

function blendNumbers(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

function lengthOf(vector: Point3): number {
  return Math.sqrt(dot(vector, vector));
}

function scaled(vector: Point3, factor: number): Point3 {
  return { x: vector.x * factor, y: vector.y * factor, z: vector.z * factor };
}

function sum(first: Point3, second: Point3): Point3 {
  return { x: first.x + second.x, y: first.y + second.y, z: first.z + second.z };
}

// Where the camera looks, from its position to its target (not of length 1).
function directionOf({ position, target }: Pose): Point3 {
  return difference(target, position);
}

// The angle between two directions, in degrees.
function degreesBetween(first: Point3, second: Point3): number {
  const cosine = dot(first, second) / (lengthOf(first) * lengthOf(second));
  return (Math.acos(Math.min(1, Math.max(-1, cosine))) * 180) / Math.PI;
}

// The angle between a direction and the plane through two others, in degrees.
function degreesToPlane(vector: Point3, first: Point3, second: Point3): number {
  const firstUnit = normalised(first);
  const rest = sum(second, scaled(firstUnit, -dot(second, firstUnit)));
  const secondUnit = normalised(rest);
  const inPlane = sum(scaled(firstUnit, dot(vector, firstUnit)), scaled(secondUnit, dot(vector, secondUnit)));
  return degreesBetween(vector, inPlane);
}

// The horizontal direction to the left of a horizontal direction, for a camera whose up is (0, 1, 0).
function leftOf({ x, z }: Point3): Point3 {
  return { x: z, y: 0, z: -x };
}

// The pose turned by an angle about the vertical through its position, towards the room's open side; for a pose that
// looks along a side wall (at right angles to the open side).
function turnedTowardsOpenSide(pose: Pose, degrees: number): Pose {
  const direction = directionOf(pose);
  const radians = (degrees * Math.PI) / 180;
  const turned = sum(scaled(direction, Math.cos(radians)), scaled(OPEN_SIDE, lengthOf(direction) * Math.sin(radians)));
  return { position: pose.position, target: sum(pose.position, turned) };
}

// A point whose coordinates are each close to the given ones, for `toEqual`.
function near({ x, y, z }: Point3, digits = NEAR_DIGITS) {
  return { x: expect.closeTo(x, digits), y: expect.closeTo(y, digits), z: expect.closeTo(z, digits) };
}

type MoveCase = { from: Pose; to: Pose; through: Point3 };

// The poses of a move at 48 equal steps of time, the start and the end included.
function posesOfMove({ from, to, through }: MoveCase): Pose[] {
  return Array.from({ length: TURN_STEPS + 1 }, (_, step) =>
    poseDuring({ from, to, elapsedMs: (MOVE_MS * step) / TURN_STEPS, through }),
  );
}

// How far the direction of view turns between each two following poses, in degrees.
function stepDegrees(poses: readonly Pose[]): number[] {
  return poses.slice(1).map((pose, step) => degreesBetween(directionOf(poses[step] ?? pose), directionOf(pose)));
}

function total(values: readonly number[]): number {
  return values.reduce((result, value) => result + value, 0);
}

// The room's poses at an aspect: the overview and one facing each slot with an image that fills it.
function roomPoses(aspect: number): { name: string; pose: Pose }[] {
  const template = minimal();
  const artworks = hung(
    template,
    template.slots.map(({ id }) => ({ artworkId: id, slotId: id, image: FILLING_IMAGE })),
  );
  return [
    { name: "overview", pose: overviewPose(template, aspect) },
    ...artworks.map((artwork) => ({ name: artwork.slotId, pose: artworkPose(template, artwork, aspect) })),
  ];
}

function roomPoseOf(aspect: number, name: string): Pose {
  const found = roomPoses(aspect).find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`The room has no pose ${name}`);
  return found.pose;
}

// The overview's direction of view at an aspect, as the rig passes it.
function overviewDirection(aspect: number): Point3 {
  return directionOf(overviewPose(minimal(), aspect));
}

// The move between the poses facing the two side-wall artworks at 16:9, in both orders.
const SIDE_WALL_MOVES = [SIDE_WALL_SLOTS, [...SIDE_WALL_SLOTS].reverse()].map(([fromSlot, toSlot]) => ({
  fromSlot,
  toSlot,
}));

// Every two different poses of the room, in both orders, at each aspect.
const ROOM_PAIRS = ASPECTS.flatMap(({ aspectName, aspect }) => {
  const names = roomPoses(aspect).map(({ name }) => name);
  return names.flatMap((fromName) =>
    names.filter((toName) => toName !== fromName).map((toName) => ({ aspectName, aspect, fromName, toName })),
  );
});

describe("MOVE_MS", () => {
  test("should be 1200 ms", () => {
    expect(MOVE_MS).toBe(1200);
  });
});

describe("poseDuring at the ends of a move", () => {
  test("should give the start pose, value for value, at 0 ms", () => {
    expect(poseDuring({ from: START, to: GOAL, elapsedMs: 0, through: INTO_ROOM })).toEqual(START);
  });

  test("should give the goal pose, value for value, at MOVE_MS", () => {
    expect(poseDuring({ from: START, to: GOAL, elapsedMs: MOVE_MS, through: INTO_ROOM })).toEqual(GOAL);
  });

  test("should give the start pose exactly at 0 ms for coordinates one rounding step apart", () => {
    expect(poseDuring({ from: ROUNDING_START, to: ROUNDING_GOAL, elapsedMs: 0, through: INTO_ROOM })).toEqual(
      ROUNDING_START,
    );
  });

  test("should give the goal pose exactly at MOVE_MS for coordinates one rounding step apart", () => {
    expect(poseDuring({ from: ROUNDING_START, to: ROUNDING_GOAL, elapsedMs: MOVE_MS, through: INTO_ROOM })).toEqual(
      ROUNDING_GOAL,
    );
  });

  test.each([{ elapsedMs: -50 }, { elapsedMs: -1 }])("should give the start pose at $elapsedMs ms", ({ elapsedMs }) => {
    expect(poseDuring({ from: START, to: GOAL, elapsedMs, through: INTO_ROOM })).toEqual(START);
  });

  test.each([{ elapsedMs: 1201 }, { elapsedMs: 10_000 }])(
    "should give the goal pose after the end, at $elapsedMs ms",
    ({ elapsedMs }) => {
      expect(poseDuring({ from: START, to: GOAL, elapsedMs, through: INTO_ROOM })).toEqual(GOAL);
      expect(poseDuring({ from: ROUNDING_START, to: ROUNDING_GOAL, elapsedMs, through: INTO_ROOM })).toEqual(
        ROUNDING_GOAL,
      );
    },
  );

  test("should give the goal pose for a time that is not a number", () => {
    expect(poseDuring({ from: START, to: GOAL, elapsedMs: Number.NaN, through: INTO_ROOM })).toEqual(GOAL);
  });
});

describe("poseDuring along the way", () => {
  test("should put the position exactly halfway and the looked-at point half the turn and half the distance on at 600 ms", () => {
    // START looks straight along −z from 16 m; GOAL looks 26.57° to the left of that, from 3.354 m. Half the turn on,
    // by the formula of a turn on a sphere, from half the way between the positions and the mean distance.
    const startDirection = normalised(directionOf(START));
    const goalDirection = normalised(directionOf(GOAL));
    const turn = (degreesBetween(startDirection, goalDirection) * Math.PI) / 180;
    const halfTurn = scaled(sum(startDirection, goalDirection), Math.sin(turn / 2) / Math.sin(turn));
    const halfDistance = (lengthOf(directionOf(START)) + lengthOf(directionOf(GOAL))) / 2;
    const halfwayPosition = positionCoordinates(START).map(
      (start, index) => (start + (positionCoordinates(GOAL)[index] ?? 0)) / 2,
    );

    const pose = poseDuring({ from: START, to: GOAL, elapsedMs: 600, through: INTO_ROOM });

    expect(positionCoordinates(pose)).toEqual(halfwayPosition);
    expect(pose.target).toEqual(near(sum(pose.position, scaled(halfTurn, halfDistance))));
  });

  test("should move every coordinate of the position less than a steady move would by 300 ms (a slow start)", () => {
    progress(START, GOAL, poseDuring({ from: START, to: GOAL, elapsedMs: 300, through: INTO_ROOM })).forEach(
      (share) => {
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThan(0.25 - TOLERANCE);
      },
    );
  });

  test("should move every coordinate of the position more than a steady move would by 900 ms (a slow end)", () => {
    progress(START, GOAL, poseDuring({ from: START, to: GOAL, elapsedMs: 900, through: INTO_ROOM })).forEach(
      (share) => {
        expect(share).toBeGreaterThan(0.75 + TOLERANCE);
        expect(share).toBeLessThan(1);
      },
    );
  });

  test("should mirror the slow start of the position in its slow end", () => {
    const early = progress(START, GOAL, poseDuring({ from: START, to: GOAL, elapsedMs: 300, through: INTO_ROOM }));
    const late = progress(START, GOAL, poseDuring({ from: START, to: GOAL, elapsedMs: 900, through: INTO_ROOM }));
    expect(late.map((share) => 1 - share)).toEqual(early.map((share) => expect.closeTo(share, DIGITS)));
  });

  test("should move every coordinate of the position in one direction only and by at most 15% of the way per step over 24 steps", () => {
    const shares = Array.from({ length: STEPS + 1 }, (_, step) =>
      progress(
        START,
        GOAL,
        poseDuring({ from: START, to: GOAL, elapsedMs: (MOVE_MS * step) / STEPS, through: INTO_ROOM }),
      ),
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
      const pose = poseDuring({ from: GOAL, to: structuredClone(GOAL), elapsedMs, through: INTO_ROOM });
      expect(coordinates(pose)).toEqual(coordinates(GOAL).map((value) => expect.closeTo(value, DIGITS)));
    },
  );
});

describe("poseDuring turning the view", () => {
  test.each([
    { elapsedMs: 300, timeShare: 0.25 },
    { elapsedMs: 900, timeShare: 0.75 },
  ])(
    "should have turned the eased share of the turn towards the goal and come that share of the distance at $elapsedMs ms",
    ({ elapsedMs, timeShare }) => {
      const share = eased(timeShare);
      const turn = degreesBetween(directionOf(START), directionOf(GOAL));

      const pose = poseDuring({ from: START, to: GOAL, elapsedMs, through: INTO_ROOM });

      expect(degreesBetween(directionOf(START), directionOf(pose))).toBeCloseTo(share * turn, NEAR_DIGITS);
      expect(degreesBetween(directionOf(pose), directionOf(GOAL))).toBeCloseTo((1 - share) * turn, NEAR_DIGITS);
      expect(lengthOf(directionOf(pose))).toBeCloseTo(
        blendNumbers(lengthOf(directionOf(START)), lengthOf(directionOf(GOAL)), share),
        NEAR_DIGITS,
      );
    },
  );

  test.each(SIDE_WALL_MOVES)(
    "should keep the position on the eased straight line at every one of 48 steps from $fromSlot to $toSlot",
    ({ fromSlot, toSlot }) => {
      const aspect = 16 / 9;
      const from = roomPoseOf(aspect, fromSlot);
      const to = roomPoseOf(aspect, toSlot);

      posesOfMove({ from, to, through: overviewDirection(aspect) }).forEach((pose, step) => {
        const share = eased(step / TURN_STEPS);
        expect(pose.position).toEqual(
          near(
            {
              x: blendNumbers(from.position.x, to.position.x, share),
              y: blendNumbers(from.position.y, to.position.y, share),
              z: blendNumbers(from.position.z, to.position.z, share),
            },
            DIGITS,
          ),
        );
      });
    },
  );

  test.each(SIDE_WALL_MOVES)(
    "should turn by at most 6° per step and 180° in all, through the overview's direction at half time, from $fromSlot to $toSlot",
    ({ fromSlot, toSlot }) => {
      const aspect = 16 / 9;
      const through = overviewDirection(aspect);
      const move = { from: roomPoseOf(aspect, fromSlot), to: roomPoseOf(aspect, toSlot), through };
      expect(degreesBetween(directionOf(move.from), directionOf(move.to))).toBeCloseTo(180, NEAR_DIGITS);

      const steps = stepDegrees(posesOfMove(move));
      const half = poseDuring({ ...move, elapsedMs: MOVE_MS / 2 });

      expect(Math.max(...steps)).toBeLessThanOrEqual(LARGEST_STEP_DEGREES);
      expect(Math.abs(total(steps) - 180)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
      expect(degreesBetween(directionOf(half), through)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
    },
  );

  test.each(SIDE_WALL_MOVES)(
    "should keep the looked-at point at least as far from the camera as the nearer of the two at every step from $fromSlot to $toSlot",
    ({ fromSlot, toSlot }) => {
      const aspect = 16 / 9;
      const move = {
        from: roomPoseOf(aspect, fromSlot),
        to: roomPoseOf(aspect, toSlot),
        through: overviewDirection(aspect),
      };
      const nearest = Math.min(lengthOf(directionOf(move.from)), lengthOf(directionOf(move.to)));

      posesOfMove(move).forEach((pose) => {
        expect(lengthOf(directionOf(pose))).toBeGreaterThanOrEqual(nearest - TOLERANCE);
      });
    },
  );

  test.each(SIDE_WALL_MOVES)(
    "should turn through the overview's direction from a start half a degree off the opposite of the goal, towards the open side, from $fromSlot to $toSlot",
    ({ fromSlot, toSlot }) => {
      const aspect = 16 / 9;
      const through = overviewDirection(aspect);
      const to = roomPoseOf(aspect, toSlot);
      const from = turnedTowardsOpenSide(roomPoseOf(aspect, fromSlot), NEARLY_OPPOSITE_DEGREES);
      // The shorter way, 179.5°, would lead out of the room's open side.
      expect(degreesBetween(directionOf(from), directionOf(to))).toBeCloseTo(
        180 - NEARLY_OPPOSITE_DEGREES,
        NEAR_DIGITS,
      );
      expect(dot(directionOf(from), OPEN_SIDE)).toBeGreaterThan(0);

      const steps = stepDegrees(posesOfMove({ from, to, through }));
      const half = directionOf(poseDuring({ from, to, elapsedMs: MOVE_MS / 2, through }));

      expect(degreesToPlane(half, directionOf(from), through)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
      expect(dot(half, through)).toBeGreaterThan(0);
      expect(Math.max(...steps)).toBeLessThanOrEqual(LARGEST_STEP_DEGREES);
      expect(poseDuring({ from, to, elapsedMs: MOVE_MS, through })).toEqual(to);
    },
  );

  test.each(ROOM_PAIRS)(
    "should turn by at most 1.5 × the whole turn / 48 + 0.1° per step and by the whole turn in all from $fromName to $toName at $aspectName",
    ({ aspect, fromName, toName }) => {
      const move = {
        from: roomPoseOf(aspect, fromName),
        to: roomPoseOf(aspect, toName),
        through: overviewDirection(aspect),
      };
      const wholeTurn = degreesBetween(directionOf(move.from), directionOf(move.to));

      const steps = stepDegrees(posesOfMove(move));

      expect(Math.max(...steps)).toBeLessThanOrEqual(FASTEST_STEP_SHARE * wholeTurn + STEP_DEGREES_TOLERANCE);
      expect(Math.abs(total(steps) - wholeTurn)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
    },
  );

  test.each([
    { fromName: "overview", toName: "back-2" },
    { fromName: "back-2", toName: "overview" },
  ])(
    "should keep the direction of view within 0.1° of the common one from $fromName to $toName",
    ({ fromName, toName }) => {
      const aspect = 16 / 9;
      const from = roomPoseOf(aspect, fromName);
      const to = roomPoseOf(aspect, toName);
      expect(degreesBetween(directionOf(from), directionOf(to))).toBeCloseTo(0, NEAR_DIGITS);

      posesOfMove({ from, to, through: overviewDirection(aspect) }).forEach((pose) => {
        expect(degreesBetween(directionOf(pose), directionOf(from))).toBeLessThanOrEqual(STEP_DEGREES_TOLERANCE);
      });
    },
  );

  test.each([
    { name: "along it to against it", from: ALONG_THROUGH, to: AGAINST_THROUGH },
    { name: "against it to along it", from: AGAINST_THROUGH, to: ALONG_THROUGH },
  ])(
    "should turn to the left, by at most 6° per step and 180° in all, between directions opposite along the direction to turn through, $name",
    ({ from, to }) => {
      const move = { from, to, through: TIE_THROUGH };
      const steps = stepDegrees(posesOfMove(move));
      const half = directionOf(poseDuring({ ...move, elapsedMs: MOVE_MS / 2 }));

      expect(Math.max(...steps)).toBeLessThanOrEqual(LARGEST_STEP_DEGREES);
      expect(Math.abs(total(steps) - 180)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
      expect(degreesBetween(half, leftOf(directionOf(from)))).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
    },
  );

  test.each([
    { name: "from −z to +z", from: TOWARDS_MINUS_Z, to: TOWARDS_PLUS_Z },
    { name: "from +z to −z", from: TOWARDS_PLUS_Z, to: TOWARDS_MINUS_Z },
  ])(
    "should look along the direction given to turn through, not along −z, at half time between opposite directions, $name",
    ({ from, to }) => {
      const half = directionOf(poseDuring({ from, to, elapsedMs: MOVE_MS / 2, through: ALONG_PLUS_X }));

      expect(degreesBetween(half, ALONG_PLUS_X)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
    },
  );

  test.each(
    SIDE_WALL_MOVES.flatMap((move) => OUTSIDE_LIMIT_CASES.map((outsideLimit) => ({ ...move, ...outsideLimit }))),
  )(
    "should turn by the shorter way, through the open side, from a start $offDegrees° off the opposite of the goal, from $fromSlot to $toSlot",
    ({ fromSlot, toSlot, offDegrees, halfOpenSideShare }) => {
      const aspect = 16 / 9;
      const through = overviewDirection(aspect);
      const to = roomPoseOf(aspect, toSlot);
      const from = turnedTowardsOpenSide(roomPoseOf(aspect, fromSlot), offDegrees);
      expect(degreesBetween(directionOf(from), directionOf(to))).toBeCloseTo(180 - offDegrees, NEAR_DIGITS);

      const steps = stepDegrees(posesOfMove({ from, to, through }));
      const half = directionOf(poseDuring({ from, to, elapsedMs: MOVE_MS / 2, through }));

      expect(Math.abs(total(steps) - (180 - offDegrees))).toBeLessThanOrEqual(SHORTER_WAY_DEGREES_TOLERANCE);
      expect(Math.max(...steps)).toBeLessThanOrEqual(LARGEST_STEP_DEGREES);
      expect(dot(normalised(half), OPEN_SIDE)).toBeCloseTo(halfOpenSideShare, NEAR_DIGITS);
      expect(poseDuring({ from, to, elapsedMs: MOVE_MS, through })).toEqual(to);
    },
  );

  test("should turn towards a direction to turn through 2° off the start's line, to the right, between exactly opposite directions", () => {
    const from = TOWARDS_MINUS_Z;
    expect(degreesBetween(TWO_DEGREES_RIGHT_OF_MINUS_Z, directionOf(from))).toBeCloseTo(2, NEAR_DIGITS);

    const half = directionOf(
      poseDuring({ from, to: TOWARDS_PLUS_Z, elapsedMs: MOVE_MS / 2, through: TWO_DEGREES_RIGHT_OF_MINUS_Z }),
    );

    // At half time a quarter turn from −z towards the right: +x.
    expect(degreesBetween(half, ALONG_PLUS_X)).toBeLessThanOrEqual(TURN_DEGREES_TOLERANCE);
  });
});

describe("poseDuring when the goal changes during a move", () => {
  test("should start a new move at the pose the camera has at 500 ms of the old one", () => {
    const current = poseDuring({ from: START, to: GOAL, elapsedMs: 500, through: INTO_ROOM });
    expect(poseDuring({ from: current, to: START, elapsedMs: 0, through: INTO_ROOM })).toEqual(current);
  });
});

describe("poseDuring and its inputs", () => {
  test.each([-50, 0, 300, 600, MOVE_MS, Number.NaN])(
    "should accept frozen inputs and change none, at %s ms",
    (elapsedMs) => {
      const from = deepFreeze(structuredClone(START));
      const to = deepFreeze(structuredClone(GOAL));
      const through = deepFreeze({ ...INTO_ROOM });
      poseDuring({ from, to, elapsedMs, through });
      expect(from).toEqual(START);
      expect(to).toEqual(GOAL);
      expect(through).toEqual(INTO_ROOM);
    },
  );

  test.each([-50, 0, 600, MOVE_MS, Number.NaN])("should return a new object each time, at %s ms", (elapsedMs) => {
    const first = poseDuring({ from: START, to: GOAL, elapsedMs, through: INTO_ROOM });
    const second = poseDuring({ from: START, to: GOAL, elapsedMs, through: INTO_ROOM });
    expect(first).not.toBe(START);
    expect(first).not.toBe(GOAL);
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});
