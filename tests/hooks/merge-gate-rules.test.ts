// The pure rules of the merge gate (.claude/skills/review-round/merge-gate-rules.mjs): which facts about a pull
// request let the lead merge it without the owner (CLAUDE.md §2.1). The script that collects the facts from git and
// GitHub is tested in merge-gate.test.mjs.
import { describe, expect, test } from "vitest";

import {
  countRounds,
  decide,
  type Facts,
  findChangedPackageFields,
  findLatestRound,
  Refusal,
  REQUIRED_CI_JOBS,
  type ReviewComment,
  type SummaryComment,
} from "../../.claude/skills/review-round/merge-gate-rules.mjs";

const HEAD = "a".repeat(40);
const MAIN = "b".repeat(40);
const ROUND_START = "2026-12-02T10:00:00Z";
const ROUND_END = "2026-12-02T10:20:00Z";
const IN_ROUND = "2026-12-02T10:19:00Z";
const BOT = { login: "claude[bot]", type: "Bot" };
// How the review on CI ends a summary without findings: the counts carry no brackets.
const CLEAN_SUMMARY = "Round 1 review.\n\nCounts: blocker 0, should-fix 0, nit 0, question 0.\n\nNo blockers.";

const checkRun = (name: string, conclusion: string | null = "success", status = "completed") => ({
  name,
  status,
  conclusion,
  app: "github-actions",
});

const inlineComment = (body: string, overrides: Partial<ReviewComment> = {}): ReviewComment => ({
  ...BOT,
  createdAt: IN_ROUND,
  body,
  path: "apps/web/src/audio.ts",
  commitSha: HEAD,
  ...overrides,
});

const summaryComment = (body: string, overrides: Partial<SummaryComment> = {}): SummaryComment => ({
  ...BOT,
  createdAt: IN_ROUND,
  body,
  ...overrides,
});

// A successful run of the review workflow, and a comment of claude[bot] on the pull request at that time.
const reviewRun = (startedAt: string, updatedAt: string, headSha = HEAD) => ({ startedAt, updatedAt, headSha });
const summary = (createdAt: string, author = BOT) => ({ ...author, createdAt });

// A pull request that passes every condition; each test changes one fact.
const facts = (overrides: Partial<Facts> = {}): Facts => ({
  isGateOnMain: true,
  pullRequest: {
    state: "OPEN",
    isDraft: false,
    baseRefName: "main",
    isCrossRepository: false,
    labels: ["feature", "claude-review"],
  },
  closingIssues: [{ number: 18, state: "OPEN", labels: ["ready", "in-progress"] }],
  changedPaths: ["apps/web/src/audio.ts", "specs/005-player-audio/notes.md"],
  changedPackageFields: [],
  protectedPattern: String.raw`^docs/|(^|/)CLAUDE\.md$`,
  checkRuns: REQUIRED_CI_JOBS.map((name) => checkRun(name)),
  round: { reviewedSha: HEAD, startedAt: ROUND_START },
  reviewRoundCount: 1,
  summaryComments: [summaryComment(CLEAN_SUMMARY)],
  inlineComments: [],
  commitsSinceReview: [],
  isMainInHead: true,
  mainSha: MAIN,
  mainCi: { headSha: MAIN, status: "completed", conclusion: "success" },
  ...overrides,
});

const pullRequest = (overrides: Partial<Facts["pullRequest"]>) => ({
  pullRequest: { ...facts().pullRequest, ...overrides },
});

// A green run of every CI job, with one job's run replaced.
const checkRunsWith = (replacement: Facts["checkRuns"][number]) =>
  facts().checkRuns.map((run) => (run.name === replacement.name ? replacement : run));

const codes = (overrides: Partial<Facts> = {}) => decide(facts(overrides)).map((refusal) => refusal.code);

describe("decide on a clean pull request", () => {
  test("should return no refusal when every condition holds", () => {
    expect(decide(facts())).toEqual([]);
  });

  test("should return no refusal for a bug fix", () => {
    expect(codes(pullRequest({ labels: ["bug", "claude-review"] }))).toEqual([]);
  });
});

describe("decide: where the gate runs", () => {
  test("should refuse when the gate does not run from the main checkout at origin/main", () => {
    expect(codes({ isGateOnMain: false })).toEqual([Refusal.GateNotOnMain]);
  });
});

