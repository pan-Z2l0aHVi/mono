# Backend Services Production Deployment

Production Docker Compose stack in `deploy/` for `apps/user-server` and `apps/analytics-server` on a Linux VPS, deployed from GitHub Actions over SSH.
For the architectural rationale, security boundaries and the new-service onboarding checklist, see `docs/adr/0019-backend-services-deployment.md`.

> **Current status**
>
> - **Deployment**: enabled. `Deploy Backend` (GitHub Actions, `workflow_dispatch` from `main` only) runs `deploy/scripts/deploy-runner.sh`, which drives `deploy/scripts/deploy-remote.sh` on the VPS over SSH stdin. Nothing runs until the one-time steps below are completed.
> - **Gateway**: Caddy is retired. The host-level Nginx fronts both services through `deploy/nginx/api-greypan.conf` (installed by hand). Backend HTTP ports are bound to loopback only (`127.0.0.1:8080`, `127.0.0.1:8081`).
> - **Storage mode**: `analytics-server` runs in memory sink mode (`MEMORY_SINK_CAPACITY=1000`) and is not attached to `db_net` / PostgreSQL.

## Prerequisites

- Linux VPS (Debian) with **rootful** Docker Engine + Docker Compose v2 (`docker compose version`); `rsync` is installed by the bootstrap when missing.
- Host tools used by the deployment: `rsync`, `curl`, `awk`, `realpath`, `ss`.
- Existing host-level Nginx (see `deploy/nginx/README.md`).
- A dedicated deploy account created by `deploy/scripts/bootstrap-host.sh`: member of the `docker` group, no sudo, key-only login.

## Security Model (read before enabling)

- **Order matters**: create the GitHub `production` environment with **Deployment branches → Selected branches → `main`** _first_, and only then add the `VPS_*` secrets. A `production` environment without a branch restriction hands the SSH key to any branch that can trigger `workflow_dispatch`.
- The deploy account is **root-equivalent**: membership in the `docker` group allows `docker run -v /:/host`. The `restrict` option on its `authorized_keys` line disables port/agent/X11 forwarding and PTY allocation; it does **not** limit which commands the key may run.
- The SSH private key never leaves the GitHub environment secrets except into a `0700` temp dir on the runner that `deploy-runner.sh` removes on exit. Nothing in this pipeline prints secrets; the VPS `.env` is generated on the VPS and only ever rewritten key by key.
- `VPS_DEPLOY_DIR` is guarded on the VPS before any write: the directory must be owned by the deploy account and its `compose.yaml` must be the `mono-backend` project. A wrong path is rejected before `rsync --delete` can touch anything.
- `dry_run` is read-only: the VPS preflight plus an `rsync --dry-run`. Use it to inspect state (locks, tag drift, log tail) without changing anything.

## 1. One-Time Setup (in this order)

### 1.1 GHCR packages

`ghcr.io/pan-z2l0ahvi/mono/user-server` and `ghcr.io/pan-z2l0ahvi/mono/analytics-server` must be **Public** (GitHub Packages → package settings) so the VPS can `docker pull` without a long-lived token.

### 1.2 Bootstrap the VPS

Generate the deploy key on your workstation (the private key goes to GitHub in step 1.3, the public key to the VPS):

```bash
ssh-keygen -t ed25519 -C 'mono-deploy github-actions' -f ./vps_id_ed25519
```

Deliver the `deploy/` tree to the VPS **from a pinned commit** (browser SSH is enough; no inbound port needed yet). Extract it into a scratch directory, never into `/srv/mono-backend`:

```bash
# on the VPS, as the administrator account
mkdir -p ~/mono-bootstrap && cd ~/mono-bootstrap
curl -fsSL https://github.com/pan-Z2l0aHVi/mono/archive/<full-commit-sha>.tar.gz | tar -xz --strip-components=1 "mono-<full-commit-sha>/deploy"
```

