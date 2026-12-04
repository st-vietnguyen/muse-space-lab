// The merge gate of the feature lane (CLAUDE.md §2.1, skill review-round): reads the facts about one pull request
// from git and GitHub, and merges it only when merge-gate-rules.mjs finds no reason against it.
//
//   node <repo>/.claude/skills/review-round/merge-gate.mjs <repo> <pull request number> [--merge]
//
// <repo> is the main checkout, and the script run is that checkout's own copy at origin/main: a pull request cannot
// change the gate that judges it. Without --merge it only looks.
//
// Prints and exit codes:
//   MERGE OK <sha>     0   every condition holds (without --merge)
//   MERGED <sha>       0   merged as a merge commit, and only if the head was still <sha>
//   REFUSED            3   followed by one line "- <code>: <detail>" per reason (the codes: Refusal in the rules file)
//   CHECK FAILED: ...  1   on stderr: it could not look (git or gh failed, or an answer it cannot read)
//   MERGE FAILED: ...  1   on stderr: every condition held, but GitHub refused the merge
//   usage: ...         2
// CHECK FAILED is never a clean answer, and nothing is merged after it.
//
// It fetches origin (branches only; git may add objects to its store) and changes no file of any working tree.
// What it does not see: a change to the gate's own files that git is told to overlook (`git update-index
// --assume-unchanged` or `--skip-worktree`), and whatever the session that runs it changes around it (the
// environment, git config, GitHub itself). It is a net for mistakes, as the guard is; the reviews stay the check.
// Tests: tests/hooks/merge-gate.test.mjs and merge-gate-rules.test.ts.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { argv, exit, stderr, stdout } from "node:process";
import { fileURLToPath } from "node:url";

import {
  countRounds,
  decide,
  decidePullRequest,
  findChangedPackageFields,
  findLatestRound,
  isPlainObject,
  PACKAGE_MANIFEST,
  parseProtectedPattern,
  Refusal,
} from "./merge-gate-rules.mjs";

const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;
const EXIT_REFUSED = 3;
const USAGE = "usage: node merge-gate.mjs <repo> <pull request number> [--merge]";
const MERGE_FLAG = "--merge";
const GATE_PATH = ".claude/skills/review-round/merge-gate.mjs";
const PROTECTED_PATHS_FILE = "../../hooks/protected-paths.txt";
// The full ref name: a local branch called origin/main cannot stand in for it.
const MAIN = "refs/remotes/origin/main";
// What stands in for the text of a package.json that is a link, a folder or a nested repository in a commit: not
// JSON, so the rules count it as a change. pnpm would follow a link to another file's scripts.
const NOT_A_REGULAR_FILE = "<not a regular file>";
const REGULAR_FILE_MODES = ["100644", "100755"];
const ABSENT_MODE = "000000";
// One entry of `git diff --raw -z`: the mode and the object id on each side and the kind of change; the path follows.
const RAW_DIFF_ENTRY = /^:(\d{6}) (\d{6}) ([0-9a-f]{40,64}) ([0-9a-f]{40,64}) [A-Z]\d*$/;
const REVIEW_WORKFLOW = "claude-review.yml";
const CI_WORKFLOW = "ci.yml";
const PULL_REQUEST_NUMBER = /^[1-9]\d*$/;
const SHA = /^[0-9a-f]{40}$/;
const BRANCH_NAME = /^[\w][\w./-]*$/;
// The one form GitHub writes times in; the rules compare them as strings.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
// A pull request that is closed may have lost its branch, and a fork's branch is not on origin.
const BRANCH_NOT_ON_ORIGIN = [Refusal.PrNotOpen, Refusal.PrFromFork];
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

class CheckFailed extends Error {}

function fail(message) {
  throw new CheckFailed(message);
}

const isString = (value) => typeof value === "string";
const isBoolean = (value) => typeof value === "boolean";
const isTimestamp = (value) => isString(value) && TIMESTAMP.test(value);

