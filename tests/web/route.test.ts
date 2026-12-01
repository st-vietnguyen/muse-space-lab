import { describe, expect, test } from "vitest";

import { slugFromPath, snapshotUrl } from "../../apps/web/src/visitor-experience/route.js";

// Spec 004 FR-005 (slug, HLD §9.4: 3-60 characters, lower case letters, digits, single hyphens inside), AC-11.
// Result shape (decided by the tests): { kind: "exhibition", slug } | { kind: "not-exhibition" } | { kind: "not-found" }.
const notExhibition = { kind: "not-exhibition" };
const notFound = { kind: "not-found" };

describe("slugFromPath", () => {
  test.each(["/e/sample-exhibition", "/e/sample-exhibition/"])("should return the slug of %s", (path) => {
    expect(slugFromPath(path)).toEqual({ kind: "exhibition", slug: "sample-exhibition" });
  });

  test.each(["/", "", "/e", "/e/", "/x/abc", "/e/abc/def", "/e/a/../b", "/E/abc", "e/abc"])(
    "should say %j is not an exhibition address",
    (path) => {
      expect(slugFromPath(path)).toEqual(notExhibition);
    },
  );

  test("should accept a slug of 3 characters", () => {
    expect(slugFromPath("/e/abc")).toEqual({ kind: "exhibition", slug: "abc" });
  });

  test("should accept a slug of 60 characters", () => {
    const slug = "a".repeat(60);
    expect(slugFromPath(`/e/${slug}`)).toEqual({ kind: "exhibition", slug });
  });

  test("should accept digits and single hyphens inside", () => {
    expect(slugFromPath("/e/a1-b2-c3")).toEqual({ kind: "exhibition", slug: "a1-b2-c3" });
  });

  test("should not find a slug of 2 characters", () => {
    expect(slugFromPath("/e/ab")).toEqual(notFound);
  });

  test("should not find a slug of 61 characters", () => {
    expect(slugFromPath(`/e/${"a".repeat(61)}`)).toEqual(notFound);
  });

  test.each([
    ["upper case", "/e/Sample"],
    ["a double hyphen", "/e/a--b"],
    ["a leading hyphen", "/e/-ab"],
    ["a trailing hyphen", "/e/ab-"],
    ["dot dot", "/e/.."],
    ["an encoded dot dot", "/e/%2e%2e"],
    ["an encoded upper case dot dot", "/e/%2E%2E"],
    ["an encoded slash", "/e/a%2Fb"],
    ["a dot", "/e/a.json"],
    ["an encoded dot", "/e/a%2ejson"],
    ["a space", "/e/a b"],
    ["an encoded space", "/e/a%20b"],
    ["a question mark", "/e/abc?x=1"],
    ["a hash", "/e/abc#x"],
    ["a backslash", "/e/a\\b"],
    ["an underscore", "/e/a_b"],
    ["a non-ASCII letter", "/e/café"],
    ["a null character", "/e/abc\u0000"],
    ["a newline", "/e/abc\n"],
  ])("should not find a slug with %s", (_name, path) => {
    expect(slugFromPath(path)).toEqual(notFound);
  });
});

describe("snapshotUrl", () => {
  test("should give the address of the snapshot file of a slug", () => {
    expect(snapshotUrl("sample-exhibition")).toBe("/snapshots/exhibitions/sample-exhibition.json");
  });
});
