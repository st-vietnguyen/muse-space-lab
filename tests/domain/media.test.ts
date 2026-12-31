import { describe, expect, test } from "vitest";

import {
  AudioType,
  ImageType,
  ImageVariant,
  MediaFailure,
  MediaFault,
  MediaKind,
  MediaStatus,
  VARIANT_LONG_EDGES,
} from "../../packages/contracts/src/index.js";
import {
  checkAudio,
  checkOriginal,
  copySizeOf,
  decideMediaRead,
  decideProcessing,
  decideUploadRequest,
  decideUse,
  durationMsOf,
  isOverQuota,
  isUploadOver,
  statusAt,
  type StoredMedia,
  usedBytesOf,
} from "../../packages/domain/src/index.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 011 FR-001, FR-003, FR-005 to FR-008, FR-011, FR-012, and spec 012 FR-001, FR-003, FR-005, FR-009, FR-012 to
// FR-014: the pure rules behind every media request (AC-13). A media file is the business of its owner only, and only
// as the kind it is: another creator's file, or a file asked for as the other kind, is answered as not found, whatever
// its state; the limits hold at their exact value and refuse one past it; an audio file needs room for its original
// and its public copy; the 10 minutes of processing and the 15 minutes after an upload address expired are measured
// against the `now` given. Each result is exactly `{ isAllowed: true }` (with `isSoft` for `checkOriginal`),
// `{ fault }` or `{ failure }`. The limits are written here as plain numbers, so a wrong limit in the contracts fails
// a test.

const CREATOR_ID = "6f1c2b0e-5a4d-4c3b-9e8f-7a6b5c4d3e2f";
const OTHER_CREATOR_ID = "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70";
const FILE_NAME = "night-garden.jpg";

const TWENTY_MB = 20 * 1024 * 1024;
const QUOTA_BYTES = 200 * 1024 * 1024;
const FIVE_MINUTES_MS = 300_000;
const TEN_MINUTES_MS = 600_000;
const SETTLE_MARGIN_MS = 900_000;
const UPLOAD_WINDOW_MS = 900_000;

const NOW = new Date("2026-12-16T12:00:00.000Z");
const ALLOWED = { isAllowed: true };
const NOT_FOUND = { fault: MediaFault.NotFound };

// A time `milliseconds` after `NOW` (before it when negative).
const atOffset = (milliseconds: number): Date => new Date(NOW.getTime() + milliseconds);

const IMAGE_TYPES = Object.values(ImageType);
const AUDIO_TYPES = Object.values(AudioType);

// Each kind with the other kind: a file of the kind `stored`, asked for as `asked`.
const OTHER_KINDS = [
  { stored: MediaKind.Image, asked: MediaKind.Audio },
  { stored: MediaKind.Audio, asked: MediaKind.Image },
];
const FAILURES_OTHER_THAN_PROCESSING = Object.values(MediaFailure).filter(
  (failure) => failure !== MediaFailure.ProcessingFailed,
);

// Creator ids that are not the owner's: each must be answered as for an image that does not exist.
const NOT_THE_OWNER = [
  { who: "another creator", creatorId: OTHER_CREATOR_ID },
  { who: "the owner's id in upper case", creatorId: CREATOR_ID.toUpperCase() },
  { who: "an empty creator id", creatorId: "" },
];

// The owner's image as stored, waiting for its upload whose address expires 15 minutes after `NOW`; a test changes
// fields from here.
const storedImage = (changes: Partial<StoredMedia> = {}): StoredMedia => ({
  kind: MediaKind.Image,
  ownerId: CREATOR_ID,
  status: MediaStatus.Pending,
  failure: null,
  declaredSize: 2_000_000,
  size: null,
  variantsSize: 0,
  processingStartedAt: null,
  uploadExpiresAt: atOffset(UPLOAD_WINDOW_MS),
  ...changes,
});

const processingFor = (milliseconds: number): Partial<StoredMedia> => ({
  status: MediaStatus.Processing,
  uploadExpiresAt: atOffset(-UPLOAD_WINDOW_MS),
  processingStartedAt: atOffset(-milliseconds),
});

const READY: Partial<StoredMedia> = {
  status: MediaStatus.Ready,
  size: 2_000_000,
  variantsSize: 600_000,
  uploadExpiresAt: atOffset(-2 * UPLOAD_WINDOW_MS),
  processingStartedAt: atOffset(-UPLOAD_WINDOW_MS),
};

const failedWith = (failure: MediaFailure): Partial<StoredMedia> => ({
  status: MediaStatus.Failed,
  failure,
  size: failure === MediaFailure.NotUploaded ? null : 2_000_000,
  uploadExpiresAt: atOffset(-2 * UPLOAD_WINDOW_MS),
  processingStartedAt: failure === MediaFailure.NotUploaded ? null : atOffset(-UPLOAD_WINDOW_MS),
});

// Every state `statusAt` can answer, with FR-007's answer to a confirm and to a retry by the owner.
const STATES = [
  { state: "pending", changes: {}, confirm: ALLOWED, retry: { fault: MediaFault.NotUploaded } },
  {
    state: "processing for 1 minute",
    changes: processingFor(60_000),
    confirm: { fault: MediaFault.Processing },
    retry: { fault: MediaFault.Processing },
  },
  {
    state: "processing for exactly 10 minutes",
    changes: processingFor(TEN_MINUTES_MS),
    confirm: { fault: MediaFault.Processing },
    retry: { fault: MediaFault.Processing },
  },
  {
    state: "processing for 10 minutes and 1 ms",
    changes: processingFor(TEN_MINUTES_MS + 1),
    confirm: { fault: MediaFault.AlreadyProcessed },
    retry: ALLOWED,
  },
  {
    state: "ready",
    changes: READY,
    confirm: { fault: MediaFault.AlreadyProcessed },
    retry: { fault: MediaFault.AlreadyProcessed },
  },
  {
    state: `failed ${MediaFailure.ProcessingFailed}`,
    changes: failedWith(MediaFailure.ProcessingFailed),
    confirm: { fault: MediaFault.AlreadyProcessed },
    retry: ALLOWED,
  },
  ...FAILURES_OTHER_THAN_PROCESSING.map((failure) => ({
    state: `failed ${failure}`,
    changes: failedWith(failure),
    confirm: { fault: MediaFault.NotRetryable },
    retry: { fault: MediaFault.NotRetryable },
  })),
];

