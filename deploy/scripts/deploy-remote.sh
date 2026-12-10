#!/usr/bin/env bash
# Two-phase VPS deployment script invoked via SSH stdin from `.github/workflows/backend-deploy.yml`:
#   Phase 1: bash -s -- pre-sync <VPS_DEPLOY_DIR>
#   Phase 2: bash -s -- apply <VPS_DEPLOY_DIR> <skip_config_sync:true|false> <service=tag> [...]
set -euo pipefail

PHASE="${1:-}"
RAW_DEPLOY_DIR="${2:-}"

require_tools() {
  for bin in docker rsync curl awk sha256sum realpath mktemp install; do
    if ! command -v "$bin" >/dev/null 2>&1; then
      echo "ERROR: required host tool '${bin}' is not installed on VPS" >&2
      exit 1
    fi
  done
}

resolve_and_guard_dir() {
  local raw="$1"
  if [ -z "$raw" ] || [[ "$raw" == *".."* ]] || ! [[ "$raw" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    echo "ERROR: invalid VPS_DEPLOY_DIR '${raw}'" >&2
    exit 1
  fi
  local norm home_norm
  norm="$(realpath -m "$raw")"
  home_norm="$(realpath -m "${HOME:-/root}")"
  if [ "$norm" = "/" ] || [ "$norm" = "$home_norm" ]; then
    echo "ERROR: refusing to operate on protected path '${norm}'" >&2
    exit 1
  fi
  if [ ! -f "${norm}/.env" ] || [ ! -f "${norm}/compose.yaml" ]; then
    echo "ERROR: sentinel check failed — expected existing .env and compose.yaml in '${norm}'" >&2
    exit 1
  fi
  printf '%s' "$norm"
}

compute_caddy_hashes() {
  local dir="$1"
  local caddyfile_hash="none"
  local caddy_dir_hash="none"
  if [ -f "${dir}/Caddyfile" ]; then
    caddyfile_hash="$(sha256sum "${dir}/Caddyfile" | awk '{print $1}')"
  fi
  if [ -d "${dir}/caddy" ]; then
    caddy_dir_hash="$(find "${dir}/caddy" -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | awk '{print $1}')"
  fi
  printf 'CADDYFILE_SHA=%s\nCADDY_DIR_SHA=%s\n' "$caddyfile_hash" "$caddy_dir_hash"
}

read_env_value() {
  local env_file="$1"
  local key="$2"
  awk -F= -v k="$key" '
    $0 ~ "^[[:space:]]*" k "=" {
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
  tmp="$(mktemp "${dir}/.env.tmp.XXXXXX")"
  awk -v k="$key" -v v="$value" '
    BEGIN { replaced = 0 }
    $0 ~ "^[[:space:]]*" k "=" {
      print k "=" v
      replaced = 1
      next
    }
    { print }
    END {
      if (!replaced) print k "=" v
    }
  ' "$env_file" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$env_file"
  local verified
  verified="$(read_env_value "$env_file" "$key")"
  if [ "$verified" != "$value" ]; then
    echo "ERROR: failed to verify updated ${key} in ${env_file}" >&2
    exit 1
  fi
}

# Outputs: "<env_key> <domain_key> <port> <net_suffix>"
lookup_service_meta() {
  case "$1" in
    user-server) echo "USER_SERVER_IMAGE_TAG USER_SERVER_DOMAIN 8080 user_edge_net" ;;
    analytics-server) echo "ANALYTICS_SERVER_IMAGE_TAG ANALYTICS_SERVER_DOMAIN 8081 analytics_edge_net" ;;
    *) echo "ERROR: unknown service '$1'" >&2; exit 1 ;;
  esac
}

restore_config_snapshot() {
  local dir="$1"
  local snap="${dir}/.rollback-prev"
  [ -d "$snap" ] || return 0
  echo "Restoring compose/Caddy configuration from ${snap}..."
  [ -f "${snap}/compose.yaml" ] && cp -a "${snap}/compose.yaml" "${dir}/compose.yaml"
  [ -f "${snap}/Caddyfile" ] && cp -a "${snap}/Caddyfile" "${dir}/Caddyfile"
  if [ -d "${snap}/caddy" ]; then
    rm -rf "${dir}/caddy"
    cp -a "${snap}/caddy" "${dir}/caddy"
  fi
  if [ -f "${snap}/caddy_image_name" ] && docker image inspect mono-backend-caddy:rollback-prev >/dev/null 2>&1; then
    local caddy_img
    caddy_img="$(cat "${snap}/caddy_image_name")"
    if [ -n "$caddy_img" ]; then
      docker tag mono-backend-caddy:rollback-prev "$caddy_img"
      docker compose up -d --no-deps --no-build --force-recreate caddy || true
    fi
  else
    docker compose up -d --no-deps --force-recreate caddy || true
  fi
}

