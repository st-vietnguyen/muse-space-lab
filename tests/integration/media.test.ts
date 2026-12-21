import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";

import { createTokenVerifier } from "../../apps/api/src/auth/token.js";
import { authenticate } from "../../apps/api/src/creators/authenticate.js";
import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { mediaStore } from "../../apps/api/src/media/media.js";
import { type OneAtATime, oneAtATime } from "../../apps/api/src/media/one-at-a-time.js";
import { s3MediaStorage } from "../../apps/api/src/media/storage.js";
import { buildServer } from "../../apps/api/src/server.js";
import { ImageFailure, ImageType, type ImageUpload, type MediaImage } from "../../packages/contracts/src/index.js";
import { exhibitionStoreWith, mediaWith } from "../api/support.js";
import { imageOf, svgOf } from "../images.js";
import { answerOf, type RouteRequest, useSignedInCreators, UUID_PATTERN } from "./exhibition-support.js";
import {
  markFailed,
  markReady,
  removeStoredFiles,
  setUploadExpiry,
  storedImageRowOf,
  useMediaCreators,
} from "./media-support.js";
import { useLocalDatabase } from "./support.js";

// Spec 011 T006: the media routes on the server in-process, with the real token check on the local sign-in service,
// the real media store on the local database, the real S3 storage of the local Supabase and real processing (FR-001 to
// FR-014, SC-003, SC-004). A creator requests an upload, sends the file to the upload address with fetch as the website
// does, and confirms it: the image is ready and its three copies are readable at their addresses with their sizes. A
// file whose content is not an accepted type, or too small, is rejected with its reason; a second confirm is refused.
// Every request of a second invited creator on the first's image is answered exactly as for an unknown id and changes
// nothing. Five confirms at once are processed one at a time: every storage read and write of an attempt, and its
// finish, happen inside the one task the queue runs. Every address is new to the sign-in service; the invitations,
// creator records, images and stored files a test makes are removed after it or after the file.

const WEB_ORIGIN = "http://localhost:5173";
const ORIGINAL_BUCKET = "media-original";
const PUBLIC_BUCKET = "media-public";
const QUOTA_BYTES = 209_715_200;
const CONCURRENT_CONFIRMS = 5;
const ISO_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// Ten minutes and more past the upload address's expiry: its upload is over.
const LONG_AGO_MS = 3_600_000;
const PROCESSING_TEST_LIMIT_MS = 60_000;
const NOT_FOUND = { statusCode: 404, body: { error: "not-found" } };

const localSupabase = inject("localSupabase");
const { publicUrl } = localSupabase.storage;
const connection = useLocalDatabase();
// First, so the images are removed before the creator records (media-support.ts).
const { invitedCreator } = useSignedInCreators(connection);
const { keepCreatorId } = useMediaCreators(connection);

const originalKeys: string[] = [];
const copyKeys: string[] = [];

// What the processing did, recorded by the queue, the storage and the store below: how many tasks the queue ran, and
// how many tasks were running at each storage read and write of an original or a copy and at each finish.
const record = { taskCount: 0, running: 0, runningAtWork: [] as number[] };

const recordingQueue = (): OneAtATime => {
  const queue = oneAtATime();
  return {
    run: (task) =>
      queue.run(async () => {
        record.taskCount += 1;
        record.running += 1;
        try {
          return await task();
        } finally {
          record.running -= 1;
        }
      }),
  };
};

let server: ReturnType<typeof buildServer> | undefined;

beforeAll(() => {
  const storage = s3MediaStorage(localSupabase.storage);
  const store = mediaStore(connection.database);
  server = buildServer({
    pingDatabase: () => Promise.resolve(),
    authenticate: authenticate({
      verifyToken: createTokenVerifier(localSupabase.apiUrl),
      store: creatorStore(connection.database),
    }),
    webOrigin: WEB_ORIGIN,
    exhibitions: exhibitionStoreWith(),
    media: mediaWith({
      store: {
        ...store,
        finish: (finished) => {
          record.runningAtWork.push(record.running);
          return store.finish(finished);
        },
      },
      storage: {
        ...storage,
        readOriginal: (key, options) => {
          record.runningAtWork.push(record.running);
          return storage.readOriginal(key, options);
        },
        writeCopy: (copy) => {
          record.runningAtWork.push(record.running);
          copyKeys.push(copy.key);
          return storage.writeCopy(copy);
        },
      },
      queue: recordingQueue(),
      now: () => new Date(),
    }),
  });
});

afterAll(async () => {
  await server?.close();
  await Promise.all([
    removeStoredFiles(localSupabase, { bucket: ORIGINAL_BUCKET, keys: originalKeys }),
    removeStoredFiles(localSupabase, { bucket: PUBLIC_BUCKET, keys: copyKeys }),
  ]);
});

