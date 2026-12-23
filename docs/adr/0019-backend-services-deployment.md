# ADR-0019: 后端 Go 服务容器化打包、Changesets 纯 SemVer 发布与一键部署

- **状态**：已接受
- **日期**：2026-12-09（2026-12-10 演进为 Changesets 纯 SemVer 发版 + `Deploy Backend` 一键部署）
- **关联文档**：`docs/adr/0002-release-planes.md`、`docs/adr/0013-backend-services-architecture.md`、`docs/adr/0016-analytics-server-architecture.md`、`docs/adr/0017-user-server-architecture.md`、`docs/agents/ci.md`、`docs/agents/release.md`

## 背景

`apps/user-server` 与 `apps/analytics-server` 已完成容器化与 Linux VPS 编排基础，需要进一步实现：自动递增语义版本号、GHCR 对外仅暴露干净的 SemVer 版本镜像标签、以及支持一键上线与按 tag 指定版本部署/回退的标准化运维链路。

## 决策

### 1. 产物形态、镜像命名与构建模板

- **产物唯一形态**：构建并推送多架构（`linux/amd64` + `linux/arm64`）OCI 容器镜像至 GHCR，并同步创建 `<service>/vX.Y.Z` annotated Git tag 与 GitHub Release（附带对应服务 `CHANGELOG.md` 变更摘要，不附二进制压缩包）。
- **全小写仓库路径**：统一推送至 `ghcr.io/pan-z2l0ahvi/mono/<service>`（CI 自动对 `github.repository_owner` 做小写规范化），GHCR 包设为 **Public** 供 VPS 免密 `docker pull`。
- **原生交叉编译与精简运行时**：
  - Builder 使用 `FROM --platform=$BUILDPLATFORM golang:<ver>-alpine@sha256:<index-digest>`，`ENV GOTOOLCHAIN=local`，`CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.version=${VERSION} -X main.commit=${COMMIT}" -o /out/server ./cmd/server`。
  - Runtime 使用 `gcr.io/distroless/static-debian12:nonroot@sha256:<index-digest>`（UID `65532`），exec 形式 `ENTRYPOINT ["/server"]`；所有基础镜像钉死多架构 OCI Image Index digest。
  - 构建上下文限定 `context: apps/<service>`、`file: apps/<service>/Dockerfile`。

### 2. Changesets 纯 SemVer 发布平面与 GitHub Actions 流水线

- **纳入仓库 Changesets 体系（与 Wails 桌面端同构）**：
  - 从 `.changeset/config.json` 的 `ignore` 中移除 `@greypan/user-server` 和 `@greypan/analytics-server`，并在 `scripts/policies/changeset-ignore-coverage.mjs` 的 `allowedPrivateVersioned` 中显式放行（沿用 `privatePackages: { version: true, tag: false }`，两服务保持 `"private": true`，不会被 `npm-publish.yml` 发布到 npm）。
  - 修改后端服务源码的 PR 需附带对应 changeset，由 `Create Version PR` 自动聚合并更新 `package.json` 与 `CHANGELOG.md`。
- **三工作流职责清晰分离**：
  - `.github/workflows/backend-verify.yml`（`Verify Backend Images`）：`pull_request` 只读门禁（`contents: read`，登记在 `AUTO_MERGE_TRIGGER_WORKFLOW_PATHS`，排除 `!**/*.md` 与 `!**/*_test.go`），校验 Go 版本一致性（`.mise.toml` vs `Dockerfile`）、`docker compose --env-file deploy/.env.example -f deploy/compose.yaml config -q`、各 workflow 白名单 / `backend-deploy.yml` 选项 / `deploy/scripts/deploy-remote.sh` 的 `lookup_service_meta()` / `deploy/compose.yaml` 的 `services` 一致性、`deploy-remote.sh` 的 `bash -n` 语法检查，以及多架构干跑构建（`push: false`）。
  - `.github/workflows/backend-images.yml`（`Backend Images`）：仅响应 `pull_request: types: [closed]`（`branches: [main]`，`paths: ['apps/*-server/package.json']`），由 `prepare`（只读）守卫 `merged == true && head.ref == 'changeset-release/main' && head.repo.full_name == github.repository`，对比 `MERGE_SHA^1` 筛出版本号变化的服务；`publish`（`contents: write`、`packages: write`，单服务串行并发锁，显式检出 `merge-sha`）执行纯 SemVer 推送（仅打 `X.Y.Z` 与最高稳定版 `latest`，取消 `push main` 的 `sha-<short>` / `edge`）。
  - **多架构不可变保护与幂等 Re-run 恢复**：构建写入顶层 OCI Index annotation `index:org.opencontainers.image.revision=${MERGE_SHA}`；推送前执行 `docker buildx imagetools inspect --raw`，不存在（`MANIFEST_UNKNOWN`/`not found`）才构建推送；若已存在且顶层 `revision == MERGE_SHA` 则跳过重推并幂等补齐 `latest`、annotated Git tag（`<service>/vX.Y.Z`）与 GitHub Release，其余情况一律 Fail-Closed 拒绝覆写。稳定版 `latest` 判定通过 `git ls-remote --tags` + 带单测的 Node 脚本（`.github/scripts/publish-backend-release.mjs`）完成，禁止吞错。
  - `.github/workflows/backend-deploy.yml`（`Deploy Backend`）：`workflow_dispatch` 手动一键部署与回退入口，绑定 `production` Environment（强前置配置 `Deployment branches = main`），支持 `service`（`user-server` / `analytics-server` / `all`）、`tag`（留空取 `main` 各服务 `package.json` 版本；填 `tag` 时禁止 `service=all`，拒绝跨服务前缀与 `+` 元数据并匿名 `imagetools inspect` 验证 Public 镜像存在）与 `skip_config_sync`（紧急旧 tag 回退时可跳过 `deploy/` 同步）；在生产 VPS 尚未就绪前，工作流中的 SSH 执行步骤保持注释占位并在 runner 侧校验后显式失败退出（fail-closed），待取消注释后正式启用。
