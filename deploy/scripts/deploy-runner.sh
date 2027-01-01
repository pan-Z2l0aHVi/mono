#!/usr/bin/env bash
# Runner half of the backend deployment. It runs where the checkout lives
# (GitHub Actions ubuntu-latest, the CI dry-run, or a local shell) and drives
# the remote half, deploy-remote.sh, streamed over SSH stdin:
#
#   preflight (read-only)  ->  [dry-run: rsync -n, stop]
#                          ->  pre-sync  ->  rsync deploy/  ->  apply  ->  [smoke]
#
# Environment:
#   VPS_HOST        hostname or IP of the VPS
#   VPS_PORT        SSH port (optional, default 22)
#   VPS_USER        dedicated deploy user (docker group, no sudo)
#   VPS_SSH_KEY     private key content; never echoed and only written to a 0700 temp dir
#   VPS_HOST_KEY    known_hosts line for VPS_HOST: "<host> <keytype> <base64> [comment]"
#   VPS_DEPLOY_DIR  absolute deploy directory on the VPS
#   GITHUB_STEP_SUMMARY  optional; a stage table is appended when set
#
# Exit codes: 0 = ok, 1 = a stage failed, 2 = invalid input or environment.
set -euo pipefail

SELF="${BASH_SOURCE[0]}"
case "$SELF" in */*) ;; *) SELF="./${SELF}" ;; esac
SCRIPT_DIR="$(cd "${SELF%/*}" && pwd -P)"
DEPLOY_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd -P)"
REMOTE_SCRIPT="${SCRIPT_DIR}/deploy-remote.sh"

SEMVER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
HOSTKEY_RE='^[^[:space:]]+[[:space:]]+(ssh-(rsa|dss|ed25519)|ecdsa-sha2-[a-z0-9-]+|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@[a-z0-9.-]+)[[:space:]]+[A-Za-z0-9+/]+={0,2}([[:space:]]+[^[:space:]].*)?$'
SMOKE_URL_RE='^https?://[A-Za-z0-9.-]+(:[0-9]+)?$'

# Never synced to the VPS: the live .env, local overrides, operator-owned data,
# and the deploy lock/log, which `--delete` must not remove mid-run.
RSYNC_EXCLUDES=(
  --exclude=.env
  --exclude=compose.override.yaml
  --exclude=compose.override.yml
  --exclude=docker-compose.override.yaml
  --exclude=docker-compose.override.yml
  --exclude=backups/
  --exclude=certs/
  --exclude=.rollback-prev/
  --exclude=.deploy.lock
  --exclude=.deploy.lock.stale.*
  --exclude=.deploy.log
  --exclude='*.mjs'
  --exclude=nginx/
)

DRY_RUN="false"
SKIP_CONFIG_SYNC="false"
SMOKE_URL=""
SPECS=()
KEY_DIR=""
SUMMARY_ROWS=""
# Flipped on the intentional success paths only (see cleanup).
SUCCEEDED="false"

usage() {
  cat >&2 <<'EOF'
Usage: deploy-runner.sh [--dry-run] [--skip-config-sync] [--smoke-url URL] <service=tag>...

  --dry-run             read-only preflight plus an rsync dry-run; nothing on the VPS changes
  --skip-config-sync    no pre-sync snapshot and no rsync; deploy the given tags with the
                        compose.yaml already on the VPS (emergency rollbacks)
  --smoke-url URL       public origin to GET /health/live from after a successful apply
                        (e.g. https://api.example.com); never triggers a rollback

Required environment: VPS_HOST, VPS_USER, VPS_SSH_KEY, VPS_HOST_KEY, VPS_DEPLOY_DIR.
EOF
}

record() {
  SUMMARY_ROWS+="${1}|${2}"$'\n'
}

write_step_summary() {
  if [ -z "${GITHUB_STEP_SUMMARY:-}" ]; then
    return 0
  fi
  {
    echo "## Deploy Backend"
    echo ""
    echo "| Stage | Result |"
    echo "| --- | --- |"
    printf '%s' "$SUMMARY_ROWS" | awk -F'|' 'NF >= 2 { printf "| %s | %s |\n", $1, $2 }'
  } >> "$GITHUB_STEP_SUMMARY" 2>/dev/null || true
}

# Runs on every exit path. bash 3.2 reports `$? = 0` to an EXIT trap when the
# shell dies from an unbound-variable error under `set -e`, which would turn
# that failure into a green run; an exit 0 is therefore only honoured when the
# script reached one of its own success paths.
cleanup() {
  local rc=$?
  if [ -n "$KEY_DIR" ] && [ -d "$KEY_DIR" ]; then
    rm -rf "$KEY_DIR" || true
  fi
  write_step_summary
  if [ "$rc" -eq 0 ] && [ "$SUCCEEDED" != "true" ]; then
    echo "ERROR: deploy-runner.sh stopped before completing (status ${rc} without a success marker)" >&2
    exit 1
  fi
}
trap cleanup EXIT

# Remote output ends up in the Actions log, where a line starting with "::" or
# "##[" is parsed as a workflow command; a neutralising prefix keeps replayed
# container logs from injecting one.
filter_remote_output() {
  sed -e 's/^::/\\::/' -e 's/^##\[/\\##[/'
}

fail_stage() {
  local stage="$1"
  shift
  record "$stage" "failed"
  echo "::error::deploy stage '${stage}' failed"
  local line
  for line in "$@"; do
    echo "$line" >&2
  done
  exit 1
}

print_recovery_guidance() {
  cat >&2 <<EOF
RECOVERY: the remote apply holds ${VPS_DEPLOY_DIR}/.deploy.lock and writes its complete output
to ${VPS_DEPLOY_DIR}/.deploy.log. It runs without a PTY, so after a dropped connection it keeps
running to the end, including the automatic rollback.
  1. Do not start another deploy yet. Re-run the workflow with dry_run: it stays read-only and
     reports the lock state, whether the .env tags match the running images, and the last 30
     log lines.
  2. A stale lock (pid no longer running) is taken over by the next apply; remove .deploy.lock
     by hand only after verifying that no deploy is running.
  3. To return to the previous version, re-run with the old tag and skip_config_sync = true.
EOF
}

input_error() {
  echo "ERROR: $1" >&2
}

# Fails fast (exit 2) on anything that would otherwise surface as a confusing
# SSH failure deep inside the pipeline. Only variable names are ever printed.
validate_inputs() {
  local bad="false" bin dir expect host_field line spec svc seen=""
  local matched="false" well_formed="false" invalid="false" kept=""
  local key_file="${KEY_DIR}/vps_id_ed25519" known_hosts="${KEY_DIR}/vps_known_hosts"

  for bin in ssh ssh-keygen rsync sed tr awk; do
    if ! command -v "$bin" >/dev/null 2>&1; then
      input_error "required tool '${bin}' is not installed"
      bad="true"
    fi
  done
  if [ -n "$SMOKE_URL" ] && ! command -v curl >/dev/null 2>&1; then
    input_error "required tool 'curl' is not installed (--smoke-url)"
    bad="true"
  fi

  if [ -z "${VPS_HOST:-}" ] || ! [[ "$VPS_HOST" =~ ^[A-Za-z0-9.-]+$ ]]; then
    input_error "VPS_HOST is required (hostname or IP, no whitespace)"
    bad="true"
  fi
  if [ -z "${VPS_PORT:-}" ]; then
    VPS_PORT="22"
  elif ! [[ "$VPS_PORT" =~ ^[0-9]{1,5}$ ]] || [ "$VPS_PORT" -lt 1 ] || [ "$VPS_PORT" -gt 65535 ]; then
    input_error "VPS_PORT must be a TCP port number, got '${VPS_PORT}'"
    bad="true"
  fi
  if [ -z "${VPS_USER:-}" ] || ! [[ "$VPS_USER" =~ ^[a-z_][a-z0-9_-]*$ ]]; then
    input_error "VPS_USER is required (lowercase user name, no whitespace)"
    bad="true"
  fi

  # Lexical check only: the remote half re-validates the real path and its sentinels.
  dir="${VPS_DEPLOY_DIR:-}"
  while [[ "$dir" == */ && "$dir" != "/" ]]; do dir="${dir%/}"; done
  if ! [[ "$dir" =~ ^/[A-Za-z0-9._/-]+$ ]] || [[ "$dir" == *//* ]] ||
    [[ "$dir" == */./* || "$dir" == */. ]] || [[ "$dir" == */../* || "$dir" == */.. ]] ||
    [ "$(awk -F/ '{ print NF }' <<< "${dir#/}")" -lt 2 ]; then
    input_error "VPS_DEPLOY_DIR must be an absolute path of at least two components without empty, '.' or '..' parts, got '${VPS_DEPLOY_DIR:-}'"
    bad="true"
  elif [ "$dir" = "${HOME%/}" ] || [[ "$dir" =~ ^/(home/[^/]+|root)$ ]]; then
    input_error "VPS_DEPLOY_DIR must not be a home directory, got '${dir}'"
    bad="true"
  else
    VPS_DEPLOY_DIR="$dir"
  fi

  if [ -z "${VPS_SSH_KEY:-}" ]; then
    input_error "VPS_SSH_KEY is required (private key content)"
    bad="true"
  else
    # CRLF survives many copy paths; ssh-keygen then proves the key is usable
    # without a passphrase, which BatchMode would otherwise refuse much later.
    if ! printf '%s\n' "$VPS_SSH_KEY" | tr -d '\r' > "$key_file"; then
      input_error "VPS_SSH_KEY could not be staged"
      bad="true"
    fi
    chmod 600 "$key_file"
    if ! ssh-keygen -y -f "$key_file" >/dev/null 2>&1 </dev/null; then
      input_error "VPS_SSH_KEY is not a usable passphrase-less private key (ssh-keygen -y failed)"
      bad="true"
    fi
  fi
  unset VPS_SSH_KEY

  if [ -z "${VPS_HOST_KEY:-}" ]; then
    input_error "VPS_HOST_KEY is required (known_hosts line from bootstrap-host.sh)"
    bad="true"
  else
    # ssh-keyscan indents non-default-port lines; normalize before validating.
    VPS_HOST_KEY="$(printf '%s\n' "$VPS_HOST_KEY" | tr -d '\r' | sed 's/^[[:space:]]*//')"
    expect="${VPS_HOST:-}"
    [ "$VPS_PORT" = "22" ] || expect="[${VPS_HOST:-}]:${VPS_PORT}"
    # Keep only the lines for the host we connect to, and validate each of them:
    # ssh-keygen -l accepts a file as soon as one line decodes, so a mix of one
    # good and one broken line for the same host would otherwise slip through.
    kept=""
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      if [[ "$line" =~ $HOSTKEY_RE ]]; then
        well_formed="true"
        host_field="${line%%[[:space:]]*}"
        case ",${host_field}," in
          *",${expect},"*)
            printf '%s\n' "$line" > "$known_hosts"
            if ssh-keygen -l -f "$known_hosts" >/dev/null 2>&1; then
              matched="true"
              kept="${kept}${line}"$'\n'
            else
              invalid="true"
            fi
            ;;
        esac
      fi
    done <<< "$VPS_HOST_KEY"
    printf '%s' "$kept" > "$known_hosts"
    chmod 600 "$known_hosts"
    if [ "$well_formed" != "true" ]; then
      input_error "VPS_HOST_KEY is not a known_hosts line (expected '<host> <keytype> <base64>'; take it from the bootstrap-host.sh output or ssh-keyscan)"
      bad="true"
    elif [ "$matched" != "true" ] && [ "$invalid" != "true" ]; then
      input_error "VPS_HOST_KEY does not cover '${expect}'; StrictHostKeyChecking=yes would reject the connection"
      bad="true"
    elif [ "$invalid" = "true" ]; then
      input_error "VPS_HOST_KEY has a line for '${expect}' that does not decode to a valid public key (ssh-keygen -l failed)"
      bad="true"
    fi
  fi
  unset VPS_HOST_KEY

  if [ -n "$SMOKE_URL" ]; then
    SMOKE_URL="${SMOKE_URL%/}"
    if ! [[ "$SMOKE_URL" =~ $SMOKE_URL_RE ]]; then
      input_error "--smoke-url must be an origin like https://api.example.com (no path, query or wildcard), got '${SMOKE_URL}'"
      bad="true"
    fi
  fi

  if [ "${#SPECS[@]}" -eq 0 ]; then
    input_error "at least one <service>=<semver> spec is required"
    bad="true"
  fi
  # bash < 4.4 treats an empty array as unbound under set -u.
  for spec in ${SPECS[@]+"${SPECS[@]}"}; do
    svc="${spec%%=*}"
    if [[ "$spec" != *=* ]] || ! [[ "$svc" =~ ^[a-z0-9-]+$ ]]; then
      input_error "invalid spec '${spec}' (expected <service>=<semver>)"
      bad="true"
      continue
    fi
    if ! [[ "${spec#*=}" =~ $SEMVER_RE ]]; then
      input_error "invalid SemVer tag in '${spec}'"
      bad="true"
      continue
    fi
    case " ${seen} " in
      *" ${svc} "*)
        input_error "duplicate spec for service '${svc}'"
        bad="true"
        ;;
    esac
    seen="${seen} ${svc}"
  done

  if [ "$bad" = "true" ]; then
    record validate "failed"
    echo "ERROR: invalid input; nothing was executed on the VPS" >&2
    exit 2
  fi
}

# ---- argument parsing -------------------------------------------------------

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN="true"; shift ;;
    --skip-config-sync) SKIP_CONFIG_SYNC="true"; shift ;;
    --smoke-url)
      if [ -z "${2:-}" ]; then
        echo "ERROR: --smoke-url requires a value" >&2
        exit 2
      fi
      SMOKE_URL="$2"
      shift 2
      ;;
    --) shift; break ;;
    -h | --help) usage; SUCCEEDED="true"; exit 0 ;;
    -*) echo "ERROR: unknown option '$1'" >&2; usage; exit 2 ;;
    *) break ;;
  esac
