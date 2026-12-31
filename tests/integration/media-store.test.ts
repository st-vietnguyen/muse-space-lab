import { randomUUID } from "node:crypto";

import { describe, expect, test } from "vitest";

import type { Database } from "../../apps/api/src/database/database.js";
import { mediaStore } from "../../apps/api/src/media/media.js";
import {
  AudioType,
  ImageType,
  MediaFailure,
  MediaFault,
  MediaKind,
  MediaStatus,
} from "../../packages/contracts/src/index.js";
import { CHECK_VIOLATION_CODE, FOREIGN_KEY_VIOLATION_CODE, isoTimeOf, UUID_PATTERN } from "./exhibition-support.js";
import {
  markAudioReady,
  markFailed,
  markProcessing,
  markReady,
  READY_AUDIO_VARIANTS,
  READY_DURATION_MS,
  READY_HEIGHT,
  READY_VARIANTS,
  READY_WIDTH,
  requestAudio,
  requestImage,
  setUploadExpiry,
  type StoredImageRow,
  storedImageRowOf,
  storedTimeOf,
  useMediaCreators,
} from "./media-support.js";
import { listApplicationTables, useLocalDatabase } from "./support.js";

// Spec 011 T005: the media store on the local database (FR-006 to FR-011, FR-013). An upload request stores a pending
// image under a lock on the creator, so requests at once never pass the 200 MB together; the quota counts a pending
// image until it is settled, and an image whose upload never came not at all. Processing begins once per attempt, and
// only the current attempt's result within its 10 minutes is stored; a ready image never changes. Another creator's
// image is answered not found and left as it was, in every state. Every time compared is the `now` given: `NOW` is
// years after the database's clock and `PAST` years before it, so a rule that read the database's clock would fail
// here. The table itself refuses a row in a state that could never end or be shown. The limits are written as plain
// numbers, so a wrong limit fails a test. Every creator is new to this run; their images and records are removed after
// each test.
// Spec 012 T009: the store takes a kind (FR-009 to FR-014). Images and narration files share one quota, counted over
// both kinds in either list, and requests of both kinds at once never pass it together; a narration file needs room
// for its original and its copy. Each list holds one kind; a file asked for as the other kind is answered not found
// and left as it was, for its owner too. A finished narration attempt stores its length and its one copy.

const TWENTY_MB = 20 * 1024 * 1024;
const QUOTA_BYTES = 200 * 1024 * 1024;
const TEN_MINUTES_MS = 600_000;
const UPLOAD_WINDOW_MS = 900_000;
const SETTLE_MARGIN_MS = 900_000;
const ONE_HOUR_MS = 3_600_000;
const CONCURRENT_REQUESTS = 5;
const NOT_FOUND = { fault: MediaFault.NotFound };

const NOW = new Date("2031-05-04T10:00:00.000Z");
const PAST = new Date("2020-02-03T04:05:06.007Z");

// A time `milliseconds` after `NOW` (before it when negative).
const atOffset = (milliseconds: number, from = NOW) => new Date(from.getTime() + milliseconds);

// An expiry whose upload is over at `NOW` by `milliseconds` (not yet over when negative).
const expiryOverBy = (milliseconds: number) => atOffset(-SETTLE_MARGIN_MS - milliseconds);

const connection = useLocalDatabase();
const { keepCreatorId, newCreator } = useMediaCreators(connection);

const store = () => mediaStore(connection.database);
const database = () => connection.database;

async function storedRow(id: string) {
  const row = await storedImageRowOf(database(), id);
  if (row === undefined) throw new Error(`No image row ${id}`);
  return row;
}

async function imageIdsOf(ownerId: string) {
  const rows = await database().execute(`select id::text as id from media_assets where owner_id = '${ownerId}'`);
  return rows.map((row) => String(row.id));
}

const sorted = (values: string[]) => [...values].sort();

// The image as the creator reads it, from its row: waiting for its upload.
const pendingAnswerOf = (row: StoredImageRow) => ({
  id: row.id,
  fileName: row.fileName,
  status: MediaStatus.Pending,
  failure: null,
  isSoft: false,
  width: null,
  height: null,
  variants: null,
  createdAt: isoTimeOf(row.createdAt),
});

// The image as the creator reads it, from its row: ready, as `markReady` or the finish below makes it.
const readyAnswerOf = (row: StoredImageRow) => ({
  ...pendingAnswerOf(row),
  status: MediaStatus.Ready,
  width: READY_WIDTH,
  height: READY_HEIGHT,
  variants: READY_VARIANTS,
});

// The original's size the attempt read differs from the 1,000 bytes the confirm stored, so a `finish` that does not
// write it fails.
const READY_RESULT = {
  size: 1_234,
  width: READY_WIDTH,
  height: READY_HEIGHT,
  isSoft: true,
  variants: READY_VARIANTS,
  variantsSize: 700,
};

// The states an image can be in at `NOW`, each set by SQL on a pending image of `NEW_IMAGE` requested at `NOW`.
const STATE_NAMES = [
  "pending",
  "pending, its upload over",
  "processing for exactly 10 minutes",
  "processing for 10 minutes and 1 ms",
  "ready",
  "failed processing-failed",
  "failed too-small",
  "failed not-uploaded",
] as const;
type StateName = (typeof STATE_NAMES)[number];

const STATES: Record<StateName, (id: string) => Promise<unknown>> = {
  pending: () => Promise.resolve(),
  "pending, its upload over": (id: string) => setUploadExpiry(database(), id, expiryOverBy(ONE_HOUR_MS)),
  "processing for exactly 10 minutes": (id: string) =>
    markProcessing(database(), { id, startedAt: atOffset(-TEN_MINUTES_MS), size: 1_000 }),
  "processing for 10 minutes and 1 ms": (id: string) =>
    markProcessing(database(), { id, startedAt: atOffset(-TEN_MINUTES_MS - 1), size: 1_000 }),
  ready: (id: string) => markReady(database(), { id, size: 1_000, variantsSize: 700 }),
  "failed processing-failed": (id: string) =>
    markFailed(database(), { id, failure: MediaFailure.ProcessingFailed, size: 1_000 }),
  "failed too-small": (id: string) => markFailed(database(), { id, failure: MediaFailure.TooSmall, size: 1_000 }),
  "failed not-uploaded": (id: string) => markFailed(database(), { id, failure: MediaFailure.NotUploaded, attempt: 0 }),
};

// The narration file as the creator reads it, from its row: waiting for its upload (spec 012).
const pendingAudioAnswerOf = (row: StoredImageRow) => ({
  id: row.id,
  fileName: row.fileName,
  status: MediaStatus.Pending,
  failure: null,
  durationMs: null,
  variants: null,
  createdAt: isoTimeOf(row.createdAt),
});

// The narration file as the creator reads it, from its row: ready, as `markAudioReady` makes it.
const readyAudioAnswerOf = (row: StoredImageRow) => ({
  ...pendingAudioAnswerOf(row),
  status: MediaStatus.Ready,
  durationMs: READY_DURATION_MS,
  variants: READY_AUDIO_VARIANTS,
});

// The original's size the attempt read differs from the 1,000 bytes the confirm stored, the copy's size from the
// original's, and the length from the one `markAudioReady` writes, so a `finish` that does not write each, or swaps
// the two sizes, fails.
const READY_AUDIO_RESULT = {
  size: 1_234,
  durationMs: 61_250,
  variants: READY_AUDIO_VARIANTS,
  variantsSize: 1_240,
};

// The narration result as processing makes it: the copy is the original byte for byte, so its size is the original's.
const READY_AUDIO_RESULT_WITH_EXACT_COPY = { ...READY_AUDIO_RESULT, variantsSize: READY_AUDIO_RESULT.size };

// The states a narration file can be in at `NOW`, as `STATES` sets them for an image; ready with its length and its
// copy, and rejected too long in place of too small.
const AUDIO_STATE_NAMES = [
  "pending",
  "pending, its upload over",
  "processing for exactly 10 minutes",
  "processing for 10 minutes and 1 ms",
  "ready",
  "failed processing-failed",
  "failed too-long",
  "failed not-uploaded",
] as const;
type AudioStateName = (typeof AUDIO_STATE_NAMES)[number];

const AUDIO_STATES: Record<AudioStateName, (id: string) => Promise<unknown>> = {
  pending: STATES.pending,
  "pending, its upload over": STATES["pending, its upload over"],
  "processing for exactly 10 minutes": STATES["processing for exactly 10 minutes"],
  "processing for 10 minutes and 1 ms": STATES["processing for 10 minutes and 1 ms"],
  ready: (id: string) => markAudioReady(database(), { id, size: 1_000, variantsSize: 1_000 }),
  "failed processing-failed": STATES["failed processing-failed"],
  "failed too-long": (id: string) => markFailed(database(), { id, failure: MediaFailure.TooLong, size: 1_000 }),
  "failed not-uploaded": STATES["failed not-uploaded"],
};

