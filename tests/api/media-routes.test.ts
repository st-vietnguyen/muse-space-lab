import { afterEach, describe, expect, test, vi } from "vitest";

import type {
  BegunProcessing,
  FinishedAudio,
  FinishedImage,
  StoredMediaAudio,
  StoredMediaImage,
} from "../../apps/api/src/media/media.js";
import { type OneAtATime, oneAtATime } from "../../apps/api/src/media/one-at-a-time.js";
import { buildServer } from "../../apps/api/src/server.js";
import {
  ApiRefusal,
  AudioType,
  AudioVariant,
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
import { m4aOf, MIXED_MP3, wavOf } from "../audio.js";
import { imageOf } from "../images.js";
import { NOISE } from "../noise.js";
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
  WORKER_TEST_LIMIT_MS,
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
// Spec 012 T010: the five audio routes under `/media/audio` share that flow (FR-001 to FR-017). The store is asked for
// the audio kind, always with the signed-in creator's id; a confirm or a retry processes the original for real
// (`processAudio`, its worker thread) in its turn of the one queue the images use, and a file that passes gets one copy,
// the original's own bytes with its real type, under `audio/<new uuid>/audio.mp3` (`.m4a` for an M4A). A rejected file
// gets no copy. A ready file's copy is answered at the storage's public address with its length; a file that is not
// ready has neither.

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

// Spec 012: a narration file of the signed-in creator, as the stub store answers it and as it goes on the wire.
const AUDIO_ID = "7e3d9b2a-4c1f-4e8a-9d6b-0a1b2c3d4e5f";
const SECOND_AUDIO_ID = "2f8a6c4e-1b3d-4f5a-8e7c-9d0b1a2c3e4f";
const AUDIO_URL = `/media/audio/${AUDIO_ID}`;
const AUDIO_CONFIRM_URL = `${AUDIO_URL}/confirm`;
const AUDIO_RETRY_URL = `${AUDIO_URL}/retry`;
const AUDIO_ORIGINAL_KEY = `${SIGNED_IN_USER_ID}/${AUDIO_ID}`;
const AUDIO_COPY_KEY = "audio/6a4c2e80-9b1d-4f3a-8c5e-7d9f1b3a5c7e/audio.mp3";
// A copy's key as an audio attempt writes it: a new random folder per attempt, the extension of the real type.
const AUDIO_COPY_KEY_PATTERN =
  /^audio\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/audio\.(mp3|m4a)$/;

const PENDING_AUDIO: StoredMediaAudio = {
  id: AUDIO_ID,
  fileName: "narration.mp3",
  status: MediaStatus.Pending,
  failure: null,
  durationMs: null,
  variants: null,
  createdAt: "2031-05-04T09:58:00.000Z",
};
const READY_AUDIO: StoredMediaAudio = {
  ...PENDING_AUDIO,
  status: MediaStatus.Ready,
  durationMs: 26_122,
  variants: { [AudioVariant.Audio]: { key: AUDIO_COPY_KEY } },
};
const PROCESSING_AUDIO: StoredMediaAudio = { ...PENDING_AUDIO, status: MediaStatus.Processing };
const FAILED_AUDIO: StoredMediaAudio = {
  ...PENDING_AUDIO,
  status: MediaStatus.Failed,
  failure: MediaFailure.ProcessingFailed,
};
const NOT_UPLOADED_AUDIO: StoredMediaAudio = {
  ...PENDING_AUDIO,
  status: MediaStatus.Failed,
  failure: MediaFailure.NotUploaded,
};

const PENDING_AUDIO_BODY = {
  id: AUDIO_ID,
  fileName: "narration.mp3",
  status: "pending",
  failure: null,
  durationMs: null,
  variants: null,
  createdAt: "2031-05-04T09:58:00.000Z",
};
const READY_AUDIO_BODY = {
  ...PENDING_AUDIO_BODY,
  status: "ready",
  durationMs: 26_122,
  variants: { audio: { url: `${PUBLIC_URL}/${AUDIO_COPY_KEY}` } },
};
const PROCESSING_AUDIO_BODY = { ...PENDING_AUDIO_BODY, status: "processing" };
const FAILED_AUDIO_BODY = { ...PENDING_AUDIO_BODY, status: "failed", failure: "processing-failed" };
const NOT_UPLOADED_AUDIO_BODY = { ...PENDING_AUDIO_BODY, status: "failed", failure: "not-uploaded" };

const AUDIO_UPLOAD_BODY = { fileName: "narration.mp3", type: "audio/mpeg", size: 1_048_576 };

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
  { route: "GET /media/audio", method: "GET", url: "/media/audio" },
  { route: "POST /media/audio", method: "POST", url: "/media/audio", body: AUDIO_UPLOAD_BODY },
  { route: "GET /media/audio/:id", method: "GET", url: AUDIO_URL },
  { route: "POST /media/audio/:id/confirm", method: "POST", url: AUDIO_CONFIRM_URL },
  { route: "POST /media/audio/:id/retry", method: "POST", url: AUDIO_RETRY_URL },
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

// A file of either kind as the stub store answers it.
type StoredFile = StoredMediaImage | StoredMediaAudio;

// A store and a storage through which a confirm or a retry of the file read first as `pending` (`IMAGE_ID` unless
// given) processes `original` and is then read as `answered`.
function processingParts({
  original = ORIGINAL,
  begun = BEGUN,
  pending = PENDING_IMAGE,
  answered = READY_IMAGE,
}: { original?: Buffer; begun?: BegunProcessing; pending?: StoredFile; answered?: StoredFile } = {}) {
  const store = mediaStoreWith({
    read: answersInOrder<StoredFile>(pending, answered),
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

// Spec 012: the audio routes.

// What a beginning of processing of `AUDIO_ID` answers: the next attempt of an MP3, with nothing else stored.
const AUDIO_BEGUN: BegunProcessing = {
  attempt: 2,
  declaredType: AudioType.Mpeg,
  originalKey: AUDIO_ORIGINAL_KEY,
  usedBytesOthers: 0,
};
const M4A_BEGUN: BegunProcessing = { ...AUDIO_BEGUN, declaredType: AudioType.Mp4 };

const TWENTY_MB = 20 * 1024 * 1024;
// 1,000 MPEG-1 frames of mixed bit rates at 44.1 kHz: 26,122 ms.
const MIXED_MP3_DURATION_MS = 26_122;

// A store and a storage through which a confirm or a retry of `AUDIO_ID` processes `MIXED_MP3` for real, unless the
// test gives another original, and is then read as `READY_AUDIO`.
const audioParts = (changes: Parameters<typeof processingParts>[0] = {}) =>
  processingParts({
    original: MIXED_MP3,
    begun: AUDIO_BEGUN,
    pending: PENDING_AUDIO,
    answered: READY_AUDIO,
    ...changes,
  });

// The only copy an attempt wrote.
function onlyCopyOf(storage: MediaStorageStub) {
  expect(storage.writeCopy).toHaveBeenCalledTimes(1);
  const [call] = storage.writeCopy.mock.calls;
  if (call === undefined) throw new Error("writeCopy was not called");
  return call[0];
}

describe("GET /media/audio", () => {
  test("should answer 200 with the store's narration files, the ready one's copy at the storage's public address with its length, the used bytes and the quota", async () => {
    const store = mediaStoreWith({
      list: () =>
        Promise.resolve({
          audio: [READY_AUDIO, { ...PENDING_AUDIO, id: SECOND_AUDIO_ID }, { ...FAILED_AUDIO, id: THIRD_IMAGE_ID }],
          usedBytes: 54_321,
        }),
    });

    const response = await send(serverWith({ store, storage: storageWith() }), { method: "GET", url: "/media/audio" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(response.json()).toStrictEqual({
      audio: [
        READY_AUDIO_BODY,
        { ...PENDING_AUDIO_BODY, id: SECOND_AUDIO_ID },
        { ...FAILED_AUDIO_BODY, id: THIRD_IMAGE_ID },
      ],
      usedBytes: 54_321,
      quotaBytes: QUOTA_BYTES,
    });
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Audio, NOW]]);
  });

  test("should ask the store for the signed-in creator's narration files when the query names another creator or kind", async () => {
    const store = mediaStoreWith({ list: () => Promise.resolve({ audio: [], usedBytes: 0 }) });

    const response = await send(serverWith({ store }), {
      method: "GET",
      url: `/media/audio?ownerId=${OTHER_CREATOR_ID}&creatorId=${OTHER_CREATOR_ID}&kind=image`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ audio: [], usedBytes: 0, quotaBytes: QUOTA_BYTES });
    expect(store.list.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Audio, NOW]]);
  });
});

describe("POST /media/audio", () => {
  test("should answer 201 with the waiting narration file and its upload address, made for the creator's key, the type and the size, giving the store the audio kind", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([]),
      requestUpload: () => Promise.resolve(PENDING_AUDIO),
    });
    const storage = storageWith({ uploadAddressOf: () => Promise.resolve(UPLOAD_ADDRESS) });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/audio",
      body: { ...AUDIO_UPLOAD_BODY, fileName: " narration.mp3  " },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers["content-type"]).toContain(JSON_TYPE);
    expect(response.json()).toStrictEqual({ audio: PENDING_AUDIO_BODY, upload: UPLOAD_ADDRESS });
    expect(store.requestUpload.mock.calls).toStrictEqual([
      [
        SIGNED_IN_USER_ID,
        { kind: MediaKind.Audio, fileName: "narration.mp3", type: AudioType.Mpeg, size: 1_048_576 },
        NOW,
      ],
    ]);
    expect(storage.uploadAddressOf.mock.calls).toEqual([
      [expect.objectContaining({ key: AUDIO_ORIGINAL_KEY, type: AudioType.Mpeg, size: 1_048_576 })],
    ]);
    expect([undefined, 900]).toContain(storage.uploadAddressOf.mock.calls[0]?.[0].expirySeconds);
  });

  test("should first settle each of the creator's files of either kind whose upload is over and has no stored original", async () => {
    const store = mediaStoreWith({
      pendingOver: () => Promise.resolve([PENDING_AUDIO, PENDING_IMAGE]),
      settle: () => Promise.resolve(),
      requestUpload: () => Promise.resolve({ ...PENDING_AUDIO, id: SECOND_AUDIO_ID }),
    });
    const storage = storageWith({
      sizeOf: (key) => Promise.resolve(key === AUDIO_ORIGINAL_KEY ? undefined : 1_000),
      uploadAddressOf: () => Promise.resolve(UPLOAD_ADDRESS),
    });

    const response = await send(serverWith({ store, storage }), {
      method: "POST",
      url: "/media/audio",
      body: AUDIO_UPLOAD_BODY,
    });

    expect(response.statusCode).toBe(201);
    expect(store.pendingOver.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, NOW]]);
    expect(storage.sizeOf.mock.calls.map(([key]) => key).sort()).toStrictEqual(
      [AUDIO_ORIGINAL_KEY, ORIGINAL_KEY].sort(),
    );
    expect(store.settle.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, AUDIO_ID, NOW]]);
    expect(store.settle.mock.invocationCallOrder[0]).toBeLessThan(store.requestUpload.mock.invocationCallOrder[0] ?? 0);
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
        url: "/media/audio",
        body: AUDIO_UPLOAD_BODY,
      });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(storage.uploadAddressOf).not.toHaveBeenCalled();
    },
  );

  test.each(["audio/wav", "image/jpeg"])(
    "should give the store the type %j as it came, with the audio kind, to be judged there",
    async (type) => {
      const store = mediaStoreWith({
        pendingOver: () => Promise.resolve([]),
        requestUpload: resolvingFault(MediaFault.UnsupportedType),
      });

      const response = await send(serverWith({ store }), {
        method: "POST",
        url: "/media/audio",
        body: { ...AUDIO_UPLOAD_BODY, type },
      });

      expect(response.statusCode).toBe(415);
      expect(response.json()).toStrictEqual({ error: "unsupported-type" });
      expect(store.requestUpload.mock.calls[0]?.[1]).toStrictEqual({
        kind: MediaKind.Audio,
        fileName: "narration.mp3",
        type,
        size: 1_048_576,
      });
    },
  );

  // A body that names a kind would choose the rules it is judged by: refused on both routes, never reaching the store.
  test.each([
    { url: "/media/audio", body: { ...AUDIO_UPLOAD_BODY, kind: "image" } },
    { url: "/media/images", body: { ...UPLOAD_BODY, kind: "audio" } },
  ])(
    "should answer POST $url with 400 invalid for a body that sets the kind to $body.kind, reaching neither the store nor the storage",
    async ({ url, body }) => {
      const store = mediaStoreWith();
      const storage = mediaStorageWith();

      const response = await send(serverWith({ store, storage }), { method: "POST", url, body });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toStrictEqual({ error: MediaFault.Invalid });
      expect(callCountOf(store, storage)).toBe(0);
    },
  );

  test.each(unreadableBodiesOf(AUDIO_UPLOAD_BODY))(
    "should answer 400 with exactly the invalid code, without calling the store or the storage, for $case",
    async ({ payload, contentType }) => {
      const store = mediaStoreWith();
      const storage = mediaStorageWith();

      const response = await sendRaw(serverWith({ store, storage }), {
        method: "POST",
        url: "/media/audio",
        payload,
        contentType,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toStrictEqual({ error: MediaFault.Invalid });
      expect(callCountOf(store, storage)).toBe(0);
    },
  );
});

