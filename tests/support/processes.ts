import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// The binary of the `tsx` package (a root devDependency). Its cli starts a child node process that runs the file, in
// the same process group; killing the group is what ends that process.
export const TSX_BINARY = `${ROOT}node_modules/.bin/tsx`;

export type ProcessResult = {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  stdout: string;
  hasTimedOut: boolean;
};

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

// A port on 127.0.0.1 held by this server until `close` is called, so a test can start a server on a port that was
// just free, or prove that a process which listens before it checks fails on it.
export function holdPort() {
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
