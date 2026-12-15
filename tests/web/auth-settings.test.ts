import { describe, expect, test } from "vitest";

import { readAuthSettings } from "../../apps/web/src/auth/auth-settings.js";

// Spec 009 FR-021 (plan, "The website"): the website signs in only when it was built with the sign-in service's address,
// its public key and the server's address; without any one of them, sign-in is not available. Shape decided by the
// tests: `{ supabaseUrl, anonKey, apiUrl }`, or null.

const ENVIRONMENT = {
  VITE_SUPABASE_URL: "http://sign-in.example",
  VITE_SUPABASE_ANON_KEY: "a-public-key",
  VITE_API_URL: "http://api.example",
};

const SETTING_NAMES = ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_API_URL"] as const;

describe("readAuthSettings", () => {
  test("should give the three settings when all three are set", () => {
    expect(readAuthSettings(ENVIRONMENT)).toStrictEqual({
      supabaseUrl: "http://sign-in.example",
      anonKey: "a-public-key",
      apiUrl: "http://api.example",
    });
  });

  test("should give the three settings next to the other values Vite puts in the environment", () => {
    expect(readAuthSettings({ ...ENVIRONMENT, MODE: "production", DEV: false })).toStrictEqual({
      supabaseUrl: "http://sign-in.example",
      anonKey: "a-public-key",
      apiUrl: "http://api.example",
    });
  });

  test.each(SETTING_NAMES)("should give none when %s is missing", (name) => {
    const environment: Record<string, string> = { ...ENVIRONMENT };
    delete environment[name];

    expect(readAuthSettings(environment)).toBeNull();
  });

  test.each(SETTING_NAMES)("should give none when %s is empty", (name) => {
    expect(readAuthSettings({ ...ENVIRONMENT, [name]: "" })).toBeNull();
  });

  test("should give none when nothing is set", () => {
    expect(readAuthSettings({})).toBeNull();
  });
});
