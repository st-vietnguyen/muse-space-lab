import { existsSync } from "node:fs";
import { inspect } from "node:util";

import { afterEach, describe, expect, test } from "vitest";

import { readLocalSupabase, type StatusRun } from "../../scripts/local-supabase.js";
import { envWithToolsFirst, removeTempDirs, tempDir, writeTool } from "../hooks/git-repos.mjs";
import { ROOT, runTsx } from "../support/processes.js";

// Spec 008 T004: the local Supabase at run time (FR-011, FR-012). `runStatus` answers what `supabase status -o json`
// printed; here it is a fake, and a stub `supabase` on PATH for the script run as a real process. A failure never
// prints the status output, because it holds keys.
// The fake's answer is `{ exitCode, stdout }` (plan.md does not name the shape of runStatus' result).
// Spec 011 T004: the S3 address, region and keys of the storage, given to a command only with `--with-storage`.

const SCRIPT_FILE = "scripts/with-local-supabase.ts";
const PROCESS_TIME_LIMIT_MS = 30_000;
const TEST_TIME_LIMIT_MS = 40_000;
const START_HINT = "pnpm exec supabase start";

const STATUS = {
  DB_URL: "postgresql://postgres:made-up-password@127.0.0.1:54322/postgres",
  REST_URL: "http://127.0.0.1:54321/rest/v1",
  ANON_KEY: "made-up-anon-key",
  SERVICE_ROLE_KEY: "made-up-service-role-key",
  SECRET_KEY: "made-up-secret-key",
  S3_PROTOCOL_ACCESS_KEY_SECRET: "made-up-s3-secret",
  JWT_SECRET: "made-up-jwt-secret",
  API_URL: "http://127.0.0.1:54321",
  MAILPIT_URL: "http://127.0.0.1:54324",
  STORAGE_S3_URL: "http://127.0.0.1:54321/storage/v1/s3",
  S3_PROTOCOL_REGION: "made-up-s3-region",
  S3_PROTOCOL_ACCESS_KEY_ID: "made-up-s3-access-key-id",
};
const STATUS_FIELDS = [
  "DB_URL",
  "REST_URL",
  "ANON_KEY",
  "SERVICE_ROLE_KEY",
  "SECRET_KEY",
  "S3_PROTOCOL_ACCESS_KEY_SECRET",
  "JWT_SECRET",
  "API_URL",
  "MAILPIT_URL",
] as const;
// The status fields only `--with-storage` needs; S3_PROTOCOL_ACCESS_KEY_SECRET is one of the secret values, always needed.
const STORAGE_STATUS_FIELDS = ["STORAGE_S3_URL", "S3_PROTOCOL_REGION", "S3_PROTOCOL_ACCESS_KEY_ID"] as const;
const WITH_STORAGE_FLAG = "--with-storage";
// The command's settings that hold a value of the status, without and with the flag.
const SIGN_IN_SETTING_NAMES = ["DATABASE_URL", "SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_URL"];
const STORAGE_SETTING_NAMES = [
  "MEDIA_PUBLIC_URL",
  "STORAGE_S3_ACCESS_KEY_ID",
  "STORAGE_S3_REGION",
  "STORAGE_S3_SECRET_ACCESS_KEY",
  "STORAGE_S3_URL",
];
const SECRET_VALUES = [
  STATUS.SERVICE_ROLE_KEY,
  STATUS.SECRET_KEY,
  STATUS.S3_PROTOCOL_ACCESS_KEY_SECRET,
  STATUS.JWT_SECRET,
  STATUS.DB_URL,
];

afterEach(removeTempDirs);

const answer = (exitCode: number, stdout: string) => () => ({ exitCode, stdout });

const expectNoSecret = (text: string | null) => SECRET_VALUES.forEach((secret) => expect(text).not.toContain(secret));

function messageOfFailure(runStatus: () => StatusRun) {
  try {
    readLocalSupabase(runStatus);
  } catch (error) {
    // The whole error: message, stack, `cause` and own properties, anywhere a secret could be printed from.
    return inspect(error, { depth: null });
  }
  return null;
}

function statusWithout(field: string) {
  return Object.fromEntries(Object.entries(STATUS).filter(([name]) => name !== field));
}

