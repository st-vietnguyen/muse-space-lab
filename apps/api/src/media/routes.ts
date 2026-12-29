import { randomUUID } from "node:crypto";

import {
  type ImageCopy,
  type ImageLibrary,
  ImageType,
  type ImageUpload,
  ImageVariant,
  MEDIA_FAULT_STATUS_CODES,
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
  type FinishedImage,
  type MediaStore,
  type MediaStoreOf,
  originalKeyOf,
  type StoredMediaImage,
} from "./media.js";
import { imageUploadRequestSchema } from "./media-schemas.js";
import type { OneAtATime } from "./one-at-a-time.js";
import { processImage } from "./process-image.js";
import type { MediaStorage } from "./storage.js";

/** What the media routes work with: the store, the storage, the queue that processes one image at a time, the clock. */
export type MediaOptions = { store: MediaStore; storage: MediaStorage; queue: OneAtATime; now: () => Date };

type ImageResult = StoredMediaImage | { fault: MediaFault };

const PROCESSING_FAILED: FinishedImage = { failure: MediaFailure.ProcessingFailed };

/** A media fault, with its status and its code alone. */
const sendMediaFault = (reply: FastifyReply, fault: MediaFault) =>
  sendRefusal(reply, MEDIA_FAULT_STATUS_CODES, { error: fault } satisfies MediaRefused);

/** A value for each copy, in one record typed by the variants. */
const byVariant = <Value>(valueOf: (variant: ImageVariant) => Value): Record<ImageVariant, Value> => ({
  [ImageVariant.Thumb]: valueOf(ImageVariant.Thumb),
  [ImageVariant.Gallery]: valueOf(ImageVariant.Gallery),
  [ImageVariant.Story]: valueOf(ImageVariant.Story),
});

/**
 * The image routes of the signed-in creator (FR-001 to FR-014), registered behind the sign-in hook. A body the schema
 * refuses is answered invalid and never reaches the store; a fault is its status and code alone. Every time the store
 * and the rules compare is the clock's. A confirm or a retry is processed in its turn of the queue, within one
 * deadline: 10 minutes after processing began, the wait included (FR-006, FR-014).
 */
