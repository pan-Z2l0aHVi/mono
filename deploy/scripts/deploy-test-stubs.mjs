// cspell:ignore AAAAC AAAAI nistp drwxr toks
// Shared command stubs for the deploy script tests (deploy-remote.test.mjs /
// deploy-runner.test.mjs). The stubs mirror the slice of docker/curl/ssh/rsync
// behavior the deploy scripts rely on — exit codes, output shapes, the
// container → network mapping, and the SSH flags — so a wrong assumption in a
// script (for example reading the wrong network suffix, or adding `ssh -n`)
// fails the test instead of passing.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const DOCKER_STUB = `#!/usr/bin/env bash
# Stub for the docker CLI. Every invocation is appended to docker.log; behavior
# is driven by STUB_* environment variables. Unknown commands exit 125 like docker.
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
printf '%s\\n' "$*" >> "\${state_dir}/docker.log"
fail_pull_tag="\${STUB_FAIL_PULL_TAG:-}"
fail_manifest_tag="\${STUB_FAIL_MANIFEST_TAG:-}"
case "$1" in
  compose)
    # Global options carry a value here (--project-directory <dir>); skip them.
    shift
    while [[ "\${1:-}" == --* ]]; do shift 2; done
    case "$1" in
      version)
        if [ "\${2:-}" = "--short" ]; then echo "2.39.0"; else echo "Docker Compose version v2.39.0"; fi
        ;;
      config)
        if [ "\${2:-}" = "--services" ]; then
          if [ -n "\${STUB_SERVICES:-}" ]; then printf '%s\\n' $STUB_SERVICES; else printf '%s\\n' user-server analytics-server postgres; fi
        fi
        [ "\${STUB_FAIL_CONFIG:-}" = "1" ] && exit 1
        exit 0
        ;;
      ps)
        # docker compose ps [-a] -q <service>: without -a only running containers;
        # STUB_STOPPED_SERVICES names services whose container exists but is stopped.
        target="\${!#}"
        running_only=true
        for arg in "$@"; do [ "$arg" = "-a" ] && running_only=false; done
        if [ -e "\${state_dir}/container-$target" ]; then
          if [ "$running_only" = "false" ] || [[ "\${STUB_STOPPED_SERVICES:-}" != *"$target"* ]]; then echo "stub-$target"; fi
        fi
        exit 0
        ;;
      up)
        # docker compose up -d --no-deps [--no-recreate --wait --wait-timeout 60] <target>
        target="\${!#}"
        if [ "\${STUB_FAIL_UP_ONCE:-}" = "$target" ] && [ ! -f "\${state_dir}/up-failed-$target" ]; then
          : > "\${state_dir}/up-failed-$target"
          exit 1
        fi
        [ "\${STUB_FAIL_UP_TARGET:-}" = "$target" ] && exit 1
        : > "\${state_dir}/container-$target"
        exit 0
        ;;
      stop | logs | down | pull) exit 0 ;;
      *) echo "stub docker: unsupported compose subcommand: $*" >&2; exit 125 ;;
    esac
    ;;
  inspect)
    fmt="$3"
    cid="$4"
    case "$cid" in
      stub-user-server) svc=user-server; running_tag="\${STUB_RUNNING_TAG_USER_SERVER:-0.0.0-stub}" ;;
      stub-analytics-server) svc=analytics-server; running_tag="\${STUB_RUNNING_TAG_ANALYTICS_SERVER:-0.0.0-stub}" ;;
      *) echo "stub docker: unknown container id '$cid'" >&2; exit 1 ;;
    esac
    case "$fmt" in
      *State.Status*) printf 'running restarting=%s restarts=%s health=none\\n' "\${STUB_RESTARTING:-false}" "\${STUB_RESTARTS:-0}" ;;
      *RestartCount*) printf 'true %s %s\\n' "\${STUB_RESTARTING:-false}" "\${STUB_RESTARTS:-0}" ;;
      *Config.Image*) echo "ghcr.io/pan-z2l0ahvi/mono/\${svc}:\${running_tag}" ;;
      *Networks*)
        case "$svc" in
          user-server) printf 'user_edge_net=127.0.0.1\\ndb_net=172.28.12.3\\ngrpc_net=172.28.13.3\\n' ;;
          analytics-server) echo 'analytics_edge_net=127.0.0.1' ;;
        esac
        ;;
      *) echo "stub docker: unsupported inspect format: $fmt" >&2; exit 125 ;;
    esac
    ;;
  pull)
    tag="\${2##*:}"
    printf '%s\\n' "$tag" >> "\${state_dir}/pull.log"
    [ -n "$fail_pull_tag" ] && [ "$tag" = "$fail_pull_tag" ] && exit 1
    exit 0
    ;;
  manifest)
    tag="\${3##*:}"
    [ -n "$fail_manifest_tag" ] && [ "$tag" = "$fail_manifest_tag" ] && exit 1
    exit 0
    ;;
  version)
    echo "client 27.0.0 / server 27.0.0"
    # Extra line replayed into the runner's log (workflow-command injection drills).
    if [ -n "\${STUB_DOCKER_VERSION_NOTE:-}" ]; then echo "$STUB_DOCKER_VERSION_NOTE"; fi
    ;;
  system) echo "TYPE TOTAL ACTIVE SIZE RECLAIMABLE" ;;
  *) echo "stub docker: unsupported command: $*" >&2; exit 125 ;;