const NOT_READY_STATES = STATES.filter(({ state }) => state !== "ready");

// The owner's file of the kind given, as `storedImage` with the changes given.
const storedFileOf = (kind: MediaKind, changes: Partial<StoredMedia> = {}): StoredMedia =>
  storedImage({ ...changes, kind });

// The owner's file of each kind in every state of `STATES`.
const STATES_OF_EACH_KIND = Object.values(MediaKind).flatMap((kind) => STATES.map((state) => ({ ...state, kind })));

// The owner's file of each kind in every state, asked for as the other kind.
const STATES_ASKED_AS_THE_OTHER_KIND = OTHER_KINDS.flatMap((kinds) =>
  STATES.map(({ state, changes }) => ({ ...kinds, state, changes })),
);

describe("decideUploadRequest", () => {
  // An upload request of a 1,000,000-byte JPEG image with nothing stored; `type` is any string the page sends.
  const requestOf = ({
    kind = MediaKind.Image,
    type = ImageType.Jpeg,
    size = 1_000_000,
    usedBytes = 0,
  }: {
    kind?: MediaKind;
    type?: string;
    size?: number;
    usedBytes?: number;
  }) => deepFreeze({ kind, request: { fileName: FILE_NAME, type, size }, usedBytes });

  // An upload request of a 1,000,000-byte MP3 narration file with nothing stored.
  const audioRequestOf = (changes: { type?: string; size?: number; usedBytes?: number }) =>
    requestOf({ kind: MediaKind.Audio, type: AudioType.Mpeg, ...changes });

  test.each(IMAGE_TYPES.flatMap((type) => [1, TWENTY_MB].map((size) => ({ type, size }))))(
    "should allow $type of $size bytes",
    ({ type, size }) => {
      expect(decideUploadRequest(requestOf({ type, size }))).toStrictEqual(ALLOWED);
    },
  );

  test.each(IMAGE_TYPES)("should refuse %s one byte over 20 MB as too large", (type) => {
    expect(decideUploadRequest(requestOf({ type, size: TWENTY_MB + 1 }))).toStrictEqual({
      fault: MediaFault.TooLarge,
    });
  });

  test.each([
    { which: "SVG", type: "image/svg+xml" },
    { which: "GIF", type: "image/gif" },
    { which: "HEIC", type: "image/heic" },
    { which: "an empty type", type: "" },
    { which: "JPEG in upper case", type: "IMAGE/JPEG" },
    { which: "JPEG with a leading space", type: " image/jpeg" },
    { which: "JPEG with a parameter", type: "image/jpeg; charset=binary" },
    { which: "the short JPEG name", type: "image/jpg" },
    { which: "the enum member's name", type: "Jpeg" },
    { which: "a name every object has", type: "constructor" },
    { which: "the prototype's name", type: "__proto__" },
  ])("should refuse $which ($type) as an unsupported type", ({ type }) => {
    expect(decideUploadRequest(requestOf({ type }))).toStrictEqual({ fault: MediaFault.UnsupportedType });
  });

  test.each([
    { which: "a size of 0", size: 0 },
    { which: "a negative size", size: -1 },
    { which: "a fractional size", size: 1.5 },
    { which: "a fractional size over 20 MB", size: TWENTY_MB + 0.5 },
    { which: "a size that is not a number", size: Number.NaN },
    { which: "an infinite size", size: Number.POSITIVE_INFINITY },
  ])("should refuse $which as invalid", ({ size }) => {
    expect(decideUploadRequest(requestOf({ size }))).toStrictEqual({ fault: MediaFault.Invalid });
  });

  test.each([
    { which: "an invalid size", size: 0 },
    { which: "a size over 20 MB", size: TWENTY_MB + 1 },
  ])("should refuse an SVG of $which as an unsupported type first", ({ size }) => {
    expect(decideUploadRequest(requestOf({ type: "image/svg+xml", size }))).toStrictEqual({
      fault: MediaFault.UnsupportedType,
    });
  });

  test("should refuse a file one byte over 20 MB as too large even when the quota is full", () => {
    expect(decideUploadRequest(requestOf({ size: TWENTY_MB + 1, usedBytes: QUOTA_BYTES }))).toStrictEqual({
      fault: MediaFault.TooLarge,
    });
  });

  test("should refuse an upload that takes the storage one byte over 200 MB as over quota", () => {
    expect(decideUploadRequest(requestOf({ size: 1_001, usedBytes: QUOTA_BYTES - 1_000 }))).toStrictEqual({
      fault: MediaFault.OverQuota,
    });
  });

  test("should allow an upload that takes the storage to exactly 200 MB", () => {
    expect(decideUploadRequest(requestOf({ size: 1_000, usedBytes: QUOTA_BYTES - 1_000 }))).toStrictEqual(ALLOWED);
  });

  describe("of audio", () => {
    test.each(AUDIO_TYPES.flatMap((type) => [1, TWENTY_MB].map((size) => ({ type, size }))))(
      "should allow $type of $size bytes",
      ({ type, size }) => {
        expect(decideUploadRequest(audioRequestOf({ type, size }))).toStrictEqual(ALLOWED);
      },
    );

    test.each(AUDIO_TYPES)("should refuse %s one byte over 20 MB as too large", (type) => {
      expect(decideUploadRequest(audioRequestOf({ type, size: TWENTY_MB + 1 }))).toStrictEqual({
        fault: MediaFault.TooLarge,
      });
    });

    test.each([
      { which: "WAV", type: "audio/wav" },
      { which: "WAV by its other name", type: "audio/x-wav" },
      { which: "the browser's M4A name, which only the page maps", type: "audio/x-m4a" },
      { which: "the short M4A name", type: "audio/m4a" },
      { which: "the short MP3 name", type: "audio/mp3" },
      { which: "MP4 video", type: "video/mp4" },
      { which: "a JPEG image", type: ImageType.Jpeg },
      { which: "an empty type", type: "" },
      { which: "MP3 in upper case", type: "AUDIO/MPEG" },
      { which: "MP3 with a parameter", type: "audio/mpeg; codecs=mp3" },
      { which: "the enum member's name", type: "Mpeg" },
      { which: "the prototype's name", type: "__proto__" },
    ])("should refuse $which ($type) as an unsupported type", ({ type }) => {
      expect(decideUploadRequest(audioRequestOf({ type }))).toStrictEqual({ fault: MediaFault.UnsupportedType });
    });

    test.each(AUDIO_TYPES)("should refuse %s asked for as an image as an unsupported type", (type) => {
      expect(decideUploadRequest(requestOf({ kind: MediaKind.Image, type }))).toStrictEqual({
        fault: MediaFault.UnsupportedType,
      });
    });

    test.each([
      { which: "a size of 0", size: 0 },
      { which: "a negative size", size: -1 },
      { which: "a fractional size", size: 1.5 },
    ])("should refuse $which as invalid", ({ size }) => {
      expect(decideUploadRequest(audioRequestOf({ size }))).toStrictEqual({ fault: MediaFault.Invalid });
    });

    test("should refuse WAV of an invalid size as an unsupported type first", () => {
      expect(decideUploadRequest(audioRequestOf({ type: "audio/wav", size: 0 }))).toStrictEqual({
        fault: MediaFault.UnsupportedType,
      });
    });

    test("should refuse a file one byte over 20 MB as too large even when the quota is full", () => {
      expect(decideUploadRequest(audioRequestOf({ size: TWENTY_MB + 1, usedBytes: QUOTA_BYTES }))).toStrictEqual({
        fault: MediaFault.TooLarge,
      });
    });

    test("should refuse a file whose original and copy take the storage one byte over 200 MB as over quota", () => {
      expect(decideUploadRequest(audioRequestOf({ size: 1_000, usedBytes: QUOTA_BYTES - 2_000 + 1 }))).toStrictEqual({
        fault: MediaFault.OverQuota,
      });
    });

    test("should allow a file whose original and copy take the storage to exactly 200 MB", () => {
      expect(decideUploadRequest(audioRequestOf({ size: 1_000, usedBytes: QUOTA_BYTES - 2_000 }))).toStrictEqual(
        ALLOWED,
      );
    });

    test("should refuse a file that fits the quota once but not twice as over quota", () => {
      expect(decideUploadRequest(audioRequestOf({ size: 1_000, usedBytes: QUOTA_BYTES - 1_000 }))).toStrictEqual({
        fault: MediaFault.OverQuota,
      });
    });
  });
});

