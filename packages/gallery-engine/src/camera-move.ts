import type { Point3, Pose } from "@musespace/gallery-layout";

type MoveInput = {
  from: Pose;
  to: Pose;
  elapsedMs: number;
  // The direction to turn through when start and goal look in opposite directions, of any length above 0.
  through: Point3;
};

type TurnInput = { fromUnit: Point3; toUnit: Point3; through: Point3; share: number };

// Spec 006 FR-018: how long a change of view takes.
export const MOVE_MS = 1200;

// Spec 006 FR-018: start and goal directions this close to opposite count as opposite, and a direction to turn through
// this close to the start's line does not decide the way.
const OPPOSITE_LIMIT_RADIANS = Math.PI / 180;
const QUARTER_TURN = Math.PI / 2;

// `from × (1 − share) + to × share` gives `from` and `to` exactly at the ends, which `from + (to − from) × share` does
// not.
const blend = (from: number, to: number, share: number): number => from * (1 - share) + to * share;

const blendPoints = (from: Point3, to: Point3, share: number): Point3 => ({
  x: blend(from.x, to.x, share),
  y: blend(from.y, to.y, share),
  z: blend(from.z, to.z, share),
});

const dot = (first: Point3, second: Point3): number => first.x * second.x + first.y * second.y + first.z * second.z;

const lengthOf = (vector: Point3): number => Math.sqrt(dot(vector, vector));

const scaled = (vector: Point3, factor: number): Point3 => ({
  x: vector.x * factor,
  y: vector.y * factor,
  z: vector.z * factor,
});

const sum = (first: Point3, second: Point3): Point3 => ({
  x: first.x + second.x,
  y: first.y + second.y,
  z: first.z + second.z,
});

const difference = (point: Point3, origin: Point3): Point3 => sum(point, scaled(origin, -1));

const unit = (vector: Point3): Point3 => scaled(vector, 1 / lengthOf(vector));

const angleBetween = (firstUnit: Point3, secondUnit: Point3): number =>
  Math.acos(Math.min(1, Math.max(-1, dot(firstUnit, secondUnit))));

// The part of `vector` at right angles to the unit direction `axisUnit`.
const sideways = (vector: Point3, axisUnit: Point3): Point3 =>
  difference(vector, scaled(axisUnit, dot(vector, axisUnit)));

// The horizontal direction to the left of a direction, for a camera whose up is (0, 1, 0): up × direction.
const leftOf = ({ x, z }: Point3): Point3 => ({ x: z, y: 0, z: -x });

// Where the camera looks, from its position to its target; not of length 1.
export const directionOf = ({ position, target }: Pose): Point3 => difference(target, position);

// The unit direction `fromUnit` turned by `radians` towards the unit direction `towardsUnit`, on the arc between them.
const turnedTowards = (fromUnit: Point3, towardsUnit: Point3, radians: number): Point3 => {
  const side = sideways(towardsUnit, fromUnit);
  const sideLength = lengthOf(side);
  if (sideLength === 0) return fromUnit;
  return sum(scaled(fromUnit, Math.cos(radians)), scaled(side, Math.sin(radians) / sideLength));
};

// Spec 006 FR-018: the direction of view an eased share of the way through the turn from `fromUnit` to `toUnit`: by
// the shorter way, or, between opposite directions, first a quarter turn towards `through` (to the left when `through`
// lies along the start's line), then on to the goal's direction.
const turnedShare = ({ fromUnit, toUnit, through, share }: TurnInput): Point3 => {
  const wholeTurn = angleBetween(fromUnit, toUnit);
  if (wholeTurn < Math.PI - OPPOSITE_LIMIT_RADIANS) return turnedTowards(fromUnit, toUnit, wholeTurn * share);
  const throughSide = sideways(unit(through), fromUnit);
  const middle = unit(lengthOf(throughSide) < Math.sin(OPPOSITE_LIMIT_RADIANS) ? leftOf(fromUnit) : throughSide);
  const turned = (QUARTER_TURN + angleBetween(middle, toUnit)) * share;
  return turned <= QUARTER_TURN
    ? turnedTowards(fromUnit, middle, turned)
    : turnedTowards(middle, toUnit, turned - QUARTER_TURN);
};

// Spec 006 FR-018: the camera's pose `elapsedMs` after a move from `from` to `to` began; slow at the start and at the
// end (smoothstep), `from` at 0 and before, `to` at MOVE_MS and after, and `to` for a time that is not a number. The
// position moves on a straight line; the direction of view turns, and the distance to the looked-at point changes, by
// the same eased share.
export const poseDuring = ({ from, to, elapsedMs, through }: MoveInput): Pose => {
  const time = Number.isNaN(elapsedMs) ? 1 : Math.min(1, Math.max(0, elapsedMs / MOVE_MS));
  const share = time * time * (3 - 2 * time);
  const position = blendPoints(from.position, to.position, share);
  if (share === 0 || share === 1) return { position, target: blendPoints(from.target, to.target, share) };
  const fromDirection = directionOf(from);
  const toDirection = directionOf(to);
  const direction = turnedShare({ fromUnit: unit(fromDirection), toUnit: unit(toDirection), through, share });
  const distance = blend(lengthOf(fromDirection), lengthOf(toDirection), share);
  return { position, target: sum(position, scaled(direction, distance)) };
};
