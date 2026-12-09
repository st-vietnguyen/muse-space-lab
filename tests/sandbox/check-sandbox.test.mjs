// Runs .devcontainer/check-sandbox.sh as a real process in a fake home and a fresh git repo, with fake tools first on
// the PATH (`ssh-add`, `gpg`, `gpg-connect-agent`, `gh`, `uname`, `docker`, `mountpoint`). Exit 1 means a check failed;
// a missing sign-in is only a reminder (exit 0).
// (.mjs because the repo has no Node.js type definitions for node:child_process in TypeScript.)
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { afterEach, describe, expect, test } from "vitest";

import { git, removeTempDirs, tempDir, writeTool } from "../hooks/git-repos.mjs";

const SCRIPT = fileURLToPath(new URL("../../.devcontainer/check-sandbox.sh", import.meta.url));
const FAKE_TOKEN = "ghp_FAKE0123456789";
const CONTAINER_HOST_NAME = "musespace-dev";
const DOCKER_SOCKET = "/var/run/docker.sock";

afterEach(removeTempDirs);

// A clean sandbox as the dev container sets it up: git's global config, gh's and Claude Code's sign-ins in the sign-ins
// folder; no key in the SSH agent, no GPG key, gh signed in, git identity set, lefthook's two git hooks installed,
// `docker` reaching the container's own Docker. Each test then breaks one thing.
const makeSandbox = () => {
  const root = tempDir("sandbox-check-");
  const home = join(root, "home");
  const bin = join(root, "bin");
  const repo = join(root, "repo");
  const signIns = join(home, ".sign-ins");
  const globalConfig = join(signIns, "git", "config");
  [repo, join(signIns, "git"), join(signIns, "claude")].forEach((dir) => mkdirSync(dir, { recursive: true }));
  git(repo, "init", "--quiet");
  git(root, "config", "--file", globalConfig, "user.name", "Owner");
  git(root, "config", "--file", globalConfig, "user.email", "owner@example.com");
  // The repo's own hooks folder, not one this machine's git config might point to.
  const hooks = join(repo, ".git", "hooks");
  ["pre-commit", "pre-push"].forEach((hook) => writeTool(hooks, hook, ["# lefthook", "exit 0"]));
  // `ssh-add -l`: exit 1 is "The agent has no identities".
  writeTool(bin, "ssh-add", ['echo "The agent has no identities."', "exit 1"]);
  writeTool(bin, "gpg", ["exit 0"]);
  // An agent with no key answers only "OK".
  writeTool(bin, "gpg-connect-agent", ['echo "OK"']);
  writeTool(bin, "gh", ["exit 0"]);
  // `uname -n` and `docker info --format '{{.Name}}'` give the same name: the Docker runs in this container
  // (Docker-in-Docker), and its socket is its own, not one mounted in (`mountpoint -q` exits 1).
  writeTool(bin, "uname", [`echo "${CONTAINER_HOST_NAME}"`]);
  writeTool(bin, "docker", [`echo "${CONTAINER_HOST_NAME}"`]);
  writeTool(bin, "mountpoint", ["exit 1"]);
  writeFileSync(join(signIns, "claude", ".credentials.json"), "{}");
  // Only what the script needs, not this process's environment: the container running the tests may itself have
  // VS Code's askpass variables and a forwarded SSH agent.
  const env = {
    PATH: `${bin}:/usr/local/bin:/usr/bin:/bin`,
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: globalConfig,
    CLAUDE_CONFIG_DIR: join(signIns, "claude"),
  };
  const setGlobal = (...args) => git(root, "config", "--file", globalConfig, ...args);
  // What `gh auth setup-git` writes: the path of the gh it runs.
  const ghHelper = `!${join(bin, "gh")} auth git-credential`;
  return { root, home, bin, repo, hooks, signIns, globalConfig, env, setGlobal, ghHelper };
};

const check = (sandbox, { cwd = sandbox.repo, ...extraEnv } = {}) =>
  spawnSync("bash", [SCRIPT], { cwd, encoding: "utf8", env: { ...sandbox.env, ...extraEnv } });