describe("checkOriginal", () => {
  // What the server read from a stored original: `format` is the type read from its content, `undefined` when it is
  // not an image.
  type Original = {
    declaredType: ImageType;
    size: number;
    format: string | undefined;
    width: number;
    height: number;
    usedBytesOthers: number;
  };

  // A valid 4000 × 3000 JPEG of 1,000,000 bytes, declared JPEG, with nothing else stored.
  const VALID_ORIGINAL: Original = {
    declaredType: ImageType.Jpeg,
    size: 1_000_000,
    format: ImageType.Jpeg,
    width: 4000,
    height: 3000,
    usedBytesOthers: 0,
  };

  const originalOf = (changes: Partial<Original> = {}) => deepFreeze({ ...VALID_ORIGINAL, ...changes });

  test.each(IMAGE_TYPES)("should allow a %s read as the type it was declared, without the warning", (type) => {
    expect(checkOriginal(originalOf({ declaredType: type, format: type }))).toStrictEqual({
      isAllowed: true,
      isSoft: false,
    });
  });

  test("should allow a file of exactly 20 MB", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB }))).toStrictEqual({ isAllowed: true, isSoft: false });
  });

  test("should reject a file one byte over 20 MB as too large", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB + 1 }))).toStrictEqual({ failure: MediaFailure.TooLarge });
  });

  test("should reject a file that is both too large and an SVG as too large", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB + 1, format: "svg" }))).toStrictEqual({
      failure: MediaFailure.TooLarge,
    });
  });

  test("should reject a file that is both too large and of too many pixels as too large", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB + 1, width: 14_041, height: 3_561 }))).toStrictEqual({
      failure: MediaFailure.TooLarge,
    });
  });

  test("should reject a file that is both too large and over quota as too large", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB + 1, usedBytesOthers: QUOTA_BYTES }))).toStrictEqual({
      failure: MediaFailure.TooLarge,
    });
  });

  test("should reject a file that is both too large and unreadable as too large", () => {
    expect(checkOriginal(originalOf({ size: TWENTY_MB + 1, format: undefined }))).toStrictEqual({
      failure: MediaFailure.TooLarge,
    });
  });

  test("should reject a file with no format read from it as unreadable", () => {
    expect(checkOriginal(originalOf({ format: undefined }))).toStrictEqual({ failure: MediaFailure.Unreadable });
  });

  test.each(["svg", "gif", "heif", "tiff", "pdf"])(
    "should reject a file read as %s as an unsupported type",
    (format) => {
      expect(checkOriginal(originalOf({ format }))).toStrictEqual({ failure: MediaFailure.UnsupportedType });
    },
  );

  test("should reject an SVG declared JPEG as an unsupported type, not a type mismatch", () => {
    expect(checkOriginal(originalOf({ declaredType: ImageType.Jpeg, format: "svg" }))).toStrictEqual({
      failure: MediaFailure.UnsupportedType,
    });
  });

  test("should reject a file that is both an SVG and of too many pixels as an unsupported type", () => {
    expect(checkOriginal(originalOf({ format: "svg", width: 14_041, height: 3_561 }))).toStrictEqual({
      failure: MediaFailure.UnsupportedType,
    });
  });

  test("should reject a file that is both an SVG and too small as an unsupported type", () => {
    expect(checkOriginal(originalOf({ format: "svg", width: 800, height: 600 }))).toStrictEqual({
      failure: MediaFailure.UnsupportedType,
    });
  });

  test.each(
    IMAGE_TYPES.flatMap((declaredType) =>
      IMAGE_TYPES.filter((format) => format !== declaredType).map((format) => ({ declaredType, format })),
    ),
  )("should reject a $format declared $declaredType as a type mismatch", ({ declaredType, format }) => {
    expect(checkOriginal(originalOf({ declaredType, format }))).toStrictEqual({ failure: MediaFailure.TypeMismatch });
  });

  test("should reject a PNG declared JPEG that also has too many pixels as a type mismatch", () => {
    expect(
      checkOriginal(originalOf({ declaredType: ImageType.Jpeg, format: ImageType.Png, width: 14_041, height: 3_561 })),
    ).toStrictEqual({ failure: MediaFailure.TypeMismatch });
  });

  test("should reject a PNG declared JPEG that is also too small as a type mismatch", () => {
    expect(
      checkOriginal(originalOf({ declaredType: ImageType.Jpeg, format: ImageType.Png, width: 800, height: 600 })),
    ).toStrictEqual({ failure: MediaFailure.TypeMismatch });
  });

  test.each([
    { width: 10_000, height: 5_000 },
    { width: 5_000, height: 10_000 },
  ])("should allow exactly 50,000,000 pixels ($width × $height)", ({ width, height }) => {
    expect(checkOriginal(originalOf({ width, height }))).toStrictEqual({ isAllowed: true, isSoft: false });
  });

  test.each([
    { width: 14_041, height: 3_561 },
    { width: 3_561, height: 14_041 },
  ])("should reject 50,000,001 pixels ($width × $height) as too many pixels", ({ width, height }) => {
    expect(checkOriginal(originalOf({ width, height }))).toStrictEqual({ failure: MediaFailure.TooManyPixels });
  });

  test("should reject too many pixels before the quota", () => {
    expect(checkOriginal(originalOf({ width: 14_041, height: 3_561, usedBytesOthers: QUOTA_BYTES }))).toStrictEqual({
      failure: MediaFailure.TooManyPixels,
    });
  });

  test.each([
    { orientation: "landscape", width: 1199, height: 800 },
    { orientation: "portrait", width: 800, height: 1199 },
    { orientation: "square", width: 1199, height: 1199 },
  ])("should reject a $orientation image with a long edge of 1199 px as too small", ({ width, height }) => {
    expect(checkOriginal(originalOf({ width, height }))).toStrictEqual({ failure: MediaFailure.TooSmall });
  });

  test.each([
    { orientation: "landscape", width: 1200, height: 800 },
    { orientation: "portrait", width: 800, height: 1200 },
    { orientation: "landscape", width: 2047, height: 1000 },
    { orientation: "portrait", width: 1000, height: 2047 },
  ])("should allow a $orientation image of $width × $height with the warning", ({ width, height }) => {
    expect(checkOriginal(originalOf({ width, height }))).toStrictEqual({ isAllowed: true, isSoft: true });
  });

  test.each([
    { orientation: "landscape", width: 2048, height: 1000 },
    { orientation: "portrait", width: 1000, height: 2048 },
  ])("should allow a $orientation image of $width × $height without the warning", ({ width, height }) => {
    expect(checkOriginal(originalOf({ width, height }))).toStrictEqual({ isAllowed: true, isSoft: false });
  });

  test("should reject a file that takes the storage one byte over 200 MB as over quota", () => {
    expect(checkOriginal(originalOf({ size: 1_001, usedBytesOthers: QUOTA_BYTES - 1_000 }))).toStrictEqual({
      failure: MediaFailure.OverQuota,
    });
  });

  test("should allow a file that takes the storage to exactly 200 MB", () => {
    expect(checkOriginal(originalOf({ size: 1_000, usedBytesOthers: QUOTA_BYTES - 1_000 }))).toStrictEqual({
      isAllowed: true,
      isSoft: false,
    });
  });

  test("should reject a file that is both too small and over quota as too small", () => {
    expect(
      checkOriginal(originalOf({ width: 800, height: 600, size: 1_001, usedBytesOthers: QUOTA_BYTES - 1_000 })),
    ).toStrictEqual({ failure: MediaFailure.TooSmall });
  });
});

