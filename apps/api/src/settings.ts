import { z } from "zod";

import { SettingFault, SettingName } from "./enums/index.js";

const DEFAULT_PORT = "3001";
const DEFAULT_HOST = "127.0.0.1";
const MAX_PORT = 65535;

const settingsSchema = z
  .object({
    [SettingName.DatabaseUrl]: z.string().min(1),
    [SettingName.Port]: z
      .string()
      .regex(/^\d+$/)
      .default(DEFAULT_PORT)
      .transform(Number)
      .pipe(z.int().min(1).max(MAX_PORT)),
    // An empty host would listen on every interface, so it is a fault, not the default.
    [SettingName.Host]: z.string().min(1).default(DEFAULT_HOST),
  })
  .transform((environment) => ({
    databaseUrl: environment[SettingName.DatabaseUrl],
    port: environment[SettingName.Port],
    host: environment[SettingName.Host],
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
  return { fault: setting === SettingName.DatabaseUrl ? SettingFault.Missing : SettingFault.Invalid, setting };
}