describe("GET /media/audio/:id", () => {
  test("should answer 200 with the store's ready narration file, its copy at the storage's public address and its length", async () => {
    const store = mediaStoreWith({ read: () => Promise.resolve(READY_AUDIO) });
    const storage = storageWith();

    const response = await send(serverWith({ store, storage }), { method: "GET", url: AUDIO_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_AUDIO_BODY);
    expect(store.read.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, NOW]]);
    expect(storage.publicUrlOf.mock.calls).toStrictEqual([[AUDIO_COPY_KEY]]);
  });

  // The storage's `publicUrlOf` fails when called: a route that made an address for these would answer 500.
  test.each([
    { state: "pending", audio: PENDING_AUDIO, body: PENDING_AUDIO_BODY },
    { state: "processing", audio: PROCESSING_AUDIO, body: PROCESSING_AUDIO_BODY },
    { state: "failed", audio: FAILED_AUDIO, body: FAILED_AUDIO_BODY },
    { state: "failed not-uploaded", audio: NOT_UPLOADED_AUDIO, body: NOT_UPLOADED_AUDIO_BODY },
  ])("should answer a $state narration file exactly, with no length and no copy's address", async ({ audio, body }) => {
    const store = mediaStoreWith({ read: () => Promise.resolve(audio) });
    const storage = mediaStorageWith();

    const response = await send(serverWith({ store, storage }), { method: "GET", url: AUDIO_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(body);
    expect(storage.publicUrlOf).not.toHaveBeenCalled();
  });

  test("should answer 404 with exactly the not-found code when the store does not find the creator's narration file", async () => {
    const store = mediaStoreWith({ read: resolvingFault(MediaFault.NotFound) });

    const response = await send(serverWith({ store }), { method: "GET", url: AUDIO_URL });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
    expect(store.read.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, NOW]]);
  });
});

