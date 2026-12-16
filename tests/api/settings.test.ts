import { describe, expect, test } from "vitest";

import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";
import { readSettings, settingFaultLine } from "../../apps/api/src/settings.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 008 T001: the server's settings, read from the environment. Spec 009 T004: the sign-in service's address
// (required) and the website's origin (with a default). Spec 010 T001: the line naming a refused setting, which the
// server and the owner's command both write. Spec 011 T004: the five settings of the storage (required; a fault
// names one, never a value).

const DATABASE_URL = "postgresql://u:p@h:5432/d";
const SUPABASE_URL = "http://127.0.0.1:54321";
const DEFAULT_WEB_ORIGIN = "http://localhost:5173";
const STORAGE_ENVIRONMENT = {
  STORAGE_S3_URL: "http://127.0.0.1:54321/storage/v1/s3",
  STORAGE_S3_REGION: "made-up-region",
  STORAGE_S3_ACCESS_KEY_ID: "made-up-access-key-id",
  STORAGE_S3_SECRET_ACCESS_KEY: "made-up-secret-access-key",
  MEDIA_PUBLIC_URL: "http://127.0.0.1:54321/storage/v1/object/public/media-public",
};
const STORAGE_SETTINGS = {
  s3Url: STORAGE_ENVIRONMENT.STORAGE_S3_URL,
  region: STORAGE_ENVIRONMENT.STORAGE_S3_REGION,
  accessKeyId: STORAGE_ENVIRONMENT.STORAGE_S3_ACCESS_KEY_ID,
  secretAccessKey: STORAGE_ENVIRONMENT.STORAGE_S3_SECRET_ACCESS_KEY,
  publicUrl: STORAGE_ENVIRONMENT.MEDIA_PUBLIC_URL,
};
const STORAGE_SETTING_NAMES = [
  "STORAGE_S3_URL",
  "STORAGE_S3_REGION",
  "STORAGE_S3_ACCESS_KEY_ID",
  "STORAGE_S3_SECRET_ACCESS_KEY",
  "MEDIA_PUBLIC_URL",
] as const;
const STORAGE_URL_SETTING_NAMES = ["STORAGE_S3_URL", "MEDIA_PUBLIC_URL"] as const;
// The seven required settings; each test changes one setting from here.
const REQUIRED = { DATABASE_URL, SUPABASE_URL, ...STORAGE_ENVIRONMENT };

describe("readSettings", () => {
  test("should give the database address with port 3001, host 127.0.0.1 and the default website origin, and the storage settings, when only the required settings are set", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED }))).toEqual({
      settings: {
        databaseUrl: DATABASE_URL,
        port: 3001,
        host: "127.0.0.1",
        supabaseUrl: SUPABASE_URL,
        webOrigin: DEFAULT_WEB_ORIGIN,
        storage: STORAGE_SETTINGS,
      },
    });
  });

  test("should take PORT and HOST when they are set", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED, PORT: "8080", HOST: "0.0.0.0" }))).toEqual({
      settings: {
        databaseUrl: DATABASE_URL,
        port: 8080,
        host: "0.0.0.0",
        supabaseUrl: SUPABASE_URL,
        webOrigin: DEFAULT_WEB_ORIGIN,
        storage: STORAGE_SETTINGS,
      },
    });
  });

  test.each([{ SUPABASE_URL }, { DATABASE_URL: "", SUPABASE_URL }])(
    "should name DATABASE_URL as missing for %j",
    (environment) => {
      expect(readSettings(deepFreeze(environment))).toEqual({
        fault: SettingFault.Missing,
        setting: SettingName.DatabaseUrl,
      });
    },
  );

  test.each(["0", "65536", "80.5", "abc", "", "-1", "0x50", "1e3", " 80", "+80"])(
    "should name PORT as invalid for %j",
    (port) => {
      expect(readSettings(deepFreeze({ ...REQUIRED, PORT: port }))).toEqual({
        fault: SettingFault.Invalid,
        setting: SettingName.Port,
      });
    },
  );

  test.each([
    ["1", 1],
    ["65535", 65535],
  ])("should accept PORT %s", (port, expected) => {
    expect(readSettings(deepFreeze({ ...REQUIRED, PORT: port }))).toEqual({
      settings: {
        databaseUrl: DATABASE_URL,
        port: expected,
        host: "127.0.0.1",
        supabaseUrl: SUPABASE_URL,
        webOrigin: DEFAULT_WEB_ORIGIN,
        storage: STORAGE_SETTINGS,
      },
    });
  });

  test("should name HOST as invalid when it is empty, not use the default", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED, HOST: "" }))).toEqual({
      fault: SettingFault.Invalid,
      setting: SettingName.Host,
    });
  });

  test("should keep every value of the environment out of a fault", () => {
    const result = readSettings(
      deepFreeze({ ...REQUIRED, DATABASE_URL: "postgresql://user:secret-password@h/d", PORT: "abc" }),
    );

    expect(result).toEqual({ fault: SettingFault.Invalid, setting: SettingName.Port });
    expect(JSON.stringify(result)).not.toContain("secret-password");
    expect(JSON.stringify(result)).not.toContain("abc");
  });

  test.each([{ DATABASE_URL }, { DATABASE_URL, SUPABASE_URL: "" }])(
    "should name SUPABASE_URL as missing for %j",
    (environment) => {
      expect(readSettings(deepFreeze(environment))).toEqual({
        fault: SettingFault.Missing,
        setting: SettingName.SupabaseUrl,
      });
    },
  );

  test("should name SUPABASE_URL as invalid when it is not a URL", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED, SUPABASE_URL: "abc" }))).toEqual({
      fault: SettingFault.Invalid,
      setting: SettingName.SupabaseUrl,
    });
  });

  test("should take WEB_ORIGIN when it is set", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED, WEB_ORIGIN: "https://studio.example.com" }))).toEqual({
      settings: {
        databaseUrl: DATABASE_URL,
        port: 3001,
        host: "127.0.0.1",
        supabaseUrl: SUPABASE_URL,
        webOrigin: "https://studio.example.com",
        storage: STORAGE_SETTINGS,
      },
    });
  });

  test.each(["", "abc"])("should name WEB_ORIGIN as invalid for %j, not use the default", (webOrigin) => {
    expect(readSettings(deepFreeze({ ...REQUIRED, WEB_ORIGIN: webOrigin }))).toEqual({
      fault: SettingFault.Invalid,
      setting: SettingName.WebOrigin,
    });
  });

  test.each([SettingName.SupabaseUrl, SettingName.WebOrigin])(
    "should keep every value of the environment out of the fault for an invalid %s",
    (setting) => {
      const result = readSettings(
        deepFreeze({ ...REQUIRED, DATABASE_URL: "postgresql://user:secret-password@h/d", [setting]: "secret-value" }),
      );

      expect(result).toEqual({ fault: SettingFault.Invalid, setting });
      expect(JSON.stringify(result)).not.toContain("secret-password");
      expect(JSON.stringify(result)).not.toContain("secret-value");
    },
  );
});

