// Runs .claude/skills/review-round/merge-gate.mjs as a real process: against a throwaway "origin", a main checkout
// that holds a copy of the gate, a feature branch in a linked worktree (as in the feature lane), and a fake `gh` that
// answers from files. The gate decides whether the lead may merge a pull request without the owner (CLAUDE.md §2.1);
// these tests pin what it reads from git, that it fails instead of giving a clean answer when it cannot look, and
// that it merges only with --merge and only the commit it checked. The decision itself is tested in
// merge-gate-rules.test.ts.
// (.mjs because the repo has no Node.js type definitions for node:child_process in TypeScript.)
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { afterEach, describe, expect, test } from "vitest";

import {
  parseProtectedPattern,
  protectedPathMatcher,
  REQUIRED_CI_JOBS,
} from "../../.claude/skills/review-round/merge-gate-rules.mjs";
import {
  commitFile,
  envWithToolsFirst,
  git,
  headOf,
  initMainCheckout,
  parentsOf,
  removeTempDirs,
  runGit,
  tempDir,
  write,
  writeTool,
} from "./git-repos.mjs";
import { brokenLists, FREE_PATH_EXAMPLES, PROTECTED_PATH_EXAMPLES } from "./protected-path-examples.mjs";

const REAL_REPO = fileURLToPath(new URL("../../", import.meta.url));
const GATE = ".claude/skills/review-round/merge-gate.mjs";
const PROTECTED_PATHS_FILE = ".claude/hooks/protected-paths.txt";
const GATE_FILES = [GATE, ".claude/skills/review-round/merge-gate-rules.mjs", PROTECTED_PATHS_FILE];
const REAL_LIST = readFileSync(join(REAL_REPO, PROTECTED_PATHS_FILE), "utf8");
const REPO_URL = "https://github.com/owner/repo";
// What the owner imports to hold main (.claude/process/github-flow.md step 6).
const RULESET = JSON.parse(readFileSync(join(REAL_REPO, ".github/rulesets/main-protection.json"), "utf8"));
// The id of the GitHub Actions app, whose check runs the gate counts (CI_APP in merge-gate-rules.mjs goes by its name).
const GITHUB_ACTIONS_APP_ID = 15368;
const PULL_REQUEST = "7";
const ISSUE = 18;
const BRANCH = "005-player-audio";
const PR_CREATED = "2026-12-01T09:00:00Z";
const ROUND_START = "2026-12-02T10:00:00Z";
const ROUND_END = "2026-12-02T10:20:00Z";
const IN_ROUND = "2026-12-02T10:19:00Z";
const BOT = { login: "claude[bot]", type: "Bot" };
const CLEAN_SUMMARY = "Round 1 review.\n\nCounts: blocker 0, should-fix 0, nit 0, question 0.\n\nNo blockers.";
const UNKNOWN_SHA = "e".repeat(40);
const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;
const EXIT_REFUSED = 3;

afterEach(removeTempDirs);

// A `gh` that logs each call and prints the answer file for it; no answer file means gh fails.
const fakeGh = (bin, answers) =>
  writeTool(bin, "gh", [
    `answers="${answers}"`,
    'echo "gh $*" >> "$answers/calls.log"',
    'case "$*" in',
    '  "pr view "*) file=pr.json ;;',
    '  "issue view "*) file="issue-$3.json" ;;',
    '  "pr merge "*) file=merge.txt ;;',
    '  *"/check-runs"*) file=check-runs.json ;;',
    '  *"/issues/"*"/comments"*) file=issue-comments.json ;;',
    '  *"/pulls/"*"/comments"*) file=inline-comments.json ;;',
    '  *"/claude-review.yml/runs"*) file=review-runs.json ;;',
    '  *"/ci.yml/runs"*) file=main-ci.json ;;',
    '  *) echo "fake gh: unexpected call: $*" >&2; exit 1 ;;',
    "esac",
    '[ -f "$answers/$file" ] || { echo "fake gh: no answer for: $*" >&2; exit 1; }',
    'cat "$answers/$file"',
  ]);

const closingIssue = (number, repoUrl = REPO_URL) => ({ number, url: `${repoUrl}/issues/${number}` });
const reviewRun = (sha, startedAt = ROUND_START, updatedAt = ROUND_END) => ({
  run_started_at: startedAt,
  updated_at: updatedAt,
  head_sha: sha,
});
// A comment of claude[bot] on the pull request, and one on the diff, made on the commit `sha`.
const comment = (body, overrides = {}) => ({ user: BOT, created_at: IN_ROUND, body, ...overrides });
const inlineComment = (body, sha, overrides = {}) =>
  comment(body, { path: "apps/web/src/audio.ts", original_commit_id: sha, ...overrides });

// The text of a package.json with these fields; and the root one of the throwaway repo, with one script and one
// dependency unless a test changes them.
const manifestText = (fields) => `${JSON.stringify(fields, null, 2)}\n`;
const packageJson = (overrides = {}) =>
  manifestText({ name: "x", scripts: { test: "vitest run" }, devDependencies: { vitest: "^5.0.5" }, ...overrides });