describe("POST /media/audio/:id/confirm of an uploaded narration file", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should answer 200 with the file as the store reads it after the attempt, having begun with the original's real size", async () => {
    const { store, storage } = audioParts();

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_AUDIO_BODY);
    expect(storage.sizeOf.mock.calls.map(([key]) => key)).toStrictEqual([AUDIO_ORIGINAL_KEY]);
    expect(store.beginProcessing.mock.calls).toEqual([
      [SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, { isRetry: false, now: NOW, size: MIXED_MP3.length }],
    ]);
    expect(store.read.mock.calls.map((call) => call.slice(0, 3))).toStrictEqual([
      [SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID],
      [SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID],
    ]);
    expect(store.read.mock.invocationCallOrder.at(-1)).toBeGreaterThan(store.finish.mock.invocationCallOrder[0] ?? 0);
  });

  test.each([
    {
      format: "an MP3",
      original: MIXED_MP3,
      begun: AUDIO_BEGUN,
      extension: "mp3",
      type: AudioType.Mpeg,
      durationMs: MIXED_MP3_DURATION_MS,
    },
    {
      format: "an M4A",
      original: m4aOf({ seconds: 42.5 }),
      begun: M4A_BEGUN,
      extension: "m4a",
      type: AudioType.Mp4,
      durationMs: 42_500,
    },
  ])(
    "should write one copy of $format, the original's own bytes with its real type under a new audio folder, and finish ready with its key, size and length",
    async ({ original, begun, extension, type, durationMs }) => {
      const { store, storage } = audioParts({ original, begun });

      await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

      expect(storage.readOriginal.mock.calls).toEqual([[AUDIO_ORIGINAL_KEY, { abortSignal: expect.any(AbortSignal) }]]);
      const copy = onlyCopyOf(storage);
      const match = AUDIO_COPY_KEY_PATTERN.exec(copy.key);
      expect(match?.[2]).toBe(extension);
      expect(copy.type).toBe(type);
      expect(copy.abortSignal).toBeInstanceOf(AbortSignal);
      expect(Buffer.compare(copy.body, original)).toBe(0);
      const result: FinishedAudio = {
        size: original.length,
        durationMs,
        variants: { [AudioVariant.Audio]: { key: copy.key } },
        variantsSize: original.length,
      };
      expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result, now: NOW });
    },
  );

  test.each([
    {
      case: "an M4A declared as an MP3",
      original: () => m4aOf({ seconds: 42.5 }),
      begun: AUDIO_BEGUN,
      failure: MediaFailure.TypeMismatch,
    },
    {
      case: "a WAV declared as an MP3",
      original: () => wavOf({ seconds: 1 }),
      begun: AUDIO_BEGUN,
      failure: MediaFailure.UnsupportedType,
    },
    { case: "bytes that are no audio", original: () => NOISE, begun: AUDIO_BEGUN, failure: MediaFailure.Unreadable },
    {
      case: "an M4A whose header states 60 s over samples of 1,800 s",
      original: () => m4aOf({ seconds: 1800, headerSeconds: 60 }),
      begun: M4A_BEGUN,
      failure: MediaFailure.Unreadable,
    },
    {
      case: "an M4A of 300,001 ms",
      original: () => m4aOf({ seconds: 300.001 }),
      begun: M4A_BEGUN,
      failure: MediaFailure.TooLong,
    },
    {
      case: "an MP3 one byte over 20 MB",
      original: () => Buffer.concat([MIXED_MP3, Buffer.alloc(TWENTY_MB + 1 - MIXED_MP3.length)]),
      begun: AUDIO_BEGUN,
      failure: MediaFailure.TooLarge,
    },
    {
      case: "the creator's other files, the original and its copy one byte over the quota",
      original: () => MIXED_MP3,
      begun: { ...AUDIO_BEGUN, usedBytesOthers: QUOTA_BYTES - 2 * MIXED_MP3.length + 1 },
      failure: MediaFailure.OverQuota,
    },
  ])(
    "should finish the attempt rejected with $failure, writing no copy, for $case",
    async ({ original, begun, failure }) => {
      const { store, storage } = audioParts({ original: original(), begun, answered: { ...FAILED_AUDIO, failure } });

      const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual({ ...FAILED_AUDIO_BODY, failure });
      expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result: { failure }, now: NOW });
      expect(storage.writeCopy).not.toHaveBeenCalled();
    },
  );

  test("should make a file ready whose other files, original and copy reach exactly the quota", async () => {
    const begun = { ...AUDIO_BEGUN, usedBytesOthers: QUOTA_BYTES - 2 * MIXED_MP3.length };
    const { store, storage } = audioParts({ begun });

    await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(finishedWith(store).result).toMatchObject({ durationMs: MIXED_MP3_DURATION_MS });
    expect(storage.writeCopy).toHaveBeenCalledTimes(1);
  });

  test("should finish the attempt failed processing-failed, writing no copy, when the original cannot be read from storage", async () => {
    const { store, storage } = audioParts({ answered: FAILED_AUDIO });
    storage.readOriginal.mockImplementation(() => Promise.reject(new Error(STORE_ERROR_TEXT)));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(FAILED_AUDIO_BODY);
    expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result: FAILED_RESULT, now: NOW });
    expect(storage.writeCopy).not.toHaveBeenCalled();
  });

  test("should finish the attempt failed processing-failed when writing the copy fails", async () => {
    const { store, storage } = audioParts({ answered: FAILED_AUDIO });
    storage.writeCopy.mockImplementation(() => Promise.reject(new Error(STORE_ERROR_TEXT)));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(FAILED_AUDIO_BODY);
    expect(response.body).not.toContain("secret-host");
    expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result: FAILED_RESULT, now: NOW });
  });
});

