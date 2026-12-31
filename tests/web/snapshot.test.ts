import { describe, expect, test } from "vitest";

import sampleJson from "../../apps/web/public/snapshots/exhibitions/sample-exhibition.json" with { type: "json" };
import narratedJson from "../../apps/web/public/snapshots/exhibitions/sample-narrated.json" with { type: "json" };
import { SnapshotReason } from "../../apps/web/src/enums/index.js";
import { isSnapshotAnswer, readSnapshot, sceneOf } from "../../apps/web/src/visitor-experience/snapshot.js";
import type { Snapshot } from "../../packages/contracts/src/snapshot.js";
import referenceJson from "../fixtures/stories/the-chair-by-the-window.json" with { type: "json" };
import { dark, minimal, slotOf } from "../gallery-layout/rooms.js";

// Spec 004 FR-003, FR-004, FR-005 (missing snapshot), AC-11, AC-13.
// Result shape (decided by the tests): { ok: true, snapshot } | { ok: false, reason }, with reason one of
// "not-object" | "version" | "unknown-field" | "invalid-field" | "invalid-story" | "missing-asset" | "bad-address";
// for "invalid-story" the story format's errors come as `storyErrors`.
const pageUrl = "https://muse.example/e/sample-exhibition";

type Obj = Record<string, unknown>;
type ArtworkDraft = { id: unknown; title: unknown; slotId: unknown; image: Obj; galleryImage: Obj; story?: unknown };
type Draft = {
  snapshotVersion: unknown;
  exhibition: Obj;
  template: Obj;
  artworks: ArtworkDraft[];
  assets: Record<string, Obj>;
  [key: string]: unknown;
};
type SampleFile = {
  exhibition: { title: string };
  template: { id: string; version: number };
  artworks: {
    title: string;
    slotId: string;
    image: { url: string; width: number; height: number };
    galleryImage: { url: string; width: number; height: number };
    story: { scenes: { id: string }[]; narration?: unknown; transcript?: unknown };
  }[];
  assets: Record<string, { url: string }>;
};
// A cast: only the first artwork of the sample has a story, which a JSON import types as a union of two shapes.
const sample = (): SampleFile => sampleJson as SampleFile;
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
// Each artwork id the tests use hangs in its own slot of minimal@1 (spec 006 FR-011).
const SLOT_OF_ARTWORK: Record<string, string> = { a1: "back-2", a2: "left-1", a3: "right-1" };
function artwork(id: string): ArtworkDraft {
  return {
    id,
    title: "Art",
    slotId: SLOT_OF_ARTWORK[id],
    image: { url: "/img/a.svg", width: 1600, height: 1000 },
    galleryImage: { url: "/img/a-gallery.svg", width: 800, height: 500 },
    story,
  };
}
function base(): Draft {
  return {
    snapshotVersion: 1,
    exhibition: { title: "Show", lang: "en" },
    template: { id: "minimal", version: 1 },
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

// Spec 006 FR-011: the room of the snapshot, and each artwork's slot and gallery image.
describe("readSnapshot, the room and the slots", () => {
  // Two artworks; the one at `changedIndex` gets the gallery image address `url`.
  const withGalleryAddress = (url: string, changedIndex: number): Draft => ({
    ...base(),
    artworks: [artwork("a1"), artwork("a2")].map((art, index) =>
      index === changedIndex ? { ...art, galleryImage: { ...art.galleryImage, url } } : art,
    ),
  });

  test("should accept the sample and return its room, and each artwork's slot and gallery image", () => {
    const input = sample();
    const result = readSnapshot(input, pageUrl);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.template).toEqual({ id: "minimal", version: 1 });
    expect(result.snapshot.artworks.map(({ slotId }) => slotId)).toEqual(["back-2", "left-1", "right-1"]);
    expect(result.snapshot.artworks.map(({ galleryImage }) => galleryImage)).toEqual(
      input.artworks.map(({ galleryImage }) => galleryImage),
    );
  });

  describe("a field of the room or of an artwork that is missing or of the wrong type", () => {
    const cases: [string, (s: Draft) => void][] = [
      ["template missing", (s) => Reflect.deleteProperty(s, "template")],
      ["template not an object", (s) => (s.template = "minimal@1" as unknown as Obj)],
      ["template.id missing", (s) => Reflect.deleteProperty(s.template, "id")],
      ["template.id a number", (s) => (s.template.id = 1)],
      ["template.version missing", (s) => Reflect.deleteProperty(s.template, "version")],
      ['template.version "1"', (s) => (s.template.version = "1")],
      ["template.version 1.5", (s) => (s.template.version = 1.5)],
      ["template.version 0", (s) => (s.template.version = 0)],
      ["slotId missing", (s) => Reflect.deleteProperty(first(s), "slotId")],
      ["slotId a number", (s) => (first(s).slotId = 2)],
      ["galleryImage missing", (s) => Reflect.deleteProperty(first(s), "galleryImage")],
      ["galleryImage.url missing", (s) => Reflect.deleteProperty(first(s).galleryImage, "url")],
      ["galleryImage.url a number", (s) => (first(s).galleryImage.url = 42)],
      ["galleryImage.width missing", (s) => Reflect.deleteProperty(first(s).galleryImage, "width")],
      ["galleryImage.width 0", (s) => (first(s).galleryImage.width = 0)],
      ["galleryImage.width 1.5", (s) => (first(s).galleryImage.width = 1.5)],
      ['galleryImage.width "800"', (s) => (first(s).galleryImage.width = "800")],
      ["galleryImage.height missing", (s) => Reflect.deleteProperty(first(s).galleryImage, "height")],
      ["galleryImage.height 0", (s) => (first(s).galleryImage.height = 0)],
      ["galleryImage.height 1.5", (s) => (first(s).galleryImage.height = 1.5)],
      ['galleryImage.height "500"', (s) => (first(s).galleryImage.height = "500")],
    ];
    test.each(cases)("should reject %s as an invalid field", (_name, change) => {
      const draft = base();
      change(draft);
      expect(reason(draft)).toBe(SnapshotReason.InvalidField);
    });
  });

  test.each([
    [2049, 1000],
    [1000, 2049],
  ])("should reject a gallery image of %i × %i, whose long edge is above 2048", (width, height) => {
    const draft = base();
    first(draft).galleryImage = { url: "/img/a-gallery.svg", width, height };
    expect(reason(draft)).toBe(SnapshotReason.InvalidField);
  });

  test.each([
    [2048, 1280],
    [1280, 2048],
  ])("should accept a gallery image of %i × %i, whose long edge is 2048", (width, height) => {
    const draft = base();
    first(draft).galleryImage = { url: "/img/a-gallery.svg", width, height };
    expect(reason(draft)).toBe("accepted");
  });

  test("should reject an unknown field in the template", () => {
    const draft = base();
    expect(reason(draft)).toBe("accepted");
    draft.template.extra = 1;
    expect(reason(draft)).toBe(SnapshotReason.UnknownField);
  });

  test("should reject an unknown field in a gallery image", () => {
    const draft = base();
    expect(reason(draft)).toBe("accepted");
    first(draft).galleryImage.extra = 1;
    expect(reason(draft)).toBe(SnapshotReason.UnknownField);
  });

  test.each([
    ["minimal", 2],
    ["dark", 2],
    ["__proto__", 1],
  ])("should reject the room %s in version %i as unknown", (id, version) => {
    expect(reason({ ...base(), template: { id, version } })).toBe(SnapshotReason.UnknownTemplate);
  });

  describe("the placements", () => {
    test("should reject a second artwork in the first one's slot", () => {
      expect(reason(withSecond({ ...artwork("a2"), slotId: "back-2" }))).toBe(SnapshotReason.BadLayout);
    });

    test("should reject three artworks of which the first and the third share a slot", () => {
      const three = { ...base(), artworks: [artwork("a1"), artwork("a2"), { ...artwork("a3"), slotId: "back-2" }] };
      expect(reason(three)).toBe(SnapshotReason.BadLayout);
    });

    test.each(["back-4", "__proto__"])("should reject the slot %s, which the room does not have", (slotId) => {
      const draft = base();
      first(draft).slotId = slotId;
      expect(reason(draft)).toBe(SnapshotReason.BadLayout);
    });

    test("should accept five artworks in the five slots of the room", () => {
      const slots = ["left-1", "back-1", "back-2", "back-3", "right-1"];
      const five = { ...base(), artworks: slots.map((slotId) => ({ ...artwork(`on-${slotId}`), slotId })) };
      expect(reason(five)).toBe("accepted");
    });

    test("should accept an exhibition with no artwork", () => {
      expect(reason({ ...base(), artworks: [] })).toBe("accepted");
    });
  });

  describe("the address of a gallery image", () => {
    const badAddresses: [string, string][] = [
      ["javascript:", "javascript:alert(1)"],
      ["data:", "data:image/svg+xml,<svg onload=alert(1)>"],
      ["javascript: in upper case", "JAVASCRIPT:alert(1)"],
      ["file: after leading spaces", "   file:///etc/passwd"],
    ];
    test.each(badAddresses)("should reject a gallery image address with %s in the first artwork", (_name, url) => {
      expect(reason(withGalleryAddress(url, 0))).toBe(SnapshotReason.BadAddress);
    });

    test.each(badAddresses)("should reject a gallery image address with %s in a later artwork", (_name, url) => {
      expect(reason(withGalleryAddress(url, 1))).toBe(SnapshotReason.BadAddress);
    });

    test("should accept an https gallery image address and a same-site one", () => {
      expect(reason(withGalleryAddress("https://cdn.example/a-gallery.jpg", 1))).toBe("accepted");
      expect(reason(withGalleryAddress("/snapshots/media/a-gallery.svg", 1))).toBe("accepted");
    });
  });
});

// Spec 006 FR-012.
describe("the sample exhibition's room", () => {
  test("should name the room minimal in version 1", () => {
    expect(sample().template).toEqual({ id: "minimal", version: 1 });
  });

  test("should hang three artworks, each in its own slot of minimal@1", () => {
    expect(sample().artworks.map(({ title, slotId }) => [title, slotId])).toEqual([
      ["The Chair by the Window", "back-2"],
      ["Harbour at Dawn", "left-1"],
      ["Three Pears", "right-1"],
    ]);
  });

  test("should have a gallery image wider than tall and one taller than wide", () => {
    const shapes = sample().artworks.map(({ galleryImage }) => Math.sign(galleryImage.width - galleryImage.height));
    expect(shapes).toContain(1);
    expect(shapes).toContain(-1);
  });

  test("should give each artwork a gallery image under /snapshots/media/, other than its story-size image, of at most 2048 px", () => {
    const { artworks } = sample();
    expect(artworks).toHaveLength(3);
    for (const { image, galleryImage } of artworks) {
      expect(galleryImage.url.startsWith("/snapshots/media/")).toBe(true);
      expect(galleryImage.url).not.toBe(image.url);
      expect(Math.max(galleryImage.width, galleryImage.height)).toBeLessThanOrEqual(2048);
    }
  });

  test("should give a story only to the first artwork", () => {
    expect(sample().artworks.map((artworkOfSample) => artworkOfSample.story !== undefined)).toEqual([
      true,
      false,
      false,
    ]);
  });
});

// Spec 007 FR-023: the exhibition's description, a text the snapshot may name.
describe("readSnapshot, the exhibition's description", () => {
  const withDescription = (description: unknown): Draft => {
    const draft = base();
    draft.exhibition.description = description;
    return draft;
  };

  test("should accept a description and return that text", () => {
    const description = "Rooms of morning light, and the letters kept in a wooden box.";
    expect(readSnapshot(withDescription(description), pageUrl)).toMatchObject({
      ok: true,
      snapshot: { exhibition: { title: "Show", lang: "en", description } },
    });
  });

  test("should accept an exhibition without a description and return none", () => {
    const result = readSnapshot(base(), pageUrl);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.exhibition).toEqual({ title: "Show", lang: "en" });
    expect(result.snapshot.exhibition).not.toHaveProperty("description");
  });

  test("should accept an empty description and return it empty", () => {
    expect(readSnapshot(withDescription(""), pageUrl)).toMatchObject({
      ok: true,
      snapshot: { exhibition: { description: "" } },
    });
  });

  test.each([
    ["a number", 5],
    ["null", null],
    ["a list", ["A description."]],
    ["an object", { text: "A description." }],
  ])("should reject %s as the description as an invalid field", (_name, description) => {
    expect(reason(withDescription(description))).toBe(SnapshotReason.InvalidField);
  });

  test.each([
    ["sample-exhibition", sampleJson],
    ["sample-narrated", narratedJson],
  ])("should accept the sample %s and return its description, which is not empty", (slug, file) => {
    expect(readSnapshot(file, `https://muse.example/e/${slug}`)).toMatchObject({
      ok: true,
      snapshot: { exhibition: { description: expect.stringMatching(/\S/) } },
    });
  });
});

