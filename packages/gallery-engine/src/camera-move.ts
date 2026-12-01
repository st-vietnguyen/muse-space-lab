import type { Point3, Pose } from "@musespace/gallery-layout";

// Spec 006 FR-018: how long a change of view takes.
export const MOVE_MS = 1200;

// `from × (1 − share) + to × share` gives `from` and `to` exactly at the ends, which `from + (to − from) × share` does
// not.
const blend = (from: number, to: number, share: number): number => from * (1 - share) + to * share;

const blendPoints = (from: Point3, to: Point3, share: number): Point3 => ({
  x: blend(from.x, to.x, share),
  y: blend(from.y, to.y, share),
  z: blend(from.z, to.z, share),
});

// Spec 006 FR-018: the camera's pose `elapsedMs` after a move from `from` to `to` began; slow at the start and at the
// end (smoothstep), `from` at 0 and before, `to` at MOVE_MS and after, and `to` for a time that is not a number.
export const poseDuring = (from: Pose, to: Pose, elapsedMs: number): Pose => {
  const time = Number.isNaN(elapsedMs) ? 1 : Math.min(1, Math.max(0, elapsedMs / MOVE_MS));
  const share = time * time * (3 - 2 * time);
  return {
    position: blendPoints(from.position, to.position, share),
    target: blendPoints(from.target, to.target, share),
  };
};
