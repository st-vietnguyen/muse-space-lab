import { existsSync } from "node:fs";
import { inspect } from "node:util";

import { afterEach, describe, expect, test } from "vitest";

import { readLocalSupabase } from "../../scripts/local-supabase.js";
import { envWithToolsFirst, removeTempDirs, tempDir, writeTool } from "../hooks/git-repos.mjs";
import { ROOT, runTsx } from "../support/processes.js";

// Spec 008 T004: the local Supabase at run time (FR-011, FR-012). `runStatus` answers what `supabase status -o json`
// printed; here it is a fake, and a stub `supabase` on PATH for the script run as a real process. A failure never
// prints the status output, because it holds keys.
// The fake's answer is `{ exitCode, stdout }` (plan.md does not name the shape of runStatus' result).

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
};
const STATUS_FIELDS = [
  "DB_URL",
  "REST_URL",
  "ANON_KEY",
  "SERVICE_ROLE_KEY",
  "SECRET_KEY",
  "S3_PROTOCOL_ACCESS_KEY_SECRET",
  "JWT_SECRET",
] as const;
const SECRET_VALUES = [
  STATUS.SERVICE_ROLE_KEY,
  STATUS.SECRET_KEY,
  STATUS.S3_PROTOCOL_ACCESS_KEY_SECRET,
  STATUS.JWT_SECRET,
  STATUS.DB_URL,
];

afterEach(removeTempDirs);

const answer = (exitCode: number, stdout: string) => () => ({ exitCode, stdout });

function messageOfFailure(runStatus: () => { exitCode: number | null; stdout: string }) {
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
  ])("should say to start the local Supabase and print no secret when %s", (_situation, runStatus) => {
    const message = messageOfFailure(runStatus);

    expect(message).toContain(START_HINT);
    SECRET_VALUES.forEach((secret) => expect(message).not.toContain(secret));
  });

  test.each(STATUS_FIELDS)(
    "should say to start the local Supabase and print no secret when the field %s is missing",
    (field) => {
      const message = messageOfFailure(answer(0, JSON.stringify(statusWithout(field))));

      expect(message).toContain(START_HINT);
      SECRET_VALUES.forEach((secret) => expect(message).not.toContain(secret));
    },
  );

  test("should say to start the local Supabase and print no secret when a field is empty", () => {
    const message = messageOfFailure(answer(0, JSON.stringify({ ...STATUS, DB_URL: "" })));

    expect(message).toContain(START_HINT);
    SECRET_VALUES.forEach((secret) => expect(message).not.toContain(secret));
  });

  test("should say to start the local Supabase and print no secret when the exit code is null, even with a full status", () => {
    const message = messageOfFailure(() => ({ exitCode: null, stdout: JSON.stringify(STATUS) }));

    expect(message).toContain(START_HINT);
    SECRET_VALUES.forEach((secret) => expect(message).not.toContain(secret));
  });
});

// The stub answers the status JSON only for `status -o json` with both variables the CLI must get (the dev container
// sets them for every process, so the test removes them and only the default runStatus can set them).
function localSupabaseEnvironment(bin: string, extra: Record<string, string> = {}) {
  const environment: Record<string, string | undefined> = { ...envWithToolsFirst(bin), ...extra };
  delete environment.DO_NOT_TRACK;
  delete environment.SUPABASE_NO_UPDATE_NOTIFIER;
  return environment;
}

function writeStubSupabase(bin: string, answerLines: string[]) {
  writeTool(bin, "supabase", answerLines);
}

const workingStub = (bin: string) =>
  writeStubSupabase(bin, [
    'if [ "$DO_NOT_TRACK" = "1" ] && [ "$SUPABASE_NO_UPDATE_NOTIFIER" = "1" ] && [ "$1 $2 $3" = "status -o json" ]; then',
    `  echo '${JSON.stringify(STATUS)}'`,
    "  exit 0",
    "fi",
    "exit 1",
  ]);

const runScript = (args: string[], env: Record<string, string | undefined>) =>
  runTsx({ args: [SCRIPT_FILE, ...args], env, timeLimitMs: PROCESS_TIME_LIMIT_MS });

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
      SECRET_VALUES.forEach((secret) => expect(result.stderr).not.toContain(secret));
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
      writeStubSupabase(bin, [`echo '${JSON.stringify(STATUS)}'`, "exit 1"]);

      const result = await runScript(
        ["node", "-e", `require("node:fs").writeFileSync(${JSON.stringify(markerFile)}, "x")`],
        localSupabaseEnvironment(bin),
      );

      expect(result.exitCode).not.toBe(0);
      expect(result.exitCode).not.toBeNull();
      expect(result.stderr).toContain(START_HINT);
      SECRET_VALUES.forEach((secret) => {
        expect(result.stdout).not.toContain(secret);
        expect(result.stderr).not.toContain(secret);
      });
      expect(existsSync(markerFile)).toBe(false);
    },
  );

  test(
    "should print the usage line, exit 1 and run nothing when there is no command",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      const markerFile = `${tempDir("local-supabase-marker-")}/ran`;
      writeStubSupabase(bin, [`echo ran > '${markerFile}'`, `echo '${JSON.stringify(STATUS)}'`]);

      const result = await runScript([], localSupabaseEnvironment(bin));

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
      SECRET_VALUES.forEach((secret) => {
        expect(result.stdout).not.toContain(secret);
        expect(result.stderr).not.toContain(secret);
      });
    },
  );

  test(
    "should end the integration tests with the start hint and no secret or stack error when the local Supabase is not running",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const bin = tempDir("local-supabase-bin-");
      writeStubSupabase(bin, [`echo '${JSON.stringify(STATUS)}'`, "exit 1"]);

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
      SECRET_VALUES.forEach((secret) => expect(output).not.toContain(secret));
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