describe("POST /media/audio/:id/confirm of a narration file whose original is not stored", () => {
  test("should answer 409 not-uploaded while its upload may still land, settling nothing and never beginning processing", async () => {
    const store = mediaStoreWith({
      read: () => Promise.resolve(PENDING_AUDIO),
      pendingOver: () => Promise.resolve([]),
    });
    const storage = storageWith({ sizeOf: () => Promise.resolve(undefined) });

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toStrictEqual(NOT_UPLOADED_FAULT_BODY);
    expect(storage.sizeOf.mock.calls.map(([key]) => key)).toStrictEqual([AUDIO_ORIGINAL_KEY]);
    expect(store.settle).not.toHaveBeenCalled();
    expect(store.beginProcessing).not.toHaveBeenCalled();
  });

  test("should answer 200 with the file failed not-uploaded once its upload is over, never beginning processing", async () => {
    const store = mediaStoreWith({
      read: answersInOrder<StoredFile>(PENDING_AUDIO, NOT_UPLOADED_AUDIO),
      pendingOver: () => Promise.resolve([PENDING_AUDIO]),
      settle: () => Promise.resolve(),
    });
    const storage = storageWith({ sizeOf: () => Promise.resolve(undefined) });

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(NOT_UPLOADED_AUDIO_BODY);
    expect(store.settle.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, AUDIO_ID, NOW]]);
    expect(store.read.mock.calls.at(-1)).toStrictEqual([SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, NOW]);
    expect(store.beginProcessing).not.toHaveBeenCalled();
    expect(storage.readOriginal).not.toHaveBeenCalled();
  });
});