esac
`

// Rewrites the in-container service ports to the test HTTP servers, then runs
// the real curl so the health probes still cross a real socket.
const CURL_SHIM = `#!/usr/bin/env bash
args=()
for arg in "$@"; do
  arg="\${arg/:8080/:$STUB_PORT_USER}"
  arg="\${arg/:8081/:$STUB_PORT_ANALYTICS}"
  args+=("$arg")
done
exec "$STUB_REAL_CURL" "\${args[@]}"
`

// The health poll sleeps 2s × 30 between probes; the tests need no real waiting.
const SLEEP_SHIM = `#!/usr/bin/env bash
exit 0
`

// macOS realpath has no -m; resolve the longest existing prefix with cd -P and
// append the remainder lexically.
const REALPATH_SHIM = `#!/usr/bin/env bash
if [ "$1" != "-m" ]; then exec "$STUB_REAL_REALPATH" "$@"; fi
input="$2"
case "$input" in
  /*) ;;
  *) input="$PWD/$input" ;;
esac
prefix="$input"
rest=""
while [ ! -e "$prefix" ]; do
  rest="/$(basename "$prefix")$rest"
  prefix="$(dirname "$prefix")"
done
resolved="$(cd "$prefix" 2>/dev/null && pwd -P)" || exit 1
printf '%s%s\\n' "$resolved" "$rest"
`

// Lets a scenario pretend the deploy directory belongs to another uid.
const LS_SHIM = `#!/usr/bin/env bash
if [ "$1" = "-ldn" ] && [ -n "\${STUB_DIR_OWNER_UID:-}" ]; then
  printf 'drwxr-x--- 2 %s 1000 4096 Jan 1 00:00 %s\\n' "$STUB_DIR_OWNER_UID" "$2"
  exit 0
fi
exec "$STUB_REAL_LS" "$@"
`

// Lets a scenario force a `mktemp` failure (write_env_value_atomic must fail cleanly).
const MKTEMP_SHIM = `#!/usr/bin/env bash
if [ "\${STUB_FAIL_MKTEMP:-}" = "1" ]; then
  echo "mktemp stub: forced failure" >&2
  exit 1
fi
exec "$STUB_REAL_MKTEMP" "$@"
`

// Counts mv calls targeting .env and fails from STUB_FAIL_ENV_WRITE_AFTER on,
// so the second (rollback) write can be made to fail while the first succeeds.
const MV_SHIM = `#!/usr/bin/env bash
dest="\${!#}"
case "$dest" in
  *.env)
    if [ -n "\${STUB_FAIL_ENV_WRITE_AFTER:-}" ]; then
      count_file="\${STUB_STATE_DIR}/env-mv-count"
      count=0
      [ -f "$count_file" ] && count="$(cat "$count_file")"
      count=$((count + 1))
      printf '%s\n' "$count" > "$count_file"
      if [ "$count" -ge "$STUB_FAIL_ENV_WRITE_AFTER" ]; then
        echo "mv stub: forced failure on env write \${count}" >&2
        exit 1
      fi
    fi
    ;;
esac
exec "$STUB_REAL_MV" "$@"
`

// Lets a scenario force a `cp` failure (apply_inner must not swallow it).
const CP_SHIM = `#!/usr/bin/env bash
if [ "\${STUB_FAIL_CP:-}" = "1" ]; then
  echo "cp stub: forced failure" >&2
  exit 1
fi
exec "$STUB_REAL_CP" "$@"
`

// Only installed when a scenario needs it (macOS has no ss).
const SS_SHIM = `#!/usr/bin/env bash
echo "State Recv-Q Send-Q Local Address:Port Peer Address:Port Process"
for port in \${STUB_SS_LISTEN_PORTS:-}; do
  echo "LISTEN 0 4096 127.0.0.1:$port 0.0.0.0:*"
done
`

// Stub for the ssh client as deploy-runner.sh invokes it: `bash -s -- <phase
// args>`. It is executed locally with stdin inherited, which replays the exact
// transport (deploy-remote.sh on stdin). Option checks fail loudly, so a wrong
// SSH flag turns the test red instead of passing silently.
const SSH_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
fail() { echo "ssh stub: $*" >&2; exit 255; }
mode_of() { if [ "$(uname -s)" = "Darwin" ]; then stat -f %Lp "$1"; else stat -c %a "$1"; fi; }
key="" known_hosts="" port="" opts=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -i) key="$2"; shift 2 ;;
    -p) port="$2"; shift 2 ;;
    -o)
      case "$2" in UserKnownHostsFile=*) known_hosts="\${2#UserKnownHostsFile=}" ;; esac
      opts="$opts $2"
      shift 2
      ;;
    -n | -t | -tt) fail "runner must not pass '$1'" ;;
    -*) fail "unexpected option '$1'" ;;
    *) break ;;
  esac
done
target="$1"
shift
[ -n "$key" ] || fail "no -i identity file"
[ -n "$known_hosts" ] || fail "no UserKnownHostsFile"
for opt in StrictHostKeyChecking=yes IdentitiesOnly=yes BatchMode=yes ConnectTimeout=15 ServerAliveInterval=15 ServerAliveCountMax=4; do
  case " $opts " in
    *" $opt "*) ;;
    *) fail "missing -o $opt" ;;
  esac
done
key_dir="$(dirname "$key")"
[ -d "$key_dir" ] || fail "key directory missing"
[ "$(mode_of "$key_dir")" = "700" ] || fail "key directory mode is $(mode_of "$key_dir"), want 700"
[ "$(mode_of "$key")" = "600" ] || fail "key file mode is $(mode_of "$key"), want 600"
[ "$(mode_of "$known_hosts")" = "600" ] || fail "known_hosts mode is $(mode_of "$known_hosts"), want 600"
head -c 11 "$key" | grep -q -- '-----BEGIN' || fail "key file does not start with a PEM header"
key_fp="$(ssh-keygen -l -f "$key" 2>/dev/null | awk '{ print $2 }')"
[ -n "$key_fp" ] || fail "key file is not a valid private key"
printf 'target=%s|port=%s|key_fp=%s|key_dir=%s|cmd=%s\\n' "$target" "$port" "$key_fp" "$key_dir" "$*" >> "\${state_dir}/ssh.log"
printf 'ssh %s\\n' "$*" >> "\${state_dir}/transport.log"
[ "$1" = "bash" ] || fail "unexpected remote command '$*'"
exec "$@"
`

// Stub for rsync as deploy-runner.sh invokes it: records the invocation,
// checks the -e ssh command, rewrites user@host:/dir to a sandbox directory
// and runs the real rsync, so --delete and the exclude list keep their real
// semantics.
const RSYNC_SHIM = `#!/usr/bin/env bash
set -u
# A local copy still re-executes "rsync --server" through PATH; let it through.
if [ "\${1:-}" = "--server" ]; then exec "$STUB_REAL_RSYNC" "$@"; fi
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
root="\${STUB_SANDBOX_ROOT:?STUB_SANDBOX_ROOT is required}"
fail() { echo "rsync stub: $*" >&2; exit 255; }
printf '%s\\n' "$*" >> "\${state_dir}/rsync.log"
printf 'rsync %s\\n' "$*" >> "\${state_dir}/transport.log"
rsh=""
args=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    -e) rsh="$2"; shift 2 ;;
    --rsh=*) rsh="\${1#--rsh=}"; shift ;;
    *) args+=("$1"); shift ;;
  esac
done
[ -n "$rsh" ] || fail "rsync was called without -e ssh"
# shellcheck disable=SC2206
toks=($rsh)
[ "\${toks[0]}" = "ssh" ] || fail "remote shell is not ssh"
for ((i = 0; i < \${#toks[@]}; i++)); do
  case "\${toks[$i]}" in
    -i) [ -f "\${toks[$((i + 1))]}" ] || fail "identity file missing from -e" ;;
    -o)
      opt="\${toks[$((i + 1))]}"
      case "$opt" in
        UserKnownHostsFile=*) [ -f "\${opt#UserKnownHostsFile=}" ] || fail "known_hosts missing from -e" ;;
        StrictHostKeyChecking=yes | IdentitiesOnly=yes | BatchMode=yes) ;;
      esac
      ;;
  esac
done
for opt in StrictHostKeyChecking=yes IdentitiesOnly=yes BatchMode=yes ServerAliveInterval=15 ServerAliveCountMax=4; do
  case " $rsh " in
    *" -o $opt "*) ;;
    *) fail "-e ssh lacks -o $opt" ;;
  esac
done
dest="\${args[\${#args[@]} - 1]}"
case "$dest" in
  *@*:*) local_dest="\${dest#*:}" ;;
  *) fail "destination is not user@host:/path: $dest" ;;
esac
case "$local_dest" in
  "$root"/*) ;;
  *) fail "destination escapes the sandbox: $local_dest" ;;
esac
[ -d "$local_dest" ] || fail "destination does not exist: $local_dest"
unset "args[\${#args[@]} - 1]"
exec "$STUB_REAL_RSYNC" "\${args[@]}" "$local_dest"
`

function writeExecutable(file, body) {
  fs.writeFileSync(file, body)
  fs.chmodSync(file, 0o755)
}

/**
 * Creates the stub binaries in `binDir` and returns the environment variables
 * the stubs need. `ports` maps the two service names to local TCP ports.
 */