- **供应链与干净构建**：启用 Buildx `provenance: mode=max`、`sbom: true`；遵循 `docs/agents/ci.md` 共享缓存单写多读原则，后端构建不写共享 GHA 缓存。

### 3. Linux VPS 生产编排、两阶段 SSH 部署与运行时安全

- **两阶段 SSH 编排（`deploy/scripts/deploy-remote.sh`）**：
  1. **Phase 1（SSH `pre-sync`）**：依赖检查（`docker`/`rsync`/`curl`/`awk`）、`realpath -m` 路径防误删与 `.env` + `compose.yaml` 哨兵校验、重建 `0700` `.rollback-prev/` 快照（备份 `.env` 与 `compose.yaml`）。
  2. **Runner `rsync`**（`skip_config_sync != true`）：使用与 SSH 一致的严格 `-e` 参数推送 `deploy/`，显式排除 `.env`、`compose.override.yaml`、`backups/`、`certs/` 与 `.rollback-prev/`。
  3. **Phase 2（SSH `apply`）**：`docker compose config -q` 预检 → 逐服务顺序部署（先 `docker pull` 再 `umask 077` `mktemp`+`awk`+`mv` 原子更新 `.env`，`docker compose up -d --no-deps <svc>` 避免误伤 `postgres` 或其他服务）→ 健康检查（crash-loop fail-fast → 宿主机直探 `mono-backend_*_edge_net` 容器 IP `/health/live` & `/health/ready`）→ 失败自动回滚（必要时还原 `.rollback-prev/`）→ 成功后删除 `.rollback-prev/`。
- **四层逻辑网络隔离与资源配额**：保持 `user_edge_net`（`172.28.10.0/24`）、`analytics_edge_net`（`172.28.11.0/24`）、`db_net`（`internal: true`）、`grpc_net`（`internal: true`）隔离，双 Go 服务 `read_only: true`、`cap_drop: [ALL]`、`no-new-privileges:true`，`postgres:17-alpine` 位于 `profiles: ["local-db"]`，Caddy 已退役，双 Go 服务仅绑定本机回环端口（`127.0.0.1:8080` / `127.0.0.1:8081`），后续统一复用宿主机现有 Nginx 反向代理并对外屏蔽 `/health/ready`（404）与限流（当前于 `deploy/nginx/README.md` 占位）。
- **数据库与配置兼容纪律**：Deploy workflow 不执行自动 down-migration，schema 与 `compose.yaml` 变更均遵守 N/N-1 **expand-contract** 向后兼容原则。

### 4. 非目标（Non-goals）

- 不引入 Kubernetes / Docker Swarm / HashiCorp Vault 或外部 Prometheus/Grafana 监控栈。
- 不为 `backend-images.yml` 保留第二个 `workflow_dispatch` 发版入口（以幂等 Re-run 替代）。
- 不为 Go 二进制新增 `--healthcheck` 子命令，也不在 `deploy/compose.yaml` 内重复容器化部署 Nginx 网关（复用宿主机现有 Nginx）。

## 新增后端 Go 服务接入清单

1. **接入 Changesets**：确认新服务不在 `.changeset/config.json` 的 `ignore` 中，并在 `scripts/policies/changeset-ignore-coverage.mjs` 的 `allowedPrivateVersioned` 登记。
2. **补齐构建模板**：复制 `Dockerfile` 与 `.dockerignore`，确保 `Go` 版本与 `.mise.toml` 一致，在 `cmd/server/main.go` 声明 `version`/`commit` 变量输出启动日志。
3. **注册发版与部署白名单**：在 `backend-verify.yml`、`backend-images.yml`、`backend-deploy.yml`（`ALLOWLIST` 与 `inputs.service.options`）、`deploy/scripts/deploy-remote.sh`（`lookup_service_meta()`）及 `deploy/compose.yaml`（`services`）中登记新服务名与端口/网络映射。
4. **编排网络、网关与环境变量**：在 `deploy/compose.yaml` 分配独立 `<service>_edge_net` 与配额，在 `deploy/compose.yaml` 仅绑定本机回环端口并在宿主机 Nginx 接入反代、`/health/ready` 404 拦截与限流规则，在 `deploy/.env.example` 新增 `<SERVICE>_IMAGE_TAG`。
5. **首次发版与验证**：附带 `minor` changeset 提交 PR（遵循 `docs/agents/release.md` 的全局 `0.x` 测试版规则，未获人工授权转正式版前保持 `0.x`），验证 `backend-verify.yml` 门禁通过；合入 Version PR 后将新 GHCR 包设为 Public。
