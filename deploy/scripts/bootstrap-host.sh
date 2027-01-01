#!/usr/bin/env bash
# One-time, idempotent host bootstrap for the backend deployment. Runs as root
# on the VPS (Debian) from an extracted copy of this repository's deploy/ tree:
#
#   sudo deploy/scripts/bootstrap-host.sh \
#     --deploy-user mono-deploy --deploy-dir /srv/mono-backend \
#     --ssh-public-key-file ./vps_id_ed25519.pub \
#     --user-server-tag 0.1.2 --analytics-server-tag 0.1.2 \
#     --cors-allowed-origins https://app.example.com \
#     [--public-ip 203.0.113.10] [--ssh-port 22] [--no-pull]
#
# It creates the passwordless docker-group deploy user, installs the CI public
# key with `restrict`, creates the deploy directory with compose.yaml and a
# freshly generated .env (secrets are generated on this host and never
# printed), validates the compose project as the deploy user and prints the
# ordered manual follow-up steps.
#
# Exit codes: 0 = ok, 1 = failed, 2 = invalid arguments (nothing is changed).
set -euo pipefail

SELF="${BASH_SOURCE[0]}"
case "$SELF" in */*) ;; *) SELF="./${SELF}" ;; esac
DEPLOY_ROOT="$(cd "${SELF%/*}/.." && pwd -P)"
TEMPLATE_ENV="${DEPLOY_ROOT}/.env.example"
SOURCE_COMPOSE="${DEPLOY_ROOT}/compose.yaml"

PLACEHOLDER_MARKER="replace-with-"
SEMVER_RE='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
ORIGIN_RE='^https?://[A-Za-z0-9.-]+(:[0-9]+)?$'
KEYTYPE_RE='^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)$'
METADATA_BASE="http://metadata.google.internal/computeMetadata/v1"
# Groups that grant root: an account in one of them is never turned into the deploy user.
ROOT_GROUPS=" sudo wheel google-sudoers "
# Directory trees that must never become the deploy directory.
DENIED_DIR_PREFIXES="/boot /dev /etc /proc /sys /usr /bin /sbin /lib /lib32 /lib64 /run /var/run /var/lib /var/tmp /var/log /var/lock /var/cache /tmp"

DEPLOY_USER=""
DEPLOY_DIR=""
PUBKEY_FILE=""
USER_TAG=""
ANALYTICS_TAG=""
ORIGINS=""
PUBLIC_IP=""
SSH_PORT="22"
NO_PULL="false"
auth_tmp=""
compose_tmp=""
env_tmp=""

log() {
  echo "[bootstrap] $*"
}

warn() {
  echo "WARNING: $*" >&2
}

die() {
  echo "ERROR: $*" >&2
  exit 1
}

usage() {
  cat >&2 <<'EOF'
Usage: sudo deploy/scripts/bootstrap-host.sh --deploy-user <user> --deploy-dir </abs/dir>
         --ssh-public-key-file <file> --user-server-tag <semver> --analytics-server-tag <semver>
         --cors-allowed-origins <origin[,origin...]> [--public-ip <ipv4>] [--ssh-port <port>] [--no-pull]

  --deploy-user             account to create (docker group, no sudo, passwordless key login)
  --deploy-dir              absolute directory of the compose project, e.g. /srv/mono-backend
  --ssh-public-key-file     public key of the GitHub Actions deploy key (one line, no options)
  --user-server-tag         released SemVer tag to record for user-server
  --analytics-server-tag    released SemVer tag to record for analytics-server
  --cors-allowed-origins    exact frontend origins, e.g. https://app.example.com
  --public-ip               public IPv4 of this host (defaults to the GCE metadata value)
  --ssh-port                sshd port, used only to print the VPS_HOST_KEY line (default 22)
  --no-pull                 skip pulling the images as the deploy user
EOF
}

usage_error() {
  echo "ERROR: $*" >&2
  echo >&2
  usage
  exit 2
}

# True when an authorized_keys file maps the key blob under a forced command
# (options precede the key type and are comma separated).
key_file_has_forced_command() {
  awk -v blob="$1" '
    function split_quoted(text, parts,    i, c, cur, n, inq, esc) {
      n = 0
      cur = ""
      inq = 0
      esc = 0
      for (i = 1; i <= length(text); i++) {
        c = substr(text, i, 1)
        if (esc) { cur = cur c; esc = 0; continue }
        if (c == "\\" && inq) { cur = cur c; esc = 1; continue }
        if (c == "\"") { inq = !inq; cur = cur c; continue }
        if (c == "," && !inq) { parts[++n] = cur; cur = ""; continue }
        cur = cur c
      }
      parts[++n] = cur
      return n
    }
    {
      for (i = 1; i <= NF; i++) {
        if ($i == blob) {
          keytype = (i > 1) ? $(i - 1) : ""
          prefix = (i > 1) ? substr($0, 1, index($0, $i) - 1) : ""
          break
        }
      }
      sub(/[ \t]+$/, "", prefix)
      if (keytype != "" && substr(prefix, length(prefix) - length(keytype) + 1) == keytype) {
        prefix = substr(prefix, 1, length(prefix) - length(keytype))
      }
      gsub(/^[ \t]+|[ \t]+$/, "", prefix)
      n = split_quoted(prefix, parts)
      for (j = 1; j <= n; j++) {
        tok = parts[j]
        gsub(/^[ \t]+|[ \t]+$/, "", tok)
        if (tok ~ /^command=/) found = 1
      }
    }
    END { exit found ? 0 : 1 }
  ' "$2"
}

# Removes only files this run created and never calls exit: bash can hand an
# EXIT trap a stale status.
cleanup() {
  local file
  for file in "$auth_tmp" "$compose_tmp" "$env_tmp"; do
    if [ -n "$file" ] && [ -e "$file" ]; then rm -f "$file"; fi
  done
}
trap cleanup EXIT

# ---------------------------------------------------------------- arguments --

while [ "$#" -gt 0 ]; do
  case "$1" in
    --deploy-user | --deploy-dir | --ssh-public-key-file | --user-server-tag | --analytics-server-tag | --cors-allowed-origins | --public-ip | --ssh-port)
      [ -n "${2:-}" ] || usage_error "$1 requires a value"
      case "$1" in
        --deploy-user) DEPLOY_USER="$2" ;;
        --deploy-dir) DEPLOY_DIR="$2" ;;
        --ssh-public-key-file) PUBKEY_FILE="$2" ;;
        --user-server-tag) USER_TAG="$2" ;;
        --analytics-server-tag) ANALYTICS_TAG="$2" ;;
        --cors-allowed-origins) ORIGINS="$2" ;;
        --public-ip) PUBLIC_IP="$2" ;;
        --ssh-port) SSH_PORT="$2" ;;
      esac
      shift 2
      ;;
    --no-pull) NO_PULL="true"; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage_error "unknown argument '$1'" ;;
  esac
done

# ------------------------------------------------------------------ guards --
# Everything down to the "mutations" banner runs before the first change, so a
# rejected invocation leaves the host untouched.

# 1. Argument syntax, so a typo is reported as such on any account.
[ -n "$DEPLOY_USER" ] || usage_error "--deploy-user is required"
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || usage_error "--deploy-user must match ^[a-z_][a-z0-9_-]*\$ (got '${DEPLOY_USER}')"
[ "$DEPLOY_USER" != "root" ] || usage_error "--deploy-user must not be root"

[ -n "$DEPLOY_DIR" ] || usage_error "--deploy-dir is required"
while [[ "$DEPLOY_DIR" == */ && "$DEPLOY_DIR" != "/" ]]; do DEPLOY_DIR="${DEPLOY_DIR%/}"; done
if [ -z "$DEPLOY_DIR" ] || ! [[ "$DEPLOY_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || [[ "$DEPLOY_DIR" == *//* ]] ||
  [[ "$DEPLOY_DIR" == */./* || "$DEPLOY_DIR" == */. ]] || [[ "$DEPLOY_DIR" == */../* || "$DEPLOY_DIR" == */.. ]] ||
  [ "$(awk -F/ '{ print NF }' <<< "${DEPLOY_DIR#/}")" -lt 2 ]; then
  usage_error "--deploy-dir must be an absolute path of at least two components without empty, '.' or '..' parts (got '${DEPLOY_DIR}')"
fi
for prefix in $DENIED_DIR_PREFIXES; do
  case "$DEPLOY_DIR" in
    "$prefix" | "$prefix"/*) usage_error "--deploy-dir must not live under ${prefix} (got '${DEPLOY_DIR}')" ;;
  esac
done

[ -n "$PUBKEY_FILE" ] || usage_error "--ssh-public-key-file is required"
[ -f "$PUBKEY_FILE" ] || usage_error "--ssh-public-key-file '${PUBKEY_FILE}' does not exist"
[ "$(grep -c . "$PUBKEY_FILE")" -eq 1 ] || usage_error "--ssh-public-key-file must contain exactly one public key line"
PUBKEY_LINE="$(grep . "$PUBKEY_FILE" | sed 's/^[[:space:]]*//')"
PUBKEY_TYPE="${PUBKEY_LINE%%[[:space:]]*}"
PUBKEY_BLOB="$(printf '%s\n' "$PUBKEY_LINE" | awk '{ print $2 }')"
[[ "$PUBKEY_TYPE" =~ $KEYTYPE_RE ]] || usage_error "--ssh-public-key-file must hold a bare public key (<keytype> <base64> [comment]), without authorized_keys options (got first field '${PUBKEY_TYPE}')"
ssh-keygen -l -f "$PUBKEY_FILE" >/dev/null 2>&1 || usage_error "--ssh-public-key-file does not hold a valid public key (ssh-keygen -l failed)"

[ -n "$USER_TAG" ] || usage_error "--user-server-tag is required"
[[ "$USER_TAG" =~ $SEMVER_RE ]] || usage_error "--user-server-tag must be a SemVer release tag (got '${USER_TAG}')"
[ -n "$ANALYTICS_TAG" ] || usage_error "--analytics-server-tag is required"
[[ "$ANALYTICS_TAG" =~ $SEMVER_RE ]] || usage_error "--analytics-server-tag must be a SemVer release tag (got '${ANALYTICS_TAG}')"

[ -n "$ORIGINS" ] || usage_error "--cors-allowed-origins is required"
IFS=',' read -r -a ORIGIN_LIST <<< "$ORIGINS"
for origin in "${ORIGIN_LIST[@]}"; do
  [[ "$origin" =~ $ORIGIN_RE ]] || usage_error "--cors-allowed-origins entries must look like https://app.example.com (no path, wildcard or space; got '${origin}')"
done

if [ -n "$PUBLIC_IP" ]; then
  [[ "$PUBLIC_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || usage_error "--public-ip must be an IPv4 address (got '${PUBLIC_IP}')"
fi
if ! [[ "$SSH_PORT" =~ ^[0-9]{1,5}$ ]] || [ "$SSH_PORT" -lt 1 ] || [ "$SSH_PORT" -gt 65535 ]; then
  usage_error "--ssh-port must be a TCP port number (got '${SSH_PORT}')"
fi

# 2. Environment.
[ "$(id -u)" -eq 0 ] || die "bootstrap-host.sh must run as root (use sudo)"
for tool in docker openssl curl getent useradd usermod runuser ssh-keygen cmp mktemp; do
  command -v "$tool" >/dev/null 2>&1 || die "required tool '${tool}' is not installed"
done
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 plugin (docker compose) is required"
getent group docker >/dev/null 2>&1 || die "the 'docker' group does not exist; install Docker CE first (see deploy/README.md)"
[ -f "$TEMPLATE_ENV" ] && [ -f "$SOURCE_COMPOSE" ] || die "expected ${TEMPLATE_ENV} and ${SOURCE_COMPOSE} next to this script (run it from an extracted deploy/ tree)"

# 3. Host state: the account, the directory and the OS Login setting.
USER_EXISTS="false"
USER_UID=""
if getent passwd "$DEPLOY_USER" >/dev/null 2>&1; then
  USER_EXISTS="true"
  USER_UID="$(getent passwd "$DEPLOY_USER" | cut -d: -f3)"
  if ! [[ "$USER_UID" =~ ^[0-9]+$ ]] || [ "$USER_UID" -lt 1000 ]; then
    die "account '${DEPLOY_USER}' exists with uid '${USER_UID}'; the deploy user must be a regular account (uid >= 1000), not a system or administrator account"
  fi
  for group in $(id -Gn "$DEPLOY_USER"); do
    case "$ROOT_GROUPS" in
      *" ${group} "*)
        die "account '${DEPLOY_USER}' is in the privileged group '${group}'; refusing to add docker access and a CI key to an administrator account"
        ;;
    esac
  done
fi

if [ "$USER_EXISTS" = "true" ]; then
  existing_home="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
  existing_keys="${existing_home}/.ssh/authorized_keys"
  if [ -f "$existing_keys" ] && key_file_has_forced_command "$PUBKEY_BLOB" "$existing_keys"; then
    die "${existing_keys} already maps this key to a forced command; remove that line by hand before installing it as the deploy key"
  fi
fi

while IFS= read -r home; do
  if [ -n "$home" ] && [ "${home%/}" = "$DEPLOY_DIR" ]; then
    usage_error "--deploy-dir must not be a home directory (got '${DEPLOY_DIR}')"
  fi
done < <(getent passwd | cut -d: -f6)
if [ -L "$DEPLOY_DIR" ]; then
  usage_error "--deploy-dir must be a real directory, not a symlink (got '${DEPLOY_DIR}')"
fi
if [ -e "$DEPLOY_DIR" ]; then
  [ -d "$DEPLOY_DIR" ] || usage_error "--deploy-dir '${DEPLOY_DIR}' exists and is not a directory"
  if [ -n "$(ls -A "$DEPLOY_DIR")" ]; then
    owner_uid="$(ls -ldn "$DEPLOY_DIR" | awk '{ print $3 }')"
    if [ "$USER_EXISTS" != "true" ] || [ "$owner_uid" != "$USER_UID" ]; then
      die "--deploy-dir '${DEPLOY_DIR}' is not empty and is owned by uid '${owner_uid}', not by ${DEPLOY_USER}; refusing to take over an existing directory"
    fi
  fi
fi

# GCE OS Login bypasses ~/.ssh/authorized_keys entirely: the key installed
# below would never be honoured. Instance metadata overrides project metadata.
metadata_value() {
  curl -fsS --max-time 3 -H 'Metadata-Flavor: Google' "${METADATA_BASE}/$1" 2>/dev/null || true
}
oslogin_setting="$(metadata_value instance/attributes/enable-oslogin | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
if [ -z "$oslogin_setting" ]; then
  oslogin_setting="$(metadata_value project/attributes/enable-oslogin | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
fi
if [ "$oslogin_setting" = "true" ]; then
  die "OS Login is enabled for this instance or project (enable-oslogin=true), so ~/.ssh/authorized_keys is ignored. Disable it first (gcloud compute instances add-metadata <instance> --zone <zone> --metadata=enable-oslogin=FALSE, or the project-info equivalent), then re-run"
fi

# --------------------------------------------------------------- mutations --

if ! command -v rsync >/dev/null 2>&1; then
  log "Installing rsync"
  apt-get update -qq && apt-get install -y -qq rsync
fi

if [ "$USER_EXISTS" = "true" ]; then
  log "Using existing account ${DEPLOY_USER} (uid ${USER_UID})"
else
  log "Creating account ${DEPLOY_USER}"
  useradd -m -s /bin/bash "$DEPLOY_USER"
  # '*' means no usable password while the account stays unlocked, so pubkey
  # logins are accepted regardless of the UsePAM setting.
  usermod -p '*' "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"
HOME_DIR="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
GROUP_NAME="$(id -gn "$DEPLOY_USER")"
[ -n "$HOME_DIR" ] && [ -d "$HOME_DIR" ] || die "home directory for ${DEPLOY_USER} not found via getent"

# authorized_keys: one `restrict` line for the CI key; every other line is kept.
SSH_DIR="${HOME_DIR}/.ssh"
AUTH_KEYS="${SSH_DIR}/authorized_keys"
mkdir -p "$SSH_DIR"
chmod 700 "$SSH_DIR"
chown "${DEPLOY_USER}:${GROUP_NAME}" "$SSH_DIR"

# Prints the normalized options for one authorized_keys line carrying the key:
# `restrict` plus every option the line already had (so `from=`, `no-pty` and
# friends survive). Exits 3 for a forced command, which is never loosened.
normalized_key_options() {
  awk -v blob="$PUBKEY_BLOB" '
    function split_quoted(text, parts,    i, c, cur, n, inq, esc) {
      # Split on commas outside double quotes so values like
      # environment="A=1, B=2" keep their contents.
      n = 0
      cur = ""
      inq = 0
      esc = 0
      for (i = 1; i <= length(text); i++) {
        c = substr(text, i, 1)
        if (esc) { cur = cur c; esc = 0; continue }
        if (c == "\\" && inq) { cur = cur c; esc = 1; continue }
        if (c == "\"") { inq = !inq; cur = cur c; continue }
        if (c == "," && !inq) { parts[++n] = cur; cur = ""; continue }
        cur = cur c
      }
      parts[++n] = cur
      return n
    }
    NR == 1 {
      for (i = 1; i <= NF; i++) {
        if ($i == blob) {
          # Field i-1 is the key type; everything before it is the options field.
          keytype = (i > 1) ? $(i - 1) : ""
          prefix = (i > 1) ? substr($0, 1, index($0, $i) - 1) : ""
          break
        }
      }
      sub(/[ \t]+$/, "", prefix)
      if (keytype != "" && substr(prefix, length(prefix) - length(keytype) + 1) == keytype) {
        prefix = substr(prefix, 1, length(prefix) - length(keytype))
      }
      gsub(/^[ \t]+|[ \t]+$/, "", prefix)
      n = split_quoted(prefix, parts)
      for (j = 1; j <= n; j++) {
        tok = parts[j]
        gsub(/^[ \t]+|[ \t]+$/, "", tok)
        if (tok ~ /^command=/) exit 3
      }
      out = "restrict"
      seen["restrict"] = 1
      for (j = 1; j <= n; j++) {
        tok = parts[j]
        gsub(/^[ \t]+|[ \t]+$/, "", tok)
        if (tok == "" || (tok in seen)) continue
        seen[tok] = 1
        out = out "," tok
      }
      print out
    }
  '
}

key_present="false"
key_count=0
single_key_line=""
collected_options=""
if [ -f "$AUTH_KEYS" ]; then
  while IFS= read -r existing || [ -n "$existing" ]; do
    [ -n "${existing//[[:space:]]/}" ] || continue
    printf '%s\n' "$existing" | awk -v blob="$PUBKEY_BLOB" '{ for (i = 1; i <= NF; i++) if ($i == blob) found = 1 } END { exit found ? 0 : 1 }' || continue
    key_present="true"
    key_count=$((key_count + 1))
    single_key_line="$existing"
    if ! line_options="$(printf '%s\n' "$existing" | normalized_key_options)"; then
      die "${AUTH_KEYS} already maps this key to a forced command; remove that line by hand before installing it as the deploy key"
    fi
    collected_options="${collected_options}${line_options}"$'\n'
  done < "$AUTH_KEYS"
fi
merged_options="restrict"
if [ "$key_present" = "true" ]; then
  merged_options="$(printf '%s' "$collected_options" | awk '
    function split_quoted(text, parts,    i, c, cur, n, inq, esc) {
      # Split on commas outside double quotes so values like
      # environment="A=1, B=2" keep their contents.
      n = 0
      cur = ""
      inq = 0
      esc = 0
      for (i = 1; i <= length(text); i++) {
        c = substr(text, i, 1)
        if (esc) { cur = cur c; esc = 0; continue }
        if (c == "\\" && inq) { cur = cur c; esc = 1; continue }
        if (c == "\"") { inq = !inq; cur = cur c; continue }
        if (c == "," && !inq) { parts[++n] = cur; cur = ""; continue }
        cur = cur c
      }
      parts[++n] = cur
      return n
    }
    {
      n = split_quoted($0, parts)
      for (j = 1; j <= n; j++) {
        tok = parts[j]
        gsub(/^[ \t]+|[ \t]+$/, "", tok)
        if (tok == "" || (tok in seen)) continue
        seen[tok] = 1
        out = (out == "") ? tok : out "," tok
      }
    }
    END { print out }
  ')"
fi
canonical_line="${merged_options} ${PUBKEY_LINE}"
if [ "$key_count" -eq 1 ] && [ "$single_key_line" = "$canonical_line" ]; then
  log "authorized_keys already restricts this key"
  chmod 600 "$AUTH_KEYS"
  chown "${DEPLOY_USER}:${GROUP_NAME}" "$AUTH_KEYS"
else
  if [ "$key_count" -eq 1 ]; then
    warn "replacing the existing authorized_keys line for this key with '${merged_options}'"
  elif [ "$key_count" -gt 1 ]; then
    warn "collapsing ${key_count} authorized_keys lines for this key into one '${merged_options}' line"
  fi
  auth_tmp="$(mktemp "${HOME_DIR}/.authorized_keys.tmp.XXXXXX")"
  printf '%s\n' "$canonical_line" > "$auth_tmp"
  if [ -f "$AUTH_KEYS" ]; then
    while IFS= read -r existing || [ -n "$existing" ]; do
      [ -n "${existing//[[:space:]]/}" ] || continue
      if printf '%s\n' "$existing" | awk -v blob="$PUBKEY_BLOB" '{ for (i = 1; i <= NF; i++) if ($i == blob) found = 1 } END { exit found ? 0 : 1 }'; then
        continue
      fi
      printf '%s\n' "$existing" >> "$auth_tmp"
    done < "$AUTH_KEYS"
  fi
  chmod 600 "$auth_tmp"
  chown "${DEPLOY_USER}:${GROUP_NAME}" "$auth_tmp"
  mv -f "$auth_tmp" "$AUTH_KEYS"
  auth_tmp=""
  log "Installed the deploy key in ${AUTH_KEYS} with 'restrict'"
fi

# Read-only sshd audit: never edits the sshd configuration.
sshd_audit() {
  local config line value sshd_bin=""
  if command -v sshd >/dev/null 2>&1; then
    sshd_bin="$(command -v sshd)"
  elif [ -x /usr/sbin/sshd ]; then
    sshd_bin=/usr/sbin/sshd
  else
    warn "sshd not found; skipping the sshd configuration audit"
    return 0
  fi
  if ! config="$("$sshd_bin" -T 2>/dev/null)"; then
    warn "sshd -T failed; skipping the sshd configuration audit"
    return 0
  fi
  while IFS= read -r line; do
    value="${line#* }"
    case "$line" in
      pubkeyauthentication\ *)
        [ "$value" = "yes" ] || warn "sshd has pubkeyauthentication ${value}; key logins will fail"
        ;;
      authorizedkeysfile\ *)
        case " ${value} " in
          *" .ssh/authorized_keys "*) ;;
          *) warn "sshd AuthorizedKeysFile is '${value}', which does not include ~/.ssh/authorized_keys" ;;
        esac
        ;;
      allowusers\ *)
        case " ${value} " in
          *" ${DEPLOY_USER} "*) ;;
          *) warn "sshd AllowUsers does not include ${DEPLOY_USER}; the login will be refused" ;;
        esac
        ;;
      denyusers\ *)
        case " ${value} " in
          *" ${DEPLOY_USER} "*) warn "sshd DenyUsers includes ${DEPLOY_USER}; the login will be refused" ;;
        esac
        ;;
    esac
  done <<< "$config"
}
sshd_audit

