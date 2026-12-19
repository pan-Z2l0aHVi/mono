# Backend Services Production Deployment

Production Docker Compose stack in `deploy/` for `apps/user-server` and `apps/analytics-server` on a Linux VPS.
For full architectural rationale, security boundaries, and the new-service onboarding checklist, see `docs/adr/0019-backend-services-deployment.md`.

> **Current storage mode**: In `deploy/compose.yaml` and `deploy/.env.example`, `analytics-server` is still configured in memory sink mode (`MEMORY_SINK_CAPACITY=1000`) and is not yet attached to `db_net` / PostgreSQL.

## Prerequisites

- Linux VPS with **rootful** Docker Engine + Docker Compose v2 (`docker compose version`)
- Host CLI tools installed on the VPS: `rsync`, `curl`, `awk`, `sha256sum`, `realpath`
- DNS `A` / `AAAA` records pointing `USER_SERVER_DOMAIN` and `ANALYTICS_SERVER_DOMAIN` to the VPS
- Inbound TCP `80`, TCP `443`, and UDP `443` open on the host firewall (no database or gRPC ports exposed)

## 1. One-Time GitHub & GHCR Setup

1. **Set GHCR packages to Public**: After the first Changesets release pushes `ghcr.io/pan-z2l0ahvi/mono/user-server` and `ghcr.io/pan-z2l0ahvi/mono/analytics-server`, change both packages' visibility to **Public** in GitHub Packages settings so the VPS can `docker pull` without storing a long-lived PAT.
2. **Configure `production` GitHub Environment** (`Settings → Environments → production`):
   - **Hard security prerequisite**: Enable **Deployment branches → Selected branches → `main`** (prevents feature branches from accessing production SSH keys via `workflow_dispatch`).
   - Optional: Enable **Required reviewers** for human approval before production deploys.
   - Add Environment Secrets:
     - `VPS_HOST` (VPS IP or hostname)
     - `VPS_PORT` (SSH port, e.g. `22`)
     - `VPS_USER` (deploy SSH user with Docker access)
     - `VPS_SSH_KEY` (dedicated Ed25519 private key)
     - `VPS_HOST_KEY` (verified `ssh-keyscan` host public key line for strict `StrictHostKeyChecking=yes`)
     - `VPS_DEPLOY_DIR` (absolute path on VPS, e.g. `/srv/mono-backend`, must not be `/` or `$HOME`)
3. **Activate SSH steps in `.github/workflows/backend-deploy.yml`**: Once the VPS is provisioned and initialized, uncomment the two-phase SSH steps (`pre-sync` → `rsync` → `apply` → cleanup) in `.github/workflows/backend-deploy.yml`.

## 2. Initial VPS Bootstrap

```bash
mkdir -p /srv/mono-backend
# Copy deploy/ contents from the repository into /srv/mono-backend, then:
cd /srv/mono-backend
cp .env.example .env
chmod 600 .env
```

Edit `.env` before starting:

1. Pin `USER_SERVER_IMAGE_TAG` and `ANALYTICS_SERVER_IMAGE_TAG` to immutable SemVer tags (for example `0.1.0`). Do **not** use `latest` in production.
2. Generate strong secrets:
   - `POSTGRES_PASSWORD`: `openssl rand -hex 24` (hex avoids URL-reserved characters in `DATABASE_URL`)
   - `JWT_SECRET`: `openssl rand -hex 32`
   - `GRPC_INTERNAL_TOKEN`: `openssl rand -hex 32` (must be distinct from `JWT_SECRET`)
3. Set `ACME_EMAIL`, `USER_SERVER_DOMAIN`, `ANALYTICS_SERVER_DOMAIN`, and explicit `CORS_ALLOWED_ORIGINS` (replace with real frontend origins; never leave `*`).

### Host-Local Customization (Protected from `rsync --delete`)

`Deploy Backend` syncs `deploy/` from `main` using `rsync -av --delete` with an explicit exclude list: `.env`, `compose.override.yaml`, `caddy.local/`, `backups/`, `certs/`, and `.rollback-prev/`.

