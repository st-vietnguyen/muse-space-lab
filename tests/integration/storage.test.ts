import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { afterAll, describe, expect, inject, test } from "vitest";

import { s3MediaStorage } from "../../apps/api/src/media/storage.js";
import { AudioType, ImageType, UPLOAD_EXPIRY_SECONDS } from "../../packages/contracts/src/index.js";
import { m4aOf, mp3Of, wavOf } from "../audio.js";
import { imageOf } from "../images.js";
import { removeStoredFiles } from "./media-support.js";

// Spec 011 T004: the S3 storage on the local Supabase (FR-002, FR-013, FR-016), with the settings the global setup
// read from `supabase status`. An upload address sends a file straight to the private bucket, bound to its size and
// its expiry; a copy is served from the public bucket to any origin, cached for a year. What the trials while planning
// found (notes.md) is pinned here, also the second `PUT` to one address that the owner accepted (FR-013). A call
// given an aborted signal ends at once, as at the deadline of a processing attempt (plan "Processing").
// Spec 012 T008: the private bucket also takes the two audio types and refuses other audio (FR-002); a copy is served
// with the type it is written with, an audio copy with its real type (FR-004, FR-016).
// The files a test stores are removed after the file. Assertions on an address compare booleans, so a failing one
// never prints the secret key.

const WEB_ORIGIN = "http://localhost:5173";
// A page of another address than the website's, as the visitor page is (FR-016).
const VISITOR_ORIGIN = "https://visitor.example";
const ORIGINAL_BUCKET = "media-original";
const PUBLIC_BUCKET = "media-public";
const COPY_CACHE_CONTROL = "public, max-age=31536000, immutable";
// Any origin, as the trials found; the asking page's own would be as good (FR-016).
const UPLOAD_ALLOWED_ORIGINS = ["*", WEB_ORIGIN];
const COPY_ALLOWED_ORIGINS = ["*", VISITOR_ORIGIN];
// What the local storage answered in the trials while planning.
const WRONG_LENGTH_STATUS = 403;
const EXPIRED_STATUS = 400;
const NOT_PUBLIC_STATUS = 400;
// What the local storage answers a type its bucket's `allowed_mime_types` does not hold.
const REFUSED_TYPE_STATUS = 415;
const WAV_TYPE = "audio/wav";
const SHORT_EXPIRY_SECONDS = 1;
const SHORT_EXPIRY_WAIT_MS = 2_000;
const SHORT_EXPIRY_TEST_LIMIT_MS = 15_000;
// What the SDK throws for an aborted request (a trial).
const ABORTED = { name: "AbortError" };

const localSupabase = inject("localSupabase");
const storage = s3MediaStorage(localSupabase.storage);

const originalKeys: string[] = [];
const copyKeys: string[] = [];

afterAll(async () => {
  await Promise.all([
    removeStoredFiles(localSupabase, { bucket: ORIGINAL_BUCKET, keys: originalKeys }),
    removeStoredFiles(localSupabase, { bucket: PUBLIC_BUCKET, keys: copyKeys }),
  ]);
});

// A key as the routes make it, `<creator id>/<image id>`, removed after the file.
function newOriginalKey() {
  const key = `${randomUUID()}/${randomUUID()}`;
  originalKeys.push(key);
  return key;
}

const smallJpeg = () => imageOf({ type: ImageType.Jpeg, width: 32, height: 24 });
const shortMp3 = () => mp3Of({ bitRates: [128, 128, 128] });

// The same JPEG with one byte of its picture data changed: another file of the same length.
function changedCopyOf(file: Buffer) {
  const changed = Buffer.from(file);
  const middle = Math.floor(changed.length / 2);
  changed.writeUInt8(changed.readUInt8(middle) ^ 0xff, middle);
  return changed;
}

const put = (url: string, headers: Record<string, string>, body: Buffer) =>
  fetch(url, { method: "PUT", headers, body: new Uint8Array(body) });

// Stores `file` through a new upload address, as the website does.
async function uploadOriginal(file: Buffer) {
  const key = newOriginalKey();
  const upload = await storage.uploadAddressOf({ key, type: ImageType.Jpeg, size: file.length });
  const response = await put(upload.url, upload.headers, file);
  expect(response.status).toBe(200);
  return key;
}