/** Fails unless the answer has the shape the rules rely on: a missing field is never read as a clean answer. */
function expectShape(isValid, what) {
  if (!isValid) fail(`unexpected answer for ${what}`);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: MAX_OUTPUT_BYTES });
  if (result.error) fail(`${command} did not run: ${result.error.message}`);
  return result;
}

const runGit = (repo, args) => run("git", ["--no-optional-locks", "-C", repo, ...args]);

/** The output of a git command that must succeed. */
function git(repo, ...args) {
  const result = runGit(repo, args);
  if (result.status !== 0) fail(`git ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** The result of a git command that answers yes (0) or no (1) with its exit code; anything else fails. */
function askGit(repo, ...args) {
  const result = runGit(repo, args);
  if (result.status !== 0 && result.status !== 1) fail(`git ${args.join(" ")}: ${result.stderr.trim()}`);
  return result;
}

/** The commit a name stands for, or null when git knows no such commit. */
function commitOf(repo, name) {
  const result = askGit(repo, "rev-parse", "--verify", "--quiet", `${name}^{commit}`);
  return result.status === 0 ? result.stdout.trim() : null;
}

const isAncestor = (repo, ancestor, descendant) =>
  askGit(repo, "merge-base", "--is-ancestor", ancestor, descendant).status === 0;

/** The JSON a gh command prints. gh takes the repository from the checkout it runs in. */
function gh(repo, ...args) {
  const result = run("gh", args, repo);
  if (result.status !== 0) fail(`gh ${args.join(" ")}: ${result.stderr.trim()}`);
  try {
    return JSON.parse(result.stdout);
  } catch {
    return fail(`gh ${args.join(" ")}: the answer is not JSON`);
  }
}

/** Every item of a list the REST API returns in pages (`--paginate --slurp`: an array of pages). */
function ghPages(repo, { what, args, itemsOf = (page) => page }) {
  const pages = gh(repo, "api", ...args, "--paginate", "--slurp");
  expectShape(Array.isArray(pages), what);
  return pages.flatMap((page) => {
    const items = itemsOf(page);
    expectShape(Array.isArray(items) && items.every(isPlainObject), what);
    return items;
  });
}

/** The `gh api` arguments that list a workflow's runs, filtered by the given query fields. */
const workflowRunsArgs = (workflowFile, query) => [
  "--method",
  "GET",
  `repos/{owner}/{repo}/actions/workflows/${workflowFile}/runs`,
  ...query.flatMap((field) => ["-f", field]),
];

function labelNames(labels, what) {
  expectShape(Array.isArray(labels) && labels.every((label) => isPlainObject(label) && isString(label.name)), what);
  return labels.map((label) => label.name);
}

function readProtectedPattern(scriptPath) {
  const file = join(dirname(scriptPath), PROTECTED_PATHS_FILE);
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return fail(`cannot read the list of protected paths: ${file}`);
  }
  try {
    return parseProtectedPattern(text);
  } catch (error) {
    return fail(`${file}: ${error.message}`);
  }
}

/** The gate is the main checkout's own copy, and that checkout is at origin/main with nothing changed under .claude. */
function isGateOnMain(repo, { scriptPath, mainSha }) {
  const root = git(repo, "rev-parse", "--show-toplevel");
  const isMainCheckout =
    git(repo, "rev-parse", "--path-format=absolute", "--git-dir") ===
    git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir");
  let isOwnCopy;
  try {
    isOwnCopy = realpathSync(join(root, GATE_PATH)) === scriptPath;
  } catch {
    isOwnCopy = false;
  }
  const isAtMain = git(repo, "rev-parse", "HEAD") === mainSha;
  const isUnchanged = git(root, "status", "--porcelain", "--untracked-files=all", "--", ".claude") === "";
  return isMainCheckout && isOwnCopy && isAtMain && isUnchanged;
}

function readPullRequest(repo, number) {
  const what = "the pull request";
  const fields =
    "url,state,isDraft,baseRefName,headRefName,headRefOid,isCrossRepository,labels,closingIssuesReferences,createdAt";
  const answer = gh(repo, "pr", "view", number, "--json", fields);
  expectShape(
    isPlainObject(answer) &&
      [answer.url, answer.state, answer.baseRefName, answer.headRefName, answer.headRefOid].every(isString) &&
      [answer.isDraft, answer.isCrossRepository].every(isBoolean) &&
      isTimestamp(answer.createdAt) &&
      SHA.test(answer.headRefOid) &&
      BRANCH_NAME.test(answer.headRefName) &&
      Array.isArray(answer.closingIssuesReferences) &&
      answer.closingIssuesReferences.every(
        (issue) => isPlainObject(issue) && Number.isInteger(issue.number) && isString(issue.url),
      ),
    what,
  );
  // `Closes other/repo#18` must not be read as this repository's issue 18.
  const issuesUrl = answer.url.replace(/\/pull\/\d+$/, "/issues/");
  const foreign = answer.closingIssuesReferences.filter((issue) => issue.url !== `${issuesUrl}${issue.number}`);
  if (foreign.length > 0) fail(`the pull request closes an issue of another repository: ${foreign[0].url}`);
  return {
    state: answer.state,
    isDraft: answer.isDraft,
    baseRefName: answer.baseRefName,
    headRefName: answer.headRefName,
    headSha: answer.headRefOid,
    isCrossRepository: answer.isCrossRepository,
    labels: labelNames(answer.labels, what),
    closingIssueNumbers: answer.closingIssuesReferences.map((issue) => issue.number),
    createdAt: answer.createdAt,
  };
}

function readIssue(repo, number) {
  const what = `issue #${number}`;
  const answer = gh(repo, "issue", "view", String(number), "--json", "state,labels");
  expectShape(isPlainObject(answer) && isString(answer.state), what);
  return { number, state: answer.state, labels: labelNames(answer.labels, what) };
}

function readCheckRuns(repo, headSha) {
  const what = "the check runs";
  const args = [`repos/{owner}/{repo}/commits/${headSha}/check-runs`];
  return ghPages(repo, { what, args, itemsOf: (page) => page?.check_runs }).map((checkRun) => {
    expectShape(
      isString(checkRun.name) &&
        isString(checkRun.status) &&
        isPlainObject(checkRun.app) &&
        isString(checkRun.app.slug),
      what,
    );
    return {
      name: checkRun.name,
      status: checkRun.status,
      conclusion: checkRun.conclusion ?? null,
      app: checkRun.app.slug,
    };
  });
}

/** Successful runs of the review workflow on the branch since the pull request was opened, as the workflow lists them. */
function readReviewRuns(repo, { headRefName, createdAt }) {
  const what = "the review runs";
  const query = ["event=pull_request", "status=success", `branch=${headRefName}`, `created=>=${createdAt}`];
  const args = workflowRunsArgs(REVIEW_WORKFLOW, query);
  return ghPages(repo, { what, args, itemsOf: (page) => page?.workflow_runs }).map((reviewRun) => {
    expectShape(
      isTimestamp(reviewRun.run_started_at) &&
        isTimestamp(reviewRun.updated_at) &&
        isString(reviewRun.head_sha) &&
        SHA.test(reviewRun.head_sha),
      what,
    );
    return { startedAt: reviewRun.run_started_at, updatedAt: reviewRun.updated_at, headSha: reviewRun.head_sha };
  });
}

/** The comments of one kind on a pull request, with who wrote each and what `placeOf` reads from a comment of that kind. */
function readComments(repo, { endpoint, number, placeOf }) {
  const what = `the comments (${endpoint})`;
  return ghPages(repo, { what, args: [`repos/{owner}/{repo}/${endpoint}/${number}/comments`] }).map((comment) => {
    expectShape(
      isPlainObject(comment.user) &&
        isString(comment.user.login) &&
        isString(comment.user.type) &&
        isTimestamp(comment.created_at) &&
        isString(comment.body),
      what,
    );
    return {
      login: comment.user.login,
      type: comment.user.type,
      createdAt: comment.created_at,
      body: comment.body,
      ...placeOf(comment, what),
    };
  });
}

/** The comments on the pull request itself, where the review posts its summary. */
const readSummaryComments = (repo, number) => readComments(repo, { endpoint: "issues", number, placeOf: () => ({}) });

/** The comments on the diff, each with its file and the commit it was made on. */
const readInlineComments = (repo, number) =>
  readComments(repo, {
    endpoint: "pulls",
    number,
    placeOf: (comment, what) => {
      expectShape(isString(comment.path) && isString(comment.original_commit_id), what);
      return { path: comment.path, commitSha: comment.original_commit_id };
    },
  });

function readMainCi(repo) {
  const what = "CI on main";
  const answer = gh(repo, "api", ...workflowRunsArgs(CI_WORKFLOW, ["branch=main", "event=push", "per_page=1"]));
  expectShape(isPlainObject(answer) && Array.isArray(answer.workflow_runs), what);
  const [newest] = answer.workflow_runs;
  if (newest === undefined) return null;
  expectShape(isPlainObject(newest) && isString(newest.head_sha) && isString(newest.status), what);
  return { headSha: newest.head_sha, status: newest.status, conclusion: newest.conclusion ?? null };
}

/**
 * A merge git would have made by itself: two parents, the second one on origin/main, and the tree that
 * `git merge-tree` writes for them.
 */
function isCleanMainMerge(repo, sha, parents) {
  const [ours, theirs] = parents;
  if (parents.length !== 2 || !isAncestor(repo, theirs, MAIN)) return false;
  // 1: the merge has conflicts, so its commit holds somebody's resolution.
  const merge = askGit(repo, "merge-tree", "--write-tree", ours, theirs);
  if (merge.status === 1) return false;
  const [expectedTree] = merge.stdout.split("\n");
  return expectedTree === git(repo, "rev-parse", `${sha}^{tree}`);
}

/**
 * The branch's commits after the reviewed one, each marked as a clean merge of origin/main or not; null when the
 * reviewed commit is not part of the branch (or not in this clone at all).
 */
function readCommitsSinceReview(repo, reviewedSha, headSha) {
  if (commitOf(repo, reviewedSha) === null) return null;
  if (!isAncestor(repo, reviewedSha, headSha)) return null;
  return git(repo, "rev-list", "--parents", `${reviewedSha}..${headSha}`, "--not", MAIN)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [sha, ...parents] = line.split(" ");
      return { sha, isCleanMainMerge: isCleanMainMerge(repo, sha, parents) };
    });
}

