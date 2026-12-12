# @greypan/user-server

## 0.1.1

### Patch Changes

- 207729a: Deepen internal module boundaries across `user-server`: remove dead `internal/grpcclient` package, encapsulate PostgreSQL pool bootstrap/migrations/cleanup in `postgres.Open`, merge `AuthService` and `UserService` into `service.Core` with compiler-enforced nested `internal/service/internal/{password,token}` packages, extract dual-protocol lifecycle and graceful shutdown into `server.Runtime`, and slim `cmd/server/main.go`.

## 0.1.0

### Minor Changes

- 9953629: Migrate `@greypan/user-server` container releases to Changesets pure SemVer (`X.Y.Z` + `latest`), annotated Git tags (`user-server/vX.Y.Z`), and GitHub Releases with one-click `Deploy Backend` workflow support.