describe("POST /media/audio/:id/confirm refused", () => {
  test("should answer 404 for a file the store does not find for the creator as audio, without asking the storage or beginning processing", async () => {
    const store = mediaStoreWith({ read: resolvingFault(MediaFault.NotFound) });
    const storage = mediaStorageWith();

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_CONFIRM_URL });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual(NOT_FOUND_BODY);
    expect(store.read.mock.calls).toStrictEqual([[SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, NOW]]);
    expect(callCountOf(storage)).toBe(0);
    expect(store.beginProcessing).not.toHaveBeenCalled();
  });

  test.each([
    { fault: MediaFault.AlreadyProcessed, audio: READY_AUDIO, statusCode: 409 },
    { fault: MediaFault.Processing, audio: PROCESSING_AUDIO, statusCode: 409 },
    { fault: MediaFault.AlreadyProcessed, audio: FAILED_AUDIO, statusCode: 409 },
    { fault: MediaFault.NotRetryable, audio: NOT_UPLOADED_AUDIO, statusCode: 409 },
    { fault: MediaFault.NotFound, audio: READY_AUDIO, statusCode: 404 },
  ])(
    "should answer $statusCode with exactly $fault when beginning processing of a $audio.status file is refused, nothing queued",
    async ({ fault, audio, statusCode }) => {
      const store = mediaStoreWith({ read: () => Promise.resolve(audio), beginProcessing: resolvingFault(fault) });
      const storage = storageWith({ sizeOf: () => Promise.resolve(1_000) });
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue }), { method: "POST", url: AUDIO_CONFIRM_URL });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(runCount()).toBe(0);
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );
});

