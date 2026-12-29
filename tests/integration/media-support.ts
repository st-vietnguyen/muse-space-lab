import { afterEach, expect } from "vitest";

import type { Database } from "../../apps/api/src/database/database.js";
import { type MediaStore, mediaStore } from "../../apps/api/src/media/media.js";
import {
  AudioType,
  type AudioUploadRequest,
  AudioVariant,
  ImageType,
  type ImageUploadRequest,
  ImageVariant,
  type MediaFailure,
  MediaKind,
  MediaStatus,
} from "../../packages/contracts/src/index.js";
import type { LocalSupabase } from "../../scripts/local-supabase.js";
import type { runTsx } from "../support/processes.js";
import { trackedUserIds } from "./auth-support.js";
import { type DatabaseConnection, useCreators, utcTime } from "./exhibition-support.js";

// Spec 011, spec 012: creators with images and narration files on the local database, files made through the media
// store, what a test sets or reads by SQL (a state, a start time, an expiry), and the removal of a test's files after it. SQL goes through the
// server's database module (`tests/` may not import `postgres` or `drizzle-orm`: rule `db-only-api`).

/** A copy of a ready image as the table stores it: its key in the public bucket and its size. */
export type StoredCopy = { key: string; width: number; height: number };

/** A `media_assets` row as stored, read by SQL; the times in UTC with microseconds, so two of them compare as text. */
export type StoredImageRow = {
  id: string;
  ownerId: string;
  kind: string;
  fileName: string;
  declaredType: string;
  declaredSize: number;
  size: number | null;
  status: string;
  failure: string | null;
  attempt: number;
  processingStartedAt: string | null;
  uploadExpiresAt: string;
  width: number | null;
  height: number | null;
  isSoft: boolean;
  variants: unknown;
  variantsSize: number;
  durationMs: number | null;
  createdAt: string;
};

export const NEW_IMAGE = { fileName: "harbour.jpg", type: ImageType.Jpeg, size: 1_000 } satisfies ImageUploadRequest;

/** The copies of a 3000 × 2000 image, as a finished attempt stores them. */
export const READY_VARIANTS = {
  [ImageVariant.Thumb]: { key: "images/3b1f0c52-8d0e-4a57-9a3c-1f6e2d4b7a90/thumb.webp", width: 400, height: 267 },
  [ImageVariant.Gallery]: {
    key: "images/3b1f0c52-8d0e-4a57-9a3c-1f6e2d4b7a90/gallery.webp",
    width: 2048,
    height: 1365,
  },
  [ImageVariant.Story]: { key: "images/3b1f0c52-8d0e-4a57-9a3c-1f6e2d4b7a90/story.webp", width: 3000, height: 2000 },
} satisfies Record<ImageVariant, StoredCopy>;

export const READY_WIDTH = 3000;
export const READY_HEIGHT = 2000;

export const NEW_AUDIO = { fileName: "narration.mp3", type: AudioType.Mpeg, size: 1_000 } satisfies AudioUploadRequest;

/** The public copy of a ready narration file, as a finished attempt stores it: its key in the public bucket. */
export const READY_AUDIO_VARIANTS = {
  [AudioVariant.Audio]: { key: "audio/7c2e9a14-3b5d-4f6a-8e1c-2d4b6a8c0e1f/audio.mp3" },
} satisfies Record<AudioVariant, { key: string }>;

/** The length of a ready narration file as `markAudioReady` stores it, in whole milliseconds. */
export const READY_DURATION_MS = 54_988;

/** A time given to the store as `storedImageRowOf` reads it back: written from a JavaScript date, to the millisecond. */
export const storedTimeOf = (time: Date) => `${time.toISOString().slice(0, -1)}000Z`;

const sqlTimeOf = (time: Date | null) => (time === null ? "null" : `'${time.toISOString()}'`);

const sqlNumberOf = (value: number | null) => (value === null ? "null" : String(value));

// The creators of the tests of one file, as `useCreators` gives them; after each test, the images of every creator id
// either function gave are removed first, before `useCreators` removes the creator records (an image's `owner_id`
// refers to one). Vitest runs the `afterEach` hooks of a file in the reverse order of their registration.
export function useMediaCreators(connection: DatabaseConnection) {
  const { keepCreatorId, newCreator } = useCreators(connection);
  const { keepUserId, takeUsedUserIds } = trackedUserIds();
  afterEach(async () => {
    await Promise.all(
      takeUsedUserIds().map((id) => connection.database.execute(`delete from media_assets where owner_id = '${id}'`)),
    );
  });
  return {
    keepCreatorId: (id: string) => keepCreatorId(keepUserId(id)),
    newCreator: async () => keepUserId(await newCreator()),
  };
}

// A pending file of the creator made through the store at `now`; a refused request fails the test.
async function requestFile(
  database: Database,
  { creatorId, now, request }: { creatorId: string; now: Date; request: Parameters<MediaStore["requestUpload"]>[1] },
) {
  const answer = await mediaStore(database).requestUpload(creatorId, request, now);
  if ("fault" in answer) throw new Error(`The upload request was refused: ${answer.fault}`);
  return answer;
}

/** A pending image of the creator made through the store at `now`: `NEW_IMAGE` with the values given. */
export const requestImage = (
  database: Database,
  { creatorId, now, ...request }: { creatorId: string; now: Date } & Partial<ImageUploadRequest>,
) => requestFile(database, { creatorId, now, request: { kind: MediaKind.Image, ...NEW_IMAGE, ...request } });