done
SPECS=("$@")

# ---- credential staging -----------------------------------------------------

umask 077
# rsync splits its -e value on spaces, so the key directory must not contain any.
KEY_DIR="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/mono-deploy-runner.XXXXXX")"
if [[ "$KEY_DIR" == *[[:space:]]* ]]; then
  echo "ERROR: temp directory '${KEY_DIR}' contains whitespace; point RUNNER_TEMP at a whitespace-free directory" >&2
  exit 2
fi

validate_inputs

SSH_IDENTITY=(-i "${KEY_DIR}/vps_id_ed25519" -p "$VPS_PORT")
SSH_OPTIONS=(
  -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=${KEY_DIR}/vps_known_hosts"
  -o IdentitiesOnly=yes
  -o BatchMode=yes
  -o ConnectTimeout=15
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=4
)
SSH_OPTS=("${SSH_IDENTITY[@]}" "${SSH_OPTIONS[@]}")
SSH_TARGET="${VPS_USER}@${VPS_HOST}"
# rsync -e splits its value on spaces; flatten the same identity and options so
# both transports always agree (the key dir is checked for whitespace above).
RSYNC_RSH="ssh ${SSH_IDENTITY[*]} ${SSH_OPTIONS[*]}"

# Streams deploy-remote.sh over stdin. Never add -n (it closes the stdin
# transport) or -t (no PTY: a dropped session must not hang up the remote apply,
# which logs to disk and finishes on its own).
run_remote() {
  ssh "${SSH_OPTS[@]}" "$SSH_TARGET" bash -s -- "$@" < "$REMOTE_SCRIPT" 2>&1 | filter_remote_output
}

