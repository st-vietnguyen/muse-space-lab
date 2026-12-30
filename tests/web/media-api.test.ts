import { describe, expect, test } from "vitest";

import type { Session } from "../../apps/web/src/auth/session.js";
import {
  confirmAudio,
  confirmImage,
  listAudio,
  listImages,
  requestAudioUpload,
  requestImageUpload,
  retryAudio,
  retryImage,
  uploadMediaFile,
} from "../../apps/web/src/creator-studio/media-api.js";
import {
  ApiRefusal,
  AudioType,
  ImageType,
  MediaFailure,
  MediaFault,
  MediaStatus,
} from "../../packages/contracts/src/index.js";
import { jsonAnswer, sentRequestOf, sessionWith, stubFetch } from "./support.js";

// Spec 011 T007, FR-019 to FR-021 (plan, "The website"): the images page's requests. The four requests to our server
// send the kept access token as Bearer (without one: not signed in, nothing sent) and give the data the server answered;
// a fault only with its own status (`MEDIA_FAULT_STATUS_CODES`); a refusal as `fetchMe` reads one; anything else, an
// answer of the wrong shape, another status or no answer at all, is unavailable, as `exhibitions-api.ts` does. An
// image's id must be a UUID, as it goes into the confirm's and the retry's addresses. The file itself goes to the
// storage's upload address with that address's headers and no token (it is not our server). Shape decided by the
// tests: `listImages(session)`, `requestImageUpload(session, request)`, `confirmImage(session, id)`,
// `retryImage(session, id)`, `uploadMediaFile(upload, file)`; the result is the data, `{ fault }`, `{ refusal }` or
// `{ isUnavailable: true }`; an upload gives `{ isUploaded: true }` or `{ isUnavailable: true }`. `fetch` is stubbed.
//
// Spec 012 T011, FR-019, FR-021 (plan, "The website"): the narration page's requests follow the same rules at
// /media/audio, with the same faults and statuses; a narration file's id must be a UUID too, and its answer carries
// `durationMs` and the one `audio` copy. The upload to storage is one function for both kinds, `uploadMediaFile`
// (011's `uploadImageFile` renamed). Shape decided by the plan: `listAudio(session)`,
// `requestAudioUpload(session, request)`, `confirmAudio(session, id)`, `retryAudio(session, id)`.

const API_URL = "http://api.example";
const TOKEN = "a-token-from-the-sign-in-service";
const IMAGE_ID = "3b241101-e2bb-4255-8caf-4136c566a962";
const UNAVAILABLE = { isUnavailable: true };
const UPLOADED = { isUploaded: true };
const NOT_SIGNED_IN = { refusal: ApiRefusal.NotSignedIn };

const UPLOAD_REQUEST = { fileName: "river at dawn.jpg", type: ImageType.Jpeg, size: 2_400_000 };

const PENDING_IMAGE = {
  id: IMAGE_ID,
  fileName: "river at dawn.jpg",
  status: MediaStatus.Pending,
  failure: null,
  isSoft: false,
  width: null,
  height: null,
  variants: null,
  createdAt: "2026-12-18T09:00:00.000Z",
};
const PROCESSING_IMAGE = { ...PENDING_IMAGE, status: MediaStatus.Processing };
const READY_IMAGE = {
  ...PENDING_IMAGE,
  status: MediaStatus.Ready,
  isSoft: true,
  width: 1800,
  height: 1200,
  variants: {
    thumb: { url: "http://storage.example/media-public/images/a1/thumb.webp", width: 400, height: 267 },
    gallery: { url: "http://storage.example/media-public/images/a1/gallery.webp", width: 1800, height: 1200 },
    story: { url: "http://storage.example/media-public/images/a1/story.webp", width: 1800, height: 1200 },
  },
};
const FAILED_IMAGE = {
  ...PENDING_IMAGE,
  id: "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70",
  fileName: "harbour.png",
  status: MediaStatus.Failed,
  failure: MediaFailure.TooSmall,
  width: 1100,
  height: 800,
  createdAt: "2026-12-17T09:00:00.000Z",
};
const LIBRARY = { images: [READY_IMAGE, FAILED_IMAGE], usedBytes: 4_800_000, quotaBytes: 209_715_200 };
const UPLOAD_ADDRESS = {
  url: "http://storage.example/storage/v1/s3/media-original/creator/image?X-Amz-Signature=abc",
  headers: { "content-type": "image/jpeg" },
};
const IMAGE_UPLOAD = { image: PENDING_IMAGE, upload: UPLOAD_ADDRESS };

