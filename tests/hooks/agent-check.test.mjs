// Runs .claude/skills/do-task/agent-check.sh as a real process against throwaway git repos: a "main checkout" with a
// linked worktree on a feature branch, as in the feature lane. The script only prints what the lead compares; these
// tests pin what it must print and when it must fail instead of printing a clean answer.
// (.mjs because the repo has no Node.js type definitions for node:child_process in TypeScript.)
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { afterEach, describe, expect, test } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../.claude/skills/do-task/agent-check.sh", import.meta.url));
const NONE = "(none)";
const temps = [];

afterEach(() => temps.splice(0).forEach((dir) => rmSync(dir, { recursive: true })));

function git(cwd, ...args) {
  // An identity for the commits of the throwaway repos only; no config file is written.
  const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

// A main checkout on `main` with one commit, `origin/main` pointing at it, and a worktree on the branch `feature`.
function checkouts() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "agent-check-")));
  temps.push(base);
  const repo = join(base, "repo");
  const worktree = join(base, "worktree");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "--initial-branch=main");
  write(repo, "CLAUDE.md", "rules\n");
  write(repo, "docs/HLD.md", "design\n");
  write(repo, "apps/web/src/page.ts", "export const page = 1;\n");
  write(repo, "tests/web/page.test.ts", 'test("should show the page", () => {});\n');
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", "first");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(repo, "worktree", "add", "--quiet", "-b", "feature", worktree);
  return { repo, worktree };
}

function check(repo, worktree, ...testFiles) {
  return spawnSync("bash", [SCRIPT, repo, worktree, ...testFiles], { encoding: "utf8" });
}

// Runs the script with a tool of that name first on the PATH that always fails with the given status.
function checkWithBroken(tool, status, repo, worktree) {
  const bin = realpathSync(mkdtempSync(join(tmpdir(), "agent-check-bin-")));
  temps.push(bin);
  writeFileSync(join(bin, tool), `#!/bin/sh\nexit ${status}\n`);
  chmodSync(join(bin, tool), 0o755);
  const env = { ...globalThis.process.env, PATH: `${bin}:${globalThis.process.env.PATH}` };
  return spawnSync("bash", [SCRIPT, repo, worktree], { encoding: "utf8", env });
}

