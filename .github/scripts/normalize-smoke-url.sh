#!/usr/bin/env bash
# Normalizes the Deploy Backend `smoke_url` input and enforces a bare HTTPS origin
# (the runner appends /health/live itself). Prints the normalized origin, or nothing
# when the input is empty; exits 1 with a workflow error otherwise.
#
# Usage: INPUT_SMOKE_URL=<raw input> bash .github/scripts/normalize-smoke-url.sh
set -euo pipefail

raw="${INPUT_SMOKE_URL:-}"
normalized="$(printf '%s' "$raw" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's#/*$##')"
if [ -n "$normalized" ] && ! [[ "$normalized" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]]; then
  echo "::error::smoke_url must be an HTTPS origin such as https://api.example.com (no path, query or wildcard); got '${raw}'" >&2
  exit 1
fi
printf '%s\n' "$normalized"