const AUDIO_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const AUDIO_UPLOAD_REQUEST = { fileName: "harbour narration.mp3", type: AudioType.Mpeg, size: 1_900_000 };

const PENDING_AUDIO = {
  id: AUDIO_ID,
  fileName: "harbour narration.mp3",
  status: MediaStatus.Pending,
  failure: null,
  durationMs: null,
  variants: null,
  createdAt: "2026-12-28T09:00:00.000Z",
};
const PROCESSING_AUDIO = { ...PENDING_AUDIO, status: MediaStatus.Processing };
const READY_AUDIO = {
  ...PENDING_AUDIO,
  status: MediaStatus.Ready,
  durationMs: 54_988,
  variants: { audio: { url: "http://storage.example/media-public/audio/b2/audio.mp3" } },
};
const FAILED_AUDIO = {
  ...PENDING_AUDIO,
  id: "1f2e3d4c-5b6a-4978-8a1b-2c3d4e5f6a7b",
  fileName: "long walk.m4a",
  status: MediaStatus.Failed,
  failure: MediaFailure.TooLong,
  createdAt: "2026-12-27T09:00:00.000Z",
};
const AUDIO_LIBRARY = { audio: [READY_AUDIO, FAILED_AUDIO], usedBytes: 8_600_000, quotaBytes: 209_715_200 };
const AUDIO_UPLOAD_ADDRESS = {
  url: "http://storage.example/storage/v1/s3/media-original/creator/audio?X-Amz-Signature=def",
  headers: { "content-type": "audio/mpeg" },
};
const AUDIO_UPLOAD = { audio: PENDING_AUDIO, upload: AUDIO_UPLOAD_ADDRESS };

const session = sessionWith({ apiUrl: API_URL, token: TOKEN });

/** One request: how to send it, what goes over the wire, and the answer that gives its data. */
type MediaRequest = {
  name: string;
  send: (session: Session) => Promise<unknown>;
  method: string;
  path: string;
  success: () => Response;
  data: unknown;
};

const LIST: MediaRequest = {
  name: "listImages",
  send: (session) => listImages(session),
  method: "GET",
  path: "/media/images",
  success: () => jsonAnswer(LIBRARY),
  data: LIBRARY,
};
const REQUEST_UPLOAD: MediaRequest = {
  name: "requestImageUpload",
  send: (session) => requestImageUpload(session, UPLOAD_REQUEST),
  method: "POST",
  path: "/media/images",
  success: () => jsonAnswer(IMAGE_UPLOAD, 201),
  data: IMAGE_UPLOAD,
};
const CONFIRM: MediaRequest = {
  name: "confirmImage",
  send: (session) => confirmImage(session, IMAGE_ID),
  method: "POST",
  path: `/media/images/${IMAGE_ID}/confirm`,
  success: () => jsonAnswer(READY_IMAGE),
  data: READY_IMAGE,
};
const RETRY: MediaRequest = {
  name: "retryImage",
  send: (session) => retryImage(session, IMAGE_ID),
  method: "POST",
  path: `/media/images/${IMAGE_ID}/retry`,
  success: () => jsonAnswer(PROCESSING_IMAGE),
  data: PROCESSING_IMAGE,
};

