import type { Point3 } from "@musespace/gallery-layout";
import { Quaternion, Vector3 } from "three";

// A plane faces along +z before it is turned.
const PLANE_FACING = new Vector3(0, 0, 1);

/** The turn that makes a plane, which faces along +z, face along `normal`. */
export const turnedToFace = ({ x, y, z }: Point3): Quaternion =>
  new Quaternion().setFromUnitVectors(PLANE_FACING, new Vector3(x, y, z));
