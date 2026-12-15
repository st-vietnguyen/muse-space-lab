import { describe, expect, test } from "vitest";

import { dropGitVariables } from "./git-variables.js";

describe("dropGitVariables", () => {
  test("should remove the variables git sets for a hook and keep the others", () => {
    const environment = {
      GIT_DIR: "/repo/.git",
      GIT_INDEX_FILE: "/repo/.git/index",
      GIT_WORK_TREE: "/repo",
      PATH: "/usr/bin",
    };

    dropGitVariables(environment);

    expect(environment).toEqual({ PATH: "/usr/bin" });
  });

  test("should keep names that start with GIT but not with GIT_", () => {
    const environment = {
      GITHUB_ACTIONS: "true",
      GITLEAKS_CONFIG: "/repo/.gitleaks.toml",
      GIT_EXEC_PATH: "/usr/lib/git-core",
    };

    dropGitVariables(environment);

    expect(environment).toEqual({ GITHUB_ACTIONS: "true", GITLEAKS_CONFIG: "/repo/.gitleaks.toml" });
  });
});

// The setup file (vitest-setup.ts) has run: no GIT_ variable from the shell or a hook is left, only the two that turn
// off git's config files.
describe("the test process", () => {
  test("should have no git variable but the two that turn off git's global and system config", () => {
    const gitVariables = Object.entries(process.env).filter(([name]) => name.startsWith("GIT_"));

    expect(Object.fromEntries(gitVariables)).toEqual({ GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
  });
});
