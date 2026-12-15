// Pure rules of the merge gate (merge-gate.mjs): which facts about a pull request let the lead merge it without the
// owner (CLAUDE.md §2.1). No I/O, so tests/hooks/ can import it.

/**
 * @typedef {object} TimedComment
 * @property {string} login
 * @property {string} type GitHub's account type: "Bot" for an app, "User" for a person.
 * @property {string} createdAt
 */
/** @typedef {TimedComment & { body: string }} SummaryComment A comment on the pull request itself. */
/**
 * @typedef {SummaryComment & { path: string, commitSha: string }} ReviewComment An inline comment on the diff, with
 *   the commit it was made on.
 */
/**
 * @typedef {object} ReviewRun A successful run of the Claude review workflow on the pull request's branch.
 * @property {string} startedAt
 * @property {string} updatedAt
 * @property {string} headSha
 */
/**
 * @typedef {object} Round The latest review round: the commit it reviewed, and the start of the first round that
 *   reviewed that same commit.
 * @property {string} reviewedSha
 * @property {string} startedAt
 */
/**
 * @typedef {object} PullRequest
 * @property {string} state
 * @property {boolean} isDraft
 * @property {string} baseRefName
 * @property {boolean} isCrossRepository
 * @property {string[]} labels
 */
/**
 * @typedef {object} Facts
 * @property {boolean} isGateOnMain The gate is the main checkout's own copy, and that checkout is at origin/main.
 * @property {PullRequest} pullRequest
 * @property {{ number: number, state: string, labels: string[] }[]} closingIssues
 * @property {string[]} changedPaths Every path the branch changes against origin/main; a rename as both names.
 * @property {string} protectedPattern The pattern in .claude/hooks/protected-paths.txt.
 * @property {{ path: string, fields: string[] }[]} changedPackageFields Each package.json the branch changes in a way
 *   the owner must see, with what changed (findChangedPackageFields).
 * @property {{ name: string, status: string, conclusion: string | null, app: string }[]} checkRuns On the head commit.
 * @property {Round | null} round The latest review round (findLatestRound).
 * @property {number} reviewRoundCount How many rounds the pull request had (countRounds).
 * @property {SummaryComment[]} summaryComments
 * @property {ReviewComment[]} inlineComments
 * @property {{ sha: string, isCleanMainMerge: boolean }[] | null} commitsSinceReview The branch's commits after the
 *   reviewed one; null when the reviewed commit is not part of the branch.
 * @property {boolean} isMainInHead
 * @property {string} mainSha
 * @property {{ headSha: string, status: string, conclusion: string | null } | null} mainCi The newest CI run on main.
 */
/** @typedef {{ code: string, detail: string }} RefusalReason */

// The jobs of .github/workflows/ci.yml; tests/hooks/merge-gate.test.mjs fails when the two differ.
export const REQUIRED_CI_JOBS = ["checks", "e2e", "integration", "secrets", "semgrep", "dependency-review"];

export const Refusal = Object.freeze({
  GateNotOnMain: "gate-not-on-main",
  PrNotOpen: "pr-not-open",
  PrDraft: "pr-draft",
  PrBaseNotMain: "pr-base-not-main",
  PrFromFork: "pr-from-fork",
  PrTypeNotAllowed: "pr-type-not-allowed",
  PrNeedsOwner: "pr-needs-owner",
  NoClosingIssue: "no-closing-issue",
  IssueNotReady: "issue-not-ready",
  ProtectedPath: "protected-path",
  CheckConfigChanged: "check-config-changed",
  CiMissing: "ci-missing",
  CiPending: "ci-pending",
  CiFailed: "ci-failed",
  NoReviewRound: "no-review-round",
  TooManyReviewRounds: "too-many-review-rounds",
  ReviewFindingOpen: "review-finding-open",
  ReviewSummaryNotClean: "review-summary-not-clean",
  UnreviewedCommit: "unreviewed-commit",
  BranchBehindMain: "branch-behind-main",
  MainCiPending: "main-ci-pending",
  MainCiFailed: "main-ci-failed",
});

