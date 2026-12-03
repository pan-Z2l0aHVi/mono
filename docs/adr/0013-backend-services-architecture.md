# ADR-0013: 后端服务架构与 Monorepo 集成边界

- **Date**: 2026-12-03
- **Status**: 已接受

## 背景

本仓此前只有前端工具包、文档站与桌面应用 `apps/interweave`（唯一 Go 模块）。随着 monorepo 扩充独立后端服务，需要在一开始就明确产品专属服务与公共服务的命名与所有权边界、默认 Go Web 框架、Go 模块组织方式以及与既有 pnpm/Turborepo/CI 门禁体系的集成方式，避免后续服务增多后目录拓扑和工具链发生漂移。

## 决策

- **目录与命名边界**：所有后端服务统一扁平落在 `apps/<name>-server/` 下，按命名与所有权分为两类，并在 [`ARCHITECTURE.md`](../../ARCHITECTURE.md) 登记角色：
  - **产品专属服务**（`apps/<product>-server/`）：与既有产品同名（如 `interweave-server`），仅服务该产品，不对外承诺跨产品契约。
  - **公共服务**（`apps/<func>-server/`）：以通用领域/能力命名（如首个样板 `apps/user-server/`），面向多产品复用，禁止反向依赖特定产品的业务逻辑。
- **默认 Go Web 框架**：采用 **Gin**（`github.com/gin-gonic/gin`）作为默认 HTTP 框架，中间件与路由按 `gin.New()` + `gin.Recovery()` + 自定义中间件链装配。
- **独立 Go 模块（暂不引入 `go.work`）**：每个 `apps/*-server/` 维护独立 `go.mod`（`module github.com/pan-Z2l0aHVi/mono/apps/<name>-server`），与 `apps/interweave` 保持一致。在没有真实跨服务复用代码之前，不引入根 `go.work`，也不预建空的 `packages/go-*` 共享库。
- **薄 `package.json` 接入 Monorepo 编排**：每个后端服务放置薄 `package.json`（`@greypan/<name>-server`，`private: true`），把 `go build -o bin/<name>-server ./cmd/server`、`go test -race -count=1 ./...`、`go run ./cmd/server` 接入 `turbo build/test/dev`，同步在根 `package.json` 提供 `dev:<name>-server`、在 `.changeset/config.json` 列入 `ignore`、在 `commitlint.config.js` 登记 scope。Go 格式与静态检查由既有 `check-go` 自动扫描全仓 `go.mod` 覆盖，CI 缓存与触发路径泛化为 `apps/*/go.{mod,sum}`。
- **单服务最小内部骨架**：服务内部采用 `cmd/server/main.go`（入口与优雅退出）+ `internal/server/`（路由装配与 `httptest` 单测）+ `internal/middleware/`（中间件）+ `internal/handler/`（HTTP 处理器）的标准分层。

## 备选方案与取舍

- **单独新建 `services/` 顶级目录或拆分子目录**：虽可从路径层面硬区分产品专属与公共服务，但会增加 pnpm workspace、Turbo 和门禁扫描的新顶级根；保持扁平 `apps/<name>-server/` 更贴合本仓「应用都在 `apps/`」的现有约定。
- **选用 Echo / Chi / 标准库 `net/http`**：均可行，但 Gin 在 Go 生态中装机量与中间件生态最主流，团队与 AI 工具链心智成本最低。
- **提前引入根 `go.work` 与空 `packages/go-kit`**：在仅有单个空样板服务时属于过早抽象，会额外引入跨模块本地替换与 CI 同步复杂度；待第二个真实需要复用 Go 代码的后端服务落地时再按需引入。
- **纯 Go 目录、不放 `package.json`**：虽少一个清单文件，但会脱离 `pnpm run build` / `pnpm run test` / `commitlint` / `check-context` 统一治理面，与 `apps/interweave` 的一等公民集成方式分裂。

## 后果

- 新增任意 `apps/<name>-server/` 均可直接复用 `apps/user-server/` 骨架，只需同步登记 `package.json`、`.changeset/config.json`、`commitlint.config.js` 与 `ARCHITECTURE.md` 即可接入全仓构建、测试、lint 与 CI 缓存。
- 各服务当前依赖与版本完全隔离、互不牵连；后续若出现跨后端共享的认证、日志或错误码包，再通过新 ADR 引入 `packages/go-*` 与根 `go.work`。
