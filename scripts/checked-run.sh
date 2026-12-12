#!/usr/bin/env bash
# Run only in Actions after checkout. Suppress raw tool diagnostics on failure.
set -eu
umask 077
log=$(mktemp)
trap 'rm -f -- "$log"' EXIT
if bash -eo pipefail "$1" >"$log" 2>&1; then
  python3 "$GITHUB_WORKSPACE/scripts/public-check.py" "$log"
  echo 'Step passed and output hygiene verified.'
else
  python3 "$GITHUB_WORKSPACE/scripts/public-check.py" "$log" || true
  echo 'Step failed. Reproduce locally to examine diagnostics.'
  exit 1
fi