# Deploy directory: owned by the deploy user, mode 750.
mkdir -p "$DEPLOY_DIR"
chmod 750 "$DEPLOY_DIR"
chown "${DEPLOY_USER}:${GROUP_NAME}" "$DEPLOY_DIR"

# Only compose.yaml is copied. .env*, overrides, certs, backups and rollback
# snapshots never leave the operator's control, and nothing is chown'ed recursively.
if ! cmp -s "$SOURCE_COMPOSE" "${DEPLOY_DIR}/compose.yaml" 2>/dev/null; then
  compose_tmp="$(mktemp "${DEPLOY_DIR}/.compose.yaml.tmp.XXXXXX")"
  cat "$SOURCE_COMPOSE" > "$compose_tmp"
  chmod 644 "$compose_tmp"
  chown "${DEPLOY_USER}:${GROUP_NAME}" "$compose_tmp"
  mv -f "$compose_tmp" "${DEPLOY_DIR}/compose.yaml"
  compose_tmp=""
  log "Installed ${DEPLOY_DIR}/compose.yaml"
else
  log "${DEPLOY_DIR}/compose.yaml is already up to date"
fi

# .env: generated once from .env.example with server-side secrets, never
# overwritten on re-runs, never printed.
ENV_FILE="${DEPLOY_DIR}/.env"
if [ -f "$ENV_FILE" ]; then
  log "${ENV_FILE} already exists; keeping it (only ownership and mode are refreshed)"
