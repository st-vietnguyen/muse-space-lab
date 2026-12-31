import { RoomLook } from "@musespace/gallery-engine";

/** The measurement switch when it is on: the look it fixes, or `null` when the room picks its look itself. */
export type Measurement = { fixedLook: RoomLook | null };

// Spec 007b FR-021, plan.md "Measurement switch": the parameters of the page's address that turn the switch on and fix
// the look.
const SWITCH_PARAMETER = "measure";
const LOOK_PARAMETER = "look";

/**
 * Reads the measurement switch from the page's address (`location.search`): `null` when it is off, which it is without
 * `measure`, whatever else the address holds. With it, `look=full` or `look=lighter` fixes the look; any other look
 * fixes none.
 */
export const measurementOf = (search: string): Measurement | null => {
  const parameters = new URLSearchParams(search);
  if (!parameters.has(SWITCH_PARAMETER)) return null;
  const look = parameters.get(LOOK_PARAMETER);
  return { fixedLook: Object.values(RoomLook).find((known) => known === look) ?? null };
};
