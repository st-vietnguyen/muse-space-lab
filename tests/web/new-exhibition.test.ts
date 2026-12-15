import { describe, expect, test } from "vitest";

import { failureOf, newExhibitionOf } from "../../apps/web/src/creator-studio/new-exhibition.js";
import { CreationFailure } from "../../apps/web/src/enums/index.js";
import {
  ApiRefusal,
  ContentLanguage,
  ExhibitionFault,
  ExhibitionStatus,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";

// Spec 010 FR-014, FR-020 (plan, "The website"): what the creation form sends, and why a creation failed. The form sends
// nothing while the title is spaces only or no language is chosen; it sends the fields as typed, in the minimal room. A
// creation fails as unavailable, or as invalid for the server's refusal of the fields; a refusal of the sign-in is the
// creator area's to show, not the form's.

const FIELDS = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: ContentLanguage.Vietnamese,
};
const EXHIBITION = {
  ...FIELDS,
  id: "3b241101-e2bb-4255-8caf-4136c566a962",
  template: RoomTemplate.Minimal,
  status: ExhibitionStatus.Draft,
  revision: 1,
};

describe("newExhibitionOf", () => {
  test("should give the fields as typed, in the minimal room", () => {
    expect(newExhibitionOf(FIELDS)).toStrictEqual({ ...FIELDS, template: RoomTemplate.Minimal });
  });

  test("should give an exhibition with an empty description", () => {
    expect(newExhibitionOf({ ...FIELDS, description: "" })).toStrictEqual({
      ...FIELDS,
      description: "",
      template: RoomTemplate.Minimal,
    });
  });

  test.each(["", "   "])("should give nothing to send for the title %j", (title) => {
    expect(newExhibitionOf({ ...FIELDS, title })).toBeUndefined();
  });

  test("should give nothing to send without a language", () => {
    expect(newExhibitionOf({ ...FIELDS, lang: undefined })).toBeUndefined();
  });
});

describe("failureOf", () => {
  test.each([
    ["no answer yet", undefined],
    ["a created exhibition", EXHIBITION],
    ["a refusal as not signed in", { refusal: ApiRefusal.NotSignedIn }],
    ["a refusal as not invited", { refusal: ApiRefusal.NotInvited }],
  ])("should give no failure for %s", (_name, result) => {
    expect(failureOf(result)).toBeUndefined();
  });

  test("should give invalid for the server's refusal of the fields", () => {
    expect(failureOf({ fault: ExhibitionFault.Invalid })).toBe(CreationFailure.Invalid);
  });

  test.each([ExhibitionFault.NotFound, ExhibitionFault.RevisionChanged, ExhibitionFault.Published])(
    "should give unavailable for the fault %s, which a creation never gets",
    (fault) => {
      expect(failureOf({ fault })).toBe(CreationFailure.Unavailable);
    },
  );

  test("should give unavailable for an unavailable server", () => {
    expect(failureOf({ isUnavailable: true })).toBe(CreationFailure.Unavailable);
  });
});