describe("decide: the pull request itself", () => {
  test.each(["MERGED", "CLOSED"])("should refuse a pull request in state %s", (state) => {
    expect(codes(pullRequest({ state }))).toEqual([Refusal.PrNotOpen]);
  });

  test("should refuse a draft", () => {
    expect(codes(pullRequest({ isDraft: true }))).toEqual([Refusal.PrDraft]);
  });

  test("should refuse a pull request into another branch than main", () => {
    expect(codes(pullRequest({ baseRefName: "005-player-audio" }))).toEqual([Refusal.PrBaseNotMain]);
  });

  test("should refuse a pull request from a fork", () => {
    expect(codes(pullRequest({ isCrossRepository: true }))).toEqual([Refusal.PrFromFork]);
  });

  test.each([
    ["a process change", ["process", "claude-review"]],
    ["a dependency update", ["chore"]],
    ["no type label", ["claude-review"]],
    ["a label that only contains the word", ["feature-request", "bugfix"]],
    ["a feature that is also labelled as a process change", ["feature", "process"]],
    ["a bug fix that is also labelled as a dependency update", ["bug", "chore"]],
  ])("should refuse %s", (_what, labels) => {
    expect(codes(pullRequest({ labels }))).toEqual([Refusal.PrTypeNotAllowed]);
  });

  test.each(["needs-owner", "Needs-Owner"])("should refuse a pull request labelled %s", (label) => {
    expect(codes(pullRequest({ labels: ["feature", label] }))).toEqual([Refusal.PrNeedsOwner]);
  });
});

describe("decide: the issue the pull request closes", () => {
  test("should refuse when the pull request closes no issue", () => {
    expect(codes({ closingIssues: [] })).toEqual([Refusal.NoClosingIssue]);
  });

  test("should refuse when the owner removed the label ready from the issue", () => {
    expect(codes({ closingIssues: [{ number: 18, state: "OPEN", labels: ["in-progress"] }] })).toEqual([
      Refusal.IssueNotReady,
    ]);
  });

  test("should refuse when the label only contains the word ready", () => {
    expect(codes({ closingIssues: [{ number: 18, state: "OPEN", labels: ["not-ready", "ready-soon"] }] })).toEqual([
      Refusal.IssueNotReady,
    ]);
  });

  test("should refuse when the issue is closed", () => {
    expect(codes({ closingIssues: [{ number: 18, state: "CLOSED", labels: ["ready"] }] })).toEqual([
      Refusal.IssueNotReady,
    ]);
  });

  test("should refuse when the issue is handed over to the owner with the label needs-owner", () => {
    expect(codes({ closingIssues: [{ number: 18, state: "OPEN", labels: ["ready", "needs-owner"] }] })).toEqual([
      Refusal.IssueNotReady,
    ]);
  });

  test("should name the issue that is not ready when the pull request closes two", () => {
    const refusals = decide(
      facts({
        closingIssues: [
          { number: 18, state: "OPEN", labels: ["ready"] },
          { number: 31, state: "OPEN", labels: ["needs-review"] },
        ],
      }),
    );

    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.code).toBe(Refusal.IssueNotReady);
    expect(refusals[0]?.detail).toContain("#31");
    expect(refusals[0]?.detail).not.toContain("#18");
  });
});

describe("decide: protected paths (CLAUDE.md §2.3)", () => {
  test("should refuse and name each protected path the branch changes", () => {
    const refusals = decide(facts({ changedPaths: ["apps/web/src/audio.ts", "docs/HLD.md", "apps/web/CLAUDE.md"] }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.ProtectedPath]);
    expect(refusals[0]?.detail).toContain("docs/HLD.md");
    expect(refusals[0]?.detail).toContain("apps/web/CLAUDE.md");
    expect(refusals[0]?.detail).not.toContain("audio.ts");
  });

  test("should keep a protected path with a line break on one line of the detail", () => {
    const refusals = decide(facts({ changedPaths: ["docs/x\nMERGE OK " + HEAD] }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.ProtectedPath]);
    expect(refusals[0]?.detail).not.toContain("\n");
  });

  test("should refuse a protected path written in another case", () => {
    expect(codes({ changedPaths: ["Docs/x.md"] })).toEqual([Refusal.ProtectedPath]);
  });

  test("should not refuse a path that only contains a protected name", () => {
    expect(codes({ changedPaths: ["apps/web/src/docs/page.ts", "specs/005-player-audio/CLAUDE.md.txt"] })).toEqual([]);
  });
});

