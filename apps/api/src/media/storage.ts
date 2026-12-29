import { GetObjectCommand, HeadObjectCommand, NotFound, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { type AudioType, type ImageType, type ImageUpload, UPLOAD_EXPIRY_SECONDS } from "@musespace/contracts";

import type { StorageSettings } from "../settings.js";
import { COPY_BUCKET, ORIGINAL_BUCKET } from "./buckets.js";

// The storage of images and audio through Supabase Storage's S3 API (spec 011, FR-002, FR-016; spec 012); the only
// module that imports the S3 client. Originals go straight from the browser into the private bucket; copies are
// written into the public one.

/** A copy never changes: its address is new for every attempt (FR-004, FR-016). */
const COPY_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** A call that gives up when the signal fires: the deadline of a processing attempt (plan "Processing"). */
type Abortable = { abortSignal?: AbortSignal };

// The declared type as the creator sent it: the store has accepted it before an address is made.
type UploadAddressRequest = { key: string; type: string; size: number; expirySeconds?: number };

/** A copy's content type: WebP for an image's copies, the original's own type for audio (spec 012 FR-004). */
type CopyType = ImageType.Webp | AudioType;

/** The S3 storage of the settings: upload addresses, the originals' sizes and bytes, the copies and their addresses. */
export const s3MediaStorage = ({ s3Url, region, accessKeyId, secretAccessKey, publicUrl }: StorageSettings) => {
  // Supabase serves every bucket under one address, so the bucket is part of the path.
  const client = new S3Client({
    endpoint: s3Url,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });

  return {
    /** A `PUT` into the private bucket, bound to exactly `size` bytes (storage refuses another length) until it expires. */
    uploadAddressOf: async ({
      key,
      type,
      size,
      expirySeconds = UPLOAD_EXPIRY_SECONDS,
    }: UploadAddressRequest): Promise<ImageUpload["upload"]> => {
      const command = new PutObjectCommand({
        Bucket: ORIGINAL_BUCKET,
        Key: key,
        ContentType: type,
        ContentLength: size,
      });
      const url = await getSignedUrl(client, command, { expiresIn: expirySeconds });
      return { url, headers: { "content-type": type } };
    },

    /** The stored original's size, or `undefined` when nothing was uploaded. */
    sizeOf: async (key: string, { abortSignal }: Abortable = {}) => {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: ORIGINAL_BUCKET, Key: key }), { abortSignal });
        return head.ContentLength;
      } catch (error) {
        if (error instanceof NotFound) return undefined;
        throw error;
      }
    },

    /** The stored original's bytes. */
    readOriginal: async (key: string, { abortSignal }: Abortable = {}) => {
      const object = await client.send(new GetObjectCommand({ Bucket: ORIGINAL_BUCKET, Key: key }), { abortSignal });
      const bytes = await object.Body?.transformToByteArray();
      if (bytes === undefined) throw new Error("The storage answered an original without its bytes.");
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    },

    /** Writes a copy of the given type into the public bucket, cached for ever. */
    writeCopy: async ({ key, body, type, abortSignal }: { key: string; body: Buffer; type: CopyType } & Abortable) => {
      await client.send(
        new PutObjectCommand({
          Bucket: COPY_BUCKET,
          Key: key,
          Body: body,
          ContentType: type,
          CacheControl: COPY_CACHE_CONTROL,
        }),
        { abortSignal },
      );
    },

    /** Where a page reads a copy. */
    publicUrlOf: (key: string) => `${publicUrl}/${key}`,
  };
};

export type MediaStorage = ReturnType<typeof s3MediaStorage>;
