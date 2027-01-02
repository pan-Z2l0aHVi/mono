#!/usr/bin/env bash
# 在一次性 runner 上完整演练后端部署链路（backend-verify.yml 的 deploy-dry-run job 调用）：
#   真实 sshd（127.0.0.1:2222）→ 真实 sudo 执行 bootstrap-host.sh → 真实 SSH/rsync 的
#   deploy-runner.sh + 真实 GHCR 镜像与 Postgres → fail-closed 预检 → 真实回滚演练 →
#   dry-run → Nginx vhost 校验（nginx:1.26-alpine，与主机 Nginx 1.26 系列对齐）。
# 需要 sudo 与 docker；镜像取已发布的最高稳定 tag（由 resolve job 解析后传入）。
# 用法: USER_SERVER_TAG=<semver> ANALYTICS_SERVER_TAG=<semver> [USER_SERVER_PREV_TAG=<semver>] \
#         bash .github/scripts/backend-deploy-dry-run.sh
set -euo pipefail

DEPLOY_USER="mono-deploy"
DEPLOY_DIR="/srv/mono-backend"
SSHD_PORT="2222"
NGINX_CONTAINER="mono-nginx-dry-run"
WORK="${RUNNER_TEMP:-/tmp}/backend-deploy-dry-run"
SSH_KEY="${WORK}/id_ed25519"
NGINX_WORK="${WORK}/nginx"
SEMVER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'

log() {
  echo "[dry-run] $*"
}

fail() {
  echo "::error::$*" >&2
  exit 1
}

assert_eq() {
  if [ "$1" != "$2" ]; then
    fail "${3}: expected '${2}', got '${1}'"
  fi
}

assert_contains() {
  if ! grep -Eq "$2" "$1"; then
    fail "${3}: '${1}' does not match /${2}/"
  fi
}

# 只取状态码；非 2xx 由调用方断言，curl 的非零退出不会触发 set -e。
http_code() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$1" || true
}

env_checksum() {
  sudo sha256sum "${DEPLOY_DIR}/.env" | awk '{ print $1 }'
}

env_has_line() {
  sudo grep -Fxq "$1" "${DEPLOY_DIR}/.env"
}

cleanup() {
  # 绝不在 trap 里调用 exit：bash 可能给 EXIT trap 一个过期状态码。
  set +e
  docker rm -f "$NGINX_CONTAINER" >/dev/null 2>&1
  if getent passwd "$DEPLOY_USER" >/dev/null 2>&1; then
    sudo -u "$DEPLOY_USER" docker compose --project-directory "$DEPLOY_DIR" down -v --remove-orphans >/dev/null 2>&1
  fi
  if [ -f "${WORK}/sshd.pid" ]; then
    sudo kill "$(cat "${WORK}/sshd.pid")" >/dev/null 2>&1
  fi
  echo "[dry-run] cleanup done"
}
trap cleanup EXIT

[ -n "${USER_SERVER_TAG:-}" ] && [ -n "${ANALYTICS_SERVER_TAG:-}" ] || fail "USER_SERVER_TAG and ANALYTICS_SERVER_TAG are required"
[[ "$USER_SERVER_TAG" =~ $SEMVER_RE ]] && [[ "$ANALYTICS_SERVER_TAG" =~ $SEMVER_RE ]] || fail "tags must be SemVer"
if [ "${USER_SERVER_PREV_TAG:-}" = "$USER_SERVER_TAG" ]; then
  USER_SERVER_PREV_TAG=""
fi
mkdir -p "$WORK"

bootstrap() {
  sudo deploy/scripts/bootstrap-host.sh \
    --deploy-user "$DEPLOY_USER" \
    --deploy-dir "$DEPLOY_DIR" \
    --ssh-public-key-file "${SSH_KEY}.pub" \
    --user-server-tag "$USER_SERVER_TAG" \
    --analytics-server-tag "$ANALYTICS_SERVER_TAG" \
    --cors-allowed-origins https://app.example.com \
    --public-ip 203.0.113.10 \
    --ssh-port "$SSHD_PORT" "$@"
}

