import { afterEach, describe, expect, inject, test } from "vitest";

import { creatorStore } from "../../apps/api/src/creators/creators.js";
import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";
import { environmentWith, runTsx } from "../support/processes.js";
import { trackedEmails } from "./auth-support.js";
import { useLocalDatabase } from "./support.js";

// Spec 009 T005: the owner's command for the invitation list, run with tsx against the local database (FR-017). It
// needs only DATABASE_URL: the parent's server settings are removed and no SUPABASE_URL is given. It prints what it did
// on stdout and exits 0, or says what is wrong on stderr and exits 1; it closes its connection, so it ends by itself.
// Every address is new to this run, and its invitation is removed after the test.

const COMMAND_FILE = "apps/api/src/invitations-command.ts";
// One run of the command, and a test of up to four runs.
const COMMAND_LIMIT_MS = 10_000;
const COMMAND_TEST_LIMIT_MS = COMMAND_LIMIT_MS * 4;
const NOT_AN_EMAIL = "not-an-email";
// A database address with a password, on a port where nothing listens (port 1, as in tests/integration/health.test.ts).
const DATABASE_PASSWORD = "secret-password";
const NOTHING_LISTENS_URL = `postgresql://postgres:${DATABASE_PASSWORD}@127.0.0.1:1/postgres`;
// A password with an unencoded "/": the address is then read with part of the password as its host, which a driver's
// error names ("getaddrinfo ENOTFOUND postgres:sec").
const PASSWORD_PART = "sec";
const SLASH_PASSWORD_URL = `postgresql://postgres:${PASSWORD_PART}/ret@127.0.0.1:1/postgres`;
const DATABASE_FAILURE_LINE = "Could not reach the database at DATABASE_URL.\n";

const connection = useLocalDatabase();
const { newEmail, takeUsedEmails } = trackedEmails();

afterEach(async () => {
  const store = creatorStore(connection.database);
  await Promise.all(takeUsedEmails().map((email) => store.removeInvitation(email)));
});

// Runs the command with `settings` as the only server settings, by default the local database's address.
const runCommand = (
  args: string[],
  settings: Record<string, string> = { DATABASE_URL: inject("localSupabase").databaseUrl },
) => runTsx({ args: [COMMAND_FILE, ...args], env: environmentWith(settings), timeLimitMs: COMMAND_LIMIT_MS });

// A run that ended by itself with exit code 0, what it printed on stdout, and nothing on stderr.
async function succeeded(args: string[]) {
  const result = await runCommand(args);
  expect(result.hasTimedOut).toBe(false);
  expect(result.stderr).toBe("");
  expect(result.exitCode).toBe(0);
  return result.stdout;
}

const listedLines = async () => (await succeeded(["list"])).split("\n");

describe("the invitations command", () => {
  test(
    "should add a new email with exit code 0 and say so, and then list it on a line of its own",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const email = newEmail("command-add");

      expect(await succeeded(["add", email])).toBe(`${email} was added to the invitation list.\n`);
      expect(await listedLines()).toContain(email);
    },
  );

  test(
    "should exit 0 and say the email was already invited when it is added again in upper case",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const email = newEmail("command-again");
      await succeeded(["add", email]);

      expect(await succeeded(["add", email.toUpperCase()])).toBe(`${email} was already invited.\n`);
      expect((await listedLines()).filter((line) => line.toLowerCase() === email)).toEqual([email]);
    },
  );

  test(
    "should add a new address given in capitals with spaces around it, and list it in lower case without the spaces",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const email = newEmail("command-mixed");

      expect(await succeeded(["add", `  ${email.toUpperCase()}  `])).toBe(
        `${email} was added to the invitation list.\n`,
      );
      expect(await listedLines()).toContain(email);
    },
  );

  test(
    "should remove an invited email with exit code 0 and say so, and then no longer list it",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const email = newEmail("command-remove");
      await succeeded(["add", email]);

      expect(await succeeded(["remove", email])).toBe(`${email} was removed from the invitation list.\n`);
      expect(await listedLines()).not.toContain(email);
    },
  );

  test(
    "should exit 0 and say the email was not invited when it is removed again",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const email = newEmail("command-remove-again");
      await succeeded(["add", email]);
      await succeeded(["remove", email]);

      expect(await succeeded(["remove", email])).toBe(`${email} was not invited.\n`);
    },
  );

  test(
    "should exit 1 and say the address is not an email, leaving the list unchanged, when adding something that is not an email",
    { timeout: COMMAND_TEST_LIMIT_MS },
    async () => {
      const before = await listedLines();

      const result = await runCommand(["add", NOT_AN_EMAIL]);

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`${NOT_AN_EMAIL} is not an email address.\n`);
      expect(result.stdout).toBe("");
      expect(await listedLines()).toEqual(before);
    },
  );

  test(
    "should exit 1 and print the usage on stderr when given no arguments",
    { timeout: COMMAND_LIMIT_MS },
    async () => {
      const result = await runCommand([]);

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(/^Usage: /);
      expect(result.stderr).toContain("add <email>");
      expect(result.stderr).toContain("remove <email>");
      expect(result.stderr).toContain("list");
      expect(result.stdout).toBe("");
    },
  );

  test.each<{ case: string; settings: Record<string, string> }>([
    { case: "missing", settings: {} },
    { case: "empty", settings: { DATABASE_URL: "" } },
  ])(
    "should exit 1 and print only the line naming DATABASE_URL, without any value, when DATABASE_URL is $case",
    { timeout: COMMAND_LIMIT_MS },
    async ({ settings }) => {
      const result = await runCommand(["list"], settings);

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.DatabaseUrl}: ${SettingFault.Missing}\n`);
      expect(result.stdout).toBe("");
    },
  );

  test(
    "should exit 1 without the password in its output when nothing listens at the DATABASE_URL",
    { timeout: COMMAND_LIMIT_MS },
    async () => {
      const result = await runCommand(["list"], { DATABASE_URL: NOTHING_LISTENS_URL });

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).not.toContain(DATABASE_PASSWORD);
      expect(result.stdout).not.toContain(DATABASE_PASSWORD);
    },
  );

  test(
    "should exit 1 with only the fixed line naming DATABASE_URL when a password with an unencoded slash makes it unreachable",
    { timeout: COMMAND_LIMIT_MS },
    async () => {
      const result = await runCommand(["list"], { DATABASE_URL: SLASH_PASSWORD_URL });

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(DATABASE_FAILURE_LINE);
      expect(result.stderr).not.toContain(PASSWORD_PART);
      expect(result.stdout).not.toContain(PASSWORD_PART);
    },
  );
});