// Spec 006 FR-005, FR-013: the room the 3D view draws, with each artwork hung by its gallery image.
describe("sceneOf", () => {
  const sampleSnapshot = (): Snapshot => {
    const result = readSnapshot(sample(), pageUrl);
    if (!result.ok) throw new Error("the sample is refused");
    return result.snapshot;
  };

  test("should give the room of minimal@1 for the sample", () => {
    expect(sceneOf(sampleSnapshot())?.template).toBe(minimal());
  });

  test("should hang the sample's three artworks in its order, in their slots, at their gallery images' proportions", () => {
    expect(sceneOf(sampleSnapshot())?.artworks).toEqual([
      {
        artworkId: "the-chair-by-the-window",
        slotId: "back-2",
        width: expect.closeTo(2.4),
        height: expect.closeTo(1.5),
        center: { x: 0, y: 1.6, z: -4 },
        normal: { x: 0, y: 0, z: 1 },
        imageUrl: "/snapshots/media/the-chair-by-the-window-gallery.svg",
      },
      {
        artworkId: "harbour-at-dawn",
        slotId: "left-1",
        width: expect.closeTo(9 / 7),
        height: expect.closeTo(1.8),
        center: { x: -6, y: 1.6, z: 0 },
        normal: { x: 1, y: 0, z: 0 },
        imageUrl: "/snapshots/media/harbour-at-dawn-gallery.svg",
      },
      {
        artworkId: "three-pears",
        slotId: "right-1",
        width: expect.closeTo(1.8),
        height: expect.closeTo(1.8),
        center: { x: 6, y: 1.6, z: 0 },
        normal: { x: -1, y: 0, z: 0 },
        imageUrl: "/snapshots/media/three-pears-gallery.svg",
      },
    ]);
  });

  test("should size each artwork by its gallery image, not by its story-size image", () => {
    const snapshot = sampleSnapshot();
    const artworks = snapshot.artworks.map((art) => ({ ...art, image: { ...art.image, width: 1000, height: 1000 } }));
    expect(sceneOf({ ...snapshot, artworks })?.artworks.map(({ width, height }) => ({ width, height }))).toEqual([
      { width: expect.closeTo(2.4), height: expect.closeTo(1.5) },
      { width: expect.closeTo(9 / 7), height: expect.closeTo(1.8) },
      { width: expect.closeTo(1.8), height: expect.closeTo(1.8) },
    ]);
  });

  test.each([
    ["dark", 2],
    ["minimal", 2],
  ])("should give null for the room %s@%i, which the lookup does not know", (id, version) => {
    expect(sceneOf({ ...sampleSnapshot(), template: { id, version } })).toBeNull();
  });

  test("should give null for two artworks in one slot", () => {
    const snapshot = sampleSnapshot();
    expect(
      sceneOf({ ...snapshot, artworks: snapshot.artworks.map((art) => ({ ...art, slotId: "back-2" })) }),
    ).toBeNull();
  });
});