const LIST_AUDIO: MediaRequest = {
  name: "listAudio",
  send: (session) => listAudio(session),
  method: "GET",
  path: "/media/audio",
  success: () => jsonAnswer(AUDIO_LIBRARY),
  data: AUDIO_LIBRARY,
};
const REQUEST_AUDIO_UPLOAD: MediaRequest = {
  name: "requestAudioUpload",
  send: (session) => requestAudioUpload(session, AUDIO_UPLOAD_REQUEST),
  method: "POST",
  path: "/media/audio",
  success: () => jsonAnswer(AUDIO_UPLOAD, 201),
  data: AUDIO_UPLOAD,
};
const CONFIRM_AUDIO: MediaRequest = {
  name: "confirmAudio",
  send: (session) => confirmAudio(session, AUDIO_ID),
  method: "POST",
  path: `/media/audio/${AUDIO_ID}/confirm`,
  success: () => jsonAnswer(READY_AUDIO),
  data: READY_AUDIO,
};
const RETRY_AUDIO: MediaRequest = {
  name: "retryAudio",
  send: (session) => retryAudio(session, AUDIO_ID),
  method: "POST",
  path: `/media/audio/${AUDIO_ID}/retry`,
  success: () => jsonAnswer(PROCESSING_AUDIO),
  data: PROCESSING_AUDIO,
};

/** One kind's four requests. */
type KindRequests = { list: MediaRequest; requestUpload: MediaRequest; confirm: MediaRequest; retry: MediaRequest };

const IMAGE_REQUESTS: KindRequests = { list: LIST, requestUpload: REQUEST_UPLOAD, confirm: CONFIRM, retry: RETRY };
const AUDIO_REQUESTS: KindRequests = {
  list: LIST_AUDIO,
  requestUpload: REQUEST_AUDIO_UPLOAD,
  confirm: CONFIRM_AUDIO,
  retry: RETRY_AUDIO,
};
const KINDS = [IMAGE_REQUESTS, AUDIO_REQUESTS];

const REQUESTS = KINDS.flatMap(({ list, requestUpload, confirm, retry }) => [list, requestUpload, confirm, retry]);
const WITHOUT_BODY = KINDS.flatMap(({ list, confirm, retry }) => [list, confirm, retry]);
/** The requests whose answer is one image. */
const WITH_IMAGE = [CONFIRM, RETRY];
/** The requests whose answer is one narration file. */
const WITH_AUDIO = [CONFIRM_AUDIO, RETRY_AUDIO];

/** Each request's own faults, with the status that comes with each (FR-001, FR-003, FR-007, FR-008, FR-011). */
const OWN_FAULTS = KINDS.flatMap(({ requestUpload, confirm, retry }) => [
  { request: requestUpload, fault: MediaFault.Invalid, status: 400 },
  { request: requestUpload, fault: MediaFault.UnsupportedType, status: 415 },
  { request: requestUpload, fault: MediaFault.TooLarge, status: 413 },
  { request: requestUpload, fault: MediaFault.OverQuota, status: 409 },
  { request: confirm, fault: MediaFault.NotFound, status: 404 },
  { request: confirm, fault: MediaFault.NotUploaded, status: 409 },
  { request: confirm, fault: MediaFault.AlreadyProcessed, status: 409 },
  { request: confirm, fault: MediaFault.Processing, status: 409 },
  { request: confirm, fault: MediaFault.NotRetryable, status: 409 },
  { request: retry, fault: MediaFault.NotFound, status: 404 },
  { request: retry, fault: MediaFault.NotUploaded, status: 409 },
  { request: retry, fault: MediaFault.AlreadyProcessed, status: 409 },
  { request: retry, fault: MediaFault.Processing, status: 409 },
  { request: retry, fault: MediaFault.NotRetryable, status: 409 },
]).map((ownFault) => ({ ...ownFault, name: ownFault.request.name }));

/** A fault's code with a status that is not its own. */
const FAULTS_WITH_ANOTHER_STATUS = KINDS.flatMap(({ list, requestUpload, confirm, retry }) => [
  { request: list, fault: MediaFault.NotFound, status: 409 },
  { request: requestUpload, fault: MediaFault.OverQuota, status: 413 },
  { request: requestUpload, fault: MediaFault.UnsupportedType, status: 400 },
  { request: confirm, fault: MediaFault.NotFound, status: 409 },
  { request: confirm, fault: MediaFault.NotUploaded, status: 500 },
  { request: retry, fault: MediaFault.NotRetryable, status: 404 },
]).map((wrongFault) => ({ ...wrongFault, name: wrongFault.request.name }));

