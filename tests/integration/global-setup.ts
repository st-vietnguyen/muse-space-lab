import type { TestProject } from "vitest/node";

import { readLocalSupabase } from "../../scripts/local-supabase.js";

// Spec 008 T005: the local Supabase's addresses and keys, read once and handed to the integration tests with
// `inject`. It applies no change file: `pnpm test:integration` runs `db:migrate` first (FR-010).
declare module "vitest" {
  export interface ProvidedContext {
    localSupabase: ReturnType<typeof readLocalSupabase>;
  }
}

export const setup = (project: TestProject) => {
  project.provide("localSupabase", readLocalSupabase());
};