// The pending file of each kind made through the store, `NEW_IMAGE` or `NEW_AUDIO`, and the states each kind can be in.
const REQUEST_OF = {
  [MediaKind.Image]: requestImage,
  [MediaKind.Audio]: requestAudio,
} satisfies Record<
  MediaKind,
  (database: Database, request: { creatorId: string; now: Date }) => Promise<{ id: string }>
>;

type StateNameOf = { [MediaKind.Image]: StateName; [MediaKind.Audio]: AudioStateName };

const STATES_OF: { [Kind in MediaKind]: Record<StateNameOf[Kind], (id: string) => Promise<unknown>> } = {
  [MediaKind.Image]: STATES,
  [MediaKind.Audio]: AUDIO_STATES,
};

// A pending file of the kind of a new creator, confirmed at `startedAt` with its declared size: processing in attempt 1.
async function confirmedFile({ kind, startedAt = NOW }: { kind: MediaKind; startedAt?: Date }) {
  const creatorId = await newCreator();
  const { id } = await REQUEST_OF[kind](database(), { creatorId, now: startedAt });
  const begun = await store().beginProcessing(creatorId, kind, id, { isRetry: false, now: startedAt, size: 1_000 });
  if ("fault" in begun) throw new Error(`The confirm was refused: ${begun.fault}`);
  return { creatorId, id };
}

// A file of the kind of the creator, requested at `NOW` and set in the state by SQL.
async function fileInState<Kind extends MediaKind>({
  kind,
  creatorId,
  state,
}: {
  kind: Kind;
  creatorId: string;
  state: StateNameOf[Kind];
}) {
  const { id } = await REQUEST_OF[kind](database(), { creatorId, now: NOW });
  await STATES_OF[kind][state](id);
  return id;
}

describe("requestUpload", () => {
  test("should store a pending image owned by the creator with the declared values and an expiry 15 minutes after now, and answer it", async () => {
    const creatorId = await newCreator();

    const answer = await requestImage(database(), {
      creatorId,
      now: NOW,
      fileName: "Night garden.png",
      type: ImageType.Png,
      size: 2_345_678,
    });
    const row = await storedRow(answer.id);

    expect(row).toStrictEqual({
      id: expect.stringMatching(UUID_PATTERN),
      ownerId: creatorId,
      kind: "image",
      fileName: "Night garden.png",
      declaredType: "image/png",
      declaredSize: 2_345_678,
      size: null,
      status: "pending",
      failure: null,
      attempt: 0,
      processingStartedAt: null,
      uploadExpiresAt: "2031-05-04T10:15:00.000000Z",
      width: null,
      height: null,
      isSoft: false,
      variants: null,
      variantsSize: 0,
      durationMs: null,
      createdAt: expect.any(String),
    });
    expect(answer).toStrictEqual(pendingAnswerOf(row));
  });

  test("should store and answer a file name with SQL and HTML characters exactly as given", async () => {
    const creatorId = await newCreator();
    const fileName = `O'Brien "<b>"; -- drop table media_assets; \\ é.jpg`;

    const answer = await requestImage(database(), { creatorId, now: NOW, fileName });

    expect((await storedRow(answer.id)).fileName).toBe(fileName);
    expect(answer.fileName).toBe(fileName);
    expect(await store().read(creatorId, MediaKind.Image, answer.id, NOW)).toMatchObject({ fileName });
  });

  test("should store the same file requested twice as two images with their own ids", async () => {
    const creatorId = await newCreator();

    const first = await requestImage(database(), { creatorId, now: NOW });
    const second = await requestImage(database(), { creatorId, now: NOW });

    expect(second.id).not.toBe(first.id);
    expect(sorted(await imageIdsOf(creatorId))).toStrictEqual(sorted([first.id, second.id]));
  });

  test("should refuse over-quota and store nothing one byte past 200 MB, and store the image at exactly 200 MB", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id, size: QUOTA_BYTES - 1_000 - 700, variantsSize: 700 });

    const refused = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "a.jpg", type: ImageType.Jpeg, size: 1_001 },
      NOW,
    );
    const idsAfterRefusal = await imageIdsOf(creatorId);
    const stored = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "b.jpg", type: ImageType.Jpeg, size: 1_000 },
      NOW,
    );

    expect(refused).toStrictEqual({ fault: MediaFault.OverQuota });
    expect(idsAfterRefusal).toStrictEqual([id]);
    expect(stored).toMatchObject({ fileName: "b.jpg", status: MediaStatus.Pending });
    expect(await imageIdsOf(creatorId)).toHaveLength(2);
  });

  test("should count a pending image whose upload address expired an hour ago, as it is not settled yet", async () => {
    const creatorId = await newCreator();
    const ready = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: ready.id, size: QUOTA_BYTES - TWENTY_MB - 1_000, variantsSize: 0 });
    const pending = await requestImage(database(), { creatorId, now: NOW, size: TWENTY_MB });
    await setUploadExpiry(database(), pending.id, expiryOverBy(ONE_HOUR_MS));

    const refused = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "a.jpg", type: ImageType.Jpeg, size: 1_001 },
      NOW,
    );
    const stored = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "b.jpg", type: ImageType.Jpeg, size: 1_000 },
      NOW,
    );

    expect(refused).toStrictEqual({ fault: MediaFault.OverQuota });
    expect(stored).toMatchObject({ fileName: "b.jpg", status: MediaStatus.Pending });
  });

  test("should not count an image whose upload never came, nor another creator's images", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const neverUploaded = await requestImage(database(), { creatorId, now: NOW, size: 5_000 });
    await markFailed(database(), { id: neverUploaded.id, failure: MediaFailure.NotUploaded, attempt: 0 });
    const ready = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: ready.id, size: QUOTA_BYTES - 1_000, variantsSize: 0 });
    const others = await requestImage(database(), { creatorId: otherCreatorId, now: NOW, size: TWENTY_MB });
    await markReady(database(), { id: others.id, size: QUOTA_BYTES, variantsSize: 0 });

    const stored = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "b.jpg", type: ImageType.Jpeg, size: 1_000 },
      NOW,
    );

    expect(stored).toMatchObject({ fileName: "b.jpg", status: MediaStatus.Pending });
    expect(await imageIdsOf(creatorId)).toHaveLength(3);
  });

  test("should refuse too-large one byte past 20 MB and store nothing", async () => {
    const creatorId = await newCreator();

    const refused = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "a.jpg", type: ImageType.Jpeg, size: TWENTY_MB + 1 },
      NOW,
    );

    expect(refused).toStrictEqual({ fault: MediaFault.TooLarge });
    expect(await imageIdsOf(creatorId)).toStrictEqual([]);
  });

  test("should store one of five requests made at once that each fit the quota alone but not together, and refuse the others over-quota", async () => {
    const creatorId = await newCreator();
    const ready = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: ready.id, size: QUOTA_BYTES - 15 * 1024 * 1024, variantsSize: 0 });

    const answers = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, (_, index) =>
        store().requestUpload(
          creatorId,
          { kind: MediaKind.Image, fileName: `at-once-${index}.jpg`, type: ImageType.Jpeg, size: 10 * 1024 * 1024 },
          NOW,
        ),
      ),
    );
    const refused = answers.filter((answer) => "fault" in answer);

    expect(refused).toStrictEqual(
      Array.from({ length: CONCURRENT_REQUESTS - 1 }, () => ({ fault: MediaFault.OverQuota })),
    );
    expect(await imageIdsOf(creatorId)).toHaveLength(2);
    expect((await store().list(creatorId, MediaKind.Image, NOW)).usedBytes).toBe(QUOTA_BYTES - 5 * 1024 * 1024);
  });
});

