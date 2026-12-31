import { randomUUID } from "node:crypto";

import {
  type AudioLibrary,
  AudioType,
  type AudioUpload,
  AudioVariant,
  type ImageCopy,
  type ImageLibrary,
  ImageType,
  type ImageUpload,
  ImageVariant,
  MEDIA_FAULT_STATUS_CODES,
  type MediaAudio,
  MediaFailure,
  MediaFault,
  type MediaImage,
  MediaKind,
  type MediaRefused,
  MediaStatus,
  PROCESSING_TIMEOUT_MS,
  STORAGE_QUOTA_BYTES,
} from "@musespace/contracts";
import type { FastifyInstance, FastifyReply } from "fastify";

import { creatorIdOf } from "../creators/signed-in.js";
import { CREATED_STATUS_CODE } from "../http-status.js";
import { type IdPath, pathIdOf } from "../path-id.js";
import { sendRefusal } from "../refusal.js";
import {
  type BegunProcessing,
  type FinishedOf,
  type MediaStore,
  type MediaStoreOf,
  originalKeyOf,
  type StoredFileOf,
  type StoredLibraryOf,
} from "./media.js";
import { mediaUploadRequestSchema } from "./media-schemas.js";
import type { OneAtATime } from "./one-at-a-time.js";
import { processAudio } from "./process-audio.js";
import { processImage } from "./process-image.js";
import type { MediaStorage } from "./storage.js";
import type { TimeLeft } from "./time-left.js";

/** What the media routes work with: the store, the storage, the queue that processes one file at a time, the clock. */
export type MediaOptions = { store: MediaStore; storage: MediaStorage; queue: OneAtATime; now: () => Date };

/** A file of each kind as the API answers it. */
type AnsweredFileOf = { [MediaKind.Image]: MediaImage; [MediaKind.Audio]: MediaAudio };

/** The creator's files of each kind as the API answers them. */
type LibraryOf = { [MediaKind.Image]: ImageLibrary; [MediaKind.Audio]: AudioLibrary };

/** The answer to an accepted upload request of each kind. */
type UploadOf = { [MediaKind.Image]: ImageUpload; [MediaKind.Audio]: AudioUpload };

type UploadAddress = ImageUpload["upload"];

/** What an attempt of any kind has once it read the original, within its deadline. */
type Attempt<Kind extends MediaKind> = {
  original: Buffer;
  begun: BegunProcessing<Kind>;
  timeLeftMs: TimeLeft;
  storage: MediaStorage;
  abortSignal: AbortSignal;
};

/** What differs between the routes of each kind; the confirm, retry, settling, deadline and queue are shared. */
type KindRoutes<Kind extends MediaKind> = {
  path: string;
  /** The stored file with its copies' keys made public addresses; a file that is not ready has none (FR-012, FR-013). */
  answeredOf: (file: StoredFileOf[Kind], publicUrlOf: (key: string) => string) => AnsweredFileOf[Kind];
  libraryOf: (
    library: StoredLibraryOf[Kind],
    answeredFileOf: (file: StoredFileOf[Kind]) => AnsweredFileOf[Kind],
  ) => LibraryOf[Kind];
  uploadOf: (file: AnsweredFileOf[Kind], upload: UploadAddress) => UploadOf[Kind];
  /** The original checked and its copies written, each storage call bound to the attempt's deadline (FR-003, FR-004). */
  finishedOf: (attempt: Attempt<Kind>) => Promise<FinishedOf[Kind]>;
};

const PROCESSING_FAILED = { failure: MediaFailure.ProcessingFailed };

/** The extension of an audio copy, from its real type (plan "Storage"). */
const AUDIO_EXTENSIONS = {
  [AudioType.Mpeg]: "mp3",
  [AudioType.Mp4]: "m4a",
} as const satisfies Record<AudioType, string>;

/** A media fault, with its status and its code alone. */
const sendMediaFault = (reply: FastifyReply, fault: MediaFault) =>
  sendRefusal(reply, MEDIA_FAULT_STATUS_CODES, { error: fault } satisfies MediaRefused);

/** A value for each copy of an image, in one record typed by the variants. */
const byVariant = <Value>(valueOf: (variant: ImageVariant) => Value): Record<ImageVariant, Value> => ({
  [ImageVariant.Thumb]: valueOf(ImageVariant.Thumb),
  [ImageVariant.Gallery]: valueOf(ImageVariant.Gallery),
  [ImageVariant.Story]: valueOf(ImageVariant.Story),
});

