import { afterEach, describe, expect, test, vi } from "vitest";

import type { BegunProcessing, FinishedImage, StoredMediaImage } from "../../apps/api/src/media/media.js";
import { type OneAtATime, oneAtATime } from "../../apps/api/src/media/one-at-a-time.js";
import { buildServer } from "../../apps/api/src/server.js";
import {
  ApiRefusal,
  ImageType,
  ImageVariant,
  type Me,
  MediaFailure,
  MediaFault,
  MediaKind,
  MediaStatus,
  type RefusalResult,
  Role,
} from "../../packages/contracts/src/index.js";
import { isUploadOver, type StoredMedia } from "../../packages/domain/src/index.js";
import { imageOf } from "../images.js";
import {
  authenticateGiving,
  callCountOf,
  exhibitionStoreWith,
  JSON_TYPE,
  mediaStorageWith,
  mediaStoreWith,
  mediaWith,
  resolvingFault,
  send,
  sendRaw,
  SIGNED_IN_USER_ID,
  unreadableBodiesOf,
} from "./support.js";

// Spec 011 T006: the five media routes through Fastify's inject, with a stub sign-in check, a stub store and a stub
// storage that record their calls, and a stub clock (FR-001 to FR-014, FR-017). Each route answers the store's result
// with its status; a fault is its code and nothing more, with the status of its code. The store always gets the
// signed-in creator's id and the clock's time, never values from the request. A ready image's copies are answered at
// the storage's public addresses; an image that is not ready has none. An id that is not a UUID, an unreadable body and
// a refused sign-in reach neither the store nor the storage.
// A confirm first looks for the stored original: with none, it is refused `not-uploaded` until the upload is over (15
// minutes after the address expired), then the image is failed `not-uploaded`; processing never begins. An upload
// request first settles the creator's pending images whose upload is over and that have no stored original. A storage
// that fails while looking for an original is a 500, with nothing changed. Each
// confirm and retry is processed in its turn of the queue, within one deadline: 10 minutes after processing began, the
// wait included. An attempt with no time left at its turn fails without reading the original; a storage call that never
// answers ends at the deadline, and the queue goes on. A storage error ends the attempt `processing-failed`. The copies
// are processed for real (sharp) from a small generated original.

const WEB_ORIGIN = "https://studio.example.com";
const ME: Me = { userId: SIGNED_IN_USER_ID, email: "ana@example.com", role: Role.Creator };
const OTHER_CREATOR_ID = "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70";
const IMAGE_ID = "5f0c3a8e-2b1d-4c6e-9f7a-8b9c0d1e2f3a";
const SECOND_IMAGE_ID = "9c4e2f10-7d3b-4a8e-b1c2-5f6a7b8c9d0e";
const THIRD_IMAGE_ID = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const IMAGE_URL = `/media/images/${IMAGE_ID}`;
const CONFIRM_URL = `${IMAGE_URL}/confirm`;
const RETRY_URL = `${IMAGE_URL}/retry`;
const ORIGINAL_KEY = `${SIGNED_IN_USER_ID}/${IMAGE_ID}`;
const SECOND_ORIGINAL_KEY = `${SIGNED_IN_USER_ID}/${SECOND_IMAGE_ID}`;
const STORE_ERROR_TEXT = "connection refused secret-host";

// Years after the real clock, so a route that reads the real clock instead of the one it is given fails.
const NOW = new Date("2031-05-04T10:00:00.000Z");
const TEN_MINUTES_MS = 600_000;
const SETTLE_MARGIN_MS = 900_000;
const QUOTA_BYTES = 209_715_200;

// Where the stub storage serves copies: an address no route could make up on its own.
const PUBLIC_URL = "https://storage.example.com/storage/v1/object/public/media-public";
const UPLOAD_ADDRESS = {
  url: "https://storage.example.com/storage/v1/s3/media-original/key?X-Amz-Signature=abc",
  headers: { "content-type": "image/jpeg" },
};
const COPY_FOLDER = "images/3b1f0c52-8d0e-4a57-9a3c-1f6e2d4b7a90";
// A copy's key as the attempt writes it: a new random folder per attempt.
const COPY_KEY_PATTERN =
  /^images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(thumb|gallery|story)\.webp$/;

// What the stub store answers, typed by the store.
const PENDING_IMAGE: StoredMediaImage = {
  id: IMAGE_ID,
  fileName: "harbour.jpg",
  status: MediaStatus.Pending,
  failure: null,
  isSoft: false,
  width: null,
  height: null,
  variants: null,
  createdAt: "2031-05-04T09:59:00.000Z",
};
const READY_IMAGE: StoredMediaImage = {
  ...PENDING_IMAGE,
  status: MediaStatus.Ready,
  isSoft: true,
  width: 1500,
  height: 1000,
  variants: {
    [ImageVariant.Thumb]: { key: `${COPY_FOLDER}/thumb.webp`, width: 400, height: 267 },
    [ImageVariant.Gallery]: { key: `${COPY_FOLDER}/gallery.webp`, width: 1500, height: 1000 },
    [ImageVariant.Story]: { key: `${COPY_FOLDER}/story.webp`, width: 1500, height: 1000 },
  },
};
const PROCESSING_IMAGE: StoredMediaImage = { ...PENDING_IMAGE, status: MediaStatus.Processing };
const FAILED_IMAGE: StoredMediaImage = {
  ...PENDING_IMAGE,
  status: MediaStatus.Failed,
  failure: MediaFailure.ProcessingFailed,
};
const NOT_UPLOADED_IMAGE: StoredMediaImage = {
  ...PENDING_IMAGE,
  status: MediaStatus.Failed,
  failure: MediaFailure.NotUploaded,
};

