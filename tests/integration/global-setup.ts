import type { TestProject } from "vitest/node";

import { type LocalSupabase, LocalSupabaseNotRunningError, readLocalSupabase } from "../../scripts/local-supabase.js";

// Spec 008 T005: the local Supabase's addresses and keys, read once and handed to the integration tests with
// `inject`. It applies no change file: `pnpm test:integration` runs `db:migrate` first (FR-010).
// Spec 011 T004: with the storage's S3 settings, once both buckets of supabase/config.toml are there.
declare module "vitest" {
  export interface ProvidedContext {
    localSupabase: LocalSupabase & { storage: NonNullable<LocalSupabase["storage"]> };
  }
}

const BUCKETS = ["media-original", "media-public"];

class MissingBucketsError extends Error {
  constructor() {
    super(
      "The storage buckets media-original and media-public of supabase/config.toml are missing. Create them with: pnpm exec supabase seed buckets",
    );
    // As LocalSupabaseNotRunningError: Vitest hides the message of an error from a globalSetup when it prints its stack.
    this.stack = `${this.name}: ${this.message}`;
  }
}

// The storage's own API answers a bucket only to the service role.
async function hasBucket({ apiUrl, serviceRoleKey }: LocalSupabase, bucket: string) {
  const response = await fetch(`${apiUrl}/storage/v1/bucket/${bucket}`, {
    headers: { authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey },
  });
  return response.ok;
}

export const setup = async (project: TestProject) => {
  const localSupabase = readLocalSupabase();
  const { storage } = localSupabase;
  if (!storage) throw new LocalSupabaseNotRunningError();
  const found = await Promise.all(BUCKETS.map((bucket) => hasBucket(localSupabase, bucket)));
  if (found.includes(false)) throw new MissingBucketsError();
  project.provide("localSupabase", { ...localSupabase, storage });
};
