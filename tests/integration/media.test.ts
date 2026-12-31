import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";

import { createTokenVerifier } from "../../apps/api/src/auth/token.js";
import { authenticate } from "../../apps/api/src/creators/authenticate.js";
import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { mediaStore } from "../../apps/api/src/media/media.js";
import { type OneAtATime, oneAtATime } from "../../apps/api/src/media/one-at-a-time.js";
import { s3MediaStorage } from "../../apps/api/src/media/storage.js";
import { buildServer } from "../../apps/api/src/server.js";
import {
  AudioType,
  type AudioUpload,
  ImageType,
  type ImageUpload,
  type MediaAudio,
  MediaFailure,
  type MediaImage,
} from "../../packages/contracts/src/index.js";
import { exhibitionStoreWith, mediaWith } from "../api/support.js";
import { m4aOf, MIXED_MP3, mp3Of, wavOf } from "../audio.js";
import { imageOf, svgOf } from "../images.js";
import { answerOf, type RouteRequest, useSignedInCreators, UUID_PATTERN } from "./exhibition-support.js";
import {
  markAudioReady,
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
// Spec 012 T010: the same for narration files at `/media/audio` (FR-001 to FR-017, SC-003, SC-004): an MP3 and an M4A
// are ready with their lengths, their copy byte for byte the original with its type; a WAV, an M4A whose header and
// samples disagree, and an MP3 over 5 minutes are rejected with their reasons. A file asked for at the routes of the
// other kind, and a second creator's every request on the first's narration, are answered not-found and change nothing.
// An image and two narration files confirmed at once are processed one at a time in the one queue.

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

type Creator = { userId: string; authorization: string };

// An upload request at the kind's path, which must be accepted; its original's key is removed after the file.
async function acceptedUpload<Upload>(
  { userId, authorization }: Creator,
  { url, body, idOf }: { url: string; body: Record<string, unknown>; idOf: (accepted: Upload) => string },
) {
  const answer = await send({ method: "POST", url, authorization, body });
  if (answer.statusCode !== 201) throw new Error(`The upload request answered ${answer.statusCode}`);
  const accepted = answer.body as Upload;
  originalKeys.push(`${userId}/${idOf(accepted)}`);
  return accepted;
}

// An upload request of the image file, which must be accepted.
const requestUpload = (
  creator: Creator,
  file: Buffer,
  { fileName = "harbour.jpg", type = ImageType.Jpeg }: { fileName?: string; type?: ImageType } = {},
) =>
  acceptedUpload<ImageUpload>(creator, {
    url: "/media/images",
    body: { fileName, type, size: file.length },
    idOf: ({ image }) => image.id,
  });

// Spec 012: an upload request of the narration file, which must be accepted.
const requestAudioUpload = (
  creator: Creator,
  file: Buffer,
  { fileName = "narration.mp3", type = AudioType.Mpeg }: { fileName?: string; type?: AudioType } = {},
) =>
  acceptedUpload<AudioUpload>(creator, {
    url: "/media/audio",
    body: { fileName, type, size: file.length },
    idOf: ({ audio }) => audio.id,
  });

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

// A narration file of the creator uploaded and not yet confirmed: its id.
async function uploadedAudio(creator: Creator, file: Buffer, type = AudioType.Mpeg) {
  const { audio, upload } = await requestAudioUpload(creator, file, { type });
  await put(upload, file);
  return audio.id;
}

const confirm = (authorization: string, id: string) =>
  send({ method: "POST", url: `/media/images/${id}/confirm`, authorization });

const confirmAudio = (authorization: string, id: string) =>
  send({ method: "POST", url: `/media/audio/${id}/confirm`, authorization });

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
      failure: MediaFailure.UnsupportedType,
    },
    {
      case: "a JPEG of 1100 px",
      file: () => imageOf({ type: ImageType.Jpeg, width: 1100, height: 733 }),
      failure: MediaFailure.TooSmall,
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
      set: (id: string) => markFailed(connection.database, { id, failure: MediaFailure.ProcessingFailed, size: 1_000 }),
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

// Spec 012 T010: the audio routes on the same server, store, storage and queue (FR-001 to FR-017, SC-003, SC-004).

// The UUID of `UUID_PATTERN` without its anchors, inside a copy's address.
const UUID_SOURCE = UUID_PATTERN.source.slice(1, -1);
const AUDIO_COPY_URL_PATTERN = (extension: string) => new RegExp(`/audio/${UUID_SOURCE}/audio\\.${extension}$`);

// The shortest MP3 over 5 minutes: 11,485 MPEG-1 frames of 1,152 samples at 44.1 kHz, 300,016 ms once rounded. Frames of
// the other versions and sample rates last 24, 36, 48 or 72 ms, or 26.12 or 52.24 ms like these, and none of their
// counts lands nearer above 300,000 ms; no MP3 lasts exactly 300,001 ms (`tests/api/process-audio.test.ts`).
const TOO_LONG_MP3 = mp3Of({ bitRates: Array.from({ length: 11_485 }, () => 32) });

describe("a narration file uploaded and confirmed by its owner", () => {
  test.each([
    {
      format: "an MP3 of mixed bit rates",
      file: MIXED_MP3,
      fileName: "narration.mp3",
      type: AudioType.Mpeg,
      extension: "mp3",
      durationMs: 26_122,
    },
    {
      format: "an M4A of 42.5 s",
      file: m4aOf({ seconds: 42.5 }),
      fileName: "narration.m4a",
      type: AudioType.Mp4,
      extension: "m4a",
      durationMs: 42_500,
    },
  ])(
    "should answer $format ready with its length after a request, a PUT and a confirm, its copy byte for byte the original at its address with its type",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ file, fileName, type, extension, durationMs }) => {
      const creator = await mediaCreator("audio-ready");

      const { audio, upload } = await requestAudioUpload(creator, file, { fileName, type });
      expect(audio).toStrictEqual({
        id: expect.stringMatching(UUID_PATTERN),
        fileName,
        status: "pending",
        failure: null,
        durationMs: null,
        variants: null,
        createdAt: expect.stringMatching(ISO_TIME_PATTERN),
      });
      expect(upload.headers).toStrictEqual({ "content-type": type });
      await put(upload, file);

      const answer = await confirmAudio(creator.authorization, audio.id);

      expect(answer).toStrictEqual({
        statusCode: 200,
        body: {
          ...audio,
          status: "ready",
          durationMs,
          variants: { audio: { url: expect.stringMatching(AUDIO_COPY_URL_PATTERN(extension)) } },
        },
      });
      const { variants } = answer.body as MediaAudio;
      if (variants === null) throw new Error("A ready narration file has its copy");
      expect(variants.audio.url.startsWith(`${publicUrl}/audio/`)).toBe(true);
      const copy = await fetch(variants.audio.url);
      expect(copy.status).toBe(200);
      expect(copy.headers.get("content-type")).toBe(type);
      expect(Buffer.compare(Buffer.from(await copy.arrayBuffer()), file)).toBe(0);
      // The list counts the original and its copy, and holds only narration (FR-009, FR-011).
      expect(await send({ method: "GET", url: "/media/audio", authorization: creator.authorization })).toStrictEqual({
        statusCode: 200,
        body: { audio: [answer.body], usedBytes: 2 * file.length, quotaBytes: QUOTA_BYTES },
      });
      expect(await send({ method: "GET", url: "/media/images", authorization: creator.authorization })).toStrictEqual({
        statusCode: 200,
        body: { images: [], usedBytes: 2 * file.length, quotaBytes: QUOTA_BYTES },
      });
      expect(await storedRow(audio.id)).toMatchObject({
        kind: "audio",
        declaredType: type,
        status: "ready",
        size: file.length,
        durationMs,
        variantsSize: file.length,
        attempt: 1,
      });
    },
  );

  test.each([
    {
      case: "a WAV declared as an MP3",
      file: wavOf({ seconds: 1 }),
      type: AudioType.Mpeg,
      failure: MediaFailure.UnsupportedType,
    },
    {
      case: "an M4A whose header states 60 s over samples of 1,800 s",
      file: m4aOf({ seconds: 1800, headerSeconds: 60 }),
      type: AudioType.Mp4,
      failure: MediaFailure.Unreadable,
    },
    { case: "an MP3 of 300,016 ms", file: TOO_LONG_MP3, type: AudioType.Mpeg, failure: MediaFailure.TooLong },
  ])(
    "should answer the confirm of $case with the file failed $failure, no length and no copy",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ file, type, failure }) => {
      const creator = await mediaCreator("audio-rejected");
      const id = await uploadedAudio(creator, file, type);

      const answer = await confirmAudio(creator.authorization, id);

      expect(answer).toMatchObject({
        statusCode: 200,
        body: { id, status: "failed", failure, durationMs: null, variants: null },
      });
      expect(await storedRow(id)).toMatchObject({ status: "failed", failure, durationMs: null, variants: null });
    },
  );

  test.each([
    { type: "audio/wav", statusCode: 415, error: "unsupported-type" },
    { type: "image/jpeg", statusCode: 415, error: "unsupported-type" },
  ])(
    "should refuse an audio upload request declared $type with $statusCode, storing nothing",
    async ({ type, statusCode, error }) => {
      const creator = await mediaCreator("audio-refused");

      const answer = await send({
        method: "POST",
        url: "/media/audio",
        authorization: creator.authorization,
        body: { fileName: "narration.wav", type, size: 1_000 },
      });

      expect(answer).toStrictEqual({ statusCode, body: { error } });
      expect(await send({ method: "GET", url: "/media/audio", authorization: creator.authorization })).toStrictEqual({
        statusCode: 200,
        body: { audio: [], usedBytes: 0, quotaBytes: QUOTA_BYTES },
      });
    },
  );
});

