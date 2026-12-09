# Analytics Server

Go + Gin product analytics ingest service starter. Architecture decisions are recorded in [ADR-0016](../../docs/adr/0016-analytics-server-architecture.md), and domain vocabulary lives in [GLOSSARY.md](./GLOSSARY.md).

## Run

```bash
pnpm run dev:analytics-server
```

HTTP listens on `:8081` by default (avoiding collision with `apps/user-server` on `:8080`).

## Configuration

| Variable                | Default  | Purpose                                                        |
| ----------------------- | -------- | -------------------------------------------------------------- |
| `HTTP_ADDR`             | `:8081`  | HTTP listener address (`host:port`)                            |
| `LOG_FORMAT`            | `json`   | `json` structured logs or local `pretty` text logs             |
| `LOG_LEVEL`             | `info`   | `debug`, `info`, `warn`, or `error`                            |
| `SHUTDOWN_TIMEOUT`      | `20s`    | Graceful HTTP drain deadline                                   |
| `SHUTDOWN_DRAIN_DELAY`  | `0s`     | Optional pre-shutdown grace delay after `/health/ready` is 503 |
| `STORE_WRITE_TIMEOUT`   | `5s`     | Timeout applied to `RawEventStore.AppendBatch`                 |
| `MAX_BODY_BYTES`        | `131072` | Maximum HTTP request body size in bytes (128 KiB)              |
| `MAX_BATCH_SIZE`        | `2000`   | Maximum number of events accepted in a single ingest batch     |
| `MAX_INFLIGHT_REQUESTS` | `256`    | Maximum concurrent in-flight `POST /v1/ingest` requests        |
| `CORS_ALLOWED_ORIGINS`  | `*`      | `*` or comma-separated exact origin allowlist                  |
| `MEMORY_SINK_CAPACITY`  | `4000`   | Bounded ring-buffer capacity (Phase 1 in-memory sink only)     |

## Endpoints

- `GET /health/live`: liveness probe (`200 OK`).
- `GET /health/ready`: readiness probe (`200 OK` while serving and store `Ping` passes; `503 Service Unavailable` during shutdown or store failure).
- `OPTIONS /v1/ingest`: CORS preflight (`204 No Content`).
- `POST /v1/ingest`: unified event ingest accepting `text/plain`, `application/json`, or omitted `Content-Type`, supporting both a single JSON object and a JSON array batch. Returns `202 Accepted` with `{"accepted": N, "rejected": M}` when at least one event is valid.

## Monorepo Commands

```bash
pnpm exec turbo build --filter=@greypan/analytics-server
pnpm exec turbo test --filter=@greypan/analytics-server
```