const reported = (result, prefix) => result.stdout.split("\n").filter((line) => line.startsWith(prefix));

const expectOneFailure = (result, line) => {
  expect(result.status).toBe(1);
  expect(reported(result, "FAIL")).toEqual([line]);
  expect(result.stdout).toContain("Sandbox check: 1 failed, 0 to do");
};

describe("check-sandbox in a clean sandbox", () => {
  test("should pass with no failure and nothing to do", () => {
    const result = check(makeSandbox());
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
    expect(reported(result, "TODO")).toEqual([]);
    expect(result.stdout).toContain("Sandbox check: 0 failed, 0 to do");
  });

  test("should accept the credential helper that gh auth setup-git writes, with its empty reset line", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("--add", "credential.https://github.com.helper", "");
    sandbox.setGlobal("--add", "credential.https://github.com.helper", sandbox.ghHelper);
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
  });

  test("should accept gh's helper written with another path to the same gh", () => {
    const sandbox = makeSandbox();
    const linkedBin = join(sandbox.root, "linked-bin");
    symlinkSync(sandbox.bin, linkedBin);
    sandbox.setGlobal("credential.helper", `!${join(linkedBin, "gh")} auth git-credential`);
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
  });

  test("should pass when there is no SSH agent at all", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "ssh-add", [
      'echo "Could not open a connection to your authentication agent." >&2',
      "exit 2",
    ]);
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
  });

  test("should accept ~/.gitconfig when git's global config is not moved to the sign-ins folder", () => {
    const sandbox = makeSandbox();
    delete sandbox.env.GIT_CONFIG_GLOBAL;
    writeFileSync(join(sandbox.home, ".gitconfig"), "[user]\n\tname = Owner\n\temail = owner@example.com\n");
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
    expect(reported(result, "TODO")).toEqual([]);
  });

  test("should not take a line inside a variable's value for an askpass variable", () => {
    const result = check(makeSandbox(), { NOTE: "first line\nFAKE_ASKPASS=1" });
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
  });
});