else
  pg_password="$(openssl rand -hex 24)"
  jwt_secret="$(openssl rand -hex 32)"
  grpc_token="$(openssl rand -hex 32)"
  while [ "$grpc_token" = "$jwt_secret" ]; do grpc_token="$(openssl rand -hex 32)"; done
  env_tmp="$(mktemp "${DEPLOY_DIR}/.env.tmp.XXXXXX")"
  # Secrets travel through the environment (readable by the same uid only),
  # never as awk -v arguments, which would be visible in /proc/<pid>/cmdline.
  BOOTSTRAP_PG_PASSWORD="$pg_password" BOOTSTRAP_JWT_SECRET="$jwt_secret" BOOTSTRAP_GRPC_TOKEN="$grpc_token" \
    BOOTSTRAP_USER_TAG="$USER_TAG" BOOTSTRAP_ANALYTICS_TAG="$ANALYTICS_TAG" BOOTSTRAP_ORIGINS="$ORIGINS" \
    awk '
    BEGIN {
      pg = ENVIRON["BOOTSTRAP_PG_PASSWORD"]
      jwt = ENVIRON["BOOTSTRAP_JWT_SECRET"]
      grpc = ENVIRON["BOOTSTRAP_GRPC_TOKEN"]
      user_tag = ENVIRON["BOOTSTRAP_USER_TAG"]
      analytics_tag = ENVIRON["BOOTSTRAP_ANALYTICS_TAG"]
      origins = ENVIRON["BOOTSTRAP_ORIGINS"]
    }
    $0 ~ /^POSTGRES_PASSWORD=/ { print "POSTGRES_PASSWORD=" pg; next }
    $0 ~ /^DATABASE_URL=/ { line = $0; sub(/:[^:@\/]+@/, ":" pg "@", line); print line; next }
    $0 ~ /^JWT_SECRET=/ { print "JWT_SECRET=" jwt; next }
    $0 ~ /^GRPC_INTERNAL_TOKEN=/ { print "GRPC_INTERNAL_TOKEN=" grpc; next }
    $0 ~ /^USER_SERVER_IMAGE_TAG=/ { print "USER_SERVER_IMAGE_TAG=" user_tag; next }
    $0 ~ /^ANALYTICS_SERVER_IMAGE_TAG=/ { print "ANALYTICS_SERVER_IMAGE_TAG=" analytics_tag; next }
    $0 ~ /^CORS_ALLOWED_ORIGINS=/ { print "CORS_ALLOWED_ORIGINS=" origins; next }
    { print }
  ' "$TEMPLATE_ENV" > "$env_tmp"
  chmod 600 "$env_tmp"
  chown "${DEPLOY_USER}:${GROUP_NAME}" "$env_tmp"
  mv -f "$env_tmp" "$ENV_FILE"
  env_tmp=""
  unset pg_password jwt_secret grpc_token
  log "Generated ${ENV_FILE} with fresh secrets (values are not shown)"