validate_and_recreate_caddy() {
  local dir="$1"
  local rebuild_image="$2"
  local up_args=(up -d --no-deps --force-recreate caddy)

  if [ "$rebuild_image" = "true" ]; then
    if ! docker compose build caddy; then
      echo "ERROR: docker compose build caddy failed; restoring snapshot" >&2
      restore_config_snapshot "$dir"
      exit 1
    fi
    up_args=(up -d --no-deps --no-build --force-recreate caddy)
  fi

  if [ -f "${dir}/Caddyfile" ]; then
    local caddy_cid=""
    if [ "$rebuild_image" != "true" ]; then
      caddy_cid="$(docker compose ps -q caddy 2>/dev/null | head -n 1 || true)"
    fi
    if [ -n "$caddy_cid" ]; then
      if ! docker compose exec -T caddy caddy validate --adapter caddyfile --config - < "${dir}/Caddyfile"; then
        echo "ERROR: Caddyfile validation failed; restoring snapshot" >&2
        restore_config_snapshot "$dir"
        exit 1
      fi
    else
      if ! docker compose run --rm --no-deps -T --entrypoint caddy caddy validate --adapter caddyfile --config - < "${dir}/Caddyfile"; then
        echo "ERROR: Caddyfile validation failed; restoring snapshot" >&2
        restore_config_snapshot "$dir"
        exit 1
      fi
    fi
  fi

  if ! docker compose "${up_args[@]}"; then
    echo "ERROR: Caddy recreate failed; restoring snapshot" >&2
    restore_config_snapshot "$dir"
    exit 1
  fi
}

check_service_health() {
  local dir="$1"
  local svc="$2"
  local _env_key domain_key port net_suffix domain cid
  read -r _env_key domain_key port net_suffix <<< "$(lookup_service_meta "$svc")"
  domain="$(read_env_value "${dir}/.env" "$domain_key")"

  local initial_restarts="-1"
  local ip=""
  local ready="false"

  for _ in $(seq 1 30); do
    cid="$(docker compose ps -q "$svc" | head -n 1)"
    if [ -z "$cid" ]; then
      sleep 2
      continue
    fi

    local state_line running restarting restarts
    state_line="$(docker inspect --format '{{.State.Running}} {{.State.Restarting}} {{.RestartCount}}' "$cid")"
    read -r running restarting restarts <<< "$state_line"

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

  if [ -n "$domain" ]; then
    local smoke_ok="false"
    for _ in $(seq 1 10); do
      if curl --resolve "${domain}:443:127.0.0.1" -fsS --max-time 3 "https://${domain}/health/live" >/dev/null 2>&1; then
        smoke_ok="true"
        break
      fi
      sleep 2
    done
    if [ "$smoke_ok" != "true" ]; then
      echo "ERROR: Caddy TLS smoke check failed for https://${domain}/health/live" >&2
      return 1
    fi
  fi

  echo "Healthcheck passed for ${svc}"
  return 0
}

phase_pre_sync() {
  require_tools
  local dir snap
  dir="$(resolve_and_guard_dir "$RAW_DEPLOY_DIR")"
  snap="${dir}/.rollback-prev"

  umask 077
  rm -rf "$snap"
  install -d -m 0700 "$snap"

  cp -a "${dir}/.env" "${snap}/.env"
  cp -a "${dir}/compose.yaml" "${snap}/compose.yaml"
  [ -f "${dir}/Caddyfile" ] && cp -a "${dir}/Caddyfile" "${snap}/Caddyfile"
  [ -d "${dir}/caddy" ] && cp -a "${dir}/caddy" "${snap}/caddy"

  compute_caddy_hashes "$dir" > "${snap}/hashes.sha256"

  cd "$dir"
  local caddy_cid caddy_img
  caddy_cid="$(docker compose ps -q caddy 2>/dev/null | head -n 1 || true)"
  if [ -n "$caddy_cid" ]; then
    caddy_img="$(docker inspect --format '{{.Config.Image}}' "$caddy_cid" 2>/dev/null || true)"
    if [ -n "$caddy_img" ]; then
      docker tag "$caddy_img" mono-backend-caddy:rollback-prev
      printf '%s\n' "$caddy_img" > "${snap}/caddy_image_name"
    fi
  fi

  echo "Pre-sync snapshot ready at ${snap}"
}