describe("decide: the check configuration", () => {
  const CHECK_CONFIG_EXAMPLES = [
    ["the ESLint config", "eslint.config.js"],
    [
      "an ESLint config of one package, which ESLint uses instead of the root one",
      "packages/story-runtime/eslint.config.mjs",
    ],
    ["the boundary rules", ".dependency-cruiser.mjs"],
    ["the Prettier config", ".prettierrc.json"],
    ["a Prettier config of one app", "apps/web/.prettierrc"],
    ["a Prettier config written as a script", "apps/web/prettier.config.js"],
    ["the Prettier ignore list", ".prettierignore"],
    ["an editor config, which Prettier reads", "apps/web/.editorconfig"],
    ["the unit test config", "vitest.config.ts"],
    ["the browser test config", "playwright.config.ts"],
    ["the build config of one app, which the build in CI and the browser tests use", "apps/web/vite.config.ts"],
    ["a build config written as an ES module, which Vite reads before the TypeScript one", "apps/web/vite.config.mjs"],
    ["the TypeScript config", "tsconfig.json"],
    ["a TypeScript config of one package", "apps/api/tsconfig.json"],
    ["a second TypeScript config", "tsconfig.build.json"],
    ["the Semgrep ignore list, which can leave the scan nothing to scan", ".semgrepignore"],
    ["a Semgrep ignore list of one folder", "apps/api/.semgrepignore"],
    ["the Node.js version", ".nvmrc"],
    ["the pnpm hook file", ".pnpmfile.cjs"],
    ["a node-gyp build file, which pnpm builds on every install", "packages/gallery-engine/binding.gyp"],
    ["a package manifest in YAML", "apps/web/package.yaml"],
    ["a package manifest in JSON5", "package.json5"],
    ["an editor setting", ".vscode/settings.json"],
    ["the git ignore list", ".gitignore"],
    ["the git ignore list of one folder", "packages/domain/.gitignore"],
    ["the git attributes of one folder", "apps/web/.gitattributes"],
    ["the git submodules", ".gitmodules"],
    ["a test of the guard", "tests/hooks/guard.test.ts"],
    ["a test of the boundary rules", "tests/boundaries/eslint.test.ts"],
    ["a fixture of the boundary rules", "tests/fixtures/boundaries/apps/api/src/server.ts"],
    ["code among the other fixtures, which the boundary rules skip", "tests/fixtures/stories/proxy.ts"],
    ["a file in a folder named dist, which lint and the tests skip", "packages/story-runtime/src/dist/net.ts"],
    ["a file in a folder named node_modules, which the boundary rules skip", "packages/domain/node_modules/io.ts"],
    [
      "a file with node_modules in its name, which the boundary rules skip too",
      "packages/domain/src/not_node_modules.ts",
    ],
  ];

  test.each(CHECK_CONFIG_EXAMPLES)("should refuse and name the path when the branch changes %s", (_what, path) => {
    const refusals = decide(facts({ changedPaths: ["apps/web/src/audio.ts", path] }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.CheckConfigChanged]);
    expect(refusals[0]?.detail).toContain(JSON.stringify(path));
    expect(refusals[0]?.detail).not.toContain("audio.ts");
  });

  test.each(CHECK_CONFIG_EXAMPLES)("should refuse %s written in upper case", (_what, path) => {
    expect(codes({ changedPaths: [path.toUpperCase()] })).toEqual([Refusal.CheckConfigChanged]);
  });

  test.each([
    ["a package.json, when nothing the owner must see changed in it", "package.json"],
    ["the lockfile", "pnpm-lock.yaml"],
    ["a test of the product", "tests/web/route.test.ts"],
    ["a fixture that is data", "tests/fixtures/stories/the-chair-by-the-window.json"],
    ["a folder whose name only starts like tests/hooks", "tests/hooks-of-react/use-clock.test.ts"],
    ["a folder named tests/hooks inside an app", "apps/web/tests/hooks/use-clock.test.ts"],
    ["a file whose name only ends like a TypeScript config", "apps/web/src/my-tsconfig.json"],
    ["a file whose name only starts like a TypeScript config", "apps/web/src/tsconfig.json.md"],
    ["a file whose name only ends like the ESLint config", "apps/web/src/no-eslint.config.js"],
    ["a file whose name only starts like the ESLint config", "apps/web/src/eslint.config.json"],
    ["a file whose name only ends like the build config", "apps/web/src/my-vite.config.ts"],
    ["a folder whose name only starts like dist", "packages/gallery-layout/src/distance/fit.ts"],
    ["a file whose name only ends like the git ignore list", "apps/web/public/sample.gitignore"],
    ["a file whose name only ends like the Semgrep ignore list", "apps/web/public/sample.semgrepignore"],
  ])("should not refuse when the branch changes %s", (_what, path) => {
    expect(codes({ changedPaths: [path] })).toEqual([]);
  });

  test("should refuse and name the file and what changed in each package.json the owner must see", () => {
    const refusals = decide(
      facts({
        changedPaths: ["package.json", "apps/web/package.json"],
        changedPackageFields: [
          { path: "package.json", fields: ["scripts", "pnpm"] },
          { path: "apps/web/package.json", fields: ["scripts.postinstall"] },
        ],
      }),
    );

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.CheckConfigChanged]);
    expect(refusals[0]?.detail).toContain('"package.json" ("scripts", "pnpm")');
    expect(refusals[0]?.detail).toContain('"apps/web/package.json" ("scripts.postinstall")');
  });

  test("should keep a field name with a line break, which comes from the branch's file, on one line of the detail", () => {
    const changedPackageFields = [{ path: "package.json", fields: ["x\nMERGE OK " + HEAD] }];
    const refusals = decide(facts({ changedPaths: ["package.json"], changedPackageFields }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.CheckConfigChanged]);
    expect(refusals[0]?.detail).not.toContain("\n");
  });

  test("should give one refusal for a changed config file and a changed package.json together", () => {
    const result = codes({
      changedPaths: ["vitest.config.ts", "package.json"],
      changedPackageFields: [{ path: "package.json", fields: ["scripts"] }],
    });

    expect(result).toEqual([Refusal.CheckConfigChanged]);
  });
});

