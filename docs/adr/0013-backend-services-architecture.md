# ADR-0013: 后端服务架构与最小启动模板

- **Date**: 2026-12-03
- **Status**: 已接受

## 背景

本仓库需要一套轻量、可复制的 Go 服务架构约定与最小启动模板，供公共服务和产品专属服务共用。目标是在保持少量明确分层边界的前提下，让新服务快速跑通启动、HTTP 请求与服务间调用闭环，并按需引入基础设施。

## 决策

- **仓库与模块边界**：后端服务统一置于 `apps/<name>-server/`（私有薄 `package.json` 接入 pnpm/Turborepo，提供 build/dev/test 与根级 `dev:<name>-server` 脚本）。每个服务维护独立 `go.mod`，暂不引入根 `go.work` 或空共享 Go 包。
- **双传输分层**：面向前端与外部客户端默认使用 Gin + HTTP/JSON；后端服务间默认使用 gRPC（Protocol Buffers 为契约来源，生成代码禁止手改）。HTTP 与 gRPC 均可按需独立启用，共享应用逻辑与进程生命周期；业务错误码在两种传输间保持可映射。
- **最小工程骨架**：采用 `cmd/server` 入口与 `internal/` 按需分层（`config`、`server`、`service`、`repository`、`middleware` 等，依赖由传输入口流向应用逻辑，仅在确有持久化需求时实现 repository）。统一内置配置加载、结构化日志、request ID、HTTP 健康探针与标准 gRPC health service（认证拦截器必须放行 health RPC）。
- **可靠性与安全基线**：服务间 RPC 必须设置 deadline，默认不自动重试，暂不集成服务发现；HTTP 与 gRPC 共用优雅关停协调。认证校验逻辑、TLS 证书管理、数据库/缓存/队列等有状态依赖以及容器平台配置均不由模板硬编码，由具体服务或部署层按需接入。
- **Monorepo 与发布接入**：后端服务作为私有包纳入 Changesets 纯 SemVer 版本化（`allowedPrivateVersioned` 显式放行），Go 格式与静态检查由全仓 CI 统一覆盖。

## 后果

- 轻量服务只启用实际需要的 listener 与依赖，避免空服务背负冗余基础设施；现有服务（如用户中心、分析服务、RSS 网关）均在此骨架上按需演进。
- 不提前建设共享 Go 包、服务发现或自动重试，出现真实跨服务共用需求后再通过新 ADR 决策。
- 业务服务不得直接读取其他服务的数据库；跨服务数据访问须经 API/gRPC 契约边界。