/** Answers that are no image: each would let a wrong value into the page or a request's address. */
const NOT_AN_IMAGE = [
  ["an id that is not a UUID", { ...READY_IMAGE, id: "../../exhibitions" }],
  ["a status that is not ours", { ...READY_IMAGE, status: "archived" }],
  ["a failure that is not ours", { ...FAILED_IMAGE, failure: "lost" }],
  ["no file name", { ...READY_IMAGE, fileName: undefined }],
  ["a warning that is a string", { ...READY_IMAGE, isSoft: "true" }],
  ["a width that is a string", { ...READY_IMAGE, width: "1800" }],
  ["copies without the thumbnail", { ...READY_IMAGE, variants: { ...READY_IMAGE.variants, thumb: undefined } }],
  [
    "a copy whose address is a number",
    { ...READY_IMAGE, variants: { ...READY_IMAGE.variants, thumb: { url: 1, width: 400, height: 267 } } },
  ],
  ["no time of creation", { ...READY_IMAGE, createdAt: undefined }],
  ["a fault's body", { error: MediaFault.NotFound }],
  ["null", null],
] as const;

/** Answers that are no image library. */
const NOT_A_LIBRARY = [
  ["a list of images without the storage used", [READY_IMAGE]],
  ["no storage used", { ...LIBRARY, usedBytes: undefined }],
  ["a quota that is a string", { ...LIBRARY, quotaBytes: "209715200" }],
  ["an image whose status is not ours", { ...LIBRARY, images: [{ ...READY_IMAGE, status: "archived" }] }],
  ["an image whose id is not a UUID", { ...LIBRARY, images: [{ ...READY_IMAGE, id: "1" }] }],
  ["a refusal's body", { error: ApiRefusal.NotSignedIn }],
] as const;

/** Answers to an upload request that give no usable upload. */
const NOT_AN_UPLOAD = [
  ["no upload address", { image: PENDING_IMAGE }],
  ["an upload without its address", { ...IMAGE_UPLOAD, upload: { headers: UPLOAD_ADDRESS.headers } }],
  ["an upload without its headers", { ...IMAGE_UPLOAD, upload: { url: UPLOAD_ADDRESS.url } }],
  [
    "a header whose value is a number",
    { ...IMAGE_UPLOAD, upload: { ...UPLOAD_ADDRESS, headers: { "content-length": 2_400_000 } } },
  ],
  ["an image whose id is not a UUID", { ...IMAGE_UPLOAD, image: { ...PENDING_IMAGE, id: "1" } }],
  ["the image alone", PENDING_IMAGE],
] as const;

/** Answers that are no narration file: each would let a wrong value into the page or a request's address. */
const NOT_AN_AUDIO_FILE = [
  ["an id that is not a UUID", { ...READY_AUDIO, id: "../../exhibitions" }],
  ["a status that is not ours", { ...READY_AUDIO, status: "archived" }],
  ["a failure that is not ours", { ...FAILED_AUDIO, failure: "lost" }],
  ["no file name", { ...READY_AUDIO, fileName: undefined }],
  ["a length that is a string", { ...READY_AUDIO, durationMs: "54988" }],
  ["no length at all", { ...READY_AUDIO, durationMs: undefined }],
  ["copies without the audio copy", { ...READY_AUDIO, variants: {} }],
  ["a copy whose address is a number", { ...READY_AUDIO, variants: { audio: { url: 1 } } }],
  ["no time of creation", { ...READY_AUDIO, createdAt: undefined }],
  ["an image instead", READY_IMAGE],
  ["a fault's body", { error: MediaFault.NotFound }],
  ["null", null],
] as const;

