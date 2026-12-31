import type { TestProject } from "vitest/node";

import { AudioType } from "../../packages/contracts/src/index.js";
import { type LocalSupabase, LocalSupabaseNotRunningError, readLocalSupabase } from "../../scripts/local-supabase.js";

// Spec 008 T005: the local Supabase's addresses and keys, read once and handed to the integration tests with
// `inject`. It applies no change file: `pnpm test:integration` runs `db:migrate` first (FR-010).
// Spec 011 T004: with the storage's S3 settings, once both buckets of supabase/config.toml are there.
// Spec 012 T008: and once the private bucket takes audio, as supabase/config.toml now says.
declare module "vitest" {
  export interface ProvidedContext {
    localSupabase: LocalSupabase & { storage: NonNullable<LocalSupabase["storage"]> };
  }
}

const ORIGINAL_BUCKET = "media-original";
const BUCKETS = [ORIGINAL_BUCKET, "media-public"];
const SEED_BUCKETS = "pnpm exec supabase seed buckets";

// As LocalSupabaseNotRunningError: Vitest hides the message of an error from a globalSetup when it prints its stack.
class LocalStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.stack = `${this.name}: ${this.message}`;
  }
}

class MissingBucketsError extends LocalStorageError {
  constructor() {
    super(
      `The storage buckets media-original and media-public of supabase/config.toml are missing. Create them with: ${SEED_BUCKETS}`,
    );
  }
}

class BucketWithoutAudioError extends LocalStorageError {
  constructor() {
    super(
      `The storage bucket media-original does not take audio, as supabase/config.toml says it does. Update it with: ${SEED_BUCKETS}`,
    );
  }
}

type Bucket = { allowed_mime_types: string[] | null };

// The storage's own API answers a bucket only to the service role; `undefined` when there is no such bucket.
async function bucketOf({ apiUrl, serviceRoleKey }: LocalSupabase, bucket: string) {
  const response = await fetch(`${apiUrl}/storage/v1/bucket/${bucket}`, {
    headers: { authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey },
  });
  return response.ok ? ((await response.json()) as Bucket) : undefined;
}

export const setup = async (project: TestProject) => {
  const localSupabase = readLocalSupabase();
  const { storage } = localSupabase;
  if (!storage) throw new LocalSupabaseNotRunningError();
  const [original, ...others] = await Promise.all(BUCKETS.map((bucket) => bucketOf(localSupabase, bucket)));
  if (original === undefined || others.includes(undefined)) throw new MissingBucketsError();
  if (!original.allowed_mime_types?.includes(AudioType.Mpeg)) throw new BucketWithoutAudioError();
  project.provide("localSupabase", { ...localSupabase, storage });
};