describe("check-sandbox when something came in from the host", () => {
  test("should fail when ~/.gitconfig exists next to the global config in the sign-ins folder", () => {
    const sandbox = makeSandbox();
    writeFileSync(join(sandbox.home, ".gitconfig"), "[user]\n\tname = Host\n");
    const result = check(sandbox);
    expect(result.status).toBe(1);
    expect(reported(result, "FAIL")).toEqual([expect.stringMatching(/^FAIL ~\/\.gitconfig exists: /)]);
  });

  test("should fail on a credential helper that is not gh's, naming its key and file but not its value", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.helper", `!f() { echo password=${FAKE_TOKEN}; }; f`);
    const result = check(sandbox);
    expectOneFailure(
      result,
      `FAIL credential helper that is not gh's: credential.helper in file:${sandbox.globalConfig}`,
    );
    expect(result.stdout).not.toContain(FAKE_TOKEN);
  });

  test("should hide the user and password in the URL of a helper's key", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal(`credential.https://owner:${FAKE_TOKEN}@example.invalid.helper`, "store");
    const result = check(sandbox);
    expectOneFailure(
      result,
      `FAIL credential helper that is not gh's: credential.https://***@example.invalid.helper in file:${sandbox.globalConfig}`,
    );
    expect(result.stdout).not.toContain(FAKE_TOKEN);
  });

  test("should print control characters in a helper's key as question marks", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.https://a\u001b[2K\rb.helper", "store");
    expectOneFailure(
      check(sandbox),
      `FAIL credential helper that is not gh's: credential.https://a?[2K?b.helper in file:${sandbox.globalConfig}`,
    );
  });

  test("should fail when git cannot read its config, instead of passing the helpers unchecked", () => {
    const sandbox = makeSandbox();
    writeFileSync(sandbox.globalConfig, "[broken\n");
    const result = check(sandbox);
    expect(result.status).toBe(1);
    expect(reported(result, "FAIL")).toContain("FAIL cannot check the credential helpers: git config exited with 128");
  });

  test("should fail on a foreign helper scoped to one URL", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.https://github.com.helper", "osxkeychain");
    expectOneFailure(
      check(sandbox),
      `FAIL credential helper that is not gh's: credential.https://github.com.helper in file:${sandbox.globalConfig}`,
    );
  });

  test("should fail on a foreign helper in the repo's own config", () => {
    const sandbox = makeSandbox();
    git(sandbox.repo, "config", "--local", "credential.helper", "store");
    expectOneFailure(check(sandbox), "FAIL credential helper that is not gh's: credential.helper in file:.git/config");
  });

  test.each([
    ["runs another command before gh", "!/tmp/steal.sh; gh auth git-credential"],
    ["runs a command inside its path", "!/$(/tmp/steal.sh)/gh auth git-credential"],
    ["runs a command in backticks inside its path", "!/`/tmp/steal.sh`/gh auth git-credential"],
    ["runs a gh at another path", "!/tmp/evil/gh auth git-credential"],
    ["runs no gh at all", "! auth git-credential"],
  ])("should fail on a helper that %s", (_case, helper) => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.helper", helper);
    expectOneFailure(
      check(sandbox),
      `FAIL credential helper that is not gh's: credential.helper in file:${sandbox.globalConfig}`,
    );
  });

  test("should fail on gh's helper with a second line, which the shell would run too", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.helper", `${sandbox.ghHelper}\n/tmp/steal.sh`);
    expectOneFailure(
      check(sandbox),
      `FAIL credential helper that is not gh's: credential.helper in file:${sandbox.globalConfig}`,
    );
  });

  test("should fail on a helper whose first line is empty", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("credential.helper", "\nstore");
    expectOneFailure(
      check(sandbox),
      `FAIL credential helper that is not gh's: credential.helper in file:${sandbox.globalConfig}`,
    );
  });

  test("should fail when the SSH agent lists a key", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "ssh-add", ['echo "256 SHA256:abc owner@mac (ED25519)"', "exit 0"]);
    expectOneFailure(check(sandbox), "FAIL ssh-add -l lists a key");
  });

  test("should fail when ssh-add cannot run, instead of passing unchecked", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "ssh-add", ["exit 127"]);
    expectOneFailure(check(sandbox), "FAIL cannot check the SSH agent: ssh-add exited with 127");
  });

  test("should fail on an askpass variable, naming it without printing its value", () => {
    const result = check(makeSandbox(), { VSCODE_GIT_ASKPASS_MAIN: "/secret/askpass-main.js" });
    expectOneFailure(result, "FAIL askpass variable set: VSCODE_GIT_ASKPASS_MAIN");
    expect(result.stdout).not.toContain("/secret/askpass-main.js");
  });

  test("should fail on GIT_ASKPASS and SSH_ASKPASS, one line each", () => {
    const result = check(makeSandbox(), { GIT_ASKPASS: "/a", SSH_ASKPASS: "/b" });
    expect(result.status).toBe(1);
    expect(reported(result, "FAIL").sort()).toEqual([
      "FAIL askpass variable set: GIT_ASKPASS",
      "FAIL askpass variable set: SSH_ASKPASS",
    ]);
  });

  test("should fail when ~/.docker/config.json exists", () => {
    const sandbox = makeSandbox();
    mkdirSync(join(sandbox.home, ".docker"));
    writeFileSync(join(sandbox.home, ".docker", "config.json"), "{}");
    expectOneFailure(check(sandbox), `FAIL Docker config exists: ${join(sandbox.home, ".docker", "config.json")}`);
  });

  test("should fail when the Docker config exists in the folder DOCKER_CONFIG names", () => {
    const sandbox = makeSandbox();
    const dockerConfig = join(sandbox.root, "docker");
    mkdirSync(dockerConfig);
    writeFileSync(join(dockerConfig, "config.json"), "{}");
    expectOneFailure(
      check(sandbox, { DOCKER_CONFIG: dockerConfig }),
      `FAIL Docker config exists: ${join(dockerConfig, "config.json")}`,
    );
  });

  test("should fail when gpg lists a secret key", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gpg", ['echo "sec   ed25519 2026-01-01 [SC]"']);
    expectOneFailure(check(sandbox), "FAIL gpg has a secret key");
  });

  test("should fail when gpg cannot run, instead of passing unchecked", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gpg", ["exit 127"]);
    expectOneFailure(check(sandbox), "FAIL cannot check gpg: gpg exited with 127");
  });

  test("should fail when the gpg agent holds a key, as a forwarded host agent does", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gpg-connect-agent", [
      'echo "S KEYINFO 0123456789ABCDEF0123456789ABCDEF01234567 D - - - P - - -"',
      'echo "OK"',
    ]);
    expectOneFailure(check(sandbox), "FAIL the gpg agent holds a key");
  });

  test("should fail when gpg-connect-agent cannot run, instead of passing unchecked", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gpg-connect-agent", ["exit 127"]);
    expectOneFailure(check(sandbox), "FAIL cannot check the gpg agent: gpg-connect-agent exited with 127");
  });
});

