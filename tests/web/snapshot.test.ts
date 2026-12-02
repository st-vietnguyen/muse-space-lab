import { describe, expect, test } from "vitest";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };
import narratedJson from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import { isSnapshotAnswer, readSnapshot } from "../../apps/web/src/visitor-experience/snapshot.js";
import referenceJson from "../fixtures/stories/the-chair-by-the-window.json" with { type: "json" };

// Spec 004 FR-003, FR-004, FR-005 (missing snapshot), AC-11, AC-13.
// Result shape (decided by the tests): { ok: true, snapshot } | { ok: false, reason }, with reason one of
// "not-object" | "version" | "unknown-field" | "invalid-field" | "invalid-story" | "missing-asset" | "bad-address";
// for "invalid-story" the story format's errors come as `storyErrors`.
const pageUrl = "https://muse.example/e/sample-exhibition";

type Obj = Record<string, unknown>;
type ArtworkDraft = { id: unknown; title: unknown; image: Obj; story?: unknown };
type Draft = {
  snapshotVersion: unknown;
  exhibition: Obj;
  artworks: ArtworkDraft[];
  assets: Record<string, Obj>;
  [key: string]: unknown;
};
type SampleFile = {
  exhibition: { title: string };
  artworks: {
    image: { url: string };
    story: { scenes: { id: string }[]; narration?: unknown; transcript?: unknown };
  }[];
  assets: Record<string, { url: string }>;
};
const sample = (): SampleFile => sampleJson;
const fixture = (): { scenes: unknown[] } => referenceJson;

const story = {
  schemaVersion: 1,
  scenes: [{ id: "s1", durationMs: 5000, caption: "A caption.", effect: { type: "final-reveal", params: {} } }],
};
const badStory = {
  ...story,
  scenes: [{ ...story.scenes[0], effect: { type: "unknown-effect", params: {} } }],
};
function revealStory(assetId: string) {
  return {
    schemaVersion: 1,
    scenes: [
      {
        id: "s1",
        durationMs: 5000,
        caption: "A caption.",
        effect: { type: "memory-reveal", params: { assetId, placement: "beside" } },
      },
    ],
  };
}
function artwork(id: string): ArtworkDraft {
  return { id, title: "Art", image: { url: "/img/a.svg", width: 1600, height: 1000 }, story };
}
function base(): Draft {
  return {
    snapshotVersion: 1,
    exhibition: { title: "Show", lang: "en" },
    artworks: [artwork("a1")],
    assets: {},
  };
}
function withSecond(second: ArtworkDraft, assets: Draft["assets"] = {}): Draft {
  return { ...base(), artworks: [artwork("a1"), second], assets };
}
function first(s: Draft): ArtworkDraft {
  const a = s.artworks[0];
  if (!a) throw new Error("fixture has no artwork");
  return a;
}
function withAddress(url: string): Draft {
  const s = base();
  first(s).image.url = url;
  return s;
}
function withReveal(assets: Draft["assets"], assetId = "photo"): Draft {
  const s = base();
  first(s).story = revealStory(assetId);
  s.assets = assets;
  return s;
}
const reason = (input: unknown) => {
  const r = readSnapshot(input, pageUrl);
  return r.ok ? "accepted" : r.reason;
};

describe("isSnapshotAnswer", () => {
  test.each([
    "application/json",
    "application/json; charset=utf-8",
    "Application/JSON",
    "APPLICATION/JSON; Charset=UTF-8",
  ])("should accept an OK answer with %s", (type) => {
    expect(isSnapshotAnswer(true, type)).toBe(true);
  });

  test.each([
    ["text/html"],
    ["text/html; charset=utf-8"],
    [null],
    [""],
    ["text/json-like"],
    ["application/jsonp"],
    ["application/json-seq"],
  ])("should refuse an OK answer with content type %j", (type) => {
    expect(isSnapshotAnswer(true, type)).toBe(false);
  });

  test("should refuse an answer that is not OK even with application/json", () => {
    expect(isSnapshotAnswer(false, "application/json")).toBe(false);
  });
});