phase_apply() {
  require_tools
  local skip_config_sync="${3:-false}"
  shift 3
  local specs=("$@")
  if [ "${#specs[@]}" -eq 0 ]; then
    echo "ERROR: at least one <service=tag> argument is required" >&2
    exit 1
  fi

  local dir snap
  dir="$(resolve_and_guard_dir "$RAW_DEPLOY_DIR")"
  snap="${dir}/.rollback-prev"
  cd "$dir"

  if ! docker compose config -q; then
    echo "ERROR: docker compose config -q failed after sync; restoring snapshot" >&2
    if [ "$skip_config_sync" != "true" ]; then
      restore_config_snapshot "$dir"
    fi
    exit 1
  fi

  if [ "$skip_config_sync" != "true" ] && [ -f "${snap}/hashes.sha256" ]; then
    local old_cf old_cd new_cf new_cd
    old_cf="$(read_env_value "${snap}/hashes.sha256" "CADDYFILE_SHA")"
    old_cd="$(read_env_value "${snap}/hashes.sha256" "CADDY_DIR_SHA")"
    eval "$(compute_caddy_hashes "$dir")"
    new_cf="$CADDYFILE_SHA"
    new_cd="$CADDY_DIR_SHA"

    if [ "$old_cd" != "$new_cd" ]; then
      validate_and_recreate_caddy "$dir" "true"
    elif [ "$old_cf" != "$new_cf" ]; then
      validate_and_recreate_caddy "$dir" "false"
    fi
  fi

  for spec in "${specs[@]}"; do
    local svc="${spec%%=*}"
    local new_tag="${spec#*=}"
    local env_key _domain_key _port _net_suffix old_tag image_ref
    read -r env_key _domain_key _port _net_suffix <<< "$(lookup_service_meta "$svc")"
    old_tag="$(read_env_value "${dir}/.env" "$env_key")"
    image_ref="ghcr.io/pan-z2l0ahvi/mono/${svc}:${new_tag}"

    echo "Pulling ${image_ref} before modifying .env..."
    if ! docker pull "$image_ref"; then
      echo "ERROR: failed to pull ${image_ref}" >&2
      if [ "$skip_config_sync" != "true" ]; then
        restore_config_snapshot "$dir"
      fi
      exit 1
    fi

    write_env_value_atomic "${dir}/.env" "$env_key" "$new_tag"
    if ! docker compose up -d --no-deps "$svc" || ! check_service_health "$dir" "$svc"; then
      echo "ERROR: deployment failed for ${svc}:${new_tag}; dumping last 100 log lines:" >&2
      docker compose logs --tail=100 "$svc" || true

      if [ -n "$old_tag" ]; then
        echo "Rolling back ${svc} to previous tag ${old_tag}..." >&2
        write_env_value_atomic "${dir}/.env" "$env_key" "$old_tag"
        docker pull "ghcr.io/pan-z2l0ahvi/mono/${svc}:${old_tag}" || true
        if ! docker compose up -d --no-deps "$svc" || ! check_service_health "$dir" "$svc"; then
          if [ "$skip_config_sync" != "true" ]; then
            echo "Rollback under new deploy/ config unhealthy; restoring full config snapshot..." >&2
            restore_config_snapshot "$dir"
            docker compose up -d --no-deps "$svc" || true
            check_service_health "$dir" "$svc" || true
          fi
        fi
      else
        echo "WARNING: no previous ${env_key} recorded (first-time deploy); skipping image tag rollback." >&2
        if [ "$skip_config_sync" != "true" ]; then
          restore_config_snapshot "$dir"
        fi
      fi
      exit 1
    fi
  done

  rm -rf "$snap"
  echo "Deployment succeeded and temporary rollback snapshot cleaned up."
}

case "$PHASE" in
  pre-sync) phase_pre_sync ;;
  apply) phase_apply "$@" ;;
  *)
    echo "Usage: deploy-remote.sh <pre-sync|apply> <VPS_DEPLOY_DIR> [...]" >&2
    exit 1
    ;;
esac