Paste the public key into `./vps_id_ed25519.pub`, then run the bootstrap as root:

```bash
sudo deploy/scripts/bootstrap-host.sh \
  --deploy-user mono-deploy \
  --deploy-dir /srv/mono-backend \
  --ssh-public-key-file ./vps_id_ed25519.pub \
  --user-server-tag 0.1.2 \
  --analytics-server-tag 0.1.2 \
  --cors-allowed-origins https://app.example.com \
  --public-ip <vps-public-ipv4>
```

The script is idempotent and fails closed. It refuses to run when the instance uses GCE OS Login (which bypasses `authorized_keys`), when the account already exists with sudo/wheel membership or a system uid, or when the target directory is neither empty nor owned by the deploy account. It then:

1. installs `rsync` if missing and creates `mono-deploy` (home `/home/mono-deploy`, shell `/bin/bash`, password `*`, added to the `docker` group);
2. writes one normalized line for the key in `~mono-deploy/.ssh/authorized_keys` (`0700`/`0600`): `restrict <key>` plus any options the existing line already carried (for example `from=`), collapsing duplicate lines for the same key into that single line; a line with a forced `command=` is refused, all other lines stay untouched; `sshd -T` is only _audited_ (warnings, never edits);
3. creates `/srv/mono-backend` (`0750`, owned by `mono-deploy`) with a copy of `compose.yaml` only — never `.env*`, overrides, `certs/` or backups, and never a recursive `chown`;
4. generates `/srv/mono-backend/.env` (`0600`) from `.env.example` with `openssl rand` secrets (`JWT_SECRET` ≠ `GRPC_INTERNAL_TOKEN`, the same `POSTGRES_PASSWORD` inside `DATABASE_URL`) and both image tags — values are never printed; an existing `.env` is kept as is on re-runs;
5. validates the project as `mono-deploy` (`docker compose config -q`) and pulls both images (also proves GHCR reachability);
6. prints the ordered follow-up steps and the **host key lines** needed for `VPS_HOST_KEY`.

### 1.3 GitHub environment and secrets

In `Settings → Environments`:

1. **Create `production`** and set **Deployment branches → Selected branches → `main`**.
2. Only then add the Environment Secrets (`VPS_PORT` is optional and defaults to `22`; the other five are required, and `deploy-runner.sh` exits with code `2` naming any missing one):

| Secret           | Value                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| `VPS_HOST`       | VPS public IP (`--public-ip`)                                                                                    |
| `VPS_PORT`       | SSH port (`22` unless sshd was moved)                                                                            |
| `VPS_USER`       | `mono-deploy`                                                                                                    |
| `VPS_SSH_KEY`    | the **private** key generated in 1.2 (full file content)                                                         |
| `VPS_HOST_KEY`   | exactly one `known_hosts` line from the bootstrap output, e.g. the `ssh-ed25519` line (`<ip> ssh-ed25519 AAAA…`) |
| `VPS_DEPLOY_DIR` | `/srv/mono-backend`                                                                                              |

### 1.4 Firewall and DNS

- GCP firewall: allow `tcp:22` from the Internet for key-based SSH only (`PasswordAuthentication` stays disabled).
- DNS: add the A record `api.greypan.com → <VPS public IPv4>`.

### 1.5 Nginx and certificate (two phases)

Follow `deploy/nginx/README.md`: install the vhost copies, enable HTTP only, issue the certificate with `certbot certonly --webroot … --key-type rsa --rsa-key-size 2048 --non-interactive`, then enable the `:443` block.

## 2. First Deployment

1. **Actions → Deploy Backend → Run workflow** with `dry_run: true`. The run performs the read-only VPS preflight (directory identity, `.env` placeholders, compose config, port listeners, lock state, image pullability, tag drift) and prints the `rsync --dry-run` diff. Nothing changes on the VPS.
2. Run it again with `dry_run: false`. Optionally set `smoke_url: https://api.greypan.com` to `GET /health/live` through Nginx after a successful apply.
3. On the VPS: `curl -fsS http://127.0.0.1:8080/health/live` and `docker compose ps` (as `mono-deploy` in `/srv/mono-backend`).