export function writeDeployStubs(binDir, { ports, realCurl, realRealpath, realLs, realCp, realMv, realMktemp }) {
  fs.mkdirSync(binDir, { recursive: true })
  writeExecutable(path.join(binDir, 'docker'), DOCKER_STUB)
  writeExecutable(path.join(binDir, 'curl'), CURL_SHIM)
  writeExecutable(path.join(binDir, 'sleep'), SLEEP_SHIM)
  writeExecutable(path.join(binDir, 'realpath'), REALPATH_SHIM)
  writeExecutable(path.join(binDir, 'ls'), LS_SHIM)
  writeExecutable(path.join(binDir, 'cp'), CP_SHIM)
  writeExecutable(path.join(binDir, 'mv'), MV_SHIM)
  writeExecutable(path.join(binDir, 'mktemp'), MKTEMP_SHIM)
  writeExecutable(path.join(binDir, 'ss'), SS_SHIM)
  return {
    STUB_PORT_USER: String(ports['user-server']),
    STUB_PORT_ANALYTICS: String(ports['analytics-server']),
    STUB_REAL_CURL: realCurl,
    STUB_REAL_REALPATH: realRealpath,
    STUB_REAL_LS: realLs,
    STUB_REAL_CP: realCp,
    STUB_REAL_MV: realMv,
    STUB_REAL_MKTEMP: realMktemp
  }
}

