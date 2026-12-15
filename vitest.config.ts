import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Worktrees are full copies of the repo; each one runs its own tests from its own root.
    // tests/e2e/ holds the browser tests, run by Playwright (`pnpm test:e2e`, playwright.config.ts).
    exclude: [...configDefaults.exclude, ".claude/worktrees/**", "tests/e2e/**"],
    // Every test process starts without the shell's GIT_* variables and without git's global and system config, so a
    // test in a git hook never works on the real repo (tests/hooks/git-variables.ts).
    setupFiles: ["tests/hooks/vitest-setup.ts"],
    // `pnpm test:coverage` prints which lines and branches of the product code no test runs (CLAUDE.md §2 Implement).
    // No thresholds: the review of each task reads the report for the files the task changed.
    coverage: { provider: "v8", include: ["packages/*/src/**", "apps/*/src/**"], reporter: ["text"] },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          // The integration tests need the local Supabase; `pnpm test` must pass without it (FR-013).
          exclude: ["tests/integration/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: "tests/integration/global-setup.ts",
          // The files share one database, so they run one after another.
          fileParallelism: false,
        },
      },
    ],
  },
});