// The same on the wire. Literals on purpose: a changed enum value fails.
const PENDING_BODY = {
  id: IMAGE_ID,
  fileName: "harbour.jpg",
  status: "pending",
  failure: null,
  isSoft: false,
  width: null,
  height: null,
  variants: null,
  createdAt: "2031-05-04T09:59:00.000Z",
};
const READY_BODY = {
  ...PENDING_BODY,
  status: "ready",
  isSoft: true,
  width: 1500,
  height: 1000,
  variants: {
    thumb: { url: `${PUBLIC_URL}/${COPY_FOLDER}/thumb.webp`, width: 400, height: 267 },
    gallery: { url: `${PUBLIC_URL}/${COPY_FOLDER}/gallery.webp`, width: 1500, height: 1000 },
    story: { url: `${PUBLIC_URL}/${COPY_FOLDER}/story.webp`, width: 1500, height: 1000 },
  },
};
const PROCESSING_BODY = { ...PENDING_BODY, status: "processing" };
const FAILED_BODY = { ...PENDING_BODY, status: "failed", failure: "processing-failed" };
const NOT_UPLOADED_BODY = { ...PENDING_BODY, status: "failed", failure: "not-uploaded" };
const NOT_FOUND_BODY = { error: "not-found" };
const NOT_UPLOADED_FAULT_BODY = { error: "not-uploaded" };
const NOT_SIGNED_IN_BODY = { error: "not-signed-in" };
const NOT_INVITED_BODY = { error: "not-invited" };

const UPLOAD_BODY = { fileName: "harbour.jpg", type: "image/jpeg", size: 1_048_576 };

// The status of each fault (FR-001, FR-007, FR-011): literals, so a changed table fails.
const FAULT_STATUSES = [
  { fault: MediaFault.NotFound, statusCode: 404 },
  { fault: MediaFault.Invalid, statusCode: 400 },
  { fault: MediaFault.UnsupportedType, statusCode: 415 },
  { fault: MediaFault.TooLarge, statusCode: 413 },
  { fault: MediaFault.OverQuota, statusCode: 409 },
  { fault: MediaFault.NotUploaded, statusCode: 409 },
  { fault: MediaFault.AlreadyProcessed, statusCode: 409 },
  { fault: MediaFault.Processing, statusCode: 409 },
  { fault: MediaFault.NotRetryable, statusCode: 409 },
  { fault: MediaFault.NotReady, statusCode: 409 },
];

// What a beginning of processing answers: the next attempt of a JPEG, with nothing else stored by the creator.
const BEGUN: BegunProcessing = {
  attempt: 3,
  declaredType: ImageType.Jpeg,
  originalKey: ORIGINAL_KEY,
  usedBytesOthers: 0,
};

type MediaStoreStub = ReturnType<typeof mediaStoreWith>;
type MediaStorageStub = ReturnType<typeof mediaStorageWith>;
type RouteRequest = { method: "GET" | "POST"; url: string; body?: Record<string, unknown> };

const ROUTES = [
  { route: "GET /media/images", method: "GET", url: "/media/images" },
  { route: "POST /media/images", method: "POST", url: "/media/images", body: UPLOAD_BODY },
  { route: "GET /media/images/:id", method: "GET", url: IMAGE_URL },
  { route: "POST /media/images/:id/confirm", method: "POST", url: CONFIRM_URL },
  { route: "POST /media/images/:id/retry", method: "POST", url: RETRY_URL },
] satisfies Array<RouteRequest & { route: string }>;

const servers: Array<ReturnType<typeof buildServer>> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

type ServerParts = {
  store?: MediaStoreStub;
  storage?: MediaStorageStub;
  queue?: OneAtATime;
  now?: () => Date;
  signIn?: Me | RefusalResult;
};

// A server with the stub media and the stub clock (at `NOW` unless given), whose sign-in check gives the signed-in
// creator or the refusal given.
function serverWith({
  store = mediaStoreWith(),
  storage = mediaStorageWith(),
  queue = oneAtATime(),
  now = () => NOW,
  signIn = ME,
}: ServerParts = {}) {
  const server = buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate: authenticateGiving(signIn),
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStoreWith(),
    media: mediaWith({ store, storage, queue, now }),
  });
  servers.push(server);
  return server;
}

// A store function that gives the answers in order, and the last one from then on.
const answersInOrder =
  <Answer>(...answers: Answer[]) =>
  () => {
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return Promise.resolve(answer as Answer);
  };

// A storage that serves copies under `PUBLIC_URL` and does what `functions` gives.
const storageWith = (functions: Parameters<typeof mediaStorageWith>[0] = {}) =>
  mediaStorageWith({ publicUrlOf: (key) => `${PUBLIC_URL}/${key}`, ...functions });

// A clock the test moves.
function clockAt(start: Date) {
  let current = start;
  return {
    now: () => current,
    set: (time: Date) => {
      current = time;
    },
  };
}

