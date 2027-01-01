#!/usr/bin/env bash
# Remote half of the two-phase VPS deployment, streamed over SSH stdin by
# deploy/scripts/deploy-runner.sh:
#   bash -s -- preflight [--read-only] <VPS_DEPLOY_DIR> <service=tag> [...]
#   bash -s -- pre-sync  <VPS_DEPLOY_DIR>
#   bash -s -- apply     <VPS_DEPLOY_DIR> <skip_config_sync:true|false> <service=tag> [...]
#
# bash reads this script from stdin while running it: every phase function
# detaches stdin first (exec </dev/null), and the dispatch `case` at the bottom
# must remain the last top-level statement of the file.
set -euo pipefail

PHASE="${1:-}"
READ_ONLY="false"
if [ "$PHASE" = "preflight" ] && [ "${2:-}" = "--read-only" ]; then
  READ_ONLY="true"
  shift
fi
RAW_DEPLOY_DIR="${2:-}"

IMAGE_PREFIX="ghcr.io/pan-z2l0ahvi/mono"
PROJECT_NAME="mono-backend"
PLACEHOLDER_MARKER="replace-with-"
SEMVER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
DEPLOY_LOCK_DIR=""

require_tools() {
  local bin
  for bin in docker rsync curl awk ls realpath mktemp install seq cat tail; do
    if ! command -v "$bin" >/dev/null 2>&1; then
      echo "ERROR: required host tool '${bin}' is not installed on VPS" >&2
      exit 1
    fi
  done
  if ! docker compose version >/dev/null 2>&1; then
    echo "ERROR: Docker Compose v2 plugin (docker compose) is required on VPS" >&2
    exit 1
  fi
}