/**
 * What the branch changes: every path that differs between the commit the branch started from and its head (a rename
 * as both names), with its mode and object id on each side. Read in one go, so that no path from the branch goes back
 * to git as an argument.
 */
function readChanges(repo, branchPoint, headSha) {
  const fields = git(repo, "diff", "--raw", "-z", "--no-abbrev", "--no-renames", branchPoint, headSha).split("\0");
  // Entry and path take turns; the output ends with a NUL, so the last field is empty.
  return fields.slice(0, -1).flatMap((field, index) => {
    if (index % 2 === 1) return [];
    const [, modeBefore, modeAfter, idBefore, idAfter] = RAW_DIFF_ENTRY.exec(field) ?? [];
    const path = fields[index + 1];
    if (modeBefore === undefined || !path) fail("unexpected output of git diff --raw");
    return [{ path, before: { mode: modeBefore, id: idBefore }, after: { mode: modeAfter, id: idAfter } }];
  });
}

/** The text of one side of a change; null when the path is not there, and a marker when it is not a regular file. */
function textOf(repo, { mode, id }) {
  if (mode === ABSENT_MODE) return null;
  return REGULAR_FILE_MODES.includes(mode) ? git(repo, "cat-file", "blob", id) : NOT_A_REGULAR_FILE;
}

