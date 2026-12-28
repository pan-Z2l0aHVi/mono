# 架构决策记录（ADR）索引

ADR 仅作按需查阅的架构背景参考，**常规任务默认不读**；仅在修改跨模块核心架构或需核实设计取舍时按「何时读取」列查阅。若随迭代偏移，以最新源码、配置与测试为准。

| ADR                                                      | 状态   | 决策                                                         | 何时读取                                                                             |
| -------------------------------------------------------- | ------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| [0001](./0001-build-toolchain.md)                        | 已接受 | 统一构建工具链与本地 POSIX 边界                              | 修改 Vite Plus、构建、测试工具链或 `mise` 环境                                       |
| [0002](./0002-release-planes.md)                         | 已接受 | npm、Wails 与后端容器镜像三发布平面隔离                      | 修改 npm / Wails / 后端容器发布流程或 Version PR 权限                                |
| [0003](./0003-web-ui-components.md)                      | 已接受 | Web UI 组件架构与内置无障碍回退                              | 修改 `web-ui` 公共契约、事件模型、框架类型、icon 或 `aria*` 文案                     |
| [0004](./0004-web-ui-composition.md)                     | 已接受 | Web UI 组合、渲染与受控 Layout 架构                          | 修改 overlay 定位、portal、token、`@lit/context`、toast 或 `layout[mobile]`          |
| [0005](./0005-monorepo-tooling-and-scripts.md)           | 已接受 | 脚本执行面、依赖拓扑门禁与 `monorepo-kit` 链协议             | 修改 `scripts/` 边界、依赖门禁、`monorepo-kit` 插件链或 `testPorts`                  |
| [0006](./0006-md-to-meta.md)                             | 已接受 | 通用 markdown 结构化引擎 `md-to-meta`                        | 修改 meta 节点投影、围栏落盘、`theme.css` 或 README 渲染边界                         |
| [0007](./0007-interweave-backend.md)                     | 已接受 | Interweave 后端分层、Wails allowlist 与 SQLite WAL           | 修改 `interweave` Go 模块、Wails Service、bindings 或 SQLite 并发模型                |
| [0008](./0008-interweave-menu-and-settings.md)           | 已接受 | Interweave 菜单、Go 拥有设置与 Win11 Snap 特殊处理           | 修改 Interweave 菜单形态、设置所有权、dev/prod 隔离或 Windows 顶栏                   |
| [0009](./0009-interweave-mcp-backend.md)                 | 已接受 | Interweave 内嵌无状态 MCP 后端架构与安全边界                 | 修改 Interweave MCP 服务端、中间件链或本地安全策略                                   |
| [0010](./0010-interweave-map-architecture.md)            | 已取代 | Interweave 关系图谱页（Map）自研 Canvas 与 Go 布局架构       | 仅作历史参考；现行图谱架构见 [ADR-0014](./0014-interweave-universe-architecture.md)  |
| [0011](./0011-codex-review-gate.md)                      | 已接受 | Codex 自动 PR 审查门与安全不变量                             | 修改 CI 审查 job、可信基线隔离、幂等复用或单头推进队列                               |
| [0012](./0012-agent-context-architecture.md)             | 已接受 | 精简 Agent Context 体系、跨端适配与 skill 自包含边界         | 修改 agent 指令分层、删留判据、作用域 rules、软链或自撰 skill 边界                   |
| [0013](./0013-backend-services-architecture.md)          | 已接受 | Go 后端最小启动模板、HTTP/gRPC 边界与 Monorepo 集成          | 新增或修改 `apps/*-server` 后端服务、Go 模块策略或后端 CI 接入                       |
| [0014](./0014-interweave-universe-architecture.md)       | 已接受 | Interweave 星系图（Universe）视图与天体渲染架构              | 修改 `/map` 星系布局、`maplayout`、`MapService` 或 Canvas 渲染与 LOD 管线            |
| [0015](./0015-interweave-media-metadata-architecture.md) | 已接受 | Interweave 媒体元数据、格式探测与封面资产架构                | 修改 `formatprobe`、`library/assets`、媒体字段补全、远程 Range 探测或文档封面白名单  |
| [0016](./0016-analytics-server-architecture.md)          | 已接受 | Analytics Server 采集契约与两段式数据管线架构                | 新增或修改 `apps/analytics-server` 采集契约、去重边界或清洗汇总管线                  |
| [0017](./0017-user-server-architecture.md)               | 已接受 | 用户中心服务（`apps/user-server`）认证、会话与 gRPC 架构     | 修改 `apps/user-server` 认证流程、PostgreSQL Schema、迁移、gRPC 契约或优雅停机       |
| [0018](./0018-http-api-conventions.md)                   | 已接受 | 前后端 HTTP API 路由、状态码与错误信封规范                   | 设计或消费任何外部 HTTP/JSON 接口、前端请求封装层、状态码或业务错误码                |
| [0019](./0019-backend-services-deployment.md)            | 已接受 | 后端 Go 服务容器化打包、GHCR 发布与 Linux VPS 生产部署       | 修改 `apps/*-server` Dockerfile、`.github/workflows/backend-images.yml` 或 `deploy/` |
| [0020](./0020-interweave-extension-architecture.md)      | 已接受 | Interweave 扩展中心架构、双 Service 门面与前端槽位契约       | 修改 `backend/extensions/`、`extensions/`、`/extensions` 页或前端槽位加载器          |
| [0021](./0021-rss-gateway-architecture.md)               | 已接受 | 共享 RSS 归档网关（`apps/rss-gateway-server`）架构与安全边界 | 修改 `apps/rss-gateway-server`、内网 feed proxy 边界或 image-only 发布登记           |
