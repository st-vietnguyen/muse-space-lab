import { describe, expect, test } from "vitest";

import {
  AUDIO_PATH,
  exhibitionPathOf,
  IMAGES_PATH,
  NEW_EXHIBITION_PATH,
  studioViewOf,
} from "../../apps/web/src/creator-studio/studio-view.js";
import { StudioView } from "../../apps/web/src/enums/index.js";

// Spec 010 T005 (plan, "The website"; spec, "Assumptions"): which view of the creator area an address shows. The
// dashboard is /studio, the creation form /studio/new, an exhibition's editor /studio/exhibitions/<id>, with the id
// from the address. Which addresses are creator pages at all is `pageOf`'s (tests/web/page.test.ts). Result shape decided
// by the tests: `{ view }`, with `exhibitionId` for the editor.

const EXHIBITION_ID = "3b241101-e2bb-4255-8caf-4136c566a962";

describe("studioViewOf", () => {
  test("should give the dashboard for /studio", () => {
    expect(studioViewOf("/studio")).toStrictEqual({ view: StudioView.Dashboard });
  });

  test("should give the creation form for /studio/new", () => {
    expect(studioViewOf("/studio/new")).toStrictEqual({ view: StudioView.NewExhibition });
  });

  test("should give the editor of the exhibition whose id the address holds", () => {
    expect(studioViewOf(`/studio/exhibitions/${EXHIBITION_ID}`)).toStrictEqual({
      view: StudioView.Exhibition,
      exhibitionId: EXHIBITION_ID,
    });
  });
});

describe("the creator area's addresses", () => {
  test("should give /studio/new as the creation form's address", () => {
    expect(NEW_EXHIBITION_PATH).toBe("/studio/new");
  });

  test("should give /studio/exhibitions/<id> as an exhibition's editor address", () => {
    expect(exhibitionPathOf(EXHIBITION_ID)).toBe(`/studio/exhibitions/${EXHIBITION_ID}`);
  });
});

// Spec 011 T007, FR-018 (plan, "The website"; spec, "Assumptions"): the images page is /studio/images, exactly.

describe("studioViewOf for the images page", () => {
  test("should give the images page for /studio/images", () => {
    expect(studioViewOf("/studio/images")).toStrictEqual({ view: StudioView.Images });
  });

  test.each(["/studio/images/", "/studio/imagesx", "/studio/images/x", "/studio/Images"])(
    "should give no view for %j",
    (path) => {
      expect(studioViewOf(path)).toBeUndefined();
    },
  );

  test("should give /studio/images as the images page's address", () => {
    expect(IMAGES_PATH).toBe("/studio/images");
  });
});

// Spec 012 T011, FR-018 (plan, "The website"; spec, "Assumptions"): the narration page is /studio/audio, exactly.

describe("studioViewOf for the narration page", () => {
  test("should give the narration page for /studio/audio", () => {
    expect(studioViewOf("/studio/audio")).toStrictEqual({ view: StudioView.Audio });
  });

  test.each(["/studio/audio/", "/studio/audiox", "/studio/audio/x", "/studio/Audio"])(
    "should give no view for %j",
    (path) => {
      expect(studioViewOf(path)).toBeUndefined();
    },
  );

  test("should give /studio/audio as the narration page's address", () => {
    expect(AUDIO_PATH).toBe("/studio/audio");
  });
});