# Prints the resolved deploy dir, or exits unless the directory is unambiguously
# this project's: shape guard, sentinel files, owner == current user, and the
# compose project identity. Runs before pre-sync/rsync so a wrong VPS_DEPLOY_DIR
# can never be reached by `rsync --delete`.
resolve_and_guard_dir() {
  local raw="$1"
  local norm home_norm owner_uid key name_re
  if [ -z "$raw" ] || [[ "$raw" == *".."* ]] || ! [[ "$raw" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    echo "ERROR: invalid VPS_DEPLOY_DIR '${raw}'" >&2
    exit 1
  fi
  norm="$(realpath -m "$raw")"
  home_norm="$(realpath -m "${HOME:-/root}")"
  if [ "$norm" = "/" ] || [ "$norm" = "$home_norm" ]; then
    echo "ERROR: refusing to operate on protected path '${norm}'" >&2
    exit 1
  fi
  if [ ! -f "${norm}/.env" ] || [ ! -f "${norm}/compose.yaml" ]; then
    echo "ERROR: sentinel check failed — expected existing .env and compose.yaml in '${norm}' (run bootstrap-host.sh first)" >&2
    exit 1
  fi
  owner_uid="$(ls -ldn "$norm" | awk '{print $3}')"
  if [ "$owner_uid" != "$(id -u)" ]; then
    echo "ERROR: '${norm}' is owned by uid '${owner_uid}' but this deploy runs as uid '$(id -u)'; refusing to touch a directory that does not belong to the deploy user" >&2
    exit 1
  fi
  name_re="^name:[[:space:]]*[\"']?${PROJECT_NAME}[\"']?[[:space:]]*(#.*)?\$"
  if ! grep -Eq "$name_re" "${norm}/compose.yaml"; then
    echo "ERROR: '${norm}/compose.yaml' is not the ${PROJECT_NAME} compose project (expected top-level 'name: ${PROJECT_NAME}')" >&2
    exit 1
  fi
  for key in USER_SERVER_IMAGE_TAG ANALYTICS_SERVER_IMAGE_TAG; do
    if ! grep -Eq "^[[:space:]]*(export[[:space:]]+)?${key}[[:space:]]*=" "${norm}/.env"; then
      echo "ERROR: '${norm}/.env' does not define ${key}; refusing to touch a directory that does not belong to the ${PROJECT_NAME} stack" >&2
      exit 1
    fi
  done
  printf '%s' "$norm"
}

read_env_value() {
  local env_file="$1"
  local key="$2"
  awk -F= -v k="$key" '
    $0 ~ "^[[:space:]]*(export[[:space:]]+)?" k "[[:space:]]*=" {
      sub(/^[^=]*=/, "", $0)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)
      if ((substr($0, 1, 1) == "\"" && substr($0, length($0), 1) == "\"") ||
          (substr($0, 1, 1) == "\x27" && substr($0, length($0), 1) == "\x27")) {
        $0 = substr($0, 2, length($0) - 2)
      }
      val = $0
    }
    END { printf "%s", val }
  ' "$env_file"
}

write_env_value_atomic() {
  local env_file="$1"
  local key="$2"
  local value="$3"
  local dir tmp
  dir="$(dirname "$env_file")"
  umask 077
  if ! tmp="$(mktemp "${dir}/.env.tmp.XXXXXX")"; then
    echo "ERROR: could not create a temporary file next to ${env_file}" >&2
    return 1
  fi
  if ! awk -v k="$key" -v v="$value" '
    BEGIN { replaced = 0 }
    $0 ~ "^[[:space:]]*(export[[:space:]]+)?" k "[[:space:]]*=" {
      print k "=" v
      replaced = 1
      next
    }
    { print }
    END {
      if (!replaced) print k "=" v
    }
  ' "$env_file" > "$tmp" || ! chmod 600 "$tmp" || ! mv "$tmp" "$env_file"; then
    rm -f "$tmp"
    echo "ERROR: failed to update ${key} in ${env_file}; the previous file is untouched" >&2
    return 1
  fi
  local verified
  verified="$(read_env_value "$env_file" "$key")"
  if [ "$verified" != "$value" ]; then
    echo "ERROR: failed to verify updated ${key} in ${env_file}" >&2
    return 1
  fi
}

# A .env that still carries template values is rejected before any change:
# the placeholders in .env.example are long enough to pass service startup
# validation, so only this gate keeps public template secrets off production.
reject_placeholder_env() {
  local env_file="$1"
  local keys
  # Matches what Compose's dotenv parser accepts as an assignment: optional
  # leading whitespace, optional `export `, and `=` or `:` after the key.
  keys="$(awk -v marker="$PLACEHOLDER_MARKER" '
    {
      line = $0
      sub(/^[[:space:]]+/, "", line)
      if (line ~ /^#/) next
      if (line ~ /^export[[:space:]]+/) sub(/^export[[:space:]]+/, "", line)
      if (line !~ /^[A-Za-z_][A-Za-z0-9_]*[[:space:]]*[:=]/) next
      key = line
      sub(/[[:space:]]*[:=].*$/, "", key)
      value = line
      sub(/^[^:=]*[:=]/, "", value)
      if (index(value, marker)) print key
    }
  ' "$env_file" | tr '\n' ' ')"
  if [ -n "$keys" ]; then
    echo "ERROR: ${env_file} still contains placeholder values ('${PLACEHOLDER_MARKER}') for: ${keys}" >&2
    echo "ERROR: generate real secrets on the VPS (see deploy/README.md); nothing was changed" >&2
    exit 1
  fi
}

# Outputs: "<env_key> <port> <net_suffix> <infra_dep>"
lookup_service_meta() {
  case "$1" in
    user-server) echo "USER_SERVER_IMAGE_TAG 8080 user_edge_net postgres" ;;
    analytics-server) echo "ANALYTICS_SERVER_IMAGE_TAG 8081 analytics_edge_net -" ;;
    *) echo "ERROR: unknown service '$1'" >&2; exit 1 ;;
  esac
}

# Validates "<service>=<semver>" and prints "<svc> <tag> <env_key> <port> <net_suffix> <infra_dep>".
spec_meta() {
  local spec="$1"
  local svc tag meta
  svc="${spec%%=*}"
  tag="${spec#*=}"
  if ! [[ "$tag" =~ $SEMVER_RE ]]; then
    echo "ERROR: invalid SemVer tag '${tag}' in '${spec}'" >&2
    exit 1
  fi
  meta="$(lookup_service_meta "$svc")" || exit 1
  echo "${svc} ${tag} ${meta}"
}

restore_compose_snapshot() {
  local dir="$1"
  local snap="${dir}/.rollback-prev"
  if [ ! -d "$snap" ]; then
    return 0
  fi
  echo "Restoring previous compose.yaml from ${snap}..."
  if [ -f "${snap}/compose.yaml" ]; then
    cp -a "${snap}/compose.yaml" "${dir}/compose.yaml"
  fi
  return 0
}

# Returns 0 when an apply must be considered in progress. An empty or
# non-numeric PID is treated as live (fail-closed): the window between
# mkdir(2) and writing the PID must not let a second apply in.
lock_is_live() {
  local lock="$1"
  local pid
  pid="$(cat "${lock}/pid" 2>/dev/null || true)"
  case "$pid" in
    '' | *[!0-9]*) return 0 ;;
  esac
  kill -0 "$pid" 2>/dev/null
}

