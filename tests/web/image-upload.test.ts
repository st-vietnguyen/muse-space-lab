import { describe, expect, test } from "vitest";

import { type UploadEvent, type UploadState, uploadStepOf } from "../../apps/web/src/creator-studio/image-upload.js";
import { UploadEventKind, UploadStep } from "../../apps/web/src/enums/index.js";
import { ApiRefusal, ImageVariant, MediaFailure, MediaFault, MediaStatus } from "../../packages/contracts/src/index.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 011 T008, FR-019 to FR-021 (plan, "The website"): the steps of one upload on the images page, taken out of
// `useImageUpload` as a pure step from a state and an event to the next state, as `autosave.ts` is out of
// `useAutosave`. The requests, the file and the page are the hook's and the page's (tests/e2e/images.spec.ts). Shape
// decided by the tests: `uploadStepOf(state, event)` gives the next `UploadState`: `{ step }`, and with
// `UploadStep.Refused` also the request's `fault`. An event is `{ kind: UploadEventKind.<Kind>, … }`: `Pick` (a file
// picked), `RequestAnswer` with the upload request's `result` (as `requestImageUpload` gives it), `StorageAnswer` with
// the storage's `result` (as `uploadImageFile` gives it), `ConfirmAnswer` with the confirm's `result` (as
// `confirmImage` gives it). An answer that does not belong to the step changes nothing. Every state and event is
// frozen before the step: it changes neither.

const IDLE: UploadState = { step: UploadStep.Idle };
const REQUESTING: UploadState = { step: UploadStep.Requesting };
const UPLOADING: UploadState = { step: UploadStep.Uploading };
const PROCESSING: UploadState = { step: UploadStep.Processing };
const FAILED: UploadState = { step: UploadStep.Failed };
const REFUSED: UploadState = { step: UploadStep.Refused, fault: MediaFault.OverQuota };

const PENDING_IMAGE = {
  id: "3b241101-e2bb-4255-8caf-4136c566a962",
  fileName: "river at dawn.jpg",
  status: MediaStatus.Pending,
  failure: null,
  isSoft: false,
  width: null,
  height: null,
  variants: null,
  createdAt: "2026-12-18T09:00:00.000Z",
};
const READY_IMAGE = {
  ...PENDING_IMAGE,
  status: MediaStatus.Ready,
  width: 3000,
  height: 2000,
  variants: {
    [ImageVariant.Thumb]: { url: "http://storage.example/images/a1/thumb.webp", width: 400, height: 267 },
    [ImageVariant.Gallery]: { url: "http://storage.example/images/a1/gallery.webp", width: 2048, height: 1365 },
    [ImageVariant.Story]: { url: "http://storage.example/images/a1/story.webp", width: 3000, height: 2000 },
  },
};
const PROCESSING_FAILED_IMAGE = {
  ...PENDING_IMAGE,
  status: MediaStatus.Failed,
  failure: MediaFailure.ProcessingFailed,
};
const UPLOAD = {
  image: PENDING_IMAGE,
  upload: { url: "http://storage.example/media-original/a1", headers: { "content-type": "image/jpeg" } },
};

const UNAVAILABLE = { isUnavailable: true } as const;
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };
const NOT_INVITED = { refusal: ApiRefusal.NotInvited };

const PICK: UploadEvent = { kind: UploadEventKind.Pick };
const requestAnswerOf = (result: Extract<UploadEvent, { kind: UploadEventKind.RequestAnswer }>["result"]) =>
  ({ kind: UploadEventKind.RequestAnswer, result }) satisfies UploadEvent;
const UPLOADED: UploadEvent = { kind: UploadEventKind.StorageAnswer, result: { isUploaded: true } };
const NOT_UPLOADED: UploadEvent = { kind: UploadEventKind.StorageAnswer, result: UNAVAILABLE };
const confirmAnswerOf = (result: Extract<UploadEvent, { kind: UploadEventKind.ConfirmAnswer }>["result"]) =>
  ({ kind: UploadEventKind.ConfirmAnswer, result }) satisfies UploadEvent;