describe("checkAudio", () => {
  // What the server read from a stored audio original: `format` is the type read from its content (a name that is not
  // an `AudioType` for other audio), `undefined` when no reader knows it; `durationMs` the length measured, if any.
  type AudioOriginal = {
    declaredType: AudioType;
    size: number;
    format: string | undefined;
    durationMs: number | undefined;
    usedBytesOthers: number;
  };

  // A valid MP3 of 1,000,000 bytes and one minute, declared MP3, with nothing else stored.
  const VALID_AUDIO: AudioOriginal = {
    declaredType: AudioType.Mpeg,
    size: 1_000_000,
    format: AudioType.Mpeg,
    durationMs: 60_000,
    usedBytesOthers: 0,
  };

  const audioOf = (changes: Partial<AudioOriginal> = {}) => deepFreeze({ ...VALID_AUDIO, ...changes });

  test.each(AUDIO_TYPES)("should allow a %s read as the type it was declared", (type) => {
    expect(checkAudio(audioOf({ declaredType: type, format: type }))).toStrictEqual(ALLOWED);
  });

  test("should allow a file of exactly 20 MB", () => {
    expect(checkAudio(audioOf({ size: TWENTY_MB }))).toStrictEqual(ALLOWED);
  });

  test("should reject a file one byte over 20 MB as too large", () => {
    expect(checkAudio(audioOf({ size: TWENTY_MB + 1 }))).toStrictEqual({ failure: MediaFailure.TooLarge });
  });

  test.each([
    { which: "WAV", changes: { format: "audio/wav" } },
    { which: "unreadable", changes: { format: undefined } },
    { which: "too long", changes: { durationMs: FIVE_MINUTES_MS + 1 } },
    { which: "over quota", changes: { usedBytesOthers: QUOTA_BYTES } },
  ])("should reject a file that is both too large and $which as too large", ({ changes }) => {
    expect(checkAudio(audioOf({ size: TWENTY_MB + 1, ...changes }))).toStrictEqual({
      failure: MediaFailure.TooLarge,
    });
  });

  test("should reject a file with no format read from it as unreadable", () => {
    expect(checkAudio(audioOf({ format: undefined }))).toStrictEqual({ failure: MediaFailure.Unreadable });
  });

  test("should reject a file with no format and no length as unreadable", () => {
    expect(checkAudio(audioOf({ format: undefined, durationMs: undefined }))).toStrictEqual({
      failure: MediaFailure.Unreadable,
    });
  });

  test.each(["audio/wav", "audio/flac", "audio/ogg", "video/mp4", ImageType.Jpeg, "", "Mpeg"])(
    "should reject a file read as %j as an unsupported type",
    (format) => {
      expect(checkAudio(audioOf({ format }))).toStrictEqual({ failure: MediaFailure.UnsupportedType });
    },
  );

  test.each([
    { which: "too long", changes: { durationMs: FIVE_MINUTES_MS + 1 } },
    { which: "of no length", changes: { durationMs: undefined } },
    { which: "over quota", changes: { usedBytesOthers: QUOTA_BYTES } },
  ])("should reject a WAV declared MP3 that is also $which as an unsupported type", ({ changes }) => {
    expect(checkAudio(audioOf({ format: "audio/wav", ...changes }))).toStrictEqual({
      failure: MediaFailure.UnsupportedType,
    });
  });

  test.each([
    { declaredType: AudioType.Mpeg, format: AudioType.Mp4 },
    { declaredType: AudioType.Mp4, format: AudioType.Mpeg },
  ])("should reject a $format declared $declaredType as a type mismatch", ({ declaredType, format }) => {
    expect(checkAudio(audioOf({ declaredType, format }))).toStrictEqual({ failure: MediaFailure.TypeMismatch });
  });

  test.each([
    { which: "too long", changes: { durationMs: FIVE_MINUTES_MS + 1 } },
    { which: "of no length", changes: { durationMs: undefined } },
    { which: "over quota", changes: { usedBytesOthers: QUOTA_BYTES } },
  ])("should reject an M4A declared MP3 that is also $which as a type mismatch", ({ changes }) => {
    expect(checkAudio(audioOf({ declaredType: AudioType.Mpeg, format: AudioType.Mp4, ...changes }))).toStrictEqual({
      failure: MediaFailure.TypeMismatch,
    });
  });

  test.each([
    { which: "no length", durationMs: undefined },
    { which: "a length of 0", durationMs: 0 },
    { which: "a negative length", durationMs: -1_000 },
    { which: "a fractional length", durationMs: 1_000.5 },
    { which: "a length that is not a number", durationMs: Number.NaN },
    { which: "an infinite length", durationMs: Number.POSITIVE_INFINITY },
  ])("should reject a file of $which as unreadable", ({ durationMs }) => {
    expect(checkAudio(audioOf({ durationMs }))).toStrictEqual({ failure: MediaFailure.Unreadable });
  });

  test("should reject a file of no length that is also over quota as unreadable", () => {
    expect(checkAudio(audioOf({ durationMs: undefined, usedBytesOthers: QUOTA_BYTES }))).toStrictEqual({
      failure: MediaFailure.Unreadable,
    });
  });

  test.each([1, FIVE_MINUTES_MS])("should allow a file of %i ms", (durationMs) => {
    expect(checkAudio(audioOf({ durationMs }))).toStrictEqual(ALLOWED);
  });

  test("should reject a file of 300,001 ms as too long", () => {
    expect(checkAudio(audioOf({ durationMs: FIVE_MINUTES_MS + 1 }))).toStrictEqual({ failure: MediaFailure.TooLong });
  });

  test("should reject a file that is both too long and over quota as too long", () => {
    expect(checkAudio(audioOf({ durationMs: FIVE_MINUTES_MS + 1, usedBytesOthers: QUOTA_BYTES }))).toStrictEqual({
      failure: MediaFailure.TooLong,
    });
  });

  test("should reject a file whose original and copy take the storage one byte over 200 MB as over quota", () => {
    expect(checkAudio(audioOf({ size: 1_000, usedBytesOthers: QUOTA_BYTES - 2_000 + 1 }))).toStrictEqual({
      failure: MediaFailure.OverQuota,
    });
  });

  test("should allow a file whose original and copy take the storage to exactly 200 MB", () => {
    expect(checkAudio(audioOf({ size: 1_000, usedBytesOthers: QUOTA_BYTES - 2_000 }))).toStrictEqual(ALLOWED);
  });

  test("should reject a file that fits the quota once but not twice as over quota", () => {
    expect(checkAudio(audioOf({ size: 1_000, usedBytesOthers: QUOTA_BYTES - 1_000 }))).toStrictEqual({
      failure: MediaFailure.OverQuota,
    });
  });
});