// A file of the creator in each state a request could change, with its original stored, so a confirm or a retry that
// reached it would process it: waiting, waiting with its upload over, ready, and failed so that a retry would process it.
const ownFileStates = ({ markFileReady }: { markFileReady: (id: string) => Promise<unknown> }) => [
  { state: "pending", set: () => Promise.resolve() },
  {
    state: "pending, its upload over",
    set: (id: string) => setUploadExpiry(connection.database, id, new Date(Date.now() - LONG_AGO_MS)),
  },
  { state: "ready", set: markFileReady },
  {
    state: "failed processing-failed",
    set: (id: string) => markFailed(connection.database, { id, failure: MediaFailure.ProcessingFailed, size: 1_000 }),
  },
];

const IMAGE_STATES = ownFileStates({
  markFileReady: (id) => markReady(connection.database, { id, size: 1_000, variantsSize: 700 }),
});
const AUDIO_STATES = ownFileStates({
  markFileReady: (id) => markAudioReady(connection.database, { id, size: 1_000, variantsSize: 1_000 }),
});

// The three requests on one file at the routes of a kind, each sent after the one before it answered.
async function answersOnFile(authorization: string, fileUrl: string) {
  const answers = [];
  for (const request of [
    { method: "GET" as const, url: fileUrl },
    { method: "POST" as const, url: `${fileUrl}/confirm` },
    { method: "POST" as const, url: `${fileUrl}/retry` },
  ]) {
    answers.push(await send({ ...request, authorization }));
  }
  return answers;
}

