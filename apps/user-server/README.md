# User Server

Go + Gin backend service starter. Architecture and monorepo boundaries are recorded in [ADR-0013](../../docs/adr/0013-backend-services-architecture.md).

## Run

```bash
pnpm run dev:user-server
```

HTTP listens on `:8080`. Set `GRPC_ADDR=:9090` to enable the gRPC server and standard health service. HTTP and gRPC listeners can be enabled independently by setting the unused address to an empty value.

## Configuration

| Variable              | Default | Purpose                                                 |
| --------------------- | ------- | ------------------------------------------------------- |
| `HTTP_ADDR`           | `:8080` | HTTP listener address; empty disables HTTP              |
| `GRPC_ADDR`           | empty   | gRPC listener address; empty disables gRPC              |
| `GRPC_CLIENT_TARGET`  | empty   | Optional downstream gRPC target                         |
| `GRPC_CLIENT_TIMEOUT` | `3s`    | Maximum deadline applied to every outbound RPC          |
| `GRPC_CLIENT_CA_FILE` | empty   | CA certificate for downstream TLS; empty uses plaintext |
| `LOG_FORMAT`          | `json`  | `json` structured logs or local `pretty` text logs      |
| `SHUTDOWN_TIMEOUT`    | `10s`   | Graceful shutdown deadline                              |
| `GRPC_TLS_CERT_FILE`  | empty   | TLS certificate; set together with key                  |
| `GRPC_TLS_KEY_FILE`   | empty   | TLS private key                                         |

HTTP endpoints: `/health/live`, `/health/ready`, `/hello`, and an in-memory `/items` CRUD example (`GET/POST /items`, `GET/PUT/DELETE /items/:id`). Responses include an `X-Request-ID`; callers may supply one. The current readiness endpoint is process-local and does not check external dependencies. The CRUD example is intentionally ephemeral and must be replaced by a service-owned repository before production use.

The gRPC listener exposes standard health checking and the example item service. Injected gRPC authentication interceptors bypass the standard health service so unauthenticated probes can call `Check` and `Watch`; restrict access to the listener at the network layer when needed. HTTP and gRPC handlers share the same application service. The item service's contract is [item.proto](./proto/user/v1/item.proto); regenerate bindings after editing it:

```bash
pnpm exec turbo run generate:proto --filter=@greypan/user-server
```

The generated bindings are committed outputs and must only be updated through Buf. The reusable outbound client in `internal/grpcclient` applies a bounded deadline and disables configured retries. A service that needs a downstream connection can load `GRPC_CLIENT_TARGET`, `GRPC_CLIENT_TIMEOUT`, and `GRPC_CLIENT_CA_FILE` through `grpcclient.LoadConfigFromEnv` and construct it with `grpcclient.New`. `grpcclient.NewFromEnv` returns an error when `GRPC_CLIENT_TARGET` is unset; use `LoadConfigFromEnv` and branch on `Config.Target` when the downstream service is optional. gRPC auth interceptors are injection points in `server.GRPCOptions`, and HTTP auth middleware is an optional `server.HTTPOptions` hook; no identity provider or token verifier is selected here.

## Monorepo commands

```bash
pnpm exec turbo build --filter=@greypan/user-server
pnpm exec turbo test --filter=@greypan/user-server
```