# ---- stages -----------------------------------------------------------------

stage_preflight() {
  echo "==> [preflight] ${SSH_TARGET}:${VPS_DEPLOY_DIR} (read-only) specs: ${SPECS[*]}"
  if [ "$DRY_RUN" = "true" ]; then
    run_remote preflight --read-only "$VPS_DEPLOY_DIR" "${SPECS[@]}" || return 1
  else
    run_remote preflight "$VPS_DEPLOY_DIR" "${SPECS[@]}" || return 1
  fi
}

stage_pre_sync() {
  echo "==> [pre-sync] snapshot of .env and compose.yaml"
  run_remote pre-sync "$VPS_DEPLOY_DIR" || return 1
}

stage_sync() {
  echo "==> [sync] rsync ${DEPLOY_ROOT}/ -> ${SSH_TARGET}:${VPS_DEPLOY_DIR}/"
  rsync -avi --delete "${RSYNC_EXCLUDES[@]}" -e "$RSYNC_RSH" "${DEPLOY_ROOT}/" "${SSH_TARGET}:${VPS_DEPLOY_DIR}/"
}

stage_sync_dry_run() {
  rsync -ani --delete "${RSYNC_EXCLUDES[@]}" -e "$RSYNC_RSH" "${DEPLOY_ROOT}/" "${SSH_TARGET}:${VPS_DEPLOY_DIR}/"
}