/**
 * Adds the transport stubs deploy-runner.sh needs (ssh, rsync) to a bin dir
 * prepared by writeDeployStubs. `realRsync` is the host rsync binary the rsync
 * stub execs for local runs.
 */
export function writeTransportStubs(binDir, { realRsync }) {
  writeExecutable(path.join(binDir, 'ssh'), SSH_SHIM)
  writeExecutable(path.join(binDir, 'rsync'), RSYNC_SHIM)
  return { STUB_REAL_RSYNC: realRsync }
}

/** Minimal HTTP servers standing in for the two services' /health endpoints. */
export function createHealthServers() {
  const readiness = {
    'user-server': () => true,
    'analytics-server': () => true
  }
  const servers = {}
  for (const service of ['user-server', 'analytics-server']) {
    servers[service] = createServer(service)
  }

  function createServer(service) {
    return http.createServer((request, response) => {
      const healthy = request.url === '/health/live' || readiness[service]()
      response.writeHead(healthy ? 200 : 503, { 'content-type': 'application/json' })
      response.end(healthy ? '{"status":"ok"}' : '{"error":{"code":"not_ready","message":"not ready"}}')
    })
  }

  return {
    readiness,
    async listen() {
      for (const service of Object.keys(servers)) {
        await new Promise((resolve, reject) => {
          servers[service].once('error', reject)
          servers[service].listen(0, '127.0.0.1', resolve)
        })
      }
      return {
        'user-server': servers['user-server'].address().port,
        'analytics-server': servers['analytics-server'].address().port
      }
    },
    close() {
      for (const server of Object.values(servers)) {
        server.close()
      }
    }
  }
}