describe("readSnapshot, accepted", () => {
  test("should accept the sample file and return its story parsed", () => {
    const input = sample();
    const r = readSnapshot(input, pageUrl);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.exhibition.title).toBe(input.exhibition.title);
    expect(r.snapshot.artworks[0]?.story?.scenes.map((s) => s.id)).toEqual(
      input.artworks[0]?.story.scenes.map((s) => s.id),
    );
  });

  test("should accept an artwork without a story", () => {
    const s = base();
    Reflect.deleteProperty(first(s), "story");
    const r = readSnapshot(s, pageUrl);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.snapshot.artworks[0]?.story).toBeUndefined();
  });

  test("should accept an https address and a same-site address", () => {
    expect(reason(withAddress("https://cdn.example/a.jpg"))).toBe("accepted");
    expect(reason(withAddress("/snapshots/media/a.svg"))).toBe("accepted");
  });

  test("should accept an http address and a relative address", () => {
    expect(reason(withAddress("http://cdn.example/a.jpg"))).toBe("accepted");
    expect(reason(withAddress("media/a.svg"))).toBe("accepted");
  });

  test("should accept a Memory Reveal asset that assets holds", () => {
    expect(reason(withReveal({ photo: { url: "/img/p.svg" } }))).toBe("accepted");
  });
});

