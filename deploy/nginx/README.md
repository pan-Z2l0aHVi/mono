# Host Nginx Gateway (Placeholder)

Caddy has been retired from the `deploy/` Docker Compose stack. This server already runs a host-level Nginx instance for frontend hosting, so backend services (`user-server` and `analytics-server`) will be exposed through the existing host Nginx once live backend deployment is enabled.

## Planned Upstream Bindings

`deploy/compose.yaml` binds the backend HTTP listeners to loopback only (not exposed publicly):

- `user-server` → `127.0.0.1:8080`
- `analytics-server` → `127.0.0.1:8081`

## Gateway Checklist (When Enabling Deployment)

- Proxy public domains/paths to `127.0.0.1:8080` and `127.0.0.1:8081` with `X-Real-IP` / `X-Forwarded-For` / `X-Forwarded-Proto`.
- Block external access to `/health/ready` (`location = /health/ready { return 404; }`).
- Enforce request body limits (`client_max_body_size 64k;` for `user-server`, `128k;` for `analytics-server`).
- Configure per-IP `limit_req_zone` / `limit_req` rules (strict limit on `/v1/auth/*`, default limits on API and analytics ingest).