// ---- bootstrap-host.sh stubs ------------------------------------------------
// Root-only account tools are faked against a passwd/groups file pair in the
// state dir, so bootstrap-host.sh's guards, idempotency and file modes can be
// exercised without root. chown only records its arguments.

const ID_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
case "$1" in
  -u) echo "\${STUB_ID_U:-0}" ;;
  -gn) echo "group-$2" ;;
  -Gn)
    groups="$(awk -F: -v u="$2" '$1 == u { print $2 }' "\${state_dir}/groups")"
    echo "\${groups:-group-$2}"
    ;;
  *) echo "id stub: unsupported: $*" >&2; exit 2 ;;
esac
`

const GETENT_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
case "$1" in
  passwd)
    if [ "$#" -ge 2 ]; then
      line="$(awk -F: -v u="$2" '$1 == u' "\${state_dir}/passwd")"
      [ -n "$line" ] || exit 2
      printf '%s\\n' "$line"
    else
      cat "\${state_dir}/passwd"
    fi
    ;;
  group) [ "\${STUB_DOCKER_GROUP:-1}" = "1" ] || exit 2 ;;
  *) echo "getent stub: unsupported: $*" >&2; exit 2 ;;
esac
`

// useradd -m -s /bin/bash <user>: appends to passwd and creates the home dir.
const USERADD_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
user="\${!#}"
uid="$(awk -F: 'BEGIN { max = 1000 } $3 > max { max = $3 } END { print max + 1 }' "\${state_dir}/passwd")"
printf '%s:x:%s:%s::%s/%s:/bin/bash\\n' "$user" "$uid" "$uid" "$STUB_HOME_ROOT" "$user" >> "\${state_dir}/passwd"
mkdir -p "$STUB_HOME_ROOT/$user"
printf 'useradd %s\\n' "$*" >> "\${state_dir}/bootstrap.log"
`

const USERMOD_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
printf 'usermod %s\\n' "$*" >> "\${state_dir}/bootstrap.log"
if [ "$1" = "-aG" ]; then
  user="\${!#}"
  awk -F: -v u="$user" -v g="$2" '
    $1 == u { if (!index(" " $2 " ", " " g " ")) $2 = $2 " " g; found = 1 }
    { print }
    END { if (!found) print u ":" g }
  ' "\${state_dir}/groups" > "\${state_dir}/groups.tmp"
  mv "\${state_dir}/groups.tmp" "\${state_dir}/groups"
fi
`

// runuser -u <user> -- <cmd...>: drops privilege switching, runs the command.
const RUNUSER_SHIM = `#!/usr/bin/env bash
set -u
state_dir="\${STUB_STATE_DIR:?STUB_STATE_DIR is required}"
shift 3
printf 'runuser %s\\n' "$*" >> "\${state_dir}/bootstrap.log"
exec "$@"
`

const CHOWN_SHIM = `#!/usr/bin/env bash
set -u
printf 'chown %s\\n' "$*" >> "\${STUB_STATE_DIR:?STUB_STATE_DIR is required}/chown.log"
`

