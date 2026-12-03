# User Server

Shared backend service scaffold (`apps/user-server`) built with Go and Gin. Architectural boundaries and monorepo integration decisions are recorded in [ADR-0013](../../docs/adr/0013-backend-services-architecture.md).

## Structure

- `cmd/server/main.go`: process entrypoint (`ADDR`, default `:8080`) with graceful shutdown.
- `internal/server/router.go`: Gin router wiring (`gin.New()`, `gin.Recovery()`, `middleware.Noop()`, and `GET /hello`).
- `internal/middleware/noop.go`: placeholder middleware for future cross-cutting concerns.
- `internal/handler/hello.go`: minimal `GET /hello` plain-text handler.

## Commands

Run from the repository root:

```bash
# Start in development mode
pnpm run dev:user-server

# Build binary to apps/user-server/bin/user-server
pnpm exec turbo build --filter=@greypan/user-server

# Run Go unit tests with race detector
pnpm exec turbo test --filter=@greypan/user-server
```