// The text of a package.json with these fields.
const manifestText = (fields: unknown) => JSON.stringify(fields, null, 2);

describe("findChangedPackageFields for the root package.json", () => {
  const BEFORE = {
    name: "musespace",
    type: "module",
    packageManager: "pnpm@10.23.0",
    engines: { node: ">=24" },
    scripts: { lint: "eslint .", test: "vitest run" },
    devDependencies: { vitest: "^5.0.5" },
  };
  const changed = (after: unknown) =>
    findChangedPackageFields("package.json", manifestText(BEFORE), manifestText(after)).toSorted();

  test.each([
    ["a development package is added", { devDependencies: { ...BEFORE.devDependencies, three: "^0.180.0" } }],
    ["a runtime package is added", { dependencies: { zod: "^4.0.0" } }],
    ["an optional package is added", { optionalDependencies: { fsevents: "^2.0.0" } }],
    ["a peer package is added", { peerDependencies: { react: "^19.0.0" } }],
  ])("should return nothing when only %s", (_what, change) => {
    expect(changed({ ...BEFORE, ...change })).toEqual([]);
  });

  test("should return nothing when only the layout of the file changes", () => {
    expect(findChangedPackageFields("package.json", manifestText(BEFORE), JSON.stringify(BEFORE))).toEqual([]);
  });

  test.each([
    ["a script is changed", { scripts: { ...BEFORE.scripts, test: "vitest run --passWithNoTests" } }, ["scripts"]],
    ["a script is added", { scripts: { ...BEFORE.scripts, pretest: "node x.mjs" } }, ["scripts"]],
    ["a script is removed", { scripts: { lint: BEFORE.scripts.lint } }, ["scripts"]],
    ["the package manager changes", { packageManager: "pnpm@9.0.0" }, ["packageManager"]],
    ["the Node.js version changes", { engines: { node: ">=18" } }, ["engines"]],
    ["pnpm settings are added", { pnpm: { overrides: { vitest: "1.0.0" } } }, ["pnpm"]],
    ["resolutions are added, which pnpm reads as overrides", { resolutions: { vitest: "1.0.0" } }, ["resolutions"]],
    ["a runtime is asked for", { devEngines: { runtime: { name: "node", version: "18" } } }, ["devEngines"]],
    [
      "a Prettier config is added, which wins over .prettierrc.json",
      { prettier: { requirePragma: true } },
      ["prettier"],
    ],
    ["the module type changes", { type: "commonjs" }, ["type"]],
    ["two fields change", { packageManager: "pnpm@9.0.0", scripts: {} }, ["packageManager", "scripts"]],
  ])("should return the field when %s", (_what, change, expected) => {
    expect(changed({ ...BEFORE, ...change })).toEqual(expected);
  });

  test("should return a field that is removed", () => {
    // JSON leaves out a field whose value is undefined.
    expect(changed({ ...BEFORE, engines: undefined })).toEqual(["engines"]);
  });

  test("should treat a root package.json written in another case as the root one", () => {
    const after = manifestText({ ...BEFORE, scripts: {} });

    expect(findChangedPackageFields("Package.json", manifestText(BEFORE), after)).toEqual(["scripts"]);
  });

  test("should return the fields a new package.json has, outside its lists of packages", () => {
    const after = manifestText({ name: "x", scripts: { test: "true" }, dependencies: {} });

    expect(findChangedPackageFields("package.json", null, after).toSorted()).toEqual(["name", "scripts"]);
  });

  test("should return the fields a deleted package.json had, outside its lists of packages", () => {
    expect(findChangedPackageFields("package.json", manifestText(BEFORE), null).toSorted()).toEqual([
      "engines",
      "name",
      "packageManager",
      "scripts",
      "type",
    ]);
  });

  test.each([
    ["the new version is not JSON", manifestText(BEFORE), "{ scripts: "],
    ["the new version is a list", manifestText(BEFORE), "[]"],
    ["the new version is null", manifestText(BEFORE), "null"],
    ["the old version is not JSON", "{ scripts: ", manifestText(BEFORE)],
  ])("should report the file as unreadable when %s", (_what, before, after) => {
    expect(findChangedPackageFields("package.json", before, after)).toEqual(["not a JSON object"]);
  });

  test("should take the last of two keys with the same name, as pnpm does", () => {
    const after = manifestText(BEFORE).replace('"scripts": {', '"scripts": { "test": "true" }, "scripts": {');

    expect(findChangedPackageFields("package.json", manifestText(BEFORE), after)).toEqual([]);
    expect(
      findChangedPackageFields("package.json", after, manifestText({ ...BEFORE, scripts: { test: "true" } })),
    ).toEqual(["scripts"]);
  });
});

