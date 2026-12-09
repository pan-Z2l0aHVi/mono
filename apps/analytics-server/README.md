# Analytics Server

Go + Gin product analytics ingest and cleaning service. Architecture decisions are recorded in [ADR-0016](../../docs/adr/0016-analytics-server-architecture.md), and domain vocabulary lives in [GLOSSARY.md](./GLOSSARY.md).

## Run

```bash
pnpm run dev:analytics-server
```

HTTP listens on `:8081` by default (avoiding collision with `apps/user-server` on `:8080`).

### Local PostgreSQL, Migrations & Replay CLI

```bash
docker compose -f apps/analytics-server/compose.yaml up -d

# Run embedded SQL migrations and pre-create monthly partitions
STORAGE_DRIVER=postgres DATABASE_URL="postgres://analytics:analytics_dev_password@localhost:15433/analytics?sslmode=disable" \
  go run ./cmd/server migrate

# Replay a raw_events ID range (requires no active clean worker leader)
STORAGE_DRIVER=postgres DATABASE_URL="postgres://analytics:analytics_dev_password@localhost:15433/analytics?sslmode=disable" \
  go run ./cmd/server replay --from-id=1 --to-id=1000 --batch-size=500
```

## Configuration

| Variable                     | Default  | Purpose                                                                     |
| ---------------------------- | -------- | --------------------------------------------------------------------------- |
| `HTTP_ADDR`                  | `:8081`  | HTTP listener address (`host:port`)                                         |
| `LOG_FORMAT`                 | `json`   | `json` structured logs or local `pretty` text logs                          |
| `LOG_LEVEL`                  | `info`   | `debug`, `info`, `warn`, or `error`                                         |
| `SHUTDOWN_TIMEOUT`           | `20s`    | Graceful HTTP drain deadline                                                |
| `SHUTDOWN_DRAIN_DELAY`       | `0s`     | Optional pre-shutdown grace delay after `/health/ready` is 503              |
| `STORE_WRITE_TIMEOUT`        | `5s`     | Timeout applied to `RawEventStore.AppendBatch`                              |
| `MAX_BODY_BYTES`             | `131072` | Maximum HTTP request body size in bytes (128 KiB)                           |
| `MAX_BATCH_SIZE`             | `2000`   | Maximum number of events accepted in a single ingest batch                  |
| `MAX_INFLIGHT_REQUESTS`      | `256`    | Maximum concurrent in-flight `POST /v1/ingest` requests                     |
| `CORS_ALLOWED_ORIGINS`       | `*`      | `*` or comma-separated exact origin allowlist                               |
| `MEMORY_SINK_CAPACITY`       | `4000`   | Bounded ring-buffer capacity (`STORAGE_DRIVER=memory` only)                 |
| `STORAGE_DRIVER`             | `memory` | `memory` or `postgres` (`postgres` requires `DATABASE_URL`)                 |
| `DATABASE_URL`               | `""`     | PostgreSQL connection string                                                |
| `DB_MAX_CONNS`               | `16`     | `pgxpool` max connections (`>= DB_MIN_CONNS`; `>= 3` worker, `>= 4` all)    |
| `DB_MIN_CONNS`               | `2`      | `pgxpool` min connections (`>= 1`)                                          |
| `MIGRATE_ON_START`           | `false`  | Run embedded SQL migrations on startup when `true`                          |
| `PARTITION_LOOKBACK_MONTHS`  | `1`      | Monthly partitions pre-created before current UTC month                     |
| `PARTITION_LOOKAHEAD_MONTHS` | `2`      | Monthly partitions pre-created after current UTC month                      |
| `RUN_MODE`                   | `all`    | `all`, `ingest`, or `worker` (`worker` requires `STORAGE_DRIVER=postgres`)  |
| `WORKER_POLL_INTERVAL`       | `500ms`  | Clean worker poll interval when idle or standby                             |
| `WORKER_BATCH_SIZE`          | `1000`   | Maximum `raw_events` rows processed per worker transaction (`1..5000`)      |
| `WORKER_SHUTDOWN_TIMEOUT`    | `15s`    | Graceful shutdown deadline waiting for active worker batch and lock release |
| `CLOCK_SKEW_FUTURE_MAX`      | `5m`     | Marks `clock_skewed=true` when `client_ts_ms > received_at + threshold`     |
| `CLOCK_SKEW_PAST_MAX`        | `24h`    | Marks `clock_skewed=true` when `client_ts_ms < received_at - threshold`     |

## Endpoints

- `GET /health/live`: liveness probe (`200 OK`).
- `GET /health/ready`: readiness probe (`200 OK` while serving, store `Ping` passes, and worker loop is healthy; returns `{"role":"leader"|"standby"}` when clean worker is enabled; `503 Service Unavailable` during shutdown or failure).
- `OPTIONS /v1/ingest`: CORS preflight (`204 No Content`, disabled in `RUN_MODE=worker`).
- `POST /v1/ingest`: unified event ingest accepting `text/plain`, `application/json`, or omitted `Content-Type`, supporting both a single JSON object and a JSON array batch. Returns `202 Accepted` with `{"accepted": N, "rejected": M}` when at least one event is valid (disabled in `RUN_MODE=worker`).

## Monorepo Commands

```bash
pnpm exec turbo build --filter=@greypan/analytics-server
pnpm exec turbo test --filter=@greypan/analytics-server
```
