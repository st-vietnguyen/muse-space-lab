import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { afterAll, describe, expect, inject, test } from "vitest";

import { removeTempDirs, tempDir } from "../hooks/git-repos.mjs";
import { ROOT } from "../support/processes.js";

// Spec 008 T007: no local secret in the website's build (FR-021) or in the repo's files (FR-020). The five secret
// values are searched for; failures name the file and the kind of value, never the value.

type SecretKind = { kind: string; variable: string };
type Needle = { kind: string; value: string };
type SecretNeedle = Needle & { variable: string };

// In the order of `secretValues` (scripts/local-supabase.ts): the four keys, then the database address.
const SECRET_KINDS: SecretKind[] = [
  { kind: "service role key", variable: "SUPABASE_SERVICE_ROLE_KEY" },
  { kind: "secret key", variable: "SUPABASE_SECRET_KEY" },
  { kind: "storage secret key", variable: "S3_PROTOCOL_ACCESS_KEY_SECRET" },
  { kind: "signing secret", variable: "SUPABASE_JWT_SECRET" },
  { kind: "database address", variable: "DATABASE_URL" },
];
// The prefix Vite exposes to website code: a secret under such a name would reach the bundle.
const WEBSITE_VARIABLE_PREFIX = "VITE_";
const WEB_DIRECTORY = join(ROOT, "apps/web");
const VITE_BINARY = join(WEB_DIRECTORY, "node_modules/.bin/vite");
const BUILD_LIMIT_MS = 120_000;
const MIN_REPO_FILES = 100;
const PAGE_TITLE = "MuseSpace";
const PAGE_TITLE_KIND = "page title";
// A public string that Vite puts into the JavaScript bundle (assets/index-<hash>.js), not into index.html.
const BUNDLE_TEXT = "/snapshots/exhibitions/";
const BUNDLE_TEXT_KIND = "bundle text";

// Assertions here compare to booleans or counts: a failing one must not print a secret.
function secretNeedles() {
  const { secretValues, databaseUrl } = inject("localSupabase");
  expect(secretValues.length).toBe(SECRET_KINDS.length);
  expect(secretValues.at(-1) === databaseUrl).toBe(true);
  const needles: SecretNeedle[] = SECRET_KINDS.map(({ kind, variable }, index) => ({
    kind,
    variable,
    value: secretValues[index] ?? "",
  }));
  expect(needles.every(({ value }) => value.length > 0)).toBe(true);
  return needles;
}

// The environment `pnpm build` has: the parent's, without Vitest's NODE_ENV=test, which would build the development
// bundle.
function buildEnvironment() {
  const environment: Record<string, string | undefined> = { ...process.env };
  delete environment.NODE_ENV;
  return environment;
}

// The files (relative to `directory`) that hold a needle, as "path: kind". Values are matched on the raw bytes.
function findLeaksInFiles(directory: string, files: string[], needles: Needle[]) {
  const leaks: string[] = [];
  for (const file of files) {
    const content = readFileSync(join(directory, file));
    needles.filter(({ value }) => content.includes(value)).forEach(({ kind }) => leaks.push(`${file}: ${kind}`));
  }
  return leaks.sort();
}

function findLeaks(directory: string, needles: Needle[]) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)));
  return findLeaksInFiles(directory, files, needles);
}

// Builds the website; only the exit code is kept, because a build's output could quote its environment. At the time
// limit the build is killed (exit code null).
function buildWebsite(outDirectory: string, environment: Record<string, string | undefined>) {
  return new Promise<number | null>((resolve, reject) => {
    const child = spawn(VITE_BINARY, ["build", "--outDir", outDirectory, "--emptyOutDir"], {
      cwd: WEB_DIRECTORY,
      env: environment,
      stdio: "ignore",
      timeout: BUILD_LIMIT_MS,
      killSignal: "SIGKILL",
    });
    child.on("error", reject);
    child.on("close", resolve);
  });
}

afterAll(removeTempDirs);

describe("the website's build with the local secrets in its environment", () => {
  // Passes when written: the website reads no secret today, under the plain name or under a VITE_ one (FR-021).
  test(
    "should build without any local secret in an output file, each set under its name and under a VITE_ name",
    { timeout: BUILD_LIMIT_MS * 2 },
    async () => {
      const needles = secretNeedles();
      const environment = buildEnvironment();
      needles.forEach(({ variable, value }) => {
        environment[variable] = value;
        environment[`${WEBSITE_VARIABLE_PREFIX}${variable}`] = value;
      });
      const outDirectory = join(tempDir("musespace-web-build-"), "dist");

      const exitCode = await buildWebsite(outDirectory, environment);

      expect(exitCode).toBe(0);
      expect(readdirSync(outDirectory)).toContain("index.html");
      expect(findLeaks(outDirectory, needles)).toEqual([]);
    },
  );

  test(
    "should report the file and the kind of a value that is in the output, never the value",
    { timeout: BUILD_LIMIT_MS * 2 },
    async () => {
      const outDirectory = join(tempDir("musespace-web-build-"), "dist");

      expect(await buildWebsite(outDirectory, buildEnvironment())).toBe(0);

      const leaks = findLeaks(outDirectory, [
        { kind: PAGE_TITLE_KIND, value: PAGE_TITLE },
        { kind: BUNDLE_TEXT_KIND, value: BUNDLE_TEXT },
      ]);

      expect(leaks).toEqual([
        expect.stringMatching(/^assets\/index-.+\.js: bundle text$/),
        `index.html: ${PAGE_TITLE_KIND}`,
      ]);
    },
  );
});

describe("the repo's files", () => {
  // Passes when written: the keys are read from the running Supabase, and no file of the repo holds one (FR-020).
  // Every file of `git ls-files -co --exclude-standard` is searched, binary and large ones too; a path that is listed
  // but deleted from the disk, or a link to a folder, is skipped.
  test("should hold none of the local secrets in any file", () => {
    const needles = secretNeedles();
    const listing = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8" });
    expect(listing.status).toBe(0);
    const files = listing.stdout
      .split("\0")
      .filter((file) => file !== "" && statSync(join(ROOT, file), { throwIfNoEntry: false })?.isFile() === true);
    expect(files.length).toBeGreaterThan(MIN_REPO_FILES);

    expect(findLeaksInFiles(ROOT, files, needles)).toEqual([]);
  });
});
