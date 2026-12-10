#!/usr/bin/env bash
# Lint a pull request description with the same rules used by CI.
set -euo pipefail
body=${1:?usage: scripts/lint-pr-prose.sh <description.md>}
config=.vale/pr-description.ini

# A misconfigured style path can make a description pass without linting it.
# Prove that the PR-specific paragraph rule loads before reading the body.
canary=$(mktemp -d)
trap 'rm -rf "$canary"' EXIT
for _ in {1..24}; do
  printf 'Explain the specific change reviewers need to understand today. '
done > "$canary/wall.md"
status=0
vale --config "$config" --output=JSON "$canary/wall.md" > "$canary/result.json" || status=$?
if [[ "$status" != 1 ]] || ! grep -q '"SDKPullRequest.ParagraphWords"' "$canary/result.json"; then
  echo 'Vale did not report the expected shared PR paragraph rule.' >&2
  exit 1
fi

# Keep the message path descriptive and count lines from the top of the body.
tr -d '\r' < "$body" > "$canary/pr-description.md"

# Alerts can quote author-supplied text. Keep it out of Actions' command parser.
token=''
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  token=$(openssl rand -hex 24)
  printf '::stop-commands::%s\n' "$token"
fi
status=0
vale --config "$config" "$canary/pr-description.md" || status=$?
if [[ -n "$token" ]]; then
  printf '::%s::\n' "$token"
fi
exit "$status"