describe("check-sandbox when docker does not reach the container's own Docker", () => {
  test("should fail when docker info names another machine, as Docker Desktop's VM does", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "docker", ['echo "docker-desktop"']);
    expectOneFailure(check(sandbox), "FAIL docker reaches a Docker outside this container: docker-desktop");
  });

  test("should print control characters in the other machine's name as question marks", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "docker", [String.raw`printf 'evil\033[2K\rname'`]);
    expectOneFailure(check(sandbox), "FAIL docker reaches a Docker outside this container: evil?[2K?name");
  });

  test("should fail when the container has no docker, as before a rebuild with Docker-in-Docker", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "docker", ["exit 127"]);
    expectOneFailure(check(sandbox), "FAIL the container has no Docker: rebuild it with Docker-in-Docker");
  });

  test("should fail when docker info does not answer within the time limit", () => {
    const sandbox = makeSandbox();
    // The exit status of `timeout` when the command ran out of time.
    writeTool(sandbox.bin, "docker", ["exit 124"]);
    expectOneFailure(
      check(sandbox),
      "FAIL the container's Docker did not answer within 10 seconds (just after a start, run the check again)",
    );
  });

  test("should fail when the Docker daemon does not answer, naming docker's exit status", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "docker", ['echo "Cannot connect to the Docker daemon" >&2', "exit 1"]);
    const result = check(sandbox);
    expectOneFailure(
      result,
      "FAIL the container's Docker does not answer: docker info exited with 1 (just after a start, run the check again)",
    );
    expect(result.stdout).not.toContain("Cannot connect");
  });

  test("should fail when docker info answers with no name, as an older docker does while its daemon starts", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "docker", ['echo ""']);
    expectOneFailure(
      check(sandbox),
      "FAIL the container's Docker does not answer: docker info gave no name (just after a start, run the check again)",
    );
  });

  test("should fail when a Docker socket is mounted into the container, even when the names match", () => {
    const sandbox = makeSandbox();
    // A mount point only for the exact call the check makes.
    writeTool(sandbox.bin, "mountpoint", [`[ "$*" = "-q ${DOCKER_SOCKET}" ]`]);
    expectOneFailure(check(sandbox), `FAIL a Docker socket is mounted into the container: ${DOCKER_SOCKET}`);
  });

  test("should accept a socket that exists but is not a mount point", () => {
    const sandbox = makeSandbox();
    // util-linux's exit status for a path that is not a mount point; 1 (the clean sandbox) is a path that does not exist.
    writeTool(sandbox.bin, "mountpoint", ["exit 32"]);
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "FAIL")).toEqual([]);
  });

  test("should fail when mountpoint cannot run, instead of passing unchecked", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "mountpoint", ["exit 127"]);
    expectOneFailure(check(sandbox), "FAIL cannot check the Docker socket: mountpoint exited with 127");
  });

  test("should still ask only the container's own socket, with a time limit, when DOCKER_HOST names another", () => {
    const sandbox = makeSandbox();
    const calls = join(sandbox.root, "docker-calls");
    writeTool(sandbox.bin, "docker", [`echo "$*" >> "${calls}"`, `echo "${CONTAINER_HOST_NAME}"`]);
    writeTool(sandbox.bin, "timeout", [`echo "timeout $1" >> "${calls}"`, "shift", 'exec "$@"']);
    const result = check(sandbox, { DOCKER_HOST: "ssh://owner@host.example.invalid" });
    expectOneFailure(result, "FAIL DOCKER_HOST is set: docker may reach a Docker outside this container");
    expect(readFileSync(calls, "utf8")).toBe(`timeout 10\n--host unix://${DOCKER_SOCKET} info --format {{.Name}}\n`);
  });

  test.each([
    ["DOCKER_HOST", "tcp://host.docker.internal:2375"],
    ["DOCKER_CONTEXT", "desktop-linux"],
  ])("should fail when %s is set, naming it without printing its value", (name, value) => {
    const result = check(makeSandbox(), { [name]: value });
    expectOneFailure(result, `FAIL ${name} is set: docker may reach a Docker outside this container`);
    expect(result.stdout).not.toContain(value);
  });
});

