import { describe, expect, test } from "vitest";

import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";
import { readSettings, settingFaultLine } from "../../apps/api/src/settings.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 008 T001: the server's settings, read from the environment. Spec 009 T004: the sign-in service's address
// (required) and the website's origin (with a default). Spec 010 T001: the line naming a refused setting, which the
// server and the owner's command both write.

const DATABASE_URL = "postgresql://u:p@h:5432/d";
const SUPABASE_URL = "http://127.0.0.1:54321";
const DEFAULT_WEB_ORIGIN = "http://localhost:5173";
// The two required settings; each test changes one setting from here.
const REQUIRED = { DATABASE_URL, SUPABASE_URL };

describe("readSettings", () => {
  test("should give the database address with port 3001, host 127.0.0.1 and the default website origin when only DATABASE_URL and SUPABASE_URL are set", () => {
    expect(readSettings(deepFreeze({ ...REQUIRED }))).toEqual({
      settings: {
        databaseUrl: DATABASE_URL,
        port: 3001,
        host: "127.0.0.1",
        supabaseUrl: SUPABASE_URL,
        webOrigin: DEFAULT_WEB_ORIGIN,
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
  test("should name exactly the five settings, none with a VITE_ prefix", () => {
    expect(Object.values(SettingName).sort()).toEqual(["DATABASE_URL", "HOST", "PORT", "SUPABASE_URL", "WEB_ORIGIN"]);
  });
});
