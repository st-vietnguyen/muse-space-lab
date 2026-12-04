// Paths the pattern in .claude/hooks/protected-paths.txt must match, and paths it must leave free (CLAUDE.md §2.3).
// Two scripts read that pattern with two engines: agent-check.sh with grep -E, the merge gate with a JavaScript
// regular expression. agent-check.test.mjs and merge-gate.test.mjs both run over these rows, so the two cannot drift.
// Each row: what the path is, then the path.
export const PROTECTED_PATH_EXAMPLES = [
  ["an edited source of truth", "docs/HLD.md"],
  ["a new file under docs", "docs/new.md"],
  ["a file under docs with a space in its name", "docs/a b.md"],
  ["a file under docs with a non-ASCII name", "docs/kiến-trúc.md"],
  ["the rules file", "CLAUDE.md"],
  ["a nested rules file", "apps/web/CLAUDE.md"],
  ["a local rules file", "CLAUDE.local.md"],
  ["an agent rule", ".claude/rules/code-conventions.md"],
  ["a nested .claude folder", "apps/web/.claude/settings.json"],
  ["an entry named .claude that is a file or a link, not a folder", "apps/web/.claude"],
  ["a workflow", ".github/workflows/ci.yml"],
  ["the dev container folder", ".devcontainer/devcontainer.json"],
  ["an entry named .devcontainer that is a file or a link, not a folder", ".devcontainer"],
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
];

export const FREE_PATH_EXAMPLES = [
  ["a source file", "apps/web/src/page.ts"],
  ["a test", "tests/web/page.test.ts"],
  ["a spec folder", "specs/005-player-audio/notes.md"],
  ["a folder that only ends in docs", "apps/web/docs/readme.md"],
  ["a file that only contains the rules file's name", "apps/web/src/NOT-CLAUDE.md.ts"],
  ["a file whose name only starts like the .claude folder", "apps/web/.claude-notes.md"],
];

// Lists that must make both scripts fail instead of reading them, given the real pattern. Each row: what is wrong
// with the list, then its text (null: there is no list file).
export const brokenLists = (pattern) => [
  ["is missing", null],
  ["holds only comments", "# nothing here\n"],
  ["holds two patterns", "^docs/\n(^|/)CLAUDE\\.md$\n"],
  ["is not a regular expression", "(\n"],
  ["has a space after the pattern, which would lose every name at its end", `${pattern} \n`],
  ["has a space before the pattern, which would lose its first entry", ` ${pattern}\n`],
  ["matches no protected path", "^nothing$\n"],
  ["matches only some of the protected paths", "^docs/|(^|/)CLAUDE\\.md$\n"],
  ["matches every path", ".\n"],
];
