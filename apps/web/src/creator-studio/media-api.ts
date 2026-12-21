import {
  IMAGE_FAULT_STATUS_CODES,
  ImageFailure,
  type ImageFault,
  type ImageLibrary,
  type ImageUpload,
  type ImageUploadRequest,
  ImageVariant,
  type MediaImage,
  MediaStatus,
  type RefusalResult,
} from "@musespace/contracts";
import { z } from "zod";

import type { Session } from "../auth/session.js";
import { CREATED_STATUS, OK_STATUS, requestWithFaults, UNAVAILABLE } from "./api.js";

/**
 * The server's answer to an image request (spec 011 FR-019 to FR-021): its data, a fault's code, a refusal's code, or
 * unavailable.
 */
export type ImageResult<Data> = Data | { fault: ImageFault } | RefusalResult | typeof UNAVAILABLE;

/** A file the storage took at its upload address. */
export const UPLOADED = { isUploaded: true } as const;

const IMAGES_REQUEST_PATH = "/media/images";

const imageCopySchema = z.object({ url: z.string(), width: z.number(), height: z.number() });
// The ids are UUIDs, as they go into the confirm's and the retry's addresses.
const imageSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  status: z.enum(MediaStatus),
  failure: z.enum(ImageFailure).nullable(),
  isSoft: z.boolean(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  variants: z.record(z.enum(ImageVariant), imageCopySchema).nullable(),
  createdAt: z.string(),
}) satisfies z.ZodType<MediaImage>;
const librarySchema = z.object({
  images: z.array(imageSchema),
  usedBytes: z.number(),
  quotaBytes: z.number(),
}) satisfies z.ZodType<ImageLibrary>;
const imageUploadSchema = z.object({
  image: imageSchema,
  upload: z.object({ url: z.string(), headers: z.record(z.string(), z.string()) }),
}) satisfies z.ZodType<ImageUpload>;

const imageOf = (body: unknown) => imageSchema.safeParse(body).data;

/** The signed-in creator's images, most recent first, with the storage used and the quota (FR-018). */
export const listImages = (session: Session) =>
  requestWithFaults({
    session,
    faultStatusCodes: IMAGE_FAULT_STATUS_CODES,
    path: IMAGES_REQUEST_PATH,
    successStatus: OK_STATUS,
    dataOf: (body) => librarySchema.safeParse(body).data,
  });

/** Asks to upload the file `request` describes; gives the waiting image and its upload address (FR-019). */
export const requestImageUpload = (session: Session, request: ImageUploadRequest) =>
  requestWithFaults({
    session,
    faultStatusCodes: IMAGE_FAULT_STATUS_CODES,
    path: IMAGES_REQUEST_PATH,
    method: "POST",
    body: request,
    successStatus: CREATED_STATUS,
    dataOf: (body) => imageUploadSchema.safeParse(body).data,
  });

/** Confirms the upload of the image `id`; gives the image as its processing ended (FR-019). */
export const confirmImage = (session: Session, id: string) =>
  requestWithFaults({
    session,
    faultStatusCodes: IMAGE_FAULT_STATUS_CODES,
    path: `${IMAGES_REQUEST_PATH}/${id}/confirm`,
    method: "POST",
    successStatus: OK_STATUS,
    dataOf: imageOf,
  });

/** Processes the image `id` again after it failed `processing-failed` (FR-020). */
export const retryImage = (session: Session, id: string) =>
  requestWithFaults({
    session,
    faultStatusCodes: IMAGE_FAULT_STATUS_CODES,
    path: `${IMAGES_REQUEST_PATH}/${id}/retry`,
    method: "POST",
    successStatus: OK_STATUS,
    dataOf: imageOf,
  });

/**
 * Sends `file` straight to the storage's upload address with that address's headers and no token: it is not our server
 * (FR-002, FR-019). A refusal by the storage, or no answer, is unavailable (FR-021).
 */
export const uploadImageFile = async (
  upload: ImageUpload["upload"],
  file: File,
): Promise<typeof UPLOADED | typeof UNAVAILABLE> => {
  try {
    const response = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: file });
    return response.ok ? UPLOADED : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
};