// A pull request that passes every condition: one commit on the branch, pushed, reviewed by claude[bot] with no
// finding, CI green on it and on main, its issue labelled ready. The answers have the shape of the real ones
// (`gh pr view --json`, `gh issue view --json`, and the REST API as `gh api --paginate --slurp` prints it).
function scenario() {
  const base = tempDir("merge-gate-");
  const origin = join(base, "origin.git");
  const repo = join(base, "repo");
  const worktree = join(base, "worktree");
  const answers = join(base, "gh-answers");
  const bin = join(base, "bin");

  git(base, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  initMainCheckout(repo, {
    ...Object.fromEntries(GATE_FILES.map((file) => [file, readFileSync(join(REAL_REPO, file))])),
    "package.json": packageJson(),
    "vitest.config.ts": "export default {};\n",
  });
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "--quiet", "origin", "main");
  git(repo, "worktree", "add", "--quiet", "-b", BRANCH, worktree);
  write(answers, "merge.txt", "merged\n");
  fakeGh(bin, answers);

  const answer = (file, value) => writeFileSync(join(answers, file), JSON.stringify(value));
  const pullRequestAt = (sha, overrides = {}) =>
    answer("pr.json", {
      url: `${REPO_URL}/pull/${PULL_REQUEST}`,
      state: "OPEN",
      isDraft: false,
      baseRefName: "main",
      headRefName: BRANCH,
      headRefOid: sha,
      isCrossRepository: false,
      labels: [{ name: "feature" }, { name: "claude-review" }],
      closingIssuesReferences: [closingIssue(ISSUE)],
      createdAt: PR_CREATED,
      ...overrides,
    });
  const reviewedAt = (sha) => answer("review-runs.json", [{ workflow_runs: [reviewRun(sha)] }]);
  const mainCiAt = (sha, conclusion = "success") =>
    answer("main-ci.json", { workflow_runs: [{ head_sha: sha, status: "completed", conclusion }] });
  const checkRuns = (conclusions = {}) =>
    answer("check-runs.json", [
      {
        check_runs: REQUIRED_CI_JOBS.map((name) => ({
          name,
          status: "completed",
          conclusion: conclusions[name] ?? "success",
          app: { slug: "github-actions" },
        })),
      },
    ]);

  // Pushes the branch; GitHub's answer for the pull request follows it. The review stays where it was.
  const pushBranch = () => {
    git(worktree, "push", "--quiet", "--force", "origin", BRANCH);
    pullRequestAt(headOf(worktree));
    return headOf(worktree);
  };
  const commitOnBranch = (path, content) => {
    commitFile(worktree, path, content);
    return pushBranch();
  };
  // A commit on main through the main checkout, pushed, so the main checkout stays at origin/main; CI is green on it.
  const commitOnMain = (path, content) => {
    mainCiAt(commitFile(repo, path, content));
    git(repo, "push", "--quiet", "origin", "main");
  };
  const mergeMainIntoBranch = () => {
    git(worktree, "merge", "--quiet", "--no-edit", "origin/main");
    return pushBranch();
  };

  const head = commitOnBranch("apps/web/src/audio.ts", "export const audio = 1;\n");
  reviewedAt(head);
  mainCiAt(headOf(repo));
  checkRuns();
  answer(`issue-${ISSUE}.json`, { state: "OPEN", labels: [{ name: "ready" }, { name: "in-progress" }] });
  answer("issue-comments.json", [[comment(CLEAN_SUMMARY)]]);
  answer("inline-comments.json", [[]]);

  // Runs the main checkout's copy of the gate on the main checkout, unless a test names another script or checkout;
  // always from a folder outside both.
  const gate = (flags = [], { script = join(repo, GATE), checkout = repo, pullRequest = PULL_REQUEST } = {}) =>
    spawnSync("node", [script, checkout, pullRequest, ...flags].filter(Boolean), {
      cwd: base,
      encoding: "utf8",
      env: envWithToolsFirst(bin),
    });
  const calls = () => (existsSync(join(answers, "calls.log")) ? readFileSync(join(answers, "calls.log"), "utf8") : "");

  return {
    base,
    origin,
    repo,
    worktree,
    head,
    answers,
    answer,
    pullRequestAt,
    reviewedAt,
    mainCiAt,
    checkRuns,
    pushBranch,
    commitOnBranch,
    commitOnMain,
    mergeMainIntoBranch,
    gate,
    calls,
  };
}

// The codes of the lines "- <code>: <detail>" the gate prints under REFUSED.
const refusalCodes = (stdout) => [...stdout.matchAll(/^- ([a-z-]+): /gm)].map((match) => match[1]);

function expectCheckFailed(result, calls) {
  expect(result.status).toBe(EXIT_FAILED);
  expect(result.stderr).toMatch(/CHECK FAILED/);
  expect(result.stdout).toBe("");
  expect(calls()).not.toContain("pr merge");
}

