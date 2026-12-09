import { describe, expect, test } from "vitest";

import { check } from "../../.claude/hooks/rules.mjs";

const bash = (command: string) => check("Bash", { command });

describe("agent guard blocks", () => {
  test.each([
    "rm -rf node_modules",
    "rm -fr dist",
    "rm -r -f dist",
    "rm --recursive --force dist",
    "cd x && rm -Rf y",
    "rm -r build -f",
    "rm build -rf",
    "git push --force",
    "git push -f origin main",
    "git push --force-with-lease",
    "git push origin +main",
    "git reset --hard HEAD~1",
    "git clean -fd",
    "git branch -D old",
    "git -C . push --force",
    "git -C . reset --hard",
    "git --no-pager clean -fd",
    "git -c core.pager=cat branch -D old",
  ])("destructive: %s", (command) => {
    expect(bash(command)).toMatch(/destructive/);
  });

  test.each([
    "git commit --no-verify -m x",
    "git commit -n -m x",
    "git commit -anm x",
    "git -C . commit -n -m x",
    "git push --no-verify",
    "LEFTHOOK=0 git commit -m x",
    "git config core.hooksPath /dev/null",
    "pnpm exec lefthook uninstall",
    "rm .git/hooks/pre-commit",
    "echo exit 0 > .git/hooks/pre-commit",
    "sed -i '' 's/gitleaks/true/' lefthook.yml",
    "cp /tmp/x .claude/settings.json",
    `echo x > ".git/hooks/pre-commit"`,
    `git config "core.hooksPath" /dev/null`,
    "echo x > lefthook-local.yml",
    "cp /tmp/x .gitleaksignore",
  ])("skipping git hooks: %s", (command) => {
    expect(bash(command)).toMatch(/git hooks/);
  });

  test.each([
    "gh pr merge 12 --merge",
    "gh pr merge --squash --auto",
    "cd x && gh pr merge",
    "gh api -X PUT repos/o/r/pulls/12/merge",
    "git push origin main",
    "git push origin HEAD:main",
    "git push -u origin feature:main",
    "git -C . push origin main",
    'git push origin "main"',
    "git push origin feature:'main'",
    "git push origin HEAD:refs/heads/main",
    "git push --all origin",
    "git push origin HEAD:heads/main",
    "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
    "gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc",
    "gh -R o/r pr merge 5",
    "gh --repo o/r pr merge 5",
    "gh pr -R o/r merge 5",
    "gh --repo=o/r pr merge 5",
    `git commit -m "don't" && gh pr merge 5 && echo "it's ok"`,
    String.raw`echo \"\'\" \' ; gh pr merge 1 ; echo \'`,
    'bash -c "gh pr merge 12 --merge"',
    'echo "$(gh pr merge 12 --merge)"',
    'out="$(gh pr merge 12 --squash)"',
    "git push \\\n  origin main",
    "git push origin \\\n  main",
    "gh api \\\n  -X PUT repos/o/r/pulls/1/merge",
    "gh api -X POST repos/o/r/merges -f base=main -f head=x",
    "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
    // What the merge gate runs once its conditions hold (.claude/skills/review-round/merge-gate.mjs): typed by the
    // agent, it stays blocked.
    "gh pr merge 5 --merge --match-head-commit 14b7467e192b2f4843bf83210de693835cff3a14",
    // Naming the gate, or running it first, does not make a direct merge one of its own: on the same line, on the
    // next one, or through the API.
    "node .claude/skills/review-round/merge-gate.mjs . 5 || gh pr merge 5 --merge",
    "node .claude/skills/review-round/merge-gate.mjs . 5\ngh pr merge 5 --merge",
    "node .claude/skills/review-round/merge-gate.mjs . 5 && gh api -X PUT repos/o/r/pulls/5/merge",
    "gh pr merge 5 --merge # as merge-gate.mjs would",
    "MERGE_GATE=merge-gate.mjs gh pr merge 5 --merge",
  ])("merging or pushing to main: %s", (command) => {
    // The reason says the one way the agent merges, who merges otherwise, and who pushes to main (CLAUDE.md §2.1).
    expect(bash(command)).toMatch(
      /^Blocked: the agent merges a pull request only by running the merge gate.*never in any other way.*the owner merges\. Only the owner pushes to main/,
    );
  });

  test.each([
    "gh issue edit 6 --add-label ready",
    "gh issue edit 6 --remove-label needs-review --add-label ready",
    'gh issue edit 6 --add-label "ready"',
    "gh issue edit 6 --add-label=ready",
    "gh issue edit 6 --add-label bug,ready",
    "gh api repos/o/r/issues/6/labels -f 'labels[]=ready'",
    'gh issue edit 6 --add-label "bug, ready"',
    "gh issue edit 6 --add-label Ready",
    "gh issue create --title x --label ready",
    "gh issue create -t x -l ready",
    "gh issue create --title x --label=bug,ready",
    "gh issue edit 5 \\\n  --add-label ready",
    "gh issue --repo o/r edit 5 --add-label ready",
    "gh -R o/r issue edit 5 --add-label ready",
  ])("adding the ready label: %s", (command) => {
    expect(bash(command)).toMatch(/owner approves/);
  });

  test.each(["cat .env", "less .env.local", "grep KEY apps/api/.env", "cp .env.production /tmp/x", "source ./.env"])(
    ".env in a command: %s",
    (command) => {
      expect(bash(command)).toMatch(/\.env files/);
    },
  );

  test.each([
    ["Read", { file_path: "/repo/.env" }],
    ["Read", { file_path: "/repo/apps/api/.env.local" }],
    ["Edit", { file_path: "/repo/.env" }],
    ["Write", { file_path: "/repo/.env.production" }],
    ["Grep", { pattern: "KEY", path: "/repo/.env" }],
    ["Grep", { pattern: "KEY", glob: ".env*" }],
    ["Glob", { pattern: "**/.env.*" }],
  ])(".env in a file tool: %s %o", (tool, input) => {
    expect(check(tool, input)).toMatch(/\.env files/);
  });

  test.each([
    ["Write", { file_path: "/repo/.git/hooks/pre-commit" }],
    ["Edit", { file_path: "/repo/lefthook.yml" }],
    ["Edit", { file_path: "/repo/.claude/settings.json" }],
    ["Write", { file_path: "/repo/.claude/settings.local.json" }],
    ["Write", { file_path: "/repo/lefthook-local.yml" }],
    ["Write", { file_path: "/repo/.lefthook.yaml" }],
    ["Write", { file_path: "/repo/.gitleaks.toml" }],
    ["Edit", { file_path: "/repo/.gitleaksignore" }],
  ])("writing hook files: %s %o", (tool, input) => {
    expect(check(tool, input)).toMatch(/hooks/);
  });

  test.each([
    ["Write", { file_path: "/repo/.devcontainer/devcontainer.json" }],
    ["Edit", { file_path: "/repo/.devcontainer/Dockerfile" }],
    ["MultiEdit", { file_path: ".devcontainer/devcontainer.json" }],
    ["Write", { file_path: "/repo/.devcontainer/agent/devcontainer.json" }],
    ["Write", { file_path: "/repo/.devcontainer.json" }],
    ["Edit", { file_path: "/repo/.git/config" }],
    ["Write", { file_path: "/repo/.git/config.worktree" }],
    ["Edit", { file_path: "/home/vscode/.gitconfig" }],
    ["Edit", { file_path: "~/.gitconfig" }],
    ["Write", { file_path: "/home/vscode/.config/git/config" }],
    ["Edit", { file_path: "/opt/homebrew/etc/gitconfig" }],
    // A linked worktree's .git is a file pointing to its git folder.
    ["Write", { file_path: "/repo/.git" }],
    // macOS file systems ignore case; paths are normalized first.
    ["Write", { file_path: "/repo/.DevContainer/devcontainer.json" }],
    ["Edit", { file_path: "~/.GitConfig" }],
    ["Edit", { file_path: "/repo/.claude/Settings.json" }],
    ["Edit", { file_path: "/repo/.git/./config" }],
    ["Edit", { file_path: "/repo/.git//config" }],
    ["Edit", { file_path: "/repo/.git/x/../config" }],
    // A linked worktree's own config and its pointer files.
    ["Write", { file_path: "/repo/.git/worktrees/wt/config.worktree" }],
    ["Write", { file_path: "/repo/.git/worktrees/wt/commondir" }],
  ])("should block writing owner-only files with a file tool, in any case or path form: %s %o", (tool, input) => {
    expect(check(tool, input)).toMatch(/only by the owner/);
  });

  test.each([
    "sed -i 's/x/y/' .devcontainer/devcontainer.json",
    "echo '{}' > .devcontainer.json",
    "cp /tmp/x .devcontainer/Dockerfile",
    "mv /tmp/x .devcontainer/devcontainer.json",
    "tee .devcontainer/devcontainer.json < /tmp/x",
    "printf '[core]' >> .git/config",
    "cp /tmp/x ~/.gitconfig",
    "tee -a ~/.config/git/config < /tmp/x",
    "echo x > .git/worktrees/wt/commondir",
    // The folder as the target.
    "cp /tmp/x/devcontainer.json .devcontainer",
    "cp -R /tmp/dc/. .devcontainer",
    "rm -r .devcontainer",
    "cp /tmp/x/config .git/",
    "cp /tmp/x/config ~/.config/git/",
    // Other redirects and in-place edits; case-insensitive file systems.
    "printf '{}' >| .devcontainer.json",
    "printf x >& .git/config",
    "echo x >1/../.git/hooks/pre-commit",
    "sed -E -i 's/a/b/' ~/.gitconfig",
    "sed -Ei 's/a/b/' .git/config",
    "sed --in-place 's/a/b/' .devcontainer/devcontainer.json",
    "sed --in 's/a/b/' .git/config",
    "echo x > .GIT/CONFIG",
    // Other writers, and a cd into the folder, after which the write target is relative.
    "dd if=/tmp/x of=.git/config",
    "install -m 644 /tmp/x .devcontainer/devcontainer.json",
    "cd .git && echo x > config",
    "cd .devcontainer && echo x > Dockerfile",
    "pushd ~/.config/git && echo x > config",
    "cd .git/info && echo x > ../config",
    "pushd ~/.config && echo x > git/config",
    "cd .claude && echo x > settings.json",
    // zsh, the shell on a macOS host.
    "chdir .git && echo x > config",
    // The shell joins quoted parts of a path.
    "cp /tmp/x .gi''t/config",
    "cd .dev''container && echo x > Dockerfile",
  ])("should block writing owner-only files from Bash: %s", (command) => {
    expect(bash(command)).toMatch(/only by the owner/);
  });

  // The dev container points git and Claude Code at their config through GIT_CONFIG_GLOBAL and CLAUDE_CONFIG_DIR
  // (.devcontainer/devcontainer.json); without GIT_CONFIG_GLOBAL, git reads $XDG_CONFIG_HOME/git/config. The path in
  // the command then names no protected file.
  test.each([
    // GIT_CONFIG_GLOBAL is the global git config file itself.
    "echo x > $GIT_CONFIG_GLOBAL",
    "printf '[core]' >> ${GIT_CONFIG_GLOBAL}",
    "tee -a $GIT_CONFIG_GLOBAL < /tmp/x",
    "sed -i 's/a/b/' ${GIT_CONFIG_GLOBAL}",
    "cp /tmp/x $GIT_CONFIG_GLOBAL",
    `cp /tmp/x "$GIT_CONFIG_GLOBAL"`,
    // Its folder, through a parameter expansion or dirname.
    "cp /tmp/x ${GIT_CONFIG_GLOBAL%/*}/config",
    "cd ${GIT_CONFIG_GLOBAL%/*} && echo x > config",
    `cd "$(dirname "$GIT_CONFIG_GLOBAL")" && echo x > config`,
    // CLAUDE_CONFIG_DIR is the folder of the user's Claude Code settings, which can register hooks.
    "echo '{}' > $CLAUDE_CONFIG_DIR/settings.json",
    "printf '{}' >> ${CLAUDE_CONFIG_DIR}/settings.json",
    "tee ${CLAUDE_CONFIG_DIR}/settings.local.json < /tmp/x",
    "sed -i 's/a/b/' $CLAUDE_CONFIG_DIR/settings.json",
    "cp /tmp/x $CLAUDE_CONFIG_DIR/settings.json",
    `cp /tmp/x "\${CLAUDE_CONFIG_DIR}/settings.json"`,
    "cd $CLAUDE_CONFIG_DIR && echo '{}' > settings.json",
    "pushd ${CLAUDE_CONFIG_DIR} && echo '{}' > settings.json",
    // XDG_CONFIG_HOME holds git/config, which git reads as a global config file when GIT_CONFIG_GLOBAL is not set.
    "echo x > $XDG_CONFIG_HOME/git/config",
    "printf '[core]' >> ${XDG_CONFIG_HOME}/git/config",
    "tee -a $XDG_CONFIG_HOME/git/config < /tmp/x",
    "sed -i 's/a/b/' ${XDG_CONFIG_HOME}/git/config",
    "cp /tmp/x $XDG_CONFIG_HOME/git/",
    "cd $XDG_CONFIG_HOME && echo x > git/config",
    "cd ${XDG_CONFIG_HOME}/git && echo x > config",
    // The variable read without `$`, and its name joined from quoted parts.
    `echo x > "$(printenv GIT_CONFIG_GLOBAL)"`,
    `cd "$(printenv CLAUDE_CONFIG_DIR)" && echo '{}' > settings.json`,
    "echo x > $GIT_CONFIG_GLOBA''L",
  ])("should block writing owner-only files named through a variable from Bash: %s", (command) => {
    expect(bash(command)).toMatch(/only by the owner/);
  });

  test.each([
    "git config core.hookspath /dev/null",
    "git config CORE.HOOKSPATH /dev/null",
    // An include or another global or system config file.
    "git config include.path /tmp/x",
    "git config --global include.path /tmp/x",
    "git config INCLUDE.PATH /tmp/x",
    "git config 'includeIf.gitdir:/workspaces/.path' /tmp/x",
    `git config "includeIf.gitdir:**/muse[ -]space-lab/.path" /tmp/x`,
    "GIT_CONFIG_GLOBAL=/tmp/x git commit -m x",
    "GIT_CONFIG_GLOBAL+=/tmp/x git commit -m x",
    "export GIT_CONFIG_SYSTEM=/tmp/x",
    "XDG_CONFIG_HOME=/tmp/x git commit -m x",
    "LEFTHOOK+=0 git commit -m x",
    // Renaming a section, or the config editor; git accepts a unique prefix of a long option.
    "git config rename-section x core",
    "git config --rename-section x include",
    "git config --rename-s x core",
    "git -c core.editor='cp /tmp/x' config edit",
    "GIT_EDITOR='cp /tmp/x' git config --ed",
    "git config --global -e",
    "git config -ze",
    "git config --edit",
    // The shell joins quoted and escaped parts into one word.
    "git config --add core.hooks''Path /dev/null",
    `git config core.hooks""Path /dev/null`,
    String.raw`git config core.hooks\Path /dev/null`,
    "git config include''.path /tmp/x",
    // The raw command is checked too: with the quotes removed, `-SLEFTHOOK=0` has no word boundary; `env -S` splits its
    // value into a variable and a command.
    "env -S'LEFTHOOK=0' git commit -m x",
    "env -S'GIT_CONFIG_GLOBAL=/tmp/x' git commit -m x",
  ])("should block setting core.hooksPath from Bash, also without naming it: %s", (command) => {
    expect(bash(command)).toMatch(/changing git hooks/);
  });
});

