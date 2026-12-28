#!/usr/bin/env bash
set -euo pipefail

# Pre-deployment safety checks for rss-gateway-server on /srv/rsshub.
# Never prints secrets, tokens, API keys, or full feed URLs.
#
# Required env:
#   MINIFLUX_BASE_URL       (e.g. http://127.0.0.1:8085)
#   MINIFLUX_API_TOKEN      (dedicated Miniflux API key)
#   KNOWN_RSSHUB_ORIGINS    (comma-separated origins, e.g. http://rsshub:1200,https://rss.greypan.com)
#   FEED_PROXY_BASE_URL     (e.g. http://gateway:8087)
# Optional env:
#   MINIFLUX_CONTAINER      (default: miniflux)
#   RSSHUB_CONTAINER        (default: rsshub)
#   GATEWAY_CONTAINER       (default: gateway)
#   NGINX_ENABLED_DIR       (default: /etc/nginx/sites-enabled)

MINIFLUX_CONTAINER="${MINIFLUX_CONTAINER:-miniflux}"
RSSHUB_CONTAINER="${RSSHUB_CONTAINER:-rsshub}"
GATEWAY_CONTAINER="${GATEWAY_CONTAINER:-gateway}"
NGINX_ENABLED_DIR="${NGINX_ENABLED_DIR:-/etc/nginx/sites-enabled}"

fail() {
  echo "PREFLIGHT_FAIL: $1" >&2
  exit 1
}

check_container_env() {
  local container="$1" key="$2"
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" \
    | awk -F= -v k="$key" '$1 == k { print substr($0, length(k) + 2); exit }'
}

command -v docker >/dev/null || fail "docker not found"
command -v curl >/dev/null || fail "curl not found"
command -v python3 >/dev/null || fail "python3 not found"

# 1. Miniflux required security settings.
mf_private="$(check_container_env "$MINIFLUX_CONTAINER" "FETCHER_ALLOW_PRIVATE_NETWORKS")"
[ "$mf_private" = "1" ] || [ "$mf_private" = "true" ] || fail "Miniflux FETCHER_ALLOW_PRIVATE_NETWORKS must be 1"

mf_media="$(check_container_env "$MINIFLUX_CONTAINER" "MEDIA_PROXY_MODE")"
[ "$mf_media" = "none" ] || fail "Miniflux MEDIA_PROXY_MODE must be none"

# 2. RSSHub must NOT allow user-supplied unsafe domains (SSRF gate).
rh_unsafe="$(check_container_env "$RSSHUB_CONTAINER" "ALLOW_USER_SUPPLY_UNSAFE_DOMAIN")"
case "${rh_unsafe,,}" in
  ""|"0"|"false"|"no") ;;
  *) fail "RSSHub ALLOW_USER_SUPPLY_UNSAFE_DOMAIN must not be enabled" ;;
esac

# 3. Gateway feed proxy port must not be published on the host or run in host network mode.
if docker inspect "$GATEWAY_CONTAINER" >/dev/null 2>&1; then
  net_mode="$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$GATEWAY_CONTAINER")"
  if [ "$net_mode" = "host" ]; then
    fail "gateway must not use host network mode"
  fi
  fp_addr="$(check_container_env "$GATEWAY_CONTAINER" "FEED_PROXY_ADDR")"
  fp_port="${fp_addr##*:}"
  if [ -z "$fp_port" ]; then
    fp_port="8087"
  fi
  port_bindings="$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$GATEWAY_CONTAINER")"
  if printf '%s' "$port_bindings" | grep -Eq "\"${fp_port}/tcp\":\\["; then
    fail "gateway feed proxy port ${fp_port} must not be published on the host"
  fi
fi

# 4. Miniflux/RSSHub public Nginx vhosts must be removed or disabled.
if [ -d "$NGINX_ENABLED_DIR" ]; then
  for forbidden in rsshub.conf miniflux.conf; do
    if [ -e "${NGINX_ENABLED_DIR}/${forbidden}" ] || [ -L "${NGINX_ENABLED_DIR}/${forbidden}" ]; then
      fail "public Nginx vhost ${forbidden} is still enabled"
    fi
  done
  if grep -REq 'proxy_pass[[:space:]]+http://((127\.0\.0\.1|localhost|\[::1\]):(1200|8085)|rsshub:1200|miniflux:8080)' "$NGINX_ENABLED_DIR" 2>/dev/null; then
    fail "an enabled Nginx vhost still proxies directly to RSSHub or Miniflux"
  fi
fi

# 5. Scan Miniflux feeds for legacy RSSHub/public/secret-bearing feed URLs (IDs and count only).
: "${MINIFLUX_BASE_URL:?MINIFLUX_BASE_URL is required}"
: "${MINIFLUX_API_TOKEN:?MINIFLUX_API_TOKEN is required}"
: "${FEED_PROXY_BASE_URL:?FEED_PROXY_BASE_URL is required}"
: "${KNOWN_RSSHUB_ORIGINS:?KNOWN_RSSHUB_ORIGINS is required}"

printf 'X-Auth-Token: %s\n' "$MINIFLUX_API_TOKEN" | curl -fsS --max-time 10 \
  -H @- \
  "${MINIFLUX_BASE_URL%/}/v1/feeds" \
  | python3 -c '
import json, sys, urllib.parse

def origin_of(raw):
    u = urllib.parse.urlsplit(raw)
    if u.scheme not in ("http", "https") or not u.hostname:
        return None
    port = u.port
    if (u.scheme == "http" and port == 80) or (u.scheme == "https" and port == 443):
        port = None
    host = u.hostname.lower().rstrip(".")
    if ":" in host:
        host = f"[{host}]"
    return (u.scheme.lower(), f"{host}:{port}" if port else host)

fp_origin = origin_of(sys.argv[1])
legacy_origins = {origin_of(x.strip()) for x in sys.argv[2].split(",") if x.strip()}
legacy_origins.discard(None)

feeds = json.load(sys.stdin)
legacy_ids = []
for f in feeds:
    raw = (f.get("feed_url") or "").strip()
    parts = urllib.parse.urlsplit(raw)
    org = origin_of(raw)
    if org is None:
        continue
    qs = urllib.parse.parse_qs(parts.query, keep_blank_values=True)
    has_secret = any(k.lower() in ("key", "token") for k in qs)
    has_unsafe_parts = bool(parts.username is not None or parts.password is not None or parts.fragment)
    if org == fp_origin and (has_secret or has_unsafe_parts):
        legacy_ids.append(f.get("id"))
    elif org in legacy_origins and org != fp_origin:
        legacy_ids.append(f.get("id"))

if legacy_ids:
    print(f"PREFLIGHT_FAIL: found {len(legacy_ids)} legacy feed(s), IDs={legacy_ids}", file=sys.stderr)
    sys.exit(1)
print("PREFLIGHT_OK: no legacy feeds detected")
' "$FEED_PROXY_BASE_URL" "$KNOWN_RSSHUB_ORIGINS"