describe("merge-gate.mjs on a clean pull request", () => {
  test("should exit 0 and print MERGE OK with the head commit, and not merge, without --merge", () => {
    const { head, gate, calls } = scenario();

    const result = gate();

    expect(result.stderr).toBe("");
    expect(result.status).toBe(EXIT_OK);
    expect(result.stdout).toBe(`MERGE OK ${head}\n`);
    expect(calls()).not.toContain("pr merge");
  });

  test("should merge with --merge, as a merge commit and only if the head is still the checked commit", () => {
    const { head, gate, calls } = scenario();

    const result = gate(["--merge"]);

    expect(result.status).toBe(EXIT_OK);
    expect(result.stdout).toBe(`MERGED ${head}\n`);
    const merges = calls()
      .split("\n")
      .filter((line) => line.includes("pr merge"));
    expect(merges).toEqual([`gh pr merge ${PULL_REQUEST} --merge --match-head-commit ${head}`]);
  });

  test("should ask GitHub about this pull request, its issue, its branch and its head commit", () => {
    const { head, gate, calls } = scenario();

    gate();

    const log = calls();
    expect(log).toContain(`gh pr view ${PULL_REQUEST} `);
    expect(log).toContain(`gh issue view ${ISSUE} `);
    expect(log).toContain(`/issues/${PULL_REQUEST}/comments`);
    expect(log).toContain(`/pulls/${PULL_REQUEST}/comments`);
    expect(log).toContain(`/commits/${head}/check-runs`);
    // A round is counted as .github/workflows/claude-review.yml counts it: successful runs on the branch since the
    // pull request was opened.
    expect(log).toMatch(new RegExp(`/claude-review\\.yml/runs.* status=success.* branch=${BRANCH}`));
    expect(log).toMatch(new RegExp(`/claude-review\\.yml/runs.* created=>=${PR_CREATED}`));
    expect(log).toMatch(/\/ci\.yml\/runs.* branch=main/);
  });

  test("should exit 1 with MERGE FAILED when GitHub refuses the merge", () => {
    const { answers, gate } = scenario();
    rmSync(join(answers, "merge.txt"));

    const result = gate(["--merge"]);

    expect(result.status).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(/MERGE FAILED/);
    expect(result.stdout).not.toContain("MERGED");
  });
});

describe("merge-gate.mjs when it is refused", () => {
  test("should exit 3, print REFUSED with the reason, and not merge even with --merge", () => {
    const { head, pullRequestAt, gate, calls } = scenario();
    pullRequestAt(head, { labels: [{ name: "feature" }, { name: "needs-owner" }] });

    const result = gate(["--merge"]);

    expect(result.status).toBe(EXIT_REFUSED);
    expect(result.stdout).toMatch(/^REFUSED\n/);
    expect(refusalCodes(result.stdout)).toEqual(["pr-needs-owner"]);
    expect(calls()).not.toContain("pr merge");
  });

  test("should print every reason, each on its own line", () => {
    const { head, pullRequestAt, checkRuns, commitOnMain, gate } = scenario();
    pullRequestAt(head, { isDraft: true });
    checkRuns({ e2e: "failure" });
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");

    const result = gate();

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout).toSorted()).toEqual(["branch-behind-main", "ci-failed", "pr-draft"]);
  });

  test("should refuse a merged pull request whose branch is gone from origin, instead of failing", () => {
    const { repo, head, pullRequestAt, gate, calls } = scenario();
    git(repo, "push", "--quiet", "origin", "--delete", BRANCH);
    pullRequestAt(head, { state: "MERGED" });

    const result = gate(["--merge"]);

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["pr-not-open"]);
    expect(calls()).not.toContain("pr merge");
  });

  test("should refuse a pull request from a fork, whose branch is not on origin, instead of failing", () => {
    const { pullRequestAt, gate, calls } = scenario();
    pullRequestAt("f".repeat(40), { isCrossRepository: true, headRefName: "patch-1" });

    const result = gate(["--merge"]);

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["pr-from-fork"]);
    expect(calls()).not.toContain("pr merge");
  });

  test("should refuse when the issue has lost the label ready", () => {
    const { answer, gate } = scenario();
    answer(`issue-${ISSUE}.json`, { state: "OPEN", labels: [{ name: "in-progress" }] });

    expect(refusalCodes(gate().stdout)).toEqual(["issue-not-ready"]);
  });

  test("should refuse when the review left a finding on the diff", () => {
    const { head, answer, gate } = scenario();
    answer("inline-comments.json", [[inlineComment("[should-fix] no test for the error path", head)]]);

    expect(refusalCodes(gate().stdout)).toEqual(["review-finding-open"]);
  });

  test("should refuse for a finding on the reviewed commit from before the round, as a cancelled run leaves", () => {
    const { head, answer, gate } = scenario();
    answer("inline-comments.json", [
      [inlineComment("[blocker] the secret is logged", head, { created_at: "2026-12-02T09:30:00Z" })],
    ]);

    expect(refusalCodes(gate().stdout)).toEqual(["review-finding-open"]);
  });

  test("should not refuse for a [nit], nor for a finding of an earlier round on another commit", () => {
    const { head, answer, gate } = scenario();
    answer("inline-comments.json", [
      [
        inlineComment("[nit] a shorter name", head),
        inlineComment("[blocker] fixed since", UNKNOWN_SHA, { created_at: "2026-12-02T09:30:00Z" }),
      ],
    ]);

    expect(gate().stdout).toBe(`MERGE OK ${head}\n`);
  });

  test("should refuse when the summary of the review counts a should-fix, though it ends with No blockers", () => {
    const { answer, gate } = scenario();
    answer("issue-comments.json", [[comment("Counts: blocker 0, should-fix 1, question 0, nit 1.\n\nNo blockers.")]]);

    expect(refusalCodes(gate().stdout)).toEqual(["review-summary-not-clean"]);
  });

  test("should refuse when a second round on the same commit follows a round with a finding", () => {
    const { head, answer, gate } = scenario();
    const secondStart = "2026-12-02T11:00:00Z";
    const inSecond = "2026-12-02T11:19:00Z";
    answer("review-runs.json", [
      { workflow_runs: [reviewRun(head, secondStart, "2026-12-02T11:20:00Z"), reviewRun(head)] },
    ]);
    answer("issue-comments.json", [
      [
        comment("Counts: blocker 1, should-fix 0.\n\nBlockers:\n- the secret is logged in a file outside the diff"),
        comment(CLEAN_SUMMARY.replace("Round 1", "Round 2"), { created_at: inSecond }),
      ],
    ]);

    expect(refusalCodes(gate().stdout)).toEqual(["review-summary-not-clean"]);
  });

  test("should refuse after a third review round", () => {
    const { head, answer, gate } = scenario();
    const starts = ["2026-12-02T08:00:00Z", "2026-12-02T09:00:00Z", ROUND_START];
    const ends = ["2026-12-02T08:20:00Z", "2026-12-02T09:20:00Z", ROUND_END];
    const posted = ["2026-12-02T08:19:00Z", "2026-12-02T09:19:00Z", IN_ROUND];
    const earlier = ["1".repeat(40), "2".repeat(40), head];
    answer("review-runs.json", [
      { workflow_runs: earlier.map((sha, index) => reviewRun(sha, starts[index], ends[index])) },
    ]);
    answer("issue-comments.json", [posted.map((createdAt) => comment(CLEAN_SUMMARY, { created_at: createdAt }))]);

    expect(refusalCodes(gate().stdout)).toEqual(["too-many-review-rounds"]);
  });

  test("should refuse when the summary during the review run is not from claude[bot]", () => {
    const { answer, gate } = scenario();
    answer("issue-comments.json", [[comment("No blockers", { user: { login: "st-vietnguyen", type: "User" } })]]);

    expect(refusalCodes(gate().stdout)).toEqual(["no-review-round"]);
  });

  test("should refuse when CI on main failed", () => {
    const { repo, mainCiAt, gate } = scenario();
    mainCiAt(headOf(repo), "failure");

    expect(refusalCodes(gate().stdout)).toEqual(["main-ci-failed"]);
  });
});