describe("list", () => {
  test("should hold the creator's images only, the most recent first, each as the creator reads it", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const first = await requestImage(database(), { creatorId, now: NOW, fileName: "first.jpg" });
    const second = await requestImage(database(), { creatorId, now: atOffset(1_000), fileName: "second.jpg" });
    const third = await requestImage(database(), { creatorId, now: atOffset(2_000), fileName: "third.jpg" });
    const others = await requestImage(database(), { creatorId: otherCreatorId, now: NOW, fileName: "others.jpg" });
    await markReady(database(), { id: second.id, size: 1_000, variantsSize: 700 });

    const listed = await store().list(creatorId, MediaKind.Image, atOffset(3_000));
    const othersListed = await store().list(otherCreatorId, MediaKind.Image, atOffset(3_000));

    expect(listed.images).toStrictEqual([
      pendingAnswerOf(await storedRow(third.id)),
      readyAnswerOf(await storedRow(second.id)),
      pendingAnswerOf(await storedRow(first.id)),
    ]);
    expect(othersListed.images).toStrictEqual([pendingAnswerOf(await storedRow(others.id))]);
  });

  test("should count each image by its state: a real size, else the declared one, the copies of a ready image, nothing for an upload that never came", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    await requestImage(database(), { creatorId, now: NOW, size: 1_000 });
    const expired = await requestImage(database(), { creatorId, now: NOW, size: 2_000 });
    await setUploadExpiry(database(), expired.id, expiryOverBy(ONE_HOUR_MS));
    const processing = await requestImage(database(), { creatorId, now: NOW, size: 3_001 });
    await markProcessing(database(), { id: processing.id, startedAt: NOW, size: 3_000 });
    const ready = await requestImage(database(), { creatorId, now: NOW, size: 4_001 });
    await markReady(database(), { id: ready.id, size: 4_000, variantsSize: 500 });
    const rejected = await requestImage(database(), { creatorId, now: NOW, size: 6_001 });
    await markFailed(database(), { id: rejected.id, failure: MediaFailure.TooSmall, size: 6_000 });
    const neverUploaded = await requestImage(database(), { creatorId, now: NOW, size: 7_000 });
    await markFailed(database(), { id: neverUploaded.id, failure: MediaFailure.NotUploaded, attempt: 0 });
    const retryable = await requestImage(database(), { creatorId, now: NOW, size: 8_001 });
    await markFailed(database(), { id: retryable.id, failure: MediaFailure.ProcessingFailed, size: 8_000 });
    await requestImage(database(), { creatorId: otherCreatorId, now: NOW, size: 99_999 });

    const listed = await store().list(creatorId, MediaKind.Image, NOW);

    expect(listed.images).toHaveLength(7);
    expect(listed.usedBytes).toBe(1_000 + 2_000 + 3_000 + 4_000 + 500 + 6_000 + 8_000);
  });

  test("should count a pending image before and after its upload address expired, and no longer once it is settled", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW, size: 5_000 });
    const atRequest = await store().list(creatorId, MediaKind.Image, NOW);
    await setUploadExpiry(database(), id, expiryOverBy(0));
    const atUploadOver = await store().list(creatorId, MediaKind.Image, NOW);

    await store().settle(creatorId, id, NOW);
    const afterSettling = await store().list(creatorId, MediaKind.Image, NOW);

    expect(atRequest.usedBytes).toBe(5_000);
    expect(atUploadOver.usedBytes).toBe(5_000);
    expect(afterSettling.usedBytes).toBe(0);
    expect(afterSettling.images).toMatchObject([{ id, status: MediaStatus.Failed, failure: MediaFailure.NotUploaded }]);
  });

  test("should answer an image processing for more than 10 minutes as failed processing-failed", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await markProcessing(database(), { id, startedAt: NOW, size: 1_000 });

    const listed = await store().list(creatorId, MediaKind.Image, atOffset(TEN_MINUTES_MS + 1));

    expect(listed.images).toStrictEqual([
      { ...pendingAnswerOf(await storedRow(id)), status: MediaStatus.Failed, failure: MediaFailure.ProcessingFailed },
    ]);
  });
});

describe("read", () => {
  test("should answer the owner's ready image with its size and copies as stored", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id, size: 1_000, variantsSize: 700 });

    expect(await store().read(creatorId, MediaKind.Image, id, NOW)).toStrictEqual(readyAnswerOf(await storedRow(id)));
  });

  test("should answer an image processing for exactly 10 minutes as processing, and 1 ms later as failed processing-failed with no copies", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await markProcessing(database(), { id, startedAt: NOW, size: 1_000 });
    const answer = pendingAnswerOf(await storedRow(id));

    expect(await store().read(creatorId, MediaKind.Image, id, atOffset(TEN_MINUTES_MS))).toStrictEqual({
      ...answer,
      status: MediaStatus.Processing,
    });
    expect(await store().read(creatorId, MediaKind.Image, id, atOffset(TEN_MINUTES_MS + 1))).toStrictEqual({
      ...answer,
      status: MediaStatus.Failed,
      failure: MediaFailure.ProcessingFailed,
    });
  });

  test("should answer not found for an id no image has", async () => {
    const creatorId = await newCreator();

    expect(await store().read(creatorId, MediaKind.Image, randomUUID(), NOW)).toStrictEqual(NOT_FOUND);
  });
});

describe("beginProcessing", () => {
  test("should set a confirmed image processing in attempt 1 from now with the real size given, and answer what the attempt needs", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: atOffset(-60_000), type: ImageType.Webp });
    const before = await storedRow(id);

    const begun = await store().beginProcessing(creatorId, MediaKind.Image, id, {
      isRetry: false,
      now: NOW,
      size: 999,
    });

    expect(begun).toStrictEqual({
      attempt: 1,
      declaredType: ImageType.Webp,
      originalKey: `${creatorId}/${id}`,
      usedBytesOthers: 0,
    });
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "processing",
      attempt: 1,
      processingStartedAt: "2031-05-04T10:00:00.000000Z",
      size: 999,
    });
  });

  test("should answer as used by others the creator's other images only, counted as the quota counts them", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW, size: 1_000 });
    await requestImage(database(), { creatorId, now: NOW, size: 3_000 });
    const ready = await requestImage(database(), { creatorId, now: NOW, size: 4_001 });
    await markReady(database(), { id: ready.id, size: 4_000, variantsSize: 700 });
    const neverUploaded = await requestImage(database(), { creatorId, now: NOW, size: 9_000 });
    await markFailed(database(), { id: neverUploaded.id, failure: MediaFailure.NotUploaded, attempt: 0 });
    await requestImage(database(), { creatorId: otherCreatorId, now: NOW, size: 5_000 });

    const begun = await store().beginProcessing(creatorId, MediaKind.Image, id, {
      isRetry: false,
      now: NOW,
      size: 1_000,
    });

    expect(begun).toMatchObject({ usedBytesOthers: 3_000 + 4_000 + 700 });
  });

  test("should set a retried processing-failed image processing in the next attempt from now, keep its stored size and clear its failure", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: atOffset(-ONE_HOUR_MS) });
    await markFailed(database(), { id, failure: MediaFailure.ProcessingFailed, size: 2_500, attempt: 3 });
    const before = await storedRow(id);

    const begun = await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: true, now: NOW });

    expect(begun).toStrictEqual({
      attempt: 4,
      declaredType: ImageType.Jpeg,
      originalKey: `${creatorId}/${id}`,
      usedBytesOthers: 0,
    });
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "processing",
      failure: null,
      attempt: 4,
      processingStartedAt: "2031-05-04T10:00:00.000000Z",
      size: 2_500,
    });
    expect(await store().read(creatorId, MediaKind.Image, id, NOW)).toMatchObject({
      status: MediaStatus.Processing,
      failure: null,
    });
  });

  test("should retry an image left processing for 10 minutes and 1 ms in the next attempt from now", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: atOffset(-ONE_HOUR_MS) });
    await markProcessing(database(), { id, startedAt: atOffset(-TEN_MINUTES_MS - 1), size: 1_000 });
    const before = await storedRow(id);

    const begun = await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: true, now: NOW });

    expect(begun).toMatchObject({ attempt: 2 });
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      attempt: 2,
      processingStartedAt: "2031-05-04T10:00:00.000000Z",
    });
  });

  test("should begin one of five confirms made at once of one image, and refuse the others as processing", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });

    const answers = await Promise.all(
      Array.from({ length: CONCURRENT_REQUESTS }, () =>
        store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: false, now: NOW, size: 1_000 }),
      ),
    );
    const begun = answers.filter((answer) => !("fault" in answer));
    const refused = answers.filter((answer) => "fault" in answer);

    expect(begun).toStrictEqual([
      { attempt: 1, declaredType: ImageType.Jpeg, originalKey: `${creatorId}/${id}`, usedBytesOthers: 0 },
    ]);
    expect(refused).toStrictEqual(
      Array.from({ length: CONCURRENT_REQUESTS - 1 }, () => ({ fault: MediaFault.Processing })),
    );
    expect(await storedRow(id)).toMatchObject({ status: "processing", attempt: 1 });
  });

  test.each([
    { state: "pending", isRetry: true, fault: MediaFault.NotUploaded },
    { state: "processing for exactly 10 minutes", isRetry: false, fault: MediaFault.Processing },
    { state: "processing for exactly 10 minutes", isRetry: true, fault: MediaFault.Processing },
    { state: "ready", isRetry: false, fault: MediaFault.AlreadyProcessed },
    { state: "ready", isRetry: true, fault: MediaFault.AlreadyProcessed },
    { state: "failed processing-failed", isRetry: false, fault: MediaFault.AlreadyProcessed },
    { state: "failed too-small", isRetry: false, fault: MediaFault.NotRetryable },
    { state: "failed too-small", isRetry: true, fault: MediaFault.NotRetryable },
    { state: "failed not-uploaded", isRetry: false, fault: MediaFault.NotRetryable },
    { state: "failed not-uploaded", isRetry: true, fault: MediaFault.NotRetryable },
  ] as const)(
    "should answer $fault to the owner's $state image (retry: $isRetry) and change nothing",
    async ({ state, isRetry, fault }) => {
      const creatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Image, creatorId, state });
      const before = await storedRow(id);

      const answer = await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry, now: NOW, size: 2_000 });

      expect(answer).toStrictEqual({ fault });
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );

  test.each([false, true])("should answer not found for an id no image has (retry: %s)", async (isRetry) => {
    const creatorId = await newCreator();

    expect(
      await store().beginProcessing(creatorId, MediaKind.Image, randomUUID(), { isRetry, now: NOW, size: 1_000 }),
    ).toStrictEqual(NOT_FOUND);
  });
});

