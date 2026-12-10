import { ESLint } from "eslint";
import { expect, test } from "vitest";

const root = decodeURIComponent(new URL("../..", import.meta.url).pathname);
const fixtures = decodeURIComponent(new URL("../fixtures/boundaries", import.meta.url).pathname);

// The sorted `rule: path` list of what ESLint reports in the fixture files that match the patterns.
async function lintFixtures(patterns: string[]) {
  const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: `${root}eslint.config.js` });
  const results = await eslint.lintFiles(patterns);
  return results.flatMap((r) => r.messages.map((m) => `${m.ruleId}: ${r.filePath.slice(fixtures.length + 1)}`)).sort();
}

// Network calls are globals, not imports, so dependency-cruiser cannot see them.
test("network globals are reported in the pure packages and story-runtime only", async () => {
  expect(await lintFixtures(["packages/*/src/network.ts"])).toEqual([
    "no-restricted-globals: packages/domain/src/network.ts",
    "no-restricted-globals: packages/story-runtime/src/network.ts",
    "no-restricted-properties: packages/gallery-layout/src/network.ts",
  ]);
});

// Node.js globals come with @types/node for the whole repo, so ESLint keeps them out of the website and the packages.
test("should report Node.js globals in the packages and the website, not in the API", async () => {
  expect(await lintFixtures(["packages/*/src/node-*.ts", "apps/*/src/node-*.ts"])).toEqual([
    "no-restricted-globals: apps/web/src/node-env.ts",
    "no-restricted-globals: apps/web/src/node-module.ts",
    "no-restricted-globals: packages/gallery-engine/src/node-env.ts",
    "no-restricted-globals: packages/story-schema/src/node-buffer.ts",
    "no-restricted-properties: apps/web/src/node-env-property.ts",
    "no-restricted-properties: packages/domain/src/node-buffer-property.ts",
    "no-restricted-properties: packages/gallery-engine/src/node-buffer-property.ts",
    "no-restricted-properties: packages/gallery-engine/src/node-module-property.ts",
    "no-restricted-properties: packages/story-runtime/src/node-env-property.ts",
    "no-restricted-syntax: apps/web/src/node-meta.ts",
    "no-restricted-syntax: packages/domain/src/node-meta.ts",
  ]);
});
