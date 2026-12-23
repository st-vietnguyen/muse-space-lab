import {
  type ImageType,
  type ImageVariant,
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
  isUploadOver,
  statusAt,
  type StoredMedia,
  usedBytesOf,
} from "@musespace/domain";
import { and, asc, desc, eq, gte, type SQL } from "drizzle-orm";

import type { Database } from "../database/database.js";
import { type Executor, foundRow } from "../database/rows.js";
import { mediaAssets, type StoredImageCopy, users } from "../database/schema.js";
import { MS_PER_SECOND } from "../time.js";
import type { ImageUploadBody } from "./media-schemas.js";

/** An image as the store answers it: each copy with its key in the public bucket, which the routes make an address. */
export type StoredMediaImage = Omit<MediaImage, "variants"> & {
  variants: Record<ImageVariant, StoredImageCopy> | null;
};

/** What an attempt ends with: the original rejected for a reason or failed, or ready with its size and copies. */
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

/** What a processing attempt needs, once it has begun. */
export type BegunProcessing = {
  attempt: number;
  declaredType: ImageType;
  originalKey: string;
  usedBytesOthers: number;
};

type MediaRow = typeof mediaAssets.$inferSelect;

/** Where the creator's original of the image is kept in the private bucket (plan "Storage"). */
export const originalKeyOf = (creatorId: string, id: string) => `${creatorId}/${id}`;

const storedImageOf = (row: MediaRow): StoredMedia => ({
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

const storedOrMissing = (row: MediaRow | undefined) => (row === undefined ? undefined : storedImageOf(row));

/** The image as the creator is told it at `now` (FR-006, FR-010); the table holds copies only for a ready image. */
const imageOf = (row: MediaRow, now: Date): StoredMediaImage => ({
  id: row.id,
  fileName: row.fileName,
  ...statusAt(storedImageOf(row), now),
  isSoft: row.isSoft,
  width: row.width,
  height: row.height,
  variants: row.variants,
  createdAt: row.createdAt.toISOString(),
});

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

const usedBytesOfRows = (rows: MediaRow[]) => usedBytesOf(rows.map(storedImageOf));

/**
 * The images of each creator (FR-006 to FR-011, FR-013); every function but `finish` takes the signed-in creator's id
 * first. The values come checked by the route schemas, the ids as UUIDs. Every time written or compared is the `now`
 * given, the server's clock, never the database's. An upload request and the start of processing lock the creator's
 * record, so the quota is counted by one of them at a time; the start of processing, a settle and a finish change a
 * row only in the state the rules allowed, so a late or replaced attempt and a ready image are never changed.
 */
export const mediaStore = (database: Database) => ({
  list: async (creatorId: string, now: Date) => {
    const rows = await rowsOfOwner(database, creatorId).orderBy(desc(mediaAssets.createdAt), asc(mediaAssets.id));
    return { images: rows.map((row) => imageOf(row, now)), usedBytes: usedBytesOfRows(rows) };
  },

  read: async (creatorId: string, id: string, now: Date) => {
    const [row] = await database.select().from(mediaAssets).where(eq(mediaAssets.id, id));
    const decision = decideMediaRead({ stored: storedOrMissing(row), creatorId, kind: MediaKind.Image });
    return "fault" in decision ? decision : imageOf(foundRow(row), now);
  },

  /** The creator's pending images whose upload can no longer land (FR-008). */
  pendingOver: async (creatorId: string, now: Date) => {
    const rows = await rowsOfOwner(database, creatorId);
    return rows.filter((row) => isUploadOver(storedImageOf(row), now)).map((row) => imageOf(row, now));
  },

  /** Marks the creator's pending image whose upload is over as never uploaded (FR-003, FR-008); else changes nothing. */
  settle: (creatorId: string, id: string, now: Date) =>
    database.transaction(async (transaction) => {
      const row = await lockedRow(transaction, and(eq(mediaAssets.id, id), eq(mediaAssets.ownerId, creatorId)));
      if (row === undefined || !isUploadOver(storedImageOf(row), now)) return;
      await transaction
        .update(mediaAssets)
        .set({ status: MediaStatus.Failed, failure: MediaFailure.NotUploaded })
        .where(eq(mediaAssets.id, id));
    }),

  requestUpload: (
    creatorId: string,
    request: ImageUploadBody,
    now: Date,
  ): Promise<StoredMediaImage | { fault: MediaFault }> =>
    database.transaction(async (transaction) => {
      await lockCreator(transaction, creatorId);
      const usedBytes = usedBytesOfRows(await rowsOfOwner(transaction, creatorId));
      const decision = decideUploadRequest({ kind: MediaKind.Image, request, usedBytes });
      if ("fault" in decision) return decision;
      const [created] = await transaction
        .insert(mediaAssets)
        .values({
          ownerId: creatorId,
          fileName: request.fileName,
          // `decideUploadRequest` lets only an `ImageType` through.
          declaredType: request.type as ImageType,
          declaredSize: request.size,
          uploadExpiresAt: new Date(now.getTime() + UPLOAD_EXPIRY_SECONDS * MS_PER_SECOND),
        })
        .returning();
      return imageOf(foundRow(created), now);
    }),

  /**
   * A confirm (with the original's real size, stored from now on) or a retry (keeping the stored size) begins the next
   * attempt from `now` (FR-007, FR-008); the quota used by the creator's other images comes with it.
   */
  beginProcessing: (
    creatorId: string,
    id: string,
    { isRetry, now, size }: { isRetry: boolean; now: Date; size?: number },
  ): Promise<BegunProcessing | { fault: MediaFault }> =>
    database.transaction(async (transaction) => {
      await lockCreator(transaction, creatorId);
      const row = await lockedRow(transaction, eq(mediaAssets.id, id));
      const decision = decideProcessing({
        stored: storedOrMissing(row),
        creatorId,
        kind: MediaKind.Image,
        now,
        isRetry,
      });
      if ("fault" in decision) return decision;
      const { attempt, declaredType } = foundRow(row);
      const others = (await rowsOfOwner(transaction, creatorId)).filter((other) => other.id !== id);
      await transaction
        .update(mediaAssets)
        .set({ status: MediaStatus.Processing, failure: null, attempt: attempt + 1, processingStartedAt: now, size })
        .where(eq(mediaAssets.id, id));
      return {
        attempt: attempt + 1,
        declaredType,
        originalKey: originalKeyOf(creatorId, id),
        usedBytesOthers: usedBytesOfRows(others),
      };
    }),

  /**
   * Stores the attempt's result only while it is the current attempt and within its 10 minutes at `now` (FR-006): a
   * late, replaced or repeated result changes nothing.
   */
  finish: async ({ id, attempt, result, now }: { id: string; attempt: number; result: FinishedImage; now: Date }) => {
    const changes =
      "failure" in result
        ? { status: MediaStatus.Failed, failure: result.failure }
        : { status: MediaStatus.Ready, ...result };
    await database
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
  },
});

export type MediaStore = ReturnType<typeof mediaStore>;