describe("readLocalSupabase", () => {
  test("should return the database url, the rest url, the anon key and the secret values of the status", () => {
    const result = readLocalSupabase(answer(0, JSON.stringify(STATUS)));

    expect(result.databaseUrl).toBe(STATUS.DB_URL);
    expect(result.restUrl).toBe(STATUS.REST_URL);
    expect(result.anonKey).toBe(STATUS.ANON_KEY);
    expect([...result.secretValues].sort()).toEqual([...SECRET_VALUES].sort());
  });

  test("should return the API url, the mail url and the service role key of the status", () => {
    const result = readLocalSupabase(answer(0, JSON.stringify(STATUS)));

    expect(result.apiUrl).toBe(STATUS.API_URL);
    expect(result.mailUrl).toBe(STATUS.MAILPIT_URL);
    expect(result.serviceRoleKey).toBe(STATUS.SERVICE_ROLE_KEY);
  });

  test.each([
    ["the services are stopped (exit code 1)", answer(1, JSON.stringify(STATUS))],
    ["any other non-zero exit code", answer(2, JSON.stringify(STATUS))],
    ["the output is not JSON", answer(0, `Error ${STATUS.SERVICE_ROLE_KEY} ${STATUS.DB_URL}`)],
    ["the output is empty", answer(0, "")],
    ["the output is a short text that is a secret", answer(0, STATUS.JWT_SECRET)],
    ["the output is an unterminated JSON that starts with a secret", answer(0, `{"DB_URL": "${STATUS.DB_URL}"`)],
    ["the output is JSON null", answer(0, "null")],
    ["the output is a JSON array holding a secret", answer(0, JSON.stringify([STATUS.JWT_SECRET]))],
    ["the output is a JSON string holding a secret", answer(0, JSON.stringify(STATUS.SECRET_KEY))],
    ["a field is empty", answer(0, JSON.stringify({ ...STATUS, DB_URL: "" }))],
    ["the exit code is null, even with a full status", () => ({ exitCode: null, stdout: JSON.stringify(STATUS) })],
  ])("should say to start the local Supabase and print no secret when %s", (_situation, runStatus) => {
    const message = messageOfFailure(runStatus);

    expect(message).toContain(START_HINT);
    expectNoSecret(message);
  });

  test.each(STATUS_FIELDS)(
    "should say to start the local Supabase and print no secret when the field %s is missing",
    (field) => {
      const message = messageOfFailure(answer(0, JSON.stringify(statusWithout(field))));

      expect(message).toContain(START_HINT);
      expectNoSecret(message);
    },
  );
});

// The stub answers the status JSON only for `status -o json` with both variables the CLI must get (the dev container
// sets them for every process, so the test removes them and only the default runStatus can set them).
function localSupabaseEnvironment(bin: string, extra: Record<string, string> = {}) {
  const environment: Record<string, string | undefined> = { ...envWithToolsFirst(bin), ...extra };
  delete environment.DO_NOT_TRACK;
  delete environment.SUPABASE_NO_UPDATE_NOTIFIER;
  return environment;
}

const workingStub = (bin: string, status: Record<string, string> = STATUS) =>
  writeTool(bin, "supabase", [
    'if [ "$DO_NOT_TRACK" = "1" ] && [ "$SUPABASE_NO_UPDATE_NOTIFIER" = "1" ] && [ "$1 $2 $3" = "status -o json" ]; then',
    `  echo '${JSON.stringify(status)}'`,
    "  exit 0",
    "fi",
    "exit 1",
  ]);

const runScript = (args: string[], env: Record<string, string | undefined>) =>
  runTsx({ args: [SCRIPT_FILE, ...args], env, timeLimitMs: PROCESS_TIME_LIMIT_MS });

const STATUS_VALUES = Object.values(STATUS);
const holdsStatusValue = (value: string | undefined) =>
  STATUS_VALUES.some((statusValue) => value?.includes(statusValue) === true);

// The caller's environment without any value of the status, so every one the command sees came from the script.
const callerEnvironmentOf = (bin: string) =>
  Object.fromEntries(Object.entries(localSupabaseEnvironment(bin)).filter(([, value]) => !holdsStatusValue(value)));

const namesHoldingStatusValues = (environment: Record<string, string>) =>
  Object.entries(environment)
    .filter(([, value]) => holdsStatusValue(value))
    .map(([name]) => name)
    .sort();

const PRINT_ENVIRONMENT = ["node", "-e", "console.log(JSON.stringify(process.env))"];

