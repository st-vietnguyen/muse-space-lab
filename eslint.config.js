import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import tseslint from "typescript-eslint";

const NETWORK = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"];
const NO_NETWORK = "Rules 6–7: pure packages and story-runtime make no network calls.";
// @types/node adds these to the one TypeScript program of the repo; only apps/api and the scripts may use them (FR-022).
const NODE = ["process", "Buffer", "__dirname", "__filename", "require", "global", "module", "exports"];
const NO_NODE = "Node.js globals are for apps/api and scripts only, not the website or the packages.";
// import.meta.dirname and import.meta.filename are typed by @types/node too.
const NODE_META = {
  selector: "MemberExpression[object.type='MetaProperty'][property.name=/^(dirname|filename)$/]",
  message: NO_NODE,
};
const GLOBAL_OBJECTS = ["globalThis", "window", "self"];

/** @param {string[]} names @param {string} message */
const restrictedGlobals = (names, message) => names.map((name) => ({ name, message }));
/** @param {string[]} names @param {string} message */
const restrictedProperties = (names, message) =>
  GLOBAL_OBJECTS.flatMap((object) => names.map((property) => ({ object, property, message })));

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
  // No Node.js globals in the website or the packages.
  {
    files: ["packages/**", "apps/web/src/**"],
    rules: {
      "no-restricted-globals": ["error", ...restrictedGlobals(NODE, NO_NODE)],
      "no-restricted-properties": ["error", ...restrictedProperties(NODE, NO_NODE)],
      "no-restricted-syntax": ["error", NODE_META],
    },
  },
  // CLAUDE.md §3 rules 6–7: no network in the pure packages or story-runtime. Imports are checked by .dependency-cruiser.mjs.
  // Flat config takes the last rule that matches a file, so for no-restricted-globals and no-restricted-properties this block holds the Node.js lists too.
  {
    files: ["packages/{story-schema,gallery-layout,domain,story-runtime}/**"],
    rules: {
      "no-restricted-globals": [
        "error",
        ...restrictedGlobals(NETWORK, NO_NETWORK),
        ...restrictedGlobals(NODE, NO_NODE),
      ],
      "no-restricted-properties": [
        "error",
        ...restrictedProperties(NETWORK, NO_NETWORK),
        ...restrictedProperties(NODE, NO_NODE),
      ],
    },
  },
  // Claude Code hook scripts run on Node.js.
  { files: [".claude/hooks/**"], languageOptions: { globals: { process: "readonly" } } },
  // Comments in source files can't switch rules off or reconfigure them: ESLint
  // ignores them and reports each one, so `--max-warnings 0` fails.
  { linterOptions: { noInlineConfig: true } },
  // TypeScript directive comments switch type checking off: ban all of them, even an
  // expect-error directive with a description (the rule allows that by default). No `files`: with
  // checkJs in tsconfig.json the JavaScript files are type-checked too.
  {
    rules: {
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true },
      ],
    },
  },
);