describe("s3MediaStorage upload address", () => {
  test("should store a file sent with fetch to its upload address, and give its size", async () => {
    const file = await smallJpeg();

    const key = await uploadOriginal(file);

    expect(await storage.sizeOf(key)).toBe(file.length);
  });

  test("should address the key in the private bucket, sign the content length, expire after UPLOAD_EXPIRY_SECONDS and hold no secret key", async () => {
    const key = newOriginalKey();

    const upload = await storage.uploadAddressOf({ key, type: ImageType.Png, size: 1234 });
    const url = new URL(upload.url);

    expect(url.origin).toBe(new URL(localSupabase.storage.s3Url).origin);
    expect(url.pathname).toBe(`${new URL(localSupabase.storage.s3Url).pathname}/${ORIGINAL_BUCKET}/${key}`);
    expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toContain("content-length");
    expect(url.searchParams.get("X-Amz-Expires")).toBe(String(UPLOAD_EXPIRY_SECONDS));
    expect(upload.headers).toEqual({ "content-type": "image/png" });
    expect(upload.url.includes(localSupabase.storage.secretAccessKey)).toBe(false);
  });

  test.each([
    ["one byte longer", (file: Buffer) => Buffer.concat([file, Buffer.from([0])])],
    ["one byte shorter", (file: Buffer) => file.subarray(0, -1)],
  ])("should refuse a body %s than the address's size and store nothing", async (_length, bodyOf) => {
    const file = await smallJpeg();
    const key = newOriginalKey();
    const upload = await storage.uploadAddressOf({ key, type: ImageType.Jpeg, size: file.length });

    const response = await put(upload.url, upload.headers, bodyOf(file));

    expect(response.status).toBe(WRONG_LENGTH_STATUS);
    expect(await storage.sizeOf(key)).toBeUndefined();
  });

  test("should allow a preflight for PUT with its content type from the website's origin", async () => {
    const upload = await storage.uploadAddressOf({ key: newOriginalKey(), type: ImageType.Jpeg, size: 1234 });

    const response = await fetch(upload.url, {
      method: "OPTIONS",
      headers: {
        origin: WEB_ORIGIN,
        "access-control-request-method": "PUT",
        "access-control-request-headers": "content-type",
      },
    });

    expect(response.status).toBe(200);
    expect(UPLOAD_ALLOWED_ORIGINS).toContain(response.headers.get("access-control-allow-origin"));
    expect(response.headers.get("access-control-allow-methods")?.split(",")).toContain("PUT");
    expect(response.headers.get("access-control-allow-headers")?.toLowerCase().split(",")).toContain("content-type");
  });

  test(
    "should refuse an address made with an expiry of 1 second 2 seconds later and store nothing",
    { timeout: SHORT_EXPIRY_TEST_LIMIT_MS },
    async () => {
      const file = await smallJpeg();
      const key = newOriginalKey();
      const upload = await storage.uploadAddressOf({
        key,
        type: ImageType.Jpeg,
        size: file.length,
        expirySeconds: SHORT_EXPIRY_SECONDS,
      });

      await sleep(SHORT_EXPIRY_WAIT_MS);
      const response = await put(upload.url, upload.headers, file);

      expect(new URL(upload.url).searchParams.get("X-Amz-Expires")).toBe(String(SHORT_EXPIRY_SECONDS));
      expect(response.status).toBe(EXPIRED_STATUS);
      expect(await storage.sizeOf(key)).toBeUndefined();
    },
  );

  // FR-013: the address is not one-use; the owner accepted that a second file of the same size replaces the first.
  test("should replace the file with a second PUT of the same length to one address", async () => {
    const first = await smallJpeg();
    const second = changedCopyOf(first);
    const key = newOriginalKey();
    const upload = await storage.uploadAddressOf({ key, type: ImageType.Jpeg, size: first.length });

    const firstResponse = await put(upload.url, upload.headers, first);
    const secondResponse = await put(upload.url, upload.headers, second);

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(Buffer.from(await storage.readOriginal(key))).toEqual(second);
  });

  test.each([
    [AudioType.Mpeg, shortMp3],
    [AudioType.Mp4, () => m4aOf({ seconds: 1 })],
  ])("should store an audio file sent to an address made for %s, with that type", async (type, fileOf) => {
    const file = fileOf();
    const key = newOriginalKey();
    const upload = await storage.uploadAddressOf({ key, type, size: file.length });

    const response = await put(upload.url, upload.headers, file);

    expect(upload.headers).toEqual({ "content-type": type });
    expect(response.status).toBe(200);
    expect(Buffer.from(await storage.readOriginal(key))).toEqual(file);
  });

  test("should refuse a WAV file sent to an address made for audio/wav and store nothing", async () => {
    const file = wavOf({ seconds: 1 });
    const key = newOriginalKey();
    const upload = await storage.uploadAddressOf({ key, type: WAV_TYPE, size: file.length });

    const response = await put(upload.url, upload.headers, file);

    expect(response.status).toBe(REFUSED_TYPE_STATUS);
    expect(await storage.sizeOf(key)).toBeUndefined();
  });
});