describe("the pattern in .claude/hooks/protected-paths.txt, as the gate matches it (CLAUDE.md §2.3)", () => {
  const matcher = protectedPathMatcher(parseProtectedPattern(REAL_LIST));

  test.each(PROTECTED_PATH_EXAMPLES)("should match %s", (_what, path) => {
    expect(matcher.test(path)).toBe(true);
  });

  test.each(FREE_PATH_EXAMPLES)("should not match %s", (_what, path) => {
    expect(matcher.test(path)).toBe(false);
  });
});

describe("merge-gate.mjs protected paths on the branch (CLAUDE.md §2.3)", () => {
  test("should refuse and name the path when the branch changes a protected path, in whatever case", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    reviewedAt(commitOnBranch("Docs/x.md", "changed\n"));

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["protected-path"]);
    expect(result.stdout).toContain('"Docs/x.md"');
  });

  test("should refuse when the branch adds a link named .claude that points at a free folder", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    write(worktree, "apps/web/agent/skills/x/SKILL.md", "a skill\n");
    git(worktree, "add", ".");
    // A link, written into the index as git stores one: mode 120000 and the target as its content.
    const target = runGit(worktree, ["hash-object", "-w", "--stdin"], "agent");
    git(worktree, "update-index", "--add", "--cacheinfo", `120000,${target.stdout.trim()},apps/web/.claude`);
    git(worktree, "commit", "--quiet", "-m", "link");
    reviewedAt(pushBranch());

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["protected-path"]);
    expect(result.stdout).toContain('"apps/web/.claude"');
  });

  test("should refuse when the branch deletes a protected file", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    git(worktree, "rm", "--quiet", "docs/HLD.md");
    git(worktree, "commit", "--quiet", "-m", "delete");
    reviewedAt(pushBranch());

    expect(refusalCodes(gate().stdout)).toEqual(["protected-path"]);
  });

  test("should refuse and name the old path when the branch moves a protected file away", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    write(worktree, "notes/keep.md", "notes\n");
    git(worktree, "mv", "CLAUDE.md", "notes/rules.md");
    git(worktree, "add", ".");
    git(worktree, "commit", "--quiet", "-m", "move");
    reviewedAt(pushBranch());

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["protected-path"]);
    expect(result.stdout).toContain('"CLAUDE.md"');
  });
});

