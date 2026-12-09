# ADR-0019: 后端 Go 服务容器化打包、GHCR 发布与 Linux VPS 生产部署

- **状态**：已接受
- **日期**：2026-12-09
- **关联文档**：`docs/adr/0002-release-planes.md`、`docs/adr/0013-backend-services-architecture.md`、`docs/adr/0016-analytics-server-architecture.md`、`docs/adr/0017-user-server-architecture.md`、`docs/agents/ci.md`、`docs/agents/release.md`

## 背景

`apps/user-server` 与 `apps/analytics-server` 已完成核心业务逻辑与本地测试闭环，需要建立一套统一的容器化打包、多架构镜像发布与 Linux VPS 生产部署规范，同时沉淀为面向未来所有 `apps/*-server` 后端 Go 服务的可复用模板，并与 npm Changesets / Wails 桌面端发布平面保持完全隔离。

## 决策

### 1. 产物形态、镜像命名与构建模板

- **产物唯一形态**：仅构建并推送多架构（`linux/amd64` + `linux/arm64`）OCI 容器镜像至 GHCR，不发布 GitHub Release 二进制压缩包。
- **全小写仓库路径**：因仓库 owner `pan-Z2l0aHVi` 含大写字母而 OCI/GHCR 规范要求全小写，镜像统一推送至 `ghcr.io/pan-z2l0ahvi/mono/<service>`（CI 内自动对 `github.repository_owner` 做小写规范化）。
- **原生交叉编译与精简运行时**：
  - Builder 阶段使用 `FROM --platform=$BUILDPLATFORM golang:<ver>-alpine@sha256:<index-digest>`，设置 `ENV GOTOOLCHAIN=local`，通过 `CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT}" -o /out/server ./cmd/server` 原生交叉编译，避免慢速 QEMU 模拟。
  - `ARG VERSION` / `ARG COMMIT` 置于最终 `RUN go build` 之前以保护 `go mod download` 与源码层缓存；明文禁止通过 `ARG` 传凭据（因 `provenance: mode=max` 会记录 `build-args`，私仓凭据须使用 `--mount=type=secret`）。
  - Runtime 阶段统一使用 `gcr.io/distroless/static-debian12:nonroot@sha256:<index-digest>`（UID `65532`），exec 形式 `ENTRYPOINT ["/server"]` 保障 PID 1 直收 `SIGTERM`。
  - 所有基础镜像必须钉死**多架构 OCI Image Index（manifest list）digest**，并定期（或通过 Dependabot `docker` 生态）刷新以获取安全与根证书更新。
- **构建上下文边界**：严格限定 `context: apps/<service>`、`file: apps/<service>/Dockerfile`，使各服务 `apps/<service>/.dockerignore` 原生生效；若未来出现跨服务共享 Go 模块，再演进为仓库根 context + `<Dockerfile>.dockerignore`。

### 2. 发布平面与 GitHub Actions 流水线

- **与 npm Changesets 发布平面隔离**：后端 Go 服务不参与 npm 包版本发布与发版变更日志；按 `CONTRIBUTING.md` 与 `docs/agents/release.md`，仅修改内部私有 Go 服务、部署配置或文档的 PR 仍须附带仅含两行 `---` 的空壳 `.changeset/*.md` 以通过 `check-changeset` 门禁。
- **只读 PR 验证与发布平面双工作流隔离**：对齐仓库既有 `wails-verify.yml` / `wails-release.yml` 拓扑不变量（所有 `pull_request` workflow 必须全文件零写权限并登记至 `AUTO_MERGE_TRIGGER_WORKFLOW_PATHS` 与 `pr-auto-update-queue.yml`）：
  - `.github/workflows/backend-verify.yml`（`Verify Backend Images`）：仅响应 `pull_request`（`branches: [main]`），全程仅 `contents: read`，执行 Go 版本一致性门禁（比对 `.mise.toml` `[tools].go` 与 `Dockerfile`）、白名单完整性断言与单架构（`linux/amd64`）干跑构建（`push: false`）。
  - `.github/workflows/backend-images.yml`（`Backend Images`）：仅响应 `push`（`branches: [main]`、`tags: ['*-server/v*']`）与 `workflow_dispatch`，顶层 `contents: read`，仅 `publish` Job 授予 `packages: write`（不授予 `id-token: write`）；第三方 Action 全部固定 40 位 commit SHA + 版本注释。
