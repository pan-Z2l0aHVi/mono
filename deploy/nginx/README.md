# Host Nginx Gateway (api.greypan.com)

The backend services (`user-server`, `analytics-server`) are exposed through the host-level Nginx of the VPS. The repository only delivers a reference vhost; it is installed by hand and is never synced or activated by the deployment.

## Upstream Bindings

`deploy/compose.yaml` binds the backend HTTP listeners to loopback only (never exposed publicly):

- `user-server` → `127.0.0.1:8080` (default route, strict rate limit on `/v1/auth/*`)
- `analytics-server` → `127.0.0.1:8081` (`/v1/ingest`, `/v1/rollups`, `/v1/events`)

The PostgreSQL container has no published port and is only reachable on the internal `db_net` network.

## Files

| File                   | Purpose                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-greypan.conf`     | `limit_req_zone` zones, the query-string-free `api_safe` log format, the `:80` server (ACME webroot + redirect), and the glob include that loads `api-greypan-tls*.conf` when present |
| `api-greypan-tls.conf` | the `:443` server block; loaded only once this file has been installed (phase 2)                                                                                                      |

Both files listen on IPv4 and IPv6 (`listen [::]:80` / `listen [::]:443`) without `ipv6only=on`; if the host has IPv6 disabled, drop those two lines from the installed copies.

Rules baked into the vhost: no `default_server`, no `ipv6only=on` (the host owns its defaults), `proxy_intercept_errors off` (service JSON error bodies pass through), Nginx-generated errors use the ADR-0018 envelope `{"error":{"code","message"}}`, `/health/ready` is hidden from the public internet while `/health/live` stays reachable as the public smoke check, request bodies are capped at 64k (`user-server`) / 128k (`analytics-server`), and access logs record the method and URI path only.

## Prerequisites on the host

- Nginx ≥ 1.25.1 (the config uses `http2 on;`; the host runs 1.26).
- Certbot with the Nginx plugin: its package provides `/etc/letsencrypt/options-ssl-nginx.conf`, which `api-greypan-tls.conf` includes (`python3-certbot-nginx` on Debian). On a fresh host install it before phase 2.

## Installation (copy, never symlink the repository file)

Run on the VPS from the extracted copy of this `deploy/` tree (see `deploy/README.md`), with `deploy/` as the current directory:

```bash
cd deploy
sudo install -d -m 755 /var/www/letsencrypt
sudo install -m 644 nginx/api-greypan.conf /etc/nginx/sites-available/api-greypan.conf
sudo ln -sfn /etc/nginx/sites-available/api-greypan.conf /etc/nginx/sites-enabled/api-greypan.conf
```

`sites-enabled` links the **copy** in `sites-available`, not the repository file. Later changes to `deploy/nginx/**` are not activated by anything: re-run the matching `install` lines, then `sudo nginx -t && sudo systemctl reload nginx`. The `:443` block stays enabled across re-installs because it is loaded by file presence, not by an edit inside the installed `api-greypan.conf`.

## Enabling in Two Phases

The `:443` block references a certificate that does not exist yet, so `api-greypan-tls.conf` is installed only after the certificate exists.

1. **Phase 1 — HTTP only** (only `api-greypan.conf` is installed; the glob matches nothing): `sudo nginx -t && sudo systemctl reload nginx`. Confirm the redirect: `curl -sS -o /dev/null -w '%{http_code}\n' http://api.greypan.com/health/live` answers `301`.
2. **Certificate** (DNS A record for `api.greypan.com` must already point at the server):

   ```bash
   sudo certbot certonly --webroot -w /var/www/letsencrypt -d api.greypan.com \
     --cert-name api.greypan.com --key-type rsa --rsa-key-size 2048 --non-interactive
   ```

   `--key-type rsa --rsa-key-size 2048` is mandatory: the host runs other vhosts whose certificates are RSA, and Certbot ≥ 2 defaults to ECDSA otherwise.

3. **Phase 2 — HTTPS**:

   ```bash
   sudo install -m 644 nginx/api-greypan-tls.conf /etc/nginx/sites-available/api-greypan-tls.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Confirm `curl -fsS https://api.greypan.com/health/live` answers `200` (`/health/live` is GET-only, so do not use `curl -I`).

## Operational Notes

- Rate limits: `/v1/auth/*` 2 r/s per IP (burst 5), analytics ingest 50 r/s (burst 100), everything else 20 r/s (burst 40); overloads answer `429` with `code=rate_limited`.
- Access log: `/var/log/nginx/api-greypan.access.log` (format `api_safe`, no query strings). Error log: `/var/log/nginx/api-greypan.error.log` at `crit`.
- If `8080`/`8081` are already used by another process on the host, the deployment preflight reports it and `docker compose up` fails closed; changing the ports is a repository change (compose + this vhost), not a server-side edit.
- The vhost is validated in CI (`.github/scripts/backend-deploy-dry-run.sh`) against `nginx:1.26-alpine`, matching the Nginx 1.26 line of the host.