describe("finish", () => {
  test("should store the current attempt's ready result: the size, copies, their size and the warning", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(5_000) });

    expect(before.size).toBe(1_000);
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "ready",
      size: 1_234,
      width: 3000,
      height: 2000,
      isSoft: true,
      variants: READY_VARIANTS,
      variantsSize: 700,
    });
    expect(await store().read(creatorId, MediaKind.Image, id, atOffset(5_000))).toStrictEqual({
      ...readyAnswerOf(before),
      isSoft: true,
    });
    expect((await store().list(creatorId, MediaKind.Image, atOffset(5_000))).usedBytes).toBe(1_234 + 700);
  });

  test("should store the current attempt's failure and keep the size the confirm stored", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: { failure: MediaFailure.TooSmall }, now: atOffset(5_000) });

    expect(await storedRow(id)).toStrictEqual({ ...before, status: "failed", failure: "too-small", size: 1_000 });
    expect(await store().read(creatorId, MediaKind.Image, id, atOffset(5_000))).toMatchObject({
      status: MediaStatus.Failed,
      failure: MediaFailure.TooSmall,
      variants: null,
    });
  });

  test("should store a result 10 minutes exactly after the start, while the image is still answered processing", async () => {
    const { id } = await confirmedFile({ kind: MediaKind.Image });

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(TEN_MINUTES_MS) });

    expect(await storedRow(id)).toMatchObject({ status: "ready", variants: READY_VARIANTS });
  });

  test("should change nothing for a result 10 minutes and 1 ms after the start, and the image reads failed processing-failed", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    const before = await storedRow(id);
    const late = atOffset(TEN_MINUTES_MS + 1);

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: late });

    expect(await storedRow(id)).toStrictEqual(before);
    expect(await store().read(creatorId, MediaKind.Image, id, late)).toStrictEqual({
      ...pendingAnswerOf(before),
      status: MediaStatus.Failed,
      failure: MediaFailure.ProcessingFailed,
    });
  });

  test("should change nothing for a result whose start was set 10 minutes and 1 ms back by SQL", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    await markProcessing(database(), { id, startedAt: atOffset(-TEN_MINUTES_MS - 1), size: 1_000 });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: NOW });

    expect(await storedRow(id)).toStrictEqual(before);
    expect(await store().read(creatorId, MediaKind.Image, id, NOW)).toMatchObject({
      status: MediaStatus.Failed,
      failure: MediaFailure.ProcessingFailed,
      variants: null,
    });
  });

  test("should change nothing for an older attempt's result, and store the current attempt's", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    await store().finish({ id, attempt: 1, result: { failure: MediaFailure.ProcessingFailed }, now: atOffset(1_000) });
    await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: true, now: atOffset(2_000) });
    const retried = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(3_000) });
    const afterOlder = await storedRow(id);
    await store().finish({ id, attempt: 2, result: READY_RESULT, now: atOffset(4_000) });

    expect(retried).toMatchObject({ status: "processing", attempt: 2, failure: null });
    expect(afterOlder).toStrictEqual(retried);
    expect(await storedRow(id)).toMatchObject({ status: "ready", attempt: 2, variants: READY_VARIANTS });
  });

  test("should never change a ready image: a second result of its attempt, a confirm, a retry and a settle leave it as it was", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image });
    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(1_000) });
    const ready = await storedRow(id);
    const later = atOffset(ONE_HOUR_MS);

    await store().finish({ id, attempt: 1, result: { failure: MediaFailure.ProcessingFailed }, now: atOffset(2_000) });
    const confirmed = await store().beginProcessing(creatorId, MediaKind.Image, id, {
      isRetry: false,
      now: later,
      size: 5,
    });
    const retried = await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: true, now: later });
    await store().settle(creatorId, id, atOffset(UPLOAD_WINDOW_MS + SETTLE_MARGIN_MS + ONE_HOUR_MS));

    expect(confirmed).toStrictEqual({ fault: MediaFault.AlreadyProcessed });
    expect(retried).toStrictEqual({ fault: MediaFault.AlreadyProcessed });
    expect(await storedRow(id)).toStrictEqual(ready);
  });
});

describe("the clock", () => {
  // The database's clock is years after `PAST`: a rule that compared with it would find every time here long over.
  test("should store a result 1 s after a start years before the database's clock", async () => {
    const { id } = await confirmedFile({ kind: MediaKind.Image, startedAt: PAST });

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(1_000, PAST) });

    expect(await storedRow(id)).toMatchObject({ status: "ready", processingStartedAt: "2020-02-03T04:05:06.007000Z" });
  });

  test("should refuse as processing a second confirm 1 s after a start years before the database's clock", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Image, startedAt: PAST });

    const answer = await store().beginProcessing(creatorId, MediaKind.Image, id, {
      isRetry: false,
      now: atOffset(1_000, PAST),
      size: 1_000,
    });

    expect(answer).toStrictEqual({ fault: MediaFault.Processing });
  });

  test("should find the upload of an image requested years before the database's clock over only 30 minutes after its request", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: PAST });
    const uploadOver = atOffset(UPLOAD_WINDOW_MS + SETTLE_MARGIN_MS, PAST);

    const beforeOver = await store().pendingOver(creatorId, atOffset(-1, uploadOver));
    const atOver = await store().pendingOver(creatorId, uploadOver);

    expect(beforeOver).toStrictEqual([]);
    expect(atOver.map((image) => image.id)).toStrictEqual([id]);
    expect((await storedRow(id)).uploadExpiresAt).toBe(storedTimeOf(atOffset(UPLOAD_WINDOW_MS, PAST)));
  });

  test("should settle an image requested years before the database's clock only 30 minutes after its request", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: PAST });
    const uploadOver = atOffset(UPLOAD_WINDOW_MS + SETTLE_MARGIN_MS, PAST);
    const before = await storedRow(id);

    await store().settle(creatorId, id, atOffset(-1, uploadOver));
    const beforeOver = await storedRow(id);
    await store().settle(creatorId, id, uploadOver);

    expect(beforeOver).toStrictEqual(before);
    expect(await storedRow(id)).toStrictEqual({ ...before, status: "failed", failure: "not-uploaded" });
  });
});

describe("pendingOver", () => {
  test("should list only the creator's pending images whose upload address expired 15 minutes ago or more", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const atOver = await fileInState({ kind: MediaKind.Image, creatorId, state: "pending" });
    await setUploadExpiry(database(), atOver, expiryOverBy(0));
    const pastOver = await fileInState({ kind: MediaKind.Image, creatorId, state: "pending" });
    await setUploadExpiry(database(), pastOver, expiryOverBy(1));
    const notYetOver = await fileInState({ kind: MediaKind.Image, creatorId, state: "pending" });
    await setUploadExpiry(database(), notYetOver, expiryOverBy(-1));
    const justExpired = await fileInState({ kind: MediaKind.Image, creatorId, state: "pending" });
    await setUploadExpiry(database(), justExpired, atOffset(-1));
    await Promise.all(
      (["processing for exactly 10 minutes", "ready", "failed processing-failed", "failed not-uploaded"] as const).map(
        async (state) =>
          setUploadExpiry(
            database(),
            await fileInState({ kind: MediaKind.Image, creatorId, state }),
            expiryOverBy(ONE_HOUR_MS),
          ),
      ),
    );
    await fileInState({ kind: MediaKind.Image, creatorId: otherCreatorId, state: "pending, its upload over" });

    const listed = await store().pendingOver(creatorId, NOW);

    expect(sorted(listed.map((image) => image.id))).toStrictEqual(sorted([atOver, pastOver]));
  });
});

describe("settle", () => {
  test("should mark the creator's pending image whose upload is over failed not-uploaded, and change nothing else", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: atOffset(-ONE_HOUR_MS) });
    await setUploadExpiry(database(), id, expiryOverBy(0));
    const before = await storedRow(id);

    await store().settle(creatorId, id, NOW);

    expect(await storedRow(id)).toStrictEqual({ ...before, status: "failed", failure: "not-uploaded" });
  });

  test.each([
    { name: "a pending image whose upload is over 1 ms from now", expiresAt: expiryOverBy(-1) },
    { name: "a pending image just past its expiry", expiresAt: atOffset(-1) },
    { name: "a pending image whose address still works", expiresAt: atOffset(UPLOAD_WINDOW_MS) },
  ])("should change nothing for $name", async ({ expiresAt }) => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: atOffset(-ONE_HOUR_MS) });
    await setUploadExpiry(database(), id, expiresAt);
    const before = await storedRow(id);

    await store().settle(creatorId, id, NOW);

    expect(await storedRow(id)).toStrictEqual(before);
  });

  test.each([
    "processing for exactly 10 minutes",
    "processing for 10 minutes and 1 ms",
    "ready",
    "failed processing-failed",
    "failed too-small",
  ] as const)("should change nothing for an image %s whose upload address expired an hour ago", async (state) => {
    const creatorId = await newCreator();
    const id = await fileInState({ kind: MediaKind.Image, creatorId, state });
    await setUploadExpiry(database(), id, expiryOverBy(ONE_HOUR_MS));
    const before = await storedRow(id);

    await store().settle(creatorId, id, NOW);

    expect(await storedRow(id)).toStrictEqual(before);
  });
});

