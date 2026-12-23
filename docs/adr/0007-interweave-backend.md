# ADR-0007: Interweave 后端分层、Wails allowlist 与 SQLite WAL

- **Date**: 2026-08-15
- **Status**: 已接受

## 1. 能力模块边界

`apps/interweave/backend/` 按能力边界组织为一等模块：

- `library/`：Interweave 产品能力（Resource、Source、语义标签、派生 Map、Sync 及其业务规则）；SQLite 持久化属于此模块内部实现。
- `native/`：受控的桌面操作系统能力（文件选择、打开本地或外部目标、系统对话框、原生菜单构树）。
- `settings/`：Go 拥有的应用设置契约与 Service（见 [ADR-0008](./0008-interweave-menu-and-settings.md)）。
- `menu/`：顶部菜单命令契约与薄 Wails RPC 门面。
- `extensions/`：扩展中心生命周期调度（`Service`）、宿主通用能力门面（`HostService`）与只读扩展资产路由（见 [ADR-0020](./0020-interweave-extension-architecture.md)）。
- `remote/`：Go 侧出站 HTTP 能力（URL 元数据读取、SSRF 安全抓取）。
- `i18n/`：Go 侧语言解析与基于 `go-i18n/v2` 的嵌入式国际化文案系统（`locales/active.<locale>.toml`）。
- `mcp/`：内嵌本机只读 MCP Streamable HTTP 服务端（见 [ADR-0009](./0009-interweave-mcp-backend.md)），零 Wails 依赖，不注册 Wails Service。
- `updater/`：应用内检查更新与一键更新内核（状态机、GitHub Releases 分页与 ETag 缓存、SHA-256 校验、CLI 分流及各平台安装/弹窗薄层）。
- `internal/`：仅在后端多模块间复用的无领域 Go 工具。

`native/` 内部按能力拆为 `clipboard`、`openwith`、`wallpaper`、`systemproxy`、`autostart`、`scopedpicker`、`opener`、`download`、`menu` 与私有辅助子包 `internal/`（`urlkind`、`xdg`）；`native/service/` 只保留 Wails Service facade 与 `OSService` 组合，子包不注册 Service，也不被前端直接调用。

## 2. Wails 暴露面

- frontend 仅可通过 Wails 生成的 Go Service bindings 直接调用来自 `library/`、`native/`、`settings/`、`menu/` 与 `extensions/` 的 Service；`main.go` 的 Wails Service 注册 allowlist 严格限定为这五个模块（Wails runtime bindings 不属于业务 allowlist；`extensions/` 并列暴露 `Service` 与 `HostService` 两个 Service）。
- `remote/`、`internal/`、`backend/native/menu/` 与 `backend/mcp/`（见 [ADR-0009](./0009-interweave-mcp-backend.md)）禁止注册 Wails Service，frontend 禁止消费其 bindings。
- 不建立独立泛化 `bridge/` 目录；前端的「添加 URL」等操作先调 `library/`，由 `library/` 按产品规则调用 `remote/`。

## 3. library 内部分层

`backend/library/` 内部保持单向依赖 `service → assets / core`、`assets → core / storage / formatprobe`、`core → storage / remote / formatprobe`、`remote → formatprobe`：

- **watch**：文件系统监听（`fsnotify`）把变更翻译为「重判定 Source 可用性」请求，抖动合并后交回 `core` 写入口，不注册 Wails Service 也不直接写库。
- **syncwatch**：同步目录跨平台监听（`watcher_darwin.go`、`watcher_linux.go`、`watcher_windows.go`、`watcher_other.go`），经防抖与唤醒心跳检测触发同步，调用 `core` 与 `storage`，不注册 Wails Service。
- **core**：承载全部产品规则、事务边界、可用性判定、输入规范化与哨兵错误；`core` 不感知 Wails 或前端。
- **assets**：展示资产层，拥有缩略图生成、内嵌封面提取后的转码、缓存键与原生回退策略；只经 `core` 暴露的产品判定决定哪些 Source 可进入缩略图链路。
- **service**：纯 Wails 外观，只做参数直传、core → DTO 映射（`types.go`）与错误透传；不承载规则、不直接触碰 `storage` / `remote`。
- **formatprobe**（`backend/internal/formatprobe`）：纯 Go 格式知识，唯一实现容器与编码解析；不依赖任何 library 包，也不注册 Service。分层与取舍见 [ADR-0015](./0015-interweave-media-metadata-architecture.md)。

## 4. 领域模型与契约

`core` 领域类型（`Resource` / `Source` / `Tag` / `TagAggregate` / `TagEdge`）与装配视图（`ResourceView` / `GlobalMap` / `LocalMap`）通过 `service` DTO 暴露为 Wails JSON 契约；公开方法签名与 DTO 变更须同步重新生成 bindings。

## 5. 本地 SQLite 持久化与 WAL 并发模型

- `backend/library` 使用单个本地 SQLite 数据库文件（`library.db`，位于标准 App 数据目录），作为 `library` 私有实现细节禁止被其他模块或前端直接访问。
- 数据库初始化强制启用：`PRAGMA journal_mode = WAL;`、`PRAGMA foreign_keys = ON;`、`PRAGMA busy_timeout = 5000;`。
- Go 运行时写操作通过受控互斥锁/串行化写入协调，避免多 goroutine 并发写触发 `SQLITE_BUSY`；读操作可并发执行。WAL 模式下备份必须采用 SQLite 一致性备份机制，不能假定仅复制主库文件即包含全部已提交数据。

## 后果

- frontend 可见 Go API 收敛于明确 allowlist，MCP 与后台管线可直接复用 `core` 能力而无需经过 Wails service。
- 规则、SQL 与 HTTP 各归其位，SQLite 不会退化为跨模块共享的全局数据库。
