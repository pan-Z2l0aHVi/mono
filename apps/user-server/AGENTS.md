# user-server

生态级用户与认证中心（HTTP 外部接口 + gRPC 内部服务）。架构与安全不变量见 [ADR-0017](../../docs/adr/0017-user-server-architecture.md)，HTTP 协议与错误信封规范见 [ADR-0018](../../docs/adr/0018-http-api-conventions.md)。

## 工程执行约束

- **契约测试同步**：修改 `repository.Store` 接口或实现时，必须在 `internal/repository/storetest` 补齐共享契约测试，确保 `memory` 与 `postgres` 行为一致。
- **零外部 DB 门禁**：默认 `go test -race -count=1 ./...` 必须在无 PostgreSQL 环境下全绿通过（`repository/postgres` 在未设 `TEST_DATABASE_URL` 时自动跳过）。
- **Proto 代码生成**：修改 `proto/user/v1/*.proto` 后运行 Buf 重新生成 `internal/gen/user/v1/`，禁止手改生成物。
