# ADR-0007: Interweave 后端分层、Wails 暴露面与 SQLite WAL

- **Date**: 2026-08-15
- **Status**: 已接受
- **关联文档**: [ADR-0008](./0008-interweave-menu-and-settings.md)、[ADR-0009](./0009-interweave-mcp-backend.md)、[ADR-0015](./0015-interweave-media-metadata-architecture.md)、[ADR-0020](./0020-interweave-extension-architecture.md)

## 背景

Interweave 桌面端采用 Wails（Go 后端 + Web 前端），需要清晰划分产品领域逻辑、桌面系统能力、出站网络、扩展宿主与本地持久化边界，防止 SQLite 与系统能力演变为跨模块共享的黑盒。

## 决策

- **按能力划分一等模块**：`apps/interweave/backend/` 按职责拆分为资源库（`library/`）、受控桌面能力（`native/`）、应用设置（`settings/`）、顶部菜单门面（`menu/`）、扩展中心（`extensions/`）、出站 HTTP 与 SSRF 安全抓取（`remote/`）、国际化（`i18n/`）、内嵌只读 MCP 服务端（`mcp/`）、应用内更新（`updater/`）以及无领域复用工具（`internal/`）。`native/` 内部按系统能力拆分，仅由薄外观层对外组合暴露。
- **收敛 Wails Service 暴露面**：前端仅能通过 Wails 生成的 bindings 调用 `library/`、`native/`、`settings/`、`menu/` 与 `extensions/`（含 macOS 专属的 Dock 状态服务）注册的 Service；`remote/`、`internal/`、`native/menu/` 与 `mcp/` 禁止注册 Wails Service。不设泛化 `bridge/` 层，如 URL 抓取等操作由 `library/` 按业务规则编排 `remote/`。
- **`library/` 单向内部分层**：保持 `service → assets / core`、`assets → core / storage / formatprobe`、`core → storage / remote / formatprobe` 的单向依赖：
  - `core` 承载全部业务规则、事务边界、可用性判定与输入规范化，不感知 Wails 或前端；
  - `service` 仅作薄 Wails 外观（参数直传、DTO 映射、错误透传），不直接访问存储或网络；
  - `assets` 负责缩略图生成、封面转码与缓存策略；
  - `watch` / `syncwatch` 监听文件系统与同步目录，防抖后交回 `core` 写入口；`rss` 子域及协调器负责订阅拉取并复用 `core` 与 `storage`；
  - `formatprobe` 作为纯 Go 格式解析工具，独立于业务包之外。
- **领域模型与事件经生成绑定单一契约暴露**：领域实体、装配视图通过 `service` 层 DTO 暴露为 Wails JSON 契约，所有后端推送事件须在 `apps/interweave/events.go` 登记以生成 `frontend/bindings/events` 常量与载荷类型；前端服务层统一消费生成常量，禁止手写事件名字符串字面量，变更公开契约须同步重新生成 bindings。
- **私有 SQLite 与 WAL 并发模型**：`library/` 独占单个本地 SQLite 数据库文件（WAL 模式），禁止其他模块或前端直连。运行时连接参数（外键约束、忙等待超时、同步策略等）随 DSN 下发至连接池的每个连接，并配合写锁/串行化写入协调并发写入；WAL 模式下备份须采用 SQLite 一致性备份机制，不能仅复制主库文件。

## 后果

- 前端可见 Go API 收敛于明确白名单，MCP 与后台协调器可直接复用 `core` 能力而无需绕经 Wails Service。
- 业务规则、SQL 持久化、展示资产与出站 HTTP 各归其位，SQLite 不会退化为跨模块共享数据库。
- 新增后台能力（如 `rss`）沿用同一单向分层与协调器模式接入，降低耦合风险。
