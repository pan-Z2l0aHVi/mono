---
'@greypan/user-server': patch
---

Deepen internal module boundaries across `user-server`: remove dead `internal/grpcclient` package, encapsulate PostgreSQL pool bootstrap/migrations/cleanup in `postgres.Open`, merge `AuthService` and `UserService` into `service.Core` with compiler-enforced nested `internal/service/internal/{password,token}` packages, extract dual-protocol lifecycle and graceful shutdown into `server.Runtime`, and slim `cmd/server/main.go`.
