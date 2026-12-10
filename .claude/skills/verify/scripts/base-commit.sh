#!/usr/bin/env bash
# Fetch the intended target branch and print the commit to verify against.
set -euo pipefail

target=${VERIFY_BASE_REF:-}
if [[ -z "$target" ]]; then
  if ! target=$(gh pr view --json baseRefName --jq '.baseRefName') || [[ -z "$target" ]]; then
    printf '%s\n' 'Could not resolve the PR target. Set VERIFY_BASE_REF to the intended target branch.' >&2
    exit 1
  fi
fi

git check-ref-format "refs/heads/$target"
git fetch --quiet --no-tags origin "refs/heads/$target"
git rev-parse --verify 'FETCH_HEAD^{commit}'
