import { spawn } from "node:child_process";
import { createServer, type Server, type Socket } from "node:net";
import { fileURLToPath } from "node:url";

import { vi } from "vitest";

import { SettingName } from "../../apps/api/src/enums/index.js";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// The binary of the `tsx` package (a root devDependency). Its cli starts a child node process that runs the file, in
// the same process group; killing the group is what ends that process.
const TSX_BINARY = `${ROOT}node_modules/.bin/tsx`;

type ProcessResult = {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  stdout: string;
  hasTimedOut: boolean;
};

// main.ts of the API, and the time limits of a test that starts it: the process, then the whole test.
export const MAIN_FILE = "apps/api/src/main.ts";
export const MAIN_START_LIMIT_MS = 10_000;
export const MAIN_TEST_LIMIT_MS = MAIN_START_LIMIT_MS * 2;

// The parent's environment without the server's settings, then `settings`: the dev container may set DATABASE_URL.
export function environmentWith(settings: Record<string, string>) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !Object.values<string>(SettingName).includes(name)),
  );
  return { ...inherited, ...settings };
}

// The port a listening server holds.
export function portOf(server: Server) {
  const address = server.address();
  return typeof address === "object" && address !== null ? address.port : 0;
}

type TsxOptions = {
  args: string[];
  env: Record<string, string | undefined>;
  timeLimitMs: number;
};

// Starts `tsx <args>` in the repo root. `result` settles when the process ends; at the time limit the whole process
// group is killed and the result says so. `stop` kills the group at once, for a server that keeps running.
export function startTsx({ args, env, timeLimitMs }: TsxOptions) {
  const child = spawn(TSX_BINARY, args, { cwd: ROOT, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const killGroup = () => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // the group is already gone
    }
  };
  const result = new Promise<ProcessResult>((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let hasTimedOut = false;
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => {
      hasTimedOut = true;
      killGroup();
    }, timeLimitMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      killGroup(); // anything the process left behind
      resolve({ exitCode, signal, stderr, stdout, hasTimedOut });
    });
  });
  return { result, stop: killGroup };
}

// Runs `tsx <args>` in the repo root and waits for it to end by itself. At the time limit the whole process group is
// killed and the result says so, so a hanging process never outlives the test.
export const runTsx = (options: TsxOptions) => startTsx(options).result;

const MAIN_POLL_MS = 100;

// Starts main.ts with `env` on 127.0.0.1 and a port that was just free, and waits up to MAIN_START_LIMIT_MS until its
// /health answers `healthStatus`. Gives the process (the caller stops it), its address and that answer's body; a
// process that never answers so is stopped here, and the last reason is thrown.
export async function startMainServer({
  env,
  healthStatus,
}: {
  env: Record<string, string | undefined>;
  healthStatus: number;
}) {
  const held = await holdPort();
  await held.close();
  const main = startTsx({
    args: [MAIN_FILE],
    env: { ...env, PORT: String(held.port), HOST: "127.0.0.1" },
    timeLimitMs: MAIN_TEST_LIMIT_MS,
  });
  const baseUrl = `http://127.0.0.1:${held.port}`;
  try {
    const healthBody = await vi.waitFor(
      async () => {
        const response = await fetch(`${baseUrl}/health`);
        if (response.status !== healthStatus) throw new Error(`/health answered ${response.status}`);
        const body: unknown = await response.json();
        return body;
      },
      { timeout: MAIN_START_LIMIT_MS, interval: MAIN_POLL_MS },
    );
    return { main, baseUrl, healthBody };
  } catch (error) {
    main.stop();
    throw error;
  }
}

// The sockets of a test server: `track` follows one until it closes, `destroyAll` ends those still open.
export function trackSockets() {
  const sockets = new Set<Socket>();
  return {
    track: (socket: Socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => socket.destroy());
    },
    destroyAll: () => sockets.forEach((socket) => socket.destroy()),
  };
}

// A port on 127.0.0.1 held by this server until `close` is called, so a test can start a server on a port that was
// just free, or prove that a process which listens before it checks fails on it. Also a port that accepts a TCP
// connection and never answers, while it is held. `onConnection` runs for each accepted connection, after it is tracked.
export function holdPort(onConnection?: (socket: Socket) => void) {
  return new Promise<{ port: number; close: () => Promise<void> }>((resolve, reject) => {
    const sockets = trackSockets();
    const server = createServer((socket) => {
      sockets.track(socket);
      onConnection?.(socket);
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      // Also ends the connections it accepted, so closing does not wait for a client that holds one.
      const closeServer = () =>
        new Promise<void>((done) => {
          server.close(() => done());
          sockets.destroyAll();
        });
      resolve({ port: portOf(server), close: closeServer });
    });
  });
}