/**
 * Each package.json the branch changes in a way the owner must see: its version in the head commit against the one
 * in the commit the branch started from, so a change main made since then is not the branch's.
 */
const readChangedPackageFields = (repo, changes) =>
  changes
    .filter(({ path }) => PACKAGE_MANIFEST.test(path))
    .map(({ path, before, after }) => ({
      path,
      fields: findChangedPackageFields(path, textOf(repo, before), textOf(repo, after)),
    }))
    .filter(({ fields }) => fields.length > 0);

/** The head commit of the pull request and every reason not to merge it. */
function judge(repo, number, scriptPath) {
  const protectedPattern = readProtectedPattern(scriptPath);
  // git prints paths from the root of the checkout, whatever folder it is asked in: the gate reads them from there.
  if (git(repo, "rev-parse", "--show-prefix") !== "") fail(`not the root of a checkout: ${repo}`);
  git(repo, "fetch", "--quiet", "--no-tags", "origin");
  const pullRequest = readPullRequest(repo, number);
  const { headSha, headRefName } = pullRequest;

  const early = decidePullRequest(pullRequest);
  if (early.some((refusal) => BRANCH_NOT_ON_ORIGIN.includes(refusal.code))) return { headSha, refusals: early };

  if (commitOf(repo, `refs/remotes/origin/${headRefName}`) !== headSha)
    fail(`GitHub's head commit ${headSha} is not the head of origin/${headRefName}: push or fetch, then run again`);
  const mainSha = commitOf(repo, MAIN) ?? fail("no origin/main");
  const reviewRuns = readReviewRuns(repo, pullRequest);
  const summaryComments = readSummaryComments(repo, number);
  const round = findLatestRound(reviewRuns, summaryComments);
  const changes = readChanges(repo, git(repo, "merge-base", MAIN, headSha), headSha);
  const refusals = decide({
    isGateOnMain: isGateOnMain(repo, { scriptPath, mainSha }),
    pullRequest,
    closingIssues: pullRequest.closingIssueNumbers.map((issue) => readIssue(repo, issue)),
    changedPaths: changes.map(({ path }) => path),
    changedPackageFields: readChangedPackageFields(repo, changes),
    protectedPattern,
    checkRuns: readCheckRuns(repo, headSha),
    round,
    reviewRoundCount: countRounds(reviewRuns, summaryComments),
    summaryComments,
    inlineComments: readInlineComments(repo, number),
    commitsSinceReview: round === null ? null : readCommitsSinceReview(repo, round.reviewedSha, headSha),
    isMainInHead: isAncestor(repo, MAIN, headSha),
    mainSha,
    mainCi: readMainCi(repo),
  });
  return { headSha, refusals };
}

