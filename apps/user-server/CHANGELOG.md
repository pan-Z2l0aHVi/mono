# @greypan/user-server

## 0.1.2

### Patch Changes

- 4ea7eb5: Upgrade vulnerable Go third-party dependencies (`github.com/quic-go/quic-go` to `v0.59.1`, `golang.org/x/net` to `v0.64.0`) to remediate known CVEs (`GO-2026-5676`, `GO-2026-7052`, `GO-2026-7051`).
- 3ca7ca1: Harden Go runtime safety and graceful shutdown: register signal handling before PostgreSQL bootstrap with detached migration timeouts, cap HTTP header and gRPC receive sizes, recover gRPC interceptor panics, bound Argon2id verification key lengths, and default local Compose Postgres binding to loopback.
  
  Ops: Local `apps/user-server/compose.yaml` adds `POSTGRES_BIND_HOST` (default `127.0.0.1`); set `POSTGRES_BIND_HOST=0.0.0.0` to restore non-loopback local port binding if needed.

## 0.1.1

### Patch Changes

- 207729a: Deepen internal module boundaries across `user-server`: remove dead `internal/grpcclient` package, encapsulate PostgreSQL pool bootstrap/migrations/cleanup in `postgres.Open`, merge `AuthService` and `UserService` into `service.Core` with compiler-enforced nested `internal/service/internal/{password,token}` packages, extract dual-protocol lifecycle and graceful shutdown into `server.Runtime`, and slim `cmd/server/main.go`.

## 0.1.0

### Minor Changes

- 9953629: Migrate `@greypan/user-server` container releases to Changesets pure SemVer (`X.Y.Z` + `latest`), annotated Git tags (`user-server/vX.Y.Z`), and GitHub Releases with one-click `Deploy Backend` workflow support.
