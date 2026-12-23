import { spawnSync } from "node:child_process";

import { SettingName } from "../apps/api/src/enums/index.js";
import { COPY_BUCKET } from "../apps/api/src/media/buckets.js";
import type { StorageSettings } from "../apps/api/src/settings.js";

// The local Supabase at run time (spec 008, FR-011, FR-012). `supabase status -o json` prints keys, so no failure
// ever carries its output: the error holds the start hint and nothing else.

export type StatusRun = { exitCode: number | null; stdout: string };

export type LocalSupabase = {
  databaseUrl: string;
  restUrl: string;
  // The sign-in service and Mailpit, where the local sign-in emails arrive (spec 009).
  apiUrl: string;
  mailUrl: string;
  anonKey: string;
  // Secret: for the tests' admin requests to the sign-in service only; it is one of the secretValues.
  serviceRoleKey: string;
  // The values the website's build must not hold: the keys and the database url. The anon key and the REST url are public.
  secretValues: string[];
  // The storage's S3 API (spec 011), when the status has it; its secret key is one of the secretValues.
  storage: StorageSettings | undefined;
};

export class LocalSupabaseNotRunningError extends Error {
  constructor() {
    super("The local Supabase is not running. Start it with: pnpm exec supabase start");
    // The message is all a person needs. Vitest 5.0.5 ends in "code.charCodeAt is not a function" (vite 8.3.6, source
    // map of the module runner) when it prints the stack of any error from a globalSetup, and hides this message.
    this.stack = `${this.name}: ${this.message}`;
  }
}

const SECRET_FIELDS = ["SERVICE_ROLE_KEY", "SECRET_KEY", "S3_PROTOCOL_ACCESS_KEY_SECRET", "JWT_SECRET"] as const;

// Where the public bucket serves its copies, under the API's address.
const MEDIA_PUBLIC_PATH = `/storage/v1/object/public/${COPY_BUCKET}`;

// The CLI by name from PATH (pnpm puts node_modules/.bin there), told not to track or check for updates.
function runSupabaseStatus(): StatusRun {
  const result = spawnSync("supabase", ["status", "-o", "json"], {
    encoding: "utf8",
    env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_NO_UPDATE_NOTIFIER: "1" },
  });
  return { exitCode: result.status, stdout: result.stdout };
}

function parseStatus(run: StatusRun): Record<string, unknown> {
  if (run.exitCode !== 0) throw new LocalSupabaseNotRunningError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(run.stdout);
  } catch {
    throw new LocalSupabaseNotRunningError(); // the parse error may quote the output
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new LocalSupabaseNotRunningError();
  return Object.fromEntries(Object.entries(parsed));
}

export function readLocalSupabase(runStatus: () => StatusRun = runSupabaseStatus): LocalSupabase {
  const status = parseStatus(runStatus());
  const valueOf = (name: string) => {
    const value = status[name];
    return typeof value === "string" && value !== "" ? value : undefined;
  };
  const field = (name: string) => {
    const value = valueOf(name);
    if (value === undefined) throw new LocalSupabaseNotRunningError();
    return value;
  };
  const databaseUrl = field("DB_URL");
  const apiUrl = field("API_URL");
  const s3Url = valueOf("STORAGE_S3_URL");
  const region = valueOf("S3_PROTOCOL_REGION");
  const accessKeyId = valueOf("S3_PROTOCOL_ACCESS_KEY_ID");
  const storage =
    s3Url && region && accessKeyId
      ? {
          s3Url,
          region,
          accessKeyId,
          secretAccessKey: field("S3_PROTOCOL_ACCESS_KEY_SECRET"),
          publicUrl: `${apiUrl}${MEDIA_PUBLIC_PATH}`,
        }
      : undefined;
  return {
    databaseUrl,
    restUrl: field("REST_URL"),
    apiUrl,
    mailUrl: field("MAILPIT_URL"),
    anonKey: field("ANON_KEY"),
    serviceRoleKey: field("SERVICE_ROLE_KEY"),
    secretValues: [...SECRET_FIELDS.map(field), databaseUrl],
    storage,
  };
}

/** The storage's settings by the names the API server reads. */
export const storageEnvironmentOf = ({ s3Url, region, accessKeyId, secretAccessKey, publicUrl }: StorageSettings) => ({
  [SettingName.StorageS3Url]: s3Url,
  [SettingName.StorageS3Region]: region,
  [SettingName.StorageS3AccessKeyId]: accessKeyId,
  [SettingName.StorageS3SecretAccessKey]: secretAccessKey,
  [SettingName.MediaPublicUrl]: publicUrl,
});