/** Answers that are no narration library. */
const NOT_AN_AUDIO_LIBRARY = [
  ["a list of narration files without the storage used", [READY_AUDIO]],
  ["no storage used", { ...AUDIO_LIBRARY, usedBytes: undefined }],
  ["a quota that is a string", { ...AUDIO_LIBRARY, quotaBytes: "209715200" }],
  ["a file whose status is not ours", { ...AUDIO_LIBRARY, audio: [{ ...READY_AUDIO, status: "archived" }] }],
  ["a file whose id is not a UUID", { ...AUDIO_LIBRARY, audio: [{ ...READY_AUDIO, id: "1" }] }],
  ["the images' library", LIBRARY],
  ["a refusal's body", { error: ApiRefusal.NotSignedIn }],
] as const;

/** Answers to a narration upload request that give no usable upload. */
const NOT_AN_AUDIO_UPLOAD = [
  ["no upload address", { audio: PENDING_AUDIO }],
  ["an upload without its address", { ...AUDIO_UPLOAD, upload: { headers: AUDIO_UPLOAD_ADDRESS.headers } }],
  ["an upload without its headers", { ...AUDIO_UPLOAD, upload: { url: AUDIO_UPLOAD_ADDRESS.url } }],
  [
    "a header whose value is a number",
    { ...AUDIO_UPLOAD, upload: { ...AUDIO_UPLOAD_ADDRESS, headers: { "content-length": 1_900_000 } } },
  ],
  ["a file whose id is not a UUID", { ...AUDIO_UPLOAD, audio: { ...PENDING_AUDIO, id: "1" } }],
  ["an image's upload", IMAGE_UPLOAD],
  ["the file alone", PENDING_AUDIO],
] as const;

const fetchStub = stubFetch();

describe.each(REQUESTS)("$name", (request) => {
  test("should send one request with its method, to its address, with the kept token as Bearer", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.method).toBe(request.method);
    expect(sent.url).toBe(`${API_URL}${request.path}`);
    expect(sent.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("should give the data the server answered", async () => {
    fetchStub.mockResolvedValue(request.success());

    expect(await request.send(session)).toStrictEqual(request.data);
  });

  test("should give not signed in without asking the server when no session is kept", async () => {
    expect(await request.send(sessionWith({ apiUrl: API_URL, token: undefined }))).toStrictEqual(NOT_SIGNED_IN);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  test("should give the not-signed-in refusal for a 401 not-signed-in", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotSignedIn }, 401));

    expect(await request.send(session)).toStrictEqual(NOT_SIGNED_IN);
  });

  test("should give the not-invited refusal for a 403 not-invited", async () => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: ApiRefusal.NotInvited }, 403));

    expect(await request.send(session)).toStrictEqual({ refusal: ApiRefusal.NotInvited });
  });

  test.each([
    ["a 403 not-signed-in", { error: ApiRefusal.NotSignedIn }, 403],
    ["a 401 not-found", { error: MediaFault.NotFound }, 401],
    ["a 404 with the framework's own body", { message: "Route not found", error: "Not Found", statusCode: 404 }, 404],
    ["a 409 with a code that is not ours", { error: "gone" }, 409],
    ["a 502 with no code", {}, 502],
  ])("should give unavailable for %s", async (_name, body, status) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, status));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 500 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("Bad gateway", { status: 500, headers: { "content-type": "text/plain" } }),
    );

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable when the request fails", async () => {
    fetchStub.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe.each([
  { request: REQUEST_UPLOAD, body: UPLOAD_REQUEST },
  { request: REQUEST_AUDIO_UPLOAD, body: AUDIO_UPLOAD_REQUEST },
])("$request.name's body", ({ request, body }) => {
  test("should be the file's name, type and size exactly, as JSON", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await sent.json()).toStrictEqual(body);
  });
});

// The server refuses a JSON content type with an empty body as invalid (spec 010 plan, "The routes"): a confirm so sent
// would never confirm.
describe.each(WITHOUT_BODY)("$name without a body", (request) => {
  test("should send no body and no JSON content type", async () => {
    fetchStub.mockResolvedValue(request.success());

    await request.send(session);

    const sent = sentRequestOf(fetchStub);
    expect(sent.headers.get("content-type")).toBeNull();
    expect(await sent.text()).toBe("");
  });
});