- **触发与 Tag 语义**：
  - `push` 到 `main`：由 `resolve` Job 按路径精确计算变更服务（workflow 自身变更触发全量白名单服务），推送 `sha-<short>` + `edge`。
  - `push` 匹配 `tags: ['*-server/v*']`：强校验 `<service>/vX.Y.Z`（含可选 `-prerelease`）与 `origin/main` 祖先血缘，推送精确 `X.Y.Z`（不含 `v` 前缀，不推送可变 `X.Y`/`X`）+ `sha-<short>`；仅当稳定版 tag 为该服务全量稳定版中的最高版本时更新 `latest`。
  - `workflow_dispatch`：仅允许在 `refs/heads/main` 上触发，提供 `service` 与 `publish_edge`（默认 `false`），不开放 `publish_latest`，防止伪造无 Git tag 的 `latest`。
- **Fail-Closed 不可变防覆盖与并发队列**：
  - 仅针对 SemVer 发布 tag（`X.Y.Z`），在 `docker/login-action` 之后执行 `docker buildx imagetools inspect`；仅明确返回 `MANIFEST_UNKNOWN` / `manifest unknown` / `not found` 时放行，已存在或鉴权/网络错误均 Fail-Closed 失败（不拦截同 commit 已推送的 `sha-<short>`）。
  - `push(main)` 与 `workflow_dispatch` 共用 `backend-images-main-<service>` 并发组，tag 发布使用 `backend-images-release-<service>` 并发组，均设 `cancel-in-progress: false`（注：GitHub Actions 单组上限为 1 运行 + 1 排队，勿在短时间内对同一服务连续推送 `>=3` 个 release tag）。
- **供应链与干净构建**：启用 Buildx `provenance: mode=max` 与 `sbom: true`；遵循 `docs/agents/ci.md` 的 GitHub Actions 缓存单写多读边界，后端构建与发布 workflow 不写入共享 GHA 缓存，始终从源码干净构建。

### 3. Linux VPS 生产编排与运行时安全

- **目录职责**：根目录 `deploy/` 存放生产 `compose.yaml`、`Caddyfile`、`.env.example`、`README.md` 与 `caddy/Dockerfile`；各服务目录保留 `Dockerfile` 与 `.dockerignore`。
- **定制 Caddy 网关**：通过 `deploy/caddy/Dockerfile` 使用 `xcaddy` 编译固定版本的 `github.com/mholt/caddy-ratelimit`，配置全局 `order rate_limit before reverse_proxy`、按 `{http.vars.client_ip}` 分级限流（含 `user-server` Argon2id 认证接口独立严格限流区与 `analytics-server` 按 IP 限流）、字节级对齐的 `request_body`（`64KiB` / `128KiB`）、外网屏蔽 `/health/ready`（返回 `404`）而内部主动探活 `/health/ready`（`3s` 周期），并挂载 `caddy_data` / `caddy_config` 命名卷。
- **四层逻辑网络隔离**：
  - `user_edge_net`（`172.28.10.0/24`）：仅 `caddy` + `user-server`（`HTTP_TRUSTED_PROXIES=172.28.10.0/24`）。
  - `analytics_edge_net`（`172.28.11.0/24`）：仅 `caddy` + `analytics-server`（两后端服务互相不可见；`analytics-server` 路由显式 `SetTrustedProxies(nil)`）。
  - `db_net`（`internal: true`）：仅 `user-server` + `postgres`。
  - `grpc_net`（`internal: true`）：`user-server`（`GRPC_ADDR=:9090` + 强制 `GRPC_INTERNAL_TOKEN` + 可选 gRPC TLS）+ 未来内部 gRPC 调用方。