function main() {
  const [repo, number, ...flags] = argv.slice(2);
  if (!repo || !PULL_REQUEST_NUMBER.test(number ?? "") || flags.some((flag) => flag !== MERGE_FLAG)) {
    stderr.write(`${USAGE}\n`);
    return EXIT_USAGE;
  }
  const { headSha, refusals } = judge(repo, number, realpathSync(fileURLToPath(import.meta.url)));
  if (refusals.length > 0) {
    stdout.write(["REFUSED", ...refusals.map(({ code, detail }) => `- ${code}: ${detail}`), ""].join("\n"));
    return EXIT_REFUSED;
  }
  if (!flags.includes(MERGE_FLAG)) {
    stdout.write(`MERGE OK ${headSha}\n`);
    return EXIT_OK;
  }
  // --match-head-commit: GitHub merges only if the head is still the commit that was checked.
  const merge = run("gh", ["pr", "merge", number, "--merge", "--match-head-commit", headSha], repo);
  if (merge.status !== 0) {
    stderr.write(`MERGE FAILED: ${merge.stderr.trim()}\n`);
    return EXIT_FAILED;
  }
  stdout.write(`MERGED ${headSha}\n`);
  return EXIT_OK;
}

let status;
try {
  status = main();
} catch (error) {
  if (!(error instanceof CheckFailed)) throw error;
  stderr.write(`CHECK FAILED: ${error.message}\n`);
  status = EXIT_FAILED;
}
exit(status);
