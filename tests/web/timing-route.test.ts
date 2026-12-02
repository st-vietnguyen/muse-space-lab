import { describe, expect, test } from "vitest";

import { isTimingCheckPath } from "../../apps/web/src/timing-check/route.js";

// Spec 005 FR-023: the timing check is opened by its own address, /timing-check (plan, "Timing check"). Every other
// address stays with the exhibition page.

describe("isTimingCheckPath", () => {
  test.each(["/timing-check", "/timing-check/"])("should say %j is the timing check", (path) => {
    expect(isTimingCheckPath(path)).toBe(true);
  });

  test.each([
    "/",
    "",
    "/timing-check/x",
    "/e/timing-check",
    "/Timing-Check",
    "/timing-check.html",
    "/timing-checks",
    "/timing-check//",
    "timing-check",
    "/timing-check/..",
    "/timing-check%2F",
    " /timing-check",
    "/timing-check\n",
  ])("should say %j is not the timing check", (path) => {
    expect(isTimingCheckPath(path)).toBe(false);
  });
});