describe("POST /media/audio/:id/retry", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  test("should begin a retry of the audio kind without a size, process the stored original and answer the file as the store then reads it", async () => {
    const { store, storage } = audioParts();
    store.read.mockImplementation(() => Promise.resolve(READY_AUDIO));

    const response = await send(serverWith({ store, storage }), { method: "POST", url: AUDIO_RETRY_URL });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(READY_AUDIO_BODY);
    expect(store.beginProcessing.mock.calls).toEqual([
      [SIGNED_IN_USER_ID, MediaKind.Audio, AUDIO_ID, { isRetry: true, now: NOW }],
    ]);
    expect(store.beginProcessing.mock.calls[0]?.[3].size).toBeUndefined();
    expect(storage.readOriginal.mock.calls.map(([key]) => key)).toStrictEqual([AUDIO_ORIGINAL_KEY]);
    expect(finishedWith(store)).toMatchObject({
      id: AUDIO_ID,
      attempt: 2,
      now: NOW,
      result: { size: MIXED_MP3.length, durationMs: MIXED_MP3_DURATION_MS },
    });
  });

  test("should write each attempt's copy under a new folder", async () => {
    const { store, storage } = audioParts();
    store.read.mockImplementation(() => Promise.resolve(READY_AUDIO));
    const server = serverWith({ store, storage });

    await send(server, { method: "POST", url: AUDIO_RETRY_URL });
    await send(server, { method: "POST", url: AUDIO_RETRY_URL });

    const folders = storage.writeCopy.mock.calls.map(([copy]) => AUDIO_COPY_KEY_PATTERN.exec(copy.key)?.[1]);
    expect(folders).toHaveLength(2);
    expect(folders.every((folder) => folder !== undefined)).toBe(true);
    expect(folders[0]).not.toBe(folders[1]);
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
        read: () => Promise.resolve(FAILED_AUDIO),
        beginProcessing: resolvingFault(fault),
      });
      const storage = storageWith({ sizeOf: () => Promise.resolve(1_000) });
      const { queue, runCount } = refusingQueue();

      const response = await send(serverWith({ store, storage, queue }), { method: "POST", url: AUDIO_RETRY_URL });

      expect(response.statusCode).toBe(statusCode);
      expect(response.json()).toStrictEqual({ error: fault });
      expect(store.beginProcessing.mock.calls[0]?.slice(0, 3)).toStrictEqual([
        SIGNED_IN_USER_ID,
        MediaKind.Audio,
        AUDIO_ID,
      ]);
      expect(runCount()).toBe(0);
      expect(storage.readOriginal).not.toHaveBeenCalled();
    },
  );
});