# ------------------------------------------------------------------ sshd ----
log "Installing openssh-server and starting a loopback sshd on 127.0.0.1:${SSHD_PORT}"
sudo apt-get update -qq
sudo apt-get install -y -qq openssh-server >/dev/null
sudo ssh-keygen -A >/dev/null
sudo mkdir -p /run/sshd
cat > "${WORK}/sshd_config" <<EOF
ListenAddress 127.0.0.1
Port ${SSHD_PORT}
HostKey /etc/ssh/ssh_host_ed25519_key
PidFile ${WORK}/sshd.pid
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
UsePAM no
AllowUsers ${DEPLOY_USER}
LogLevel VERBOSE
EOF
sudo /usr/sbin/sshd -t -f "${WORK}/sshd_config"
sudo /usr/sbin/sshd -f "${WORK}/sshd_config" -E "${WORK}/sshd.log"
ssh-keygen -q -t ed25519 -N '' -C 'mono-deploy ci dry-run' -f "$SSH_KEY"

# ------------------------------------------------------------- bootstrap ----
# 真实 root 执行；默认拉取两个镜像，兼作 GHCR 连通性验证。
log "Running bootstrap-host.sh as root"
bootstrap | tee "${WORK}/bootstrap.log"

DEPLOY_HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
assert_eq "$(sudo stat -c '%U:%G' "$DEPLOY_DIR")" "${DEPLOY_USER}:${DEPLOY_USER}" "deploy dir owner"
assert_eq "$(sudo stat -c '%a' "$DEPLOY_DIR")" "750" "deploy dir mode"
assert_eq "$(sudo stat -c '%U:%G' "${DEPLOY_DIR}/.env")" "${DEPLOY_USER}:${DEPLOY_USER}" ".env owner"
assert_eq "$(sudo stat -c '%a' "${DEPLOY_DIR}/.env")" "600" ".env mode"
assert_eq "$(sudo stat -c '%U:%G' "${DEPLOY_DIR}/compose.yaml")" "${DEPLOY_USER}:${DEPLOY_USER}" "compose.yaml owner"
assert_eq "$(sudo stat -c '%a' "${DEPLOY_DIR}/compose.yaml")" "644" "compose.yaml mode"
sudo grep -q 'replace-with-' "${DEPLOY_DIR}/.env" && fail ".env still contains template values"
# The glob has to expand as root: the deploy dir is 750 owned by mono-deploy.
[ -n "$(sudo find "$DEPLOY_DIR" -maxdepth 1 -name '.env.tmp.*' -print -quit)" ] && fail "a temporary .env file was left behind"
env_has_line "USER_SERVER_IMAGE_TAG=${USER_SERVER_TAG}" || fail "bootstrap did not record the user-server tag"
env_has_line "ANALYTICS_SERVER_IMAGE_TAG=${ANALYTICS_SERVER_TAG}" || fail "bootstrap did not record the analytics-server tag"
env_has_line "CORS_ALLOWED_ORIGINS=https://app.example.com" || fail "bootstrap did not record CORS_ALLOWED_ORIGINS"
JWT_VALUE="$(sudo awk -F= '$1 == "JWT_SECRET" { print $2 }' "${DEPLOY_DIR}/.env")"
GRPC_VALUE="$(sudo awk -F= '$1 == "GRPC_INTERNAL_TOKEN" { print $2 }' "${DEPLOY_DIR}/.env")"
[ -n "$JWT_VALUE" ] && [ -n "$GRPC_VALUE" ] && [ "$JWT_VALUE" != "$GRPC_VALUE" ] || fail "JWT_SECRET and GRPC_INTERNAL_TOKEN must both be generated and distinct"
sudo grep -Fqe "$JWT_VALUE" -e "$GRPC_VALUE" "${WORK}/bootstrap.log" && fail "bootstrap printed a secret"
unset JWT_VALUE GRPC_VALUE
assert_eq "$(sudo stat -c '%a' "${DEPLOY_HOME}/.ssh")" "700" ".ssh mode"
assert_eq "$(sudo stat -c '%a' "${DEPLOY_HOME}/.ssh/authorized_keys")" "600" "authorized_keys mode"
sudo head -n 1 "${DEPLOY_HOME}/.ssh/authorized_keys" | grep -q '^restrict ssh-' || fail "authorized_keys must start with a restrict line"
if id -nG "$DEPLOY_USER" | tr ' ' '\n' | grep -Eqx 'sudo|wheel|google-sudoers'; then
  fail "the deploy user must not be in a privileged group"
