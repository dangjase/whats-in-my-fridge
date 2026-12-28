#!/usr/bin/env bash
# Run the pinned copy from a first-party topic worktree after explicit staging.
set -euo pipefail
stop() { printf '%s\n' "$1" >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd -P)"
# Git keeps operation state per worktree, even when .git is a file.
check_operation() {
  local state file
  for state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD REBASE_HEAD rebase-apply rebase-merge sequencer BISECT_START; do
    file="$(git rev-parse --git-path "$state")" || stop "Unknown Git state"
    [[ ! -e "$file" && ! -L "$file" ]] || stop "Git operation in progress"
  done
}
check_operation
branch="$(git symbolic-ref --short HEAD)"
[[ "$branch" =~ ^(feat|fix|ci|chore|docs|revert)/[a-z0-9-]+$ ]] || stop "Expected a topic branch"
base="$(git rev-parse --verify refs/heads/main)"
head="$(git rev-parse --verify HEAD)"
[[ "$head" == "$base" ]] || stop "Start from current main"
untracked="$(git ls-files --others --exclude-standard)"
[[ -n "${1:-}" && -z "$untracked" ]] || stop "Supply a subject and account for untracked files"
git diff --quiet || stop "Unstaged changes"
git diff --cached --check
tree="$(git write-tree)"
[[ "$tree" != "$(git rev-parse HEAD^{tree})" ]] || stop "No staged changes"
# Refuse force-added ignored files and non-regular blobs.
if git diff --cached --name-only --diff-filter=ACMRT -z |
    git check-ignore --no-index -z --stdin >/dev/null; then
  stop "Ignored path in staged change"
else
  [[ "$?" == 1 ]] || stop "Ignore check failed"
fi
git diff --cached --raw --no-renames | awk '$2 !~ /^(100644|100755|000000)$/ {exit 1}'
check_operation
[[ "$(git symbolic-ref --short HEAD)" == "$branch" && "$(git rev-parse HEAD)" == "$base" ]] || stop "Topic changed"
git -c user.useConfigOnly=true commit -m "$1"
[[ "$(git show -s --format=%P HEAD)" == "$base" ]] || stop "Unexpected commit ancestry"
[[ "$(git rev-parse HEAD^{tree})" == "$tree" ]] || stop "Committed tree differs from staged tree"
if [[ "${FRIDGE_SUBMIT:-}" == "audited" ]]; then
  python3 -I -B "$here/factory.py" submit "$branch"
else
  echo 'Local checkpoint only. Public submission was not requested.'
fi
