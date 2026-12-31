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

// Spec 010 T005 (plan, "The website"; spec, "Assumptions"): the creation form at /studio/new and an exhibition's editor
// at /studio/exhibitions/<id> are creator pages too; any other address under /studio stays with the visitor pages.

const EXHIBITION_ID = "3b241101-e2bb-4255-8caf-4136c566a962";

describe("pageOf for the creator pages of spec 010", () => {
  test.each(["/studio/new", `/studio/exhibitions/${EXHIBITION_ID}`])("should give the creator area for %j", (path) => {
    expect(pageOf(path)).toBe(AppPage.Studio);
  });

  test.each([
    "/studio/exhibitions/1",
    `/studio/exhibitions/${EXHIBITION_ID}/x`,
    `/studio/exhibitions/${EXHIBITION_ID}0`,
    "/studio/exhibitions/",
    "/studio/new/x",
  ])("should give the visitor pages for %j", (path) => {
    expect(pageOf(path)).toBe(AppPage.Visitor);
  });
});

// Spec 011 T007, FR-018 (plan, "The website"): the images page at /studio/images is a creator page; an address that
// only starts like it stays with the visitor pages.

describe("pageOf for the images page of spec 011", () => {
  test("should give the creator area for /studio/images", () => {
    expect(pageOf("/studio/images")).toBe(AppPage.Studio);
  });

  test.each(["/studio/images/", "/studio/imagesx"])("should give the visitor pages for %j", (path) => {
    expect(pageOf(path)).toBe(AppPage.Visitor);
  });
});

// Spec 012 T011, FR-018 (plan, "The website"): the narration page at /studio/audio is a creator page; an address that
// only starts like it stays with the visitor pages.

describe("pageOf for the narration page of spec 012", () => {
  test("should give the creator area for /studio/audio", () => {
    expect(pageOf("/studio/audio")).toBe(AppPage.Studio);
  });

  test.each(["/studio/audio/", "/studio/audiox"])("should give the visitor pages for %j", (path) => {
    expect(pageOf(path)).toBe(AppPage.Visitor);
  });
});