describe("with-local-supabase", () => {
  test(
    "should run the command with DATABASE_URL of the local Supabase, also when the caller has another one",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      workingStub(bin);

      const result = await runScript(
        ["node", "-e", "console.log(process.env.DATABASE_URL)"],
        localSupabaseEnvironment(bin, { DATABASE_URL: "postgresql://other-host/other" }),
      );

      expect(result.stdout.trim()).toBe(STATUS.DB_URL);
      expect(result.exitCode).toBe(0);
      expect(result.hasTimedOut).toBe(false);
      expectNoSecret(result.stderr);
    },
  );

  // Spec 009 T004: the server's and the website's sign-in settings; nothing else of the status, which holds keys.
  test(
    "should give the command SUPABASE_URL and VITE_SUPABASE_URL equal to API_URL and VITE_SUPABASE_ANON_KEY equal to ANON_KEY next to DATABASE_URL, also over the caller's, and no other value of the status",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      workingStub(bin);

      const result = await runScript(PRINT_ENVIRONMENT, {
        ...callerEnvironmentOf(bin),
        SUPABASE_URL: "http://other-host:1",
        VITE_SUPABASE_URL: "http://other-host:2",
        VITE_SUPABASE_ANON_KEY: "other-anon-key",
      });
      const commandEnvironment: Record<string, string> = JSON.parse(result.stdout);

      expect(result.exitCode).toBe(0);
      expect(commandEnvironment.DATABASE_URL).toBe(STATUS.DB_URL);
      expect(commandEnvironment.SUPABASE_URL).toBe(STATUS.API_URL);
      expect(commandEnvironment.VITE_SUPABASE_URL).toBe(STATUS.API_URL);
      expect(commandEnvironment.VITE_SUPABASE_ANON_KEY).toBe(STATUS.ANON_KEY);
      expect(namesHoldingStatusValues(commandEnvironment)).toEqual(SIGN_IN_SETTING_NAMES);
      expectNoSecret(result.stderr);
    },
  );

  test(
    "should give the command with --with-storage the five storage settings of the status as well, also over the caller's, and no other value of the status",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      workingStub(bin);

      const result = await runScript([WITH_STORAGE_FLAG, ...PRINT_ENVIRONMENT], {
        ...callerEnvironmentOf(bin),
        STORAGE_S3_URL: "http://other-host:3",
        STORAGE_S3_REGION: "other-region",
        STORAGE_S3_ACCESS_KEY_ID: "other-access-key-id",
        STORAGE_S3_SECRET_ACCESS_KEY: "other-secret-access-key",
        MEDIA_PUBLIC_URL: "http://other-host:4",
      });

      expect(result.exitCode).toBe(0);
      const commandEnvironment: Record<string, string> = JSON.parse(result.stdout);
      expect(commandEnvironment.DATABASE_URL).toBe(STATUS.DB_URL);
      expect(commandEnvironment.STORAGE_S3_URL).toBe(STATUS.STORAGE_S3_URL);
      expect(commandEnvironment.STORAGE_S3_REGION).toBe(STATUS.S3_PROTOCOL_REGION);
      expect(commandEnvironment.STORAGE_S3_ACCESS_KEY_ID).toBe(STATUS.S3_PROTOCOL_ACCESS_KEY_ID);
      expect(commandEnvironment.STORAGE_S3_SECRET_ACCESS_KEY).toBe(STATUS.S3_PROTOCOL_ACCESS_KEY_SECRET);
      expect(commandEnvironment.MEDIA_PUBLIC_URL).toBe(`${STATUS.API_URL}/storage/v1/object/public/media-public`);
      expect(namesHoldingStatusValues(commandEnvironment)).toEqual(
        [...SIGN_IN_SETTING_NAMES, ...STORAGE_SETTING_NAMES].sort(),
      );
      expectNoSecret(result.stderr);
    },
  );

  test.each(STORAGE_STATUS_FIELDS)(
    "should still run the command without --with-storage when the field %s is missing",
    { timeout: TEST_TIME_LIMIT_MS },
    async (field) => {
      // Passes on the current code: the script never reads the S3 fields; this guards against requiring them for every command.
      const bin = tempDir("local-supabase-bin-");
      workingStub(bin, statusWithout(field));

      const result = await runScript(
        ["node", "-e", "console.log(process.env.DATABASE_URL)"],
        localSupabaseEnvironment(bin),
      );

      expect(result.exitCode).toBe(0);
      expect(result.stdout.trim()).toBe(STATUS.DB_URL);
    },
  );

  test.each(
    STORAGE_STATUS_FIELDS.flatMap((field) => [
      { field, situation: "missing", status: statusWithout(field) },
      { field, situation: "empty", status: { ...STATUS, [field]: "" } },
    ]),
  )(
    "should stop with the start hint, print no secret and not run the command with --with-storage when the field $field is $situation",
    { timeout: TEST_TIME_LIMIT_MS },
    async ({ status }) => {
      const bin = tempDir("local-supabase-bin-");
      const markerFile = `${tempDir("local-supabase-marker-")}/ran`;
      workingStub(bin, status);

      const result = await runScript(
        [WITH_STORAGE_FLAG, "node", "-e", `require("node:fs").writeFileSync(${JSON.stringify(markerFile)}, "x")`],
        localSupabaseEnvironment(bin),
      );

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(START_HINT);
      expectNoSecret(result.stdout);
      expectNoSecret(result.stderr);
      expect(existsSync(markerFile)).toBe(false);
    },
  );

  test("should exit with the exit code of the command", { timeout: TEST_TIME_LIMIT_MS }, async () => {
    const bin = tempDir("local-supabase-bin-");
    workingStub(bin);

    const result = await runScript(["node", "-e", "process.exit(3)"], localSupabaseEnvironment(bin));

    expect(result.exitCode).toBe(3);
  });

  test(
    "should stop with the start hint, print no secret and not run the command when the status fails",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      const markerFile = `${tempDir("local-supabase-marker-")}/ran`;
      writeTool(bin, "supabase", [`echo '${JSON.stringify(STATUS)}'`, "exit 1"]);

      const result = await runScript(
        ["node", "-e", `require("node:fs").writeFileSync(${JSON.stringify(markerFile)}, "x")`],
        localSupabaseEnvironment(bin),
      );

      expect(result.exitCode).not.toBe(0);
      expect(result.exitCode).not.toBeNull();
      expect(result.stderr).toContain(START_HINT);
      expectNoSecret(result.stdout);
      expectNoSecret(result.stderr);
      expect(existsSync(markerFile)).toBe(false);
    },
  );

  test.each([{ args: [] }, { args: [WITH_STORAGE_FLAG] }])(
    "should print the usage line, exit 1 and run nothing when there is no command (arguments $args)",
    { timeout: TEST_TIME_LIMIT_MS },
    async ({ args }) => {
      const bin = tempDir("local-supabase-bin-");
      const markerFile = `${tempDir("local-supabase-marker-")}/ran`;
      writeTool(bin, "supabase", [`echo ran > '${markerFile}'`, `echo '${JSON.stringify(STATUS)}'`]);

      const result = await runScript(args, localSupabaseEnvironment(bin));

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe("Usage: with-local-supabase.ts <command…>\n");
      expect(result.stdout).toBe("");
      expect(existsSync(markerFile)).toBe(false);
    },
  );

  test(
    "should name the command and the error on stderr, exit 1 and print no secret when the command cannot be started",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      workingStub(bin);

      const result = await runScript(["no-such-command-for-the-test"], localSupabaseEnvironment(bin));

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(/^no-such-command-for-the-test did not run: .*ENOENT\n$/);
      expectNoSecret(result.stdout);
      expectNoSecret(result.stderr);
    },
  );

  test(
    "should end the integration tests with the start hint and no secret or stack error when the local Supabase is not running",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      writeTool(bin, "supabase", [`echo '${JSON.stringify(STATUS)}'`, "exit 1"]);

      const result = await runTsx({
        args: [`${ROOT}node_modules/vitest/vitest.mjs`, "run", "--project", "integration"],
        env: localSupabaseEnvironment(bin),
        timeLimitMs: PROCESS_TIME_LIMIT_MS,
      });
      const output = `${result.stdout}${result.stderr}`;

      expect(result.hasTimedOut).toBe(false);
      expect(result.exitCode).not.toBe(0);
      expect(result.exitCode).not.toBeNull();
      expect(output).toContain(START_HINT);
      expect(output).not.toContain("charCodeAt");
      expectNoSecret(output);
    },
  );

  test("should exit with code 1 when the command is killed by a signal", { timeout: TEST_TIME_LIMIT_MS }, async () => {
    // Passes on the current code: result.status is null for a killed command and `?? 1` makes it 1 (process.exit(null) would exit 0).
    const bin = tempDir("local-supabase-bin-");
    workingStub(bin);

    const result = await runScript(
      ["node", "-e", "process.kill(process.pid, 'SIGKILL')"],
      localSupabaseEnvironment(bin),
    );

    expect(result.hasTimedOut).toBe(false);
    expect(result.exitCode).toBe(1);
  });
});