const OPEN = "OPEN";
const BASE_BRANCH = "main";
const MERGEABLE_TYPE_LABELS = ["feature", "bug"];
// The other type labels (CLAUDE.md §2.1 step 4): the owner merges these, also when a mergeable label sits next to one.
const OWNER_MERGED_TYPE_LABELS = ["process", "chore"];
const NEEDS_OWNER_LABEL = "needs-owner";
const READY_LABEL = "ready";
const CI_APP = "github-actions";
const COMPLETED = "completed";
const SUCCESS = "success";
const REVIEW_BOT = { login: "claude[bot]", type: "Bot" };
// CLAUDE.md §2.1 step 5: at most 2 Claude review rounds. A third one is the owner's decision, and so is its merge.
const MAX_REVIEW_ROUNDS = 2;
// .github/workflows/claude-review.yml asks for a severity at the start of every inline comment. Only these two need
// no fix; any other inline comment of the review is a finding to fix or hand over (CLAUDE.md §2.1 step 5), however
// its tag is written, and so is a reply without a tag (the review answers a reply only when the reply is wrong).
const NOT_A_FINDING = /^[\s*_]*\[(nit|question)\]/i;
// The same file asks the summary for the counts per severity and for "No blockers" at its end. The kinds whose count
// must be there and be 0, as the review writes them: "blocker 0", "0 blockers", "should-fix 0", "0 should-fix".
const COUNTED_KINDS = ["blockers?", "should-fix"];
const CLEAN_ENDING = /\bno blockers\b[\s.!*_]*$/i;
const SHORT_SHA_LENGTH = 7;

// The files that decide what "CI green" means, or that run code on install or in the editor: a branch that changes one
// may have loosened a check (CLAUDE.md §2.3), so the owner merges it. Paths from the repo root, matched ignoring case
// as the protected paths are. A file name counts at any depth: ESLint and Prettier use the config nearest to each
// file, and the other names have no other use. A package.json is judged by its content (findChangedPackageFields).
const CHECK_CONFIG_PATHS = [
  /(^|\/)eslint\.config\.[cm]?[jt]s$/i,
  /(^|\/)\.dependency-cruiser\.[cm]?js$/i,
  /(^|\/)\.prettierrc[^/]*$/i,
  /(^|\/)prettier\.config\.[cm]?[jt]s$/i,
  /(^|\/)\.prettierignore$/i,
  // Prettier reads it too.
  /(^|\/)\.editorconfig$/i,
  /(^|\/)vitest\.config\.[cm]?[jt]s$/i,
  /(^|\/)playwright\.config\.[cm]?[jt]s$/i,
  // The config of the app that CI builds and the browser tests serve (Vite reads a .js or .mjs config before a .ts one).
  /(^|\/)vite\.config\.[cm]?[jt]s$/i,
  // What the Semgrep job skips: a `*` in it leaves the scan nothing to scan, and the job passes. A file it pulls in
  // with `:include` needs a rule here too.
  /(^|\/)\.semgrepignore$/i,
  // The tests of the guard, of agent-check.sh and of this gate; the tests of the boundary rules and their fixtures.
  /^tests\/(hooks|boundaries|fixtures\/boundaries)(\/|$)/i,
  /(^|\/)tsconfig[^/]*\.json$/i,
  /(^|\/)\.nvmrc$/i,
  /(^|\/)\.pnpmfile\.cjs$/i,
  // pnpm builds a package that has one with node-gyp on every install.
  /(^|\/)binding\.gyp$/i,
  // The other forms of a package manifest that pnpm and Prettier read.
  /(^|\/)package\.(ya?ml|json5)$/i,
  /(^|\/)\.vscode(\/|$)/i,
  // git: what is ignored (and so hidden from agent-check.sh), how files are diffed and merged, nested repositories.
  /(^|\/)\.gitignore$/i,
  /(^|\/)\.gitattributes$/i,
  /(^|\/)\.gitmodules$/i,
  // What lint, the tests or the boundary rules skip: a folder named dist, any path with node_modules in it (as
  // .dependency-cruiser.mjs matches it), and code among the fixtures.
  /(^|\/)dist(\/|$)/i,
  /node_modules/i,
  /^tests\/fixtures\/.*\.[cm]?[jt]sx?$/i,
];
export const PACKAGE_MANIFEST = /(^|\/)package\.json$/i;
const ROOT_MANIFEST = "package.json";
// In the root package.json everything says how the checks run (the scripts CI calls, the pnpm and Node.js versions,
// overrides, a Prettier config, the module type), except the lists of packages: a feature may add one (CLAUDE.md §2
// Plan). The gate does not judge those lists: a check tool swapped for another package there is left to the reviews.
const FREE_ROOT_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
// In the package.json of an app or a package: a Prettier config for its folder, the commands it offers to the whole
// workspace (one could take the name of a check tool), and the scripts pnpm runs by itself on every install, CI
// included. Its own scripts and its exports stay free, or no feature could add a package.
const NESTED_CONFIG_FIELDS = ["prettier", "bin", "directories"];
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare"];
const UNREADABLE_MANIFEST = "not a JSON object";

