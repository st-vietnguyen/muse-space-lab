import { describe, expect, test } from "vitest";

import { measurementOf } from "../../apps/web/src/visitor-experience/measurement.js";
// The enums by their file: the package's index also loads Three.js, which does not run in Node.
import { RoomLook } from "../../packages/gallery-engine/src/enums/index.js";

// Spec 007b T004, FR-021: the measurement switch is a parameter of the page's address (plan.md "Measurement switch"):
// `?measure` turns it on, and with it `look=full` or `look=lighter` fixes the look. Without `measure` the switch is
// off, whatever else the address holds, so a look can never be fixed with the switch off.
// Result shape (decided by the tests): `null` when the switch is off, `{ fixedLook }` when it is on, where `fixedLook`
// is the look the address fixes, or `null` when it fixes none.

describe("measurementOf", () => {
  test.each(["", "?look=full", "?look=lighter", "?Measure", "?MEASURE", "?measurement", "?measures", "?x=measure"])(
    "should leave the switch off for %j",
    (search) => {
      expect(measurementOf(search)).toBeNull();
    },
  );

  test.each(["?measure", "?measure=1", "?measure=", "?x=1&measure", "?look=&measure"])(
    "should turn the switch on with no fixed look for %j",
    (search) => {
      expect(measurementOf(search)).toEqual({ fixedLook: null });
    },
  );

  test.each([
    ["?measure&look=full", RoomLook.Full],
    ["?measure&look=lighter", RoomLook.Lighter],
    ["?look=lighter&measure", RoomLook.Lighter],
  ])("should turn the switch on and fix the look for %j", (search, look) => {
    expect(measurementOf(search)).toEqual({ fixedLook: look });
  });

  test.each(["?measure&look=fastest", "?measure&look=Full", "?measure&look=LIGHTER", "?measure&look="])(
    "should turn the switch on with no fixed look for the unknown look of %j",
    (search) => {
      expect(measurementOf(search)).toEqual({ fixedLook: null });
    },
  );
});
