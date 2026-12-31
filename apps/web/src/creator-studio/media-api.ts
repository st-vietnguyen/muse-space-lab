import {
  type AudioLibrary,
  type AudioUpload,
  type AudioUploadRequest,
  AudioVariant,
  type ImageLibrary,
  type ImageUpload,
  type ImageUploadRequest,
  ImageVariant,
  MEDIA_FAULT_STATUS_CODES,
  type MediaAudio,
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

const IMAGES_QUERY_KEY = ["images"] as const;
const AUDIO_QUERY_KEY = ["audio"] as const;

/** Where to send a file: the storage's upload address and the headers it binds (spec 011 FR-002, spec 012 FR-002). */
const uploadAddressSchema = z.object({ url: z.string(), headers: z.record(z.string(), z.string()) });
type UploadAddress = z.infer<typeof uploadAddressSchema>;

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
const imageLibrarySchema = z.object({
  images: z.array(imageSchema),
  usedBytes: z.number(),
  quotaBytes: z.number(),
}) satisfies z.ZodType<ImageLibrary>;
const imageUploadSchema = z.object({
  image: imageSchema,
  upload: uploadAddressSchema,
}) satisfies z.ZodType<ImageUpload>;

// A narration file (spec 012 FR-011): its length and its one copy only when ready.
const audioSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  status: z.enum(MediaStatus),
  failure: z.enum(MediaFailure).nullable(),
  durationMs: z.number().nullable(),
  variants: z.record(z.enum(AudioVariant), z.object({ url: z.string() })).nullable(),
  createdAt: z.string(),
}) satisfies z.ZodType<MediaAudio>;
const audioLibrarySchema = z.object({
  audio: z.array(audioSchema),
  usedBytes: z.number(),
  quotaBytes: z.number(),
}) satisfies z.ZodType<AudioLibrary>;
const audioUploadSchema = z.object({
  audio: audioSchema,
  upload: uploadAddressSchema,
}) satisfies z.ZodType<AudioUpload>;

/**
 * The four requests of one kind of media at `path` (spec 011 FR-018 to FR-020, spec 012 FR-019, FR-021): the list, the
 * upload request, the confirm and the retry, each answer read through its schema and the media faults.
 */
const mediaRequestsOf = <MediaFile, Library, Upload, UploadRequest>({
  path,
  fileSchema,
  librarySchema,
  uploadSchema,
}: {
  path: string;
  fileSchema: z.ZodType<MediaFile>;
  librarySchema: z.ZodType<Library>;
  uploadSchema: z.ZodType<Upload>;
}) => {
  const fileOf = (body: unknown) => fileSchema.safeParse(body).data;
  /** A request about the file `id`, which processes it: `confirm` or `retry`. */
  const processingRequest = (action: string) => (session: Session, id: string) =>
    requestWithFaults({
      session,
      faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
      path: `${path}/${id}/${action}`,
      method: "POST",
      successStatus: OK_STATUS,
      dataOf: fileOf,
    });
  return {
    list: (session: Session) =>
      requestWithFaults({
        session,
        faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
        path,
        successStatus: OK_STATUS,
        dataOf: (body) => librarySchema.safeParse(body).data,
      }),
    requestUpload: (session: Session, request: UploadRequest) =>
      requestWithFaults({
        session,
        faultStatusCodes: MEDIA_FAULT_STATUS_CODES,
        path,
        method: "POST",
        body: request,
        successStatus: CREATED_STATUS,
        dataOf: (body) => uploadSchema.safeParse(body).data,
      }),
    confirm: processingRequest("confirm"),
    retry: processingRequest("retry"),
  };
};

const IMAGE_REQUESTS = mediaRequestsOf<MediaImage, ImageLibrary, ImageUpload, ImageUploadRequest>({
  path: "/media/images",
  fileSchema: imageSchema,
  librarySchema: imageLibrarySchema,
  uploadSchema: imageUploadSchema,
});

const AUDIO_REQUESTS = mediaRequestsOf<MediaAudio, AudioLibrary, AudioUpload, AudioUploadRequest>({
  path: "/media/audio",
  fileSchema: audioSchema,
  librarySchema: audioLibrarySchema,
  uploadSchema: audioUploadSchema,
});

/** The signed-in creator's images, most recent first, with the storage used and the quota (FR-018). */
export const listImages = IMAGE_REQUESTS.list;

/** Asks to upload the file `request` describes; gives the waiting image and its upload address (FR-019). */
export const requestImageUpload = IMAGE_REQUESTS.requestUpload;

/** Confirms the upload of the image `id`; gives the image as its processing ended (FR-019). */
export const confirmImage = IMAGE_REQUESTS.confirm;