- **内存配额与停机预算对齐**：
  - `user-server`：`ARGON2_MAX_CONCURRENCY=2`、`mem_limit: 512m`、`GOMEMLIMIT=420MiB`、`SHUTDOWN_DRAIN_DELAY=5s`、`SHUTDOWN_TIMEOUT=15s`、`stop_grace_period: 30s`、`APP_ENV=production`。
  - `analytics-server`：`MEMORY_SINK_CAPACITY=1000`、`mem_limit: 512m`、`GOMEMLIMIT=420MiB`、`SHUTDOWN_DRAIN_DELAY=5s`、`SHUTDOWN_TIMEOUT=20s`（+ 5s `storeCloseTimeout`）、`stop_grace_period: 40s`、强制显式配置 `CORS_ALLOWED_ORIGINS`。
- **数据库切换与容器加固**：`postgres:17-alpine` 置于 `profiles: ["local-db"]`，清空 `COMPOSE_PROFILES=` 即可无痛切换外部托管 PostgreSQL（需开启 `sslmode=require` 或 `verify-full`）；双 Go 服务均为 `read_only: true`、`cap_drop: [ALL]`、`no-new-privileges:true`；生产 `.env` 强制固定不可变 tag，升级遵循 `pg_dump` 备份 + **expand-contract** 向前兼容迁移纪律。

### 4. Phase 1 非目标（Non-goals）

- 不引入 Kubernetes / Docker Swarm / HashiCorp Vault 或外部 Prometheus/Grafana 监控栈。
- 不为 Go 二进制新增 `--healthcheck` 子命令（由 Caddy 内部主动探测 `/health/ready` 负责流量摘除 + 外部监控探测 `/health/live`）。
- 不独立推送 Caddy 镜像至 GHCR（VPS 侧通过 `docker compose build caddy` 构建）。
- 不引入 Trivy/Grype 阻塞式漏洞门禁与 `attestations: write`，不自动定时清理 GHCR 历史 `sha-*` 镜像（先以文档约定保留策略）。

## 新增后端 Go 服务接入清单

1. **忽略 Changesets**：按 [ADR-0013](./0013-backend-services-architecture.md) 在 `.changeset/config.json` 的 `ignore` 中登记该服务包名。
2. **补齐构建模板**：从 `apps/analytics-server/` 或 `apps/user-server/` 复制 `Dockerfile` 与 `.dockerignore`，确保入口为 `./cmd/server`、`Go` 版本与 `.mise.toml` 一致，并在 `cmd/server/main.go` 声明 `version`/`commit` 变量输出启动日志。
3. **注册发布白名单**：在 `.github/workflows/backend-verify.yml` 的 `ALLOWLIST` 与 `.github/workflows/backend-images.yml` 的 `workflow_dispatch.inputs.service.options`、`ALLOWLIST` 中添加新服务名。
4. **编排独立网络与资源配额**：在 `deploy/compose.yaml` 新增服务定义，为其分配独立 `<service>_edge_net` 子网，按峰值内存与停机链设置 `mem_limit`、`GOMEMLIMIT`、`SHUTDOWN_DRAIN_DELAY` 与 `stop_grace_period`。
5. **配置网关防护与环境变量**：在 `deploy/Caddyfile` 新增域名站点、`respond /health/ready 404`、`request_body` 上限、`rate_limit` 规则与 `reverse_proxy` 主动探活；在 `deploy/.env.example` 新增不可变 `<SERVICE>_IMAGE_TAG` 及必填项。
6. **验证流水线与本地构建**：附带空壳 changeset 提交 PR，验证 `backend-verify.yml` 门禁与干跑通过。