export const mediaRoutes =
  ({ store, storage, queue, now }: MediaOptions) =>
  async (server: FastifyInstance) => {
    // The store answers each call with files of the kind asked for (`mediaStore`'s own types say so): asked for
    // images, it answers images.
    const imageStore = store as MediaStoreOf<MediaKind.Image>;

    // A ready image's copies at their public addresses; an image that is not ready has none (FR-012).
    const answeredImageOf = ({ variants, ...image }: StoredMediaImage): MediaImage => ({
      ...image,
      variants:
        variants === null
          ? null
          : byVariant((variant): ImageCopy => {
              const { key, width, height } = variants[variant];
              return { url: storage.publicUrlOf(key), width, height };
            }),
    });

    const sendResult = (reply: FastifyReply, result: ImageResult) =>
      "fault" in result ? sendMediaFault(reply, result.fault) : reply.send(answeredImageOf(result));

    // The creator's images whose upload can no longer land and that have no stored original are failed never uploaded,
    // so they stop counting (FR-008); one with an original stays waiting.
    const settleUploadsOver = async (creatorId: string, at: Date) => {
      const over = await store.pendingOver(creatorId, at);
      await Promise.all(
        over.map(async ({ id }) => {
          if ((await storage.sizeOf(originalKeyOf(creatorId, id))) === undefined) await store.settle(creatorId, id, at);
        }),
      );
    };

    // The attempt's result: with no time left, failed at once without reading the original; else the original read,
    // checked and copied with every storage call and sharp step bound to the deadline (FR-003 to FR-006).
    const attemptResultOf = async ({
      begun: { declaredType, originalKey, usedBytesOthers },
      deadline,
    }: {
      begun: BegunProcessing<MediaKind.Image>;
      deadline: number;
    }): Promise<FinishedImage> => {
      const timeLeftMs = () => deadline - now().getTime();
      const left = timeLeftMs();
      if (left <= 0) return PROCESSING_FAILED;
      const abortSignal = AbortSignal.timeout(left);
      const original = await storage.readOriginal(originalKey, { abortSignal });
      const processed = await processImage({ original, declaredType, usedBytesOthers, timeLeftMs });
      if ("failure" in processed) return processed;
      const { width, height, isSoft, copies } = processed;
      // A new folder for every attempt, so a failed attempt's copies are never shown (FR-004, FR-006).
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
    };

    // Begins the attempt, waits for its turn, stores its result and answers the image as the store then reads it.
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
      const begun = await imageStore.beginProcessing(creatorId, MediaKind.Image, id, { isRetry, now: startedAt, size });
      if ("fault" in begun) return sendMediaFault(reply, begun.fault);
      const deadline = startedAt.getTime() + PROCESSING_TIMEOUT_MS;
      await queue.run(async () => {
        // Any failure but the checks of FR-003 (a storage error, the deadline) can be retried (FR-006).
        const result = await attemptResultOf({ begun, deadline }).catch((error: unknown) => {
          server.log.error(error);
          return PROCESSING_FAILED;
        });
        await imageStore.finish({ id, attempt: begun.attempt, result, now: now() });
      });
      return sendResult(reply, await imageStore.read(creatorId, MediaKind.Image, id, now()));
    };

    server.get("/media/images", async (request) => {
      const { images, usedBytes } = await imageStore.list(creatorIdOf(request), MediaKind.Image, now());
      return { images: images.map(answeredImageOf), usedBytes, quotaBytes: STORAGE_QUOTA_BYTES } satisfies ImageLibrary;
    });

    server.post("/media/images", async (request, reply) => {
      const body = imageUploadRequestSchema.safeParse(request.body);
      if (!body.success) return sendMediaFault(reply, MediaFault.Invalid);
      const creatorId = creatorIdOf(request);
      const at = now();
      await settleUploadsOver(creatorId, at);
      const result = await imageStore.requestUpload(creatorId, { kind: MediaKind.Image, ...body.data }, at);
      if ("fault" in result) return sendMediaFault(reply, result.fault);
      const { type, size } = body.data;
      const upload = await storage.uploadAddressOf({ key: originalKeyOf(creatorId, result.id), type, size });
      return reply.code(CREATED_STATUS_CODE).send({ image: answeredImageOf(result), upload } satisfies ImageUpload);
    });

    server.get<IdPath>("/media/images/:id", async (request, reply) => {
      const id = pathIdOf(request);
      if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
      return sendResult(reply, await imageStore.read(creatorIdOf(request), MediaKind.Image, id, now()));
    });

    // A confirm looks for the stored original before anything changes (FR-003): with none, the image waits until its
    // upload is over, then it is failed never uploaded; with one, processing begins with its real size (FR-008).
    server.post<IdPath>("/media/images/:id/confirm", async (request, reply) => {
      const id = pathIdOf(request);
      if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
      const creatorId = creatorIdOf(request);
      const startedAt = now();
      const image = await imageStore.read(creatorId, MediaKind.Image, id, startedAt);
      if ("fault" in image) return sendMediaFault(reply, image.fault);
      if (image.status !== MediaStatus.Pending)
        return processInTurn(reply, { creatorId, id, startedAt, isRetry: false });
      const size = await storage.sizeOf(originalKeyOf(creatorId, id));
      if (size !== undefined) return processInTurn(reply, { creatorId, id, startedAt, isRetry: false, size });
      const pendingOver = await store.pendingOver(creatorId, startedAt);
      if (!pendingOver.some((over) => over.id === id)) return sendMediaFault(reply, MediaFault.NotUploaded);
      await store.settle(creatorId, id, startedAt);
      return sendResult(reply, await imageStore.read(creatorId, MediaKind.Image, id, startedAt));
    });

    server.post<IdPath>("/media/images/:id/retry", async (request, reply) => {
      const id = pathIdOf(request);
      if (id === undefined) return sendMediaFault(reply, MediaFault.NotFound);
      return processInTurn(reply, { creatorId: creatorIdOf(request), id, startedAt: now(), isRetry: true });
    });
  };