describe("another creator's image", () => {
  test.each(STATE_NAMES)(
    "should answer not found to a read, a confirm and a retry of another creator's %s image, settle nothing and leave the row as it was",
    async (state) => {
      const ownerId = await newCreator();
      const otherCreatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Image, creatorId: ownerId, state });
      const before = await storedRow(id);

      const read = await store().read(otherCreatorId, MediaKind.Image, id, NOW);
      const confirmed = await store().beginProcessing(otherCreatorId, MediaKind.Image, id, {
        isRetry: false,
        now: NOW,
        size: 1_000,
      });
      const retried = await store().beginProcessing(otherCreatorId, MediaKind.Image, id, { isRetry: true, now: NOW });
      await store().settle(otherCreatorId, id, NOW);
      const listed = await store().list(otherCreatorId, MediaKind.Image, NOW);
      const pendingOver = await store().pendingOver(otherCreatorId, NOW);

      expect(read).toStrictEqual(NOT_FOUND);
      expect(confirmed).toStrictEqual(NOT_FOUND);
      expect(retried).toStrictEqual(NOT_FOUND);
      expect(listed).toMatchObject({ images: [], usedBytes: 0 });
      expect(pendingOver).toStrictEqual([]);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("requestUpload of a narration file", () => {
  test.each([AudioType.Mpeg, AudioType.Mp4])(
    "should store a pending narration file declared %s owned by the creator, with no length and an expiry 15 minutes after now, and answer it as narration",
    async (type) => {
      const creatorId = await newCreator();

      const answer = await requestAudio(database(), {
        creatorId,
        now: NOW,
        fileName: "Grandmother's voice.m4a",
        type,
        size: 2_345_678,
      });
      const row = await storedRow(answer.id);

      expect(row).toStrictEqual({
        id: expect.stringMatching(UUID_PATTERN),
        ownerId: creatorId,
        kind: "audio",
        fileName: "Grandmother's voice.m4a",
        declaredType: type,
        declaredSize: 2_345_678,
        size: null,
        status: "pending",
        failure: null,
        attempt: 0,
        processingStartedAt: null,
        uploadExpiresAt: "2031-05-04T10:15:00.000000Z",
        width: null,
        height: null,
        isSoft: false,
        variants: null,
        variantsSize: 0,
        durationMs: null,
        createdAt: expect.any(String),
      });
      expect(answer).toStrictEqual(pendingAudioAnswerOf(row));
    },
  );

  test("should refuse unsupported-type and store nothing for a narration request declaring an image type and an image request declaring an audio type", async () => {
    const creatorId = await newCreator();

    const audioAsImage = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Audio, fileName: "a.jpg", type: ImageType.Jpeg, size: 1_000 },
      NOW,
    );
    const imageAsAudio = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "a.mp3", type: AudioType.Mpeg, size: 1_000 },
      NOW,
    );

    expect(audioAsImage).toStrictEqual({ fault: MediaFault.UnsupportedType });
    expect(imageAsAudio).toStrictEqual({ fault: MediaFault.UnsupportedType });
    expect(await imageIdsOf(creatorId)).toStrictEqual([]);
  });

  test("should refuse over-quota a narration file one byte past room for it and its copy beside a ready image, and store it at exactly that room", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id, size: QUOTA_BYTES - 2_000 - 700, variantsSize: 700 });

    const refused = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Audio, fileName: "a.mp3", type: AudioType.Mpeg, size: 1_001 },
      NOW,
    );
    const idsAfterRefusal = await imageIdsOf(creatorId);
    const stored = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Audio, fileName: "b.mp3", type: AudioType.Mpeg, size: 1_000 },
      NOW,
    );

    expect(refused).toStrictEqual({ fault: MediaFault.OverQuota });
    expect(idsAfterRefusal).toStrictEqual([id]);
    expect(stored).toMatchObject({ fileName: "b.mp3", status: MediaStatus.Pending, durationMs: null });
    expect(await imageIdsOf(creatorId)).toHaveLength(2);
  });

  test("should refuse over-quota an image one byte past 200 MB beside a ready narration file counted with its copy, and store it at exactly 200 MB", async () => {
    const creatorId = await newCreator();
    const { id } = await requestAudio(database(), { creatorId, now: NOW });
    const halfOfTheRest = (QUOTA_BYTES - 1_000) / 2;
    await markAudioReady(database(), { id, size: halfOfTheRest, variantsSize: halfOfTheRest });

    const refused = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "a.jpg", type: ImageType.Jpeg, size: 1_001 },
      NOW,
    );
    const idsAfterRefusal = await imageIdsOf(creatorId);
    const stored = await store().requestUpload(
      creatorId,
      { kind: MediaKind.Image, fileName: "b.jpg", type: ImageType.Jpeg, size: 1_000 },
      NOW,
    );

    expect(refused).toStrictEqual({ fault: MediaFault.OverQuota });
    expect(idsAfterRefusal).toStrictEqual([id]);
    expect(stored).toMatchObject({ fileName: "b.jpg", status: MediaStatus.Pending });
    expect(await imageIdsOf(creatorId)).toHaveLength(2);
  });

  test("should store one of six requests made at once, three images and three narration files, that each fit the quota alone but no two together, and refuse the others over-quota", async () => {
    const creatorId = await newCreator();
    const ready = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: ready.id, size: QUOTA_BYTES - 12 * 1024 * 1024, variantsSize: 0 });
    // An image of 8 MB fits once (4 MB left); a narration file of 5 MB with its copy too (2 MB left); after any one of
    // them is stored, no other fits: a narration file counts its declared size once while it waits for its upload.
    const requests = [
      ...Array.from({ length: 3 }, (_, index) => ({
        kind: MediaKind.Image,
        fileName: `at-once-${index}.jpg`,
        type: ImageType.Jpeg,
        size: 8 * 1024 * 1024,
      })),
      ...Array.from({ length: 3 }, (_, index) => ({
        kind: MediaKind.Audio,
        fileName: `at-once-${index}.mp3`,
        type: AudioType.Mpeg,
        size: 5 * 1024 * 1024,
      })),
    ];

    const answers = await Promise.all(requests.map((request) => store().requestUpload(creatorId, request, NOW)));
    const storedIndex = answers.findIndex((answer) => !("fault" in answer));

    expect(answers.filter((answer) => "fault" in answer)).toStrictEqual(
      Array.from({ length: 5 }, () => ({ fault: MediaFault.OverQuota })),
    );
    expect(await imageIdsOf(creatorId)).toHaveLength(2);
    expect((await store().list(creatorId, MediaKind.Image, NOW)).usedBytes).toBe(
      QUOTA_BYTES - 12 * 1024 * 1024 + (requests[storedIndex]?.size ?? 0),
    );
  });
});

describe("list by kind", () => {
  test("should hold the creator's files of the kind asked only, the most recent first, each as the creator reads it", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const firstImage = await requestImage(database(), { creatorId, now: NOW, fileName: "first.jpg", size: 1_000 });
    const firstAudio = await requestAudio(database(), {
      creatorId,
      now: atOffset(1_000),
      fileName: "first.mp3",
      size: 2_000,
    });
    const secondImage = await requestImage(database(), {
      creatorId,
      now: atOffset(2_000),
      fileName: "second.jpg",
      size: 3_000,
    });
    const secondAudio = await requestAudio(database(), {
      creatorId,
      now: atOffset(3_000),
      fileName: "second.m4a",
      type: AudioType.Mp4,
    });
    await markAudioReady(database(), { id: secondAudio.id, size: 4_000, variantsSize: 4_000 });
    const others = await requestAudio(database(), { creatorId: otherCreatorId, now: NOW, fileName: "others.mp3" });
    const usedBytes = 1_000 + 2_000 + 3_000 + 4_000 + 4_000;

    const audio = await store().list(creatorId, MediaKind.Audio, atOffset(4_000));
    const images = await store().list(creatorId, MediaKind.Image, atOffset(4_000));
    const othersAudio = await store().list(otherCreatorId, MediaKind.Audio, atOffset(4_000));

    expect(audio).toStrictEqual({
      audio: [
        readyAudioAnswerOf(await storedRow(secondAudio.id)),
        pendingAudioAnswerOf(await storedRow(firstAudio.id)),
      ],
      usedBytes,
    });
    expect(images).toStrictEqual({
      images: [pendingAnswerOf(await storedRow(secondImage.id)), pendingAnswerOf(await storedRow(firstImage.id))],
      usedBytes,
    });
    expect(othersAudio).toStrictEqual({ audio: [pendingAudioAnswerOf(await storedRow(others.id))], usedBytes: 1_000 });
  });

  test("should count the storage used over both kinds in either list: a ready narration file its size and its copy, a pending one its declared size, a rejected one its real size, one never uploaded nothing", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const readyImage = await requestImage(database(), { creatorId, now: NOW, size: 4_001 });
    await markReady(database(), { id: readyImage.id, size: 4_000, variantsSize: 500 });
    await requestImage(database(), { creatorId, now: NOW, size: 1_000 });
    await requestAudio(database(), { creatorId, now: NOW, size: 2_000 });
    const readyAudio = await requestAudio(database(), { creatorId, now: NOW, size: 3_001 });
    await markAudioReady(database(), { id: readyAudio.id, size: 3_000, variantsSize: 3_100 });
    const tooLong = await requestAudio(database(), { creatorId, now: NOW, size: 6_001 });
    await markFailed(database(), { id: tooLong.id, failure: MediaFailure.TooLong, size: 6_000 });
    const neverUploaded = await requestAudio(database(), { creatorId, now: NOW, size: 7_000 });
    await markFailed(database(), { id: neverUploaded.id, failure: MediaFailure.NotUploaded, attempt: 0 });
    await requestAudio(database(), { creatorId: otherCreatorId, now: NOW, size: 99_999 });
    const usedBytes = 4_000 + 500 + 1_000 + 2_000 + 3_000 + 3_100 + 6_000;

    const audio = await store().list(creatorId, MediaKind.Audio, NOW);
    const images = await store().list(creatorId, MediaKind.Image, NOW);

    expect(audio.usedBytes).toBe(usedBytes);
    expect(images.usedBytes).toBe(usedBytes);
  });
});

