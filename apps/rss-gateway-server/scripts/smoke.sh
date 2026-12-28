#!/usr/bin/env bash
set -euo pipefail

# Post-deployment smoke test and secret-leak log scan for rss-gateway-server.
# Never prints tokens, keys, or response bodies.
#
# Required env:
#   GATEWAY_BASE_URL        (e.g. https://rss.greypan.com or http://127.0.0.1:8086)
#   GATEWAY_TOKEN           (client Bearer token)
#   SMOKE_SOURCE            (e.g. /bilibili/popular/all?limit=5)
#   MINIFLUX_PUBLIC_ORIGIN  (e.g. https://read.greypan.com)
# Optional env:
#   LOCAL_HEALTH_URL        (default: http://127.0.0.1:8086)
#   LOG_SINCE               (default: 15m)
#   GATEWAY_CONTAINER       (default: gateway)
#   MINIFLUX_CONTAINER      (default: miniflux)
#   RSSHUB_CONTAINER        (default: rsshub)
#   RSSHUB_ACCESS_KEY       (optional; if set, scanned against logs and response without echoing)
#   FEED_PROXY_TOKEN        (optional; if set, scanned against logs and response without echoing)
#   MINIFLUX_API_TOKEN      (optional; if set, scanned against logs and response without echoing)

: "${GATEWAY_BASE_URL:?GATEWAY_BASE_URL is required}"
: "${GATEWAY_TOKEN:?GATEWAY_TOKEN is required}"
: "${SMOKE_SOURCE:?SMOKE_SOURCE is required}"
: "${MINIFLUX_PUBLIC_ORIGIN:?MINIFLUX_PUBLIC_ORIGIN is required}"

LOCAL_HEALTH_URL="${LOCAL_HEALTH_URL:-http://127.0.0.1:8086}"
LOG_SINCE="${LOG_SINCE:-15m}"
GATEWAY_CONTAINER="${GATEWAY_CONTAINER:-gateway}"
MINIFLUX_CONTAINER="${MINIFLUX_CONTAINER:-miniflux}"
RSSHUB_CONTAINER="${RSSHUB_CONTAINER:-rsshub}"

fail() {
  echo "SMOKE_FAIL: $1" >&2
  exit 1
}

tmp_body="$(mktemp)"
trap 'rm -f "$tmp_body"' EXIT

# 1. Local health endpoints.
curl -fsS --max-time 5 "${LOCAL_HEALTH_URL%/}/health/live" >/dev/null || fail "health/live failed"
curl -fsS --max-time 5 "${LOCAL_HEALTH_URL%/}/health/ready" >/dev/null || fail "health/ready failed"

# 2. Unauthenticated request must return 401.
code_unauth="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' -G --data-urlencode "source=${SMOKE_SOURCE}" "${GATEWAY_BASE_URL%/}/v1/entries")"
[ "$code_unauth" = "401" ] || fail "expected 401 without token, got ${code_unauth}"

# 3. Authenticated request must return 200 and pass leak scan.
code_ok="$(printf 'Authorization: Bearer %s\n' "$GATEWAY_TOKEN" | curl -sS --max-time 70 -o "$tmp_body" -w '%{http_code}' \
  -H @- \
  -G --data-urlencode "source=${SMOKE_SOURCE}" \
  "${GATEWAY_BASE_URL%/}/v1/entries")"
[ "$code_ok" = "200" ] || fail "expected 200 with token, got ${code_ok}"

python3 - "$tmp_body" "$MINIFLUX_PUBLIC_ORIGIN" <<'PY'
import os, sys, urllib.parse

body = open(sys.argv[1], "r", encoding="utf-8", errors="replace").read()
mf_origin = sys.argv[2].rstrip("/")
mf_internal = os.environ.get("MINIFLUX_BASE_URL", "").rstrip("/")

for forbidden in ("feed_url", mf_origin, mf_internal):
    if forbidden and forbidden in body:
        print("SMOKE_FAIL: response contains forbidden origin or field marker", file=sys.stderr)
        sys.exit(1)

for env_name in ("GATEWAY_TOKEN", "RSSHUB_ACCESS_KEY", "FEED_PROXY_TOKEN", "MINIFLUX_API_TOKEN"):
    val = os.environ.get(env_name, "")
    if not val:
        continue
    for form in (val, urllib.parse.quote_plus(val), urllib.parse.quote(val, safe="")):
        if form and form in body:
            print(f"SMOKE_FAIL: response leaked {env_name}", file=sys.stderr)
            sys.exit(1)
PY

# 4. Scan recent container logs for leaked secrets or key= query params.
if command -v docker >/dev/null; then
  for c in "$GATEWAY_CONTAINER" "$MINIFLUX_CONTAINER" "$RSSHUB_CONTAINER"; do
    if ! docker inspect "$c" >/dev/null 2>&1; then
      continue
    fi
    docker logs --since "$LOG_SINCE" "$c" 2>&1 | python3 -c '
import os, sys, urllib.parse

container = sys.argv[1]
text = sys.stdin.read()
if "key=" in text.lower():
    print(f"SMOKE_FAIL: container {container} logs contain key=", file=sys.stderr)
    sys.exit(1)
for env_name in ("GATEWAY_TOKEN", "RSSHUB_ACCESS_KEY", "FEED_PROXY_TOKEN", "MINIFLUX_API_TOKEN"):
    val = os.environ.get(env_name, "")
    if not val:
        continue
    for form in (val, urllib.parse.quote_plus(val), urllib.parse.quote(val, safe="")):
        if form and form in text:
            print(f"SMOKE_FAIL: container {container} logs leaked {env_name}", file=sys.stderr)
            sys.exit(1)
' "$c"
  done
fi

echo "SMOKE_OK"