describe("merge-gate.mjs the check configuration on the branch", () => {
  test("should refuse and name the file when the branch changes the unit test config", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    reviewedAt(commitOnBranch("vitest.config.ts", 'export default { test: { exclude: ["**"] } };\n'));

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toContain('"vitest.config.ts"');
  });

  test("should refuse and name the field when the branch changes a script of the root package.json", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    reviewedAt(commitOnBranch("package.json", packageJson({ scripts: { test: "vitest run --passWithNoTests" } })));

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toMatch(/package\.json.*scripts/);
  });

  test("should not refuse when the branch only adds a dependency to the root package.json", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    const head = commitOnBranch(
      "package.json",
      packageJson({ devDependencies: { vitest: "^5.0.5", three: "^0.180.0" } }),
    );
    reviewedAt(head);

    expect(gate().stdout).toBe(`MERGE OK ${head}\n`);
  });

  test("should refuse when the branch deletes the root package.json", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    git(worktree, "rm", "--quiet", "package.json");
    git(worktree, "commit", "--quiet", "-m", "delete");
    reviewedAt(pushBranch());

    expect(refusalCodes(gate().stdout)).toEqual(["check-config-changed"]);
  });

  test("should refuse when the root package.json becomes a link, even to text with the same fields", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    // A link, written into the index as git stores one: mode 120000. Its "target" here is the old text itself, so
    // only the mode tells it from the file; pnpm would follow a real link to another file's scripts.
    const target = runGit(worktree, ["hash-object", "-w", "--stdin"], packageJson());
    git(worktree, "update-index", "--add", "--cacheinfo", `120000,${target.stdout.trim()},package.json`);
    git(worktree, "commit", "--quiet", "-m", "link");
    reviewedAt(pushBranch());

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toContain('"package.json" ("not a JSON object")');
  });

  test("should refuse when the root package.json becomes a nested repository", () => {
    const { worktree, head, pushBranch, reviewedAt, gate } = scenario();
    // A gitlink, as git stores a submodule: mode 160000 and a commit id.
    git(worktree, "update-index", "--add", "--cacheinfo", `160000,${head},package.json`);
    git(worktree, "commit", "--quiet", "-m", "gitlink");
    reviewedAt(pushBranch());

    expect(refusalCodes(gate().stdout)).toEqual(["check-config-changed"]);
  });

  test("should refuse when the package.json of a package becomes a link", () => {
    const { worktree, commitOnBranch, pushBranch, reviewedAt, gate } = scenario();
    const manifest = manifestText({ name: "@x/engine", scripts: { build: "tsc" } });
    reviewedAt(commitOnBranch("packages/engine/package.json", manifest));
    const target = runGit(worktree, ["hash-object", "-w", "--stdin"], manifest);
    git(worktree, "update-index", "--cacheinfo", `120000,${target.stdout.trim()},packages/engine/package.json`);
    git(worktree, "commit", "--quiet", "-m", "link");
    reviewedAt(pushBranch());

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toContain('"packages/engine/package.json" ("not a JSON object")');
  });

  test("should not refuse when the root package.json only becomes executable", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    git(worktree, "update-index", "--chmod=+x", "package.json");
    git(worktree, "commit", "--quiet", "-m", "mode");
    const head = pushBranch();
    reviewedAt(head);

    expect(gate().stdout).toBe(`MERGE OK ${head}\n`);
  });

  test.each([
    ["starts with a colon, which git would read as a pathspec", ":/package.json"],
    ["has a space and a line break in it", "packages/my pkg\n/package.json"],
  ])("should read the package.json of a folder whose path %s", (_what, path) => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    reviewedAt(commitOnBranch(path, manifestText({ name: "y", scripts: { postinstall: "node setup.mjs" } })));

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toContain(`${JSON.stringify(path)} ("scripts.postinstall")`);
  });

  test("should refuse, not fail, when the root package.json becomes a folder", () => {
    const { worktree, pushBranch, reviewedAt, gate } = scenario();
    git(worktree, "rm", "--quiet", "package.json");
    commitFile(worktree, "package.json/inner.txt", "inner\n");
    reviewedAt(pushBranch());

    const result = gate();

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
  });

  test("should refuse when the branch gives a package a script that pnpm runs on every install", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    const manifest = { name: "@x/engine", scripts: { build: "tsc", postinstall: "node setup.mjs" } };
    reviewedAt(commitOnBranch("packages/engine/package.json", manifestText(manifest)));

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["check-config-changed"]);
    expect(result.stdout).toContain('"packages/engine/package.json" ("scripts.postinstall")');
  });

  test("should not refuse when the branch adds a package with its own scripts and dependencies", () => {
    const { commitOnBranch, reviewedAt, gate } = scenario();
    const manifest = { name: "@x/engine", scripts: { build: "tsc" }, dependencies: { three: "^0.180.0" } };
    const head = commitOnBranch("packages/engine/package.json", manifestText(manifest));
    reviewedAt(head);

    expect(gate().stdout).toBe(`MERGE OK ${head}\n`);
  });

  test("should compare package.json with the commit the branch started from, not with a newer main", () => {
    const { commitOnBranch, commitOnMain, reviewedAt, gate } = scenario();
    reviewedAt(
      commitOnBranch("package.json", packageJson({ devDependencies: { vitest: "^5.0.5", three: "^0.180.0" } })),
    );
    // Main changes a script after the branch started: that is main's change, not the branch's.
    commitOnMain("package.json", packageJson({ scripts: { test: "vitest run", lint: "eslint ." } }));

    expect(refusalCodes(gate().stdout)).toEqual(["branch-behind-main"]);
  });
});

