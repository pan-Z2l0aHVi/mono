# ADR-0016: 用户中心服务 apps/user-server 架构设计

- **状态**：已接受
- **日期**：2026-12-09
- **关联文档**：`docs/adr/0013-backend-services-architecture.md`、`docs/adr/0017-http-api-conventions.md`

## 背景

`apps/user-server`（`@greypan/user-server`）作为 `pan-Z2l0aHVi/mono` 的生态级用户与认证中心，为 Web、Interweave 桌面端提供外部 HTTP/JSON 认证与账号接口，并为下游后端服务提供内部 gRPC 鉴权与用户查询接口。服务保持独立 Go 模块（`apps/user-server/go.mod`），仅依赖 PostgreSQL，不引入 Redis。

## 决策

### 1. 范围与协议边界

- **外部 HTTP（Gin）**：提供 `/v1/auth/{register,login,refresh,logout,logout-all,change-password}`、`/v1/users/me`（`GET`、`PATCH`）、`/v1/users/me/sessions`（`GET`、`DELETE /:id`）与 `/health/{live,ready}`，统一使用 `{"error":{"code":"...","message":"..."}}` 错误信封。
- **内部 gRPC（`package user.v1`）**：提供 `AuthService.VerifyToken`、`UserService.GetUser` 与 `UserService.BatchGetUsers`，由 `proto/user/v1/{auth,user}.proto` 经 Buf 生成至 `internal/gen/user/v1/`。
- **当前非目标**：不包含 RBAC/Admin 管理端、OAuth2/OIDC/Passkey、SMTP 邮件发送、JWKS 非对称签名、Cookie 传输模式与 Redis。

### 2. PostgreSQL 数据模型与单真源

- 采用 `pgx/v5` 连接池、手写参数化 SQL 与 `embed.FS` 嵌入 `goose` 迁移脚本（`internal/db/migrations`），服务启动时通过独立短生命周期 `*sql.DB`（`MaxOpenConns=2`，不带业务 `statement_timeout`）与 `lock.NewPostgresSessionLocker()` 串行自动执行迁移。
- 核心表为 `users`、`user_identities`、`user_sessions` 与 `refresh_tokens`：
  - `user_sessions.id` 直接作为 Token Family，`user_sessions.revoked_at` 为会话撤销唯一真源。
  - 密码登录身份固定为 `provider = 'password'`、`provider_subject = user_id::text`，通过 `UNIQUE (user_id, provider)` 与 `UNIQUE (provider, provider_subject)` 同时保障单用户单密码约束与外部身份扩展性。
  - `users.email_verified_at` 作为数据库预留列存在，不在当前 HTTP 与 Proto 响应中暴露。

### 3. 安全与并发不变量

- **Argon2id 防护**：生产默认参数 `m=65536 KiB, t=3, p=1, keyLen=32, saltLen=16`（支持测试注入低开销参数），严禁在数据库事务内执行；通过进程级并发信号量（`ARGON2_MAX_CONCURRENCY`）在过载时快速返回 `429 rate_limited`。
- **全局跨表锁序**：所有多表写事务严格按 `users (id ASC) -> user_identities (id ASC) -> user_sessions (id ASC) -> refresh_tokens (id ASC)` 顺序获取行锁：
  - `CreateSessionForVerifiedLogin` 先锁 `users FOR NO KEY UPDATE` 串行化同用户并发登录，防止活跃会话上限（`MAX_ACTIVE_SESSIONS_PER_USER`）幻读击穿与禁用态竞态。
  - `ChangePasswordAndRevokeOthers` 依次锁 `users FOR SHARE`（断言 `active`）、`user_identities FOR UPDATE`（`credential_hash` CAS 并更新 `updated_at`）与活跃 `user_sessions FOR UPDATE`（断言当前会话仍活跃），随后撤销其余会话。
  - `RotateRefreshToken` 依次锁 `user_sessions FOR UPDATE` 与 `refresh_tokens FOR UPDATE`，以数据库 `NOW()` 为单一时钟源并受 `SESSION_MAX_LIFETIME` 封顶；命中已轮换令牌时先提交会话撤销再返回 `ErrTokenReused`。客户端承担刷新请求 single-flight 串行化契约。
- **内部 gRPC 安全**：同时注册 `Unary` 与 `Stream` 拦截器，默认拒绝并仅精确放行 `/grpc.health.v1.Health/Check` 与 `Watch`；要求 metadata `authorization` 恰好含 1 个 `Bearer ` 值并以 SHA-256 + `subtle.ConstantTimeCompare` 校验 `GRPC_INTERNAL_TOKEN`（`>= 32` 字节且与 `JWT_SECRET` 互异）；支持成对校验的 `GRPC_TLS_CERT_FILE` / `GRPC_TLS_KEY_FILE`。
- **HTTP 防护**：使用 `gin.New()` 装配白名单访问日志与自定义脱敏 `Recovery`（不 dump 请求头与请求体），限制请求体 `64 KiB`（`http.MaxBytesReader`），默认 `SetTrustedProxies(nil)`，并对 `/register`、`/login`、`/refresh` 全部响应分支设置 `Cache-Control: no-store` 与 `Pragma: no-cache`。

### 4. 运维可靠性与测试策略

- 业务 `pgxpool` 配置 `ConnectTimeout`、`lock_timeout` 与 `statement_timeout`，启动 `Ping` 在 `DB_CONNECT_TIMEOUT` 内指数退避重试。
- 后台每 5s 探测数据库就绪并同步 `grpc.health.v1.Health`（仅在 `SERVING <-> NOT_SERVING` 状态跃迁时打日志）；后台清理协程（`CLEANUP_INTERVAL`，`0` 关闭）独占单连接持 `pg_try_advisory_lock` 分批删除过期行（每批 1000 行、单轮上限 50 批、`FOR UPDATE SKIP LOCKED`），退出时使用 `context.WithoutCancel` 解锁并在失败时关闭底层连接后经 `conn.Release()` 归还连接池槽位。
- 停机执行 4 步优雅关闭：(1) 置 `draining`、关闭 gRPC Health、立即取消后台协程并等待可选 `SHUTDOWN_DRAIN_DELAY`；(2) 并发停止 HTTP 与 gRPC 服务；(3) 等待后台协程退出；(4) 关闭数据库连接池。
- 仓储层对外暴露粗粒度原子接口 `repository.Store`，`memory` 与 `postgres` 共享 `internal/repository/storetest` 契约测试套件，确保默认 `go test -race -count=1 ./...` 零外部数据库通过，设置 `TEST_DATABASE_URL` 时完整覆盖真实 PostgreSQL。

## 影响与取舍

- 下游业务服务可通过内部 gRPC 实时验证会话有效性与查询用户信息，无需共享数据库。
- 分布式 IP / 账号级防暴力破解限流由网关或反向代理层承担，服务本身保持无状态以支持多副本水平扩展。