describe("s3MediaStorage originals", () => {
  test("should give undefined as the size of a key with no file", async () => {
    expect(await storage.sizeOf(newOriginalKey())).toBeUndefined();
  });

  test("should give the bytes of a stored original", async () => {
    const file = await smallJpeg();
    const key = await uploadOriginal(file);

    expect(Buffer.from(await storage.readOriginal(key))).toEqual(file);
  });

  test("should not serve an original at a public address", async () => {
    const key = await uploadOriginal(await smallJpeg());

    const inItsBucket = await fetch(`${localSupabase.apiUrl}/storage/v1/object/public/${ORIGINAL_BUCKET}/${key}`);
    const inThePublicBucket = await fetch(storage.publicUrlOf(key));

    expect(inItsBucket.status).toBe(NOT_PUBLIC_STATUS);
    expect(inThePublicBucket.ok).toBe(false);
  });
});

describe("s3MediaStorage copies", () => {
  test("should serve a written copy at its public address as WebP, cached for a year as never changing, to a page of another origin than the website's", async () => {
    const copy = await imageOf({ type: ImageType.Webp, width: 40, height: 30 });
    const key = `images/${randomUUID()}/thumb.webp`;
    copyKeys.push(key);

    await storage.writeCopy({ key, body: copy, type: ImageType.Webp });
    const url = storage.publicUrlOf(key);
    const response = await fetch(url, { headers: { origin: VISITOR_ORIGIN } });

    expect(url).toBe(`${localSupabase.storage.publicUrl}/${key}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe(COPY_CACHE_CONTROL);
    expect(COPY_ALLOWED_ORIGINS).toContain(response.headers.get("access-control-allow-origin"));
    expect(Buffer.from(await response.arrayBuffer())).toEqual(copy);
  });

  test("should serve an audio copy written as audio/mpeg with that type, cached for a year as never changing, to a page of another origin than the website's", async () => {
    const copy = shortMp3();
    const key = `audio/${randomUUID()}/audio.mp3`;
    copyKeys.push(key);

    await storage.writeCopy({ key, body: copy, type: AudioType.Mpeg });
    const response = await fetch(storage.publicUrlOf(key), { headers: { origin: VISITOR_ORIGIN } });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(AudioType.Mpeg);
    expect(response.headers.get("cache-control")).toBe(COPY_CACHE_CONTROL);
    expect(COPY_ALLOWED_ORIGINS).toContain(response.headers.get("access-control-allow-origin"));
    expect(Buffer.from(await response.arrayBuffer())).toEqual(copy);
  });
});

describe("s3MediaStorage with an aborted signal", () => {
  test("should reject the size of a stored original", async () => {
    const key = await uploadOriginal(await smallJpeg());

    await expect(storage.sizeOf(key, { abortSignal: AbortSignal.abort() })).rejects.toMatchObject(ABORTED);
  });

  test("should reject reading a stored original", async () => {
    const key = await uploadOriginal(await smallJpeg());

    await expect(storage.readOriginal(key, { abortSignal: AbortSignal.abort() })).rejects.toMatchObject(ABORTED);
  });

  test("should reject writing a copy and store nothing", async () => {
    const copy = await imageOf({ type: ImageType.Webp, width: 40, height: 30 });
    const key = `images/${randomUUID()}/thumb.webp`;
    copyKeys.push(key);

    await expect(
      storage.writeCopy({ key, body: copy, type: ImageType.Webp, abortSignal: AbortSignal.abort() }),
    ).rejects.toMatchObject(ABORTED);
    const response = await fetch(storage.publicUrlOf(key));

    expect(response.ok).toBe(false);
  });
});