describe("readSnapshot, rejected", () => {
  test.each([null, undefined, "text", 3, [], [base()]])("should reject %j as not an object", (input) => {
    expect(reason(input)).toBe("not-object");
  });

  test("should reject snapshotVersion 2", () => {
    expect(reason({ ...base(), snapshotVersion: 2 })).toBe("version");
  });

  test("should reject a missing snapshotVersion", () => {
    const s = base();
    Reflect.deleteProperty(s, "snapshotVersion");
    expect(reason(s)).toBe("version");
  });

  test('should reject snapshotVersion "1" as a string', () => {
    expect(reason({ ...base(), snapshotVersion: "1" })).toBe("version");
  });

  test("should reject an unknown field at the top", () => {
    expect(readSnapshot({ ...base(), extra: 1 }, pageUrl)).toMatchObject({ ok: false, reason: "unknown-field" });
  });

  test("should reject an unknown field in the exhibition", () => {
    const s = base();
    s.exhibition.extra = 1;
    expect(reason(s)).toBe("unknown-field");
  });

  test("should reject an unknown field in an artwork", () => {
    const s = base();
    Object.assign(first(s), { extra: 1 });
    expect(reason(s)).toBe("unknown-field");
  });

  test("should reject an unknown field in an image", () => {
    const s = base();
    first(s).image.extra = 1;
    expect(reason(s)).toBe("unknown-field");
  });

  test("should reject an unknown field in an asset", () => {
    expect(reason(withReveal({ photo: { url: "/img/p.svg", extra: 1 } }))).toBe("unknown-field");
  });

  describe("a required field that is missing or of the wrong type", () => {
    const cases: [string, (s: Draft) => void][] = [
      ["exhibition missing", (s) => Reflect.deleteProperty(s, "exhibition")],
      ["exhibition.title missing", (s) => Reflect.deleteProperty(s.exhibition, "title")],
      ["exhibition.title not a string", (s) => (s.exhibition.title = 5)],
      ["exhibition.lang missing", (s) => Reflect.deleteProperty(s.exhibition, "lang")],
      ["artworks missing", (s) => Reflect.deleteProperty(s, "artworks")],
      ["artworks not a list", (s) => (s.artworks = { 0: artwork("a1") } as unknown as ArtworkDraft[])],
      ["artwork id missing", (s) => Reflect.deleteProperty(first(s), "id")],
      ["artwork title missing", (s) => Reflect.deleteProperty(first(s), "title")],
      ["artwork title a number", (s) => (first(s).title = 7)],
      ["image missing", (s) => Reflect.deleteProperty(first(s), "image")],
      ["image.url missing", (s) => Reflect.deleteProperty(first(s).image, "url")],
      ["image.url not a string", (s) => (first(s).image.url = 42)],
      ["assets missing", (s) => Reflect.deleteProperty(s, "assets")],
      [
        "an asset's url missing",
        (s) => {
          s.assets = { photo: {} };
        },
      ],
    ];
    test.each(cases)("should reject %s", (_name, change) => {
      const s = base();
      change(s);
      expect(reason(s)).toBe("invalid-field");
    });
  });

  test.each([0, 1.5, "1600", -5, null])("should reject an image width of %j", (width) => {
    const s = base();
    first(s).image.width = width;
    expect(reason(s)).toBe("invalid-field");
  });

  test.each([0, 2.5, "1000"])("should reject an image height of %j", (height) => {
    const s = base();
    first(s).image.height = height;
    expect(reason(s)).toBe("invalid-field");
  });

  test("should reject an invalid story and pass on the story format's errors", () => {
    const s = base();
    first(s).story = badStory;
    expect(readSnapshot(s, pageUrl)).toMatchObject({
      ok: false,
      reason: "invalid-story",
      storyErrors: expect.arrayContaining([expect.objectContaining({ message: expect.any(String) })]),
    });
  });

  test("should reject a Memory Reveal asset that assets does not hold", () => {
    expect(reason(withReveal({ other: { url: "/img/p.svg" } }))).toBe("missing-asset");
  });

  test("should reject a Memory Reveal asset when assets is empty", () => {
    expect(reason(withReveal({}))).toBe("missing-asset");
  });

  test("should not take an inherited property of assets as an asset", () => {
    expect(reason(withReveal({}, "toString"))).toBe("missing-asset");
  });

  test('should not take an asset keyed "__proto__" from JSON as an asset', () => {
    const input: unknown = JSON.parse(
      JSON.stringify({ ...base(), artworks: [{ ...artwork("a1"), story: revealStory("__proto__") }] }).replace(
        '"assets":{}',
        '"assets":{"__proto__":{"url":"/img/p.svg"}}',
      ),
    );
    expect(reason(input)).toBe("missing-asset");
  });

  test.each([
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:image/svg+xml,<svg onload=alert(1)>"],
    ["javascript: in upper case", "JavaScript:alert(1)"],
    ["javascript: after leading spaces", "   javascript:alert(1)"],
    ["javascript: after a tab and a newline inside", "\tjava\nscript:alert(1)"],
    ["data: in upper case", "DATA:text/html,x"],
    ["ftp: in upper case", "FTP://host/a.png"],
    ["file:", "file:///etc/passwd"],
    ["blob:", "blob:https://muse.example/abc"],
  ])("should reject an image address with %s", (_name, url) => {
    expect(readSnapshot(withAddress(url), pageUrl)).toMatchObject({ ok: false, reason: "bad-address" });
  });

  test("should reject a bad address of an asset", () => {
    expect(reason(withReveal({ photo: { url: "javascript:alert(1)" } }))).toBe("bad-address");
  });

  test("should reject an address that cannot be parsed at all", () => {
    expect(readSnapshot(withAddress("http://"), pageUrl)).toMatchObject({ ok: false, reason: "bad-address" });
  });

  describe("a story with narration", () => {
    const narrated = {
      ...story,
      narration: { assetId: "voice", startAtMs: 0, durationMs: 4000 },
      transcript: "A spoken line.",
    };
    const withNarration = (assets: Draft["assets"]): Draft => {
      const s = base();
      first(s).story = narrated;
      s.assets = assets;
      return s;
    };

    test("should reject a narration asset that assets does not hold", () => {
      expect(reason(withNarration({ other: { url: "/audio/v.mp3" } }))).toBe("missing-asset");
    });

    test("should accept the same story when the narration asset is present", () => {
      expect(reason(withNarration({ voice: { url: "/audio/v.mp3" } }))).toBe("accepted");
    });

    test("should reject a Memory Reveal asset that assets does not hold when the narration asset is present", () => {
      const s = withReveal({ voice: { url: "/audio/v.mp3" } });
      first(s).story = { ...revealStory("photo"), narration: narrated.narration, transcript: narrated.transcript };
      expect(reason(s)).toBe("missing-asset");
    });
  });

  describe("a second artwork after a valid first one", () => {
    test("should reject a second artwork with the same id as the first", () => {
      expect(reason(withSecond(artwork("a1")))).toBe("invalid-field");
    });

    test("should reject a third artwork that repeats the first, not the one before it", () => {
      const three = { ...base(), artworks: [artwork("a1"), artwork("a2"), artwork("a1")] };
      expect(reason(three)).toBe("invalid-field");
    });

    test("should reject a third artwork that repeats the second", () => {
      const three = { ...base(), artworks: [artwork("a1"), artwork("a2"), artwork("a2")] };
      expect(reason(three)).toBe("invalid-field");
    });

    test("should accept three artworks with different ids", () => {
      const three = { ...base(), artworks: [artwork("a1"), artwork("a2"), artwork("a3")] };
      expect(reason(three)).toBe("accepted");
    });

    test("should accept two artworks with different ids", () => {
      expect(reason(withSecond(artwork("a2")))).toBe("accepted");
    });

    test("should reject a javascript: image address", () => {
      const second = artwork("a2");
      second.image.url = "javascript:alert(1)";
      expect(reason(withSecond(second))).toBe("bad-address");
    });

    test("should reject an invalid story", () => {
      expect(reason(withSecond({ ...artwork("a2"), story: badStory }))).toBe("invalid-story");
    });

    test("should reject a story naming an asset that assets does not hold", () => {
      const second = { ...artwork("a2"), story: revealStory("missing") };
      expect(reason(withSecond(second, { photo: { url: "/img/p.svg" } }))).toBe("missing-asset");
    });
  });
});

