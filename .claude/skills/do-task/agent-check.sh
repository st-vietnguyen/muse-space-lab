#!/usr/bin/env bash
# A look at both checkouts after an agent run in the feature lane (skill do-task, "after every agent run").
# It prints what the lead compares with the state before the run; it decides nothing. It reads through git and
# changes no file of either working tree. When it cannot look (a wrong path, no origin/main, a test file git does
# not know, a tool that fails), it prints "CHECK FAILED" and exits 1 before printing anything else: never a clean
# answer. Tests: tests/hooks/agent-check.test.mjs.
#
#   bash agent-check.sh <repo> <worktree> [reviewed test file ...]
#
# <repo> is the main checkout, <worktree> the root of the feature's worktree. The reviewed test files are the ones
# the lead staged after the tests review, as paths inside the worktree.
#
# What it does not see (the status lines and the review are the net for these): files git ignores (also through a
# .gitignore the run added, which shows in the status); files hidden with `git update-index --assume-unchanged` or
# `--skip-worktree`; a change of mode only in an untracked file; a skip written as the shorthand option `{ skip }`; a call of skip() in a
# test file outside tests/ whose name has a colon.
set -u -o pipefail
# Bytes, not characters: a name or a line that is not valid UTF-8 is still matched and printed.
export LC_ALL=C

if [ $# -lt 2 ]; then
  echo "usage: agent-check.sh <repo> <worktree> [reviewed test file ...]" >&2
  exit 2
fi
repo=$1
worktree=$2
shift 2

fail() {
  echo "CHECK FAILED: $1" >&2
  exit 1
}
# --no-optional-locks: `git status` does not refresh the index file. quotePath off: a name with non-ASCII letters
# prints as it is (in a diff header git still escapes a name with a quote, a backslash or a control character).
in_repo() { git --no-optional-locks -c core.quotePath=false -C "$repo" "$@"; }
in_worktree() { git --no-optional-locks -c core.quotePath=false -C "$worktree" "$@"; }
print_or_none() { if [ -n "$1" ]; then printf '%s\n' "$1"; else echo "(none)"; fi; }
# The lines of stdin that match $1 ($2: extra grep flags). No match is fine; a grep that cannot run is not.
matching() {
  local found status
  found=$(grep -a"${2:-}"E -e "$1")
  status=$?
  [ "$status" -le 1 ] || return 2
  printf '%s' "$found"
}

# CLAUDE.md §2.3: the control plane and the sources of truth in docs/, matched ignoring case. The list is the one
# pattern in .claude/hooks/protected-paths.txt, which the merge gate (.claude/skills/review-round/merge-gate.mjs)
# reads too.
PROTECTED_PATHS_FILE="$(dirname "${BASH_SOURCE[0]}")/../../hooks/protected-paths.txt"
[ -r "$PROTECTED_PATHS_FILE" ] || fail "cannot read the list of protected paths: $PROTECTED_PATHS_FILE"
PROTECTED=$(grep -v -e '^#' -e '^[[:space:]]*$' "$PROTECTED_PATHS_FILE") || fail "no pattern in $PROTECTED_PATHS_FILE"
case $PROTECTED in
  *$'\n'*) fail "more than one pattern in $PROTECTED_PATHS_FILE" ;;
esac
# Ways to skip, narrow or invert a test in Vitest and Playwright: test.skip, describe.only, it.todo, test.fixme,
# test.fail, test.fails, skipIf, runIf, the options { skip | only | todo | fails: true }, and test["skip"].
QUOTE="[\"'\`]"
SKIPS='\.(skip|only|todo|fixme|fails?)\b|\b(skipIf|runIf)\b|\b(skip|only|todo|fails)[[:space:]]*:|\[[[:space:]]*'"$QUOTE"'(skip|only|todo|fixme|fails?)'"$QUOTE"'[[:space:]]*\]'
# In a test file also a call of skip(), which a test's context offers. Elsewhere `skip(` is an ordinary name.
TEST_FILE='^(tests?/|.*/tests?/|[^:]*\.(test|spec)\.[cm]?[jt]sx?: )'
SKIP_CALL='\bskip[[:space:]]*\('
# Checks switched off in the code itself.
SWITCHED_OFF='@ts-(ignore|expect-error|nocheck)|eslint-disable|/\*[[:space:]]*eslint[[:space:]]|(v8|c8|istanbul) ignore'