/** @param {string[]} labels GitHub matches label names ignoring case. */
const lowerCased = (labels) => labels.map((label) => label.toLowerCase());

/** @param {TimedComment} comment Only the Claude app posts as claude[bot]; a person's login has no brackets. */
const isFromReviewBot = (comment) => comment.login === REVIEW_BOT.login && comment.type === REVIEW_BOT.type;

/** @param {string} sha */
const shortSha = (sha) => sha.slice(0, SHORT_SHA_LENGTH);

/**
 * Every count the summary gives for one kind of finding, with the number before or after the word.
 * @param {string} body
 * @param {string} kind
 */
const countsOf = (body, kind) =>
  [...body.matchAll(new RegExp(`(\\d+)\\s+${kind}\\b|\\b${kind}\\s+(\\d+)`, "gi"))].map((match) =>
    Number(match[1] ?? match[2]),
  );

/**
 * A summary that says the review found nothing to fix: it ends with "No blockers" and counts 0 for each kind.
 * A summary without counts, or with one that is not 0, is not clean, whatever its last line says.
 * @param {string} body
 */
const isCleanSummary = (body) =>
  CLEAN_ENDING.test(body) &&
  COUNTED_KINDS.every((kind) => {
    const counts = countsOf(body, kind);
    return counts.length > 0 && counts.every((count) => count === 0);
  });

/**
 * @param {string[]} names Paths, or names from a file of the branch. Quoted, so one with a line break cannot start a
 *   line of its own in the output.
 */
const quoted = (names) => names.map((name) => JSON.stringify(name)).join(", ");

/**
 * One reason in a list, or an empty list.
 * @param {boolean} isRefused
 * @param {string} code
 * @param {string} detail
 * @returns {RefusalReason[]}
 */
const refuseWhen = (isRefused, code, detail) => (isRefused ? [{ code, detail }] : []);

/**
 * The matcher for the pattern in .claude/hooks/protected-paths.txt: ignoring case, as agent-check.sh matches it.
 * @param {string} pattern
 */
export const protectedPathMatcher = (pattern) => new RegExp(pattern, "i");

// One path per entry of the list, and one that must stay free: the self-test of a pattern that lost an entry (text
// before or after it on its line), matches nothing, or matches everything. agent-check.sh tests the same paths.
const PROTECTED_EXAMPLES = [".claude/x", ".devcontainer/x", ".github/x", "docs/x", "CLAUDE.md"];
const FREE_EXAMPLE = "apps/web/src/page.ts";

/**
 * The one pattern in the text of .claude/hooks/protected-paths.txt (lines that start with # are comments). Throws
 * with the reason when the text does not hold exactly one sound pattern: a list that protects nothing would make
 * every branch look clean.
 * @param {string} text
 */
export function parseProtectedPattern(text) {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !line.startsWith("#"));
  const [pattern] = lines;
  if (pattern === undefined || lines.length !== 1) throw new Error(`expected one pattern, found ${lines.length}`);
  const matcher = protectedPathMatcher(pattern);
  if (!PROTECTED_EXAMPLES.every((path) => matcher.test(path)) || matcher.test(FREE_EXAMPLE))
    throw new Error("the pattern does not match every kind of protected path, or matches every path");
  return pattern;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The fields of a package.json text, or null when the text is not a JSON object; no file (null) has no fields.
 * @param {string | null} text
 * @returns {Record<string, unknown> | null}
 */
