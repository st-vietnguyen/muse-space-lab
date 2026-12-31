import {
  type AudioType,
  type AudioVariant,
  type ImageType,
  type ImageVariant,
  type MediaAudio,
  MediaFailure,
  type MediaFault,
  type MediaImage,
  MediaKind,
  MediaStatus,
  PROCESSING_TIMEOUT_MS,
  UPLOAD_EXPIRY_SECONDS,
} from "@musespace/contracts";
import {
  decideMediaRead,
  decideProcessing,
  decideUploadRequest,
  isOverQuota,
  isUploadOver,
  statusAt,
  type StoredMedia,
  usedBytesOf,
} from "@musespace/domain";
import { and, asc, desc, eq, gte, type SQL } from "drizzle-orm";

import type { Database } from "../database/database.js";
import { type Executor, foundRow } from "../database/rows.js";
import { mediaAssets, type StoredAudioCopy, type StoredImageCopy, users } from "../database/schema.js";
import { MS_PER_SECOND } from "../time.js";
import type { MediaUploadRequest } from "./media-schemas.js";

/** An image as the store answers it: each copy with its key in the public bucket, which the routes make an address. */
export type StoredMediaImage = Omit<MediaImage, "variants"> & {
  variants: Record<ImageVariant, StoredImageCopy> | null;
};

/** A narration file as the store answers it: its copy with its key in the public bucket (spec 012 FR-011). */
export type StoredMediaAudio = Omit<MediaAudio, "variants"> & {
  variants: Record<AudioVariant, StoredAudioCopy> | null;
};

/** A file of each kind as the store answers it. */
export type StoredFileOf = { [MediaKind.Image]: StoredMediaImage; [MediaKind.Audio]: StoredMediaAudio };

/** The creator's files of one kind, under the name the API gives them, with the storage used by every kind (FR-011). */
export type StoredLibraryOf = {
  [MediaKind.Image]: { images: StoredMediaImage[]; usedBytes: number };
  [MediaKind.Audio]: { audio: StoredMediaAudio[]; usedBytes: number };
};

/** The types a file of each kind may be declared as. */
type DeclaredTypeOf = { [MediaKind.Image]: ImageType; [MediaKind.Audio]: AudioType };

/** What an image's attempt ends with: the original rejected for a reason or failed, or ready with its size and copies. */
export type FinishedImage =
  | { failure: MediaFailure }
  | {
      size: number;
      width: number;
      height: number;
      isSoft: boolean;
      variants: Record<ImageVariant, StoredImageCopy>;
      variantsSize: number;
    };

/** What a narration file's attempt ends with: rejected or failed, or ready with its size, length and copy (spec 012). */
export type FinishedAudio =
  | { failure: MediaFailure }
  | {
      size: number;
      durationMs: number;
      variants: Record<AudioVariant, StoredAudioCopy>;
      variantsSize: number;
    };

export type FinishedOf = { [MediaKind.Image]: FinishedImage; [MediaKind.Audio]: FinishedAudio };

/** What a processing attempt of a file of the kind needs, once it has begun. */
export type BegunProcessing<Kind extends MediaKind = MediaKind> = {
  attempt: number;
  declaredType: DeclaredTypeOf[Kind];
  originalKey: string;
  usedBytesOthers: number;
};

/**
 * The media store as the routes of one kind use it: every file it answers is of that kind. `mediaStore` answers each
 * call with files of the kind asked for; `MediaStore` is the store over every kind.
 */
export type MediaStoreOf<Kind extends MediaKind> = {
  list(creatorId: string, kind: Kind, now: Date): Promise<StoredLibraryOf[Kind]>;
  read(creatorId: string, kind: Kind, id: string, now: Date): Promise<StoredFileOf[Kind] | { fault: MediaFault }>;
  pendingOver(creatorId: string, now: Date): Promise<StoredFileOf[MediaKind][]>;
  settle(creatorId: string, id: string, now: Date): Promise<void>;
  requestUpload(
    creatorId: string,
    request: MediaUploadRequest<Kind>,
    now: Date,
  ): Promise<StoredFileOf[Kind] | { fault: MediaFault }>;
  beginProcessing(
    creatorId: string,
    kind: Kind,
    id: string,
    options: { isRetry: boolean; now: Date; size?: number },
  ): Promise<BegunProcessing<Kind> | { fault: MediaFault }>;
  finish(finished: { id: string; attempt: number; result: FinishedOf[Kind]; now: Date }): Promise<void>;
};

export type MediaStore = MediaStoreOf<MediaKind>;

type MediaRow = typeof mediaAssets.$inferSelect;

/** Where the creator's original of the file is kept in the private bucket (plan "Storage"). */
export const originalKeyOf = (creatorId: string, id: string) => `${creatorId}/${id}`;