acquire_deploy_lock() {
  local dir="$1"
  local lock="${dir}/.deploy.lock"
  local pid
  if mkdir "$lock" 2>/dev/null; then
    rm -rf "${lock}".stale.*
    printf '%s\n' "$$" > "${lock}/pid"
    DEPLOY_LOCK_DIR="$lock"
    trap 'rm -rf "$DEPLOY_LOCK_DIR"' EXIT
    return 0
  fi
  if lock_is_live "$lock"; then
    pid="$(cat "${lock}/pid" 2>/dev/null || true)"
    echo "ERROR: another apply appears to be in progress (lock ${lock}, pid ${pid:-unknown}); inspect with dry_run and only remove the lock after verifying no deploy is running" >&2
    return 1
  fi
  echo "WARNING: taking over stale deploy lock at ${lock}"
  # Rename (atomic) before recreating, so two concurrent takeovers cannot both win.
  local stale="${lock}.stale.$$"
  if ! mv "$lock" "$stale" 2>/dev/null; then
    echo "ERROR: another process took over the stale deploy lock at ${lock}" >&2
    return 1
  fi
  if mkdir "$lock" 2>/dev/null; then
    rm -rf "${lock}".stale.*
    printf '%s\n' "$$" > "${lock}/pid"
    DEPLOY_LOCK_DIR="$lock"
    trap 'rm -rf "$DEPLOY_LOCK_DIR"' EXIT
    return 0
  fi
  rm -rf "$stale"
  echo "ERROR: failed to acquire deploy lock at ${lock}" >&2
  return 1
}

container_image_tag() {
  local img
  img="$(docker inspect --format '{{.Config.Image}}' "$1" 2>/dev/null || true)"
  printf '%s' "${img##*:}"
}

container_state() {
  docker inspect --format '{{.State.Status}} restarting={{.State.Restarting}} restarts={{.RestartCount}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2>/dev/null || true
}

report_lock() {
  local dir="$1"
  local lock="${dir}/.deploy.lock"
  local pid
  if [ ! -d "$lock" ]; then
    return 0
  fi
  pid="$(cat "${lock}/pid" 2>/dev/null || true)"
  if lock_is_live "$lock"; then
    if [ "$READ_ONLY" = "true" ]; then
      echo "WARNING: another apply appears to be in progress (lock ${lock}, pid ${pid:-unknown}); this dry run stays read-only"
    else
      echo "ERROR: another apply appears to be in progress (lock ${lock}, pid ${pid:-unknown}); wait for it to finish or inspect with dry_run" >&2
      exit 1
    fi
  else
    echo "WARNING: stale deploy lock found at ${lock} (pid ${pid:-unknown} is not running); the next apply takes it over"
  fi
}

report_ports() {
  local dir="$1"
  local svc _env_key port _net_suffix _dep cid listeners meta
  if ! command -v ss >/dev/null 2>&1; then
    echo "Port check: ss not available, skipped"
    return 0
  fi
  for svc in user-server analytics-server; do
    meta="$(lookup_service_meta "$svc")" || return 1
    read -r _env_key port _net_suffix _dep <<< "$meta"
    listeners="$(ss -ltn 2>/dev/null | awk -v suffix=":${port}" 'substr($4, length($4) - length(suffix) + 1) == suffix { print $4 }' | tr '\n' ' ')"
    [ -n "$listeners" ] || continue
    cid="$(cd "$dir" && docker compose ps -q "$svc" | sed -n '1p')"
    if [ -n "$cid" ]; then
      echo "Port ${port}: used by the ${svc} container (${listeners})"
    else
      echo "WARNING: port ${port} is already used by another process (${listeners}); docker compose up for ${svc} will fail with 'address already in use'"
    fi
  done
}

report_resources() {
  local dir="$1"
  echo "--- resources (informational) ---"
  if command -v free >/dev/null 2>&1; then
    free -m | sed -n '1,3p' || true
  fi
  df -h "$dir" | tail -n 1 || true
  docker system df 2>/dev/null | sed -n '1,5p' || true
}

