import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import { SettingFault, SettingName } from "../../apps/api/src/enums/index.js";

// Spec 008 T003: main.ts stops on a bad setting with one line on stderr, nothing on stdout and exit code 1 (FR-006, FR-007).
// A server that listened before it checked would fail on the port the first test holds. The path past the settings
// (connect, listen) is proven by the integration tests (T005).

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// The binary of the `tsx` package (a root devDependency). Its cli starts a child node process that runs main.ts, in
// the same process group; killing the group is what ends main.ts.
const TSX_BINARY = `${ROOT}node_modules/.bin/tsx`;
const MAIN_FILE = "apps/api/src/main.ts";
const START_TIME_LIMIT_MS = 10_000;
const TEST_TIME_LIMIT_MS = 20_000;

type StartResult = { exitCode: number | null; signal: NodeJS.Signals | null; stderr: string; stdout: string };

// The parent's environment without the three settings, then `settings`: the dev container may set DATABASE_URL.
function environmentWith(settings: Record<string, string>) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !Object.values<string>(SettingName).includes(name)),
  );
  return { ...inherited, ...settings };
}

// Runs main.ts and waits for it to end by itself. At the time limit the whole process group is killed and the
// result says so, so a hanging server fails the test and never outlives it.
function startMain(settings: Record<string, string>) {
  return new Promise<StartResult & { hasTimedOut: boolean }>((resolve, reject) => {
    const child = spawn(TSX_BINARY, [MAIN_FILE], {
      cwd: ROOT,
      env: environmentWith(settings),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let hasTimedOut = false;
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => {
      hasTimedOut = true;
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
    }, START_TIME_LIMIT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL"); // anything the process left behind
        } catch {
          // the group is already gone
        }
      }
      resolve({ exitCode, signal, stderr, stdout, hasTimedOut });
    });
  });
}

// A port held by this test's own server until `close` is called, so a main.ts that listens before it checks fails on it.
function holdPort() {
  return new Promise<{ port: number; close: () => Promise<void> }>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({ port, close: () => new Promise<void>((done) => server.close(() => done())) });
    });
  });
}

describe("main.ts", () => {
  test(
    "should exit with code 1 within 10 s, print only the line naming DATABASE_URL on stderr and nothing on stdout when DATABASE_URL is missing",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const held = await holdPort();

      const result = await startMain({ PORT: String(held.port) }).finally(held.close);

      expect(result.hasTimedOut).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.DatabaseUrl}: ${SettingFault.Missing}\n`);
      expect(result.stdout).toBe("");
    },
  );

  test(
    "should exit with code 1 and print only the line naming PORT, without its value, the password or the address, when PORT is not a number",
    { timeout: TEST_TIME_LIMIT_MS },
    async () => {
      const result = await startMain({
        DATABASE_URL: "postgresql://user:secret-password@127.0.0.1:1/d",
        PORT: "abc",
      });

      expect(result.hasTimedOut).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(`Setting ${SettingName.Port}: ${SettingFault.Invalid}\n`);
      expect(result.stdout).toBe("");
    },
  );
});