describe("durationMsOf", () => {
  test.each([
    { which: "1,000 MP3 frames at 44.1 kHz", seconds: (1_000 * 1_152) / 44_100, expected: 26_122 },
    { which: "1 ms", seconds: 0.001, expected: 1 },
    { which: "5 minutes and 0.4 ms", seconds: 300.0004, expected: 300_000 },
    { which: "5 minutes and 0.6 ms", seconds: 300.0006, expected: 300_001 },
  ])("should give $which in whole milliseconds, rounded to the nearest: $expected", ({ seconds, expected }) => {
    expect(durationMsOf(seconds)).toBe(expected);
  });

  test.each([
    { which: "0.4 ms, which rounds to 0", seconds: 0.0004 },
    { which: "0", seconds: 0 },
    { which: "a negative length", seconds: -1 },
    { which: "a length that is not a number", seconds: Number.NaN },
    { which: "an infinite length", seconds: Number.POSITIVE_INFINITY },
    { which: "a negative infinite length", seconds: Number.NEGATIVE_INFINITY },
    { which: "no length", seconds: undefined },
  ])("should give no length for $which", ({ seconds }) => {
    expect(durationMsOf(seconds)).toBeUndefined();
  });
});

describe("copySizeOf", () => {
  test.each([
    {
      image: "landscape",
      width: 6000,
      height: 4000,
      variant: ImageVariant.Thumb,
      expected: { width: 400, height: 267 },
    },
    {
      image: "landscape",
      width: 6000,
      height: 4000,
      variant: ImageVariant.Gallery,
      expected: { width: 2048, height: 1365 },
    },
    {
      image: "landscape",
      width: 6000,
      height: 4000,
      variant: ImageVariant.Story,
      expected: { width: 4096, height: 2731 },
    },
    {
      image: "portrait",
      width: 4000,
      height: 6000,
      variant: ImageVariant.Thumb,
      expected: { width: 267, height: 400 },
    },
    {
      image: "portrait",
      width: 4000,
      height: 6000,
      variant: ImageVariant.Gallery,
      expected: { width: 1365, height: 2048 },
    },
    {
      image: "portrait",
      width: 4000,
      height: 6000,
      variant: ImageVariant.Story,
      expected: { width: 2731, height: 4096 },
    },
    { image: "square", width: 5000, height: 5000, variant: ImageVariant.Thumb, expected: { width: 400, height: 400 } },
    {
      image: "square",
      width: 5000,
      height: 5000,
      variant: ImageVariant.Gallery,
      expected: { width: 2048, height: 2048 },
    },
    {
      image: "square",
      width: 5000,
      height: 5000,
      variant: ImageVariant.Story,
      expected: { width: 4096, height: 4096 },
    },
  ])(
    "should fit a $image image of $width × $height into the $variant copy as $expected.width × $expected.height",
    ({ width, height, variant, expected }) => {
      expect(copySizeOf(deepFreeze({ width, height, longEdge: VARIANT_LONG_EDGES[variant] }))).toStrictEqual(expected);
    },
  );

  test.each([ImageVariant.Gallery, ImageVariant.Story])(
    "should never enlarge a 1500 × 1000 image into the %s copy",
    (variant) => {
      expect(
        copySizeOf(deepFreeze({ width: 1500, height: 1000, longEdge: VARIANT_LONG_EDGES[variant] })),
      ).toStrictEqual({ width: 1500, height: 1000 });
    },
  );

  test("should keep an image whose long edge is exactly the copy's", () => {
    expect(copySizeOf(deepFreeze({ width: 1000, height: 2048, longEdge: 2048 }))).toStrictEqual({
      width: 1000,
      height: 2048,
    });
  });

  test("should round a half pixel up", () => {
    expect(copySizeOf(deepFreeze({ width: 4000, height: 2005, longEdge: 400 }))).toStrictEqual({
      width: 400,
      height: 201,
    });
  });

  test.each([
    { image: "a landscape strip", width: 20_000, height: 1, expected: { width: 400, height: 1 } },
    { image: "a portrait strip", width: 1, height: 20_000, expected: { width: 1, height: 400 } },
  ])("should never make a side of $image 0 px", ({ width, height, expected }) => {
    expect(copySizeOf(deepFreeze({ width, height, longEdge: 400 }))).toStrictEqual(expected);
  });
});