const atOffset = (milliseconds: number, from = NOW) => new Date(from.getTime() + milliseconds);

// The real queue, with the clock moved to the next of `turnTimes` when each task's turn comes: the wait in the queue.
function queueMovingClock(clock: ReturnType<typeof clockAt>, turnTimes: Date[]): OneAtATime {
  const queue = oneAtATime();
  return {
    run: (task) =>
      queue.run(() => {
        const turnTime = turnTimes.shift();
        if (turnTime !== undefined) clock.set(turnTime);
        return task();
      }),
  };
}

// A queue that counts the tasks it is given and runs none.
function refusingQueue() {
  let count = 0;
  const queue: OneAtATime = {
    run: () => {
      count += 1;
      return Promise.reject(new Error("The processing queue was not expected to be used"));
    },
  };
  return { queue, runCount: () => count };
}

// A queue that holds each task until the test lets it run.
function heldQueue() {
  const held: Array<() => void> = [];
  const queue: OneAtATime = {
    run: (task) =>
      new Promise((resolve, reject) => {
        held.push(() => {
          task().then(resolve, reject);
        });
      }),
  };
  return {
    queue,
    heldCount: () => held.length,
    release: () => held.shift()?.(),
  };
}

// The original the stub storage gives: a 1500 × 1000 JPEG, ready with the warning and copies of 1500 and 400 px.
const ORIGINAL = await imageOf({ type: ImageType.Jpeg, width: 1500, height: 1000 });
// A WebP file starts with "RIFF", its length, then "WEBP".
const isWebp = (body: Buffer) =>
  body.subarray(0, 4).toString("latin1") === "RIFF" && body.subarray(8, 12).toString("latin1") === "WEBP";

// A store and a storage through which a confirm or a retry of `IMAGE_ID` processes `original` and is then read as
// `answered`.
function processingParts({
  original = ORIGINAL,
  begun = BEGUN,
  answered = READY_IMAGE,
}: { original?: Buffer; begun?: BegunProcessing; answered?: StoredMediaImage } = {}) {
  const store = mediaStoreWith({
    read: answersInOrder<StoredMediaImage>(PENDING_IMAGE, answered),
    beginProcessing: () => Promise.resolve(begun),
    finish: () => Promise.resolve(),
  });
  const storage = storageWith({
    sizeOf: () => Promise.resolve(original.length),
    readOriginal: () => Promise.resolve(original),
    writeCopy: () => Promise.resolve(),
  });
  return { store, storage };
}

// The result the store was given to finish with, from its only call.
function finishedWith(store: MediaStoreStub) {
  expect(store.finish).toHaveBeenCalledTimes(1);
  const [call] = store.finish.mock.calls;
  if (call === undefined) throw new Error("finish was not called");
  return call[0];
}

const FAILED_RESULT: FinishedImage = { failure: MediaFailure.ProcessingFailed };

describe("GET /media/images", () => {
  test("should answer 200 with the store's images, the ready one's copies at the storage's public addresses, the used bytes and the quota", async () => {
    const store = mediaStoreWith({
      list: () =>
        Promise.resolve({
          images: [READY_IMAGE, { ...PENDING_IMAGE, id: SECOND_IMAGE_ID }, { ...FAILED_IMAGE, id: THIRD_IMAGE_ID }],
          usedBytes: 12_345,
        }),
    });

    const response = await send(serverWith({ store, storage: storageWith() }), { method: "GET", url: "/media/images" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(response.json()).toStrictEqual({
      images: [READY_BODY, { ...PENDING_BODY, id: SECOND_IMAGE_ID }, { ...FAILED_BODY, id: THIRD_IMAGE_ID }],
      usedBytes: 12_345,
      quotaBytes: QUOTA_BYTES,
    });
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Image, NOW]]);
  });

  test("should ask the store for the signed-in creator's images when the query names another creator", async () => {
    const store = mediaStoreWith({ list: () => Promise.resolve({ images: [], usedBytes: 0 }) });

    const response = await send(serverWith({ store }), {
      method: "GET",
      url: `/media/images?ownerId=${OTHER_CREATOR_ID}&creatorId=${OTHER_CREATOR_ID}`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ images: [], usedBytes: 0, quotaBytes: QUOTA_BYTES });
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Image, NOW]]);
  });
});