## 3. Deploy, Roll Back, Recover

### Release flow

1. PRs touching `apps/user-server/**` or `apps/analytics-server/**` carry a changeset.
2. Merging to `main` opens the Version PR; merging it triggers `Backend Images`, which publishes multi-arch SemVer images to GHCR and creates the `<service>/vX.Y.Z` tag and GitHub Release.
3. Deploy with **Deploy Backend**: `service` (`user-server`, `analytics-server`, `all`), optional `tag` (`0.1.2`, `v0.1.2` or `<service>/v0.1.2`; empty = current `package.json` version on `main`).

### What one deploy does

`plan` (anonymous GHCR inspect, `smoke_url` normalisation) → `preflight` (read-only, fails closed) → `pre-sync` (snapshot of `.env` + `compose.yaml` into `.rollback-prev/`, `0700`) → `rsync -avi --delete deploy/` (see the exclude list below) → `apply` under `.deploy.lock`: pull → bring the profile database online (`--no-recreate`) → write the tag key atomically → `up -d --no-deps` → health (`/health/live` + `/health/ready` on the container IP, crash-loop aware).

### Failure semantics

- **Health fails with a previous tag available** → the previous tag is written back, pulled and restarted; `ROLLED_BACK` when healthy. If the previous tag is unhealthy too and no other service was deployed in this run, the snapshotted `compose.yaml` is restored and tried once: `ROLLED_BACK … (previous compose.yaml restored)` when that recovers, `ROLLBACK_UNHEALTHY` with manual recovery guidance otherwise.
- **No previous tag** (first deploy) **or the same tag redeployed**: the snapshotted `compose.yaml` is restored first (`CONFIG_ROLLED_BACK` when that recovers); otherwise the crash-looping container is stopped and the run reports `ROLLBACK_UNAVAILABLE reason=<no-previous-tag|target-equals-current>`. A `.env` that cannot be written or rewritten during apply or rollback is handled the same way (snapshot restored when possible, container stopped, `reason=rollback-write-failed`). `.env` always stays interpolatable.
- `all`: services are applied sequentially; if the second fails, the first keeps its new version and the second follows the rules above.
- The public `smoke_url` check never triggers a rollback; it only fails the run.

### Roll back to an older version

Run **Deploy Backend** with `service`, the old `tag` and `skip_config_sync: true` (keeps the `compose.yaml` already on the VPS; no snapshot, no `rsync`).

### Interrupted deploy (lock and log)

The remote `apply` holds `/srv/mono-backend/.deploy.lock` (a directory holding the pid) and writes its whole output to `/srv/mono-backend/.deploy.log` (`0600`, overwritten per apply). It runs without a PTY, so a dropped SSH session does **not** stop it: it finishes on its own, including the rollback. Therefore:

1. Do not start another deploy immediately. Run `dry_run: true`: it reports the lock (live vs stale), whether `.env` tags differ from the running images, and the last 30 log lines.
2. A stale lock (pid no longer running) is taken over by the next apply; remove `.deploy.lock` by hand only after verifying no deploy is running.
3. If the log ends in a rollback, return to the previous version with `skip_config_sync: true`.

Both files are excluded from `rsync --delete`.

### Host-local customization (protected from `rsync --delete`)

`rsync` never touches `.env`, the Compose override files (`compose.override.yaml` / `.yml`, `docker-compose.override.yaml` / `.yml`), `backups/`, `certs/`, `.rollback-prev/`, `.deploy.lock`, `.deploy.lock.stale.*`, `.deploy.log`, `*.mjs` or `nginx/`.