fi
id -nG "$DEPLOY_USER" | tr ' ' '\n' | grep -Eqx 'docker' || fail "the deploy user must be in the docker group"
assert_contains "${WORK}/bootstrap.log" '^       \[203\.0\.113\.10\]:2222 ssh-ed25519 ' "bootstrap must print the VPS_HOST_KEY line"

# 幂等：重跑不覆盖 .env、不重复写 key。
log "Re-running bootstrap-host.sh (idempotency)"
ENV_SUM="$(env_checksum)"
bootstrap --no-pull > "${WORK}/bootstrap-2.log"
assert_eq "$(env_checksum)" "$ENV_SUM" "bootstrap re-run must keep .env byte-for-byte"
assert_eq "$(sudo awk 'END { print NR }' "${DEPLOY_HOME}/.ssh/authorized_keys")" "1" "bootstrap re-run must not duplicate the key line"

# ---------------------------------------------------------------- runner ----
HOST_KEY_LINE="$(ssh-keyscan -p "$SSHD_PORT" -t ed25519 127.0.0.1 2>/dev/null | sed 's/^[[:space:]]*//')"
[ -n "$HOST_KEY_LINE" ] || fail "ssh-keyscan returned no host key"
run_runner() {
  VPS_HOST=127.0.0.1 \
    VPS_PORT="$SSHD_PORT" \
    VPS_USER="$DEPLOY_USER" \
    VPS_SSH_KEY="$(cat "$SSH_KEY")" \
    VPS_HOST_KEY="$HOST_KEY_LINE" \
    VPS_DEPLOY_DIR="$DEPLOY_DIR" \
    bash deploy/scripts/deploy-runner.sh "$@"
}

log "Deploying user-server=${USER_SERVER_TAG} analytics-server=${ANALYTICS_SERVER_TAG} over real SSH"
run_runner --smoke-url http://127.0.0.1:8080 \
  "user-server=${USER_SERVER_TAG}" "analytics-server=${ANALYTICS_SERVER_TAG}" | tee "${WORK}/deploy.log"

for url in http://127.0.0.1:8080/health/live http://127.0.0.1:8080/health/ready http://127.0.0.1:8081/health/live; do
  assert_eq "$(http_code "$url")" "200" "GET ${url} after deploy"
done
env_has_line "USER_SERVER_IMAGE_TAG=${USER_SERVER_TAG}" || fail "user-server tag not applied"
env_has_line "ANALYTICS_SERVER_IMAGE_TAG=${ANALYTICS_SERVER_TAG}" || fail "analytics-server tag not applied"
sudo test ! -e "${DEPLOY_DIR}/.rollback-prev" || fail ".rollback-prev must be removed after a successful deploy"
sudo test ! -e "${DEPLOY_DIR}/.deploy.lock" || fail ".deploy.lock must be released after a successful deploy"
sudo test -f "${DEPLOY_DIR}/.deploy.log" || fail ".deploy.log must exist after apply"
sudo grep -q '^DEPLOY_OK$' "${DEPLOY_DIR}/.deploy.log" || fail ".deploy.log must end the apply with DEPLOY_OK"
# rsync 会把目录属性同步成 0755；apply 必须复位为 750。
assert_eq "$(sudo stat -c '%a' "$DEPLOY_DIR")" "750" "deploy dir mode after rsync + apply"
assert_eq "$(sudo stat -c '%U' "${DEPLOY_DIR}/scripts/deploy-remote.sh")" "$DEPLOY_USER" "synced files must be owned by the deploy user"
sudo test ! -e "${DEPLOY_DIR}/nginx" || fail "nginx/ must not be synced"
sudo test ! -e "${DEPLOY_DIR}/scripts/deploy-runner.test.mjs" || fail "*.mjs must not be synced"
assert_eq "$(sudo stat -c '%a' "${DEPLOY_DIR}/.env")" "600" ".env mode after deploy"

log "Re-applying the same tags (idempotent redeploy)"
run_runner "user-server=${USER_SERVER_TAG}" "analytics-server=${ANALYTICS_SERVER_TAG}" > "${WORK}/redeploy.log"
assert_contains "${WORK}/redeploy.log" '^DEPLOY_RUN_OK$' "idempotent redeploy must succeed"

# ------------------------------------------------- fail-closed preflight ----
log "Negative check: a non-existent tag must stop at preflight"
ENV_SUM="$(env_checksum)"
if run_runner "user-server=9.9.9" > "${WORK}/negative.log" 2>&1; then
  fail "preflight accepted a non-existent tag"