const storedMediaOf = (row: MediaRow): StoredMedia => ({
  kind: row.kind,
  ownerId: row.ownerId,
  status: row.status,
  failure: row.failure,
  declaredSize: row.declaredSize,
  size: row.size,
  variantsSize: row.variantsSize,
  processingStartedAt: row.processingStartedAt,
  uploadExpiresAt: row.uploadExpiresAt,
});

const storedOrMissing = (row: MediaRow | undefined) => (row === undefined ? undefined : storedMediaOf(row));

/** What every kind's file shares as the creator is told it at `now` (FR-006, FR-010). */
const fileOf = (row: MediaRow, now: Date) => ({
  id: row.id,
  fileName: row.fileName,
  ...statusAt(storedMediaOf(row), now),
  createdAt: row.createdAt.toISOString(),
});

// How a row of each kind is read. A row holds its own kind's declared type and copies: an upload request lets only the
// kind's types through, and an attempt finishes with the kind's copies; the table holds copies and a length only for a
// ready file.
type KindRows<Kind extends MediaKind> = {
  storedFileOf: (row: MediaRow, now: Date) => StoredFileOf[Kind];
  libraryOf: (files: StoredFileOf[Kind][], usedBytes: number) => StoredLibraryOf[Kind];
  declaredTypeOf: (row: MediaRow) => DeclaredTypeOf[Kind];
};

const KIND_ROWS: { [Kind in MediaKind]: KindRows<Kind> } = {
  [MediaKind.Image]: {
    storedFileOf: (row, now) => ({
      ...fileOf(row, now),
      isSoft: row.isSoft,
      width: row.width,
      height: row.height,
      variants: row.variants as Record<ImageVariant, StoredImageCopy> | null,
    }),
    libraryOf: (images, usedBytes) => ({ images, usedBytes }),
    declaredTypeOf: (row) => row.declaredType as ImageType,
  },
  [MediaKind.Audio]: {
    storedFileOf: (row, now) => ({
      ...fileOf(row, now),
      durationMs: row.durationMs,
      variants: row.variants as Record<AudioVariant, StoredAudioCopy> | null,
    }),
    libraryOf: (audio, usedBytes) => ({ audio, usedBytes }),
    declaredTypeOf: (row) => row.declaredType as AudioType,
  },
};

const rowsOfOwner = (executor: Executor, creatorId: string) =>
  executor.select().from(mediaAssets).where(eq(mediaAssets.ownerId, creatorId));

/** The one row that matches, locked until the transaction ends. */
const lockedRow = async (executor: Executor, condition: SQL | undefined) => {
  const [row] = await executor.select().from(mediaAssets).where(condition).for("update");
  return row;
};

/** Locks the creator's record until the transaction ends, so their quota is counted by one request at a time (FR-009). */
const lockCreator = (executor: Executor, creatorId: string) =>
  executor.select({ id: users.id }).from(users).where(eq(users.id, creatorId)).for("update");

const usedBytesOfRows = (rows: MediaRow[]) => usedBytesOf(rows.map(storedMediaOf));

/**
 * The images and narration files of each creator (FR-006 to FR-011, FR-013; spec 012 FR-009 to FR-014); every function
 * but `finish` takes the signed-in creator's id first, and a read, a list or the start of processing the kind asked
 * for: a file of the other kind is not found. The quota counts every kind. The values come checked by the route
 * schemas, the ids as UUIDs. Every time written or compared is the `now` given, the server's clock, never the
 * database's. An upload request, the start of processing and a finish lock the creator's record, so the quota is counted
 * by one of them at a time; the start of processing, a settle and a finish change a row only in the state the rules
 * allowed, so a late or replaced attempt and a ready file are never changed.
 */