describe("agent guard allows", () => {
  test.each([
    "rm -r packages/tmp",
    "rm -f notes.txt",
    "git push -u origin 001-boundary-rules",
    "git reset --soft HEAD~1",
    "git -C . status",
    "git --no-pager log --oneline -5",
    "git push origin x && rm -f a",
    "git push -q; gh api repos/x -f body=y",
    "git commit -m x && pnpm foo -n",
    "rm -r build; ls -f",
    "git branch -d merged",
    "git commit -m 'fix -n handling'",
    "cat .env.example",
    "cat .envrc",
    "grep -rn dotenv src",
    "pnpm lint",
    "ls .git/hooks",
    "gh pr ready 12",
    "gh pr view 12 --json mergeable",
    "gh -R o/r pr view 12 --json mergedAt",
    "gh -R o/r pr list --search merge",
    "gh pr edit 12 --add-label claude-review",
    "gh issue edit 6 --add-label needs-review",
    "gh issue edit 6 --remove-label ready",
    "git push -u origin 002-story-schema",
    "git push origin main-docs",
    "git switch main && git pull",
    "git merge main",
    'git push origin "main-docs"',
    "git commit -m 'T001: block gh pr merge in the guard'",
    "gh issue create --title x --label needs-review",
    "gh issue list -l ready",
    "ls -l ready.txt",
    "git push -u origin 002-x\ngit switch main",
    // The merge gate (CLAUDE.md §2.1): the guard reads the commands the agent types, and the gate starts its merge
    // as a child process, which is not a tool call. Its conditions are tested in merge-gate.test.mjs.
    "node /workspaces/muse-space-lab/.claude/skills/review-round/merge-gate.mjs /workspaces/muse-space-lab 52 --merge",
    // The guard code is reviewed in the PR like any code; only hook registration and config are owner-only.
    "echo '' > .claude/hooks/rules.mjs",
  ])("%s", (command) => {
    expect(bash(command)).toBeNull();
  });

  test.each([
    ["Read", { file_path: "/repo/.env.example" }],
    ["Read", { file_path: "/repo/src/environment.ts" }],
    ["Grep", { pattern: "\\.env", path: "/repo/src" }],
    ["Glob", { pattern: "**/*.ts" }],
    ["Read", { file_path: "/repo/lefthook.yml" }],
    ["Read", { file_path: "/repo/.claude/hooks/rules.mjs" }],
    ["Edit", { file_path: "/repo/tests/hooks/guard.test.ts" }],
    ["MultiEdit", { file_path: "/repo/.claude/hooks/rules.mjs" }],
    ["Write", { file_path: "/repo/.claude/hooks/format.mjs" }],
  ])("%s %o", (tool, input) => {
    expect(check(tool, input)).toBeNull();
  });

  test.each([
    ["Read", { file_path: "/repo/.devcontainer/devcontainer.json" }],
    ["Read", { file_path: "/repo/.git/config" }],
    ["Write", { file_path: "/repo/docs/devcontainer.md" }],
    ["Write", { file_path: "/repo/src/gitconfig-parser.ts" }],
    ["Write", { file_path: "/repo/src/git/config.ts" }],
    ["Write", { file_path: "/repo/src/git/config/index.ts" }],
    ["Write", { file_path: "/repo/.gitignore" }],
    ["Write", { file_path: "/repo/.github/workflows/ci.yml" }],
    ["Write", { file_path: "/repo/.devcontainer/../docs/x.md" }],
  ])("should allow reading the dev container and git config, and writing similar names: %s %o", (tool, input) => {
    expect(check(tool, input)).toBeNull();
  });

  test.each([
    "cat .devcontainer/devcontainer.json",
    "cat .git/config",
    "sed -n '1,5p' .git/config",
    "git config user.name x",
    "git config --global --add safe.directory /workspaces/muse-space-lab",
    "git config --get remote.origin.url",
    "git config --get-regexp alias",
    `git config --global core.editor "code --wait"`,
    "printenv GIT_CONFIG_GLOBAL",
    "echo x >> .gitignore",
    "cp -r /tmp/mirror.git /tmp/backup",
    // `2>&1` copies a stream and writes no file.
    "cat 2>&1 .git/config",
    // A redirect on one line does not reach a path on the next one.
    "git status --short 2>/dev/null\ncat .git/config",
    // `dd` inside `add`, a cd into a similar folder; `install`, a cd and joined quotes end at `&&`.
    "git add .devcontainer/devcontainer.json",
    "cd .github/workflows && ls",
    "pnpm install && cat .devcontainer/devcontainer.json",
    "cd /repo && cat .git/config",
    `echo "it's" > /tmp/x && cat .git/config`,
    // `cd` that is not a command.
    "git log -1 --format=%cd -- .claude/settings.json",
  ])(
    "should allow reading the dev container and git config, other git config keys and similar names: %s",
    (command) => {
      expect(bash(command)).toBeNull();
    },
  );

  test.each([
    "cat $GIT_CONFIG_GLOBAL",
    "cat ${CLAUDE_CONFIG_DIR}/settings.json",
    "ls -la $XDG_CONFIG_HOME/git",
    "echo $CLAUDE_CONFIG_DIR",
    // A redirect before the variable writes somewhere else.
    "cat $GIT_CONFIG_GLOBAL 2>/dev/null",
    "cat ${CLAUDE_CONFIG_DIR}/settings.json > /tmp/settings-copy.json",
    // A write on the next command, or a longer variable name.
    "cat $GIT_CONFIG_GLOBAL; echo x > /tmp/y",
    "echo x > $GIT_CONFIG_GLOBAL_BACKUP",
    // The name as text before the redirect.
    "printenv GIT_CONFIG_GLOBAL > /tmp/git-config-path.txt",
    // git writes its own config, and the guard checks the keys (core.hooksPath, include.path) instead of the file.
    "git config --global user.name x",
  ])("should allow reading the files a variable names, and writing elsewhere: %s", (command) => {
    expect(bash(command)).toBeNull();
  });

  // Worktrees live in .claude/worktrees/, and the cd rule covers all of .claude.
  // ponytail: the `-C` form can still reach an owner-only file by a relative path (`pnpm -C .claude exec tee
  // settings.json`); the guard does not catch that, with or without worktrees.
  test.each([
    "cd .claude/worktrees/003-story-clock && pnpm test",
    "cd .claude/worktrees/003-story-clock && echo x > ../../settings.json",
  ])("should block a cd into a worktree: %s", (command) => {
    expect(bash(command)).toMatch(/only by the owner/);
  });

  test.each([
    "pnpm -C .claude/worktrees/003-story-clock test",
    "git -C .claude/worktrees/003-story-clock commit -F /tmp/msg.txt",
    "git worktree add .claude/worktrees/003-story-clock -b 003-story-clock",
  ])("should allow working in a worktree without a cd: %s", (command) => {
    expect(bash(command)).toBeNull();
  });
});