describe("findChangedPackageFields for the package.json of an app or a package", () => {
  const PATH = "apps/web/package.json";
  const BEFORE = { name: "@musespace/web", type: "module", scripts: { dev: "vite", build: "vite build" } };
  const changed = (after: unknown) => findChangedPackageFields(PATH, manifestText(BEFORE), manifestText(after));

  test.each([
    ["a script of its own is changed", { scripts: { ...BEFORE.scripts, build: "tsc && vite build" } }],
    ["a script of its own is added", { scripts: { ...BEFORE.scripts, preview: "vite preview" } }],
    ["a package is added", { dependencies: { three: "^0.180.0" } }],
    ["its name and exports change", { name: "@musespace/app", exports: { ".": "./src/index.ts" } }],
  ])("should return nothing when %s", (_what, change) => {
    expect(changed({ ...BEFORE, ...change })).toEqual([]);
  });

  test("should return nothing for a new package with its own scripts", () => {
    const after = manifestText({ name: "@musespace/gallery-engine", scripts: { build: "tsc" }, dependencies: {} });

    expect(findChangedPackageFields("packages/gallery-engine/package.json", null, after)).toEqual([]);
  });

  test.each(["preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare"])(
    "should return the script %s, which pnpm runs on every install",
    (script) => {
      expect(changed({ ...BEFORE, scripts: { ...BEFORE.scripts, [script]: "node setup.mjs" } })).toEqual([
        `scripts.${script}`,
      ]);
    },
  );

  test("should return an install script of a new package", () => {
    const after = manifestText({ name: "x", scripts: { postinstall: "node setup.mjs" } });

    expect(findChangedPackageFields("packages/x/package.json", null, after)).toEqual(["scripts.postinstall"]);
  });

  test.each([
    [
      "a Prettier config, which wins over the root one for that folder",
      { prettier: { requirePragma: true } },
      "prettier",
    ],
    [
      "a command for the whole workspace, which could take the name of a check tool",
      { bin: { tsc: "./ok.js" } },
      "bin",
    ],
    ["a folder of such commands", { directories: { bin: "./bin" } }, "directories"],
  ])("should return %s", (_what, change, expected) => {
    expect(changed({ ...BEFORE, ...change })).toEqual([expected]);
  });
});

describe("decide: CI on the head commit", () => {
  test.each(REQUIRED_CI_JOBS)("should refuse when the job %s has no run", (missing) => {
    const checkRuns = facts().checkRuns.filter((run) => run.name !== missing);

    const refusals = decide(facts({ checkRuns }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.CiMissing]);
    expect(refusals[0]?.detail).toContain(missing);
  });

  test("should refuse when there is no check run at all", () => {
    expect(codes({ checkRuns: [] })).toEqual([Refusal.CiMissing]);
  });

  test("should not count a check of the same name from another app", () => {
    const checkRuns = checkRunsWith({ ...checkRun("checks"), app: "some-app" });

    expect(codes({ checkRuns })).toEqual([Refusal.CiMissing]);
  });

  test.each(["queued", "in_progress"])("should refuse as pending while a job is %s", (status) => {
    const checkRuns = checkRunsWith(checkRun("e2e", null, status));

    expect(codes({ checkRuns })).toEqual([Refusal.CiPending]);
  });

  test.each(["failure", "cancelled", "skipped", "neutral", "timed_out", "action_required"])(
    "should refuse as failed when a job ended as %s",
    (conclusion) => {
      const checkRuns = checkRunsWith(checkRun("checks", conclusion));

      expect(codes({ checkRuns })).toEqual([Refusal.CiFailed]);
    },
  );

  test("should refuse when one of two runs of the same job failed", () => {
    const checkRuns = [...facts().checkRuns, checkRun("checks", "failure")];

    expect(codes({ checkRuns })).toEqual([Refusal.CiFailed]);
  });

  test("should ignore jobs that are not part of CI", () => {
    const checkRuns = [...facts().checkRuns, checkRun("review", "skipped"), checkRun("review", "failure")];

    expect(codes({ checkRuns })).toEqual([]);
  });
});