describe("read and beginProcessing of a narration file", () => {
  test("should answer the owner's ready narration file with its length and its copy as stored", async () => {
    const creatorId = await newCreator();
    const { id } = await requestAudio(database(), { creatorId, now: NOW });
    await markAudioReady(database(), { id, size: 1_000, variantsSize: 1_000 });

    expect(await store().read(creatorId, MediaKind.Audio, id, NOW)).toStrictEqual(
      readyAudioAnswerOf(await storedRow(id)),
    );
  });

  test("should answer a narration file processing for 10 minutes and 1 ms as failed processing-failed with no length and no copy", async () => {
    const creatorId = await newCreator();
    const { id } = await requestAudio(database(), { creatorId, now: NOW });
    await markProcessing(database(), { id, startedAt: NOW, size: 1_000 });

    expect(await store().read(creatorId, MediaKind.Audio, id, atOffset(TEN_MINUTES_MS + 1))).toStrictEqual({
      ...pendingAudioAnswerOf(await storedRow(id)),
      status: MediaStatus.Failed,
      failure: MediaFailure.ProcessingFailed,
    });
  });

  test("should set a confirmed narration file processing in attempt 1 with the real size given, and answer its declared type and the quota used by the creator's other files of both kinds", async () => {
    const creatorId = await newCreator();
    const otherCreatorId = await newCreator();
    const { id } = await requestAudio(database(), { creatorId, now: atOffset(-60_000), type: AudioType.Mp4 });
    const readyImage = await requestImage(database(), { creatorId, now: NOW, size: 4_001 });
    await markReady(database(), { id: readyImage.id, size: 4_000, variantsSize: 700 });
    await requestAudio(database(), { creatorId, now: NOW, size: 3_000 });
    const readyAudio = await requestAudio(database(), { creatorId, now: NOW, size: 2_001 });
    await markAudioReady(database(), { id: readyAudio.id, size: 2_000, variantsSize: 2_000 });
    await requestAudio(database(), { creatorId: otherCreatorId, now: NOW, size: 5_000 });
    const before = await storedRow(id);

    const begun = await store().beginProcessing(creatorId, MediaKind.Audio, id, {
      isRetry: false,
      now: NOW,
      size: 999,
    });

    expect(begun).toStrictEqual({
      attempt: 1,
      declaredType: AudioType.Mp4,
      originalKey: `${creatorId}/${id}`,
      usedBytesOthers: 4_000 + 700 + 3_000 + 2_000 + 2_000,
    });
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "processing",
      attempt: 1,
      processingStartedAt: "2031-05-04T10:00:00.000000Z",
      size: 999,
    });
  });

  test("should count the creator's narration files with their copies in the quota used by others when an image is confirmed", async () => {
    const creatorId = await newCreator();
    const { id } = await requestImage(database(), { creatorId, now: NOW });
    await requestAudio(database(), { creatorId, now: NOW, size: 3_000 });
    const readyAudio = await requestAudio(database(), { creatorId, now: NOW, size: 2_001 });
    await markAudioReady(database(), { id: readyAudio.id, size: 2_000, variantsSize: 2_000 });

    const begun = await store().beginProcessing(creatorId, MediaKind.Image, id, {
      isRetry: false,
      now: NOW,
      size: 1_000,
    });

    expect(begun).toMatchObject({ usedBytesOthers: 3_000 + 2_000 + 2_000 });
  });

  test("should set a retried processing-failed narration file processing in the next attempt from now, keep its stored size and clear its failure", async () => {
    const creatorId = await newCreator();
    const { id } = await requestAudio(database(), { creatorId, now: atOffset(-ONE_HOUR_MS) });
    await markFailed(database(), { id, failure: MediaFailure.ProcessingFailed, size: 2_500, attempt: 3 });
    const before = await storedRow(id);

    const begun = await store().beginProcessing(creatorId, MediaKind.Audio, id, { isRetry: true, now: NOW });

    expect(begun).toStrictEqual({
      attempt: 4,
      declaredType: AudioType.Mpeg,
      originalKey: `${creatorId}/${id}`,
      usedBytesOthers: 0,
    });
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "processing",
      failure: null,
      attempt: 4,
      processingStartedAt: "2031-05-04T10:00:00.000000Z",
      size: 2_500,
    });
  });

  test.each([
    { state: "pending", isRetry: true, fault: MediaFault.NotUploaded },
    { state: "processing for exactly 10 minutes", isRetry: false, fault: MediaFault.Processing },
    { state: "ready", isRetry: false, fault: MediaFault.AlreadyProcessed },
    { state: "ready", isRetry: true, fault: MediaFault.AlreadyProcessed },
    { state: "failed processing-failed", isRetry: false, fault: MediaFault.AlreadyProcessed },
    { state: "failed too-long", isRetry: false, fault: MediaFault.NotRetryable },
    { state: "failed too-long", isRetry: true, fault: MediaFault.NotRetryable },
    { state: "failed not-uploaded", isRetry: true, fault: MediaFault.NotRetryable },
  ] as const)(
    "should answer $fault to the owner's $state narration file (retry: $isRetry) and change nothing",
    async ({ state, isRetry, fault }) => {
      const creatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Audio, creatorId, state });
      const before = await storedRow(id);

      const answer = await store().beginProcessing(creatorId, MediaKind.Audio, id, { isRetry, now: NOW, size: 2_000 });

      expect(answer).toStrictEqual({ fault });
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );

  test.each([false, true])(
    "should answer not found for an id no file has, asked as narration (retry: %s)",
    async (isRetry) => {
      const creatorId = await newCreator();

      expect(await store().read(creatorId, MediaKind.Audio, randomUUID(), NOW)).toStrictEqual(NOT_FOUND);
      expect(
        await store().beginProcessing(creatorId, MediaKind.Audio, randomUUID(), { isRetry, now: NOW, size: 1_000 }),
      ).toStrictEqual(NOT_FOUND);
    },
  );
});