// The status and the JSON body of the answer.
const send = (request: RouteRequest) => answerOf(server, request);

// An invited creator signed in by a code, whose images are removed after the test.
async function mediaCreator(label: string) {
  const creator = await invitedCreator(label);
  keepCreatorId(creator.userId);
  return creator;
}

// An upload request of the file, which must be accepted; its original's key is removed after the file.
async function requestUpload(
  { userId, authorization }: { userId: string; authorization: string },
  file: Buffer,
  { fileName = "harbour.jpg", type = ImageType.Jpeg }: { fileName?: string; type?: ImageType } = {},
) {
  const answer = await send({
    method: "POST",
    url: "/media/images",
    authorization,
    body: { fileName, type, size: file.length },
  });
  if (answer.statusCode !== 201) throw new Error(`The upload request answered ${answer.statusCode}`);
  const accepted = answer.body as ImageUpload;
  originalKeys.push(`${userId}/${accepted.image.id}`);
  return accepted;
}

// The file sent to the upload address with fetch, as the website sends it; storage must store it.
async function put({ url, headers }: ImageUpload["upload"], file: Buffer) {
  const response = await fetch(url, { method: "PUT", headers, body: new Uint8Array(file) });
  expect(response.status).toBe(200);
}

// An image of the creator uploaded and not yet confirmed: its id.
async function uploadedImage(creator: { userId: string; authorization: string }, file: Buffer, type = ImageType.Jpeg) {
  const { image, upload } = await requestUpload(creator, file, { type });
  await put(upload, file);
  return image.id;
}

const confirm = (authorization: string, id: string) =>
  send({ method: "POST", url: `/media/images/${id}/confirm`, authorization });

async function storedRow(id: string) {
  const row = await storedImageRowOf(connection.database, id);
  if (row === undefined) throw new Error(`No image row ${id}`);
  return row;
}

// A copy read at its public address: its bytes, type and size.
async function copyAt(url: string) {
  const response = await fetch(url);
  const bytes = Buffer.from(await response.arrayBuffer());
  const { width, height, format } = await sharp(bytes).metadata();
  return { status: response.status, size: bytes.length, width, height, format };
}