fi
chown "${DEPLOY_USER}:${GROUP_NAME}" "$ENV_FILE"
chmod 600 "$ENV_FILE"

# Matches what Compose's dotenv parser accepts as an assignment: optional
# leading whitespace, optional `export `, and `=` or `:` after the key.
placeholder_keys="$(awk -v marker="$PLACEHOLDER_MARKER" '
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
' "$ENV_FILE" | tr '\n' ' ')"
if [ -n "$placeholder_keys" ]; then
  die "${ENV_FILE} still carries template values ('${PLACEHOLDER_MARKER}') for: ${placeholder_keys}; replace them with real secrets by hand (values are never shown by this script)"
fi

# The deploy user must be able to use the project on its own.
runuser -u "$DEPLOY_USER" -- docker compose --project-directory "$DEPLOY_DIR" config -q ||
  die "docker compose config failed as ${DEPLOY_USER} in ${DEPLOY_DIR}"
if [ "$NO_PULL" != "true" ]; then
  log "Pulling user-server:${USER_TAG} and analytics-server:${ANALYTICS_TAG} as ${DEPLOY_USER} (also proves GHCR reachability)"
  runuser -u "$DEPLOY_USER" -- docker compose --project-directory "$DEPLOY_DIR" pull user-server analytics-server
fi