// A success comes with its own status only: 201 for an upload request, 200 for the others.
describe("the media requests' success statuses", () => {
  test.each([
    { name: REQUEST_UPLOAD.name, request: REQUEST_UPLOAD, answer: () => jsonAnswer(IMAGE_UPLOAD, 200), status: 200 },
    { name: CONFIRM.name, request: CONFIRM, answer: () => jsonAnswer(READY_IMAGE, 201), status: 201 },
    { name: RETRY.name, request: RETRY, answer: () => jsonAnswer(PROCESSING_IMAGE, 202), status: 202 },
    { name: LIST.name, request: LIST, answer: () => jsonAnswer(LIBRARY, 201), status: 201 },
    {
      name: REQUEST_AUDIO_UPLOAD.name,
      request: REQUEST_AUDIO_UPLOAD,
      answer: () => jsonAnswer(AUDIO_UPLOAD, 200),
      status: 200,
    },
    { name: CONFIRM_AUDIO.name, request: CONFIRM_AUDIO, answer: () => jsonAnswer(READY_AUDIO, 201), status: 201 },
    { name: RETRY_AUDIO.name, request: RETRY_AUDIO, answer: () => jsonAnswer(PROCESSING_AUDIO, 202), status: 202 },
    { name: LIST_AUDIO.name, request: LIST_AUDIO, answer: () => jsonAnswer(AUDIO_LIBRARY, 201), status: 201 },
  ])("should give unavailable for $name answered $status", async ({ request, answer }) => {
    fetchStub.mockResolvedValue(answer());

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("the media requests' faults", () => {
  test.each(OWN_FAULTS)("should give $fault for $name answered $status $fault", async ({ request, fault, status }) => {
    fetchStub.mockResolvedValue(jsonAnswer({ error: fault }, status));

    expect(await request.send(session)).toStrictEqual({ fault });
  });

  test.each(FAULTS_WITH_ANOTHER_STATUS)(
    "should give unavailable for $name answered $status $fault",
    async ({ request, fault, status }) => {
      fetchStub.mockResolvedValue(jsonAnswer({ error: fault }, status));

      expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
    },
  );
});

describe.each(WITH_IMAGE)("$name's answer", (request) => {
  test("should give a failed image with its failure as the server answered it", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(FAILED_IMAGE));

    expect(await request.send(session)).toStrictEqual(FAILED_IMAGE);
  });

  test.each(NOT_AN_IMAGE)("should give unavailable for a 200 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 200 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }),
    );

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("listImages's answer", () => {
  test("should give an empty library for a creator with no image", async () => {
    const empty = { images: [], usedBytes: 0, quotaBytes: 209_715_200 };
    fetchStub.mockResolvedValue(jsonAnswer(empty));

    expect(await listImages(session)).toStrictEqual(empty);
  });

  test.each(NOT_A_LIBRARY)("should give unavailable for a 200 whose body is %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await listImages(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("requestImageUpload's answer", () => {
  test.each(NOT_AN_UPLOAD)("should give unavailable for a 201 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, 201));

    expect(await requestImageUpload(session, UPLOAD_REQUEST)).toStrictEqual(UNAVAILABLE);
  });
});

describe.each(WITH_AUDIO)("$name's answer", (request) => {
  test("should give a failed narration file with its failure as the server answered it", async () => {
    fetchStub.mockResolvedValue(jsonAnswer(FAILED_AUDIO));

    expect(await request.send(session)).toStrictEqual(FAILED_AUDIO);
  });

  test.each(NOT_AN_AUDIO_FILE)("should give unavailable for a 200 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable for a 200 whose body is not JSON", async () => {
    fetchStub.mockResolvedValue(
      new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }),
    );

    expect(await request.send(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("listAudio's answer", () => {
  test("should give an empty library for a creator with no narration file", async () => {
    const empty = { audio: [], usedBytes: 0, quotaBytes: 209_715_200 };
    fetchStub.mockResolvedValue(jsonAnswer(empty));

    expect(await listAudio(session)).toStrictEqual(empty);
  });

  test.each(NOT_AN_AUDIO_LIBRARY)("should give unavailable for a 200 whose body is %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body));

    expect(await listAudio(session)).toStrictEqual(UNAVAILABLE);
  });
});

describe("requestAudioUpload's answer", () => {
  test.each(NOT_AN_AUDIO_UPLOAD)("should give unavailable for a 201 whose body has %s", async (_name, body) => {
    fetchStub.mockResolvedValue(jsonAnswer(body, 201));

    expect(await requestAudioUpload(session, AUDIO_UPLOAD_REQUEST)).toStrictEqual(UNAVAILABLE);
  });
});

// FR-019, FR-021: the file goes straight to the storage's upload address, never through our server; a refusal by the
// storage, or no answer, is a failure the page shows as "could not be uploaded".
describe("uploadMediaFile", () => {
  const FILE_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  // The file's own type is left empty, so only the address's headers can give the request its content type.
  const file = new File([FILE_BYTES], "river at dawn.jpg", { type: "" });
  const ADDRESS_WITH_TWO_HEADERS = {
    url: UPLOAD_ADDRESS.url,
    headers: { "content-type": "image/jpeg", "x-amz-meta-origin": "studio" },
  };

  test("should send one PUT to the upload address exactly, with the file's bytes as its body", async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 200 }));

    await uploadMediaFile(ADDRESS_WITH_TWO_HEADERS, file);

    const sent = sentRequestOf(fetchStub);
    expect(sent.method).toBe("PUT");
    expect(sent.url).toBe(UPLOAD_ADDRESS.url);
    expect(new Uint8Array(await sent.arrayBuffer())).toStrictEqual(FILE_BYTES);
  });

  test("should send each of the address's headers and no token", async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 200 }));

    await uploadMediaFile(ADDRESS_WITH_TWO_HEADERS, file);

    const sent = sentRequestOf(fetchStub);
    expect(sent.headers.get("content-type")).toBe("image/jpeg");
    expect(sent.headers.get("x-amz-meta-origin")).toBe("studio");
    expect(sent.headers.get("authorization")).toBeNull();
  });

  test("should give uploaded when the storage answers 200", async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 200 }));

    expect(await uploadMediaFile(ADDRESS_WITH_TWO_HEADERS, file)).toStrictEqual(UPLOADED);
  });

  test.each([
    ["a 403 for a body of another size", 403],
    ["a 400", 400],
    ["a 500", 500],
    ["a 503", 503],
  ])("should give unavailable when the storage refuses with %s", async (_name, status) => {
    fetchStub.mockResolvedValue(
      new Response("<Error><Code>SignatureDoesNotMatch</Code></Error>", {
        status,
        headers: { "content-type": "application/xml" },
      }),
    );

    expect(await uploadMediaFile(ADDRESS_WITH_TWO_HEADERS, file)).toStrictEqual(UNAVAILABLE);
  });

  test("should give unavailable when the storage cannot be reached", async () => {
    fetchStub.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await uploadMediaFile(ADDRESS_WITH_TWO_HEADERS, file)).toStrictEqual(UNAVAILABLE);
  });

  // Spec 012 FR-019: a narration file goes the same way, with its own address's headers and no token.
  test("should send an audio file's bytes to its upload address with that address's headers and no token", async () => {
    const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0xff, 0xfb, 0x90, 0x64]);
    fetchStub.mockResolvedValue(new Response(null, { status: 200 }));

    const uploaded = await uploadMediaFile(
      AUDIO_UPLOAD_ADDRESS,
      new File([audioBytes], "harbour narration.mp3", { type: "" }),
    );

    const sent = sentRequestOf(fetchStub);
    expect(uploaded).toStrictEqual(UPLOADED);
    expect(sent.method).toBe("PUT");
    expect(sent.url).toBe(AUDIO_UPLOAD_ADDRESS.url);
    expect(sent.headers.get("content-type")).toBe("audio/mpeg");
    expect(sent.headers.get("authorization")).toBeNull();
    expect(new Uint8Array(await sent.arrayBuffer())).toStrictEqual(audioBytes);
  });
});