fi
assert_contains "${WORK}/negative.log" 'not pullable from this host' "preflight must report the missing image"
assert_eq "$(env_checksum)" "$ENV_SUM" "a rejected preflight must not touch .env"

# --------------------------------------------------------- rollback drill --
if [ -z "${USER_SERVER_PREV_TAG:-}" ]; then
  ROLLBACK_RESULT="skipped"
  log "SKIP rollback drill: no previous released user-server tag"
else
  ROLLBACK_RESULT="ok"
  log "Rollback drill: sabotaging user-server ${USER_SERVER_PREV_TAG} with DB_MAX_CONNS=1 (startup validation fails)"
  sudo -u "$DEPLOY_USER" mkdir -p "${DEPLOY_DIR}/envs"
  printf 'DB_MAX_CONNS=1\n' | sudo -u "$DEPLOY_USER" tee "${DEPLOY_DIR}/envs/user-server-${USER_SERVER_PREV_TAG}.env" >/dev/null
  cat > "${WORK}/compose.override.yaml" <<'EOF'
# CI rollback drill only: loads per-tag env files when present (never synced by the deployment).
services:
  user-server:
    env_file:
      - path: ./envs/user-server-${USER_SERVER_IMAGE_TAG}.env
        required: false
EOF
  sudo install -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 644 "${WORK}/compose.override.yaml" "${DEPLOY_DIR}/compose.override.yaml"
  # 不带 --skip-config-sync 时 rsync --delete 会清掉 envs/，演练就失效了。
  if run_runner --skip-config-sync "user-server=${USER_SERVER_PREV_TAG}" > "${WORK}/rollback.log" 2>&1; then
    fail "rollback drill must fail: the sabotaged previous tag has to be rejected"
  fi
  # 负向门槛：旧 tag 确实按预期崩了，而不是因为别的原因失败。
  assert_contains "${WORK}/rollback.log" 'crash-loop|timed out' "the sabotaged previous tag must fail its health check"
  assert_contains "${WORK}/rollback.log" "^ROLLED_BACK user-server=${USER_SERVER_TAG}\$" "the previous good tag must be restored"
  env_has_line "USER_SERVER_IMAGE_TAG=${USER_SERVER_TAG}" || fail ".env tag must be restored after rollback"
  assert_eq "$(http_code 'http://127.0.0.1:8080/health/ready')" "200" "readiness after rollback"
  sudo rm -f "${DEPLOY_DIR}/compose.override.yaml"
  sudo rm -rf "${DEPLOY_DIR}/envs"
fi

# ---------------------------------------------------------------- dry-run ---
log "Dry-run: read-only preflight plus rsync --dry-run"
ENV_SUM="$(env_checksum)"
run_runner --dry-run "user-server=${USER_SERVER_TAG}" > "${WORK}/dry-run.log" 2>&1 || {
  cat "${WORK}/dry-run.log"
  fail "dry-run must succeed"
}
assert_contains "${WORK}/dry-run.log" '^DRY_RUN_OK$' "dry-run must end with DRY_RUN_OK"
assert_eq "$(env_checksum)" "$ENV_SUM" "dry-run must not touch .env"

# ----------------------------------------------------------------- nginx ----
log "Validating the vhost with nginx:1.26-alpine"
CERT_DIR="$NGINX_WORK/letsencrypt/live/api.greypan.com"
mkdir -p "$NGINX_WORK/conf.d" "$CERT_DIR"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$CERT_DIR/privkey.pem" \
  -out "$CERT_DIR/fullchain.pem" -days 2 -subj '/CN=api.greypan.com' >/dev/null 2>&1
