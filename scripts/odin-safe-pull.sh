#!/usr/bin/env bash
# Fast-forward only after checking the exact origin, tracked edits and collisions.
# Unrelated untracked device files are preserved, not removed.
set -euo pipefail

repo="${ODIN_REPO_DIR:-$HOME/odin-workspace}"
if [[ ! -d "$repo/.git" ]]; then
  printf 'ERROR: Git checkout not found: %s\n' "$repo" >&2
  exit 1
fi
cd "$repo"

if [[ "$(git symbolic-ref --quiet --short HEAD || true)" != "main" ]]; then
  printf 'STOP: Checkout is not on main.\n' >&2
  exit 1
fi

origin="$(git remote get-url origin)"
case "$origin" in
  https://github.com/shawnfra2013/Oden2-.git|git@github.com:shawnfra2013/Oden2-.git|https://github.com/shawnfra2013/Thread.git|git@github.com:shawnfra2013/Thread.git) ;;
  *) printf 'STOP: Unexpected origin URL.\n' >&2; exit 1 ;;
esac

if ! git diff --quiet || ! git diff --cached --quiet; then
  printf 'STOP: Tracked local changes need review.\n' >&2
  git status --short
  exit 1
fi

printf 'Starting commit: '
git rev-parse HEAD
git fetch origin main
# A CI-gated unattended pull must not follow an unexpected new remote tip.
# The check is repeated after fetch to prevent a branch-move race.
if [[ -n "${ODIN_EXPECTED_SHA:-}" ]]; then
  if [[ ! "${ODIN_EXPECTED_SHA}" =~ ^[0-9a-f]{40}$ ]] ||
     [[ "$(git rev-parse origin/main)" != "${ODIN_EXPECTED_SHA}" ]]; then
    printf 'STOP: Remote revision differs from reviewed CI target.\n' >&2
    exit 1
  fi
fi
if ! git merge-base --is-ancestor HEAD origin/main; then
  printf 'STOP: Local main has diverged from GitHub.\n' >&2
  exit 1
fi

# Compare NUL-delimited paths to preserve odd untracked filenames.
# Also protect file/directory prefix collisions; Git will perform its own
# final safety checks during the fast-forward.
python - <<'PY'
import subprocess
import sys

def names(*argv):
    output = subprocess.check_output(["git", *argv])
    return [p for p in output.split(b"\0") if p]

incoming = names("diff", "--no-renames", "--diff-filter=AMT", "--name-only", "-z", "HEAD", "origin/main")
untracked = names("ls-files", "--others", "-z")
collisions = [
    (new, old) for new in incoming for old in untracked
    if new == old or new.startswith(old + b"/") or old.startswith(new + b"/")
]
if collisions:
    print(f"STOP: {len(collisions)} untracked-path collision(s); no merge attempted.", file=sys.stderr)
    sys.exit(1)
print(f"Preflight: {len(untracked)} untracked file(s) preserved.")
PY

git merge --ff-only --no-overwrite-ignore origin/main

printf 'Updated commit: '
git rev-parse HEAD
git status --short --branch
