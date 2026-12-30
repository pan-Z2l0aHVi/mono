---
'@greypan/rss-gateway-server': patch
---

Harden `apps/rss-gateway-server` reliability, security boundaries, and test coverage: close L1/singleflight race, add 404-driven `feedRegistry` self-healing, add bounded `CreateFeed` failure cooldown with context protection, add sanitized panic recovery in `feedproxy`, enforce strict `/v1/entries` query parameter validation with accurate remaining L1 `max-age`, and add unit tests for `cmd/server` and `internal/httpx`.