check_service_health() {
  local svc="$1"
  local _env_key port net_suffix _dep cid ip="" meta
  local ready="false"
  local initial_restarts="-1"
  local state_line running restarting restarts
  # `read ... <<< "$(cmd)"` would swallow a failing cmd; validate the lookup first.
  meta="$(lookup_service_meta "$svc")" || return 1
  read -r _env_key port net_suffix _dep <<< "$meta"

  for _ in $(seq 1 30); do
    cid="$(docker compose ps -a -q "$svc" | sed -n '1p')"
    if [ -z "$cid" ]; then
      sleep 2
      continue
    fi

    state_line="$(docker inspect --format '{{.State.Running}} {{.State.Restarting}} {{.RestartCount}}' "$cid" 2>/dev/null)" || {
      sleep 2
      continue
    }
    read -r running restarting restarts <<< "$state_line"
    case "$restarts" in
      '' | *[!0-9]*) restarts=0 ;;
    esac

    if [ "$initial_restarts" = "-1" ]; then
      initial_restarts="$restarts"
    fi
    if [ "$restarting" = "true" ] || [ "$restarts" -gt "$initial_restarts" ]; then
      echo "ERROR: ${svc} entered crash-loop (running=${running}, restarting=${restarting}, restarts=${restarts})" >&2
      return 1
    fi
    if [ "$running" != "true" ]; then
      sleep 2
      continue
    fi

    ip="$(docker inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{printf "%s=%s\n" $k $v.IPAddress}}{{end}}' "$cid" | awk -F= -v suf="$net_suffix" '$1 == suf || $1 ~ ("_" suf "$") { print $2; exit }')"
    if [ -z "$ip" ]; then
      sleep 2
      continue
    fi

    if curl -fsS --max-time 2 "http://${ip}:${port}/health/live" >/dev/null 2>&1 && \
       curl -fsS --max-time 2 "http://${ip}:${port}/health/ready" >/dev/null 2>&1; then
      ready="true"
      break
    fi
    sleep 2
  done

  if [ "$ready" != "true" ]; then
    if [ -z "$ip" ]; then
      echo "ERROR: timed out resolving container IP on *_${net_suffix} for ${svc}" >&2
    else
      echo "ERROR: internal /health/live + /health/ready timed out for ${svc}" >&2
    fi
    return 1
  fi

  echo "Healthcheck passed for ${svc}"
  return 0
}

ensure_infra_dependency() {
  # Starts (never recreates) the profile-gated dependency when its profile is
  # active, so `up -d --no-deps <svc>` never races a cold database.
  local dep="$1"
  local svc="$2"
  if [ "$dep" = "-" ]; then
    return 0
  fi
  if docker compose config --services | grep -Fx "$dep" >/dev/null; then
    echo "Ensuring ${dep} is running for ${svc} (no recreate)..."
    docker compose up -d --no-deps --no-recreate --wait --wait-timeout 60 "$dep"
  fi
}

phase_preflight() {
  exec </dev/null
  require_tools
  shift 2
  if [ "$#" -eq 0 ]; then
    echo "Usage: preflight [--read-only] <VPS_DEPLOY_DIR> <service=tag> [...]" >&2
    exit 1
  fi
  local specs=("$@")
  local dir
  dir="$(resolve_and_guard_dir "$RAW_DEPLOY_DIR")"
  cd "$dir"
  reject_placeholder_env "${dir}/.env"

  echo "Deploy directory: ${dir}"
  echo "Docker: $(docker version --format 'client {{.Client.Version}} / server {{.Server.Version}}' 2>/dev/null || echo unknown)"
  echo "Compose: $(docker compose version --short 2>/dev/null || docker compose version 2>/dev/null | sed -n '1p')"
  if ! docker compose config -q; then
    echo "ERROR: docker compose config -q failed in ${dir}" >&2
    exit 1
  fi
  echo "Compose config: ok"
  report_ports "$dir"
  report_lock "$dir"
  if [ -f "${dir}/.deploy.log" ]; then
    echo "--- last 30 lines of the previous apply log (${dir}/.deploy.log) ---"
    tail -n 30 "${dir}/.deploy.log" || true
    echo "--- end of log ---"
  fi
  if [ -d "${dir}/.rollback-prev" ]; then
    echo "WARNING: leftover rollback snapshot ${dir}/.rollback-prev (a previous deploy may have been interrupted); snapshot tags: user-server=$(read_env_value "${dir}/.rollback-prev/.env" USER_SERVER_IMAGE_TAG) analytics-server=$(read_env_value "${dir}/.rollback-prev/.env" ANALYTICS_SERVER_IMAGE_TAG)"
  fi
  report_resources "$dir"

  local spec svc tag env_key _port _net_suffix dep image_ref env_tag cid running_tag meta
  for spec in "${specs[@]}"; do
    meta="$(spec_meta "$spec")" || exit 1
    read -r svc tag env_key _port _net_suffix dep <<< "$meta"
    image_ref="${IMAGE_PREFIX}/${svc}:${tag}"
    if ! docker manifest inspect "$image_ref" >/dev/null 2>&1; then
      echo "ERROR: image ${image_ref} is not pullable from this host (missing tag, private package, or registry unreachable)" >&2
      exit 1
    fi
    env_tag="$(read_env_value "${dir}/.env" "$env_key")"
    cid="$(docker compose ps -a -q "$svc" | sed -n '1p')"
    if [ -z "$cid" ]; then
      echo "${svc}: env_tag=${env_tag:-<unset>} target=${tag} container=none image=${image_ref} pullable=yes"
    else
      running_tag="$(container_image_tag "$cid")"
      echo "${svc}: env_tag=${env_tag:-<unset>} target=${tag} container=[$(container_state "$cid")] running_image_tag=${running_tag} image=${image_ref} pullable=yes"
      if [ "$running_tag" != "$env_tag" ]; then
        echo "WARNING: ${svc} .env tag (${env_tag:-<unset>}) differs from the running image tag (${running_tag}); a previous deploy may have been interrupted"
      fi
    fi
  done

  echo "PREFLIGHT_OK"
}