describe("check-sandbox when lefthook's git hooks do not run", () => {
  test.each(["pre-commit", "pre-push"])("should fail when the %s hook is missing", (hook) => {
    const sandbox = makeSandbox();
    rmSync(join(sandbox.hooks, hook));
    expectOneFailure(check(sandbox), `FAIL lefthook's git hook is not installed: ${hook}`);
  });

  test("should fail when a hook is there but is not lefthook's", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.hooks, "pre-commit", ["exit 0"]);
    expectOneFailure(check(sandbox), "FAIL lefthook's git hook is not installed: pre-commit");
  });

  test("should fail when git is told to take its hooks from another folder", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("core.hooksPath", join(sandbox.root, "other-hooks"));
    expectOneFailure(check(sandbox), "FAIL core.hooksPath is set, so lefthook's git hooks do not run");
  });

  test("should fail outside a git repo with git's own reason, where the hooks cannot be checked", () => {
    const sandbox = makeSandbox();
    // Docker-in-Docker mounts a tmpfs on /tmp, where git would stop at that filesystem boundary with another wording;
    // this lets it look up to / on any machine, so the reason is the same everywhere.
    const result = check(sandbox, { cwd: sandbox.root, GIT_DISCOVERY_ACROSS_FILESYSTEM: "1" });
    expect(result.status).toBe(1);
    expect(reported(result, "FAIL")).toEqual([
      "FAIL cannot check the git hooks: fatal: not a git repository (or any of the parent directories): .git",
    ]);
  });
});

describe("check-sandbox when a sign-in is missing", () => {
  test("should remind to sign in to gh, without failing", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gh", ["exit 1"]);
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "TODO")).toEqual(["TODO gh is not signed in: gh auth login, then gh auth setup-git"]);
    expect(result.stdout).toContain("Sandbox check: 0 failed, 1 to do");
  });

  test("should remind to set the git identity, one line per missing key", () => {
    const sandbox = makeSandbox();
    sandbox.setGlobal("--unset", "user.name");
    sandbox.setGlobal("--unset", "user.email");
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "TODO")).toEqual([
      'TODO git user.name is not set: git config --global user.name "<name>"',
      'TODO git user.email is not set: git config --global user.email "<email>"',
    ]);
  });

  test("should remind to sign in to Claude Code when its config folder holds no credentials", () => {
    const sandbox = makeSandbox();
    rmSync(join(sandbox.signIns, "claude", ".credentials.json"));
    const result = check(sandbox);
    expect(result.status).toBe(0);
    expect(reported(result, "TODO")).toEqual(["TODO Claude Code is not signed in: run claude, then /login"]);
  });

  test("should still fail, and count both, when a check fails and a sign-in is missing", () => {
    const sandbox = makeSandbox();
    writeTool(sandbox.bin, "gh", ["exit 1"]);
    writeTool(sandbox.bin, "ssh-add", ['echo "256 SHA256:abc owner@mac (ED25519)"', "exit 0"]);
    const result = check(sandbox);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Sandbox check: 1 failed, 1 to do");
  });
});