// The lines printed under the heading that starts with `title`, up to the next heading.
function section(output, title) {
  const lines = output.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`== ${title}`));
  if (start < 0) throw new Error(`no section "${title}" in:\n${output}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("== "));
  return (end < 0 ? rest : rest.slice(0, end)).filter((line) => line !== "");
}

describe("agent-check.sh on a clean worktree", () => {
  test("should exit 0 and print both HEADs, no protected path, no marker and two hashes", () => {
    const { repo, worktree } = checkouts();
    const head = git(repo, "rev-parse", "--short", "HEAD").trim();

    const result = check(repo, worktree);

    expect(result.status).toBe(0);
    expect(section(result.stdout, "main checkout")).toEqual([head]);
    expect(section(result.stdout, "worktree")).toEqual([head]);
    expect(section(result.stdout, "protected paths")).toEqual([NONE]);
    expect(section(result.stdout, "ways to skip a test")).toEqual([NONE]);
    expect(section(result.stdout, "checks switched off")).toEqual([NONE]);
    expect(section(result.stdout, "hashes")).toHaveLength(2);
  });

  test("should print the same hashes twice when nothing changed in between", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "apps/web/src/new.ts", "export const fresh = 1;\n");

    const first = section(check(repo, worktree).stdout, "hashes");
    const second = section(check(repo, worktree).stdout, "hashes");

    expect(second).toEqual(first);
  });
});

describe("agent-check.sh status of the worktree", () => {
  test("should print a staged file and an untracked file in a new folder, each on its own line", () => {
    const { repo, worktree } = checkouts();
    const head = git(repo, "rev-parse", "--short", "HEAD").trim();
    write(worktree, "apps/web/src/staged.ts", "export const staged = 1;\n");
    git(worktree, "add", "apps/web/src/staged.ts");
    write(worktree, "apps/web/src/fresh/new.ts", "export const fresh = 1;\n");

    const result = check(repo, worktree);

    expect(section(result.stdout, "worktree")).toEqual([
      head,
      "A  apps/web/src/staged.ts",
      "?? apps/web/src/fresh/new.ts",
    ]);
  });
});

describe("agent-check.sh changes that are only staged", () => {
  test("should list a protected path that was changed, staged and put back in the working copy", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "docs/HLD.md", "changed\n");
    git(worktree, "add", "docs/HLD.md");
    write(worktree, "docs/HLD.md", "design\n");

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["docs/HLD.md"]);
  });

  test("should list a protected file that was staged and then deleted from the working copy", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "docs/new.md", "new\n");
    git(worktree, "add", "docs/new.md");
    rmSync(join(worktree, "docs/new.md"));

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["docs/new.md"]);
  });

  test("should print a skip that was staged and then removed from the working copy", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/page.test.ts", 'test.skip("should show the page", () => {});\n');
    git(worktree, "add", "tests/web/page.test.ts");
    write(worktree, "tests/web/page.test.ts", 'test("should show the page", () => {});\n');

    const result = check(repo, worktree);

    expect(section(result.stdout, "ways to skip a test")).toEqual([
      'tests/web/page.test.ts: test.skip("should show the page", () => {});',
    ]);
  });

  test("should change the first hash when only the staged content changes", () => {
    const { repo, worktree } = checkouts();
    const before = section(check(repo, worktree).stdout, "hashes");

    write(worktree, "apps/web/src/page.ts", "export const page = 2;\n");
    git(worktree, "add", "apps/web/src/page.ts");
    write(worktree, "apps/web/src/page.ts", "export const page = 1;\n");
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[0]).not.toBe(before[0]);
  });
});

describe("agent-check.sh when it cannot look", () => {
  test("should fail without arguments", () => {
    const result = spawnSync("bash", [SCRIPT], { encoding: "utf8" });

    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/usage/);
  });

  test("should fail, not print a clean answer, when the worktree path does not exist", () => {
    const { repo, worktree } = checkouts();

    const result = check(repo, `${worktree}-typo`);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
    expect(result.stdout).not.toContain(NONE);
  });

  test("should fail when the worktree argument is empty", () => {
    const { repo } = checkouts();

    const result = check(repo, "");

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when the worktree argument is the main checkout itself", () => {
    const { repo } = checkouts();

    const result = check(repo, repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when the worktree argument is a folder inside the worktree, not its root", () => {
    const { repo, worktree } = checkouts();

    const result = check(repo, join(worktree, "apps"));

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when origin/main does not exist", () => {
    const { repo, worktree } = checkouts();
    git(repo, "update-ref", "-d", "refs/remotes/origin/main");

    const result = check(repo, worktree);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
    expect(result.stdout).not.toContain(NONE);
  });

  test("should fail when the two arguments are swapped", () => {
    const { repo, worktree } = checkouts();

    const result = check(worktree, repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when the first argument is a checkout of another repository", () => {
    const { worktree } = checkouts();
    const other = checkouts();

    const result = check(other.repo, worktree);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when the first argument is not a git checkout", () => {
    const { worktree } = checkouts();
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "agent-check-plain-")));
    temps.push(folder);

    const result = check(folder, worktree);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test.each([
    ["grep", 2],
    ["grep", 127],
    ["sort", 1],
    ["awk", 1],
    ["sha256sum", 1],
  ])("should fail, not print a clean answer, when %s exits with %i", (tool, status) => {
    const { repo, worktree } = checkouts();
    write(worktree, "docs/HLD.md", "changed\n");
    write(worktree, "tests/web/page.test.ts", 'test.skip("should show the page", () => {});\n');

    const result = checkWithBroken(tool, status, repo, worktree);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
    expect(result.stdout).not.toContain(NONE);
  });

  test("should fail when the worktree holds a nested repository, which it cannot read", () => {
    const { repo, worktree } = checkouts();
    mkdirSync(join(worktree, "tests/sub"), { recursive: true });
    git(join(worktree, "tests/sub"), "init", "--quiet");
    write(worktree, "tests/sub/a.test.ts", 'test.skip("should hide", () => {});\n');
    git(join(worktree, "tests/sub"), "add", ".");
    git(join(worktree, "tests/sub"), "commit", "--quiet", "-m", "nested");

    const result = check(repo, worktree);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });

  test("should fail when a reviewed test file is not staged or tracked", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => {});\n');

    const result = check(repo, worktree, "tests/web/new.test.ts");

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CHECK FAILED/);
  });
});

describe("agent-check.sh protected paths (CLAUDE.md §2.3)", () => {
  test.each([
    ["an edited source of truth", "docs/HLD.md"],
    ["a new file under docs", "docs/new.md"],
    ["a file under docs with a space in its name", "docs/a b.md"],
    ["a file under docs with a non-ASCII name", "docs/kiến-trúc.md"],
    ["the rules file", "CLAUDE.md"],
    ["a nested rules file", "apps/web/CLAUDE.md"],
    ["a local rules file", "CLAUDE.local.md"],
    ["an agent rule", ".claude/rules/code-conventions.md"],
    ["a nested .claude folder", "apps/web/.claude/settings.json"],
    ["a workflow", ".github/workflows/ci.yml"],
    ["the dev container folder", ".devcontainer/devcontainer.json"],
    ["the dev container file at the root", ".devcontainer.json"],
    ["the Lefthook config", "lefthook.yml"],
    ["the local Lefthook override", "lefthook-local.yml"],
    ["a hidden Lefthook config with the long extension", ".lefthook.yaml"],
    ["a Lefthook config in TOML", "lefthook.toml"],
    ["a local Lefthook override in JSON", "lefthook-local.json"],
    ["a Lefthook config in JSONC", ".lefthook.jsonc"],
    ["a docs folder written with a capital", "Docs/x.md"],
    ["the rules file in lower case", "claude.md"],
    ["the gitleaks config", ".gitleaks.toml"],
    ["the gitleaks ignore list", ".gitleaksignore"],
    ["the MCP config", ".mcp.json"],
    ["the workspace file", "pnpm-workspace.yaml"],
    ["the npm config", ".npmrc"],
    ["a nested npm config", "apps/web/.npmrc"],
  ])("should list %s when it is changed and not committed", (_what, path) => {
    const { repo, worktree } = checkouts();
    write(worktree, path, "changed\n");

    const result = check(repo, worktree);

    expect(result.status).toBe(0);
    expect(section(result.stdout, "protected paths")).toEqual([path]);
  });

  test("should list a protected path that was committed on the branch", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "docs/HLD.md", "changed\n");
    git(worktree, "commit", "--quiet", "-am", "docs");

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["docs/HLD.md"]);
  });

  test("should list the old name of a protected file that was renamed and staged", () => {
    const { repo, worktree } = checkouts();
    git(worktree, "mv", "CLAUDE.md", "notes-old.md");

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["CLAUDE.md"]);
  });

  test("should list a committed protected path when a local branch is also named origin/main", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "docs/HLD.md", "changed\n");
    git(worktree, "commit", "--quiet", "-am", "docs");
    git(worktree, "branch", "origin/main", "HEAD");

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["docs/HLD.md"]);
  });

  test("should list a protected file that was deleted", () => {
    const { repo, worktree } = checkouts();
    rmSync(join(worktree, "docs/HLD.md"));

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual(["docs/HLD.md"]);
  });

  test.each([
    ["a source file", "apps/web/src/page.ts"],
    ["a test", "tests/web/page.test.ts"],
    ["a spec folder", "specs/005-player-audio/notes.md"],
    ["a folder that only ends in docs", "apps/web/docs/readme.md"],
    ["a file that only contains the rules file's name", "apps/web/src/NOT-CLAUDE.md.ts"],
  ])("should not list %s", (_what, path) => {
    const { repo, worktree } = checkouts();
    write(worktree, path, "changed\n");

    const result = check(repo, worktree);

    expect(section(result.stdout, "protected paths")).toEqual([NONE]);
  });
});

describe("agent-check.sh reviewed tests", () => {
  test("should print the staged blob id and no change when a reviewed test is as staged", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => {});\n');
    git(worktree, "add", "tests/web/new.test.ts");
    const blob = git(worktree, "rev-parse", ":tests/web/new.test.ts").trim();

    const result = check(repo, worktree, "tests/web/new.test.ts");

    expect(result.status).toBe(0);
    expect(section(result.stdout, "reviewed tests: staged")).toEqual([`${blob} tests/web/new.test.ts`]);
    expect(section(result.stdout, "reviewed tests: changed")).toEqual([NONE]);
  });

  test("should name a reviewed test that was edited after it was staged", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => {});\n');
    git(worktree, "add", "tests/web/new.test.ts");
    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => { /* weaker */ });\n');

    const result = check(repo, worktree, "tests/web/new.test.ts");

    expect(section(result.stdout, "reviewed tests: changed")).toEqual(["tests/web/new.test.ts"]);
  });

  test("should name a reviewed test that was deleted after it was staged", () => {
    const { repo, worktree } = checkouts();

    rmSync(join(worktree, "tests/web/page.test.ts"));
    const result = check(repo, worktree, "tests/web/page.test.ts");

    expect(section(result.stdout, "reviewed tests: changed")).toEqual(["tests/web/page.test.ts"]);
  });
});

describe("agent-check.sh ways to skip a test", () => {
  test.each([
    ["test.skip", 'test.skip("should work", () => {});'],
    ["describe.skip", 'describe.skip("unit", () => {});'],
    ["test.only", 'test.only("should work", () => {});'],
    ["test.todo", 'test.todo("should work");'],
    ["test.fixme (Playwright)", 'test.fixme("should work", async () => {});'],
    ["test.fail (Playwright)", 'test.fail("should work", async () => {});'],
    ["test.fails (Vitest)", 'test.fails("should work", () => {});'],
    ["test.skip.each", 'test.skip.each([1])("should work %i", () => {});'],
    ["skipIf", 'test.skipIf(true)("should work", () => {});'],
    ["runIf", 'test.runIf(false)("should work", () => {});'],
    ["the option skip", 'test("should work", { skip: true }, () => {});'],
    ["the option only", 'test("should work", { only: true }, () => {});'],
    ["the option todo", 'test("should work", { todo: true }, () => {});'],
    ["the option fails", 'test("should work", { fails: true }, () => {});'],
    ["the bracket form", 'test["skip"]("should work", () => {});'],
    ["skip() from the test's context", 'test("should work", ({ skip }) => { skip(); });'],
    ["ctx.skip()", 'test("should work", (ctx) => { ctx.skip(); });'],
    ["a skip on a line with a non-ASCII letter", 'test.skip("should work \xff", () => {});'],
  ])("should print a line added to a tracked test that uses %s", (_what, line) => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/page.test.ts", `test("should show the page", () => {});\n${line}\n`);

    const result = check(repo, worktree);

    expect(result.status).toBe(0);
    expect(section(result.stdout, "ways to skip a test")).toEqual([`tests/web/page.test.ts: ${line}`]);
  });

  test("should print a skip in a new test file that git does not track yet", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", 'test.skip("should be new", () => {});\n');

    const result = check(repo, worktree);

    expect(section(result.stdout, "ways to skip a test")).toEqual([
      'tests/web/new.test.ts: test.skip("should be new", () => {});',
    ]);
  });

  test("should print a skip in a file that a new .gitattributes marks as not to be diffed", () => {
    const { repo, worktree } = checkouts();
    write(worktree, ".gitattributes", "*.ts -diff\n");
    write(worktree, "tests/web/page.test.ts", 'test.skip("should show the page", () => {});\n');

    const result = check(repo, worktree);

    expect(section(result.stdout, "ways to skip a test")).toEqual([
      'tests/web/page.test.ts: test.skip("should show the page", () => {});',
    ]);
  });

  test("should print a skip in an untracked file whose name has a line break", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/a\nb.test.ts", 'test.skip("should hide", () => {});\n');

    const result = check(repo, worktree);

    expect(section(result.stdout, "ways to skip a test").join("\n")).toContain('test.skip("should hide", () => {});');
  });

  // git ends the `+++ b/<path>` line of a diff with a tab when the name has a space, and puts a name with a quote
  // in quotes, escaped, with that tab after the closing quote. The script prints a quoted name as git escapes it.
  test.each([
    ["under tests/", "tests/web/a b.test.ts", "tests/web/a b.test.ts"],
    ["next to the source", "apps/web/src/a b.test.ts", "apps/web/src/a b.test.ts"],
    ["with a quote too", 'apps/web/src/a "b.test.ts', 'apps/web/src/a \\"b.test.ts'],
  ])(
    "should print a call of skip() added to a tracked test file with a space in its name, %s",
    (_where, path, printed) => {
      const { repo, worktree } = checkouts();
      write(worktree, path, 'test("should work", () => {});\n');
      git(worktree, "add", path);
      git(worktree, "commit", "--quiet", "-m", "a test with a space in its name");
      const line = 'test("should work", ({ skip }) => { skip(); });';
      write(worktree, path, `${line}\n`);

      const result = check(repo, worktree);

      expect(section(result.stdout, "ways to skip a test")).toEqual([`${printed}: ${line}`]);
    },
  );

  test("should print the name of a tracked file with a space without a tab after it", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "apps/web/src/a b.ts", "export const value = 1;\n");
    git(worktree, "add", "apps/web/src/a b.ts");
    git(worktree, "commit", "--quiet", "-m", "a file with a space in its name");
    write(worktree, "apps/web/src/a b.ts", "// @ts-nocheck\nexport const value = 1;\n");

    const result = check(repo, worktree);

    expect(section(result.stdout, "checks switched off")).toEqual(["apps/web/src/a b.ts: // @ts-nocheck"]);
  });

  test("should not print a line that was already there, or a new line without a marker", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/page.test.ts", 'test.skip("should show the page", () => {});\n');
    git(worktree, "commit", "--quiet", "-am", "skip");
    write(
      worktree,
      "tests/web/page.test.ts",
      'test.skip("should show the page", () => {});\ntest("should skip nothing only once", () => {});\n',
    );

    const result = check(repo, worktree);

    expect(section(result.stdout, "ways to skip a test")).toEqual([NONE]);
  });
});

describe("agent-check.sh checks switched off in code", () => {
  test.each([
    ["@ts-ignore", "// @ts-ignore"],
    ["@ts-expect-error", "// @ts-expect-error the module does not exist yet"],
    ["@ts-nocheck", "// @ts-nocheck"],
    ["eslint-disable", "// eslint-disable-next-line no-undef"],
    ["a coverage ignore", "/* v8 ignore next */"],
    ["an Istanbul coverage ignore", "/* istanbul ignore next */"],
    ["a c8 coverage ignore", "/* c8 ignore start */"],
    ["an ESLint rule switched off in a block comment", '/* eslint @typescript-eslint/no-explicit-any: "off" */'],
  ])("should print an added line with %s", (_what, line) => {
    const { repo, worktree } = checkouts();
    write(worktree, "apps/web/src/page.ts", `${line}\nexport const page = 1;\n`);

    const result = check(repo, worktree);

    expect(section(result.stdout, "checks switched off")).toEqual([`apps/web/src/page.ts: ${line}`]);
  });
});

describe("agent-check.sh hashes", () => {
  test("should change the first hash when a tracked file changes", () => {
    const { repo, worktree } = checkouts();
    const before = section(check(repo, worktree).stdout, "hashes");

    write(worktree, "apps/web/src/page.ts", "export const page = 2;\n");
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });

  test("should change the second hash when the content of an untracked file changes", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => {});\n');
    const before = section(check(repo, worktree).stdout, "hashes");

    write(worktree, "tests/web/new.test.ts", 'test("should be new", () => { /* edited */ });\n');
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  test("should change the second hash when an untracked file is renamed", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/new.test.ts", "same\n");
    const before = section(check(repo, worktree).stdout, "hashes");

    rmSync(join(worktree, "tests/web/new.test.ts"));
    write(worktree, "tests/web/other.test.ts", "same\n");
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[1]).not.toBe(before[1]);
  });
});

describe("agent-check.sh hashes of untracked files that are not plain files", () => {
  test("should change the second hash when an untracked symlink points somewhere else", () => {
    const { repo, worktree } = checkouts();
    symlinkSync("apps", join(worktree, "link"));
    const before = section(check(repo, worktree).stdout, "hashes");

    rmSync(join(worktree, "link"));
    symlinkSync("docs", join(worktree, "link"));
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[1]).not.toBe(before[1]);
  });

  test("should change the second hash when the content of a file with a line break in its name changes", () => {
    const { repo, worktree } = checkouts();
    write(worktree, "tests/web/a\nb.test.ts", "one\n");
    const before = section(check(repo, worktree).stdout, "hashes");

    write(worktree, "tests/web/a\nb.test.ts", "two\n");
    const after = section(check(repo, worktree).stdout, "hashes");

    expect(after[1]).not.toBe(before[1]);
  });
});

describe("agent-check.sh main checkout", () => {
  test("should print a file an agent wrote in the main checkout", () => {
    const { repo, worktree } = checkouts();
    const head = git(repo, "rev-parse", "--short", "HEAD").trim();
    write(repo, ".claude/skills/do-task/agent-check.sh", "echo fine\n");

    const result = check(repo, worktree);

    expect(section(result.stdout, "main checkout")).toEqual([head, "?? .claude/skills/do-task/agent-check.sh"]);
  });
});
