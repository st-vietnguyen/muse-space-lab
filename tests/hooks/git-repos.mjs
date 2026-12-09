// Throwaway folders, git repos and fake tools for the tests that run the repo's scripts as real processes
// (agent-check.test.mjs, merge-gate.test.mjs, ../sandbox/check-sandbox.test.mjs).
// (.mjs because the repo has no Node.js type definitions for node:child_process in TypeScript.)
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const temps = [];

// A new temp folder, as its real path: on macOS the temp folder is a symlink, and git prints the physical path.
export function tempDir(prefix) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  temps.push(dir);
  return dir;
}

// For `afterEach`: removes every folder tempDir() made.
export function removeTempDirs() {
  temps.splice(0).forEach((dir) => rmSync(dir, { recursive: true }));
}

// An identity for the commits of the throwaway repos only; no config file is written.
const GIT_IDENTITY = ["-c", "user.name=test", "-c", "user.email=test@example.com"];

// The result of a git command that may fail (a merge that stops on a conflict), or that reads `input`.
export const runGit = (cwd, args, input) =>
  spawnSync("git", [...GIT_IDENTITY, ...args], { cwd, encoding: "utf8", input });

// The output of a git command that must succeed.
export function git(cwd, ...args) {
  const result = runGit(cwd, args);
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

export const headOf = (checkout) => git(checkout, "rev-parse", "HEAD").trim();

// The parents of the head commit: two or more for a merge.
export const parentsOf = (checkout) =>
  git(checkout, "rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ").slice(1);

export function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

// Writes the file and commits everything that is changed in the checkout; returns the new head.
export function commitFile(checkout, path, content) {
  write(checkout, path, content);
  git(checkout, "add", ".");
  git(checkout, "commit", "--quiet", "-m", `change ${path}`);
  return headOf(checkout);
}

// An executable shell script called `name` in the folder `bin`.
export function writeTool(bin, name, lines) {
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, name), ["#!/bin/sh", ...lines, ""].join("\n"), { mode: 0o755 });
}

// The environment in which the tools in `bin` are found before the real ones.
export const envWithToolsFirst = (bin) => ({
  ...globalThis.process.env,
  PATH: `${bin}:${globalThis.process.env.PATH}`,
});

// A new repo on `main` with one commit: the rules file, a source of truth, a source file, and `files` (path: content).
export function initMainCheckout(repo, files = {}) {
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "--quiet", "--initial-branch=main");
  const all = {
    "CLAUDE.md": "rules\n",
    "docs/HLD.md": "design\n",
    "apps/web/src/page.ts": "export const page = 1;\n",
    ...files,
  };
  Object.entries(all).forEach(([path, content]) => write(repo, path, content));
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", "first");
}
