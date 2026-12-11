import { describe, expect, test } from "vitest";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };
import { ViewMode } from "../../apps/web/src/enums/index.js";
import { initialViewMode, isNoticeDue, isUnpublishedNotice } from "../../apps/web/src/visitor-experience/visit.js";

// Spec 007 FR-013: the page opens in the room view when the browser can draw 3D, and in the grid view when it cannot.

describe("initialViewMode", () => {
  test("should open in the room view when the browser can draw 3D", () => {
    expect(initialViewMode(true)).toBe(ViewMode.Room);
  });

  test("should open in the grid view when the browser cannot draw 3D", () => {
    expect(initialViewMode(false)).toBe(ViewMode.Grid);
  });
});

// Spec 007 FR-026, HLD §9.4: the snapshot file of an unpublished exhibition holds exactly `{ "status": "unpublished" }`.

describe("isUnpublishedNotice", () => {
  test("should recognise the notice of an unpublished exhibition", () => {
    expect(isUnpublishedNotice({ status: "unpublished" })).toBe(true);
  });

  test("should not recognise the notice with one more member", () => {
    expect(isUnpublishedNotice({ status: "unpublished", title: "Sample Exhibition" })).toBe(false);
  });

  test.each([
    ["another status", { status: "published" }],
    ["the status in other letters", { status: "Unpublished" }],
    ["the status in a list", { status: ["unpublished"] }],
    ["a null status", { status: null }],
    ["an object without status", {}],
  ])("should not recognise an object with %s", (_situation, input) => {
    expect(isUnpublishedNotice(input)).toBe(false);
  });

  test("should not recognise an object that only inherits the status", () => {
    expect(isUnpublishedNotice(Object.create({ status: "unpublished" }))).toBe(false);
  });

  test.each([
    ["null", null],
    ["a text", "unpublished"],
    ["a number", 0],
    ["a list", ["unpublished"]],
  ])("should not recognise %s", (_situation, input) => {
    expect(isUnpublishedNotice(input)).toBe(false);
  });

  test("should not recognise the sample snapshot", () => {
    expect(isUnpublishedNotice(sampleJson)).toBe(false);
  });
});

// Spec 007 FR-024: the desktop notice is due when none of the device's pointing devices is a fine one (a mouse or a
// trackpad), or when the window is narrower than 1024 px.

describe("isNoticeDue", () => {
  test.each([
    ["a fine pointer and a window of 1023 px", { hasFinePointer: true, windowWidth: 1023 }],
    ["no fine pointer and a window of 1920 px", { hasFinePointer: false, windowWidth: 1920 }],
    ["no fine pointer and a window of 800 px", { hasFinePointer: false, windowWidth: 800 }],
  ])("should find the notice due with %s", (_situation, input) => {
    expect(isNoticeDue(input)).toBe(true);
  });

  test.each([
    ["a fine pointer and a window of 1024 px", { hasFinePointer: true, windowWidth: 1024 }],
    ["a fine pointer and a window of 1920 px", { hasFinePointer: true, windowWidth: 1920 }],
  ])("should find the notice not due with %s", (_situation, input) => {
    expect(isNoticeDue(input)).toBe(false);
  });
});
