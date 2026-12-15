import { describe, expect, test } from "vitest";

import { ExhibitionFault, ExhibitionStatus } from "../../packages/contracts/src/index.js";
import { decideChange, decideDeletion, decideRead, type StoredExhibition } from "../../packages/domain/src/index.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 010 FR-004, FR-006 to FR-008, FR-010: the pure rules behind every request for one exhibition (HLD §13.1,
// AC-13). An exhibition is the business of its owner only, and anything else is answered as not found, so the answer
// never tells whether another creator's exhibition exists; a change needs the stored revision; only a draft or
// unpublished exhibition can be deleted. Each result is exactly `{ isAllowed: true }` or `{ fault }`.

const CREATOR_ID = "6f1c2b0e-5a4d-4c3b-9e8f-7a6b5c4d3e2f";
const OTHER_CREATOR_ID = "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70";
const STORED_REVISION = 3;
const ALLOWED = { isAllowed: true };
const NOT_FOUND = { fault: ExhibitionFault.NotFound };

const ALL_STATUSES = [ExhibitionStatus.Draft, ExhibitionStatus.Published, ExhibitionStatus.Unpublished];
const DELETABLE_STATUSES = [ExhibitionStatus.Draft, ExhibitionStatus.Unpublished];

// Creator ids that are not the owner's: each must be refused for the owner's exhibition.
const NOT_THE_OWNER = [
  { who: "another creator", creatorId: OTHER_CREATOR_ID },
  { who: "the owner's id in upper case", creatorId: CREATOR_ID.toUpperCase() },
  { who: "an empty creator id", creatorId: "" },
];

// The owner's exhibition as stored, not deleted, in draft and at revision 3; a test changes one field from here.
const storedExhibition = (changes: Partial<StoredExhibition> = {}): StoredExhibition => ({
  ownerId: CREATOR_ID,
  status: ExhibitionStatus.Draft,
  revision: STORED_REVISION,
  isDeleted: false,
  ...changes,
});

describe("decideRead", () => {
  test.each(ALL_STATUSES)("should allow the owner to read their %s exhibition", (status) => {
    expect(decideRead(deepFreeze({ stored: storedExhibition({ status }), creatorId: CREATOR_ID }))).toStrictEqual(
      ALLOWED,
    );
  });

  test("should answer not found when there is no exhibition", () => {
    expect(decideRead(deepFreeze({ stored: undefined, creatorId: CREATOR_ID }))).toStrictEqual(NOT_FOUND);
  });

  test.each(NOT_THE_OWNER)("should answer not found to $who", ({ creatorId }) => {
    expect(decideRead(deepFreeze({ stored: storedExhibition(), creatorId }))).toStrictEqual(NOT_FOUND);
  });

  test.each(ALL_STATUSES)("should answer not found to the owner for their deleted %s exhibition", (status) => {
    expect(
      decideRead(deepFreeze({ stored: storedExhibition({ status, isDeleted: true }), creatorId: CREATOR_ID })),
    ).toStrictEqual(NOT_FOUND);
  });
});

describe("decideChange", () => {
  test.each(ALL_STATUSES)("should allow the owner to change their %s exhibition with the stored revision", (status) => {
    expect(
      decideChange(
        deepFreeze({ stored: storedExhibition({ status }), creatorId: CREATOR_ID, revision: STORED_REVISION }),
      ),
    ).toStrictEqual(ALLOWED);
  });

  test.each([
    { which: "a lower revision", revision: STORED_REVISION - 1 },
    { which: "a higher revision", revision: STORED_REVISION + 1 },
    { which: "revision 0", revision: 0 },
    { which: "a negative revision", revision: -STORED_REVISION },
  ])("should refuse $which ($revision) against stored revision 3 as revision changed", ({ revision }) => {
    expect(decideChange(deepFreeze({ stored: storedExhibition(), creatorId: CREATOR_ID, revision }))).toStrictEqual({
      fault: ExhibitionFault.RevisionChanged,
    });
  });

  test.each([STORED_REVISION, STORED_REVISION - 1])(
    "should answer not found, never revision changed, when there is no exhibition (revision %i)",
    (revision) => {
      expect(decideChange(deepFreeze({ stored: undefined, creatorId: CREATOR_ID, revision }))).toStrictEqual(NOT_FOUND);
    },
  );

  test.each(
    NOT_THE_OWNER.flatMap((intruder) =>
      [STORED_REVISION, STORED_REVISION + 1].map((revision) => ({ ...intruder, revision })),
    ),
  )("should answer not found, never revision changed, to $who with revision $revision", ({ creatorId, revision }) => {
    expect(decideChange(deepFreeze({ stored: storedExhibition(), creatorId, revision }))).toStrictEqual(NOT_FOUND);
  });

  test.each([STORED_REVISION, STORED_REVISION + 1])(
    "should answer not found, never revision changed, to the owner for their deleted exhibition (revision %i)",
    (revision) => {
      expect(
        decideChange(deepFreeze({ stored: storedExhibition({ isDeleted: true }), creatorId: CREATOR_ID, revision })),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});

describe("decideDeletion", () => {
  test.each(DELETABLE_STATUSES)("should allow the owner to delete their %s exhibition", (status) => {
    expect(decideDeletion(deepFreeze({ stored: storedExhibition({ status }), creatorId: CREATOR_ID }))).toStrictEqual(
      ALLOWED,
    );
  });

  test("should refuse to delete the owner's published exhibition as published", () => {
    expect(
      decideDeletion(
        deepFreeze({ stored: storedExhibition({ status: ExhibitionStatus.Published }), creatorId: CREATOR_ID }),
      ),
    ).toStrictEqual({ fault: ExhibitionFault.Published });
  });

  test("should answer not found when there is no exhibition", () => {
    expect(decideDeletion(deepFreeze({ stored: undefined, creatorId: CREATOR_ID }))).toStrictEqual(NOT_FOUND);
  });

  test.each(NOT_THE_OWNER.flatMap((intruder) => ALL_STATUSES.map((status) => ({ ...intruder, status }))))(
    "should answer not found, never published, to $who for a $status exhibition",
    ({ creatorId, status }) => {
      expect(decideDeletion(deepFreeze({ stored: storedExhibition({ status }), creatorId }))).toStrictEqual(NOT_FOUND);
    },
  );

  test.each(ALL_STATUSES)(
    "should answer not found, never published, to the owner for their deleted %s exhibition",
    (status) => {
      expect(
        decideDeletion(deepFreeze({ stored: storedExhibition({ status, isDeleted: true }), creatorId: CREATOR_ID })),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});