// sshd -T: prints STUB_SSHD_T as the effective configuration.
const SSHD_SHIM = `#!/usr/bin/env bash
if [ "\${1:-}" = "-T" ] && [ -n "\${STUB_SSHD_T:-}" ]; then printf '%s\\n' "$STUB_SSHD_T"; exit 0; fi
exit 1
`

// ssh-keyscan: three fake host key lines; ssh-keyscan indents the non-default-port form.
const KEYSCAN_SHIM = `#!/usr/bin/env bash
port=22
while [ "$#" -gt 0 ]; do
  case "$1" in
    -p) port="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[ "\${STUB_KEYSCAN_EMPTY:-}" = "1" ] && exit 1
host="127.0.0.1"
[ "$port" = "22" ] || host="[127.0.0.1]:\${port}"
# OpenSSH 10 prints a banner comment before the keys; bootstrap must drop it.
printf '# %s SSH-2.0-OpenSSH_stub\n' "$host"
printf ' %s ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIstubhostkeyed25519\n' "$host"
printf '%s ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIstubhostkeyecdsa\\n' "$host"
printf '%s ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQDPstubhostkeyrsa\\n' "$host"
`

// curl: answers GCE metadata paths from files under STUB_METADATA_DIR (path
// separators mapped to __), passes everything else to the real curl.
const METADATA_CURL_SHIM = `#!/usr/bin/env bash
url="\${!#}"
case "$url" in
  http://metadata.google.internal/computeMetadata/v1/*)
    key="\${url#http://metadata.google.internal/computeMetadata/v1/}"
    file="$STUB_METADATA_DIR/\${key//\\//__}"
    if [ -f "$file" ]; then cat "$file"; exit 0; fi
    exit 22
    ;;
esac
exec "$STUB_REAL_CURL" "$@"
`

/**
 * Stubs for bootstrap-host.sh (see the block above) plus the shared docker and
 * ls stubs. `realCurl`/`realLs` are the host binaries the shims fall back to.
 */
export function writeBootstrapStubs(binDir, { realCurl, realLs }) {
  fs.mkdirSync(binDir, { recursive: true })
  writeExecutable(path.join(binDir, 'docker'), DOCKER_STUB)
  writeExecutable(path.join(binDir, 'ls'), LS_SHIM)
  writeExecutable(path.join(binDir, 'id'), ID_SHIM)
  writeExecutable(path.join(binDir, 'getent'), GETENT_SHIM)
  writeExecutable(path.join(binDir, 'useradd'), USERADD_SHIM)
  writeExecutable(path.join(binDir, 'usermod'), USERMOD_SHIM)
  writeExecutable(path.join(binDir, 'runuser'), RUNUSER_SHIM)
  writeExecutable(path.join(binDir, 'chown'), CHOWN_SHIM)
  writeExecutable(path.join(binDir, 'sshd'), SSHD_SHIM)
  writeExecutable(path.join(binDir, 'ssh-keyscan'), KEYSCAN_SHIM)
  writeExecutable(path.join(binDir, 'curl'), METADATA_CURL_SHIM)
  return { STUB_REAL_CURL: realCurl, STUB_REAL_LS: realLs }
}

/** Reads a value from an env file without reusing any deploy-script code. */
export function readEnvValue(envFile, key) {
  const line = fs
    .readFileSync(envFile, 'utf8')
    .split('\n')
    .find(candidate => candidate.startsWith(`${key}=`))
  return line === undefined ? '' : line.slice(key.length + 1)
}

/** Runs `bash -s -- args` with the script on stdin, exactly like the SSH transport. */
export function runScriptWithStdin(scriptPath, args, env) {
  return new Promise(resolve => {
    const child = spawn('bash', ['-s', '--', ...args], { env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => {
      stdout += chunk
    })
    child.stderr.on('data', chunk => {
      stderr += chunk
    })
    child.on('error', error => {
      stderr += String(error)
    })
    // 'close' fires only after stdio is drained, so stdout is complete here.
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }))
    child.stdin.on('error', () => {})
    child.stdin.end(fs.readFileSync(scriptPath))
  })
}
