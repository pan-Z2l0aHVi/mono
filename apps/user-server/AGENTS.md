# user-server

生态级用户与认证中心（HTTP 外部接口 + gRPC 内部服务）。架构与接口规范见 [ADR-0016](../../docs/adr/0016-user-server-architecture.md) 与 [ADR-0017](../../docs/adr/0017-http-api-conventions.md)。

## 不可绕过的硬不变量

- **全局跨表锁序**：多表写事务严格按 `users (id ASC) -> user_identities (id ASC) -> user_sessions (id ASC) -> refresh_tokens (id ASC)` 获取行锁，禁止反向加锁。
- **密码哈希隔离**：Argon2id 计算在数据库事务外执行，并经进程级并发信号量限流（排队超时返回 `429 rate_limited` + `Retry-After: 1`）。
- **令牌重放与会话单真源**：`user_sessions.revoked_at` 为会话撤销唯一真源；`RotateRefreshToken` 命中已轮转令牌时先提交会话撤销再返回 `ErrTokenReused`；`/register`、`/login`、`/refresh` 全分支（含错误路径）带 `Cache-Control: no-store` 与 `Pragma: no-cache`。
- **内部 gRPC 默认拒绝**：`Unary` 与 `Stream` 双拦截器仅精确放行 `/grpc.health.v1.Health/Check` 与 `Watch`，其余 RPC 须通过 `GRPC_INTERNAL_TOKEN` 常量时间校验；修改 `proto/user/v1/*.proto` 后用 Buf 重生 `internal/gen/user/v1/`，禁止手改生成物。
- **迁移与清理连接隔离**：启动 `goose` 迁移使用独立短生命周期 `*sql.DB`（不带业务 `statement_timeout`）；`CleanupExpired` 归还连接前使用 `context.WithoutCancel` 解锁并在失败时关闭底层连接后再 `conn.Release()`。
- **零外部 DB 测试门禁**：默认 `go test -race -count=1 ./...` 必须在无 PostgreSQL 环境下通过；修改 `repository.Store` 行为时同步在 `internal/repository/storetest` 补齐共享契约测试。