describe("POST /media/images", () => {
  test("should answer 201 with the waiting image and its upload address, made for the creator's key, the type and the size, giving the store the file name without the spaces around it", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([]),
      requestUpload: () => Promise.resolve(PENDING_IMAGE),
    });
    const storage = storageWith({ uploadAddressOf: () => Promise.resolve(UPLOAD_ADDRESS) });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/images",
      body: { ...UPLOAD_BODY, fileName: "  harbour.jpg " },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(response.json()).toStrictEqual({ image: PENDING_BODY, upload: UPLOAD_ADDRESS });
    expect(store.requestUpload.mock.calls).toStrictEqual([
      [
        SIGNED_IN_USER_ID,
        { kind: MediaKind.Image, fileName: "harbour.jpg", type: ImageType.Jpeg, size: 1_048_576 },
        NOW,
      ],
    ]);
    expect(storage.uploadAddressOf.mock.calls).toEqual([
      [expect.objectContaining({ key: ORIGINAL_KEY, type: ImageType.Jpeg, size: 1_048_576 })],
    ]);
    // The address works 15 minutes (FR-002): the storage's default, or that value given.
    expect([undefined, 900]).toContain(storage.uploadAddressOf.mock.calls[0]?.[0].expirySeconds);
    expect(store.requestUpload.mock.invocationCallOrder[0]).toBeLessThan(
      storage.uploadAddressOf.mock.invocationCallOrder[0] ?? 0,
    );
  });

  test("should first settle each of the creator's images whose upload is over and has no stored original, and leave one with an original", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([PENDING_IMAGE, { ...PENDING_IMAGE, id: SECOND_IMAGE_ID }]),
      settle: () => Promise.resolve(),
      requestUpload: () => Promise.resolve({ ...PENDING_IMAGE, id: THIRD_IMAGE_ID }),
    });
    const storage = storageWith({
      sizeOf: (key) => Promise.resolve(key === ORIGINAL_KEY ? undefined : 1_000),
      uploadAddressOf: () => Promise.resolve(UPLOAD_ADDRESS),
    });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/images",
      body: UPLOAD_BODY,
    });

    expect(response.statusCode).toBe(201);
    expect(store.pendingOver.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, NOW]]);
    expect(storage.sizeOf.mock.calls.map(([key]) => key).sort()).toStrictEqual(
      [ORIGINAL_KEY, SECOND_ORIGINAL_KEY].sort(),
    );
    expect(store.settle.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, IMAGE_ID, NOW]]);
    expect(store.settle.mock.invocationCallOrder[0]).toBeLessThan(store.requestUpload.mock.invocationCallOrder[0] ?? 0);
  });

  test("should neither look for an original nor settle anything when no upload of the creator is over", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([]),
      requestUpload: () => Promise.resolve(PENDING_IMAGE),
    });
    const storage = storageWith({ uploadAddressOf: () => Promise.resolve(UPLOAD_ADDRESS) });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/images",
      body: UPLOAD_BODY,
    });

    expect(response.statusCode).toBe(201);
    expect(store.pendingOver.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, NOW]]);
    expect(storage.sizeOf).not.toHaveBeenCalled();
    expect(store.settle).not.toHaveBeenCalled();
  });

  test.each(FAULT_STATUSES)(
    "should answer the store's fault $fault with $statusCode and exactly its code, without an upload address",
    async ({ fault, statusCode }) => {
      const store = mediaStoreWith({
        pendingOver: () => Promise.resolve([]),
        requestUpload: resolvingFault(fault),
      });
      const storage = storageWith();

      const response = await send(serverWith({ store, storage }), {
        method: "POST",
        url: "/media/images",
        body: UPLOAD_BODY,
      });

      expect(response.statusCode).toBe(statusCode);
      expect(response.headers["content-type"]).toContain(JSON_TYPE);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(storage.uploadAddressOf).not.toHaveBeenCalled();
    },
  );

  test("should give the store a type it does not accept as it came, to be judged there", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([]),
      requestUpload: resolvingFault(MediaFault.UnsupportedType),
    });

    const response = await send(serverWith({ store }), {
      method: "POST",
      url: "/media/images",
      body: { ...UPLOAD_BODY, type: "image/svg+xml" },
    });

    expect(response.statusCode).toBe(415);
    expect(response.json()).toStrictEqual({ error: "unsupported-type" });
    expect(store.requestUpload.mock.calls[0]?.[1]).toStrictEqual({
      kind: MediaKind.Image,
      fileName: "harbour.jpg",
      type: "image/svg+xml",
      size: 1_048_576,
    });
  });

  test("should answer 500 without the error's text when the upload address cannot be made", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([]),
      requestUpload: () => Promise.resolve(PENDING_IMAGE),
    });
    const storage = storageWith({ uploadAddressOf: () => Promise.reject(new Error(STORE_ERROR_TEXT)) });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/images",
      body: UPLOAD_BODY,
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret-host");
    expect(response.body).not.toContain("connection refused");
  });

  test("should answer 500 without the error's text, settling and storing nothing, when looking for an original fails", async () => {
    const store = mediaStoreWith({ pendingOver: () => Promise.resolve([PENDING_IMAGE]) });
    const storage = storageWith({ sizeOf: () => Promise.reject(new Error(STORE_ERROR_TEXT)) });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/images",
      body: UPLOAD_BODY,
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret-host");
    expect(response.body).not.toContain("connection refused");
    expect(store.settle).not.toHaveBeenCalled();
    expect(store.requestUpload).not.toHaveBeenCalled();
    expect(storage.uploadAddressOf).not.toHaveBeenCalled();
  });

  // A body Fastify cannot read is answered by the server's error handler, shared with the exhibitions: pinned against
  // the media's own code (plan "The routes").
  test.each([
    ...unreadableBodiesOf(UPLOAD_BODY),
    {
      case: "a body without its file name",
      payload: JSON.stringify({ type: "image/jpeg", size: 1 }),
      contentType: JSON_TYPE,
    },
    {
      case: "a file name of spaces",
      payload: JSON.stringify({ ...UPLOAD_BODY, fileName: "   " }),
      contentType: JSON_TYPE,
    },
    {
      case: "a size that is not whole",
      payload: JSON.stringify({ ...UPLOAD_BODY, size: 1.5 }),
      contentType: JSON_TYPE,
    },
    {
      case: "a field the server does not know",
      payload: JSON.stringify({ ...UPLOAD_BODY, ownerId: OTHER_CREATOR_ID }),
      contentType: JSON_TYPE,
    },
  ])(
    "should answer 400 with exactly the invalid code, without calling the store or the storage, for $case",
    async ({ payload, contentType }) => {
      const store = mediaStoreWith();
      const storage = mediaStorageWith();

      const response = await sendRaw(serverWith({ store, storage }), {
        method: "POST",
        url: "/media/images",
        payload,
        contentType,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toStrictEqual({ error: MediaFault.Invalid });
      expect(callCountOf(store, storage)).toBe(0);
    },
  );
});

