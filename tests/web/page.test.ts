import { describe, expect, test } from "vitest";

import { AppPage } from "../../apps/web/src/enums/index.js";
import { pageOf } from "../../apps/web/src/page.js";

// Spec 009 T006 (plan, "The website"): the page an address shows. The sign-in page is /sign-in and the creator area
// /studio, each exactly (spec, "Assumptions"); the timing check keeps its own address (spec 005 FR-023); every other
// address stays with the visitor pages, which load nothing of the creator pages (FR-009).

describe("pageOf", () => {
  test("should give the sign-in page for /sign-in", () => {
    expect(pageOf("/sign-in")).toBe(AppPage.SignIn);
  });

  test("should give the creator area for /studio", () => {
    expect(pageOf("/studio")).toBe(AppPage.Studio);
  });

  test.each(["/timing-check", "/timing-check/"])("should give the timing check for %j", (path) => {
    expect(pageOf(path)).toBe(AppPage.TimingCheck);
  });

  test.each(["/e/sample-exhibition", "/", "/sign-in/x", "/studio/x"])(
    "should give the visitor pages for %j",
    (path) => {
      expect(pageOf(path)).toBe(AppPage.Visitor);
    },
  );
});
