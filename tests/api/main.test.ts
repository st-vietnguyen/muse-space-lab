import { describe, expect, test } from "vitest";

import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";
import { holdPort, MAIN_FILE, MAIN_START_LIMIT_MS, MAIN_TEST_LIMIT_MS, runTsx } from "../support/processes.js";

// Spec 008 T003: main.ts stops on a bad setting with one line on stderr, nothing on stdout and exit code 1 (FR-006, FR-007).
// A server that listened before it checked would fail on the port the first test holds. The path past the settings
// (connect, listen) is proven by the integration tests (T005).
// Spec 009 T004: SUPABASE_URL is required too; each test sets every other required setting, so it names one fault.

const SUPABASE_URL = "http://127.0.0.1:54321";
const DATABASE_URL_WITH_PASSWORD = "postgresql://user:secret-password@127.0.0.1:1/d";

// The parent's environment without the server's settings, then `settings`: the dev container may set DATABASE_URL.
function environmentWith(settings: Record<string, string>) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !Object.values<string>(SettingName).includes(name)),
  );
  return { ...inherited, ...settings };
}

// Runs main.ts and waits for it to end by itself (a hanging server is killed at the time limit).
const startMain = (settings: Record<string, string>) =>
  runTsx({ args: [MAIN_FILE], env: environmentWith(settings), timeLimitMs: MAIN_START_LIMIT_MS });

describe("main.ts", () => {
  test(
    "should exit with code 1 within 10 s, print only the line naming DATABASE_URL on stderr and nothing on stdout when DATABASE_URL is missing",
    { timeout: MAIN_TEST_LIMIT_MS },
    async () => {
      const held = await holdPort();

      const result = await startMain({ PORT: String(held.port), SUPABASE_URL }).finally(held.close);

      expect(result.hasTimedOut).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.DatabaseUrl}: ${SettingFault.Missing}\n`);
      expect(result.stdout).toBe("");
    },
  );

  test(
    "should exit with code 1 and print only the line naming PORT, without its value, the password or the address, when PORT is not a number",
    { timeout: MAIN_TEST_LIMIT_MS },
    async () => {
      const result = await startMain({
        DATABASE_URL: DATABASE_URL_WITH_PASSWORD,
        PORT: "abc",
        SUPABASE_URL,
      });

      expect(result.hasTimedOut).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.Port}: ${SettingFault.Invalid}\n`);
      expect(result.stdout).toBe("");
    },
  );

  test(
    "should exit with code 1 within 10 s and print only the line naming SUPABASE_URL, without the database address, when SUPABASE_URL is missing",
    { timeout: MAIN_TEST_LIMIT_MS },
    async () => {
      const held = await holdPort();

      const result = await startMain({ DATABASE_URL: DATABASE_URL_WITH_PASSWORD, PORT: String(held.port) }).finally(
        held.close,
      );

      expect(result.hasTimedOut).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.SupabaseUrl}: ${SettingFault.Missing}\n`);
      expect(result.stderr).not.toContain("secret-password");
      expect(result.stdout).toBe("");
    },
  );
});