const KIND_ROUTES: { [Kind in MediaKind]: KindRoutes<Kind> } = {
  [MediaKind.Image]: {
    path: "/media/images",
    answeredOf: ({ variants, ...image }, publicUrlOf) => ({
      ...image,
      variants:
        variants === null
          ? null
          : byVariant((variant): ImageCopy => {
              const { key, width, height } = variants[variant];
              return { url: publicUrlOf(key), width, height };
            }),
    }),
    libraryOf: ({ images, usedBytes }, answeredFileOf) => ({
      images: images.map(answeredFileOf),
      usedBytes,
      quotaBytes: STORAGE_QUOTA_BYTES,
    }),
    uploadOf: (image, upload) => ({ image, upload }),
    // Three WebP copies under a new folder for every attempt, so a failed attempt's copies are never shown (FR-004).
    finishedOf: async ({ original, begun: { declaredType, usedBytesOthers }, timeLeftMs, storage, abortSignal }) => {
      const processed = await processImage({ original, declaredType, usedBytesOthers, timeLeftMs });
      if ("failure" in processed) return processed;
      const { width, height, isSoft, copies } = processed;
      const folder = `images/${randomUUID()}`;
      const keys = byVariant((variant) => `${folder}/${variant}.webp`);
      await Promise.all(
        Object.values(ImageVariant).map((variant) =>
          storage.writeCopy({ key: keys[variant], body: copies[variant].body, type: ImageType.Webp, abortSignal }),
        ),
      );
      return {
        size: original.length,
        width,
        height,
        isSoft,
        variants: byVariant((variant) => ({
          key: keys[variant],
          width: copies[variant].width,
          height: copies[variant].height,
        })),
        variantsSize: Object.values(copies).reduce((total, copy) => total + copy.body.length, 0),
      };
    },
  },
  [MediaKind.Audio]: {
    path: "/media/audio",
    answeredOf: ({ variants, ...audio }, publicUrlOf) => ({
      ...audio,
      variants:
        variants === null ? null : { [AudioVariant.Audio]: { url: publicUrlOf(variants[AudioVariant.Audio].key) } },
    }),
    libraryOf: ({ audio, usedBytes }, answeredFileOf) => ({
      audio: audio.map(answeredFileOf),
      usedBytes,
      quotaBytes: STORAGE_QUOTA_BYTES,
    }),
    uploadOf: (audio, upload) => ({ audio, upload }),
    // One copy, the original's own bytes, under a new folder for every attempt (spec 012 FR-004). A file that passed
    // its checks is of its declared type: its real type.
    finishedOf: async ({ original, begun: { declaredType, usedBytesOthers }, timeLeftMs, storage, abortSignal }) => {
      const processed = await processAudio({ original, declaredType, usedBytesOthers, timeLeftMs });
      if ("failure" in processed) return processed;
      const key = `audio/${randomUUID()}/audio.${AUDIO_EXTENSIONS[declaredType]}`;
      await storage.writeCopy({ key, body: original, type: declaredType, abortSignal });
      return {
        size: original.length,
        durationMs: processed.durationMs,
        variants: { [AudioVariant.Audio]: { key } },
        variantsSize: original.length,
      };
    },
  },
};

/**
 * The image and narration routes of the signed-in creator (spec 011 FR-001 to FR-014; spec 012 FR-001 to FR-017), one
 * set per kind under its path, registered behind the sign-in hook. A body the schema refuses is answered invalid and
 * never reaches the store; the route gives the store its own kind; a fault is its status and code alone. Every time the
 * store and the rules compare is the clock's. A confirm or a retry of either kind is processed in its turn of the one
 * queue, within one deadline: 10 minutes after processing began, the wait included (FR-006, FR-014; spec 012 FR-015).
 */