describe("statusAt", () => {
  test("should keep an image processing for exactly 10 minutes processing", () => {
    expect(statusAt(deepFreeze(storedImage(processingFor(TEN_MINUTES_MS))), NOW)).toStrictEqual({
      status: MediaStatus.Processing,
      failure: null,
    });
  });

  test("should answer an image processing for 10 minutes and 1 ms as failed, processing failed", () => {
    expect(statusAt(deepFreeze(storedImage(processingFor(TEN_MINUTES_MS + 1))), NOW)).toStrictEqual({
      status: MediaStatus.Failed,
      failure: MediaFailure.ProcessingFailed,
    });
  });

  test.each([
    { state: "pending", changes: {} },
    { state: "pending, its address expired an hour ago", changes: { uploadExpiresAt: atOffset(-3_600_000) } },
    { state: "ready", changes: READY },
    ...Object.values(MediaFailure).map((failure) => ({ state: `failed ${failure}`, changes: failedWith(failure) })),
  ])("should keep a $state image as stored", ({ changes }) => {
    const stored = storedImage(changes);
    expect(statusAt(deepFreeze(stored), NOW)).toStrictEqual({ status: stored.status, failure: stored.failure });
  });
});

describe("decideMediaRead", () => {
  test.each(STATES_OF_EACH_KIND)("should allow the owner to read their $state $kind file", ({ kind, changes }) => {
    expect(
      decideMediaRead(deepFreeze({ stored: storedFileOf(kind, changes), creatorId: CREATOR_ID, kind })),
    ).toStrictEqual(ALLOWED);
  });

  test.each(Object.values(MediaKind))("should answer not found when there is no %s file", (kind) => {
    expect(decideMediaRead(deepFreeze({ stored: undefined, creatorId: CREATOR_ID, kind }))).toStrictEqual(NOT_FOUND);
  });

  test.each(
    NOT_THE_OWNER.flatMap((intruder) =>
      STATES_OF_EACH_KIND.map(({ state, changes, kind }) => ({ ...intruder, state, changes, kind })),
    ),
  )("should answer not found to $who for a $state $kind file", ({ creatorId, changes, kind }) => {
    expect(decideMediaRead(deepFreeze({ stored: storedFileOf(kind, changes), creatorId, kind }))).toStrictEqual(
      NOT_FOUND,
    );
  });

  test.each(STATES_ASKED_AS_THE_OTHER_KIND)(
    "should answer not found to the owner for their $state $stored file asked for as $asked",
    ({ stored, asked, changes }) => {
      expect(
        decideMediaRead(deepFreeze({ stored: storedFileOf(stored, changes), creatorId: CREATOR_ID, kind: asked })),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});

describe("decideProcessing", () => {
  const REQUESTS = [
    { request: "confirm", isRetry: false },
    { request: "retry", isRetry: true },
  ];

  test.each(STATES_OF_EACH_KIND)(
    "should answer the owner's confirm of a $state $kind file with $confirm",
    ({ kind, changes, confirm }) => {
      expect(
        decideProcessing(
          deepFreeze({ stored: storedFileOf(kind, changes), creatorId: CREATOR_ID, kind, now: NOW, isRetry: false }),
        ),
      ).toStrictEqual(confirm);
    },
  );

  test.each(STATES_OF_EACH_KIND)(
    "should answer the owner's retry of a $state $kind file with $retry",
    ({ kind, changes, retry }) => {
      expect(
        decideProcessing(
          deepFreeze({ stored: storedFileOf(kind, changes), creatorId: CREATOR_ID, kind, now: NOW, isRetry: true }),
        ),
      ).toStrictEqual(retry);
    },
  );

  test.each(REQUESTS)("should answer a $request of no file as not found", ({ isRetry }) => {
    expect(
      decideProcessing(
        deepFreeze({ stored: undefined, creatorId: CREATOR_ID, kind: MediaKind.Audio, now: NOW, isRetry }),
      ),
    ).toStrictEqual(NOT_FOUND);
  });

  test.each(
    NOT_THE_OWNER.flatMap((intruder) =>
      REQUESTS.flatMap((request) =>
        STATES_OF_EACH_KIND.map(({ state, changes, kind }) => ({ ...intruder, ...request, state, changes, kind })),
      ),
    ),
  )(
    "should answer not found, never another fault, to a $request by $who of a $state $kind file",
    ({ creatorId, isRetry, changes, kind }) => {
      expect(
        decideProcessing(deepFreeze({ stored: storedFileOf(kind, changes), creatorId, kind, now: NOW, isRetry })),
      ).toStrictEqual(NOT_FOUND);
    },
  );

  test.each(REQUESTS.flatMap((request) => STATES_ASKED_AS_THE_OTHER_KIND.map((asked) => ({ ...request, ...asked }))))(
    "should answer not found, never another fault, to the owner's $request of their $state $stored file asked for as $asked",
    ({ isRetry, stored, asked, changes }) => {
      expect(
        decideProcessing(
          deepFreeze({ stored: storedFileOf(stored, changes), creatorId: CREATOR_ID, kind: asked, now: NOW, isRetry }),
        ),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});

describe("usedBytesOf", () => {
  test("should count 0 for no images", () => {
    expect(usedBytesOf(deepFreeze([]))).toBe(0);
  });

  test.each([
    { state: "processing", changes: { ...processingFor(60_000), size: 3_000 } },
    { state: "processing for 10 minutes and 1 ms", changes: { ...processingFor(TEN_MINUTES_MS + 1), size: 3_000 } },
    ...Object.values(MediaFailure)
      .filter((failure) => failure !== MediaFailure.NotUploaded)
      .map((failure) => ({ state: `failed ${failure}`, changes: { ...failedWith(failure), size: 3_000 } })),
  ])("should count the stored size of a $state image, not its declared size", ({ changes }) => {
    expect(usedBytesOf(deepFreeze([storedImage({ ...changes, declaredSize: 2_000 })]))).toBe(3_000);
  });

  test("should count a ready image's stored size and the size of its copies", () => {
    expect(
      usedBytesOf(deepFreeze([storedImage({ ...READY, declaredSize: 2_000, size: 3_000, variantsSize: 700 })])),
    ).toBe(3_700);
  });

  test("should not count copies of an image that is not ready", () => {
    expect(
      usedBytesOf(
        deepFreeze([storedImage({ ...failedWith(MediaFailure.ProcessingFailed), size: 3_000, variantsSize: 700 })]),
      ),
    ).toBe(3_000);
  });

  test.each([
    { when: "before its address expires", uploadExpiresAt: new Date("2099-01-01T00:00:00.000Z") },
    { when: "long after its address expired", uploadExpiresAt: new Date("2020-01-01T00:00:00.000Z") },
  ])("should count the declared size of a pending image $when", ({ uploadExpiresAt }) => {
    expect(usedBytesOf(deepFreeze([storedImage({ declaredSize: 2_000, uploadExpiresAt })]))).toBe(2_000);
  });

  // A net for a confirmed image whose real size was not stored: it counts what was declared.
  test.each([
    { state: "processing", changes: processingFor(60_000) },
    { state: `failed ${MediaFailure.ProcessingFailed}`, changes: failedWith(MediaFailure.ProcessingFailed) },
  ])("should count the declared size of a $state image with no stored size", ({ changes }) => {
    expect(usedBytesOf(deepFreeze([storedImage({ ...changes, size: null, declaredSize: 2_000 })]))).toBe(2_000);
  });

  test("should count a ready image's declared size and the size of its copies when it has no stored size", () => {
    expect(
      usedBytesOf(deepFreeze([storedImage({ ...READY, size: null, declaredSize: 2_000, variantsSize: 700 })])),
    ).toBe(2_700);
  });

  test("should count 0 for an image failed not uploaded, which has no stored size", () => {
    expect(
      usedBytesOf(
        deepFreeze([storedImage({ ...failedWith(MediaFailure.NotUploaded), size: null, declaredSize: 2_000 })]),
      ),
    ).toBe(0);
  });

  test("should add up every image of the list", () => {
    const images = [
      storedImage({ declaredSize: 1_000 }),
      storedImage({ ...processingFor(60_000), declaredSize: 9, size: 20_000 }),
      storedImage({ ...READY, declaredSize: 9, size: 300_000, variantsSize: 4_000 }),
      storedImage({ ...failedWith(MediaFailure.TooSmall), declaredSize: 9, size: 50_000 }),
      storedImage({ ...failedWith(MediaFailure.NotUploaded), declaredSize: 7_000 }),
    ];
    expect(usedBytesOf(deepFreeze(images))).toBe(375_000);
  });

  test("should count a ready audio file's stored size and the size of its copy", () => {
    expect(
      usedBytesOf(
        deepFreeze([
          storedFileOf(MediaKind.Audio, { ...READY, declaredSize: 2_000, size: 3_000, variantsSize: 3_000 }),
        ]),
      ),
    ).toBe(6_000);
  });

  test("should count the declared size of a pending audio file once", () => {
    expect(usedBytesOf(deepFreeze([storedFileOf(MediaKind.Audio, { declaredSize: 2_000 })]))).toBe(2_000);
  });

  test("should add up images and audio files together", () => {
    const files = [
      storedFileOf(MediaKind.Image, { ...READY, declaredSize: 9, size: 300_000, variantsSize: 4_000 }),
      storedFileOf(MediaKind.Audio, { ...READY, declaredSize: 9, size: 50_000, variantsSize: 50_000 }),
      storedFileOf(MediaKind.Audio, { declaredSize: 7_000 }),
      storedFileOf(MediaKind.Audio, { ...failedWith(MediaFailure.TooLong), declaredSize: 9, size: 600 }),
      storedFileOf(MediaKind.Audio, { ...failedWith(MediaFailure.NotUploaded), declaredSize: 80_000 }),
    ];
    expect(usedBytesOf(deepFreeze(files))).toBe(411_600);
  });
});

// Spec 011 FR-008 and spec 012 FR-009: the one quota rule an upload request, the check of a stored original and the
// store's finish share. An image counts its original (its copies are not known before processing); an audio file its
// original and its copy of the same size.
describe("isOverQuota", () => {
  test.each([
    { kind: MediaKind.Image, usedBytesOthers: QUOTA_BYTES - 1_000, isOver: false },
    { kind: MediaKind.Image, usedBytesOthers: QUOTA_BYTES - 1_000 + 1, isOver: true },
    { kind: MediaKind.Audio, usedBytesOthers: QUOTA_BYTES - 2_000, isOver: false },
    { kind: MediaKind.Audio, usedBytesOthers: QUOTA_BYTES - 2_000 + 1, isOver: true },
    { kind: MediaKind.Audio, usedBytesOthers: QUOTA_BYTES - 1_000, isOver: true },
  ])(
    "should answer $isOver for 1,000 bytes of $kind beside $usedBytesOthers bytes of other files",
    ({ kind, usedBytesOthers, isOver }) => {
      expect(isOverQuota({ kind, size: 1_000, usedBytesOthers })).toBe(isOver);
    },
  );
});

describe("isUploadOver", () => {
  test.each([
    { when: "one millisecond before now", offset: -1 },
    { when: "exactly now", offset: 0 },
  ])("should answer a pending image whose expiry plus 15 minutes is $when as over", ({ offset }) => {
    const stored = storedImage({ uploadExpiresAt: atOffset(offset - SETTLE_MARGIN_MS) });
    expect(isUploadOver(deepFreeze(stored), NOW)).toBe(true);
  });

  test("should answer a pending image whose expiry plus 15 minutes is one millisecond after now as not over", () => {
    const stored = storedImage({ uploadExpiresAt: atOffset(1 - SETTLE_MARGIN_MS) });
    expect(isUploadOver(deepFreeze(stored), NOW)).toBe(false);
  });

  test("should answer a pending image whose address expired one millisecond ago as not over", () => {
    expect(isUploadOver(deepFreeze(storedImage({ uploadExpiresAt: atOffset(-1) })), NOW)).toBe(false);
  });

  test("should answer a pending image whose address has not expired as not over", () => {
    expect(isUploadOver(deepFreeze(storedImage()), NOW)).toBe(false);
  });

  test.each(STATES.filter(({ state }) => state !== "pending"))(
    "should never answer a $state image as over, even a day after its address expired",
    ({ changes }) => {
      const stored = storedImage({ ...changes, uploadExpiresAt: atOffset(-86_400_000) });
      expect(isUploadOver(deepFreeze(stored), NOW)).toBe(false);
    },
  );
});

describe("decideUse", () => {
  test.each(Object.values(MediaKind))("should allow the owner to use their ready %s file", (kind) => {
    expect(
      decideUse(deepFreeze({ stored: storedFileOf(kind, READY), creatorId: CREATOR_ID, kind, now: NOW })),
    ).toStrictEqual(ALLOWED);
  });

  test.each(Object.values(MediaKind).flatMap((kind) => NOT_READY_STATES.map((state) => ({ ...state, kind }))))(
    "should refuse the owner's $state $kind file as not ready",
    ({ kind, changes }) => {
      expect(
        decideUse(deepFreeze({ stored: storedFileOf(kind, changes), creatorId: CREATOR_ID, kind, now: NOW })),
      ).toStrictEqual({ fault: MediaFault.NotReady });
    },
  );

  test.each(Object.values(MediaKind))("should answer not found when there is no %s file", (kind) => {
    expect(decideUse(deepFreeze({ stored: undefined, creatorId: CREATOR_ID, kind, now: NOW }))).toStrictEqual(
      NOT_FOUND,
    );
  });

  test.each(
    NOT_THE_OWNER.flatMap((intruder) =>
      STATES_OF_EACH_KIND.map(({ state, changes, kind }) => ({ ...intruder, state, changes, kind })),
    ),
  )("should answer not found, never not ready, to $who for a $state $kind file", ({ creatorId, changes, kind }) => {
    expect(decideUse(deepFreeze({ stored: storedFileOf(kind, changes), creatorId, kind, now: NOW }))).toStrictEqual(
      NOT_FOUND,
    );
  });

  test.each(STATES_ASKED_AS_THE_OTHER_KIND)(
    "should answer not found, never not ready, to the owner for their $state $stored file asked for as $asked",
    ({ stored, asked, changes }) => {
      expect(
        decideUse(deepFreeze({ stored: storedFileOf(stored, changes), creatorId: CREATOR_ID, kind: asked, now: NOW })),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});
