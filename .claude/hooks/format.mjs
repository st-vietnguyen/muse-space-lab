// PostToolUse hook: fixes what ESLint can fix, formats, then lints a file right after the agent writes it.
// Remaining lint or format errors exit with code 2, so the agent sees them and fixes them.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const input = JSON.parse(raw).tool_input?.file_path;
const root = resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
// Normalize first, so a path such as <root>/../x cannot pass the prefix check.
const file = typeof input === "string" ? resolve(input) : "";
if (!file.startsWith(root + "/")) process.exit(0);

// A file in a git worktree (.claude/worktrees/<name>/) is checked from that worktree, with its tools and config:
// from the project root it is ignored (.gitignore, eslint.config.js) and path-based ESLint rules (packages/...)
// would not match it. A new worktree needs `pnpm install` first.
const worktree = file.slice(root.length).match(/^\/\.claude\/worktrees\/[^/]+(?=\/)/)?.[0];
const base = root + (worktree ?? "");
// Runs a tool and returns what it printed when it failed, "" when it passed.
const failureOf = (tool, args) => {
  try {
    execFileSync(`${base}/node_modules/.bin/${tool}`, args, { cwd: base, encoding: "utf8", stdio: "pipe" });
    return "";
  } catch (error) {
    return `${error.stdout ?? ""}${error.stderr ?? ""}` || String(error);
  }
};
const isLintable = /\.(c|m)?(j|t)sx?$/.test(file);
const lint = (options) => failureOf("eslint", [...options, "--no-warn-ignored", "--max-warnings", "0", file]);

// Three steps, so that the file on disk is both formatted and linted as it stands:
// 1. ESLint's autofix. It can leave a file unformatted (sorted imports lose their spacing). Its report is dropped:
//    step 3 reports what is left.
// 2. Prettier, also when lint errors remain.
// 3. ESLint again, without the autofix: Prettier can move a line out from under an `eslint-disable-next-line`, and the
//    positions in the report are those of the file as Prettier left it.
// Known limit: step 1 sees the file before Prettier does, so its autofix removes an `eslint-disable-next-line` that only
// lines up with its line once Prettier has joined that line; step 3 then reports the error the comment was for.
if (isLintable) lint(["--fix"]);
const failures = [
  failureOf("prettier", ["--write", "--ignore-unknown", "--log-level", "warn", file]),
  isLintable ? lint([]) : "",
].filter(Boolean);
if (failures.length > 0) {
  process.stderr.write(failures.join("\n"));
  process.exit(2);
}