/** A pending narration file of the creator made through the store at `now`: `NEW_AUDIO` with the values given. */
export const requestAudio = (
  database: Database,
  { creatorId, now, ...request }: { creatorId: string; now: Date } & Partial<AudioUploadRequest>,
) => requestFile(database, { creatorId, now, request: { kind: MediaKind.Audio, ...NEW_AUDIO, ...request } });

/** Sets the image processing by SQL: started at `startedAt`, in the attempt given, with the real size given. */
export const markProcessing = (
  database: Database,
  { id, startedAt, attempt = 1, size = null }: { id: string; startedAt: Date; attempt?: number; size?: number | null },
) =>
  database.execute(
    `update media_assets set status = '${MediaStatus.Processing}', failure = null, attempt = ${attempt},
       processing_started_at = ${sqlTimeOf(startedAt)}, size = ${sqlNumberOf(size)}
     where id = '${id}'`,
  );

/** Sets the image ready by SQL: a 3000 × 2000 original of `size` bytes with the copies of `READY_VARIANTS`. */
export const markReady = (
  database: Database,
  { id, size, variantsSize, attempt = 1 }: { id: string; size: number; variantsSize: number; attempt?: number },
) =>
  database.execute(
    `update media_assets set status = '${MediaStatus.Ready}', failure = null, attempt = ${attempt}, size = ${size},
       width = ${READY_WIDTH}, height = ${READY_HEIGHT}, is_soft = false,
       variants = '${JSON.stringify(READY_VARIANTS)}'::jsonb, variants_size = ${variantsSize}
     where id = '${id}'`,
  );

/** Sets the narration file ready by SQL: an original of `size` bytes, its copy and the length `READY_DURATION_MS`. */
export const markAudioReady = (
  database: Database,
  { id, size, variantsSize }: { id: string; size: number; variantsSize: number },
) =>
  database.execute(
    `update media_assets set status = '${MediaStatus.Ready}', failure = null, attempt = 1, size = ${size},
       variants = '${JSON.stringify(READY_AUDIO_VARIANTS)}'::jsonb, variants_size = ${variantsSize},
       duration_ms = ${READY_DURATION_MS}
     where id = '${id}'`,
  );

/** Sets the image failed by SQL for the reason given, with the real size given (none for an upload that never came). */
export const markFailed = (
  database: Database,
  {
    id,
    failure,
    size = null,
    attempt = 1,
  }: { id: string; failure: MediaFailure; size?: number | null; attempt?: number },
) =>
  database.execute(
    `update media_assets set status = '${MediaStatus.Failed}', failure = '${failure}', attempt = ${attempt},
       size = ${sqlNumberOf(size)}
     where id = '${id}'`,
  );

/** Sets when the image's upload address expires, by SQL. */
export const setUploadExpiry = (database: Database, id: string, expiresAt: Date) =>
  database.execute(`update media_assets set upload_expires_at = ${sqlTimeOf(expiresAt)} where id = '${id}'`);

/** The image row with the id as stored, or `undefined`. */
export async function storedImageRowOf(database: Database, id: string): Promise<StoredImageRow | undefined> {
  const rows = await database.execute(
    `select id::text as id, owner_id::text as owner_id, kind, file_name, declared_type, declared_size, size, status,
       failure, attempt, ${utcTime("processing_started_at")} as processing_started_at,
       ${utcTime("upload_expires_at")} as upload_expires_at, width, height, is_soft, variants::text as variants,
       variants_size, duration_ms, ${utcTime("created_at")} as created_at
     from media_assets where id = '${id}'`,
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  const variants: unknown = row.variants === null ? null : JSON.parse(String(row.variants));
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    kind: String(row.kind),
    fileName: String(row.file_name),
    declaredType: String(row.declared_type),
    declaredSize: Number(row.declared_size),
    size: row.size === null ? null : Number(row.size),
    status: String(row.status),
    failure: row.failure === null ? null : String(row.failure),
    attempt: Number(row.attempt),
    processingStartedAt: row.processing_started_at === null ? null : String(row.processing_started_at),
    uploadExpiresAt: String(row.upload_expires_at),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    isSoft: row.is_soft === true,
    variants,
    variantsSize: Number(row.variants_size),
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    createdAt: String(row.created_at),
  };
}

/** Removes the files of the keys from a bucket, through the storage's own API as the service role: MediaStorage removes nothing. */
export const removeStoredFiles = (
  { apiUrl, serviceRoleKey }: Pick<LocalSupabase, "apiUrl" | "serviceRoleKey">,
  { bucket, keys }: { bucket: string; keys: string[] },
) =>
  fetch(`${apiUrl}/storage/v1/object/${bucket}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey, "content-type": "application/json" },
    body: JSON.stringify({ prefixes: keys }),
  });

// The memory measurements of the largest uploads (spec 011 T003, spec 012 T006): a child process processes one file
// and prints one JSON line with its peak memory and its time.

export const BYTES_PER_MB = 1024 * 1024;

/** The highest resident memory processing one upload may reach (spec 011 OQ-11, spec 012 FR-008, HLD §9.2). */
export const PEAK_LIMIT_BYTES = 350 * BYTES_PER_MB;

export const inMegabytes = (bytes: number) => `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;

/** The line a measuring child printed, once it ended by itself with exit code 0 and nothing on stderr. */
export const measurementOf = <Measurement>({
  exitCode,
  hasTimedOut,
  stderr,
  stdout,
}: Awaited<ReturnType<typeof runTsx>>) => {
  expect({ exitCode, hasTimedOut, stderr }).toEqual({ exitCode: 0, hasTimedOut: false, stderr: "" });
  return JSON.parse(stdout) as Measurement;
};