# ------------------------------------------------------- follow-up steps ---

if [ -z "$PUBLIC_IP" ]; then
  PUBLIC_IP="$(metadata_value instance/network-interfaces/0/access-configs/0/external-ip | tr -d '[:space:]')"
fi
if [ "$SSH_PORT" = "22" ]; then
  host_field="${PUBLIC_IP:-<VPS_PUBLIC_IP>}"
else
  host_field="[${PUBLIC_IP:-<VPS_PUBLIC_IP>}]:${SSH_PORT}"
fi
host_keys="$(ssh-keyscan -p "$SSH_PORT" -t ed25519,ecdsa,rsa 127.0.0.1 2>/dev/null | sed 's/^[[:space:]]*//' | awk -v h="$host_field" '$0 !~ /^#/ && NF >= 3 { $1 = h; print }' || true)"
if [ -z "$host_keys" ]; then
  host_keys="$(
    for key_file in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
      if [ -f "$key_file" ]; then printf '%s %s\n' "$host_field" "$(cat "$key_file")"; fi
    done
    true
  )"
fi

echo
echo "Bootstrap finished. Complete the following steps in order (none of them is done automatically):"
echo
echo "  1. GitHub > Settings > Environments: create 'production' FIRST and set"
echo "     Deployment branches = Selected branches > main. Only THEN add these Environment Secrets:"
echo "       VPS_HOST=${PUBLIC_IP:-<public IP of this server>}"
echo "       VPS_PORT=${SSH_PORT}"
echo "       VPS_USER=${DEPLOY_USER}"
echo "       VPS_SSH_KEY=<private key matching the public key passed to this script>"
echo "       VPS_HOST_KEY=<exactly one of the host key lines below, e.g. the ssh-ed25519 line>"
echo "       VPS_DEPLOY_DIR=${DEPLOY_DIR}"
echo
echo "     Host key lines (known_hosts format):"
if [ -n "$host_keys" ]; then
  printf '%s\n' "$host_keys" | sed 's/^/       /'
