#!/usr/bin/env bash
# Checks that nothing came into the dev container from the host (README "Sandbox" step 3), and reminds of missing
# sign-ins. Run when VS Code attaches (postAttachCommand), from the repo root: what VS Code forwards (an SSH agent, a gpg
# agent, a credential helper) is there only from then on, and its askpass variables only in its terminals, where an
# agent runs this script at the start of a session. Exit 1 when a check fails. Prints names, keys and files, never a
# value: a credential helper can hold a token.
# Tests: tests/sandbox/check-sandbox.test.mjs
set -u
failed=0
todo=0
fail() { echo "FAIL $1"; failed=$((failed + 1)); }
remind() { echo "TODO $1"; todo=$((todo + 1)); }
# A key or file name as it may be printed: the user and password of a URL hidden, control characters as "?".
printable() { printf '%s' "$1" | sed -E 's#://[^/@]*@#://***@#g' | LC_ALL=C tr -c '[:print:]' '?'; }

# The dev container moves git's global config into the sign-ins volume, so a ~/.gitconfig next to it was copied in.
if [ -n "${GIT_CONFIG_GLOBAL:-}" ] && [ -e "$HOME/.gitconfig" ]; then
  fail "~/.gitconfig exists: turn off dev.containers.copyGitConfig on the host (README \"Sandbox\" step 1)"
fi

# The one helper allowed is what `gh auth setup-git` writes, `!<path of the gh on the PATH> auth git-credential`, with
# its empty reset line. Read with -z (origin, then key and value split by a newline): a value can span lines, and the
# shell runs every line of it.
gh_path="$(command -v gh)"
is_gh_helper() {
  [[ "$1" =~ ^!(/[A-Za-z0-9._/+-]+)\ auth\ git-credential$ ]] && [ -n "$gh_path" ] &&
    [ "${BASH_REMATCH[1]}" -ef "$gh_path" ]
}
# Exit 1 is "no helper"; anything above it means the helpers were not read.
git config -z --get-regexp '^credential\..*helper$' >/dev/null 2>&1
status=$?
[ "$status" -gt 1 ] && fail "cannot check the credential helpers: git config exited with $status"
while IFS= read -r -d '' origin && IFS= read -r -d '' entry; do
  key="${entry%%$'\n'*}"
  helper="${entry#"$key"}"
  helper="${helper#$'\n'}"
  [ -z "$helper" ] || is_gh_helper "$helper" ||
    fail "credential helper that is not gh's: $(printable "$key") in $(printable "$origin")"
done < <(git config -z --show-origin --get-regexp '^credential\..*helper$' 2>/dev/null)

# Exit 1 is "no identities", 2 is "no agent"; anything else means the agent was not checked.
ssh-add -l >/dev/null 2>&1
status=$?
case $status in
  0) fail "ssh-add -l lists a key" ;;
  1 | 2) ;;
  *) fail "cannot check the SSH agent: ssh-add exited with $status" ;;
esac

while IFS= read -r name; do
  fail "askpass variable set: $name"
done < <(compgen -e | grep -i askpass)

docker_config="${DOCKER_CONFIG:-$HOME/.docker}/config.json"
[ -e "$docker_config" ] && fail "Docker config exists: $docker_config"

# Docker-in-Docker: the container's own dockerd listens on this socket, so `docker info` names this container's host. A
# socket mounted in from outside, another name, or a variable that points docker elsewhere means a Docker outside the
# container (Docker Desktop's virtual machine, for one). The check asks the socket itself, so the Docker a variable
# names is reported but never contacted.
docker_socket=/var/run/docker.sock
docker_wait_seconds=10
for name in DOCKER_HOST DOCKER_CONTEXT; do
  [ -n "${!name:-}" ] && fail "$name is set: docker may reach a Docker outside this container"
done
# Exit 32 is "not a mount point", 1 a path that does not exist (the docker check below reports a missing socket).
mountpoint -q "$docker_socket"
status=$?
case $status in
  0) fail "a Docker socket is mounted into the container: $docker_socket" ;;
  1 | 32) ;;
  *) fail "cannot check the Docker socket: mountpoint exited with $status" ;;
esac
docker_name="$(timeout "$docker_wait_seconds" docker --host "unix://$docker_socket" info --format '{{.Name}}' \
  2>/dev/null)"
status=$?
# The daemon starts with the container and may not answer yet when VS Code attaches.
retry_hint="just after a start, run the check again"
case $status in
  0)
    if [ -z "$docker_name" ]; then
      # An older docker prints an empty name and exits 0 when its daemon does not answer.
      fail "the container's Docker does not answer: docker info gave no name ($retry_hint)"
    elif [ "$docker_name" != "$(uname -n)" ]; then
      fail "docker reaches a Docker outside this container: $(printable "$docker_name")"
    fi
    ;;
  124) fail "the container's Docker did not answer within $docker_wait_seconds seconds ($retry_hint)" ;;
  127) fail "the container has no Docker: rebuild it with Docker-in-Docker" ;;
  *) fail "the container's Docker does not answer: docker info exited with $status ($retry_hint)" ;;
esac

secret_keys="$(gpg --list-secret-keys 2>/dev/null)"
status=$?
if [ "$status" -ne 0 ]; then
  fail "cannot check gpg: gpg exited with $status"
elif [ -n "$secret_keys" ]; then
  fail "gpg has a secret key"
fi
# A forwarded host agent holds keys the empty keyring here does not list.
agent_keys="$(gpg-connect-agent --no-autostart 'keyinfo --list' /bye 2>/dev/null)"
status=$?
if [ "$status" -ge 126 ]; then
  fail "cannot check the gpg agent: gpg-connect-agent exited with $status"
elif grep -q '^S KEYINFO' <<<"$agent_keys"; then
  fail "the gpg agent holds a key"
fi

# The same test as the setup's last step (postCreateCommand): the hook file is lefthook's.
if ! hooks="$(git rev-parse --git-path hooks 2>&1)"; then
  fail "cannot check the git hooks: $(printable "${hooks%%$'\n'*}")"
elif [ -n "$(git config core.hooksPath)" ]; then
  fail "core.hooksPath is set, so lefthook's git hooks do not run"
else
  for hook in pre-commit pre-push; do
    grep -qs lefthook "$hooks/$hook" || fail "lefthook's git hook is not installed: $hook"
  done
fi

gh auth status >/dev/null 2>&1 || remind "gh is not signed in: gh auth login, then gh auth setup-git"
[ -n "$(git config user.name)" ] || remind 'git user.name is not set: git config --global user.name "<name>"'
[ -n "$(git config user.email)" ] || remind 'git user.email is not set: git config --global user.email "<email>"'
[ -e "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/.credentials.json" ] || remind "Claude Code is not signed in: run claude, then /login"

echo "Sandbox check: $failed failed, $todo to do"
[ "$failed" -eq 0 ]
