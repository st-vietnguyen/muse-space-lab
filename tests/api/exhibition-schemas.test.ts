import { describe, expect, test } from "vitest";

import {
  exhibitionChangeSchema,
  exhibitionIdSchema,
  newExhibitionSchema,
} from "../../apps/api/src/exhibitions/exhibition-schemas.js";

// Spec 010 T004: the bodies and ids the exhibition routes accept (FR-005, FR-008). A title of 1 to 120 characters once
// the spaces around it are removed, stored without them; a description of 0 to 2000; the language `en` or `vi`; the
// room `minimal@1`, chosen on creation only; a change carries its revision. A missing field, a field the server does
// not know, and each field a creator must not set (the owner, the id, the status, the revision on creation, the room
// on a change) are refused. The bodies are written as they arrive on the wire: plain JSON values.

const EXHIBITION_ID = "3b241101-e2bb-4255-8caf-4136c566a962";
const OTHER_CREATOR_ID = "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70";

const NEW_EXHIBITION = {
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: "vi",
  template: "minimal@1",
};
const EXHIBITION_CHANGE = {
  title: "Autumn harbour",
  description: "Boats at rest, ink on paper.",
  lang: "en",
  revision: 3,
};

const TITLE_OF_120 = "t".repeat(120);
const DESCRIPTION_OF_2000 = "d".repeat(2000);

// The two body schemas share the rules of the fields a creator writes.
const BODY_SCHEMAS = [
  { name: "newExhibitionSchema", schema: newExhibitionSchema, body: NEW_EXHIBITION },
  { name: "exhibitionChangeSchema", schema: exhibitionChangeSchema, body: EXHIBITION_CHANGE },
];

describe.each(BODY_SCHEMAS)("$name", ({ schema, body }) => {
  const isAccepted = (changes: Record<string, unknown>) => schema.safeParse({ ...body, ...changes }).success;

  test("should accept the body and give it back with the same fields and values", () => {
    expect(schema.parse(body)).toStrictEqual(body);
  });

  test.each([
    { length: 1, title: "A" },
    { length: 120, title: TITLE_OF_120 },
  ])("should accept a title of $length characters", ({ title }) => {
    expect(isAccepted({ title })).toBe(true);
  });

  test.each([
    { case: "an empty title", title: "" },
    { case: "a title of 121 characters", title: `${TITLE_OF_120}t` },
    { case: "a title of spaces", title: "     " },
    { case: "a title of tabs, line breaks and spaces", title: " \t\n " },
    { case: "a title that is not text", title: 7 },
    { case: "a null title", title: null },
  ])("should refuse $case", ({ title }) => {
    expect(isAccepted({ title })).toBe(false);
  });

  test("should give the title without the spaces around it", () => {
    expect(schema.parse({ ...body, title: "  A  " }).title).toBe("A");
  });

  test("should accept a title of 120 characters with spaces around it, and give the 120 characters", () => {
    expect(schema.parse({ ...body, title: `  ${TITLE_OF_120}  ` }).title).toBe(TITLE_OF_120);
  });

  test.each([
    { length: 0, description: "" },
    { length: 2000, description: DESCRIPTION_OF_2000 },
  ])("should accept a description of $length characters", ({ description }) => {
    expect(isAccepted({ description })).toBe(true);
  });

  test.each([
    { case: "a description of 2001 characters", description: `${DESCRIPTION_OF_2000}d` },
    { case: "a description that is not text", description: 7 },
  ])("should refuse $case", ({ description }) => {
    expect(isAccepted({ description })).toBe(false);
  });

  // Postgres `text` cannot store U+0000 (SQLSTATE 22021): let through, it would be a 500, not invalid (FR-005).
  test.each([
    { case: "a title holding U+0000", changes: { title: "A\u0000" } },
    { case: "a description holding U+0000", changes: { description: "x\u0000" } },
  ])("should refuse $case", ({ changes }) => {
    expect(isAccepted(changes)).toBe(false);
  });

  test.each(["en", "vi"])("should accept the language %s", (lang) => {
    expect(isAccepted({ lang })).toBe(true);
  });

  test.each(["fr", "EN", "", "vi-VN", " vi"])("should refuse the language %j", (lang) => {
    expect(isAccepted({ lang })).toBe(false);
  });

  test.each(Object.keys(body))("should refuse the body without its field %s", (field) => {
    const withoutField = Object.fromEntries(Object.entries(body).filter(([name]) => name !== field));

    expect(schema.safeParse(withoutField).success).toBe(false);
  });

  test("should refuse a field it does not know", () => {
    expect(isAccepted({ color: "red" })).toBe(false);
  });

  test.each([
    { case: "null", value: null },
    { case: "an array", value: [body] },
    { case: "a text", value: JSON.stringify(body) },
  ])("should refuse a body that is $case", ({ value }) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("newExhibitionSchema", () => {
  test.each(["minimal", "dark@1", "minimal@2", ""])("should refuse the room %j", (template) => {
    expect(newExhibitionSchema.safeParse({ ...NEW_EXHIBITION, template }).success).toBe(false);
  });

  // Each alone: a schema that drops unknown fields instead of refusing them would let the body through.
  test.each([
    { field: "status", value: "published" },
    { field: "revision", value: 5 },
    { field: "ownerId", value: OTHER_CREATOR_ID },
    { field: "owner_id", value: OTHER_CREATOR_ID },
    { field: "id", value: EXHIBITION_ID },
  ])("should refuse a creation that sets $field to $value", ({ field, value }) => {
    expect(newExhibitionSchema.safeParse({ ...NEW_EXHIBITION, [field]: value }).success).toBe(false);
  });
});

describe("exhibitionChangeSchema", () => {
  test("should accept the revision 1", () => {
    expect(exhibitionChangeSchema.parse({ ...EXHIBITION_CHANGE, revision: 1 }).revision).toBe(1);
  });

  test.each([0, -1, 1.5, "1", null])("should refuse the revision %j", (revision) => {
    expect(exhibitionChangeSchema.safeParse({ ...EXHIBITION_CHANGE, revision }).success).toBe(false);
  });

  // Each alone, for the same reason as on creation; the room is chosen once, on creation (FR-005).
  test.each([
    { field: "status", value: "draft" },
    { field: "template", value: "minimal@1" },
    { field: "ownerId", value: OTHER_CREATOR_ID },
    { field: "owner_id", value: OTHER_CREATOR_ID },
    { field: "id", value: EXHIBITION_ID },
  ])("should refuse a change that sets $field to $value", ({ field, value }) => {
    expect(exhibitionChangeSchema.safeParse({ ...EXHIBITION_CHANGE, [field]: value }).success).toBe(false);
  });
});

describe("exhibitionIdSchema", () => {
  test("should accept a UUID and give it back", () => {
    expect(exhibitionIdSchema.parse(EXHIBITION_ID)).toBe(EXHIBITION_ID);
  });

  test.each([
    { case: "1", id: "1" },
    { case: "an empty id", id: "" },
    { case: "a UUID with a character more", id: `${EXHIBITION_ID}0` },
    { case: "a UUID with a character less", id: EXHIBITION_ID.slice(1) },
    { case: "a UUID with a space before it", id: ` ${EXHIBITION_ID}` },
    { case: "a UUID with a line break after it", id: `${EXHIBITION_ID}\n` },
    { case: "a UUID with a non-hexadecimal character", id: `g${EXHIBITION_ID.slice(1)}` },
    { case: "SQL text", id: "' or '1'='1" },
  ])("should refuse $case", ({ id }) => {
    expect(exhibitionIdSchema.safeParse(id).success).toBe(false);
  });
});