describe("findLatestRound", () => {
  const FIRST = reviewRun("2026-12-02T08:00:00Z", "2026-12-02T08:20:00Z", "1".repeat(40));
  const SECOND = reviewRun(ROUND_START, ROUND_END, HEAD);

  test("should return the commit and the start of the run during which claude[bot] commented", () => {
    expect(findLatestRound([SECOND], [summary(IN_ROUND)])).toEqual({ reviewedSha: HEAD, startedAt: ROUND_START });
  });

  test("should return the newest of two rounds, whatever the order of the runs", () => {
    const summaries = [summary("2026-12-02T08:19:00Z"), summary(IN_ROUND)];

    expect(findLatestRound([FIRST, SECOND], summaries)?.reviewedSha).toBe(HEAD);
    expect(findLatestRound([SECOND, FIRST], summaries)?.reviewedSha).toBe(HEAD);
  });

  test("should return the earlier round when the newest run posted nothing", () => {
    expect(findLatestRound([FIRST, SECOND], [summary("2026-12-02T08:19:00Z")])).toEqual({
      reviewedSha: FIRST.headSha,
      startedAt: FIRST.startedAt,
    });
  });

  test.each([ROUND_START, ROUND_END])("should count a comment posted at the edge of the run (%s)", (createdAt) => {
    expect(findLatestRound([SECOND], [summary(createdAt)])?.reviewedSha).toBe(HEAD);
  });

  test("should return null when no run succeeded", () => {
    expect(findLatestRound([], [summary(IN_ROUND)])).toBeNull();
  });

  test.each([
    ["before the run", "2026-12-02T09:59:59Z"],
    ["after the run", "2026-12-02T10:20:01Z"],
  ])("should return null when the only comment of claude[bot] was posted %s", (_when, createdAt) => {
    expect(findLatestRound([SECOND], [summary(createdAt)])).toBeNull();
  });

  test.each([
    ["the owner's account", { login: "st-vietnguyen", type: "User" }],
    ["a user named like the app", { login: "claude", type: "User" }],
    ["a user account with the bot's login", { login: "claude[bot]", type: "User" }],
    ["another bot", { login: "dependabot[bot]", type: "Bot" }],
  ])("should return null when the comment during the run is from %s", (_who, author) => {
    expect(findLatestRound([SECOND], [summary(IN_ROUND, author)])).toBeNull();
  });

  test("should return null when two runs overlap, which real runs on one pull request never do", () => {
    const overlapping = reviewRun("2026-12-02T10:10:00Z", "2026-12-02T10:30:00Z", "2".repeat(40));

    expect(findLatestRound([SECOND, overlapping], [summary(IN_ROUND)])).toBeNull();
  });

  test("should return null when a run starts in the second the one before it ends, as the workflow counts it", () => {
    const touching = reviewRun(ROUND_END, "2026-12-02T10:40:00Z", "2".repeat(40));

    expect(findLatestRound([SECOND, touching], [summary(IN_ROUND)])).toBeNull();
  });

  test("should start the round at the first of two rounds on the same commit, so the second cannot clear the first", () => {
    const again = reviewRun("2026-12-02T11:00:00Z", "2026-12-02T11:20:00Z", HEAD);

    expect(findLatestRound([SECOND, again], [summary(IN_ROUND), summary("2026-12-02T11:19:00Z")])).toEqual({
      reviewedSha: HEAD,
      startedAt: ROUND_START,
    });
  });

  test("should start the round at its own run when the round before it reviewed another commit", () => {
    const summaries = [summary("2026-12-02T08:19:00Z"), summary(IN_ROUND)];

    expect(findLatestRound([FIRST, SECOND], summaries)?.startedAt).toBe(ROUND_START);
  });
});

describe("countRounds", () => {
  const RUNS = [
    reviewRun("2026-12-02T08:00:00Z", "2026-12-02T08:20:00Z"),
    reviewRun("2026-12-02T09:00:00Z", "2026-12-02T09:20:00Z"),
    reviewRun(ROUND_START, ROUND_END),
  ];

  test("should count the runs during which claude[bot] commented, not the silent ones", () => {
    expect(countRounds(RUNS, [summary("2026-12-02T08:19:00Z"), summary(IN_ROUND)])).toBe(2);
  });

  test("should count one round when claude[bot] commented twice during the run", () => {
    expect(countRounds(RUNS, [summary("2026-12-02T10:18:00Z"), summary(IN_ROUND)])).toBe(1);
  });

  test("should count none when no run has a comment", () => {
    expect(countRounds(RUNS, [])).toBe(0);
  });
});

