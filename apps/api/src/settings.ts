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
});

const settingsSchema = environmentSchema.transform((environment) => ({
  databaseUrl: environment[SettingName.DatabaseUrl],
  port: environment[SettingName.Port],
  host: environment[SettingName.Host],
  supabaseUrl: environment[SettingName.SupabaseUrl],
  webOrigin: environment[SettingName.WebOrigin],
}));

export type Settings = z.output<typeof settingsSchema>;

export type SettingsResult = { settings: Settings } | { fault: SettingFault; setting: SettingName };

/** Checks the environment; a fault holds the setting's name and a code, never a value (FR-007). */
export function readSettings(environment: Readonly<Record<string, string | undefined>>): SettingsResult {
  const result = settingsSchema.safeParse(environment);
  if (result.success) {
    return { settings: result.data };
  }
  const [issue] = result.error.issues;
  const setting = Object.values(SettingName).find((name) => name === issue?.path[0]) ?? SettingName.DatabaseUrl;
  // A setting without a default fails when unset: unset or empty, it is missing; any other refused value is invalid.
  const isRequired = !environmentSchema.shape[setting].safeParse(undefined).success;
  const isMissing = isRequired && !environment[setting];
  return { fault: isMissing ? SettingFault.Missing : SettingFault.Invalid, setting };
}