describe("GET /media/images/:id", () => {
  test("should answer 200 with the store's ready image, its copies at the storage's public addresses", async () => {
    const store = mediaStoreWith({ read: () => Promise.resolve(READY_IMAGE) });

    const response = await send(serverWith({ store, storage: storageWith() }), { method: "GET", url: IMAGE_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_BODY);
    expect(store.read.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Image, IMAGE_ID, NOW]]);
  });

  test.each([
    { state: "pending", image: PENDING_IMAGE, body: PENDING_BODY },
    { state: "processing", image: PROCESSING_IMAGE, body: PROCESSING_BODY },
    { state: "failed", image: FAILED_IMAGE, body: FAILED_BODY },
  ])("should answer a $state image exactly, with no copy's address", async ({ image, body }) => {
    const store = mediaStoreWith({ read: () => Promise.resolve(image) });

    const response = await send(serverWith({ store, storage: storageWith() }), { method: "GET", url: IMAGE_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(body);
  });

  test("should answer 404 with exactly the not-found code when the store does not find the creator's image", async () => {
    const store = mediaStoreWith({ read: resolvingFault(MediaFault.NotFound) });

    const response = await send(serverWith({ store }), { method: "GET", url: IMAGE_URL });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
  });
});

describe("POST /media/images/:id/confirm of an uploaded image", () => {
  test("should answer 200 with the image as the store reads it after the attempt, having begun with the original's real size", async () => {
    const { store, storage } = processingParts();

    const response = await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_BODY);
    expect(storage.sizeOf.mock.calls.map(([key]) => key)).toStrictEqual([ORIGINAL_KEY]);
    expect(store.beginProcessing.mock.calls).toEqual([
      [SIGNED_IN_USER_ID, MediaKind.Image, IMAGE_ID, { isRetry: false, now: NOW, size: ORIGINAL.length }],
    ]);
    expect(storage.sizeOf.mock.invocationCallOrder[0]).toBeLessThan(
      store.beginProcessing.mock.invocationCallOrder[0] ?? 0,
    );
    expect(store.read.mock.calls.at(-1)).toStrictEqual([SIGNED_IN_USER_ID, MediaKind.Image, IMAGE_ID, NOW]);
    expect(store.read.mock.invocationCallOrder.at(-1)).toBeGreaterThan(store.finish.mock.invocationCallOrder[0] ?? 0);
  });

  test("should write the three WebP copies under one new folder and finish the attempt ready with their keys, sizes and bytes", async () => {
    const { store, storage } = processingParts();

    await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(storage.readOriginal.mock.calls).toEqual([[ORIGINAL_KEY, { abortSignal: expect.any(AbortSignal) }]]);
    const written = storage.writeCopy.mock.calls.map(([copy]) => copy);
    expect(written).toHaveLength(3);
    expect(written.every((copy) => isWebp(copy.body) && copy.abortSignal instanceof AbortSignal)).toBe(true);
    expect(written.map((copy) => copy.type)).toStrictEqual([ImageType.Webp, ImageType.Webp, ImageType.Webp]);
    const keys = written.map((copy) => COPY_KEY_PATTERN.exec(copy.key));
    expect(new Set(keys.map((match) => match?.[1])).size).toBe(1);
    expect(keys.map((match) => match?.[2]).sort()).toStrictEqual(["gallery", "story", "thumb"]);
    const keyOf = (variant: string) => written.find((copy) => copy.key.endsWith(`/${variant}.webp`))?.key;
    expect(finishedWith(store)).toStrictEqual({
      id: IMAGE_ID,
      attempt: 3,
      result: {
        size: ORIGINAL.length,
        width: 1500,
        height: 1000,
        isSoft: true,
        variants: {
          [ImageVariant.Thumb]: { key: keyOf("thumb"), width: 400, height: 267 },
          [ImageVariant.Gallery]: { key: keyOf("gallery"), width: 1500, height: 1000 },
          [ImageVariant.Story]: { key: keyOf("story"), width: 1500, height: 1000 },
        },
        variantsSize: written.reduce((total, copy) => total + copy.body.length, 0),
      },
      now: NOW,
    });
  });

  test.each([
    {
      case: "the declared type the attempt began with is not the original's",
      begun: { ...BEGUN, declaredType: ImageType.Png },
      failure: MediaFailure.TypeMismatch,
    },
    {
      case: "the creator's other images and the original take the count one byte over the quota",
      begun: { ...BEGUN, usedBytesOthers: QUOTA_BYTES - ORIGINAL.length + 1 },
      failure: MediaFailure.OverQuota,
    },
  ])("should finish the attempt rejected with $failure, writing no copy, when $case", async ({ begun, failure }) => {
    const { store, storage } = processingParts({ begun, answered: { ...FAILED_IMAGE, failure } });

    const response = await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ ...FAILED_BODY, failure });
    expect(finishedWith(store)).toStrictEqual({ id: IMAGE_ID, attempt: 3, result: { failure }, now: NOW });
    expect(storage.writeCopy).not.toHaveBeenCalled();
  });

  test("should finish the attempt failed processing-failed, writing no copy, when the original cannot be read from storage", async () => {
    const { store, storage } = processingParts({ answered: FAILED_IMAGE });
    storage.readOriginal.mockImplementation(() => Promise.reject(new Error(STORE_ERROR_TEXT)));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(FAILED_BODY);
    expect(finishedWith(store)).toStrictEqual({ id: IMAGE_ID, attempt: 3, result: FAILED_RESULT, now: NOW });
    expect(storage.writeCopy).not.toHaveBeenCalled();
  });

  test("should finish the attempt failed processing-failed when writing a copy fails", async () => {
    const { store, storage } = processingParts({ answered: FAILED_IMAGE });
    storage.writeCopy
      .mockImplementationOnce(() => Promise.resolve())
      .mockImplementationOnce(() => Promise.reject(new Error(STORE_ERROR_TEXT)));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(FAILED_BODY);
    expect(finishedWith(store)).toStrictEqual({ id: IMAGE_ID, attempt: 3, result: FAILED_RESULT, now: NOW });
  });
});