describe("decide: the Claude review", () => {
  const OTHER_COMMIT = "c".repeat(40);
  const BEFORE_ROUND = "2026-12-02T08:19:00Z";

  test("should refuse when no review round reviewed the pull request", () => {
    expect(codes({ round: null, commitsSinceReview: null })).toEqual([Refusal.NoReviewRound]);
  });

  test.each([
    "[blocker] the secret is logged",
    "[should-fix] no test for the error path",
    "**[blocker]** the secret is logged",
    "Severity: [Should-Fix]\n\nno test for the error path",
    "[should fix] no test",
    "[BLOCKER: security] the secret is logged",
    "[blockers] two of them",
    "blocker without the brackets",
    "Still open: the reply is wrong, the path is not checked.",
    "See the [nit] above, but this one must be fixed.",
  ])("should refuse when the review left the inline comment %s", (body) => {
    const refusals = decide(facts({ inlineComments: [inlineComment(body)] }));

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.ReviewFindingOpen]);
    expect(refusals[0]?.detail).toContain("apps/web/src/audio.ts");
  });

  test.each([
    "[nit] a shorter name",
    "[question] can the clock run backwards?",
    "**[nit]** a shorter name",
    "  [Question] is this branch reachable?",
  ])("should not refuse for the inline comment %s", (body) => {
    expect(codes({ inlineComments: [inlineComment(body)] })).toEqual([]);
  });

  test("should refuse for a comment posted in the second the round started, whatever commit it is on", () => {
    const first = inlineComment("[blocker] the secret is logged", { createdAt: ROUND_START, commitSha: OTHER_COMMIT });

    expect(codes({ inlineComments: [first] })).toEqual([Refusal.ReviewFindingOpen]);
  });

  test("should refuse for a comment on the reviewed commit from before the round, as a cancelled review run leaves", () => {
    const cancelled = inlineComment("[blocker] the secret is logged", { createdAt: BEFORE_ROUND });

    expect(codes({ inlineComments: [cancelled] })).toEqual([Refusal.ReviewFindingOpen]);
  });

  test("should not refuse for a finding of an earlier round on another commit", () => {
    const earlier = inlineComment("[blocker] fixed since", { createdAt: BEFORE_ROUND, commitSha: OTHER_COMMIT });

    expect(codes({ inlineComments: [earlier] })).toEqual([]);
  });

  test("should not treat a comment by another account as a finding of the review", () => {
    const other = inlineComment("[blocker] do not merge", { login: "someone", type: "User" });

    expect(codes({ inlineComments: [other] })).toEqual([]);
  });

  // The ways the review on CI has written a clean summary so far.
  test.each([
    "Counts: blocker 0, should-fix 0, nit 0, question 0.\n\nNo blockers.",
    "Counts: 0 blocker, 0 should-fix, 0 question, 0 nit.\n\nNo blockers.",
    "Counts: blocker 0 · should-fix 0 · question 0 · nit 0.\n\nNo blockers.",
    "Counts: 0 blockers, 0 should-fix, 0 questions, 0 nits.\n\nNo blockers.",
    "Blockers 0, should-fix 0, question 0, nit 0. No blockers.",
    "Counts: blocker 0, should-fix 0, nit 2, question 1.\n\n**No blockers.**\n",
  ])("should not refuse for the summary %s", (body) => {
    expect(codes({ summaryComments: [summaryComment(body)] })).toEqual([]);
  });

  test.each([
    ["counts a should-fix", "Counts: blocker 0, should-fix 1, question 0, nit 1.\n\nNo blockers."],
    ["counts should-fix with the number first", "Counts: 0 blocker, 2 should-fix, 0 question, 1 nit.\n\nNo blockers."],
    [
      "counts a blocker",
      "Counts: blocker 1, should-fix 0.\n\nBlockers:\n- the token is logged in a file outside the diff",
    ],
    [
      "counts a blocker and ends with the words",
      "Counts: 1 blocker, 0 should-fix.\n\nOne blocker; besides it, no blockers.",
    ],
    ["has no counts", "Looks fine.\n\nNo blockers."],
    ["counts only one of the two kinds", "Counts: blocker 0, nit 1.\n\nNo blockers."],
    [
      "only starts its last line with the words",
      "Counts: blocker 0, should-fix 0.\n\nNo blockers were fixed; both are open.",
    ],
    ["says something else than a review result", "I could not read the diff."],
  ])("should refuse when the summary %s", (_what, body) => {
    expect(codes({ summaryComments: [summaryComment(body)] })).toEqual([Refusal.ReviewSummaryNotClean]);
  });

  test.each([
    ["the newest", ["2026-12-02T10:05:00Z", IN_ROUND]],
    ["an older", [IN_ROUND, "2026-12-02T10:05:00Z"]],
  ])("should refuse when %s summary since the round started is not clean, though another one is", (_which, times) => {
    const [cleanAt, notCleanAt] = times;
    const summaryComments = [
      summaryComment(CLEAN_SUMMARY, { createdAt: cleanAt }),
      summaryComment("Counts: blocker 1, should-fix 0.\n\nBlockers:\n- the token is logged", { createdAt: notCleanAt }),
    ];

    expect(codes({ summaryComments })).toEqual([Refusal.ReviewSummaryNotClean]);
  });

  test.each([
    ["is missing since the round started", [summaryComment(CLEAN_SUMMARY, { createdAt: BEFORE_ROUND })]],
    ["is written by another account", [summaryComment(CLEAN_SUMMARY, { login: "st-vietnguyen", type: "User" })]],
  ])("should refuse when the clean summary %s", (_what, summaryComments) => {
    expect(codes({ summaryComments })).toEqual([Refusal.ReviewSummaryNotClean]);
  });

  test("should not refuse for the summary of an earlier round that counted a should-fix", () => {
    const earlier = summaryComment("Counts: blocker 0, should-fix 1.\n\nNo blockers.", { createdAt: BEFORE_ROUND });

    expect(codes({ summaryComments: [earlier, summaryComment(CLEAN_SUMMARY)] })).toEqual([]);
  });

  test("should not refuse after two review rounds", () => {
    expect(codes({ reviewRoundCount: 2 })).toEqual([]);
  });

  test("should refuse after a third review round, which is the owner's decision (CLAUDE.md §2.1 step 5)", () => {
    expect(codes({ reviewRoundCount: 3 })).toEqual([Refusal.TooManyReviewRounds]);
  });

  test("should refuse when the reviewed commit is no longer part of the branch", () => {
    expect(codes({ commitsSinceReview: null })).toEqual([Refusal.UnreviewedCommit]);
  });

  test("should refuse and name a commit that follows the reviewed one", () => {
    const fix = "c".repeat(40);
    const refusals = decide(
      facts({
        commitsSinceReview: [
          { sha: "d".repeat(40), isCleanMainMerge: true },
          { sha: fix, isCleanMainMerge: false },
        ],
      }),
    );

    expect(refusals.map((refusal) => refusal.code)).toEqual([Refusal.UnreviewedCommit]);
    expect(refusals[0]?.detail).toContain(fix.slice(0, 7));
    expect(refusals[0]?.detail).not.toContain("d".repeat(7));
  });

  test("should not refuse when only clean merges of origin/main follow the reviewed commit", () => {
    expect(codes({ commitsSinceReview: [{ sha: "d".repeat(40), isCleanMainMerge: true }] })).toEqual([]);
  });
});