phase_pre_sync() {
  exec </dev/null
  require_tools
  local dir snap
  dir="$(resolve_and_guard_dir "$RAW_DEPLOY_DIR")"
  snap="${dir}/.rollback-prev"

  umask 077
  rm -rf "$snap"
  install -d -m 0700 "$snap"

  cp -a "${dir}/.env" "${snap}/.env"
  cp -a "${dir}/compose.yaml" "${snap}/compose.yaml"

  echo "Pre-sync snapshot ready at ${snap}"
}

# Runs inside the apply subshell: `exit 1` ends the deploy attempt, the outer
# shell replays the log and releases the lock.
apply_inner() {
  local dir="$1"
  local skip_config_sync="$2"
  shift 2
  local specs=("$@")
  local synced="false"
  local deployed_ok=""
  local snap="${dir}/.rollback-prev"
  local spec svc new_tag old_tag env_key _port _net_suffix dep image_ref reason meta

  if [ "$skip_config_sync" != "true" ]; then
    synced="true"
  fi

  if ! docker compose config -q; then
    echo "ERROR: docker compose config -q failed after sync" >&2
    restore_compose_snapshot "$dir"
    exit 1
  fi

  for spec in "${specs[@]}"; do
    meta="$(spec_meta "$spec")" || exit 1
    read -r svc new_tag env_key _port _net_suffix dep <<< "$meta"
    old_tag="$(read_env_value "${dir}/.env" "$env_key")"
    image_ref="${IMAGE_PREFIX}/${svc}:${new_tag}"
    if [ "$old_tag" = "$new_tag" ]; then
      echo "NOTE: ${svc} target tag ${new_tag} equals the tag currently recorded in .env (config or idempotent redeploy); rollback to another image will not be possible."
    fi

    echo "Pulling ${image_ref} before modifying .env..."
    if ! docker pull "$image_ref"; then
      echo "ERROR: failed to pull ${image_ref}" >&2
      if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
        restore_compose_snapshot "$dir"
      fi
      exit 1
    fi

    if ! ensure_infra_dependency "$dep" "$svc"; then
      echo "ERROR: failed to bring up dependency ${dep} for ${svc}" >&2
      if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
        restore_compose_snapshot "$dir"
      fi
      exit 1
    fi

    if ! write_env_value_atomic "${dir}/.env" "$env_key" "$new_tag"; then
      echo "ERROR: could not record ${new_tag} for ${svc} in .env; the service was not started" >&2
      if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
        restore_compose_snapshot "$dir"
      fi
      exit 1
    fi
    if ! docker compose up -d --no-deps "$svc" || ! check_service_health "$svc"; then
      echo "ERROR: deployment failed for ${svc}:${new_tag}; dumping last 100 log lines:" >&2
      docker compose logs --tail=100 "$svc" || true

      if [ -n "$old_tag" ] && [ "$old_tag" != "$new_tag" ]; then
        echo "Rolling back ${svc} to previous tag ${old_tag}..." >&2
        if ! write_env_value_atomic "${dir}/.env" "$env_key" "$old_tag"; then
          echo "ERROR: could not write the previous tag ${old_tag} back to .env" >&2
          if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
            restore_compose_snapshot "$dir"
          fi
          docker compose stop "$svc" || true
          echo "ROLLBACK_UNAVAILABLE ${svc}=${new_tag} reason=rollback-write-failed: the previous tag could not be recorded; container stopped" >&2
          exit 1
        fi
        docker pull "${IMAGE_PREFIX}/${svc}:${old_tag}" || true
        if docker compose up -d --no-deps "$svc" && check_service_health "$svc"; then
          echo "ROLLED_BACK ${svc}=${old_tag}"
          exit 1
        fi
        if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
          echo "Rollback under new deploy/ config unhealthy; restoring previous compose.yaml..." >&2
          restore_compose_snapshot "$dir"
          docker compose up -d --no-deps "$svc" || true
          if check_service_health "$svc"; then
            echo "ROLLED_BACK ${svc}=${old_tag} (previous compose.yaml restored)"
            exit 1
          fi
        fi
        echo "ROLLBACK_UNHEALTHY ${svc}: previous tag ${old_tag} is not healthy either; manual recovery required (see deploy/README.md)" >&2
        exit 1
      fi

      # No usable previous image: either a first deploy, or the same tag
      # redeployed after a config change. Try the previous compose.yaml first
      # so a config-only regression does not turn into an avoidable outage.
      if [ "$synced" = "true" ] && [ -z "$deployed_ok" ]; then
        echo "No previous image to roll back to; restoring previous compose.yaml for ${svc}..." >&2
        restore_compose_snapshot "$dir"
        if docker compose up -d --no-deps "$svc" && check_service_health "$svc"; then
          echo "CONFIG_ROLLED_BACK ${svc}=${new_tag} (previous compose.yaml restored)"
          exit 1
        fi
      fi
      docker compose stop "$svc" || true
      if [ -z "$old_tag" ]; then
        reason="no-previous-tag"
      else
        reason="target-equals-current"
      fi
      echo "ROLLBACK_UNAVAILABLE ${svc}=${new_tag} reason=${reason}: no previous image to roll back to; container stopped" >&2
      exit 1
    fi

    deployed_ok="${deployed_ok} ${svc}"
    echo "DEPLOYED ${svc}=${new_tag} previous=${old_tag:-<unset>}"
  done

  rm -rf "$snap"
  echo "DEPLOY_OK"
}