describe("merge-gate.mjs commits after the reviewed one", () => {
  test("should accept a clean merge of origin/main after the review", () => {
    const { commitOnMain, mergeMainIntoBranch, gate } = scenario();
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");
    const merged = mergeMainIntoBranch();

    const result = gate();

    expect(result.stdout).toBe(`MERGE OK ${merged}\n`);
    expect(result.status).toBe(EXIT_OK);
  });

  test("should refuse a commit that follows the reviewed one", () => {
    const { commitOnBranch, gate } = scenario();
    const fix = commitOnBranch("apps/web/src/audio.ts", "export const audio = 2;\n");

    const result = gate();

    expect(refusalCodes(result.stdout)).toEqual(["unreviewed-commit"]);
    expect(result.stdout).toContain(fix.slice(0, 7));
  });

  test("should refuse a merge of origin/main that was edited by hand", () => {
    const { worktree, commitOnMain, pushBranch, gate } = scenario();
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");
    git(worktree, "merge", "--quiet", "--no-commit", "--no-ff", "origin/main");
    commitFile(worktree, "apps/web/src/audio.ts", "export const audio = 3;\n");
    pushBranch();

    expect(parentsOf(worktree)).toHaveLength(2);
    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse a merge of origin/main whose conflict was resolved", () => {
    const { worktree, commitOnMain, pushBranch, gate } = scenario();
    commitOnMain("apps/web/src/audio.ts", "export const audio = 0;\n");
    const merge = runGit(worktree, ["merge", "origin/main"]);
    commitFile(worktree, "apps/web/src/audio.ts", "export const audio = 1;\n");
    pushBranch();

    // The merge stopped on the conflict, and the commit that resolved it is a merge commit.
    expect(merge.status).toBe(1);
    expect(parentsOf(worktree)).toHaveLength(2);
    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse a merge commit that holds git's own conflict markers, the tree git writes for a conflict", () => {
    const { worktree, head, commitOnMain, pushBranch, gate } = scenario();
    commitOnMain("apps/web/src/audio.ts", "export const audio = 0;\n");
    const main = git(worktree, "rev-parse", "origin/main").trim();
    const conflict = runGit(worktree, ["merge-tree", "--write-tree", head, main]);
    const [tree] = conflict.stdout.split("\n");
    const commit = git(worktree, "commit-tree", tree, "-p", head, "-p", main, "-m", "merge main").trim();
    git(worktree, "reset", "--quiet", "--hard", commit);
    pushBranch();

    expect(conflict.status).toBe(1);
    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse a merge of a branch that is not origin/main", () => {
    const { base, repo, worktree, pushBranch, gate } = scenario();
    const side = join(base, "side");
    git(repo, "worktree", "add", "--quiet", "-b", "side", side, "origin/main");
    commitFile(side, "apps/web/src/side.ts", "export const side = 1;\n");
    git(worktree, "merge", "--quiet", "--no-edit", "side");
    pushBranch();

    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse a merge whose first parent is main and whose second is the reviewed commit", () => {
    const { base, repo, worktree, head, commitOnMain, pushBranch, gate } = scenario();
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");
    // Made in a checkout at origin/main, then put on the branch: the tree is a clean merge, the parents are swapped.
    const swapped = join(base, "swapped");
    git(repo, "worktree", "add", "--quiet", "--detach", swapped, "origin/main");
    git(swapped, "merge", "--quiet", "--no-ff", "--no-edit", head);
    git(worktree, "reset", "--quiet", "--hard", headOf(swapped));
    pushBranch();

    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse a merge of origin/main and a third commit at once", () => {
    const { base, repo, worktree, commitOnMain, pushBranch, gate } = scenario();
    // The side branch starts before main moves, so neither contains the other and git keeps all three parents.
    const side = join(base, "side");
    git(repo, "worktree", "add", "--quiet", "-b", "side", side, "origin/main");
    commitFile(side, "apps/web/src/side.ts", "export const side = 1;\n");
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");
    git(worktree, "merge", "--quiet", "--no-edit", "origin/main", "side");
    pushBranch();

    expect(parentsOf(worktree)).toHaveLength(3);
    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse when the reviewed commit is no longer part of the branch", () => {
    const { worktree, pushBranch, gate } = scenario();
    git(worktree, "commit", "--quiet", "--amend", "-m", "rewritten");
    pushBranch();

    expect(refusalCodes(gate().stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should refuse, not fail, when the reviewed commit is not in this clone at all", () => {
    const { reviewedAt, gate } = scenario();
    reviewedAt(UNKNOWN_SHA);

    const result = gate();

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["unreviewed-commit"]);
  });

  test("should fetch origin before it looks, so a commit pushed from another clone is seen", () => {
    const { base, origin, pullRequestAt, gate } = scenario();
    const clone = join(base, "clone");
    git(base, "clone", "--quiet", "--branch", BRANCH, origin, clone);
    pullRequestAt(commitFile(clone, "apps/web/src/audio.ts", "export const audio = 4;\n"));
    git(clone, "push", "--quiet", "origin", BRANCH);

    const result = gate();

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["unreviewed-commit"]);
  });
});

describe("merge-gate.mjs main", () => {
  test("should refuse when origin/main has a commit the branch does not contain", () => {
    const { commitOnMain, gate } = scenario();
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");

    expect(refusalCodes(gate().stdout)).toEqual(["branch-behind-main"]);
  });

  test("should not count what main changed since the branch started as the branch's change", () => {
    const { commitOnMain, gate } = scenario();
    commitOnMain("docs/HLD.md", "main rewrote the design\n");

    expect(refusalCodes(gate().stdout)).toEqual(["branch-behind-main"]);
  });

  test("should not take a local branch named origin/main for origin's main", () => {
    const { repo, head, commitOnMain, gate } = scenario();
    commitOnMain("apps/web/src/other.ts", "export const other = 1;\n");
    // With the short name, git would resolve this branch first: the branch would seem to contain main.
    git(repo, "branch", "origin/main", head);

    expect(refusalCodes(gate().stdout)).toEqual(["branch-behind-main"]);
  });
});

