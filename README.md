# MuseSpace

Online art exhibitions where each artwork tells its story in a cinematic way. Product and architecture: [`docs/`](docs/); rules for AI agents: [`CLAUDE.md`](CLAUDE.md).

## Setup

Requires the Node.js version in `.nvmrc` (or newer), Corepack (ships with Node.js) and [gitleaks](https://github.com/gitleaks/gitleaks).

The AI-agent workflow (`CLAUDE.md`) runs in the dev container (see [Sandbox](#sandbox-dev-container)) and also needs:

- [Claude Code](https://claude.com/claude-code): it runs the agent hooks in `.claude/settings.json` and the workflow skills in `.claude/skills/`. Other agents only read `CLAUDE.md` and the skill files as plain instructions; the hooks do not run for them.
- [jq](https://jqlang.org/): the agent guards `.claude/hooks/guard-bash.sh` and `guard-files.sh` read their input with it, and block every call when it is missing. The dev container's image has it.
- [GitHub CLI](https://cli.github.com/) (`gh`). The agent uses it in the container, signed in with the repo-scoped token. On the host, `gh` is for the owner's own actions only.
- For the Claude review on pull requests: the Claude GitHub App installed on the repository and the repository secret `CLAUDE_CODE_OAUTH_TOKEN`.

```sh
brew install gitleaks   # once per machine; the pre-commit hook needs it
corepack enable         # once per machine; provides the pnpm version pinned in package.json
pnpm install            # also installs the git hooks (lefthook.yml)
```

## Sandbox (dev container)

AI agents work in the dev container (`.devcontainer/`). It has the same Node.js and pnpm as CI, because it reads them from `.nvmrc` and `package.json` (`packageManager`). It also has gitleaks for the git hooks, a Docker of its own for the local Supabase (Docker-in-Docker), and no host folder, `.env` file or credential. Because that Docker needs a privileged container, the last two hold only as far as step 1 and the paragraph after the steps say. The sign-ins made in the container live in a Docker volume of their own, so a rebuild keeps them.

1. **Turn off forwarding (once per machine).** Install Docker and the VS Code extension Dev Containers. In the VS Code user settings on the host, turn off what the extension forwards into containers by default (`.gitconfig`, the git credential helper, Docker credentials):

   ```jsonc
   "dev.containers.copyGitConfig": false,
   "dev.containers.gitCredentialHelperConfigLocation": "none",
   "dev.containers.dockerCredentialHelper": false
   ```

   The extension also forwards the host's SSH agent, with every key in it: GitHub keys and server keys alike. A host in `~/.ssh/config` with `AddKeysToAgent yes` loads its key back into the agent on every connection from the host. So keep the agent empty for every host: drop `AddKeysToAgent yes`, or set `IdentityAgent none` under `Host *` (the key files and the Keychain passphrase still work). Then run `ssh-add -D` once.

   The extension also forwards the host's gpg agent when gpg is installed on the host, and it has no setting to turn this off (checked in version 0.488.0). A secret key in the host's gpg home can then sign in the container. The check of step 3 fails with "the gpg agent holds a key" while this is so: move the key to a gpg home of its own (`GNUPGHOME`) that VS Code does not use, or export a backup and remove it from the host.

   VS Code's own GitHub sign-in could also answer git in the container. `.devcontainer/devcontainer.json` turns this off for the container (`git.terminalAuthentication` and `github.gitAuthentication` set to false).

   The container runs privileged, for its own Docker. Whoever is in it can therefore become root in the virtual machine Docker Desktop runs containers in: every container, image and volume of that Docker Desktop, and every host folder it shares. This narrows it, without closing it:
   - In Docker Desktop, under Settings → Resources → File sharing, remove every shared host folder. The repo lives in a volume (step 2), so the container needs none.
   - Keep no other container, image or volume that holds a secret in the same Docker Desktop (another project's dev container with its sign-ins, for one), or run this sandbox in a Docker VM of its own.
   - Where Docker Desktop offers "Expose daemon on tcp://localhost:2375 without TLS" (Settings → General), leave it off: the container could reach the host's Docker through it, and the check of step 3 does not see that.
2. **Clone into a volume.** Open [Clone in a dev container](https://vscode.dev/redirect?url=vscode://ms-vscode-remote.remote-containers/cloneInVolume?url=https://github.com/st-vietnguyen/muse-space-lab), or run "Dev Containers: Clone Repository in Container Volume…" with `https://github.com/st-vietnguyen/muse-space-lab`. The repo then lives in a Docker volume, not in a host folder.
   - The setup installs Node.js and runs `pnpm install`.
   - It fails when the git hooks could not be installed. If git reports "dubious ownership", run `git config --global --add safe.directory "$PWD"` and then `pnpm install`.
3. **Read the sandbox check.** Every time VS Code attaches to the container, `.devcontainer/check-sandbox.sh` checks that nothing came in from the host: a git credential helper that is not gh's, a `~/.gitconfig` copied from the host, a key in the SSH agent or the gpg agent, an askpass variable, a Docker config file, a gpg secret key, git hooks that do not run, a Docker that is not the container's own. For the last it fails on `DOCKER_HOST`, `DOCKER_CONTEXT` and a Docker socket mounted in at `/var/run/docker.sock`, and checks that the Docker on that socket gives the container's host name. It asks only that socket: the host's socket mounted under another path passes, and so does one passed on to that socket in a container that shares the host's name; both take an edit to `.devcontainer/` (below the steps). The check shows what came in from the host; it cannot vouch for a container an agent has changed, because it runs the tools it finds first on the `PATH`.
   - Each problem is a `FAIL` line, and VS Code reports that `postAttachCommand` failed. Most come from a setting of step 1. Fix it, reopen the container and read the check again, or run `bash .devcontainer/check-sandbox.sh` in the container terminal: VS Code's askpass variables exist only there. The container's Docker starts with the container and may not answer yet when VS Code attaches; then run the check again a few seconds later.
   - A `TODO` line names a sign-in that is still missing (steps 4 and 5) and the command for it.
   - The last line counts both. The agent runs the same check at the start of every session (CLAUDE.md §6).
   - Give Docker Desktop at least 4 CPUs (Settings → Resources). With fewer, only one lead session runs at a time (`.claude/process/feature-lane.md`), and its browser tests run on one worker.
   - Keep the host awake while a lead session runs: the container stops when the host sleeps, and the session's agents with it.
4. **Sign in to GitHub with a repo-scoped token (once).** Create a fine-grained personal access token for this repository only.
   - Read and write: Contents, Issues, Pull requests.
   - Read: Actions, Commit statuses.
   - Nothing else. Without Workflows, changes to `.github/workflows/` are pushed by the owner.
   - Expiry: 90 days or less. Revoke the token when you delete the volumes (below).

   gh stores the token as plain text in the sign-ins volume, which is why the agent may never print it (CLAUDE.md §6). In the container, run `gh auth login` (paste the token), `gh auth setup-git`, and `git config --global user.name` / `user.email`.
5. **Sign in to Claude Code (once)** in the container.

**Rebuild and clean up.** gh's sign-in, the global git config and Claude Code's sign-in and settings live in the Docker volume `musespace-sign-ins-<id>`, mounted at `~/.sign-ins` (`GH_CONFIG_DIR`, `GIT_CONFIG_GLOBAL` and `CLAUDE_CONFIG_DIR` in `.devcontainer/devcontainer.json`). "Dev Containers: Rebuild Container" keeps them, and the check of step 3 then shows no `TODO`. So the token lives as long as that volume, not only as long as the container. A rebuild is no reset either: what was written into that volume (git aliases and commands in the git config, gh aliases, Claude Code's user settings, `CLAUDE.md` and agents) stays, and the check of step 3 looks at only a few of these. The container's own Docker keeps its images and containers in the volume `dind-var-lib-docker-<id>`, which a rebuild keeps too; an agent can pull, build or re-tag the images there without root (see below the steps), and the local Supabase runs whatever those tags hold. After agent work, look at `git config --global --list`, `gh alias list`, `$CLAUDE_CONFIG_DIR/settings.json` and `docker image ls --digests` (an image built or re-tagged in the container shows no digest); to start clean, remove both volumes, `musespace-sign-ins-<id>` and `dind-var-lib-docker-<id>`, and sign in again. When you stop using the sandbox, sign out of Claude Code (`/logout`), remove the three volumes, the repo's, `musespace-sign-ins-<id>` and `dind-var-lib-docker-<id>`, and revoke the token on GitHub. Remove volumes on the host with the container stopped (`docker volume ls`, then `docker volume rm`): in the container, `docker` reaches only the container's own Docker.

Only the owner edits `.devcontainer/` and `.devcontainer.json`. The agent guard blocks the usual ways, but it only matches command text. `initializeCommand` runs on the host at every start, `mounts` bring host files in, and `privileged` or a mounted Docker socket hand out more of the host. Docker-in-Docker (the owner's decision of 2026-12-08) already runs the container privileged, and the user `vscode` is in the group `docker`: an agent can start a privileged container of its own and become root in the container and in Docker Desktop's virtual machine (step 1). Root in the container can get around the pre-commit hook and gitleaks there, so the secret scan in CI is what still holds; root in the virtual machine can change the volumes and images the next rebuild uses, which the checks below do not show. So before reopening or rebuilding the container after agent work, check what changed: `git status --short -- .devcontainer .devcontainer.json`, `git diff HEAD -- .devcontainer .devcontainer.json`, and `git log -p origin/main.. -- .devcontainer .devcontainer.json`.

## Checks

Run from the repo root; they cover every package under `packages/` and `apps/`. CI runs the first five on every push, together with the integration tests, the tests of the shell guards, a dependency audit and three security scans: secrets in the whole history (gitleaks), static analysis (Semgrep) and packages with known vulnerabilities that the commit adds against `main` (Dependency Review).

```sh
pnpm lint        # formatting (Prettier), common mistakes (ESLint) and architecture boundaries (.dependency-cruiser.mjs)
pnpm typecheck   # strict TypeScript
pnpm test        # unit tests
pnpm build       # production build of the web app
pnpm test:e2e    # browser tests in tests/e2e/ (Playwright, Chromium)
pnpm format      # fix formatting
pnpm lint:fix    # apply ESLint autofixes (import and export order), then fix formatting
```

To start the web app, run `pnpm -C apps/web dev`; the sample exhibition is at `/e/sample-exhibition`, which opens in its 3D room after the intro and lists the artworks under "Grid view" (the grid alone where the browser cannot draw 3D), and the same story with its narration and transcript at `/e/sample-narrated`. Started this way, the creator pages (`/sign-in`, `/studio`) only say that sign-in is not available; to sign in, start it with `pnpm web:dev` (see [Creator sign-in](#creator-sign-in)). `pnpm test:e2e` builds the app and serves it on port 4173 by itself.

`tests/e2e/visit.spec.ts` walks through one whole visit of the sample in a single test (HLD §13.3, workflows 7 to 11): the intro, a story started in the 3D room and closed back into it, the grid view with a story played to its end, and the page's Reduced Motion back in the room, with every request of the visit a GET to the page's own site. Each step has its own detailed tests in the other `visit-*.spec.ts` and `story-*.spec.ts` files, which tell more when the scenario fails. Run it alone with `pnpm test:e2e tests/e2e/visit.spec.ts`.

The timing check (spec 005, FR-023 to FR-027, FR-031) measures whether the narration stays in step with the story clock in a real browser. Serve the built app so that a browser on the host reaches it from the dev container: `pnpm -C apps/web build`, then `pnpm -C apps/web preview --host 0.0.0.0 --port 4174`, and open `http://localhost:4174/timing-check` in the browser to measure (plain `preview` listens on the IPv6 loopback only, and on port 4173, which `pnpm test:e2e` needs free). Keep the tab in front and use "Start". The main run takes about 25 seconds and fills the rows start, in step, pause, seek and close; if the browser refuses to start the narration by itself, the start row fails as "refused" and "Continue" runs the rest. For the stall row, slow the connection first: in Chrome and Edge with the developer tools' network throttling (a custom profile below the file's 64 kbit/s), in Firefox with the developer tools' throttling preset "GPRS" (50 kbit/s; Firefox offers presets only), in Safari with macOS's Network Link Conditioner (Xcode's Additional Tools). Then use "Measure a stall", let the narration wait for data at least once and play again, and use "End"; "Skip" leaves the row "not measured". Copy the text box only after the stall step has ended ("End" or "Skip"): it holds the browser's description and every row with its value, limit and verdict, and ends with the record of the run, which shows what the narration and the clock did at the start, during the pause, at the resume and at each seek.

`pnpm test:e2e` downloads the Chromium of the installed Playwright version on its first run. The system libraries Chromium needs are part of the dev container image (`.devcontainer/Dockerfile`); on another Linux machine, `pnpm exec playwright install-deps chromium` installs them.

Git hooks run before code leaves your machine: `pre-commit` scans staged files for secrets (gitleaks, which ignores `gitleaks:allow` comments and any config passed in through the environment), formats, lints and checks boundaries; `pre-push` runs the type check and the unit tests. Do not skip them (`--no-verify`): a secret that reaches GitHub must be treated as leaked and rotated. Partial staging (`git add -p`) is safe: Lefthook hides unstaged changes while Prettier fixes and re-stages files (checked with Lefthook 2.2.2).

AI agents (Claude Code) also run the hooks in `.claude/settings.json`: destructive commands, skipping git hooks, editing the hook files, git config files and the dev container config (listed in `.claude/hooks/rules.mjs`; the scripts in `.claude/hooks/` are reviewed in PRs like other code), merging PRs by a command of the agent's own, pushing to `main`, adding the `ready` label and reading `.env` files are blocked, and every file the agent writes is formatted and linted. The guard fails closed: if it errors, the call is blocked. Two shell guards of the Level 5 standard run next to it, `.claude/hooks/guard-bash.sh` (Bash: also `find -delete`, `git checkout .`, `git restore .`, dropping stashes, pruning history, writing git config) and `guard-files.sh` (Read and Grep: `.env` files); `bash .claude/hooks/test-guards.sh` tests both. The `permissions` in the same file deny reading other secrets (SSH and cloud keys, `*.pem`, gh's token and Claude Code's credentials, at their default paths and under `~/.sign-ins/` in the dev container), printing the environment, `gh auth`, `git credential`, `sudo`, `gh pr merge` and editing `.claude/settings.local.json` or git's own config and hooks; they ask the user first before an edit to `.claude/hooks/`, `.mcp.json` or `.github/`, and before `gh release`, `gh secret`, `gh variable`, `gh repo delete`, a publish, `ssh`, `scp` and `sftp` (their ask rules for `.claude/settings.json` and `lefthook.yml` never fire, because the Node guard blocks those edits outright). `disableAllHooks: false` and `disableBypassPermissionsMode` keep a user setting or `--dangerously-skip-permissions` from turning them off. These guards match command text, so they are a safety net, not a security boundary; the `package.json` scripts (e.g. `prepare`) are not protected because agents edit that file routinely. Git hooks and CI remain the gates. The lead agent of the feature lane merges a clean PR labelled `feature` or `bug` only by running the merge gate, `.claude/skills/review-round/merge-gate.mjs` (CLAUDE.md §2.1 step 6); every other PR, and everything labelled `needs-owner`, is merged by the owner. The gate, like the guard, catches mistakes; it is not a security boundary.

## Local Supabase

The database, Auth and Storage run locally with the Supabase CLI (a dev dependency in `package.json`), in the dev container's own Docker (HLD §9.6). Local and CI share `supabase/config.toml`: the CI job `integration` (`.github/workflows/ci.yml`) starts the local Supabase from it the same way and then runs the root's script `test:integration`.

```sh
pnpm exec supabase start              # the first start pulls about 5 GB of images (about 10 minutes); later ones take seconds
pnpm exec supabase status -o env      # the local URLs and keys, for a script or a test
pnpm exec supabase stop               # keeps the data; --no-backup deletes it
```

The local keys are public demo values, the same on every machine. Tests and scripts read them from `supabase status -o env` when they run, never from a `.env` file. `supabase/config.toml` turns off what the MVP does not use (Realtime, Edge Functions, the log analytics) and the CLI's own migrations and seed: migrations come from Drizzle Kit (HLD §9.1), demo data from `pnpm seed` (HLD §9.6). The images and the data stay in the container's Docker storage volume (see "Rebuild and clean up" above).

**After a change to `supabase/config.toml`**, restart the local Supabase: it reads the file only when it starts. Run `pnpm exec supabase stop`, then `pnpm exec supabase start`, from the checkout whose file you want. Every checkout of the repo, a worktree included, shares the same containers (one `project_id` in the file), so the file of the last start holds for all of them.

The local services have fixed keys, the same for everyone, and Studio has no sign-in, so whoever reaches their ports has the local database and Storage. VS Code therefore does not forward ports 54320–54329 to the host by itself (`portsAttributes` in `.devcontainer/devcontainer.json`); to open Studio in the host's browser, forward port 54323 by hand in the Ports view, and remove it when you are done.

The Supabase CLI sends usage data to Supabase unless `DO_NOT_TRACK` is `1`, and looks for a newer version of itself unless `SUPABASE_NO_UPDATE_NOTIFIER` is set; the dev container (`containerEnv`) and the CI job `integration` set both. On another machine, set them yourself, or run `pnpm exec supabase telemetry disable` once.

## API and database

The API (`apps/api`) keeps its database schema in Drizzle change files (`apps/api/drizzle/`). From a fresh checkout, with Docker running:

```sh
pnpm exec supabase start              # the local Supabase, see above
pnpm db:migrate                       # applies the change files to the local database
pnpm api:dev                          # starts the API and restarts it when a file changes
curl http://127.0.0.1:3001/health     # answers 200 when the database answers, 503 when it does not
```

The API does not apply the change files itself. After pulling a commit that adds one to `apps/api/drizzle/`, run `pnpm db:migrate` again before `pnpm api:dev`; until then, the routes that use the new tables fail.

`db:migrate` and `api:dev` read the local database address from `supabase status` (`scripts/with-local-supabase.ts`), so they need no `.env` file (Drizzle Kit still reads an `apps/api/.env` file if one exists: the address from `supabase status` wins over a `DATABASE_URL` in it, but its other variables are added to the process). The API listens on `127.0.0.1`, port 3001 by default; `HOST` and `PORT` change it (`apps/api/src/settings.ts`). Two more settings concern sign-in, both in the same file:

- `SUPABASE_URL` (required): the sign-in service, whose public keys check the creators' tokens. `api:dev` takes the local one from `supabase status`, like the database address.
- `WEB_ORIGIN`: the one origin whose pages may read the API's answers in a browser. Its default is the address the web app's development server opens; a page opened at another origin (`127.0.0.1` for `localhost`, or another port) gets no answer from the API. To allow it, set the variable when starting the API, e.g. `WEB_ORIGIN=<origin> pnpm api:dev`.

Five more settings, all required, concern the images (spec 011), stored in Supabase Storage through its S3 API: `STORAGE_S3_URL`, `STORAGE_S3_REGION`, `STORAGE_S3_ACCESS_KEY_ID` and `STORAGE_S3_SECRET_ACCESS_KEY` (the S3 address and keys, which stay on the server), and `MEDIA_PUBLIC_URL` (where pages read the copies in the public bucket). `api:dev` takes the local ones from `supabase status` (`--with-storage` of `scripts/with-local-supabase.ts`); no other script gets the S3 keys.

The images and audio use two buckets of `supabase/config.toml`, `media-original` (private) and `media-public`. `supabase start` creates them; a local Supabase started before they were added to the file, or before `media-original` took audio (spec 012), gets them with `pnpm exec supabase seed buckets` (the integration tests stop with that command when either is missing or `media-original` does not take audio).

A missing or refused setting stops the API with the line `Setting <name>: missing` or `Setting <name>: invalid`, never its value.

**A change file.** Edit the table definitions in `apps/api/src/database/schema.ts`, then `pnpm db:generate` writes the SQL. For SQL that Drizzle cannot express, `pnpm db:generate --custom --name <short-name>` writes an empty file for you to fill in. Then run `pnpm format`, so the generated files pass `pnpm lint`. A change file that was applied is never edited: make a new one.

**Every new table turns row-level security on** (`.enableRLS()` in its Drizzle definition, with no policy). The browser never reaches the database directly (HLD §9.1); the first change file revokes the privileges of `anon` and `authenticated`, and row-level security is the second lock. The lockdown tests fail, naming the table, when a table lacks it.

**Integration tests.** `pnpm test:integration` applies the change files first, then runs `tests/integration/` against the local database. It needs the local Supabase running. `pnpm test` does not run them.

**A killed test run.** The lockdown tests create temporary tables, functions and roles whose names start with `lockdown_probe`, and drop them at the end. A run that is killed can leave some behind, and the next lockdown test then fails. Look for them, and drop them (the commands run against the local database only; add no `--remote`):

```sh
pnpm exec supabase db query --read-only "select 'table' as kind, schemaname || '.' || tablename as name from pg_tables where tablename like 'lockdown\_probe%' union all select 'function', p.oid::regprocedure::text from pg_proc p where p.proname like 'lockdown\_probe%' union all select 'role', rolname from pg_roles where rolname like 'lockdown\_probe%'"

pnpm exec supabase db query -f /dev/stdin <<'SQL'
do $$
declare item record;
begin
  for item in select p.oid::regprocedure::text as name from pg_proc p where p.proname like 'lockdown\_probe%' loop
    execute 'drop function ' || item.name;
  end loop;
  for item in select schemaname, tablename from pg_tables where tablename like 'lockdown\_probe%' loop
    execute format('drop table %I.%I', item.schemaname, item.tablename);
  end loop;
  for item in select rolname from pg_roles where rolname like 'lockdown\_probe%' loop
    execute format('revoke create on schema public from %I', item.rolname);
    execute format('drop role %I', item.rolname);
  end loop;
end $$;
SQL
```

**A server left running.** The integration test starts `apps/api/src/main.ts` in a process group of its own. If you interrupt `pnpm test:integration` (Ctrl-C), that server keeps its port and its database connections. Stop it with `pkill -f apps/api/src/main.ts`.

## Creator sign-in

Creators sign in on `/sign-in` with a 6-digit code sent to their email, and only an email on the invitation list gets in (spec 009). Locally, the emails never leave the machine: Mailpit, part of the local Supabase, keeps them.

```sh
pnpm exec supabase start                  # see "Local Supabase"
pnpm db:migrate                           # see "API and database"
pnpm invitations:local add <email>        # put your email on the local invitation list
pnpm api:dev                              # in one terminal
pnpm web:dev                              # in another; then open /sign-in at the address it prints
```

Type the email, then the code from the email "Your MuseSpace sign-in code" in Mailpit, and the website opens the creator area (`/studio`): the dashboard of your own exhibitions (spec 010). It lists them with their status, creates one at `/studio/new`, and opens each in its editor at `/studio/exhibitions/<id>`, which saves your changes on its own and offers to delete a draft or an unpublished exhibition. Mailpit's address is `MAILPIT_URL` in `pnpm exec supabase status -o env` (its port is set under `[local_smtp]` in `supabase/config.toml`); it shows every email the local sign-in service sends, whatever the address. An email that is not on the list gets a refusal message on `/sign-in` and stays signed out. A code works once, for the time set by `otp_expiry` in `supabase/config.toml`.

`pnpm web:dev` starts the web app with the local sign-in service's address and public key from `supabase status`, and with the API's default address (written in the script, in the root `package.json`). So it finds only an API started with the default `HOST` and `PORT`, as `pnpm api:dev` does. Opened with the address Vite prints, the page's origin is the API's default `WEB_ORIGIN` (see "API and database").

From the host's browser: VS Code does not forward the local Supabase's ports (see "Local Supabase"), and the page itself talks to the sign-in service. Forward by hand, in the Ports view, the port of the local Supabase's API (`[api]` in `supabase/config.toml`) and Mailpit's port, check there that the web app's and the API's ports are forwarded too, and remove the hand-made forwards when you are done.

**The invitation list.** The owner keeps it with one command; a change holds from the API's next request, with no restart and no change of code.

```sh
pnpm invitations:local add <email>        # the local database, from supabase status
pnpm invitations:local remove <email>
pnpm invitations:local list
pnpm invitations list                     # the database DATABASE_URL names, e.g. the demo's
```

An email is stored in lower case, without surrounding spaces. Adding an email that is on the list says it was already invited; removing one that is not says it was not invited; an argument that is not an email is refused (exit code 1). Once an email is removed, the API refuses that creator's next request.

`pnpm invitations` uses the `DATABASE_URL` of your shell. Set it without writing it into the shell history, and unset it afterwards:

```sh
read -rs DATABASE_URL && export DATABASE_URL   # paste the address; it is not shown
pnpm invitations list
unset DATABASE_URL
```

The command never prints the address: when it is missing, or the database cannot be reached, the message names the setting only.