phase_apply() {
  exec </dev/null
  require_tools
  local skip_config_sync="${3:-false}"
  shift 3
  if [ "$#" -eq 0 ]; then
    echo "Usage: apply <VPS_DEPLOY_DIR> <skip_config_sync:true|false> <service=tag> [...]" >&2
    exit 1
  fi
  local specs=("$@")
  local dir log rc=0 spec
  dir="$(resolve_and_guard_dir "$RAW_DEPLOY_DIR")"
  cd "$dir"
  chmod 750 "$dir"
  reject_placeholder_env "${dir}/.env"
  # Validate every spec before taking the lock, so bad input never even
  # creates lock/log state and its error reaches stderr directly.
  for spec in "${specs[@]}"; do
    spec_meta "$spec" >/dev/null || exit 1
  done
  acquire_deploy_lock "$dir"

  # The apply log lands on disk first and is replayed afterwards, so a dropped
  # SSH session cannot kill the deploy half-way through: without a PTY there is
  # no SIGHUP, and nothing is written to the SSH pipe until the replay. If the
  # pipe is already gone the replay of the log (and the lock release that
  # follows) may be cut short; the lock then holds a dead pid, which the next
  # preflight reports as stale and the next apply takes over.
  log="${dir}/.deploy.log"
  umask 077
  : > "$log"
  chmod 600 "$log"
  exec 3>&1 4>&2
  exec >"$log" 2>&1
  set +e
  (
    set -euo pipefail
    apply_inner "$dir" "$skip_config_sync" "${specs[@]}"
  )
  rc=$?
  set -e
  exec >&3 2>&4
  cat "$log"
  echo "APPLY_EXIT=${rc}"
  return "$rc"
}

case "$PHASE" in
  preflight) phase_preflight "$@" ;;
  pre-sync) phase_pre_sync "$@" ;;
  apply) phase_apply "$@" ;;
  *)
    echo "Usage: deploy-remote.sh <preflight|pre-sync|apply> [--read-only] <VPS_DEPLOY_DIR> [...]" >&2
    exit 1
    ;;
esac
