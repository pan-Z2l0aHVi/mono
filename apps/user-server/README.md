# @greypan/user-server

`pan-Z2l0aHVi/mono` 生态级用户与认证中心服务（Go + Gin + gRPC + PostgreSQL）。完整架构决策与安全不变量见 `docs/adr/0016-user-server-architecture.md`。

## 核心能力

- **外部 HTTP API（`/v1/auth/*`、`/v1/users/me*`）**：
  - 密码注册与登录（Argon2id + 进程级并发信号量）、短生命周期 HS256 Access Token、Refresh Token 轮换与严格重放检测、登出 / 全端登出、修改密码（撤销其他会话）、当前用户资料 CRUD、活跃会话查看与按 ID 撤销。
  - 健康检查：`GET /health/live`（进程存活）与 `GET /health/ready`（数据库就绪与停机摘流）。
- **内部 gRPC API（`user.v1.AuthService`、`user.v1.UserService`）**：
  - `VerifyToken`（校验 JWT 签名并实时查询数据库确认会话与账号活跃态）、`GetUser`、`BatchGetUsers`（上限 100 UUID、自动去重）。
  - 启用 `GRPC_ADDR` 时强制要求 `GRPC_INTERNAL_TOKEN`（`Unary` + `Stream` 双拦截器，仅放行 `grpc.health.v1.Health/Check` 与 `Watch`），可选 `GRPC_TLS_CERT_FILE` / `GRPC_TLS_KEY_FILE`。
- **持久化与自动迁移**：
  - PostgreSQL + `pgx/v5` 连接池 + 手写参数化 SQL + 嵌入 `goose` SQL 迁移（启动时通过独立 `*sql.DB` 与 PostgreSQL session advisory lock 自动执行）。

## 本地开发

1. 启动本地 PostgreSQL 17（自动初始化 `user_server` 开发库与 `user_server_test` 测试库）：
   ```bash
   docker compose -f apps/user-server/compose.yaml up -d
   ```
2. 复制环境变量并启动服务：
   ```bash
   cp apps/user-server/.env.example apps/user-server/.env
   set -a && source apps/user-server/.env && set +a
   pnpm exec turbo run dev --filter=@greypan/user-server
   ```

## 测试与 Proto 生成

- **默认单元与契约测试（零外部数据库，运行 `memory.Store`）**：
  ```bash
  pnpm exec turbo run test --filter=@greypan/user-server
  ```
- **完整 PostgreSQL 集成测试（基于独立测试库 `user_server_test` 运行 `storetest`）**：
  ```bash
  docker compose -f apps/user-server/compose.yaml up -d
  TEST_DATABASE_URL="postgres://user_server:user_server_dev_password@127.0.0.1:15432/user_server_test?sslmode=disable" \
    go test -race -count=1 ./...
  ```
- **重新生成 Protobuf / gRPC 绑定代码**：
  ```bash
  pnpm exec turbo run generate:proto --filter=@greypan/user-server
  ```

## 客户端契约说明

- 客户端（Web / Interweave）须对并发刷新请求执行 single-flight 串行化；复用已轮换的 Refresh Token 会触发严格重放检测并吊销整条会话（`401 token_reused`）。
- 分布式 IP / 账号级防暴力破解限流由网关或反向代理承担；服务进程内通过 Argon2id 并发信号量（`ARGON2_MAX_CONCURRENCY`）防止内存与 CPU 过载。
