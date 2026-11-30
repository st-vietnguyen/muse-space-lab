import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import tseslint from "typescript-eslint";

const NETWORK = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"];
const NO_NETWORK = "Rules 6–7: pure packages and story-runtime make no network calls.";

export default defineConfig(
  // Worktrees are full copies of the repo; each one is checked from its own root.
  { ignores: ["**/dist/", ".claude/worktrees/"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  // Import and export order; `pnpm lint:fix` sorts them.
  {
    plugins: { "simple-import-sort": simpleImportSort },
    rules: { "simple-import-sort/imports": "error", "simple-import-sort/exports": "error" },
  },
  // CLAUDE.md §3 rules 6–7: no network in the pure packages or story-runtime. Imports are checked by .dependency-cruiser.mjs.
  {
    files: ["packages/{story-schema,gallery-layout,domain,story-runtime}/**"],
    rules: {
      "no-restricted-globals": ["error", ...NETWORK.map((name) => ({ name, message: NO_NETWORK }))],
      "no-restricted-properties": [
        "error",
        ...["globalThis", "window", "self"].flatMap((object) =>
          NETWORK.map((property) => ({ object, property, message: NO_NETWORK })),
        ),
      ],
    },
  },
  // Claude Code hook scripts run on Node.js.
  { files: [".claude/hooks/**"], languageOptions: { globals: { process: "readonly" } } },
);