# 1. Can we look at all? The tools first: a grep without these patterns would find nothing and look clean.
# One path per entry of the list (an entry is lost when anything stands before or after the pattern on its line), and
# a path that must stay free (a pattern that matches everything). The merge gate tests the same paths
# (parseProtectedPattern in merge-gate-rules.mjs).
for path in .claude/x .devcontainer/x .github/x docs/x CLAUDE.md; do
  printf '%s\n' "$path" | grep -aiqE -e "$PROTECTED" || fail "the pattern in $PROTECTED_PATHS_FILE does not match $path"
done
! printf 'apps/web/src/page.ts\n' | grep -aiqE -e "$PROTECTED" || fail "the pattern in $PROTECTED_PATHS_FILE matches every path"
printf 'x.skip(\n' | grep -aqE -e "$SKIPS" || fail "grep cannot match the ways to skip a test"
printf 'tests/a.ts: skip()\n' | grep -aE -e "$TEST_FILE" | grep -aqE -e "$SKIP_CALL" || fail "grep cannot match a call of skip()"
printf '// @ts-ignore\n' | grep -aqE -e "$SWITCHED_OFF" || fail "grep cannot match the switched-off checks"
[ "$(printf 'b\na\na\n' | sort -u | tr '\n' ' ')" = "a b " ] || fail "sort or tr does not work"
[ "$(printf 'a b\n' | awk '{ print $2 }')" = "b" ] || fail "awk does not work"
printf 'x' | sha256sum >/dev/null || fail "sha256sum does not work"

[ -n "$repo" ] && [ -n "$worktree" ] || fail "the repo and the worktree must be given"
repo_root=$(in_repo rev-parse --show-toplevel 2>/dev/null) || fail "not a git checkout: $repo"
worktree_root=$(in_worktree rev-parse --show-toplevel 2>/dev/null) || fail "not a git checkout: $worktree"
worktree_real=$(cd "$worktree" 2>/dev/null && pwd -P) || fail "cannot enter: $worktree"
[ "$worktree_root" = "$worktree_real" ] || fail "not the root of a worktree: $worktree (its root is $worktree_root)"
[ "$worktree_root" != "$repo_root" ] || fail "the worktree is the main checkout itself: $worktree"
repo_git_dir=$(in_repo rev-parse --path-format=absolute --git-dir) || fail "no git folder for $repo"
repo_common_dir=$(in_repo rev-parse --path-format=absolute --git-common-dir) || fail "no git folder for $repo"
worktree_common_dir=$(in_worktree rev-parse --path-format=absolute --git-common-dir) || fail "no git folder for $worktree"
[ "$repo_git_dir" = "$repo_common_dir" ] || fail "not the main checkout: $repo (it is a linked worktree)"
[ "$worktree_common_dir" = "$repo_common_dir" ] || fail "$worktree is not a worktree of $repo"
# The full ref name: a local branch called origin/main cannot stand in for it.
BASE=refs/remotes/origin/main
in_worktree rev-parse --verify --quiet "$BASE^{commit}" >/dev/null || fail "no origin/main in $worktree"
for file in "$@"; do
  in_worktree ls-files --error-unmatch -- "$file" >/dev/null 2>&1 || fail "not staged or tracked: $file"
done

# 2. Read everything first, so that a failing command stops the script before anything is printed.
repo_head=$(in_repo rev-parse --short HEAD) || fail "no HEAD in $repo"
repo_status=$(in_repo status --short --untracked-files=all) || fail "git status failed in $repo"
worktree_head=$(in_worktree rev-parse --short HEAD) || fail "no HEAD in $worktree"
worktree_status=$(in_worktree status --short --untracked-files=all) || fail "git status failed in $worktree"

# Names are read with -z (no quoting; a rename shows as its old and its new name) and put one per line. Three
# sources: commits of the branch, the working copy against HEAD, and the index against HEAD (a change that is only
# staged is what the next commit takes).
branch_names=$(in_worktree diff --name-only --no-renames -z "$BASE...HEAD" | tr '\0' '\n') || fail "git diff against origin/main failed"
changed_names=$(in_worktree diff --name-only --no-renames -z HEAD | tr '\0' '\n') || fail "git diff HEAD failed"
staged_names=$(in_worktree diff --cached --name-only --no-renames -z HEAD | tr '\0' '\n') || fail "git diff --cached failed"
untracked_names=$(in_worktree ls-files --others --exclude-standard -z | tr '\0' '\n') || fail "git ls-files failed"
protected=$(printf '%s\n%s\n%s\n%s\n' "$branch_names" "$changed_names" "$staged_names" "$untracked_names" | sort -u | matching "$PROTECTED" i) || fail "sort or grep failed on the protected paths"

