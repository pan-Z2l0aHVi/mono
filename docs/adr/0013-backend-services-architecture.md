# ADR-0013: 后端服务架构与最小启动模板

- **Date**: 2026-12-03
- **Status**: 已接受

## 背景

本仓库需要一套轻量、可复制的 Go 服务启动模板，供公共服务和产品专属服务共同使用。模板优先让新服务快速跑通启动、HTTP 请求和服务间调用闭环；业务结构保持少量明确约定，基础设施按需引入。

## 决策

### 仓库边界

- 后端服务统一落在 `apps/<name>-server/`。产品专属服务按产品命名，公共服务按通用能力命名，并在 [`ARCHITECTURE.md`](../../ARCHITECTURE.md) 登记角色。
- 每个服务维护独立 `go.mod`，暂不引入根 `go.work` 或空的 Go 共享包。
- 每个服务用私有薄 `package.json` 接入 pnpm/Turborepo，提供 build、dev、test 脚本；根目录提供 `dev:<name>-server` 命令。

### 传输与服务边界

- 面向前端和外部 HTTP 客户端使用 Gin + HTTP/JSON；后端服务之间默认使用 gRPC。
- 启动模板包含可独立启用的 HTTP 与 gRPC 服务端能力。按服务需求启用监听端点；两者共享应用逻辑与进程生命周期。
- gRPC 接口以 Protocol Buffers 为契约来源，并由 generator 产生 Go 代码。生成代码不得手写或手改；修改 `.proto` 后运行对应生成器。模板基线注册标准 gRPC health service；注入的认证拦截器必须放行标准 health RPC，供探针调用；业务 RPC 按服务契约添加。
- 服务间客户端目标地址通过环境变量配置；每次 RPC 必须设置 deadline，默认不自动重试。首版不集成服务发现。
- HTTP 使用统一错误响应结构（详见 [ADR-0018](./0018-http-api-conventions.md)）；gRPC 使用标准 status code。稳定业务错误码应能在两种传输间映射。
- 模板提供认证中间件/拦截器接入点，不内置具体 token 校验或身份提供方。gRPC 认证仅作用于业务 RPC；标准 health RPC 不要求认证，必要时由网络层限制 listener 的访问范围。

### 最小工程骨架

- Gin 是默认 HTTP 框架，路由通过 `gin.New()` 装配 Recovery 和项目中间件。
- 目录采用 `cmd/server` 进程入口，以及 `internal/config`、`internal/server`、`internal/handler`、`internal/service`、`internal/repository`、`internal/middleware` 等按需分层。依赖从传输入口流向应用逻辑；repository 只在服务确有持久化需求时实现。
- 首版提供环境变量配置、结构化日志及本地友好输出、request ID、HTTP liveness/readiness 和 gRPC 标准 health checking。
- HTTP 与 gRPC 共用启动/关停协调。收到终止信号后停止接收新请求、优雅排空在途请求，并受配置的关停期限约束。
- gRPC 支持本地明文和 TLS 配置入口；证书签发、分发和轮换由部署层负责。
- 模板产出单个 Go 可执行文件。容器镜像和部署平台配置由部署层决定。
- 模板基线提供轻量示例演示 HTTP handler、service 与 repository 边界，数据库、迁移、缓存、消息队列不属于模板默认内容；具体服务按需接入持久化与业务 RPC（如 `apps/user-server/` 已演进为含 PostgreSQL 持久化与 gRPC 业务 RPC 的用户中心，见 [ADR-0017](./0017-user-server-architecture.md)）。
- 提供启动、健康检查和示例接口的最小自动化测试。首版统一日志和 request ID；metrics/tracing 按服务需求后续接入。

### Monorepo 集成

- 服务包名为 `@greypan/<name>-server`，`private: true`。`build` 生成 `bin/<name>-server`，`dev` 启动服务，`test` 运行 Go 测试。
- 通过 Changesets 纯 SemVer 版本化（`privatePackages: { version: true, tag: false }`）：不列入 `.changeset/config.json` 的 `ignore`，而在 `scripts/policies/changeset-ignore-coverage.mjs` 的 `allowedPrivateVersioned` 显式放行（详见 [ADR-0019](./0019-backend-services-deployment.md)）；同步在 `commitlint.config.js` 登记 scope、在根 `package.json` 提供开发命令。
- Go 格式与静态检查由全仓 `check-go` 覆盖；CI 缓存和触发路径覆盖 `apps/*/go.mod`、`apps/*/go.sum`。

## 取舍

- Gin 与 gRPC 分别服务前端/外部 HTTP 调用和后端服务调用，避免让浏览器承担内部 RPC 协议。
- HTTP 和 gRPC 都作为可启用能力，保留轻量服务只启动实际使用的 listener。
- 模板固定必要的配置、日志、生命周期与健康检查，数据库等有状态基础设施由具体服务决策，避免空服务背负无用依赖。
- 应用分层只保留 handler、service、repository 等少量显式边界，不强制完整 DDD 模型。
- 不提前建设服务发现、自动重试、容器平台集成或共享 Go 包；出现真实共用需求后通过新 ADR 决策。

## 后果

- `apps/user-server/` 源自本模板，现已演进为带 PostgreSQL 持久化、goose 迁移与 gRPC 鉴权接口的用户中心（详见 [ADR-0017](./0017-user-server-architecture.md)）；新增服务可参考其分层骨架与 Monorepo 集成方式，按需启用 HTTP/gRPC listener 与基础设施。
- 改动 Proto 契约时必须运行代码生成并审查源 `.proto` 与生成结果；业务服务不得直接读取其他服务的数据库。
- 模板及脚本的具体行为以源码和 `package.json` 为准；本 ADR 记录稳定边界与设计理由。