function manifestFields(text) {
  if (text === null) return {};
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** @param {unknown} one @param {unknown} other Whether two JSON values differ; the order of keys counts. */
const isChanged = (one, other) => JSON.stringify(one) !== JSON.stringify(other);

/**
 * What a branch changes in one package.json that the owner must see, as names to print: for the root one every field
 * outside the lists of packages, for the others a Prettier config and the scripts that run on install. Compares the
 * texts of two versions (null: no such file); a version that is not a JSON object counts as a change.
 * @param {string} path
 * @param {string | null} before
 * @param {string | null} after
 * @returns {string[]}
 */
export function findChangedPackageFields(path, before, after) {
  const [old, current] = [manifestFields(before), manifestFields(after)];
  if (old === null || current === null) return [UNREADABLE_MANIFEST];
  if (path.toLowerCase() === ROOT_MANIFEST)
    return [...new Set([...Object.keys(old), ...Object.keys(current)])].filter(
      (field) => !FREE_ROOT_FIELDS.includes(field) && isChanged(old[field], current[field]),
    );
  const scriptsOf = (/** @type {Record<string, unknown>} */ fields) =>
    isPlainObject(fields.scripts) ? fields.scripts : {};
  return [
    ...NESTED_CONFIG_FIELDS.filter((field) => isChanged(old[field], current[field])),
    ...INSTALL_SCRIPTS.filter((script) => isChanged(scriptsOf(old)[script], scriptsOf(current)[script])).map(
      (script) => `scripts.${script}`,
    ),
  ];
}

/**
 * The review rounds, newest first, counted as .github/workflows/claude-review.yml counts one: a successful run
 * during which claude[bot] commented on the pull request. A run that posted nothing is not a round. Times are
 * ISO 8601 in UTC, so they compare as strings. Real runs on one pull request never overlap (the workflow cancels the
 * older one): an overlap means a faked window, and then nothing counts as reviewed. Stricter than the workflow in
 * two places: the comment's account must be a bot, and a run on a commit that changed the workflow file still counts
 * (the gate then refuses that commit or the protected path).
 * @param {ReviewRun[]} reviewRuns
 * @param {TimedComment[]} summaryComments
 * @returns {ReviewRun[]}
 */
function findRounds(reviewRuns, summaryComments) {
  const newestFirst = reviewRuns.toSorted(
    (one, other) => Number(other.startedAt > one.startedAt) - Number(other.startedAt < one.startedAt),
  );
  const hasOverlap = newestFirst.some((run, index) => {
    const older = newestFirst[index + 1];
    return older !== undefined && older.updatedAt >= run.startedAt;
  });
  if (hasOverlap) return [];
  const commentTimes = summaryComments.filter(isFromReviewBot).map((comment) => comment.createdAt);
  return newestFirst.filter((run) => commentTimes.some((time) => time >= run.startedAt && time <= run.updatedAt));
}

/**
 * The latest review round. Its start is the start of the first round on the same commit: a second round on a commit
 * that did not change never clears what the first one found there.
 * @param {ReviewRun[]} reviewRuns
 * @param {TimedComment[]} summaryComments
 * @returns {Round | null}
 */
export function findLatestRound(reviewRuns, summaryComments) {
  const rounds = findRounds(reviewRuns, summaryComments);
  const [latest] = rounds;
  if (latest === undefined) return null;
  const startedAt = rounds
    .filter((round) => round.headSha === latest.headSha)
    .reduce((earliest, round) => (round.startedAt < earliest ? round.startedAt : earliest), latest.startedAt);
  return { reviewedSha: latest.headSha, startedAt };
}

/**
 * @param {ReviewRun[]} reviewRuns
 * @param {TimedComment[]} summaryComments
 */
export const countRounds = (reviewRuns, summaryComments) => findRounds(reviewRuns, summaryComments).length;

/**
 * What is wrong with the pull request itself, before anything else about it is read.
 * @param {PullRequest} pullRequest
 * @returns {RefusalReason[]}
 */
export function decidePullRequest(pullRequest) {
  const labels = lowerCased(pullRequest.labels);
  return [
    ...refuseWhen(pullRequest.state !== OPEN, Refusal.PrNotOpen, `the pull request is ${pullRequest.state}`),
    ...refuseWhen(pullRequest.isDraft, Refusal.PrDraft, "the pull request is a draft"),
    ...refuseWhen(
      pullRequest.baseRefName !== BASE_BRANCH,
      Refusal.PrBaseNotMain,
      `the pull request goes into ${pullRequest.baseRefName}, not ${BASE_BRANCH}`,
    ),
    ...refuseWhen(pullRequest.isCrossRepository, Refusal.PrFromFork, "the pull request comes from a fork"),
    ...refuseWhen(
      !MERGEABLE_TYPE_LABELS.some((label) => labels.includes(label)) ||
        OWNER_MERGED_TYPE_LABELS.some((label) => labels.includes(label)),
      Refusal.PrTypeNotAllowed,
      `only a pull request labelled ${MERGEABLE_TYPE_LABELS.join(" or ")} is merged without the owner`,
    ),
    ...refuseWhen(
      labels.includes(NEEDS_OWNER_LABEL),
      Refusal.PrNeedsOwner,
      `the pull request is labelled ${NEEDS_OWNER_LABEL}`,
    ),
  ];
}

/**
 * @param {Facts["closingIssues"]} closingIssues
 * @returns {RefusalReason[]}
 */
function decideIssues(closingIssues) {
  // Ready: open, labelled ready by the owner, and not handed over to the owner (CLAUDE.md §2.3).
  const notReady = closingIssues.filter((issue) => {
    const labels = lowerCased(issue.labels);
    return issue.state !== OPEN || !labels.includes(READY_LABEL) || labels.includes(NEEDS_OWNER_LABEL);
  });
  return [
    ...refuseWhen(closingIssues.length === 0, Refusal.NoClosingIssue, "the pull request closes no issue (Closes #N)"),
    ...refuseWhen(
      notReady.length > 0,
      Refusal.IssueNotReady,
      `not open, without the label ${READY_LABEL}, or labelled ${NEEDS_OWNER_LABEL}: ${notReady.map((issue) => `#${issue.number}`).join(", ")}`,
    ),
  ];
}

/**
 * @param {Pick<Facts, "changedPaths" | "protectedPattern">} facts
 * @returns {RefusalReason[]}
 */
function decideProtectedPaths({ changedPaths, protectedPattern }) {
  const matcher = protectedPathMatcher(protectedPattern);
  const protectedPaths = changedPaths.filter((path) => matcher.test(path));
  return refuseWhen(
    protectedPaths.length > 0,
    Refusal.ProtectedPath,
    `the branch changes protected paths: ${quoted(protectedPaths)}`,
  );
}

/**
 * @param {Pick<Facts, "changedPaths" | "changedPackageFields">} facts
 * @returns {RefusalReason[]}
 */
function decideCheckConfig({ changedPaths, changedPackageFields }) {
  const configPaths = changedPaths.filter((path) => CHECK_CONFIG_PATHS.some((config) => config.test(path)));
  const changed = [
    ...(configPaths.length > 0 ? [quoted(configPaths)] : []),
    ...changedPackageFields.map(({ path, fields }) => `${quoted([path])} (${quoted(fields)})`),
  ];
  return refuseWhen(
    changed.length > 0,
    Refusal.CheckConfigChanged,
    `the branch changes the check configuration, which the owner merges: ${changed.join(", ")}`,
  );
}

/**
 * @param {Facts["checkRuns"]} checkRuns
 * @returns {RefusalReason[]}
 */
function decideCi(checkRuns) {
  const ciRuns = checkRuns.filter((run) => run.app === CI_APP);
  const runsOf = (/** @type {string} */ job) => ciRuns.filter((run) => run.name === job);
  const missing = REQUIRED_CI_JOBS.filter((job) => runsOf(job).length === 0);
  const pending = REQUIRED_CI_JOBS.filter((job) => runsOf(job).some((run) => run.status !== COMPLETED));
  const failed = REQUIRED_CI_JOBS.filter((job) =>
    runsOf(job).some((run) => run.status === COMPLETED && run.conclusion !== SUCCESS),
  );
  return [
    ...refuseWhen(missing.length > 0, Refusal.CiMissing, `no CI run on the head commit for: ${missing.join(", ")}`),
    ...refuseWhen(pending.length > 0, Refusal.CiPending, `CI still runs on the head commit: ${pending.join(", ")}`),
    ...refuseWhen(failed.length > 0, Refusal.CiFailed, `CI did not pass on the head commit: ${failed.join(", ")}`),
  ];
}

/**
 * @param {Pick<Facts, "round" | "reviewRoundCount" | "summaryComments" | "inlineComments" | "commitsSinceReview">} facts
 * @returns {RefusalReason[]}
 */
function decideReview({ round, reviewRoundCount, summaryComments, inlineComments, commitsSinceReview }) {
  // The one reason that stands alone: without a round, the checks below have nothing to look at.
  if (round === null)
    return refuseWhen(true, Refusal.NoReviewRound, "no Claude review round has reviewed this pull request");
  const isSinceRound = (/** @type {TimedComment} */ comment) => comment.createdAt >= round.startedAt;
  // Every summary since the round started must be clean: an older "No blockers" never covers a newer summary.
  const summaries = summaryComments.filter((comment) => isFromReviewBot(comment) && isSinceRound(comment));
  // A finding is tied to the round by its time, or to the reviewed commit itself: a run that was cancelled or posted
  // no summary is not a round, and what it found on this commit still counts.
  const findings = inlineComments.filter(
    (comment) =>
      isFromReviewBot(comment) &&
      (isSinceRound(comment) || comment.commitSha === round.reviewedSha) &&
      !NOT_A_FINDING.test(comment.body),
  );
  const unreviewed = (commitsSinceReview ?? []).filter((commit) => !commit.isCleanMainMerge);
  const reviewed = shortSha(round.reviewedSha);
  return [
    ...refuseWhen(
      reviewRoundCount > MAX_REVIEW_ROUNDS,
      Refusal.TooManyReviewRounds,
      `${reviewRoundCount} review rounds; after ${MAX_REVIEW_ROUNDS} the owner decides and merges`,
    ),
    ...refuseWhen(
      findings.length > 0,
      Refusal.ReviewFindingOpen,
      `the review of ${reviewed} left a comment that is not a [nit] or a [question] on: ${quoted(findings.map((comment) => comment.path))}`,
    ),
    ...refuseWhen(
      summaries.length === 0 || !summaries.every((comment) => isCleanSummary(comment.body)),
      Refusal.ReviewSummaryNotClean,
      `a summary of the review of ${reviewed} does not end with "No blockers", or does not count 0 blocker and 0 should-fix`,
    ),
    ...refuseWhen(
      commitsSinceReview === null,
      Refusal.UnreviewedCommit,
      `the reviewed commit ${reviewed} is not part of the branch any more`,
    ),
    ...refuseWhen(
      unreviewed.length > 0,
      Refusal.UnreviewedCommit,
      `after the reviewed commit ${reviewed}, not a clean merge of origin/main: ${unreviewed.map((commit) => shortSha(commit.sha)).join(", ")}`,
    ),
  ];
}

/**
 * @param {Pick<Facts, "isMainInHead" | "mainSha" | "mainCi">} facts
 * @returns {RefusalReason[]}
 */
function decideMain({ isMainInHead, mainSha, mainCi }) {
  const isMainCiDone = mainCi !== null && mainCi.headSha === mainSha && mainCi.status === COMPLETED;
  return [
    ...refuseWhen(
      !isMainInHead,
      Refusal.BranchBehindMain,
      "the branch does not contain origin/main: merge it and wait for CI",
    ),
    ...refuseWhen(!isMainCiDone, Refusal.MainCiPending, `CI has not finished on main's head ${shortSha(mainSha)}`),
    ...refuseWhen(
      isMainCiDone && mainCi.conclusion !== SUCCESS,
      Refusal.MainCiFailed,
      `CI on main ended as ${mainCi?.conclusion}: nothing is merged while main is red (CLAUDE.md §2.2)`,
    ),
  ];
}

/**
 * Every reason not to merge the pull request without the owner; none means the lead may merge it.
 * @param {Facts} facts
 * @returns {RefusalReason[]}
 */
export function decide(facts) {
  return [
    ...refuseWhen(
      !facts.isGateOnMain,
      Refusal.GateNotOnMain,
      "run the main checkout's own copy of the gate, with that checkout at origin/main and no change under .claude",
    ),
    ...decidePullRequest(facts.pullRequest),
    ...decideIssues(facts.closingIssues),
    ...decideProtectedPaths(facts),
    ...decideCheckConfig(facts),
    ...decideCi(facts.checkRuns),
    ...decideReview(facts),
    ...decideMain(facts),
  ];
}