describe("the sample exhibition", () => {
  test("should have the scenes of the reference story", () => {
    expect(sample().artworks[0]?.story.scenes).toEqual(fixture().scenes);
  });

  test("should have no narration", () => {
    const st = sample().artworks[0]?.story;
    expect(st?.narration).toBeUndefined();
    expect(st?.transcript).toBeUndefined();
  });

  test("should name only media addresses under /snapshots/media/", () => {
    const snap = sample();
    const urls = [snap.artworks[0]?.image.url ?? "", ...Object.values(snap.assets).map((a) => a.url)];
    expect(urls.length).toBeGreaterThanOrEqual(2);
    for (const url of urls) {
      expect(url.startsWith("/snapshots/media/")).toBe(true);
    }
  });
});

// Spec 005 FR-028: the narrated sample carries the whole reference story and its sound file.
describe("the narrated sample", () => {
  const narratedUrl = "https://muse.example/e/sample-narrated";

  test("should pass the snapshot check", () => {
    expect(readSnapshot(narratedJson, narratedUrl)).toMatchObject({ ok: true });
  });

  test("should carry the reference story as a whole, with its narration and transcript", () => {
    expect(narratedJson.artworks).toHaveLength(1);
    expect(narratedJson.artworks[0]?.story).toEqual(referenceJson);
  });

  test("should resolve the narration and the archival image to media addresses of the app", () => {
    expect(narratedJson.assets).toEqual({
      "reference-narration": { url: "/snapshots/media/the-chair-by-the-window-narration.mp3" },
      "reference-archival-photo": { url: "/snapshots/media/her-reading-letters.svg" },
    });
  });

  test("should name the same artwork image as the sample of 004", () => {
    expect(narratedJson.artworks[0]?.image).toEqual(sample().artworks[0]?.image);
  });
});