describe("POST /media/images/:id/confirm of an image whose original is not stored", () => {
  const EXPIRY = atOffset(-SETTLE_MARGIN_MS);

  // A store holding one pending image of the signed-in creator whose address expires at `EXPIRY`: it settles the image
  // only once its upload is over at the time it is given, as the real store does (T005).
  function pendingImageStore() {
    const stored: StoredMedia = {
      kind: MediaKind.Image,
      ownerId: SIGNED_IN_USER_ID,
      status: MediaStatus.Pending,
      failure: null,
      declaredSize: 1_000,
      size: null,
      variantsSize: 0,
      processingStartedAt: null,
      uploadExpiresAt: EXPIRY,
    };
    let isSettled = false;
    const isOursOver = (creatorId: string, now: Date) =>
      creatorId === SIGNED_IN_USER_ID && !isSettled && isUploadOver(stored, now);
    const store = mediaStoreWith({
      read: () => Promise.resolve(isSettled ? NOT_UPLOADED_IMAGE : PENDING_IMAGE),
      pendingOver: (creatorId, now) => Promise.resolve(isOursOver(creatorId, now) ? [PENDING_IMAGE] : []),
      settle: (creatorId, id, now) => {
        if (id === IMAGE_ID && isOursOver(creatorId, now)) isSettled = true;
        return Promise.resolve();
      },
    });
    return { store, isSettled: () => isSettled };
  }

  test.each([
    { case: "1 ms after its address expired", confirmedAt: atOffset(1, EXPIRY) },
    { case: "1 ms before its upload is over", confirmedAt: atOffset(SETTLE_MARGIN_MS - 1, EXPIRY) },
  ])(
    "should answer 409 not-uploaded $case, leave the image waiting and never begin processing",
    async ({ confirmedAt }) => {
      const { store, isSettled } = pendingImageStore();
      const storage = storageWith({ sizeOf: () => Promise.resolve(undefined) });

      const response = await send(serverWith({ store, storage, now: () => confirmedAt }), {
        method: "POST",
        url: CONFIRM_URL,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toStrictEqual(NOT_UPLOADED_FAULT_BODY);
      expect(storage.sizeOf.mock.calls.map(([key]) => key)).toStrictEqual([ORIGINAL_KEY]);
      expect(isSettled()).toBe(false);
      expect(store.beginProcessing).not.toHaveBeenCalled();
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );

  test.each([
    { case: "once its upload is over", confirmedAt: atOffset(SETTLE_MARGIN_MS, EXPIRY) },
    { case: "an hour after its upload is over", confirmedAt: atOffset(SETTLE_MARGIN_MS + 3_600_000, EXPIRY) },
  ])(
    "should answer 200 with the image failed not-uploaded $case, never beginning processing",
    async ({ confirmedAt }) => {
      const { store, isSettled } = pendingImageStore();
      const storage = storageWith({ sizeOf: () => Promise.resolve(undefined) });

      const response = await send(serverWith({ store, storage, now: () => confirmedAt }), {
        method: "POST",
        url: CONFIRM_URL,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual(NOT_UPLOADED_BODY);
      expect(isSettled()).toBe(true);
      expect(store.beginProcessing).not.toHaveBeenCalled();
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );

  test.each([
    { case: "before its upload is over", confirmedAt: atOffset(1, EXPIRY) },
    { case: "once its upload is over", confirmedAt: atOffset(SETTLE_MARGIN_MS, EXPIRY) },
  ])(
    "should answer 500 without the error's text $case when looking for the original fails, changing and queueing nothing",
    async ({ confirmedAt }) => {
      const { store, isSettled } = pendingImageStore();
      const storage = storageWith({ sizeOf: () => Promise.reject(new Error(STORE_ERROR_TEXT)) });
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue, now: () => confirmedAt }), {
        method: "POST",
        url: CONFIRM_URL,
      });

      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain("secret-host");
      expect(response.body).not.toContain("connection refused");
      expect(isSettled()).toBe(false);
      expect(store.settle).not.toHaveBeenCalled();
      expect(store.beginProcessing).not.toHaveBeenCalled();
      expect(runCount()).toBe(0);
    },
  );
});

describe("POST /media/images/:id/confirm refused", () => {
  test("should answer 404 for an image the store does not find for the creator, without asking the storage or beginning processing", async () => {
    const store = mediaStoreWith({ read: resolvingFault(MediaFault.NotFound) });
    const storage = mediaStorageWith();

    const response = await send(serverWith({ store, storage }), { method: "POST", url: CONFIRM_URL });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
    expect(callCountOf(storage)).toBe(0);
    expect(store.beginProcessing).not.toHaveBeenCalled();
  });

  test.each([
    { fault: MediaFault.AlreadyProcessed, image: READY_IMAGE, statusCode: 409 },
    { fault: MediaFault.Processing, image: PROCESSING_IMAGE, statusCode: 409 },
    { fault: MediaFault.AlreadyProcessed, image: FAILED_IMAGE, statusCode: 409 },
    { fault: MediaFault.NotRetryable, image: NOT_UPLOADED_IMAGE, statusCode: 409 },
    { fault: MediaFault.NotFound, image: READY_IMAGE, statusCode: 404 },
  ])(
    "should answer $statusCode with exactly $fault when beginning processing of a $image.status image is refused, nothing queued",
    async ({ fault, image, statusCode }) => {
      const store = mediaStoreWith({ read: () => Promise.resolve(image), beginProcessing: resolvingFault(fault) });
      const storage = storageWith({ sizeOf: () => Promise.resolve(1_000) });
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue }), { method: "POST", url: CONFIRM_URL });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(runCount()).toBe(0);
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );
});

describe("POST /media/images/:id/retry", () => {
  test("should begin a retry without a size, process the stored original and answer the image as the store then reads it", async () => {
    const { store, storage } = processingParts();
    store.read.mockImplementation(() => Promise.resolve(READY_IMAGE));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: RETRY_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_BODY);
    expect(store.beginProcessing.mock.calls).toEqual([
      [SIGNED_IN_USER_ID, MediaKind.Image, IMAGE_ID, { isRetry: true, now: NOW }],
    ]);
    expect(store.beginProcessing.mock.calls[0]?.[3].size).toBeUndefined();
    expect(storage.readOriginal.mock.calls.map(([key]) => key)).toStrictEqual([ORIGINAL_KEY]);
    expect(finishedWith(store)).toMatchObject({
      id: IMAGE_ID,
      attempt: 3,
      now: NOW,
      result: { size: ORIGINAL.length },
    });
  });

  test("should write each attempt's copies under a new folder", async () => {
    const { store, storage } = processingParts();
    store.read.mockImplementation(() => Promise.resolve(READY_IMAGE));
    const server = serverWith({ store, storage });

    await send(server, { method: "POST", url: RETRY_URL });
    await send(server, { method: "POST", url: RETRY_URL });

    const folders = storage.writeCopy.mock.calls.map(([copy]) => COPY_KEY_PATTERN.exec(copy.key)?.[1]);
    expect(folders).toHaveLength(6);
    expect(new Set(folders.slice(0, 3)).size).toBe(1);
    expect(new Set(folders.slice(3)).size).toBe(1);
    expect(folders[0]).not.toBe(folders[3]);
  });

  test.each([
    { fault: MediaFault.NotUploaded, statusCode: 409 },
    { fault: MediaFault.AlreadyProcessed, statusCode: 409 },
    { fault: MediaFault.Processing, statusCode: 409 },
    { fault: MediaFault.NotRetryable, statusCode: 409 },
    { fault: MediaFault.NotFound, statusCode: 404 },
  ])(
    "should answer $statusCode with exactly $fault when the retry is refused, nothing queued or read",
    async ({ fault, statusCode }) => {
      const store = mediaStoreWith({
        read: () => Promise.resolve(FAILED_IMAGE),
        beginProcessing: resolvingFault(fault),
      });
      const storage = storageWith({ sizeOf: () => Promise.resolve(1_000) });
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue }), { method: "POST", url: RETRY_URL });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(runCount()).toBe(0);
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );
});