stage_apply() {
  echo "==> [apply] ${SPECS[*]} (skip_config_sync=${SKIP_CONFIG_SYNC})"
  run_remote apply "$VPS_DEPLOY_DIR" "$SKIP_CONFIG_SYNC" "${SPECS[@]}" || return 1
}

stage_smoke() {
  local url="${SMOKE_URL}/health/live" code rc=0
  echo "==> [smoke] GET ${url}"
  code="$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$url")" || rc=$?
  if [ "$rc" -ne 0 ] || [ "$code" != "200" ]; then
    echo "ERROR: public smoke check failed (curl exit ${rc}, HTTP ${code:-000})" >&2
    echo "The container-level health checks passed, so the services are running; the public path did not answer 200." >&2
    echo "Check DNS, the certificate and the host Nginx vhost (deploy/nginx/README.md). This step never rolls back automatically; to return to the previous version re-run with the old tag and skip_config_sync = true." >&2
    return 1
  fi
}

echo "Deploy plan: dry_run=${DRY_RUN} skip_config_sync=${SKIP_CONFIG_SYNC} smoke_url=${SMOKE_URL:-<none>} specs=${SPECS[*]}"
record validate ok

stage_preflight || fail_stage preflight
record preflight ok

if [ "$DRY_RUN" = "true" ]; then
  if [ "$SKIP_CONFIG_SYNC" = "true" ]; then
    echo "==> [dry-run] config sync skipped (--skip-config-sync)"
    record dry-run "skipped (--skip-config-sync)"
  else
    echo "==> [dry-run] rsync --dry-run: nothing is transferred and nothing on the VPS is changed"
    stage_sync_dry_run || fail_stage dry-run
    record dry-run ok
  fi
  echo "DRY_RUN_OK"
  SUCCEEDED="true"
  exit 0
fi

if [ "$SKIP_CONFIG_SYNC" = "true" ]; then
  echo "==> [pre-sync] skipped (--skip-config-sync)"
  record pre-sync "skipped (--skip-config-sync)"
  record sync "skipped (--skip-config-sync)"
else
  stage_pre_sync || fail_stage pre-sync
  record pre-sync ok
  stage_sync || fail_stage sync
  record sync ok
fi

if ! stage_apply; then
  print_recovery_guidance
  fail_stage apply
fi
record apply ok

if [ -n "$SMOKE_URL" ]; then
  stage_smoke || fail_stage smoke
  record smoke ok
else
  record smoke skipped
fi

echo "DEPLOY_RUN_OK"
SUCCEEDED="true"
