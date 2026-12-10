import { describe, expect, test } from "vitest";

import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";
import { readSettings } from "../../apps/api/src/settings.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 008 T001: the server's settings, read from the environment.

const DATABASE_URL = "postgresql://u:p@h:5432/d";

describe("readSettings", () => {
  test("should give the database address with port 3001 and host 127.0.0.1 when only DATABASE_URL is set", () => {
    expect(readSettings(deepFreeze({ DATABASE_URL }))).toEqual({
      settings: { databaseUrl: DATABASE_URL, port: 3001, host: "127.0.0.1" },
    });
  });

  test("should take PORT and HOST when they are set", () => {
    expect(readSettings(deepFreeze({ DATABASE_URL, PORT: "8080", HOST: "0.0.0.0" }))).toEqual({
      settings: { databaseUrl: DATABASE_URL, port: 8080, host: "0.0.0.0" },
    });
  });

  test.each([{}, { DATABASE_URL: "" }])("should name DATABASE_URL as missing for %j", (environment) => {
    expect(readSettings(deepFreeze(environment))).toEqual({
      fault: SettingFault.Missing,
      setting: SettingName.DatabaseUrl,
    });
  });

  test.each(["0", "65536", "80.5", "abc", "", "-1", "0x50", "1e3", " 80", "+80"])(
    "should name PORT as invalid for %j",
    (port) => {
      expect(readSettings(deepFreeze({ DATABASE_URL, PORT: port }))).toEqual({
        fault: SettingFault.Invalid,
        setting: SettingName.Port,
      });
    },
  );

  test.each([
    ["1", 1],
    ["65535", 65535],
  ])("should accept PORT %s", (port, expected) => {
    expect(readSettings(deepFreeze({ DATABASE_URL, PORT: port }))).toEqual({
      settings: { databaseUrl: DATABASE_URL, port: expected, host: "127.0.0.1" },
    });
  });

  test("should name HOST as invalid when it is empty, not use the default", () => {
    expect(readSettings(deepFreeze({ DATABASE_URL, HOST: "" }))).toEqual({
      fault: SettingFault.Invalid,
      setting: SettingName.Host,
    });
  });

  test("should keep every value of the environment out of a fault", () => {
    const result = readSettings(deepFreeze({ DATABASE_URL: "postgresql://user:secret-password@h/d", PORT: "abc" }));

    expect(result).toEqual({ fault: SettingFault.Invalid, setting: SettingName.Port });
    expect(JSON.stringify(result)).not.toContain("secret-password");
    expect(JSON.stringify(result)).not.toContain("abc");
  });
});

describe("SettingName", () => {
  test("should name exactly the three settings, none with a VITE_ prefix", () => {
    expect(Object.values(SettingName).sort()).toEqual(["DATABASE_URL", "HOST", "PORT"]);
  });
});
