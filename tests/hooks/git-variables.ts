// Git sets variables such as GIT_DIR and GIT_INDEX_FILE for the hooks it runs, and the pre-push hook runs `pnpm test`
// (lefthook.yml). GIT_DIR wins over a child process's `cwd` and over `git -C`, so a test that runs git, or a script
// that does, in a throwaway repo worked on the repository being pushed instead (#23, 2026-12-15: a branch, a worktree
// and `credential.helper=store` in the real repo). So every name that starts with `GIT_` goes, not only the hook's,
// also the dev container's GIT_CONFIG_GLOBAL. GITHUB_* and GITLEAKS_* stay.
const GIT_PREFIX = "GIT_";

// Set after the drop: git then reads no global or system config, so the owner's sign-ins and a `~/.gitconfig` copied
// in from the host never reach a test.
export const NO_GIT_CONFIG_FILES = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } as const;

export const dropGitVariables = (environment: Record<string, string | undefined>) =>
  Object.keys(environment)
    .filter((name) => name.startsWith(GIT_PREFIX))
    .forEach((name) => delete environment[name]);