describe("readSettings for the storage", () => {
  const requiredWithout = (name: string) =>
    Object.fromEntries(Object.entries(REQUIRED).filter(([settingName]) => settingName !== name));

  test.each(STORAGE_SETTING_NAMES)("should name %s as missing when it is unset", (name) => {
    expect(readSettings(deepFreeze(requiredWithout(name)))).toEqual({ fault: SettingFault.Missing, setting: name });
  });

  test.each(STORAGE_SETTING_NAMES)("should name %s as missing when it is empty", (name) => {
    expect(readSettings(deepFreeze({ ...REQUIRED, [name]: "" }))).toEqual({
      fault: SettingFault.Missing,
      setting: name,
    });
  });

  test.each(STORAGE_URL_SETTING_NAMES)(
    "should name %s as invalid when it is not a URL, and keep every value of the environment out of the fault",
    (name) => {
      const result = readSettings(deepFreeze({ ...REQUIRED, [name]: "secret-value" }));
      const faultText = JSON.stringify(result);

      expect(result).toEqual({ fault: SettingFault.Invalid, setting: name });
      expect(faultText).not.toContain("secret-value");
      expect(faultText).not.toContain(STORAGE_ENVIRONMENT.STORAGE_S3_SECRET_ACCESS_KEY);
      expect(faultText).not.toContain(STORAGE_ENVIRONMENT.STORAGE_S3_ACCESS_KEY_ID);
    },
  );
});

describe("settingFaultLine", () => {
  test.each([
    { setting: SettingName.DatabaseUrl, fault: SettingFault.Missing, line: "Setting DATABASE_URL: missing\n" },
    { setting: SettingName.Port, fault: SettingFault.Invalid, line: "Setting PORT: invalid\n" },
  ])(
    "should give exactly the line 'Setting $setting: $fault' and a line break when $setting is $fault",
    ({ setting, fault, line }) => {
      expect(settingFaultLine(deepFreeze({ setting, fault }))).toBe(line);
    },
  );
});

describe("SettingName", () => {
  test("should name exactly the ten settings, none with a VITE_ prefix", () => {
    expect(Object.values(SettingName).sort()).toEqual([
      "DATABASE_URL",
      "HOST",
      "MEDIA_PUBLIC_URL",
      "PORT",
      "STORAGE_S3_ACCESS_KEY_ID",
      "STORAGE_S3_REGION",
      "STORAGE_S3_SECRET_ACCESS_KEY",
      "STORAGE_S3_URL",
      "SUPABASE_URL",
      "WEB_ORIGIN",
    ]);
  });
});