export const mediaStore = (database: Database) =>
  ({
    list: async <Kind extends MediaKind>(creatorId: string, kind: Kind, now: Date) => {
      const rows = await rowsOfOwner(database, creatorId).orderBy(desc(mediaAssets.createdAt), asc(mediaAssets.id));
      const { storedFileOf, libraryOf } = KIND_ROWS[kind];
      const files = rows.filter((row) => row.kind === kind).map((row) => storedFileOf(row, now));
      return libraryOf(files, usedBytesOfRows(rows));
    },

    read: async <Kind extends MediaKind>(creatorId: string, kind: Kind, id: string, now: Date) => {
      const [row] = await database.select().from(mediaAssets).where(eq(mediaAssets.id, id));
      const decision = decideMediaRead({ stored: storedOrMissing(row), creatorId, kind });
      return "fault" in decision ? decision : KIND_ROWS[kind].storedFileOf(foundRow(row), now);
    },

    /** The creator's pending files of every kind whose upload can no longer land (FR-008). */
    pendingOver: async (creatorId: string, now: Date) => {
      const rows = await rowsOfOwner(database, creatorId);
      return rows
        .filter((row) => isUploadOver(storedMediaOf(row), now))
        .map((row) => KIND_ROWS[row.kind].storedFileOf(row, now));
    },

    /** Marks the creator's pending file whose upload is over as never uploaded (FR-003, FR-008); else changes nothing. */
    settle: (creatorId: string, id: string, now: Date) =>
      database.transaction(async (transaction) => {
        const row = await lockedRow(transaction, and(eq(mediaAssets.id, id), eq(mediaAssets.ownerId, creatorId)));
        if (row === undefined || !isUploadOver(storedMediaOf(row), now)) return;
        await transaction
          .update(mediaAssets)
          .set({ status: MediaStatus.Failed, failure: MediaFailure.NotUploaded })
          .where(eq(mediaAssets.id, id));
      }),

    requestUpload: <Kind extends MediaKind>(
      creatorId: string,
      { kind, ...request }: MediaUploadRequest<Kind>,
      now: Date,
    ): Promise<StoredFileOf[Kind] | { fault: MediaFault }> =>
      database.transaction(async (transaction) => {
        await lockCreator(transaction, creatorId);
        const usedBytes = usedBytesOfRows(await rowsOfOwner(transaction, creatorId));
        const decision = decideUploadRequest({ kind, request, usedBytes });
        if ("fault" in decision) return decision;
        const [created] = await transaction
          .insert(mediaAssets)
          .values({
            ownerId: creatorId,
            kind,
            fileName: request.fileName,
            // `decideUploadRequest` lets only a type of the kind through.
            declaredType: request.type as DeclaredTypeOf[Kind],
            declaredSize: request.size,
            uploadExpiresAt: new Date(now.getTime() + UPLOAD_EXPIRY_SECONDS * MS_PER_SECOND),
          })
          .returning();
        return KIND_ROWS[kind].storedFileOf(foundRow(created), now);
      }),

    /**
     * A confirm (with the original's real size, stored from now on) or a retry (keeping the stored size) begins the
     * next attempt from `now` (FR-007, FR-008); the quota used by the creator's other files of every kind comes with
     * it.
     */
    beginProcessing: <Kind extends MediaKind>(
      creatorId: string,
      kind: Kind,
      id: string,
      { isRetry, now, size }: { isRetry: boolean; now: Date; size?: number },
    ): Promise<BegunProcessing<Kind> | { fault: MediaFault }> =>
      database.transaction(async (transaction) => {
        await lockCreator(transaction, creatorId);
        const row = await lockedRow(transaction, eq(mediaAssets.id, id));
        const decision = decideProcessing({ stored: storedOrMissing(row), creatorId, kind, now, isRetry });
        if ("fault" in decision) return decision;
        const found = foundRow(row);
        const attempt = found.attempt + 1;
        const others = (await rowsOfOwner(transaction, creatorId)).filter((other) => other.id !== id);
        await transaction
          .update(mediaAssets)
          .set({ status: MediaStatus.Processing, failure: null, attempt, processingStartedAt: now, size })
          .where(eq(mediaAssets.id, id));
        return {
          attempt,
          declaredType: KIND_ROWS[kind].declaredTypeOf(found),
          originalKey: originalKeyOf(creatorId, id),
          usedBytesOthers: usedBytesOfRows(others),
        };
      }),

    /**
     * Stores the attempt's result only while it is the current attempt and within its 10 minutes at `now` (FR-006): a
     * late, replaced or repeated result changes nothing. A narration file's result stores its length too. A ready
     * result is counted again under the lock on the creator, beside their other files as they are now: the attempt's
     * check counted them when it began, and attempts confirmed at once each counted the others as waiting, so one that
     * no longer fits is rejected over-quota (FR-008; spec 012 FR-009).
     */
    finish: ({ id, attempt, result, now }: { id: string; attempt: number; result: FinishedOf[MediaKind]; now: Date }) =>
      database.transaction(async (transaction) => {
        // The attempt began on this file, and no file is ever deleted.
        const [begun] = await transaction.select().from(mediaAssets).where(eq(mediaAssets.id, id));
        const file = foundRow(begun);
        await lockCreator(transaction, file.ownerId);
        const others = (await rowsOfOwner(transaction, file.ownerId)).filter((other) => other.id !== id);
        const counted: FinishedOf[MediaKind] =
          "failure" in result ||
          !isOverQuota({ kind: file.kind, size: result.size, usedBytesOthers: usedBytesOfRows(others) })
            ? result
            : { failure: MediaFailure.OverQuota };
        const changes =
          "failure" in counted
            ? { status: MediaStatus.Failed, failure: counted.failure }
            : { status: MediaStatus.Ready, ...counted };
        await transaction
          .update(mediaAssets)
          .set(changes)
          .where(
            and(
              eq(mediaAssets.id, id),
              eq(mediaAssets.attempt, attempt),
              eq(mediaAssets.status, MediaStatus.Processing),
              gte(mediaAssets.processingStartedAt, new Date(now.getTime() - PROCESSING_TIMEOUT_MS)),
            ),
          );
      }),
  }) satisfies MediaStore;