/** The next state from `state` after `event`, both frozen first. */
const stepOf = (state: UploadState, event: UploadEvent) => uploadStepOf(deepFreeze(state), deepFreeze(event));

describe("uploadStepOf, a pick", () => {
  test("should request the upload when a file is picked while nothing runs", () => {
    expect(stepOf(IDLE, PICK)).toStrictEqual(REQUESTING);
  });

  test.each([
    ["a refusal", REFUSED],
    ["a failure", FAILED],
  ])("should request the upload of a file picked again after %s", (_name, state) => {
    expect(stepOf(state, PICK)).toStrictEqual(REQUESTING);
  });

  test.each([
    ["the request", REQUESTING],
    ["the upload to storage", UPLOADING],
    ["the processing", PROCESSING],
  ])("should change nothing for a file picked while %s runs", (_name, state) => {
    expect(stepOf(state, PICK)).toStrictEqual(state);
  });
});

describe("uploadStepOf, the upload request's answer", () => {
  test("should send the file to storage once the request gives the waiting image and its upload address", () => {
    expect(stepOf(REQUESTING, requestAnswerOf(UPLOAD))).toStrictEqual(UPLOADING);
  });

  test.each(Object.values(MediaFault))("should show the refusal %s with its fault and upload nothing", (fault) => {
    expect(stepOf(REQUESTING, requestAnswerOf({ fault }))).toStrictEqual({ step: UploadStep.Refused, fault });
  });

  test.each([
    ["a refusal of the sign-in as not signed in", NOT_SIGNED_IN],
    ["a refusal of the sign-in as not invited", NOT_INVITED],
    ["no usable answer", UNAVAILABLE],
  ])("should fail the upload for %s", (_name, result) => {
    expect(stepOf(REQUESTING, requestAnswerOf(result))).toStrictEqual(FAILED);
  });
});

describe("uploadStepOf, the storage's answer", () => {
  test("should confirm the upload once the storage took the file", () => {
    expect(stepOf(UPLOADING, UPLOADED)).toStrictEqual(PROCESSING);
  });

  test("should fail the upload when the storage refused the file or did not answer", () => {
    expect(stepOf(UPLOADING, NOT_UPLOADED)).toStrictEqual(FAILED);
  });
});

describe("uploadStepOf, the confirm's answer", () => {
  test.each([
    ["the ready image", READY_IMAGE],
    ["the image failed processing", PROCESSING_FAILED_IMAGE],
    ["a fault", { fault: MediaFault.NotUploaded }],
  ])("should end the upload when the confirm answers %s", (_name, result) => {
    expect(stepOf(PROCESSING, confirmAnswerOf(result))).toStrictEqual(IDLE);
  });

  // FR-021: the confirm not answered, or the sign-in refused at it, leaves the stored image waiting in the list; the
  // page says the image could not be uploaded and lets the creator pick again, as at the request.
  test.each([
    ["a refusal of the sign-in as not signed in", NOT_SIGNED_IN],
    ["a refusal of the sign-in as not invited", NOT_INVITED],
    ["no usable answer", UNAVAILABLE],
  ])("should fail the upload when the confirm answers %s", (_name, result) => {
    expect(stepOf(PROCESSING, confirmAnswerOf(result))).toStrictEqual(FAILED);
  });
});

describe("uploadStepOf, an answer of another step", () => {
  test.each([
    ["the request's answer while nothing runs", IDLE, requestAnswerOf(UPLOAD)],
    ["the request's answer during the upload to storage", UPLOADING, requestAnswerOf(UPLOAD)],
    ["the storage's answer during the request", REQUESTING, UPLOADED],
    ["the storage's answer during the processing", PROCESSING, NOT_UPLOADED],
    ["the confirm's answer during the upload to storage", UPLOADING, confirmAnswerOf(READY_IMAGE)],
    ["the confirm's answer after a refusal", REFUSED, confirmAnswerOf(READY_IMAGE)],
  ])("should change nothing for %s", (_name, state, event) => {
    expect(stepOf(state, event)).toStrictEqual(state);
  });
});