- **Do not edit `compose.yaml` or `Caddyfile` directly on the VPS** (changes will be overwritten on the next config sync).
- **Switching to External Managed PostgreSQL**: Set `COMPOSE_PROFILES=` (empty) and set `DATABASE_URL` with `sslmode=require` or `sslmode=verify-full` in `.env`.
- **Optional gRPC TLS**: Place cert/key files in `certs/grpc/` readable by UID `65532` (`chown 65532:65532`), create a local `compose.override.yaml` mounting `./certs/grpc:/certs/grpc:ro` onto `user-server`, and set `GRPC_TLS_CERT_FILE` / `GRPC_TLS_KEY_FILE` in `.env`.
- **Running Behind Cloudflare / CDN**: Either commit the CDN `trusted_proxies` / `{http.vars.client_ip}` changes to `deploy/Caddyfile` on `main`, or place host-local overrides inside the excluded `caddy.local/` directory.
- **N/N-1 Config Compatibility**: Changes to `compose.yaml` and `Caddyfile` must remain backward-compatible with the currently deployed N-1 image tag so single-service rollbacks succeed cleanly.

## 3. First Start & Manual Verification

```bash
cd /srv/mono-backend
docker compose build caddy
docker compose pull
docker compose up -d
```

Verify liveness through Caddy (`/health/ready` is intentionally blocked externally with `404` and probed internally):

```bash
curl -fsS "https://${USER_SERVER_DOMAIN}/health/live"
curl -fsS "https://${ANALYTICS_SERVER_DOMAIN}/health/live"
docker compose ps
```

## 4. Release, One-Click Deploy & Rollback

### Automated SemVer Release (Changesets)

1. Normal PRs modifying `apps/user-server/**` or `apps/analytics-server/**` include a changeset (`pnpm changeset`).
2. After merging to `main`, `Create Version PR` automatically opens/updates `chore: version packages` (`changeset-release/main`) bumping `package.json` and updating `CHANGELOG.md`.
3. Merging the Version PR automatically triggers `Backend Images`, which builds and pushes multi-arch (`linux/amd64`, `linux/arm64`) pure SemVer images (`X.Y.Z` + `latest` for highest stable), then idempotently creates the `<service>/vX.Y.Z` annotated Git tag and GitHub Release.

### One-Click Deploy or Tag Rollback (`Deploy Backend`)

> **Current status**: The SSH execution steps in `.github/workflows/backend-deploy.yml` are commented placeholders until a Linux VPS is provisioned. Until uncommented, running the workflow validates inputs and verifies Public GHCR image availability, then exits non-zero (fail-closed) so a placeholder run is never mistaken for a live deployment.

Once the VPS is provisioned and SSH steps are uncommented, trigger **Actions → Deploy Backend** from `main`:

- **Deploy latest released version**: Choose `service` (`user-server`, `analytics-server`, or `all`) and leave `tag` empty (reads each service's current `package.json` version on `main`).
- **Deploy or roll back to a specific version**: Choose a single `service` (`user-server` or `analytics-server`) and enter `tag` (accepts `0.1.0`, `v0.1.0`, or `<service>/v0.1.0`). For emergency rollbacks to an older version, set `skip_config_sync: true` to switch only the image tag without syncing newer `deploy/` files from `main`.
- **Built-in safety**: Verifies Public GHCR image existence anonymously before SSH; executes two-phase SSH (`pre-sync` snapshot + Caddy image rollback tag → `rsync` → `apply`); pulls the new image before updating `.env`; deploys services sequentially (`--no-deps`); runs layered health checks (crash-loop fail-fast, internal bridge IP `/health/live` + `/health/ready`, and local `curl --resolve` Caddy TLS smoke check); automatically rolls back on failure and cleans up `.rollback-prev/` on success.

### Pre-Upgrade Database Backup & Expand-Contract Discipline

`Deploy Backend` does **not** run automatic down-migrations on rollback. Before upgrading a service with schema changes, back up PostgreSQL and follow **expand-contract** forward-compatible schema evolution:

```bash
mkdir -p ./backups
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-user_server}" "${POSTGRES_DB:-user_server}" \
  | gzip > "./backups/user_server_$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
```

## 5. Secret Rotation & GHCR Retention

- **Secret rotation**: Update `JWT_SECRET` or `GRPC_INTERNAL_TOKEN` in `.env` (`chmod 600`) and recreate `user-server` (`docker compose up -d --no-deps user-server`). Rotating `JWT_SECRET` invalidates existing access tokens until clients refresh.
- **GHCR retention**: All published SemVer tags (`X.Y.Z`) are immutable and retained indefinitely.