- **Do not edit `compose.yaml` on the VPS** (overwritten by the next config sync).
- **External managed PostgreSQL**: set `COMPOSE_PROFILES=` (empty) and `DATABASE_URL` with `sslmode=require` or `verify-full` in `.env`.
- **gRPC TLS**: put cert/key files in `certs/grpc/` readable by UID `65532`, mount them through a local `compose.override.yaml`, set `GRPC_TLS_CERT_FILE` / `GRPC_TLS_KEY_FILE`.
- **N/N-1 compatibility**: `compose.yaml` changes must stay compatible with the currently deployed previous image so single-service rollbacks succeed.
- **Port conflicts**: if `8080`/`8081` are taken by another process, the preflight warns and `docker compose up` fails closed (existing stacks are never touched). Changing ports is a repository change (compose + vhost).

## 4. Operations

### Pre-launch checklist

- [ ] `production` environment restricted to `main`; six secrets recorded after that.
- [ ] `dry_run` and a real deploy both green; `https://api.greypan.com/health/live` answers `200` through Nginx.
- [ ] **PostgreSQL backup in place and a restore tested** — mandatory before the first public enablement. No backup automation ships with this repository.
- [ ] `free -m` leaves headroom for 3 × `mem_limit: 512m`; `docker info` shows no "swap limit support" warning (containers run with `memswap_limit = mem_limit`, i.e. no swap).
- [ ] SSH reachable only on `tcp:22` with key authentication; `mono-deploy` has no sudo.

### Backups

`Deploy Backend` does **not** run automatic down-migrations. Before upgrading a service with schema changes, back up and follow expand-contract evolution:

```bash
cd /srv/mono-backend
mkdir -p backups
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip > "./backups/user_server_$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
```

Run it as `mono-deploy` (member of the `docker` group). The command reads `POSTGRES_USER` / `POSTGRES_DB` from the container environment, so it follows `.env` changes. With an external managed database (`COMPOSE_PROFILES=` empty) there is no `postgres` service to `exec` into; use the provider's backup tooling instead.

### Secret rotation

Edit `JWT_SECRET` or `GRPC_INTERNAL_TOKEN` in `/srv/mono-backend/.env` and recreate the service: `docker compose up -d --no-deps user-server`. Keep the file owned by `mono-deploy` with mode `600`: edit as that user (`sudo -u mono-deploy ...`) or, if a root editor rewrote it, run `sudo chown mono-deploy:mono-deploy /srv/mono-backend/.env && sudo chmod 600 /srv/mono-backend/.env`, otherwise the next preflight and `apply` cannot read `.env`. Rotating `JWT_SECRET` invalidates existing access tokens until clients refresh.

### Migrating to a new server

1. Bootstrap the new host (1.2) with the same public key; stop the old stack (`docker compose down`).
2. The bootstrap generates a fresh `.env`; to keep the old secrets, overwrite it afterwards with the old host's `.env` (copy it over as the operator, then `sudo install -o mono-deploy -g mono-deploy -m 600 ~/old.env /srv/mono-backend/.env`) and check its two image tags.
3. Restore the database from the latest dump into the new Postgres.
4. Point `VPS_HOST` / `VPS_HOST_KEY` / DNS at the new host; `dry_run`, then deploy.

### GHCR retention

All published SemVer tags (`X.Y.Z`) are immutable and retained indefinitely.

## 5. Verification in CI

- `pnpm run test-scripts` runs the contract tests `deploy/scripts/*.test.mjs` (remote phases, runner transport, bootstrap guards) against command stubs.
- `Verify Backend Images` adds a `deploy-dry-run` job on PRs that change deployment files: real `sshd` on loopback, the bootstrap with real `sudo`, the runner over real SSH/rsync with the published images, a fail-closed preflight check, a real rollback drill against the previous released tag, a `dry_run`, and the vhost loaded in `nginx:1.26-alpine`.
- Not verifiable in CI: GCP firewall, OS Login state, host memory/swap accounting, DNS and certificates — these are covered by the bootstrap output and the preflight report.