describe("the processing queue", () => {
  test.each([
    // A confirm reads the waiting image first; a retry may read only the answer.
    { route: "confirm", url: CONFIRM_URL, reads: [PENDING_IMAGE, READY_IMAGE] },
    { route: "retry", url: RETRY_URL, reads: [READY_IMAGE] },
  ])(
    "should begin processing on a $route, then read nothing until the queue gives the attempt its turn",
    async ({ url, reads }) => {
      const { store, storage } = processingParts();
      store.read.mockImplementation(answersInOrder<StoredMediaImage>(...reads));
      const held = heldQueue();
      let isAnswered = false;

      const pending = send(serverWith({ store, storage, queue: held.queue }), { method: "POST", url }).finally(() => {
        isAnswered = true;
      });
      await vi.waitFor(() => expect(held.heldCount()).toBe(1));

      expect(store.beginProcessing).toHaveBeenCalledTimes(1);
      expect(storage.readOriginal).not.toHaveBeenCalled();
      expect(store.finish).not.toHaveBeenCalled();
      expect(isAnswered).toBe(false);

      held.release();
      const response = await pending;
      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual(READY_BODY);
      expect(storage.readOriginal).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    { case: "exactly at its deadline", turnAt: atOffset(TEN_MINUTES_MS) },
    { case: "1 ms past its deadline", turnAt: atOffset(TEN_MINUTES_MS + 1) },
  ])(
    "should finish an attempt whose turn comes $case failed processing-failed, without reading the original",
    async ({ turnAt }) => {
      const { store, storage } = processingParts({ answered: FAILED_IMAGE });
      const clock = clockAt(NOW);

      const response = await send(
        serverWith({ store, storage, now: clock.now, queue: queueMovingClock(clock, [turnAt]) }),
        { method: "POST", url: CONFIRM_URL },
      );

      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual(FAILED_BODY);
      expect(store.beginProcessing.mock.calls[0]?.[3].now).toStrictEqual(NOW);
      expect(finishedWith(store)).toStrictEqual({ id: IMAGE_ID, attempt: 3, result: FAILED_RESULT, now: turnAt });
      expect(storage.readOriginal).not.toHaveBeenCalled();
      expect(storage.writeCopy).not.toHaveBeenCalled();
    },
  );

  test(
    "should end a storage call that never answers at the attempt's deadline, finish it processing-failed and run the next attempt",
    { timeout: 10_000 },
    async () => {
      const LEFT_AT_TURN_MS = 300;
      const clock = clockAt(NOW);
      // The first attempt's turn comes 300 ms before its deadline; the second's long before its own.
      const queue = queueMovingClock(clock, [atOffset(TEN_MINUTES_MS - LEFT_AT_TURN_MS), atOffset(1_000)]);
      const begunOf = (id: string): BegunProcessing => ({ ...BEGUN, originalKey: `${SIGNED_IN_USER_ID}/${id}` });
      const store = mediaStoreWith({
        read: (_creatorId, _kind, id) => Promise.resolve({ ...FAILED_IMAGE, id }),
        beginProcessing: (_creatorId, _kind, id) => Promise.resolve(begunOf(id)),
        finish: () => Promise.resolve(),
      });
      let abortedAfterMs: number | undefined;
      const storage = storageWith({
        readOriginal: (key, { abortSignal } = {}) => {
          if (key !== ORIGINAL_KEY) return Promise.resolve(Buffer.from("not an image at all"));
          const startedAt = Date.now();
          return new Promise<Buffer>((_resolve, reject) => {
            abortSignal?.addEventListener("abort", () => {
              abortedAfterMs = Date.now() - startedAt;
              reject(new Error("aborted"));
            });
          });
        },
      });
      const server = serverWith({ store, storage, now: clock.now, queue });

      const [first, second] = await Promise.all([
        send(server, { method: "POST", url: RETRY_URL }),
        send(server, { method: "POST", url: `/media/images/${SECOND_IMAGE_ID}/retry` }),
      ]);

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      // Not before the deadline: the signal fires when the time left at its turn has passed.
      expect(abortedAfterMs).toBeGreaterThanOrEqual(LEFT_AT_TURN_MS - 50);
      expect(store.finish.mock.calls.map(([finished]) => [finished.id, finished.result])).toStrictEqual([
        [IMAGE_ID, FAILED_RESULT],
        [SECOND_IMAGE_ID, { failure: MediaFailure.Unreadable }],
      ]);
    },
  );
});