describe("the processing queue with images and audio", { timeout: WORKER_TEST_LIMIT_MS }, () => {
  // A store and a storage for a confirm of `IMAGE_ID` and a confirm or retry of `AUDIO_ID` on one server.
  function bothKindsParts(audioReads: StoredFile[]) {
    const readImage = answersInOrder<StoredFile>(PENDING_IMAGE, READY_IMAGE);
    const readAudio = answersInOrder<StoredFile>(...audioReads);
    const store = mediaStoreWith({
      read: (_creatorId, _kind, id) => (id === IMAGE_ID ? readImage() : readAudio()),
      beginProcessing: (_creatorId, _kind, id) => Promise.resolve(id === IMAGE_ID ? BEGUN : AUDIO_BEGUN),
      finish: () => Promise.resolve(),
    });
    const storage = storageWith({
      sizeOf: (key) => Promise.resolve(key === ORIGINAL_KEY ? ORIGINAL.length : MIXED_MP3.length),
      readOriginal: (key) => Promise.resolve(key === ORIGINAL_KEY ? ORIGINAL : MIXED_MP3),
      writeCopy: () => Promise.resolve(),
    });
    return { store, storage };
  }

  test.each([
    { route: "confirm", url: AUDIO_CONFIRM_URL, audioReads: [PENDING_AUDIO, READY_AUDIO] },
    { route: "retry", url: AUDIO_RETRY_URL, audioReads: [READY_AUDIO] },
  ])(
    "should hold an audio $route behind an image confirm in the one queue, and process it only in its turn",
    async ({ url, audioReads }) => {
      const { store, storage } = bothKindsParts(audioReads);
      const held = heldQueue();
      const server = serverWith({ store, storage, queue: held.queue });

      const imagePending = send(server, { method: "POST", url: CONFIRM_URL });
      await vi.waitFor(() => expect(held.heldCount()).toBe(1));
      const audioPending = send(server, { method: "POST", url });
      await vi.waitFor(() => expect(held.heldCount()).toBe(2));

      expect(store.beginProcessing).toHaveBeenCalledTimes(2);
      expect(storage.readOriginal).not.toHaveBeenCalled();

      held.release();
      expect((await imagePending).json()).toStrictEqual(READY_BODY);
      expect(storage.readOriginal.mock.calls.map(([key]) => key)).toStrictEqual([ORIGINAL_KEY]);
      expect(store.finish.mock.calls.map(([finished]) => finished.id)).toStrictEqual([IMAGE_ID]);

      held.release();
      expect((await audioPending).json()).toStrictEqual(READY_AUDIO_BODY);
      expect(storage.readOriginal.mock.calls.map(([key]) => key)).toStrictEqual([ORIGINAL_KEY, AUDIO_ORIGINAL_KEY]);
      expect(store.finish.mock.calls.map(([finished]) => finished.id)).toStrictEqual([IMAGE_ID, AUDIO_ID]);
    },
  );

  test.each([
    { case: "exactly at its deadline", turnAt: atOffset(TEN_MINUTES_MS) },
    { case: "1 ms past its deadline", turnAt: atOffset(TEN_MINUTES_MS + 1) },
  ])(
    "should finish an audio attempt whose turn comes $case failed processing-failed, without reading the original",
    async ({ turnAt }) => {
      const { store, storage } = audioParts({ answered: FAILED_AUDIO });
      const clock = clockAt(NOW);

      const response = await send(
        serverWith({ store, storage, now: clock.now, queue: queueMovingClock(clock, [turnAt]) }),
        { method: "POST", url: AUDIO_CONFIRM_URL },
      );

      expect(response.statusCode).toBe(200);
      expect(response.json()).toStrictEqual(FAILED_AUDIO_BODY);
      expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result: FAILED_RESULT, now: turnAt });
      expect(storage.readOriginal).not.toHaveBeenCalled();
      expect(storage.writeCopy).not.toHaveBeenCalled();
    },
  );

  // The clock stays at the turn: 1 ms is left for the whole measure, far less than a worker takes to start.
  test("should finish an audio attempt failed processing-failed, writing no copy, when its deadline passes while it is measured", async () => {
    const { store, storage } = audioParts({ answered: FAILED_AUDIO });
    const clock = clockAt(NOW);
    const turnAt = atOffset(TEN_MINUTES_MS - 1);

    const response = await send(
      serverWith({ store, storage, now: clock.now, queue: queueMovingClock(clock, [turnAt]) }),
      { method: "POST", url: AUDIO_CONFIRM_URL },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual(FAILED_AUDIO_BODY);
    expect(storage.readOriginal).toHaveBeenCalledTimes(1);
    expect(finishedWith(store)).toStrictEqual({ id: AUDIO_ID, attempt: 2, result: FAILED_RESULT, now: turnAt });
    expect(storage.writeCopy).not.toHaveBeenCalled();
  });

  // The first attempt's storage call answers only when its signal fires; the second attempt reads `NOISE`, unreadable.
  // Writing the copy comes after measuring, so that case leaves the measure seconds before the deadline.
  test.each([
    { call: "reading the original", hangingCall: "readOriginal", leftAtTurnMs: 300 },
    { call: "writing the copy", hangingCall: "writeCopy", leftAtTurnMs: 8_000 },
  ] as const)(
    "should end $call of an audio attempt that never answers at its deadline, finish it processing-failed and run the next attempt",
    async ({ hangingCall, leftAtTurnMs }) => {
      const clock = clockAt(NOW);
      // The first attempt's turn comes `leftAtTurnMs` before its deadline; the second's long before its own.
      const queue = queueMovingClock(clock, [atOffset(TEN_MINUTES_MS - leftAtTurnMs), atOffset(1_000)]);
      const store = mediaStoreWith({
        read: (_creatorId, _kind, id) => Promise.resolve({ ...FAILED_AUDIO, id }),
        beginProcessing: (_creatorId, _kind, id) =>
          Promise.resolve({ ...AUDIO_BEGUN, originalKey: `${SIGNED_IN_USER_ID}/${id}` }),
        finish: () => Promise.resolve(),
      });
      let turnStartedAt: number | undefined;
      let abortedAt: number | undefined;
      const untilAborted = (abortSignal: AbortSignal | undefined) =>
        new Promise<never>((_resolve, reject) => {
          abortSignal?.addEventListener("abort", () => {
            abortedAt = Date.now();
            reject(new Error("aborted"));
          });
        });
      const storage = storageWith({
        readOriginal: (key, { abortSignal } = {}) => {
          if (key !== AUDIO_ORIGINAL_KEY) return Promise.resolve(NOISE);
          turnStartedAt = Date.now();
          return hangingCall === "readOriginal" ? untilAborted(abortSignal) : Promise.resolve(MIXED_MP3);
        },
        writeCopy: ({ abortSignal }) => untilAborted(abortSignal),
      });
      const server = serverWith({ store, storage, now: clock.now, queue });

      const [first, second] = await Promise.all([
        send(server, { method: "POST", url: AUDIO_RETRY_URL }),
        send(server, { method: "POST", url: `/media/audio/${SECOND_AUDIO_ID}/retry` }),
      ]);

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(storage.writeCopy).toHaveBeenCalledTimes(hangingCall === "writeCopy" ? 1 : 0);
      // Not before the deadline: the signal fires when the time left at the turn has passed.
      expect(Number(abortedAt) - Number(turnStartedAt)).toBeGreaterThanOrEqual(leftAtTurnMs - 50);
      expect(store.finish.mock.calls.map(([finished]) => [finished.id, finished.result])).toStrictEqual([
        [AUDIO_ID, FAILED_RESULT],
        [SECOND_AUDIO_ID, { failure: MediaFailure.Unreadable }],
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
  { method: "GET" as const, id, url: `/media/audio/${id}` },
  { method: "POST" as const, id, url: `/media/audio/${id}/confirm` },
  { method: "POST" as const, id, url: `/media/audio/${id}/retry` },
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