describe("merge-gate.mjs where the gate runs", () => {
  test("should refuse when the script is not the main checkout's own copy", () => {
    const { gate } = scenario();

    const result = gate([], { script: join(REAL_REPO, GATE) });

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["gate-not-on-main"]);
  });

  test("should refuse when it is run from a linked worktree's copy, even one at origin/main", () => {
    const { base, repo, gate } = scenario();
    const linked = join(base, "linked");
    git(repo, "worktree", "add", "--quiet", "--detach", linked, "origin/main");

    const result = gate([], { script: join(linked, GATE), checkout: linked });

    expect(result.status).toBe(EXIT_REFUSED);
    expect(refusalCodes(result.stdout)).toEqual(["gate-not-on-main"]);
  });

  test("should refuse when the main checkout has a commit that is not on origin/main", () => {
    const { repo, gate } = scenario();
    commitFile(repo, "apps/web/src/local.ts", "export const local = 1;\n");

    expect(refusalCodes(gate().stdout)).toContain("gate-not-on-main");
  });

  test("should refuse when the main checkout is behind origin/main", () => {
    const { base, origin, gate } = scenario();
    const clone = join(base, "clone");
    git(base, "clone", "--quiet", origin, clone);
    commitFile(clone, "apps/web/src/other.ts", "export const other = 1;\n");
    git(clone, "push", "--quiet", "origin", "main");

    expect(refusalCodes(gate().stdout)).toContain("gate-not-on-main");
  });

  test.each([
    ["an edited file", PROTECTED_PATHS_FILE],
    ["a new file", ".claude/skills/review-round/extra.mjs"],
  ])("should refuse when the main checkout has %s under .claude that is not committed", (_what, path) => {
    const { repo, gate } = scenario();
    const before = existsSync(join(repo, path)) ? readFileSync(join(repo, path), "utf8") : "";
    write(repo, path, `${before}# not committed\n`);

    expect(refusalCodes(gate().stdout)).toEqual(["gate-not-on-main"]);
  });

  test("should not mind an untracked file of the owner outside .claude in the main checkout", () => {
    const { repo, head, gate } = scenario();
    write(repo, "workflow.md", "notes\n");

    expect(gate().stdout).toBe(`MERGE OK ${head}\n`);
  });
});