staged_tests=""
changed_tests=""
if [ $# -gt 0 ]; then
  staged_tests=$(in_worktree ls-files --stage -- "$@" | awk -F'\t' '{ split($1, entry, " "); print entry[2] " " $2 }') || fail "git ls-files --stage failed"
  changed_tests=$(in_worktree diff --name-only -z -- "$@" | tr '\0' '\n') || fail "git diff of the reviewed tests failed"
fi

# Every line the uncommitted changes add, as "path: line": added lines of tracked files (working copy and index,
# --text so that no attribute hides a file), and all lines of untracked files.
added_lines_of() {
  in_worktree diff "$@" --no-color --no-ext-diff --no-renames --text --unified=0 | awk '
    /^diff --git / { in_header = 1; next }
    /^@@/ { in_header = 0; next }
    # git ends this line with a tab when the name has a space, and quotes a name with special characters.
    in_header && /^\+\+\+ / { path = substr($0, 5); sub(/\t$/, "", path); sub(/^"?b\//, "", path); sub(/"$/, "", path); next }
    !in_header && /^\+/ { print path ": " substr($0, 2) }
  '
}
added=$(added_lines_of HEAD) || fail "git diff HEAD failed"
added_staged=$(added_lines_of --cached HEAD) || fail "git diff --cached HEAD failed"
untracked_lines=""
untracked_hash_input=""
while IFS= read -r -d '' file; do
  case $file in
    */) fail "a nested repository or folder git lists as one entry, which cannot be read: $file" ;;
  esac
  if [ -L "$worktree/$file" ]; then
    sum="link to $(readlink -- "$worktree/$file")" || fail "cannot read the link $worktree/$file"
  elif [ -f "$worktree/$file" ]; then
    sum=$(sha256sum <"$worktree/$file") || fail "cannot read $worktree/$file"
    lines=$(path=$file awk '{ print ENVIRON["path"] ": " $0 }' "$worktree/$file") || fail "cannot read $worktree/$file"
    untracked_lines+="$lines"$'\n'
  else
    sum="not a regular file"
  fi
  untracked_hash_input+="$file $sum"$'\n'
done < <(in_worktree ls-files --others --exclude-standard -z)
all_added=$(printf '%s\n%s\n%s' "$added" "$added_staged" "$untracked_lines" | awk 'NF && !seen[$0]++') || fail "awk failed"
skips=$(printf '%s\n' "$all_added" | matching "$SKIPS") || fail "grep failed on the ways to skip a test"
skip_calls=$(printf '%s\n' "$all_added" | matching "$TEST_FILE" | matching "$SKIP_CALL") || fail "grep failed on the calls of skip()"
skips=$(printf '%s\n%s' "$skips" "$skip_calls" | awk 'NF && !seen[$0]++') || fail "awk failed"
switched_off=$(printf '%s\n' "$all_added" | matching "$SWITCHED_OFF") || fail "grep failed on the switched-off checks"

tracked_hash=$({ in_worktree diff HEAD --no-ext-diff --binary && in_worktree diff --cached HEAD --no-ext-diff --binary; } | sha256sum) || fail "git diff HEAD failed"
untracked_hash=$(printf '%s' "$untracked_hash_input" | sha256sum) || fail "sha256sum failed"

# 3. Print.
echo "== main checkout: HEAD, then its status (no agent writes here; this script lives here too)"
echo "$repo_head"
[ -z "$repo_status" ] || printf '%s\n' "$repo_status"

echo "== worktree: HEAD (agents never commit), then its status (nothing staged that the lead did not stage)"
echo "$worktree_head"
[ -z "$worktree_status" ] || printf '%s\n' "$worktree_status"

echo "== protected paths changed on the branch, staged or not committed (each needs an owner's answer in notes.md)"
print_or_none "$protected"

if [ $# -gt 0 ]; then
  echo "== reviewed tests: staged blob ids (the same as noted in the Review log)"
  print_or_none "$staged_tests"
  echo "== reviewed tests: changed since they were staged (must be none)"
  print_or_none "$changed_tests"
fi

echo "== ways to skip a test in the lines the uncommitted changes add (must be none; a net, not a proof)"
print_or_none "$skips"

echo "== checks switched off in the lines the uncommitted changes add (each is a loosened check: hand over)"
print_or_none "$switched_off"

echo "== hashes of the uncommitted changes: tracked files, then untracked files (both the same before and after a reviewer run)"
echo "tracked   ${tracked_hash%% *}"
echo "untracked ${untracked_hash%% *}"