describe("an image uploaded and confirmed by its owner", () => {
  test(
    "should be answered ready after a request, a PUT and a confirm, with its three copies readable at their addresses with their sizes",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async () => {
      const creator = await mediaCreator("media-ready");
      const file = await imageOf({ type: ImageType.Jpeg, width: 3000, height: 2000 });

      const { image, upload } = await requestUpload(creator, file);
      expect(image).toStrictEqual({
        id: expect.stringMatching(UUID_PATTERN),
        fileName: "harbour.jpg",
        status: "pending",
        failure: null,
        isSoft: false,
        width: null,
        height: null,
        variants: null,
        createdAt: expect.stringMatching(ISO_TIME_PATTERN),
      });
      expect(upload.headers).toStrictEqual({ "content-type": "image/jpeg" });
      await put(upload, file);

      const answer = await confirm(creator.authorization, image.id);

      expect(answer).toStrictEqual({
        statusCode: 200,
        body: {
          ...image,
          status: "ready",
          width: 3000,
          height: 2000,
          variants: {
            thumb: { url: expect.stringMatching(/\/thumb\.webp$/), width: 400, height: 267 },
            gallery: { url: expect.stringMatching(/\/gallery\.webp$/), width: 2048, height: 1365 },
            story: { url: expect.stringMatching(/\/story\.webp$/), width: 3000, height: 2000 },
          },
        },
      });
      const { variants } = answer.body as MediaImage;
      if (variants === null) throw new Error("A ready image has copies");
      const copies = await Promise.all(
        Object.entries(variants).map(async ([variant, copy]) => ({ variant, ...(await copyAt(copy.url)) })),
      );
      expect(Object.values(variants).every((copy) => copy.url.startsWith(`${publicUrl}/images/`))).toBe(true);
      expect(
        Object.fromEntries(
          copies.map(({ variant, status, width, height, format }) => [variant, { status, width, height, format }]),
        ),
      ).toStrictEqual({
        thumb: { status: 200, width: 400, height: 267, format: "webp" },
        gallery: { status: 200, width: 2048, height: 1365, format: "webp" },
        story: { status: 200, width: 3000, height: 2000, format: "webp" },
      });
      // The list counts the original and the three copies (FR-008).
      expect(await send({ method: "GET", url: "/media/images", authorization: creator.authorization })).toStrictEqual({
        statusCode: 200,
        body: {
          images: [answer.body],
          usedBytes: file.length + copies.reduce((total, copy) => total + copy.size, 0),
          quotaBytes: QUOTA_BYTES,
        },
      });
      expect(await storedRow(image.id)).toMatchObject({ status: "ready", size: file.length, attempt: 1 });
    },
  );

  test.each([
    {
      case: "an SVG named and declared as a JPEG",
      file: () => Promise.resolve(svgOf({ width: 3000, height: 2000 })),
      failure: ImageFailure.UnsupportedType,
    },
    {
      case: "a JPEG of 1100 px",
      file: () => imageOf({ type: ImageType.Jpeg, width: 1100, height: 733 }),
      failure: ImageFailure.TooSmall,
    },
  ])(
    "should answer the confirm of $case with the image failed $failure and no copy",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ file, failure }) => {
      const creator = await mediaCreator("media-rejected");
      const id = await uploadedImage(creator, await file());

      const answer = await confirm(creator.authorization, id);

      expect(answer).toMatchObject({ statusCode: 200, body: { id, status: "failed", failure, variants: null } });
      expect(await storedRow(id)).toMatchObject({ status: "failed", failure, variants: null });
    },
  );

  test(
    "should refuse a second confirm of a ready image with 409 already-processed, changing nothing",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async () => {
      const creator = await mediaCreator("media-twice");
      const id = await uploadedImage(
        creator,
        await imageOf({ type: ImageType.Png, width: 1300, height: 1300 }),
        ImageType.Png,
      );
      expect((await confirm(creator.authorization, id)).statusCode).toBe(200);
      const before = await storedRow(id);

      const answer = await confirm(creator.authorization, id);

      expect(answer).toStrictEqual({ statusCode: 409, body: { error: "already-processed" } });
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("the image of another creator", () => {
  // The first creator's image in each state a request of another creator could change: waiting, waiting with its
  // upload over (a confirm or an upload request would settle it), ready, and failed so that a retry would process it.
  const STATES = [
    { state: "pending", set: () => Promise.resolve() },
    {
      state: "pending, its upload over",
      set: (id: string) => setUploadExpiry(connection.database, id, new Date(Date.now() - LONG_AGO_MS)),
    },
    { state: "ready", set: (id: string) => markReady(connection.database, { id, size: 1_000, variantsSize: 700 }) },
    {
      state: "failed processing-failed",
      set: (id: string) => markFailed(connection.database, { id, failure: ImageFailure.ProcessingFailed, size: 1_000 }),
    },
  ];

  test.each(STATES)(
    "should answer every request of a second creator on the first's $state image not-found and leave its row unchanged",
    async ({ set }) => {
      const first = await mediaCreator("media-owner");
      const second = await mediaCreator("media-other");
      const { image } = await requestUpload(first, Buffer.alloc(1_000));
      await set(image.id);
      const before = await storedRow(image.id);
      const imageUrl = `/media/images/${image.id}`;

      const answers = [];
      for (const request of [
        { method: "GET" as const, url: imageUrl },
        { method: "POST" as const, url: `${imageUrl}/confirm` },
        { method: "POST" as const, url: `${imageUrl}/retry` },
      ]) {
        answers.push(await send({ ...request, authorization: second.authorization }));
      }
      const list = await send({ method: "GET", url: "/media/images", authorization: second.authorization });
      const ownRequest = await requestUpload(second, Buffer.alloc(500));

      expect(answers).toStrictEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND]);
      expect(list).toStrictEqual({ statusCode: 200, body: { images: [], usedBytes: 0, quotaBytes: QUOTA_BYTES } });
      expect(ownRequest.image.id).not.toBe(image.id);
      expect(await storedRow(image.id)).toStrictEqual(before);
    },
  );
});

describe("five confirms at once", () => {
  test(
    "should process the images one at a time, every storage call and finish of an attempt inside the queue's one task",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async () => {
      const creator = await mediaCreator("media-five");
      const file = await imageOf({ type: ImageType.Jpeg, width: 1200, height: 800 });
      const ids = [];
      for (let count = 0; count < CONCURRENT_CONFIRMS; count += 1) ids.push(await uploadedImage(creator, file));
      Object.assign(record, { taskCount: 0, running: 0, runningAtWork: [] });

      const answers = await Promise.all(ids.map((id) => confirm(creator.authorization, id)));

      expect(answers.map(({ statusCode, body }) => [statusCode, (body as MediaImage).status])).toStrictEqual(
        ids.map(() => [200, "ready"]),
      );
      expect(record.taskCount).toBe(CONCURRENT_CONFIRMS);
      // Per attempt: one read of the original, three copies written, one finish.
      expect(record.runningAtWork).toStrictEqual(Array.from({ length: CONCURRENT_CONFIRMS * 5 }, () => 1));
    },
  );
});