cat > "$NGINX_WORK/letsencrypt/options-ssl-nginx.conf" <<'EOF'
# Stub of the certbot nginx plugin's options file (the host has the real one).
ssl_session_cache shared:le_nginx_SSL:10m;
ssl_session_timeout 1440m;
ssl_session_tickets off;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
EOF
: > "$NGINX_WORK/conf.d/default.conf"
# The rehearsal must not bind 80/443 on the shared runner (those ports are not
# reliably free there), so the vhost copies get high ports. Everything else is
# used exactly as installed: api-greypan.conf picks up api-greypan-tls*.conf
# through its glob include when the file exists.
NGINX_HTTP_PORT=18080
NGINX_HTTPS_PORT=18443
remap_listen() {
  sed -e "s/listen 80;/listen ${NGINX_HTTP_PORT};/" -e "s/listen \[::\]:80;/listen [::]:${NGINX_HTTP_PORT};/" \
    -e "s/listen 443 ssl;/listen ${NGINX_HTTPS_PORT} ssl;/" -e "s/listen \[::\]:443 ssl;/listen [::]:${NGINX_HTTPS_PORT} ssl;/" "$1" > "$2"
}
grep -qF 'include /etc/nginx/sites-available/api-greypan-tls*.conf;' deploy/nginx/api-greypan.conf ||
  fail "api-greypan.conf must include the phase-2 glob api-greypan-tls*.conf"
grep -qF 'listen 80;' deploy/nginx/api-greypan.conf && grep -qF 'listen [::]:80;' deploy/nginx/api-greypan.conf ||
  fail "api-greypan.conf no longer has the expected :80 listen directives"
grep -qF 'listen 443 ssl;' deploy/nginx/api-greypan-tls.conf && grep -qF 'listen [::]:443 ssl;' deploy/nginx/api-greypan-tls.conf ||
  fail "api-greypan-tls.conf no longer has the expected :443 listen directives"
remap_listen deploy/nginx/api-greypan.conf "$NGINX_WORK/conf.d/api-greypan.conf"
mkdir -p "$NGINX_WORK/sites-available"
remap_listen deploy/nginx/api-greypan-tls.conf "$NGINX_WORK/sites-available/api-greypan-tls.conf"
if grep -Eq 'listen[[:space:]]+(\[::\]:)?(80|443)[[:space:];]' "$NGINX_WORK/conf.d/api-greypan.conf" "$NGINX_WORK/sites-available/api-greypan-tls.conf"; then
  fail "the rehearsal copies must not listen on the privileged ports"
fi
# Phase 1 of the host install: sites-available exists but holds no tls file, so
# the glob include matches nothing and api-greypan.conf alone must be valid.
mkdir -p "$NGINX_WORK/sites-available-empty"
docker run --rm -v "$NGINX_WORK/conf.d:/etc/nginx/conf.d" \
  -v "$NGINX_WORK/sites-available-empty:/etc/nginx/sites-available:ro" \
  nginx:1.26-alpine nginx -t >/dev/null 2>&1 || fail "nginx -t failed for phase 1 (api-greypan.conf without the tls file)"
docker run -d --name "$NGINX_CONTAINER" --network host \
  -v "$NGINX_WORK/conf.d:/etc/nginx/conf.d" \
  -v "$NGINX_WORK/sites-available:/etc/nginx/sites-available:ro" \
  -v "$NGINX_WORK/letsencrypt:/etc/letsencrypt:ro" \
  nginx:1.26-alpine >/dev/null
NGINX_BASE_HTTPS="https://api.greypan.com:${NGINX_HTTPS_PORT}"
NGINX_BASE_HTTP="http://api.greypan.com:${NGINX_HTTP_PORT}"
NGINX_CURL=(curl -sk --max-time 10 --resolve "api.greypan.com:${NGINX_HTTPS_PORT}:127.0.0.1" --resolve "api.greypan.com:${NGINX_HTTP_PORT}:127.0.0.1")
for _ in $(seq 1 30); do
  code="$("${NGINX_CURL[@]}" -o /dev/null -w '%{http_code}' "${NGINX_BASE_HTTPS}/health/live" || true)"
  [ "$code" = "200" ] && break
  [ "$(docker inspect -f '{{.State.Running}}' "$NGINX_CONTAINER" 2>/dev/null || true)" = "true" ] || break
  sleep 1