/** Processes the image `id` again after it failed `processing-failed` (FR-020). */
export const retryImage = IMAGE_REQUESTS.retry;

/** The signed-in creator's narration files, most recent first, with the storage used and the quota (spec 012 FR-018). */
export const listAudio = AUDIO_REQUESTS.list;

/** Asks to upload the narration file `request` describes; gives the waiting file and its upload address (FR-019). */
export const requestAudioUpload = AUDIO_REQUESTS.requestUpload;

/** Confirms the upload of the narration file `id`; gives the file as its processing ended (FR-019). */
export const confirmAudio = AUDIO_REQUESTS.confirm;

/** Processes the narration file `id` again after it failed `processing-failed` (FR-020). */
export const retryAudio = AUDIO_REQUESTS.retry;

/**
 * Sends `file` straight to the storage's upload address with that address's headers and no token: it is not our server
 * (spec 011 FR-002, FR-019; spec 012 FR-002, FR-019). A refusal by the storage, or no answer, is unavailable (FR-021).
 */
export const uploadMediaFile = async (
  upload: UploadAddress,
  file: File,
): Promise<typeof UPLOADED | typeof UNAVAILABLE> => {
  try {
    const response = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: file });
    return response.ok ? UPLOADED : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
};

/**
 * One kind's list as server data, with the `/me` query's settings (spec 011 FR-018, spec 012 FR-018); a refusal is
 * handed over (FR-021).
 */
const mediaQueryOf =
  <Library extends object>(queryKey: readonly string[], list: (session: Session) => Promise<ImageResult<Library>>) =>
  (session: Session) =>
    queryOptions({
      queryKey,
      queryFn: async ({ client }) => handOverRefusal(client, await list(session)),
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    });

/** The creator's images as server data (FR-018). */
export const imagesQueryOf = mediaQueryOf(IMAGES_QUERY_KEY, listImages);

/** The creator's narration files as server data (spec 012 FR-018). */
export const audioQueryOf = mediaQueryOf(AUDIO_QUERY_KEY, listAudio);

/**
 * A media request as a mutation: a refusal is handed over (FR-021), and once it ends the list of `queryKey` is read
 * again, so it shows the files as the server stored them: one waiting for its upload, processed, or retried (FR-019 to
 * FR-021).
 */
const mediaMutationOf = <Variables, Result extends object>(
  queryKey: readonly string[],
  request: (variables: Variables) => Promise<Result>,
) =>
  mutationOptions({
    mutationFn: async (variables: Variables, { client }) => handOverRefusal(client, await request(variables)),
    onSettled: (_data, _error, _variables, _onMutateResult, { client }) => client.invalidateQueries({ queryKey }),
  });

/**
 * The mutations of one kind's upload (FR-019, FR-020): the upload request of a picked file, the confirm of its upload,
 * which processes it, and the retry of a file failed in processing; the confirm's and the retry's variables are the
 * file's id.
 */
export type MediaMutations<UploadRequest, Upload extends object, MediaFile extends object> = {
  uploadRequestOf: (session: Session) => ReturnType<typeof mediaMutationOf<UploadRequest, ImageResult<Upload>>>;
  confirmationOf: (session: Session) => ReturnType<typeof mediaMutationOf<string, ImageResult<MediaFile>>>;
  retryOf: (session: Session) => ReturnType<typeof mediaMutationOf<string, ImageResult<MediaFile>>>;
};

const mediaMutationsOf = <UploadRequest, Upload extends object, MediaFile extends object>(
  queryKey: readonly string[],
  requests: {
    requestUpload: (session: Session, request: UploadRequest) => Promise<ImageResult<Upload>>;
    confirm: (session: Session, id: string) => Promise<ImageResult<MediaFile>>;
    retry: (session: Session, id: string) => Promise<ImageResult<MediaFile>>;
  },
): MediaMutations<UploadRequest, Upload, MediaFile> => ({
  uploadRequestOf: (session) =>
    mediaMutationOf(queryKey, (request: UploadRequest) => requests.requestUpload(session, request)),
  confirmationOf: (session) => mediaMutationOf(queryKey, (id: string) => requests.confirm(session, id)),
  retryOf: (session) => mediaMutationOf(queryKey, (id: string) => requests.retry(session, id)),
});

/** The mutations of an image's upload (spec 011 FR-019, FR-020). */
export const IMAGE_MUTATIONS = mediaMutationsOf(IMAGES_QUERY_KEY, IMAGE_REQUESTS);

/** The mutations of a narration file's upload (spec 012 FR-019, FR-020). */
export const AUDIO_MUTATIONS = mediaMutationsOf(AUDIO_QUERY_KEY, AUDIO_REQUESTS);