describe("a file asked for as the other kind", () => {
  test.each(STATE_NAMES)(
    "should answer not found to a read, a confirm and a retry of the owner's %s image asked for as narration, and leave the row as it was",
    async (state) => {
      const creatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Image, creatorId, state });
      const before = await storedRow(id);

      const read = await store().read(creatorId, MediaKind.Audio, id, NOW);
      const confirmed = await store().beginProcessing(creatorId, MediaKind.Audio, id, {
        isRetry: false,
        now: NOW,
        size: 1_000,
      });
      const retried = await store().beginProcessing(creatorId, MediaKind.Audio, id, { isRetry: true, now: NOW });

      expect(read).toStrictEqual(NOT_FOUND);
      expect(confirmed).toStrictEqual(NOT_FOUND);
      expect(retried).toStrictEqual(NOT_FOUND);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );

  test.each(AUDIO_STATE_NAMES)(
    "should answer not found to a read, a confirm and a retry of the owner's %s narration file asked for as an image, and leave the row as it was",
    async (state) => {
      const creatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Audio, creatorId, state });
      const before = await storedRow(id);

      const read = await store().read(creatorId, MediaKind.Image, id, NOW);
      const confirmed = await store().beginProcessing(creatorId, MediaKind.Image, id, {
        isRetry: false,
        now: NOW,
        size: 1_000,
      });
      const retried = await store().beginProcessing(creatorId, MediaKind.Image, id, { isRetry: true, now: NOW });

      expect(read).toStrictEqual(NOT_FOUND);
      expect(confirmed).toStrictEqual(NOT_FOUND);
      expect(retried).toStrictEqual(NOT_FOUND);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("another creator's narration file", () => {
  test.each(AUDIO_STATE_NAMES)(
    "should answer not found to a read, a confirm and a retry of another creator's %s narration file, settle nothing, list none of it and leave the row as it was",
    async (state) => {
      const ownerId = await newCreator();
      const otherCreatorId = await newCreator();
      const id = await fileInState({ kind: MediaKind.Audio, creatorId: ownerId, state });
      const before = await storedRow(id);

      const read = await store().read(otherCreatorId, MediaKind.Audio, id, NOW);
      const confirmed = await store().beginProcessing(otherCreatorId, MediaKind.Audio, id, {
        isRetry: false,
        now: NOW,
        size: 1_000,
      });
      const retried = await store().beginProcessing(otherCreatorId, MediaKind.Audio, id, { isRetry: true, now: NOW });
      await store().settle(otherCreatorId, id, NOW);
      const listed = await store().list(otherCreatorId, MediaKind.Audio, NOW);
      const pendingOver = await store().pendingOver(otherCreatorId, NOW);

      expect(read).toStrictEqual(NOT_FOUND);
      expect(confirmed).toStrictEqual(NOT_FOUND);
      expect(retried).toStrictEqual(NOT_FOUND);
      expect(listed).toStrictEqual({ audio: [], usedBytes: 0 });
      expect(pendingOver).toStrictEqual([]);
      expect(await storedRow(id)).toStrictEqual(before);
    },
  );
});

describe("finish of a narration file", () => {
  test("should store the current attempt's ready narration result: its size, its length, its copy and the copy's size", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Audio });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_AUDIO_RESULT, now: atOffset(5_000) });

    expect(before.size).toBe(1_000);
    expect(await storedRow(id)).toStrictEqual({
      ...before,
      status: "ready",
      size: 1_234,
      durationMs: 61_250,
      variants: READY_AUDIO_VARIANTS,
      variantsSize: 1_240,
    });
    expect(await store().read(creatorId, MediaKind.Audio, id, atOffset(5_000))).toStrictEqual({
      ...pendingAudioAnswerOf(before),
      status: MediaStatus.Ready,
      durationMs: 61_250,
      variants: READY_AUDIO_VARIANTS,
    });
    expect((await store().list(creatorId, MediaKind.Audio, atOffset(5_000))).usedBytes).toBe(1_234 + 1_240);
  });

  test("should never change a ready narration file: a second result of its attempt, a confirm, a retry and a settle leave it as it was", async () => {
    const { creatorId, id } = await confirmedFile({ kind: MediaKind.Audio });
    await store().finish({ id, attempt: 1, result: READY_AUDIO_RESULT, now: atOffset(1_000) });
    const ready = await storedRow(id);
    const later = atOffset(ONE_HOUR_MS);

    await store().finish({
      id,
      attempt: 1,
      result: { ...READY_AUDIO_RESULT, size: 9_999, durationMs: 1, variantsSize: 9_999 },
      now: atOffset(2_000),
    });
    const confirmed = await store().beginProcessing(creatorId, MediaKind.Audio, id, {
      isRetry: false,
      now: later,
      size: 5,
    });
    const retried = await store().beginProcessing(creatorId, MediaKind.Audio, id, { isRetry: true, now: later });
    await store().settle(creatorId, id, atOffset(UPLOAD_WINDOW_MS + SETTLE_MARGIN_MS + ONE_HOUR_MS));

    expect(confirmed).toStrictEqual({ fault: MediaFault.AlreadyProcessed });
    expect(retried).toStrictEqual({ fault: MediaFault.AlreadyProcessed });
    expect(await storedRow(id)).toStrictEqual(ready);
  });
});

// Spec 012 FR-009 (a ready narration file never takes the count over the quota) and spec 011 FR-008: the quota is
// checked again when a ready result is stored, under the lock on the creator, with the others' bytes of that moment;
// a file that no longer fits is rejected over-quota and keeps the size its confirm stored. An image counts its
// original, as its check does (its copies stay 011's known limit); a narration file its original and its copy.
describe("finish within the quota", () => {
  // A creator's file of the kind, confirmed at `NOW` with 1,000 bytes; then their ready image, by SQL, of `othersBytes`:
  // the others' bytes grew after the attempt began.
  async function confirmedBeside({ kind, othersBytes }: { kind: MediaKind; othersBytes: number }) {
    const creatorId = await newCreator();
    const { id } = await REQUEST_OF[kind](database(), { creatorId, now: NOW });
    await store().beginProcessing(creatorId, kind, id, { isRetry: false, now: NOW, size: 1_000 });
    const other = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: other.id, size: othersBytes, variantsSize: 0 });
    return { creatorId, id };
  }

  test("should store a ready narration result whose original and copy of 1,234 bytes take the count to exactly 200 MB", async () => {
    const { creatorId, id } = await confirmedBeside({ kind: MediaKind.Audio, othersBytes: QUOTA_BYTES - 2_468 });

    await store().finish({ id, attempt: 1, result: READY_AUDIO_RESULT_WITH_EXACT_COPY, now: atOffset(1_000) });

    expect((await storedRow(id)).status).toBe("ready");
    expect((await store().list(creatorId, MediaKind.Audio, atOffset(1_000))).usedBytes).toBe(QUOTA_BYTES);
  });

  test("should reject over-quota a ready narration result whose original and copy take the count one byte over 200 MB, keeping the confirmed size", async () => {
    const { creatorId, id } = await confirmedBeside({ kind: MediaKind.Audio, othersBytes: QUOTA_BYTES - 2_467 });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_AUDIO_RESULT_WITH_EXACT_COPY, now: atOffset(1_000) });

    expect(await storedRow(id)).toStrictEqual({ ...before, status: "failed", failure: "over-quota" });
    expect((await store().list(creatorId, MediaKind.Audio, atOffset(1_000))).usedBytes).toBe(
      QUOTA_BYTES - 2_467 + 1_000,
    );
  });

  test("should store a ready image result whose original of 1,234 bytes takes the count to exactly 200 MB, its copies counted after", async () => {
    const { creatorId, id } = await confirmedBeside({ kind: MediaKind.Image, othersBytes: QUOTA_BYTES - 1_234 });

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(1_000) });

    expect((await storedRow(id)).status).toBe("ready");
    expect((await store().list(creatorId, MediaKind.Image, atOffset(1_000))).usedBytes).toBe(QUOTA_BYTES + 700);
  });

  test("should reject over-quota a ready image result whose original takes the count one byte over 200 MB", async () => {
    const { id } = await confirmedBeside({ kind: MediaKind.Image, othersBytes: QUOTA_BYTES - 1_233 });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_RESULT, now: atOffset(1_000) });

    expect(await storedRow(id)).toStrictEqual({ ...before, status: "failed", failure: "over-quota" });
  });

  test("should store the failure of a result that is not ready as it is, even over the quota", async () => {
    const { id } = await confirmedBeside({ kind: MediaKind.Audio, othersBytes: QUOTA_BYTES });

    await store().finish({ id, attempt: 1, result: { failure: MediaFailure.TooLong }, now: atOffset(1_000) });

    expect((await storedRow(id)).failure).toBe("too-long");
  });

  test("should change nothing for an older attempt's ready result over the quota", async () => {
    const { id } = await confirmedBeside({ kind: MediaKind.Audio, othersBytes: QUOTA_BYTES });
    await markProcessing(database(), { id, startedAt: NOW, attempt: 2, size: 1_000 });
    const before = await storedRow(id);

    await store().finish({ id, attempt: 1, result: READY_AUDIO_RESULT, now: atOffset(1_000) });

    expect(await storedRow(id)).toStrictEqual(before);
  });

  test("should store one of three ready narration results finished at once that each fit alone but no two together, and reject the others over-quota", async () => {
    const creatorId = await newCreator();
    const other = await requestImage(database(), { creatorId, now: NOW });
    await markReady(database(), { id: other.id, size: QUOTA_BYTES - 4_000, variantsSize: 0 });
    // Each request needs room for 1,000 bytes and its copy beside the pending ones: 2,000, 1,000 and 0 bytes are left.
    const ids = [];
    for (let count = 0; count < 3; count += 1) ids.push((await requestAudio(database(), { creatorId, now: NOW })).id);
    await Promise.all(
      ids.map((id) =>
        store().beginProcessing(creatorId, MediaKind.Audio, id, { isRetry: false, now: NOW, size: 1_000 }),
      ),
    );
    const result = { ...READY_AUDIO_RESULT, size: 1_000, variantsSize: 1_000 };

    await Promise.all(ids.map((id) => store().finish({ id, attempt: 1, result, now: atOffset(1_000) })));
    const rows = await Promise.all(ids.map(storedRow));

    expect(sorted(rows.map((row) => `${row.status} ${row.failure}`))).toStrictEqual([
      "failed over-quota",
      "failed over-quota",
      "ready null",
    ]);
    expect((await store().list(creatorId, MediaKind.Audio, atOffset(1_000))).usedBytes).toBe(QUOTA_BYTES);
  });
});

