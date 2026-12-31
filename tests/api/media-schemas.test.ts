import { describe, expect, test } from "vitest";

import { mediaUploadRequestSchema } from "../../apps/api/src/media/media-schemas.js";

// Spec 011 T006: the body of an upload request (FR-001). A file name of 1 to 255 characters once the spaces around it
// are removed, given without them, never holding U+0000; a type that is text, judged by the domain (so an unknown type
// is `unsupported-type`, not invalid); a size that is a whole number of at least 1, judged against the limits by the
// domain. A missing field and a field the server does not know are refused. The bodies are written as they arrive on
// the wire: plain JSON values.

const UPLOAD_REQUEST = { fileName: "harbour.jpg", type: "image/jpeg", size: 1_048_576 };

const NAME_OF_255 = "n".repeat(255);
// 255 UTF-16 code units: 127 characters outside the basic plane, two units each, and one more.
const NAME_OF_255_UNITS = `${"😀".repeat(127)}n`;

const isAccepted = (changes: Record<string, unknown>) =>
  mediaUploadRequestSchema.safeParse({ ...UPLOAD_REQUEST, ...changes }).success;

describe("mediaUploadRequestSchema", () => {
  test("should accept the body and give it back with the same fields and values", () => {
    expect(mediaUploadRequestSchema.parse(UPLOAD_REQUEST)).toStrictEqual(UPLOAD_REQUEST);
  });

  test.each([
    { length: 1, fileName: "a" },
    { length: 255, fileName: NAME_OF_255 },
    { length: "255 UTF-16 code units of", fileName: NAME_OF_255_UNITS },
  ])("should accept a file name of $length characters", ({ fileName }) => {
    expect(isAccepted({ fileName })).toBe(true);
  });

  test.each([
    { case: "an empty file name", fileName: "" },
    { case: "a file name of 256 characters", fileName: `${NAME_OF_255}n` },
    { case: "a file name of 256 UTF-16 code units", fileName: "😀".repeat(128) },
    { case: "a file name of spaces", fileName: "     " },
    { case: "a file name of tabs, line breaks and spaces", fileName: " \t\n " },
    { case: "a file name holding U+0000", fileName: "harbour\u0000.jpg" },
    { case: "a file name that is not text", fileName: 7 },
    { case: "a null file name", fileName: null },
  ])("should refuse $case", ({ fileName }) => {
    expect(isAccepted({ fileName })).toBe(false);
  });

  test("should give the file name without the spaces around it", () => {
    expect(mediaUploadRequestSchema.parse({ ...UPLOAD_REQUEST, fileName: "  harbour.jpg \n" }).fileName).toBe(
      "harbour.jpg",
    );
  });

  test("should accept a file name of 255 characters with spaces around it, and give the 255 characters", () => {
    expect(mediaUploadRequestSchema.parse({ ...UPLOAD_REQUEST, fileName: `  ${NAME_OF_255}  ` }).fileName).toBe(
      NAME_OF_255,
    );
  });

  // The domain answers these `unsupported-type` (FR-001); refused here, they would be answered `invalid`.
  test.each(["image/png", "image/webp", "image/svg+xml", "image/gif", "IMAGE/JPEG", "", "t".repeat(100)])(
    "should accept the type %j and give it back unchanged",
    (type) => {
      expect(mediaUploadRequestSchema.parse({ ...UPLOAD_REQUEST, type }).type).toBe(type);
    },
  );

  // Spec 012 FR-001: one schema for both kinds. The audio types, those the server accepts and those it does not, come
  // through as text; the domain judges them by the kind of the route.
  test.each(["audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/x-m4a", "audio/mp3", "AUDIO/MPEG"])(
    "should accept the audio type %j and give it back unchanged",
    (type) => {
      expect(mediaUploadRequestSchema.parse({ ...UPLOAD_REQUEST, fileName: "narration.mp3", type })).toStrictEqual({
        fileName: "narration.mp3",
        type,
        size: 1_048_576,
      });
    },
  );

  // The route gives the kind; a body that names one would choose the rules it is judged by.
  test.each(["audio", "image"])("should refuse a body that sets the kind to %j", (kind) => {
    expect(isAccepted({ kind })).toBe(false);
  });

  test.each([
    { case: "a type of 101 characters", type: "t".repeat(101) },
    { case: "a type that is not text", type: 7 },
    { case: "a null type", type: null },
  ])("should refuse $case", ({ type }) => {
    expect(isAccepted({ type })).toBe(false);
  });

  // The domain judges the size against 20 MB (FR-001): the schema lets a larger whole number through.
  test.each([1, 20_971_521])("should accept the size %j", (size) => {
    expect(mediaUploadRequestSchema.parse({ ...UPLOAD_REQUEST, size }).size).toBe(size);
  });

  test.each([0, -1, 1.5, 1_048_576.25, "1048576", null])("should refuse the size %j", (size) => {
    expect(isAccepted({ size })).toBe(false);
  });

  test.each(Object.keys(UPLOAD_REQUEST))("should refuse the body without its field %s", (field) => {
    const withoutField = Object.fromEntries(Object.entries(UPLOAD_REQUEST).filter(([name]) => name !== field));

    expect(mediaUploadRequestSchema.safeParse(withoutField).success).toBe(false);
  });

  // Each alone: a schema that drops unknown fields instead of refusing them would let the body through.
  test.each([
    { field: "color", value: "red" },
    { field: "ownerId", value: "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70" },
    { field: "status", value: "ready" },
    { field: "id", value: "3b241101-e2bb-4255-8caf-4136c566a962" },
  ])("should refuse a body that sets $field to $value", ({ field, value }) => {
    expect(isAccepted({ [field]: value })).toBe(false);
  });

  test.each([
    { case: "null", value: null },
    { case: "an array", value: [UPLOAD_REQUEST] },
    { case: "a text", value: JSON.stringify(UPLOAD_REQUEST) },
  ])("should refuse a body that is $case", ({ value }) => {
    expect(mediaUploadRequestSchema.safeParse(value).success).toBe(false);
  });
});
