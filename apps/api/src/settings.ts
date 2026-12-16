import { z } from "zod";

import { SettingFault, SettingName } from "./enums/index.js";

const DEFAULT_PORT = "3001";
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_WEB_ORIGIN = "http://localhost:5173";
const MAX_PORT = 65535;

const environmentSchema = z.object({
  [SettingName.DatabaseUrl]: z.string().min(1),
  [SettingName.Port]: z
    .string()
    .regex(/^\d+$/)
    .default(DEFAULT_PORT)
    .transform(Number)
    .pipe(z.int().min(1).max(MAX_PORT)),
  // An empty host would listen on every interface, so it is a fault, not the default.
  [SettingName.Host]: z.string().min(1).default(DEFAULT_HOST),
  // The sign-in service, whose public keys check the tokens (spec 009).
  [SettingName.SupabaseUrl]: z.url(),
  // The only origin whose pages may read the server's answers in a browser (spec 009, FR-016).
  [SettingName.WebOrigin]: z.url().default(DEFAULT_WEB_ORIGIN),
  // The storage's S3 API, where uploads go and copies are written (spec 011). The secret key stays on the server.
  [SettingName.StorageS3Url]: z.url(),
  [SettingName.StorageS3Region]: z.string().min(1),
  [SettingName.StorageS3AccessKeyId]: z.string().min(1),
  [SettingName.StorageS3SecretAccessKey]: z.string().min(1),
  // Where pages read the public bucket's copies.
  [SettingName.MediaPublicUrl]: z.url(),
});

const settingsSchema = environmentSchema.transform((environment) => ({
  databaseUrl: environment[SettingName.DatabaseUrl],
  port: environment[SettingName.Port],
  host: environment[SettingName.Host],
  supabaseUrl: environment[SettingName.SupabaseUrl],
  webOrigin: environment[SettingName.WebOrigin],
  storage: {
    s3Url: environment[SettingName.StorageS3Url],
    region: environment[SettingName.StorageS3Region],
    accessKeyId: environment[SettingName.StorageS3AccessKeyId],
    secretAccessKey: environment[SettingName.StorageS3SecretAccessKey],
    publicUrl: environment[SettingName.MediaPublicUrl],
  },
}));

// Only the database's address, for the owner's command, which needs no other setting (spec 009, FR-017).
const databaseUrlSchema = environmentSchema
  .pick({ [SettingName.DatabaseUrl]: true })
  .transform((environment) => environment[SettingName.DatabaseUrl]);

export type Settings = z.output<typeof settingsSchema>;

/** The storage's address, region and keys, and where its copies are read. */
export type StorageSettings = Settings["storage"];

type Environment = Readonly<Record<string, string | undefined>>;
type SettingFaultResult = { fault: SettingFault; setting: SettingName };

export type SettingsResult = { settings: Settings } | SettingFaultResult;

// The first refused setting: its name and a code, never a value (FR-007).
function faultOf(error: z.ZodError, environment: Environment): SettingFaultResult {
  const [issue] = error.issues;
  const setting = Object.values(SettingName).find((name) => name === issue?.path[0]) ?? SettingName.DatabaseUrl;
  // A setting without a default fails when unset: unset or empty, it is missing; any other refused value is invalid.
  const isRequired = !environmentSchema.shape[setting].safeParse(undefined).success;
  const isMissing = isRequired && !environment[setting];
  return { fault: isMissing ? SettingFault.Missing : SettingFault.Invalid, setting };
}

/** The line a process writes for a refused setting. */
export const settingFaultLine = ({ setting, fault }: SettingFaultResult) => `Setting ${setting}: ${fault}\n`;

/** Checks the environment; a fault holds the setting's name and a code, never a value (FR-007). */
export function readSettings(environment: Environment): SettingsResult {
  const result = settingsSchema.safeParse(environment);
  return result.success ? { settings: result.data } : faultOf(result.error, environment);
}

/** Checks only DATABASE_URL, by the same rule as `readSettings`. */
export function readDatabaseUrl(environment: Environment): { databaseUrl: string } | SettingFaultResult {
  const result = databaseUrlSchema.safeParse(environment);
  return result.success ? { databaseUrl: result.data } : faultOf(result.error, environment);
}