describe("a file asked for at the routes of the other kind", () => {
  test.each(IMAGE_STATES)(
    "should answer every audio request on the owner's $state image not-found and leave its row unchanged",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ set }) => {
      const creator = await mediaCreator("audio-kind-image");
      const id = await uploadedImage(creator, await imageOf({ type: ImageType.Jpeg, width: 1200, height: 800 }));
      await set(id);
      const before = await storedRow(id);

      const answers = await answersOnFile(creator.authorization, `/media/audio/${id}`);

      expect(answers).toStrictEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND]);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );

  test.each(AUDIO_STATES)(
    "should answer every image request on the owner's $state narration file not-found and leave its row unchanged",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ set }) => {
      const creator = await mediaCreator("audio-kind-audio");
      const id = await uploadedAudio(creator, MIXED_MP3);
      await set(id);
      const before = await storedRow(id);

      const answers = await answersOnFile(creator.authorization, `/media/images/${id}`);

      expect(answers).toStrictEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND]);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("the narration file of another creator", () => {
  test.each(AUDIO_STATES)(
    "should answer every request of a second creator on the first's $state narration file not-found and leave its row unchanged",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async ({ set }) => {
      const first = await mediaCreator("audio-owner");
      const second = await mediaCreator("audio-other");
      const id = await uploadedAudio(first, MIXED_MP3);
      await set(id);
      const before = await storedRow(id);

      const answers = await answersOnFile(second.authorization, `/media/audio/${id}`);
      const list = await send({ method: "GET", url: "/media/audio", authorization: second.authorization });
      const ownRequest = await requestAudioUpload(second, Buffer.alloc(500));

      expect(answers).toStrictEqual([NOT_FOUND, NOT_FOUND, NOT_FOUND]);
      expect(list).toStrictEqual({ statusCode: 200, body: { audio: [], usedBytes: 0, quotaBytes: QUOTA_BYTES } });
      expect(ownRequest.audio.id).not.toBe(id);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("an image and two narration files confirmed at once", () => {
  test(
    "should process the files one at a time, every storage call and finish of an attempt inside the queue's one task",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async () => {
      const creator = await mediaCreator("audio-together");
      const imageId = await uploadedImage(creator, await imageOf({ type: ImageType.Jpeg, width: 1200, height: 800 }));
      const audioIds = [await uploadedAudio(creator, MIXED_MP3), await uploadedAudio(creator, MIXED_MP3)];
      Object.assign(record, { taskCount: 0, running: 0, runningAtWork: [] });

      const answers = await Promise.all([
        confirm(creator.authorization, imageId),
        ...audioIds.map((id) => confirmAudio(creator.authorization, id)),
      ]);

      expect(
        answers.map(({ statusCode, body }) => [statusCode, (body as MediaAudio | MediaImage).status]),
      ).toStrictEqual([
        [200, "ready"],
        [200, "ready"],
        [200, "ready"],
      ]);
      expect(record.taskCount).toBe(3);
      // The image: one read, three copies, one finish; each narration file: one read, one copy, one finish.
      expect(record.runningAtWork).toStrictEqual(Array.from({ length: 5 + 2 * 3 }, () => 1));
    },
  );
});

// Spec 012 FR-009: a ready narration file never takes the count over the quota, also when confirms are sent at once.
describe("three narration files confirmed at once at the quota's edge", () => {
  test(
    "should make one ready and reject the other two over-quota, the storage used ending at exactly 200 MB",
    { timeout: PROCESSING_TEST_LIMIT_MS },
    async () => {
      const creator = await mediaCreator("audio-quota-edge");
      const size = MIXED_MP3.length;
      // A ready image leaves room for four narration files' bytes: each request needs room for its original and its
      // copy beside the files waiting, which count once, so all three are accepted; ready, they would take six.
      const imageId = await uploadedImage(creator, await imageOf({ type: ImageType.Jpeg, width: 1200, height: 800 }));
      await markReady(connection.database, { id: imageId, size: QUOTA_BYTES - 4 * size, variantsSize: 0 });
      const audioIds = [];
      for (let count = 0; count < 3; count += 1) audioIds.push(await uploadedAudio(creator, MIXED_MP3));

      const answers = await Promise.all(audioIds.map((id) => confirmAudio(creator.authorization, id)));
      const library = await send({ method: "GET", url: "/media/audio", authorization: creator.authorization });

      expect(
        answers
          .map(({ statusCode, body }) => `${statusCode} ${(body as MediaAudio).status} ${(body as MediaAudio).failure}`)
          .sort(),
      ).toStrictEqual(["200 failed over-quota", "200 failed over-quota", "200 ready null"]);
      expect((library.body as { usedBytes: number }).usedBytes).toBe(QUOTA_BYTES);
    },
  );
});