describe("decide: main", () => {
  test("should refuse when the branch does not contain origin/main", () => {
    expect(codes({ isMainInHead: false })).toEqual([Refusal.BranchBehindMain]);
  });

  test("should refuse as pending when main has no CI run", () => {
    expect(codes({ mainCi: null })).toEqual([Refusal.MainCiPending]);
  });

  test("should refuse as pending when the newest CI run on main is for an older commit", () => {
    const mainCi = { headSha: "e".repeat(40), status: "completed", conclusion: "success" };

    expect(codes({ mainCi })).toEqual([Refusal.MainCiPending]);
  });

  test("should refuse as pending while CI on main is running", () => {
    expect(codes({ mainCi: { headSha: MAIN, status: "in_progress", conclusion: null } })).toEqual([
      Refusal.MainCiPending,
    ]);
  });

  test.each(["failure", "cancelled"])("should refuse as failed when CI on main ended as %s", (conclusion) => {
    expect(codes({ mainCi: { headSha: MAIN, status: "completed", conclusion } })).toEqual([Refusal.MainCiFailed]);
  });
});

describe("decide with several problems", () => {
  test("should return every refusal, not only the first", () => {
    const result = codes({
      ...pullRequest({ labels: ["feature", "needs-owner"] }),
      changedPaths: ["docs/HLD.md"],
      checkRuns: checkRunsWith(checkRun("checks", "failure")),
      isMainInHead: false,
    });

    expect(result).toHaveLength(4);
    expect(result).toEqual(
      expect.arrayContaining([Refusal.PrNeedsOwner, Refusal.ProtectedPath, Refusal.CiFailed, Refusal.BranchBehindMain]),
    );
  });
});
