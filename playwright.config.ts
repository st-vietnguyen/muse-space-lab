import { defineConfig, devices } from "@playwright/test";

import { API_ORIGIN, AUTH_ORIGIN, PUBLIC_KEY } from "./tests/e2e/auth-support.js";

// Browser tests (HLD §13.3), run by `pnpm test:e2e`. Vitest skips tests/e2e/ (vitest.config.ts).
export default defineConfig({
  testDir: "tests/e2e",
  // A test left on `.only` would silently skip the others, here and in CI.
  forbidOnly: true,
  reporter: "line",
  use: { baseURL: "http://localhost:4173" },
  webServer: {
    // The root's build script and Vite itself, not apps/web's own scripts: the merge gate does not judge a nested
    // package's scripts, so one could be changed to serve something else without the owner.
    command: "pnpm build && pnpm --dir apps/web exec vite preview",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    // Spec 009: the website is built with the addresses of the stand-ins for the sign-in service and the server, which
    // the browser tests answer with `page.route` (tests/e2e/auth-support.ts).
    env: { VITE_SUPABASE_URL: AUTH_ORIGIN, VITE_SUPABASE_ANON_KEY: PUBLIC_KEY, VITE_API_URL: API_ORIGIN },
  },
  // Chromium only until the browser spike of ROADMAP feature 005.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
