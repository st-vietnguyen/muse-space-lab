import { defineConfig, devices } from "@playwright/test";

// Browser tests (HLD §13.3), run by `pnpm test:e2e`. Vitest skips tests/e2e/ (vitest.config.ts).
export default defineConfig({
  testDir: "tests/e2e",
  // A test left on `.only` would silently skip the others, here and in CI.
  forbidOnly: true,
  reporter: "line",
  use: { baseURL: "http://localhost:4173" },
  webServer: {
    command: "pnpm -C apps/web build && pnpm -C apps/web preview",
    url: "http://localhost:4173",
    reuseExistingServer: false,
  },
  // Chromium only until the browser spike of ROADMAP feature 005.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