// Ids that are not UUIDs, on each route that takes one.
const MALFORMED_ID_REQUESTS = [
  "1",
  `${IMAGE_ID}0`,
  "not-a-uuid",
  IMAGE_ID.slice(1),
  encodeURIComponent("' or '1'='1"),
  encodeURIComponent(`${OTHER_CREATOR_ID}/${IMAGE_ID}`),
].flatMap((id) => [
  { method: "GET" as const, id, url: `/media/images/${id}` },
  { method: "POST" as const, id, url: `/media/images/${id}/confirm` },
  { method: "POST" as const, id, url: `/media/images/${id}/retry` },
]);

describe("an id that is not a UUID", () => {
  test.each(MALFORMED_ID_REQUESTS)(
    "should answer $method $url with 404 and exactly the not-found code, reaching neither the store, the storage nor the queue",
    async ({ method, url }) => {
      const store = mediaStoreWith();
      const storage = mediaStorageWith();
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue }), { method, url });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
      expect(callCountOf(store, storage)).toBe(0);
      expect(runCount()).toBe(0);
    },
  );
});

describe.each([
  { refusal: { refusal: ApiRefusal.NotSignedIn }, statusCode: 401, body: NOT_SIGNED_IN_BODY },
  { refusal: { refusal: ApiRefusal.NotInvited }, statusCode: 403, body: NOT_INVITED_BODY },
])("a sign-in refused with $statusCode", ({ refusal, statusCode, body }) => {
  test.each(ROUTES)(
    "should answer $route with exactly the refusal, reaching neither the store, the storage nor the queue",
    async ({ method, url, body: requestBody }) => {
      const store = mediaStoreWith();
      const storage = mediaStorageWith();
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue, signIn: refusal }), {
        method,
        url,
        body: requestBody,
      });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual(body);
      expect(callCountOf(store, storage)).toBe(0);
      expect(runCount()).toBe(0);
    },
  );
});
