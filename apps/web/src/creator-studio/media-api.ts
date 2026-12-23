import {
  type ImageLibrary,
  type ImageUpload,
  type ImageUploadRequest,
  ImageVariant,
  MEDIA_FAULT_STATUS_CODES,
  MediaFailure,
  type MediaFault,
  type MediaImage,
  MediaStatus,
  type RefusalResult,
} from "@musespace/contracts";
import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import type { Session } from "../auth/session.js";
import { CREATED_STATUS, handOverRefusal, OK_STATUS, requestWithFaults, UNAVAILABLE } from "./api.js";

/**
 * The server's answer to an image request (spec 011 FR-019 to FR-021): its data, a fault's code, a refusal's code, or
 * unavailable.
 */
export type ImageResult<Data> = Data | { fault: MediaFault } | RefusalResult | typeof UNAVAILABLE;

/** A file the storage took at its upload address. */
export const UPLOADED = { isUploaded: true } as const;

const IMAGES_REQUEST_PATH = "/media/images";
const IMAGES_QUERY_KEY = ["images"] as const;

const imageCopySchema = z.object({ url: z.string(), width: z.number(), height: z.number() });
// The ids are UUIDs, as they go into the confirm's and the retry's addresses.
const imageSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  status: z.enum(MediaStatus),
  failure: z.enum(MediaFailure).nullable(),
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
    faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
    path: IMAGES_REQUEST_PATH,
    successStatus: OK_STATUS,
    dataOf: (body) => librarySchema.safeParse(body).data,
  });

/** Asks to upload the file `request` describes; gives the waiting image and its upload address (FR-019). */
export const requestImageUpload = (session: Session, request: ImageUploadRequest) =>
  requestWithFaults({
    session,
    faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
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
    faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
    path: `${IMAGES_REQUEST_PATH}/${id}/confirm`,
    method: "POST",
    successStatus: OK_STATUS,
    dataOf: imageOf,
  });

/** Processes the image `id` again after it failed `processing-failed` (FR-020). */
export const retryImage = (session: Session, id: string) =>
  requestWithFaults({
    session,
    faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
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

/** The creator's images as server data, with the `/me` query's settings (FR-018); a refusal is handed over (FR-021). */
export const imagesQueryOf = (session: Session) =>
  queryOptions({
    queryKey: IMAGES_QUERY_KEY,
    queryFn: async ({ client }) => handOverRefusal(client, await listImages(session)),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

/**
 * An image request as a mutation: a refusal is handed over (FR-021), and once it ends the list is read again, so it
 * shows the images as the server stored them: one waiting for its upload, processed, or retried (FR-019 to FR-021).
 */
const imageMutationOf = <Variables, Result extends object>(request: (variables: Variables) => Promise<Result>) =>
  mutationOptions({
    mutationFn: async (variables: Variables, { client }) => handOverRefusal(client, await request(variables)),
    onSettled: (_data, _error, _variables, _onMutateResult, { client }) =>
      client.invalidateQueries({ queryKey: IMAGES_QUERY_KEY }),
  });

/** The upload request of a picked file (FR-019). */
export const imageUploadRequestOf = (session: Session) =>
  imageMutationOf((request: ImageUploadRequest) => requestImageUpload(session, request));

/** The confirm of an image's upload, which processes it (FR-019); its variables are the image's id. */
export const imageConfirmationOf = (session: Session) => imageMutationOf((id: string) => confirmImage(session, id));

/** The retry of an image failed in processing (FR-020); its variables are the image's id. */
export const imageRetryOf = (session: Session) => imageMutationOf((id: string) => retryImage(session, id));