else
  echo "       <no host key could be read; run: ssh-keyscan -t ed25519 ${PUBLIC_IP:-<public IP>}>"
fi
echo
echo "  2. GCP firewall: allow tcp:${SSH_PORT} from the Internet for key-based SSH only"
echo "     (PasswordAuthentication stays disabled)."
echo
echo "  3. DNS: add the A record for api.greypan.com -> ${PUBLIC_IP:-<public IP>}. Then install the vhost in two"
echo "     phases (deploy/nginx/README.md): enable only the :80 block, 'nginx -t && systemctl reload nginx',"
echo "     issue the certificate with 'certbot certonly --webroot -w /var/www/letsencrypt -d api.greypan.com"
echo "     --cert-name api.greypan.com --key-type rsa --rsa-key-size 2048 --non-interactive', enable the"
echo "     :443 block, 'nginx -t && systemctl reload nginx'."
echo
echo "  4. GitHub > Actions > Deploy Backend: run it with dry_run = true first, then deploy for real"
echo "     (optionally with smoke_url = https://api.greypan.com)."
echo
echo "  5. Before the first public enablement: set up and verify a PostgreSQL backup for the"
echo "     user-server database (see deploy/README.md)."
echo
echo "  6. Note: containers are started with memswap_limit = mem_limit (no swap). If 'docker info'"
echo "     warns that swap limit support is disabled, the kernel needs cgroup memory+swap accounting."
echo