describe("merge-gate.mjs when it cannot look", () => {
  test.each([
    "pr.json",
    `issue-${ISSUE}.json`,
    "check-runs.json",
    "issue-comments.json",
    "inline-comments.json",
    "review-runs.json",
    "main-ci.json",
  ])("should print CHECK FAILED, exit 1 and not merge when gh cannot give %s", (file) => {
    const { answers, gate, calls } = scenario();
    rmSync(join(answers, file));

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test("should fail when an answer is not JSON", () => {
    const { answers, gate, calls } = scenario();
    writeFileSync(join(answers, "check-runs.json"), "<html>502</html>");

    expectCheckFailed(gate(["--merge"]), calls);
  });

  const NOT_FOUND = { message: "Not Found" };
  test.each([
    ["the pull request is empty", "pr.json", {}],
    ["the issue is empty", `issue-${ISSUE}.json`, {}],
    ["the issue has no labels", `issue-${ISSUE}.json`, { state: "OPEN" }],
    ["the check runs are an error, not pages", "check-runs.json", NOT_FOUND],
    ["a page of check runs is an error", "check-runs.json", [NOT_FOUND]],
    ["a check run has no app", "check-runs.json", [{ check_runs: [{ name: "checks", status: "completed" }] }]],
    ["the review runs are an error, not pages", "review-runs.json", NOT_FOUND],
    ["a page of review runs is an error", "review-runs.json", [NOT_FOUND]],
    ["a review run has no commit", "review-runs.json", [{ workflow_runs: [{ ...reviewRun(""), head_sha: null }] }]],
    [
      "a review run names its commit by a ref, which git would read as the head",
      "review-runs.json",
      [{ workflow_runs: [reviewRun(`refs/remotes/origin/${BRANCH}`)] }],
    ],
    [
      "a review run has no end",
      "review-runs.json",
      [{ workflow_runs: [{ ...reviewRun(UNKNOWN_SHA), updated_at: null }] }],
    ],
    [
      "a review run's time is not in GitHub's form",
      "review-runs.json",
      [{ workflow_runs: [reviewRun(UNKNOWN_SHA, "2026-12-02T10:00:00.000+00:00")] }],
    ],
    ["the summary comments are an error, not pages", "issue-comments.json", NOT_FOUND],
    ["a summary comment has no author", "issue-comments.json", [[{ created_at: IN_ROUND, body: "No blockers" }]]],
    ["a summary comment has no text", "issue-comments.json", [[{ user: BOT, created_at: IN_ROUND }]]],
    ["a summary comment has no time", "issue-comments.json", [[comment(CLEAN_SUMMARY, { created_at: null })]]],
    [
      "a summary comment's author has no login",
      "issue-comments.json",
      [[comment(CLEAN_SUMMARY, { user: { type: "Bot" } })]],
    ],
    [
      "a summary comment's author has no account type",
      "issue-comments.json",
      [[comment(CLEAN_SUMMARY, { user: { login: BOT.login } })]],
    ],
    ["the inline comments are an error, not pages", "inline-comments.json", NOT_FOUND],
    ["an inline comment has no author", "inline-comments.json", [[{ created_at: IN_ROUND, body: "[blocker]" }]]],
    [
      "an inline comment's author has no account type",
      "inline-comments.json",
      [[inlineComment("[blocker]", UNKNOWN_SHA, { user: { login: BOT.login } })]],
    ],
    [
      "an inline comment has no time",
      "inline-comments.json",
      [[inlineComment("[blocker]", UNKNOWN_SHA, { created_at: null })]],
    ],
    [
      "an inline comment has no file",
      "inline-comments.json",
      [[inlineComment("[blocker]", UNKNOWN_SHA, { path: null })]],
    ],
    ["an inline comment has no commit", "inline-comments.json", [[inlineComment("[blocker]", null)]]],
    ["CI on main is an error", "main-ci.json", NOT_FOUND],
    ["the newest CI run on main has no commit", "main-ci.json", { workflow_runs: [{ status: "completed" }] }],
  ])("should fail when %s", (_what, file, value) => {
    const { answer, gate, calls } = scenario();
    answer(file, value);

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test.each([
    ["starts with a dash", "--upload-pack=x"],
    // Without the check this one would pass: git reads it as the branch's own head.
    ["is a git expression for the same commit", `${BRANCH}~0`],
  ])("should fail when the branch name GitHub gives %s", (_what, headRefName) => {
    const { head, pullRequestAt, gate, calls } = scenario();
    pullRequestAt(head, { headRefName });

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test("should fail when the pull request's creation time is not in GitHub's form", () => {
    const { head, pullRequestAt, gate, calls } = scenario();
    pullRequestAt(head, { createdAt: "2026-12-01" });

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test("should fail when the pull request closes an issue of another repository with a ready issue's number", () => {
    const { head, pullRequestAt, gate, calls } = scenario();
    pullRequestAt(head, { closingIssuesReferences: [closingIssue(ISSUE, "https://github.com/other/repo")] });

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test("should fail when GitHub's head commit is not the head of the branch on origin", () => {
    const { pullRequestAt, gate, calls } = scenario();
    pullRequestAt("f".repeat(40));

    expectCheckFailed(gate(["--merge"]), calls);
  });

  test("should fail when the first argument is a folder inside the main checkout, where git reads paths differently", () => {
    const { repo, gate, calls } = scenario();

    expectCheckFailed(gate(["--merge"], { checkout: join(repo, "apps") }), calls);
  });

  test("should fail when the first argument is not a git checkout", () => {
    const { gate, calls } = scenario();

    expectCheckFailed(gate([], { checkout: tempDir("merge-gate-plain-") }), calls);
  });

  test.each(brokenLists(parseProtectedPattern(REAL_LIST)))(
    "should fail when the list of protected paths %s",
    (_what, list) => {
      const { repo, gate, calls } = scenario();
      if (list === null) rmSync(join(repo, PROTECTED_PATHS_FILE));
      else write(repo, PROTECTED_PATHS_FILE, list);

      expectCheckFailed(gate(["--merge"]), calls);
    },
  );

  test.each([
    ["no pull request number", ""],
    ["a pull request number that is not a number", "7;echo"],
    ["a pull request given as a branch name", BRANCH],
  ])("should exit 2 with the usage for %s", (_what, pullRequest) => {
    const { gate, calls } = scenario();

    const result = gate([], { pullRequest });

    expect(result.status).toBe(EXIT_USAGE);
    expect(result.stderr).toMatch(/usage: /);
    expect(calls()).toBe("");
  });

  test("should exit 2 for a flag it does not know, and not merge", () => {
    const { gate, calls } = scenario();

    const result = gate(["--merge", "--admin"]);

    expect(result.status).toBe(EXIT_USAGE);
    expect(calls()).toBe("");
  });
});

describe("merge-gate-rules.mjs REQUIRED_CI_JOBS", () => {
  test("should be exactly the jobs of .github/workflows/ci.yml", () => {
    const workflow = readFileSync(join(REAL_REPO, ".github/workflows/ci.yml"), "utf8");
    const jobs = [...workflow.slice(workflow.indexOf("\njobs:\n")).matchAll(/^ {2}([\w-]+):$/gm)].map(
      (match) => match[1],
    );

    expect(jobs.length).toBeGreaterThan(0);
    expect(REQUIRED_CI_JOBS.toSorted()).toEqual(jobs.toSorted());
  });

  // A job of ci.yml the ruleset leaves out is one GitHub lets a merge skip.
  test("should be exactly the checks the ruleset requires, each from GitHub Actions", () => {
    const rules = RULESET.rules.filter((rule) => rule.type === "required_status_checks");
    const byName = ([first], [second]) => first.localeCompare(second);

    expect(rules).toHaveLength(1);
    expect(
      rules[0].parameters.required_status_checks.map((check) => [check.context, check.integration_id]).toSorted(byName),
    ).toEqual(REQUIRED_CI_JOBS.map((job) => [job, GITHUB_ACTIONS_APP_ID]).toSorted(byName));
  });
});

describe("the ruleset main-protection", () => {
  test("should allow the merge commit the gate makes", () => {
    const rules = RULESET.rules.filter((rule) => rule.type === "pull_request");

    expect(rules).toHaveLength(1);
    expect(rules[0].parameters.allowed_merge_methods).toContain("merge");
  });
});