describe("pendingOver and settle over both kinds", () => {
  test("should list the creator's pending images and narration files whose upload is over, and settle a narration file failed not-uploaded so it stops counting", async () => {
    const creatorId = await newCreator();
    const imageOver = await fileInState({ kind: MediaKind.Image, creatorId, state: "pending, its upload over" });
    const audioOver = await fileInState({ kind: MediaKind.Audio, creatorId, state: "pending, its upload over" });
    const audioNotYetOver = await fileInState({ kind: MediaKind.Audio, creatorId, state: "pending" });
    await setUploadExpiry(database(), audioNotYetOver, expiryOverBy(-1));
    const before = await storedRow(audioOver);

    const listed = await store().pendingOver(creatorId, NOW);
    await store().settle(creatorId, audioOver, NOW);

    expect(sorted(listed.map((file) => file.id))).toStrictEqual(sorted([imageOver, audioOver]));
    expect(await storedRow(audioOver)).toStrictEqual({ ...before, status: "failed", failure: "not-uploaded" });
    expect((await store().list(creatorId, MediaKind.Audio, NOW)).usedBytes).toBe(1_000 + 1_000);
  });
});

describe("the media_assets table", () => {
  // The statement that writes one row by SQL, all columns valid, and the row's id; each test below changes values. The
  // column `duration_ms` (spec 012) is written only when a length is given, so the image rows of 011 are written as
  // they were.
  const insertStatementOf = ({
    ownerId,
    id = randomUUID(),
    kind = "image",
    declaredType = "image/jpeg",
    declaredSize = 1_000,
    status = "pending",
    failure = null,
    attempt = 0,
    processingStartedAt = null,
    width = null,
    height = null,
    variants = null,
    durationMs,
  }: {
    ownerId: string;
    id?: string;
    kind?: string;
    declaredType?: string;
    declaredSize?: number;
    status?: string;
    failure?: string | null;
    attempt?: number;
    processingStartedAt?: string | null;
    width?: number | null;
    height?: number | null;
    variants?: string | null;
    durationMs?: number;
  }) => ({
    id,
    statement: `insert into media_assets (id, owner_id, kind, file_name, declared_type, declared_size, status, failure,
        attempt, processing_started_at, upload_expires_at, width, height, variants
        ${durationMs === undefined ? "" : ", duration_ms"})
      values ('${id}', '${ownerId}', '${kind}', 'By SQL', '${declaredType}', ${declaredSize}, '${status}',
        ${failure === null ? "null" : `'${failure}'`}, ${attempt},
        ${processingStartedAt === null ? "null" : `'${processingStartedAt}'`}, '2031-05-04T10:15:00Z',
        ${width ?? "null"}, ${height ?? "null"}, ${variants === null ? "null" : `'${variants}'::jsonb`}
        ${durationMs === undefined ? "" : `, ${durationMs}`})`,
  });

  const VARIANTS_JSON = JSON.stringify(READY_VARIANTS);
  const AUDIO_VARIANTS_JSON = JSON.stringify(READY_AUDIO_VARIANTS);

  // The values of a narration file's row waiting for its upload, and of a ready one with its length and its copy (spec
  // 012 T002: a length exactly on a ready audio file, never a width or a height on audio).
  const AUDIO = { kind: "audio", declaredType: "audio/mpeg" };
  const READY_AUDIO = { ...AUDIO, status: "ready", attempt: 1, variants: AUDIO_VARIANTS_JSON, durationMs: 54_988 };

  test.each([
    { name: "a pending row", values: {} },
    { name: "a declared size of exactly 20 MB", values: { declaredSize: TWENTY_MB } },
    { name: "a declared size of 1 byte", values: { declaredSize: 1 } },
    {
      name: "a processing row with its start",
      values: { status: "processing", attempt: 1, processingStartedAt: "2031-05-04T10:00:00Z" },
    },
    { name: "a ready row with its copies", values: { status: "ready", attempt: 1, variants: VARIANTS_JSON } },
    { name: "a failed row with its reason", values: { status: "failed", failure: "processing-failed", attempt: 1 } },
    { name: "the declared type image/webp", values: { declaredType: "image/webp" } },
  ])("should accept $name written by SQL", async ({ values }) => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId, ...values });

    await database().execute(statement);

    expect(await storedImageRowOf(database(), id)).toMatchObject({ ownerId, kind: "image" });
  });

  test.each([
    { name: "a ready row without copies", values: { status: "ready", attempt: 1 } },
    { name: "a processing row without its start", values: { status: "processing", attempt: 1 } },
    { name: "a pending row with copies", values: { variants: VARIANTS_JSON } },
    { name: "the status archived", values: { status: "archived" } },
    { name: "the status READY", values: { status: "READY", variants: VARIANTS_JSON } },
    { name: "a declared size one byte over 20 MB", values: { declaredSize: TWENTY_MB + 1 } },
    { name: "a declared size of 0", values: { declaredSize: 0 } },
    { name: "the failure lost", values: { status: "failed", failure: "lost", attempt: 1 } },
    { name: "the declared type image/gif", values: { declaredType: "image/gif" } },
    { name: "the declared type IMAGE/JPEG", values: { declaredType: "IMAGE/JPEG" } },
    { name: "the attempt -1", values: { attempt: -1 } },
    { name: "the kind video", values: { kind: "video" } },
    { name: "the kind AUDIO", values: { ...AUDIO, kind: "AUDIO" } },
    { name: "the declared type audio/wav", values: { ...AUDIO, declaredType: "audio/wav" } },
    {
      name: "a ready image with a length",
      values: { status: "ready", attempt: 1, variants: VARIANTS_JSON, durationMs: 1_000 },
    },
    { name: "a ready audio file without a length", values: { ...READY_AUDIO, durationMs: undefined } },
    { name: "a pending audio file with a length", values: { ...AUDIO, durationMs: 1_000 } },
    {
      name: "a processing audio file with a length",
      values: {
        ...AUDIO,
        status: "processing",
        attempt: 1,
        processingStartedAt: "2031-05-04T10:00:00Z",
        durationMs: 1_000,
      },
    },
    {
      name: "a failed audio file with a length",
      values: { ...AUDIO, status: "failed", failure: "too-long", attempt: 1, durationMs: 1_000 },
    },
    { name: "a ready audio file with a width", values: { ...READY_AUDIO, width: 3000 } },
    { name: "a ready audio file with a height", values: { ...READY_AUDIO, height: 2000 } },
    { name: "an audio file one byte over 20 MB", values: { ...AUDIO, declaredSize: TWENTY_MB + 1 } },
  ])("should refuse a row with $name written by SQL", async ({ values }) => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId, ...values });

    await expect(database().execute(statement)).rejects.toMatchObject({ cause: { code: CHECK_VIOLATION_CODE } });
    expect(await storedImageRowOf(database(), id)).toBeUndefined();
  });

  test.each([
    { name: "a pending audio file declared MP3", values: AUDIO },
    { name: "a pending audio file declared M4A", values: { ...AUDIO, declaredType: "audio/mp4" } },
    { name: "an audio file of exactly 20 MB", values: { ...AUDIO, declaredSize: TWENTY_MB } },
    {
      name: "a processing audio file with its start",
      values: { ...AUDIO, status: "processing", attempt: 1, processingStartedAt: "2031-05-04T10:00:00Z" },
    },
    { name: "an audio file failed too-long", values: { ...AUDIO, status: "failed", failure: "too-long", attempt: 1 } },
    {
      name: "an audio file failed processing-failed",
      values: { ...AUDIO, status: "failed", failure: "processing-failed", attempt: 1 },
    },
  ])("should accept $name written by SQL, with no length", async ({ values }) => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId, ...values });

    await database().execute(statement);

    expect(await storedImageRowOf(database(), id)).toMatchObject({ ownerId, kind: "audio", durationMs: null });
  });

  test("should accept a ready audio file written by SQL with its length and its audio copy", async () => {
    const ownerId = await newCreator();
    const { id, statement } = insertStatementOf({ ownerId, ...READY_AUDIO });

    await database().execute(statement);

    expect(await storedImageRowOf(database(), id)).toMatchObject({
      ownerId,
      kind: "audio",
      status: "ready",
      width: null,
      height: null,
      variants: JSON.parse(AUDIO_VARIANTS_JSON),
      durationMs: 54_988,
    });
  });

  test("should refuse a row whose owner has no creator record", async () => {
    // Tracked, so a row stored by mistake is removed after the test.
    const ownerId = keepCreatorId(randomUUID());
    const { id, statement } = insertStatementOf({ ownerId });

    await expect(database().execute(statement)).rejects.toMatchObject({
      cause: { code: FOREIGN_KEY_VIOLATION_CODE },
    });
    expect(await storedImageRowOf(database(), id)).toBeUndefined();
  });

  test("should be among the application tables that the lockdown tests check", async () => {
    expect(await listApplicationTables(database())).toContainEqual({ schema: "public", name: "media_assets" });
  });
});
