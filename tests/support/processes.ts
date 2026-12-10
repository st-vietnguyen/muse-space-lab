import { spawn } from "node:child_process";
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

// Runs `tsx <args>` in the repo root and waits for it to end by itself. At the time limit the whole process group is
// killed and the result says so, so a hanging process never outlives the test.
export function runTsx({
  args,
  env,
  timeLimitMs,
}: {
  args: string[];
  env: Record<string, string | undefined>;
  timeLimitMs: number;
}) {
  return new Promise<ProcessResult>((resolve, reject) => {
    const child = spawn(TSX_BINARY, args, { cwd: ROOT, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let hasTimedOut = false;
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => {
      hasTimedOut = true;
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
    }, timeLimitMs);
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