export const mediaRoutes =
  ({ store, storage, queue, now }: MediaOptions) =>
  async (server: FastifyInstance) => {
    // The creator's files of every kind whose upload can no longer land and that have no stored original are failed
    // never uploaded, so they stop counting (FR-008); one with an original stays waiting.
    const settleUploadsOver = async (creatorId: string, at: Date) => {
      const over = await store.pendingOver(creatorId, at);
      await Promise.all(
        over.map(async ({ id }) => {
          if ((await storage.sizeOf(originalKeyOf(creatorId, id))) === undefined) await store.settle(creatorId, id, at);
        }),
      );
    };

    // The attempt's result: with no time left, failed at once without reading the original; else the original read
    // and handed to the kind's processing, every storage call and step bound to the deadline (FR-003 to FR-006).
    const attemptResultOf = async <Kind extends MediaKind>({
      kind,
      begun,
      deadline,
    }: {
      kind: Kind;
      begun: BegunProcessing<Kind>;
      deadline: number;
    }): Promise<FinishedOf[MediaKind]> => {
      const timeLeftMs = () => deadline - now().getTime();
      const left = timeLeftMs();
      if (left <= 0) return PROCESSING_FAILED;
      const abortSignal = AbortSignal.timeout(left);
      const original = await storage.readOriginal(begun.originalKey, { abortSignal });
      return KIND_ROUTES[kind].finishedOf({ original, begun, timeLeftMs, storage, abortSignal });
    };

    const kindRoutes = <Kind extends MediaKind>(kind: Kind) => {
      const { path, answeredOf, libraryOf, uploadOf } = KIND_ROUTES[kind];
      // `mediaStore` answers each call with files of the kind it is asked for (its methods are generic by kind); the
      // routes' option is typed over every kind, because the stub stores of the route tests are.
      const kindStore = store as MediaStoreOf<Kind>;
      const answeredFileOf = (file: StoredFileOf[Kind]) => answeredOf(file, storage.publicUrlOf);

      const sendResult = (reply: FastifyReply, result: StoredFileOf[Kind] | { fault: MediaFault }) =>
        "fault" in result ? sendMediaFault(reply, result.fault) : reply.send(answeredFileOf(result));

      // Begins the attempt, waits for its turn, stores its result and answers the file as the store then reads it.
      const processInTurn = async (
        reply: FastifyReply,
        {
          creatorId,
          id,
          startedAt,
          isRetry,
          size,
        }: { creatorId: string; id: string; startedAt: Date; isRetry: boolean; size?: number },
      ) => {
        const begun = await kindStore.beginProcessing(creatorId, kind, id, { isRetry, now: startedAt, size });
        if ("fault" in begun) return sendMediaFault(reply, begun.fault);
        const deadline = startedAt.getTime() + PROCESSING_TIMEOUT_MS;
        await queue.run(async () => {
          // Any failure but the checks of FR-003 (a storage error, the deadline) can be retried (FR-006).
          const result = await attemptResultOf({ kind, begun, deadline }).catch((error: unknown) => {
            server.log.error(error);
            return PROCESSING_FAILED;
          });
          await store.finish({ id, attempt: begun.attempt, result, now: now() });
        });
        return sendResult(reply, await kindStore.read(creatorId, kind, id, now()));
      };

      server.get(path, async (request) =>
        libraryOf(await kindStore.list(creatorIdOf(request), kind, now()), answeredFileOf),
      );

      server.post(path, async (request, reply) => {
        const body = mediaUploadRequestSchema.safeParse(request.body);
        if (!body.success) return sendMediaFault(reply, MediaFault.Invalid);
        const creatorId = creatorIdOf(request);
        const at = now();
        await settleUploadsOver(creatorId, at);
        // The route's kind comes last, so no field of the body could choose another.
        const result = await kindStore.requestUpload(creatorId, { ...body.data, kind }, at);
        if ("fault" in result) return sendMediaFault(reply, result.fault);
        const { type, size } = body.data;
        const upload = await storage.uploadAddressOf({ key: originalKeyOf(creatorId, result.id), type, size });
        return reply.code(CREATED_STATUS_CODE).send(uploadOf(answeredFileOf(result), upload));
      });

      server.get<IdPath>(`${path}/:id`, async (request, reply) => {
        const id = pathIdOf(request);
        if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
        return sendResult(reply, await kindStore.read(creatorIdOf(request), kind, id, now()));
      });

      // A confirm looks for the stored original before anything changes (FR-003): with none, the file waits until its
      // upload is over, then it is failed never uploaded; with one, processing begins with its real size (FR-008).
      server.post<IdPath>(`${path}/:id/confirm`, async (request, reply) => {
        const id = pathIdOf(request);
        if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
        const creatorId = creatorIdOf(request);
        const startedAt = now();
        const file = await kindStore.read(creatorId, kind, id, startedAt);
        if ("fault" in file) return sendMediaFault(reply, file.fault);
        if (file.status !== MediaStatus.Pending)
          return processInTurn(reply, { creatorId, id, startedAt, isRetry: false });
        const size = await storage.sizeOf(originalKeyOf(creatorId, id));
        if (size !== undefined) return processInTurn(reply, { creatorId, id, startedAt, isRetry: false, size });
        const pendingOver = await store.pendingOver(creatorId, startedAt);
        if (!pendingOver.some((over) => over.id === id)) return sendMediaFault(reply, MediaFault.NotUploaded);
        await store.settle(creatorId, id, startedAt);
        return sendResult(reply, await kindStore.read(creatorId, kind, id, startedAt));
      });

      server.post<IdPath>(`${path}/:id/retry`, async (request, reply) => {
        const id = pathIdOf(request);
        if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
        return processInTurn(reply, { creatorId: creatorIdOf(request), id, startedAt: now(), isRetry: true });
      });
    };

    Object.values(MediaKind).forEach(kindRoutes);
  };