// Spec 007b FR-004: a snapshot may name the realistic room dark@1, on the same terms as minimal@1 (AC-17).
describe("a snapshot in the room dark@1", () => {
  // Three artworks in slots of dark@1, two of which minimal@1 does not have.
  const inDark = (): Draft => ({
    ...base(),
    template: { id: "dark", version: 1 },
    artworks: [
      { ...artwork("a1"), slotId: "left-2" },
      { ...artwork("a2"), slotId: "back-3" },
      { ...artwork("a3"), slotId: "right-2" },
    ],
  });

  test("should accept it and keep the room dark in version 1", () => {
    const result = readSnapshot(inDark(), pageUrl);
    expect(result.ok ? result.snapshot.template : result.reason).toEqual({ id: "dark", version: 1 });
  });

  test("should reject it with one artwork moved to left-3, a slot dark@1 does not have, as a bad layout", () => {
    const draft = inDark();
    draft.artworks = draft.artworks.map((art, index) => (index === 1 ? { ...art, slotId: "left-3" } : art));
    expect(reason(draft)).toBe(SnapshotReason.BadLayout);
  });

  test("should give the room dark@1 and its hung artworks at their slots' centres", () => {
    const result = readSnapshot(inDark(), pageUrl);
    if (!result.ok) throw new Error(`the snapshot in dark@1 is refused: ${result.reason}`);
    const scene = sceneOf(result.snapshot);
    const template = dark();
    expect(scene?.template).toBe(template);
    expect(scene?.artworks.map(({ artworkId, slotId, center }) => ({ artworkId, slotId, center }))).toEqual(
      ["left-2", "back-3", "right-2"].map((slotId, index) => ({
        artworkId: `a${index + 1}`,
        slotId,
        center: slotOf(template, slotId).center,
      })),
    );
  });
});
