# Backend Services Production Deployment

Production Docker Compose stack in `deploy/` for `apps/user-server` and `apps/analytics-server` on a Linux VPS.
For full architectural rationale, security boundaries, and the new-service onboarding checklist, see `docs/adr/0019-backend-services-deployment.md`.

## Prerequisites

- Linux VPS with Docker Engine + Docker Compose v2 (`docker compose version`)
- DNS `A` / `AAAA` records pointing `USER_SERVER_DOMAIN` and `ANALYTICS_SERVER_DOMAIN` to the VPS
- Inbound TCP `80`, TCP `443`, and UDP `443` open on the host firewall (no database or gRPC ports exposed)

## 1. Authenticate to GHCR (if packages are private)

Create a fine-grained or classic GitHub Personal Access Token with **`read:packages` only**, then log in on the VPS:

```bash
echo "<GHCR_READ_PACKAGES_TOKEN>" | docker login ghcr.io -u <github-username> --password-stdin
```

## 2. Configure Environment

```bash
cd deploy
cp .env.example .env
chmod 600 .env
```

Edit `deploy/.env` before starting:

1. Pin `USER_SERVER_IMAGE_TAG` and `ANALYTICS_SERVER_IMAGE_TAG` to immutable release tags (for example `0.1.0` or `sha-<short>`). Do **not** use `edge` or `latest` in production.
2. Generate strong secrets:
   - `POSTGRES_PASSWORD`: `openssl rand -hex 24` (hex avoids URL-reserved characters in `DATABASE_URL`)
   - `JWT_SECRET`: `openssl rand -hex 32`
   - `GRPC_INTERNAL_TOKEN`: `openssl rand -hex 32` (must be distinct from `JWT_SECRET`)
3. Set `ACME_EMAIL`, `USER_SERVER_DOMAIN`, `ANALYTICS_SERVER_DOMAIN`, and explicit `CORS_ALLOWED_ORIGINS` (replace with real frontend origins; never leave `*`).

### Switching to an External Managed PostgreSQL

1. Set `COMPOSE_PROFILES=` (empty) in `deploy/.env`.
2. Set `DATABASE_URL` to your managed PostgreSQL URI with TLS enforced (`sslmode=require` or `sslmode=verify-full`).

### Running Behind Cloudflare / CDN

By default, `deploy/Caddyfile` assumes direct-to-VPS traffic. If traffic is proxied through Cloudflare or another CDN, uncomment the `servers { trusted_proxies static ... }` block in `deploy/Caddyfile` with the CDN CIDR ranges so `{http.vars.client_ip}` rate limiting keys on end-user IPs instead of CDN edge IPs.

### Optional gRPC TLS

`user-server` listens on `:9090` inside Docker (exposed only on private networks, never mapped to the host) and enforces `GRPC_INTERNAL_TOKEN`. When attaching internal gRPC callers in production, enabling TLS is recommended:

1. Place cert/key files in `deploy/certs/grpc/` and make them readable by distroless `nonroot` UID `65532` (`chown 65532:65532` or `chmod 0640` with GID `65532`).
2. Uncomment the `./certs/grpc:/certs/grpc:ro` volume mount in `deploy/compose.yaml` and set `GRPC_TLS_CERT_FILE` / `GRPC_TLS_KEY_FILE` in `deploy/.env`.

## 3. Start & Verify

```bash
cd deploy
docker compose build caddy
docker compose pull
docker compose up -d
```

Verify liveness through Caddy (note: `/health/ready` is intentionally blocked externally with `404` and probed internally by Caddy):

```bash
curl -fsS "https://${USER_SERVER_DOMAIN}/health/live"
curl -fsS "https://${ANALYTICS_SERVER_DOMAIN}/health/live"
docker compose ps
```

## 4. Upgrade & Rollback Runbook

### Pre-Upgrade Database Backup

`user-server` automatically runs embedded `goose` up-migrations on startup. Before bumping `USER_SERVER_IMAGE_TAG`, back up PostgreSQL:

```bash
mkdir -p ./backups
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-user_server}" "${POSTGRES_DB:-user_server}" \
  | gzip > "./backups/user_server_$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
```

### Forward-Compatible Schema Discipline (Expand-Contract)

Because `user-server` auto-migrates forward on boot and does not run automatic down-migrations on rollback, every schema change must follow **expand-contract**:

- Release N adds new columns/tables (nullable or with defaults) while keeping the previous schema contract readable/writable.
- Only after Release N is stable and rollback to Release N-1 is no longer needed may Release N+1 drop legacy columns/tables.

### Upgrade

1. Update `USER_SERVER_IMAGE_TAG` and/or `ANALYTICS_SERVER_IMAGE_TAG` in `deploy/.env`.
2. Pull and recreate only the updated service:

```bash
docker compose pull user-server
docker compose up -d user-server
```

### Rollback

1. Revert `*_IMAGE_TAG` in `deploy/.env` to the previous known-good immutable tag.
2. Recreate the container:

```bash
docker compose pull user-server
docker compose up -d user-server
```

## 5. Secret Rotation & GHCR Retention

- **Secret rotation**: Update `JWT_SECRET` or `GRPC_INTERNAL_TOKEN` in `deploy/.env` (`chmod 600`) and restart `user-server` (`docker compose up -d user-server`). Note that rotating `JWT_SECRET` invalidates existing access tokens until clients refresh.
- **GHCR image retention**: Retain all SemVer release tags (`X.Y.Z`) indefinitely. Untagged manifests and `sha-*` snapshot images older than 30 days may be pruned manually via GitHub Packages UI or a future scheduled cleanup workflow.