done
docker exec "$NGINX_CONTAINER" nginx -t 2>&1 || {
  docker logs "$NGINX_CONTAINER" 2>&1 | tail -n 40
  fail "nginx -t rejected the vhost"
}
probe() {
  # 状态码写入 PROBE_CODE，响应体落盘到 PROBE_BODY；curl 的传输层错误不触发 set -e。
  PROBE_CODE="$("${NGINX_CURL[@]}" -D "${WORK}/probe-headers.txt" -o "${WORK}/probe-body.json" -w '%{http_code}' "$@" || true)"
}
assert_eq "$code" "200" "GET /health/live through the vhost"
probe "${NGINX_BASE_HTTPS}/health/ready"
assert_eq "$PROBE_CODE" "404" "GET /health/ready must be hidden"
grep -q '"code":"not_found"' "${WORK}/probe-body.json" || fail "the hidden /health/ready must answer with the ADR-0018 envelope"
probe -X OPTIONS "${NGINX_BASE_HTTPS}/v1/ingest"
assert_eq "$PROBE_CODE" "204" "OPTIONS /v1/ingest must route to analytics-server"
probe -X POST -H 'content-type: text/html' --data '{}' "${NGINX_BASE_HTTPS}/v1/ingest"
assert_eq "$PROBE_CODE" "415" "POST /v1/ingest must reach the analytics-server handler"
grep -q '"code":"unsupported_media_type"' "${WORK}/probe-body.json" || fail "the ingest 415 must come from analytics-server, not Nginx"
probe "${NGINX_BASE_HTTP}/health/live"
assert_eq "$PROBE_CODE" "301" "HTTP must redirect"
# curl -D writes CRLF line endings; strip the CR before anchoring with $.
tr -d '\r' < "${WORK}/probe-headers.txt" | grep -Ei '^location: https://api\.greypan\.com/health/live$' >/dev/null || fail "the HTTP redirect must stay on the same host"
# 413：超过 64k 的请求体由 Nginx 拒绝并以 ADR-0018 信封回应。
head -c 70000 /dev/zero | tr '\0' 'a' > "${WORK}/big-body.txt"
probe -H 'content-type: application/json' --data-binary "@${WORK}/big-body.txt" "${NGINX_BASE_HTTPS}/v1/auth/login"
assert_eq "$PROBE_CODE" "413" "oversized /v1/auth body"
grep -q '"code":"payload_too_large"' "${WORK}/probe-body.json" || fail "413 must use the ADR-0018 envelope"
# 429：/v1/auth/* 的 2r/s 限速；命中时保存响应体与头。
RATE_LIMITED="false"
: > "${WORK}/rate-codes.txt"
for _ in $(seq 1 40); do
  probe -X POST -H 'content-type: application/json' --data '{}' "${NGINX_BASE_HTTPS}/v1/auth/login"
  echo "$PROBE_CODE" >> "${WORK}/rate-codes.txt"
  if [ "$PROBE_CODE" = "429" ] && [ "$RATE_LIMITED" = "false" ]; then
    cp "${WORK}/probe-body.json" "${WORK}/rate-body.json"
    cp "${WORK}/probe-headers.txt" "${WORK}/rate-headers.txt"
    RATE_LIMITED="true"
  fi
done
assert_eq "$RATE_LIMITED" "true" "40 rapid /v1/auth/login requests must hit the rate limit (codes: $(tr '\n' ' ' < "${WORK}/rate-codes.txt"))"
grep -q '"code":"rate_limited"' "${WORK}/rate-body.json" || fail "429 must use the ADR-0018 envelope"
tr -d '\r' < "${WORK}/rate-headers.txt" | grep -Ei '^retry-after: 1$' >/dev/null || fail "429 must carry Retry-After: 1"
# 访问日志不得含 query string。
"${NGINX_CURL[@]}" -o /dev/null "${NGINX_BASE_HTTPS}/health/live?token=should-not-be-logged"
sleep 1
LOGGED="$(docker exec "$NGINX_CONTAINER" sh -c "grep -c 'should-not-be-logged' /var/log/nginx/api-greypan.access.log || true")"
assert_eq "$LOGGED" "0" "the access log must not record query strings"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Backend deploy dry-run"
    echo ""
    echo "| Check | Result |"
    echo "| --- | --- |"
    echo "| bootstrap-host.sh (real sudo, idempotent re-run) | ok |"
    echo "| deploy-runner.sh over SSH: user-server ${USER_SERVER_TAG}, analytics-server ${ANALYTICS_SERVER_TAG} | ok |"
    echo "| fail-closed preflight (user-server=9.9.9) | ok |"
    echo "| rollback drill (previous tag ${USER_SERVER_PREV_TAG:-none}) | ${ROLLBACK_RESULT} |"
    echo "| dry-run (read-only) | ok |"
    echo "| nginx:1.26-alpine vhost (routes, 301/404/413/429 envelopes, safe access log) | ok |"
  } >> "$GITHUB_STEP_SUMMARY"
fi
log "ALL_CHECKS_PASSED"
