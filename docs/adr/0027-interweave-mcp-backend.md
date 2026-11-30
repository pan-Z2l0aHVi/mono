# ADR-0027: Interweave 内嵌 MCP 后端架构

- **Date**: 2026-11-29
- **Status**: 已接受
- **关联**: [ADR-0008](./0008-interweave-backend.md)（后端分层与 Wails 暴露面 allowlist）、[ADR-0009](./0009-interweave-sqlite.md)（SQLite WAL 并发模型）、[ADR-0024](./0024-interweave-native-menu-and-go-owned-settings.md)（Go 拥有应用设置）

## 背景

Interweave 是本地优先的桌面资源库应用（Wails v3.1.0 + Go 1.26），管理用户的外部文件与 URL 引用、语义标签与派生关系图谱（Map）。随着本地 Coding Agent 与通用 AI 客户端普及，需要让本机 Agent 能够通过 Model Context Protocol（MCP）安全、稳定地查询 Interweave 资源库，并逐步演进至允许 Agent 操作 Interweave 的全部核心能力。

既有架构为 MCP 接入提供了良好基础，但也存在必须显式约束的工程边界：

- `backend/library/core` 已完全独立于 Wails，ADR-0008 明确预留了 MCP 直接复用 `core` 能力的路线；同时 Wails Service allowlist 严格限定为 `library/`、`native/`、`settings/` 与 `menu/`。
- Interweave 采用单实例进程模型与托盘轻量常驻模式（关闭 WebView 后 Go 后端与 `library.Runtime` 仍完整存活），单文件 SQLite 启用 WAL 与进程内 `writeMu` 串行写。
- 当前 `core.Library.ListResources` 为全量无分页返回、`core.Library` 缺少带计数的分页标签列表与有界图谱截断，直接暴露给 Agent 会引发上下文膨胀与进程级内存/连接池过载。

## 决策

### 1. 宿主形态与可重入生命周期

- **内嵌单进程 Streamable HTTP**：MCP 服务作为 `http://127.0.0.1:<port>/mcp` 端点内嵌于 Interweave Go 后端进程，覆盖 GUI 打开态与托盘轻量常驻态；App 完全退出后立即停止，**不驻留独立后台守护进程**。
- **配置归属与端口校验**：在 `backend/settings/` 新增 `mcpEnabled`（默认 `false`）与 `mcpPort`（缺省零值按 `production` build tag 补齐为正式版 `38415` / 开发版 `38416`）。
  - `settings.UpdateSettings()` 与 `backend/mcp` 启动层强制校验 `1024 <= mcpPort <= 65535`，非法值直接拒绝并返回明确错误，绝不向 `net.Listen` 传 `0` 导致端口静默漂移。
  - 磁盘加载 `settings.normalize()` 若遇手改损坏的越界非零端口，记录告警并回退至当前 build tag 默认端口，保证冷启动非致命降级。
- **单一所有权的可重入协调器（Desired-State Reconciler）**：
  - `backend/mcp.Server` 内部由**单一协调协程**独占所有 `net.Listener` 与 `*http.Server` 的创建、切换与销毁，彻底消除并发启停与监听泄漏竞态。
  - 对外暴露非阻塞 `Reconcile(enabled bool, port int)` 与显式 `Retry()`；`settingsService.OnChange` 仅做非阻塞目标态投递，绝不在 `settings.Service` 锁内或 Wails 主线程同步等待 HTTP `Shutdown`。
  - 协调器以「期望态 vs 当前实际生效态」做幂等 diff：修改语言、主题等无关设置直接 no-op；端口冲突进入错误态后，用户释放外部端口可通过显式重试或重新切换开关恢复。
  - **端口热切换（listen-before-stop）**：运行态改端口时，先 `net.Listen("tcp", "127.0.0.1:<nextPort>")`。绑定成功后再对旧实例执行有界排空（300ms `Shutdown` → 超时则取消旧实例 `BaseContext` 并 `Close()`）；绑定失败则保持旧监听继续服务不中断，并在运行态中如实上报 `ListenAddr`（旧地址）、`DesiredPort`（新端口）与 `LastError`。冷启动端口冲突仅置 `error` 态并记日志，不阻断 GUI 或托盘启动。
  - 每个 `http.Server` 实例通过构造期不可变闭包绑定自身的 `expectedPort`（防热切换窗口内 `Host` 校验竞态），所有新旧实例共用同一个 `activeHandlers` `WaitGroup` 追踪在途请求（已由 §6 修订为每实例独立 `inFlightGate` 门控与多实例统一排空）。
- **不可逆终态关停**：在 `app.OnShutdown` 中排在 `rt.Close()` 之前调用 `mcpServer.Close()`。`Close()` 向协调协程发送不可逆终态信号（置 `permanentlyClosed` 拒绝后续 `Reconcile`/`Retry` 并静默抑制关停期前端状态事件推送），由协调协程依次执行：**300ms `Shutdown` 拒收新连并排空短请求 → 超时后取消 `BaseContext` 并 `Close()` 强断长请求 → 有界等待（1.5s）`activeHandlers` 退出**（已由 §6 修订为先门控拒新并取消 `BaseContext`、300ms `Shutdown`/`Close()` 释放端口、3s 有界排空）。多步查询与图谱遍历循环须检查 `ctx.Err()` 及时响应取消；极端情况下 1.5s 兜底超时后触达已关闭 `*sql.DB` 时，仅返回错误并记日志，不得 panic。

### 2. 配置与运行态解耦（严守 ADR-0008 Allowlist）

- `backend/mcp/` **不注册 Wails Service**，零 Wails 依赖，零导入 `backend/settings`。
- `settings.Snapshot` 仅保留持久化配置（`mcpEnabled`、`mcpPort`），不混入易失运行态字段。
- 在 `backend/settings/` 定义极窄只读值类型 `MCPStatus`：
  - `State`: 封闭枚举 `"stopped" | "running" | "error"`（未注入或从未启用时默认 `"stopped"`）
  - `ListenAddr`: 实际监听地址（如 `"127.0.0.1:38415"`，未运行时为空）
  - `DesiredPort`: 当前配置目标端口
  - `LastError`: 最近一次启动/切换错误摘要（正常时为空）
  - `UpdatedAt`: RFC3339 时间戳字符串
- `settings.Service` 通过构造期注入的 `MCPStatusProvider func() MCPStatus` 与 `MCPRetryFunc func()` 暴露独立方法 `GetMCPStatus()` 与 `RetryMCP()`（归属 allowlist 内，不反向导入 `backend/mcp`；此特例仅用于 MCP 运行态观测与重试，不演变为泛化 `bridge/`）。
- `mcp.Server` 状态跃迁时在**释放内部锁后**触发 `OnStatusChange` 回调，由 `main.go` 转换为单一对外契约 `settings.MCPStatus`，经 `emitToCurrentWindow` 推送 `mcp:status-changed` 事件（轻量模式无 WebView 时安全 no-op），确保初始 RPC 与实时事件结构完全一致。

### 3. 协议栈、纵深安全与过载防护

- **SDK 与无状态短响应**：采用官方 Go SDK `github.com/modelcontextprotocol/go-sdk/mcp`（v1.8.x），`StreamableHTTPHandler` 启用 `Stateless: true` 与短生命期 JSON 响应（`JSONResponse: true`，实现前核对 v1.8.x 精确选项名并以集成测试锁定协议状态码），原生支持 MCP `2026-07-28` 无状态规范并自动兼容 `2025-11-25` 客户端，App 重启或热切换后客户端无需重建会话。
- **原语策略**：**纯 Tools** 作为唯一一等公民（不暴露 MCP Resources 与 Prompts），所有工具附带强类型输入/输出 JSON Schema 与 MCP Tool Annotations（首版均标 `readOnlyHint: true`）。
- **中间件链与纵深安全**（基于标准 `func(http.Handler) http.Handler`，执行顺序固定）：
  1. **Panic Recovery**：捕获异常、落盘 `interweave.log`、返回脱敏 `500`，确保释放信号量且在 Windows `-H windowsgui` 下不静默断连。
  2. **路由与方法门控**：仅放行 `POST /mcp`（非 `/mcp` 路径返回 `404`，非 `POST` 方法含 `GET`/`DELETE` 直接返回 `405 Method Not Allowed`，从入口封堵长挂 SSE 流）。
  3. **浏览器与 DNS Rebinding 防护**：
     - 仅监听 IPv4 `127.0.0.1`；设置页展示与复制的端点统一为 `http://127.0.0.1:<port>/mcp`（规避 `localhost` 解析 `[::1]` 拒连）。
     - 只要请求包含 `Origin` 头（用 `len(r.Header.Values("Origin")) > 0` 检测，覆盖 `Origin: null` 与空值）或浏览器 Fetch Metadata 头（`Sec-Fetch-Site`、`Sec-Fetch-Mode`、`Sec-Fetch-Dest`），一律返回 `403`。
     - 对 `r.Host` 经 `net.SplitHostPort` + 小写规范化，严格要求 `host ∈ {"127.0.0.1", "localhost"}` 且 `port == expectedPort`，不符返回 `403`。
     - 经 `mime.ParseMediaType` 校验 `Content-Type` 主媒体类型必须为 `application/json`，否则返回 `415`。
     - 上述拒绝响应统一附带 `X-Content-Type-Options: nosniff` 且返回纯文本，不输出 HTML。
     - 首版不设 Bearer Token；鉴权中间件可在二期开放写入/OS 能力时零破坏插入此层。
  4. **并发限流**：进程内并发信号量上限设为 `min(4, max(2, MaxOpenConns/2))`（为桌面 GUI 与写路径保留至少一半 SQLite 连接余量），超限立即返回 HTTP `429 Too Many Requests`。
  5. **请求体与连接超时**：`http.Server` 配置 `ReadHeaderTimeout: 5s`、`ReadTimeout: 10s`、`WriteTimeout: 15s`（已由 §6 放宽至 `35s` 以适配 30s 长耗时 Tool）、`IdleTimeout: 60s`、`MaxHeaderBytes: 64 KiB`；请求体套 `http.MaxBytesReader`（1 MiB）。
  6. **在途计数与 Tool 硬超时**：进入 handler 前计入 `activeHandlers`，每个 Tool 调用派生 `context.WithTimeout(ctx, 10*time.Second)` 并全程透传至 `core.Library` 与 SQLite `QueryContext`。
- **错误映射契约**：
  - HTTP 层限流走 HTTP `429`，协议/Schema 错误走 JSON-RPC 错误；
  - 业务可预期错误映射为带稳定错误码的 MCP Tool Execution Error（`IsError: true`）：`not_found`、`invalid_argument`、`timeout`、`overloaded`（专用于底层 `SQLITE_BUSY`）；
  - 底层 SQL/IO 内部错误统一脱敏为 `internal_error`，原始错误仅记入 `interweave.log`。

### 4. 模块分层、独立 DTO 与首版只读工具面

- **重申分层边界**：`backend/library/service` 保持为 Wails 适配薄层（参数直传、DTO 映射与前端事件转发）；所有领域规则、校验与查询逻辑归属 `backend/library/core`。新增一级模块 `backend/mcp/` 直接编排 `core.Library` 与组合根注入的只读闭包，**不写 SQL、不复制领域规则**。
- **独立 DTO 与白名单投影**：`backend/mcp/` 为全部 Tool 定义独立的 Input/Output struct（deny-by-default 白名单映射），禁止直接复用 `core.ResourceView` 或 `settings.Snapshot` 作为对外 JSON Schema。
- **`core` 只读原子能力补齐**（下沉至 `backend/library/core` 与 `storage`，零写副作用，拒绝负 `limit`/`offset` 并转义 SQLite `LIKE` 通配符 `%`/`_`）：
  - `SearchResources(ctx, SearchResourcesQuery)`：支持关键词（上限 256 字符）、标签集合、来源类型、可用性筛选、排序与 `limit/offset` 分页（默认 20，硬上限 100），返回精简条目与 `total`。
  - `ListTags(ctx, ListTagsQuery)`：返回标签及关联资源计数，支持前缀过滤与分页（硬上限 100）。
  - `GetGlobalMap` / `GetLocalMap` 支持下推有界截断选项（节点按关联资源数降序 + `tagID` 升序，边按权重降序 + 端点 ID 升序；先裁节点再过滤边，**保证零悬空边**）。
- **首版 7 个只读 Tool**（严格只读元数据与图谱，**不代读外部文件或网页正文**；按域注册函数 `registerLibraryReadTools` / `registerSettingsReadTools` 组织，不提前引入空壳框架）：

| Tool 名称                            | 底层依赖                           | 载荷边界与契约要点                                                                                                                                                            |
| :----------------------------------- | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library_search_resources`           | `core.SearchResources`             | 返回精简摘要 DTO（`id`、`title`、`notePreview` 截断、`sourceCount`、`preferredSourceType`、`preferredLocation`、`available`、`tags`、`updatedAt`）+ `total`；`limit` 上限 100 |
| `library_get_resource`               | `core.GetResource`                 | 返回完整资源详情 DTO（含全部 Sources 与标签）；`note` 上限 32 KiB 并附 `noteTruncated: bool`；URL 若含 `userinfo`（`user:pass@`）予以剥离脱敏                                 |
| `library_find_resources_by_location` | `core.FindResourceLocationMatches` | 精确匹配（复用 `core` 既有跨平台路径/URL 规范化），返回上限 100（适配 v1 不做全局 Source 去重）                                                                               |
| `library_list_tags`                  | `core.ListTags`                    | 列出语义标签及关联数量，支持前缀过滤与分页，上限 100                                                                                                                          |
| `library_get_global_map`             | `core.GetGlobalMap`                | 强制 `maxNodes`（默认 200 / 上限 500）、`maxEdges`（默认 500 / 上限 2000），返回 `truncated: bool`，保证零悬空边                                                              |
| `library_get_local_map`              | `core.GetLocalMap`                 | 同上节点/边上限 + 关联资源摘要 `maxResources`（默认 50 / 上限 100），返回 `truncated: bool`，保证零悬空边                                                                     |
| `settings_get`                       | `main.go` 注入窄只读闭包           | 强制显式白名单 DTO 投影，仅暴露 `locale`、`appearance`、`accent`、`reducedMotion`、`zoom` 五个非敏感 UI 偏好字段                                                              |

### 5. 面向全能力 Agent 操作的二期演进约定

- **写路径单一收口与 Domain Mutation Hook**：首版不改现有写路径；二期开放 `library_write` 时，在 `core.Library` 写事务提交后经窄回调（与 `SourceIndexSync` / `AvailabilityGate` 同构）向 `main.go` 发射粗粒度变更事件（如 `library:changed`）驱动前端刷新。GUI 与 MCP 共享同一 `core` 写入口与事件出口，`backend/mcp` 始终零 Wails 依赖。
- **OS 能力解耦**：未来接入 `native` OS 动作（打开外部目标、在文件管理器定位、设为壁纸等）时，`backend/mcp` 仅依赖无 Wails/无 GUI 前提的窄接口（由 `main.go` 注入）。
- **无状态模式下的权限边界**：因 `Stateless: true` 不推送 `tools/list_changed`，二期权限开关（如只读/可写模式）必须在 Tool handler 执行期做服务端强校验拒绝（返回 `permission_denied`），不得依赖隐藏 Tool 作为安全边界；开放写库或 OS 能力时同步重新评估引入 Bearer Token 鉴权。
- **`stdio` 桥接**：首版不在 `main()` 留空分支；未来若确有纯 `stdio` 客户端需求，结合 Windows `-H windowsgui` 无标准流句柄与单实例锁约束，按需评估独立轻量 HTTP 代理二进制或绕开单实例锁的前置子命令。

### 6. 全能力迭代演进（PR1 + PR2 已落地，2026-11-30 修订）

为让本机 Agent 能够完整、安全地操作 Interweave 除「找回资源」、系统剪贴板与纯 GUI 内部管道外的全部核心能力，在保持 **0 Token + 单一 `mcpEnabled` 总开关** 与 **ADR-0008 零 Wails 依赖** 硬约束下，补齐以下架构与工具面约定：

- **显式四元组 `ToolAnnotations` 与风险同质拆分**：不引入 `dryRun`/`confirm: true` 护栏参数，所有 Tool 均显式声明 `readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint` 四元组（不依赖客户端默认值），并按破坏性与幂等性拆分多动作工具，总计 **32 个 Tool**（已有 7 + PR1 新增 20 + PR2 新增 5）：
  - **PR1 已落地（27 个 Tool）**：
    - 资源（7）：`library_search_resources`、`library_get_resource`、`library_find_resources_by_location`（原 `library_find_by_location` 收口更名）、`library_create_resource`、`library_batch_create_resources`（目录展开 `limit+1` 即 101 早停截断、去重前 100 条上限、单条失败返回 `IsError: false` 与 `{created, skipped, failed}`）、`library_update_resource`（单事务原子更新、指针区分省略/`null` 与清空、全量 `tags` 与增量 `addTags`/`removeTags` 互斥且按标签名对称）、`library_delete_resource`。
    - 来源（5）：`library_add_source`、`library_replace_source`、`library_set_preferred_source`、`library_remove_source`（禁删最后来源，删首选自动提升首个并返回最新 `ResourceDetailDTO`）、`library_refresh_source`（按类型自动分发本地刷新或 SSRF 安全 URL 探测）。
    - 标签与图谱（4）：`library_list_tags`、`library_suggest_tags`、`library_get_global_map`、`library_get_local_map`。
    - 同步文件夹（10，全部经零 Wails `library.SyncCoordinator` 调用）：`sync_list_folders`、`sync_prescan_folder`、`sync_add_folder`、`sync_set_folder_enabled`、`sync_retry_folder`、`sync_remove_folder`（`removeUnedited` 默认 `false`）、`sync_add_exclusion`、`sync_remove_exclusion`、`sync_clear_deleted_file_exclusions`、`sync_confirm_folder_mass_delete`（强制校验 `recoveryGeneration`）。
    - 设置只读（1）：`settings_get`。
  - **PR2 已落地（+5 Tool，扩展 `settings_get` 至 6 项，总计 32 个 Tool）**：`settings_update`（前置拦截 `mcpEnabled`/`mcpPort` 返回 `constraint_violation`，保序广播全 6 项）、`os_open_resource`、`os_reveal_resource`、`os_set_wallpaper`、`os_get_default_app`（严格按库内 `resourceId` + 可选 `sourceId` 解析，两段式路径校验 + 被动安全扩展名白名单）。
- **四阶段写管线与实时同步**：锁外 I/O（MCP URL 探测走 8s 共享 SSRF 安全 `remote.NewSSRFSafeFetcher`，`Proxy: nil`，`DialContext` 经 `netip.Addr.Unmap()` 拦截环回/私网/链路本地/未指定/CGNAT/NAT64/6to4/Teredo/保留段并直连已校验字面量 IP）→ `writeMu` 事务与二次校验（去重冲突返回 `conflict` + `existingResourceId`，刷新漂移返回 `conflict`）→ `tx.Commit()` + `resyncIndex()` → 释放 `writeMu` 后非阻塞发射 `library:changed`（`scope` + `resource_ids` + `origin`），前端 `createLibraryChangeConsumer` 忽略 `origin === "gui"` 并对外部变更做防抖并集合并刷新。
- **同步目录防护与无死锁顺序**：`core.Library` 通过 `SetInternalProtectedDirs` 对应用内部数据/数据库/缩略图/壁纸缓存目录实施双向包含拒绝；`SyncCoordinator` 与 `SyncService` 在停用/移除同步目录前先停止并排空对应 `syncwatch` worker 再落库。
- **分级并发与独立生命周期排空**：在非阻塞全局信号量 `sem`（`[2,4]`）内叠加非阻塞重型子信号量 `heavySem`（`min(2, maxConcurrent-1)`）覆盖批量创建、目录预扫与来源刷新；长耗时 Tool 超时 30s，HTTP `WriteTimeout` 放宽至 35s；每个监听实例持有独立 `inFlightGate`（`closing` 门控 + `WaitGroup`）与 `BaseContext`，停机先置 `closing` 拒收新进入、再取消 `BaseContext` 并 `Shutdown(300ms)`/`Close()` 立即释放端口，`Close()` 统一等待全部未排空实例最多 3s。
- **统一错误信封**：所有业务错误走 `CallToolResult{IsError: true}` + JSON `{code, message, details?}`，PR1 扩展错误码覆盖 `conflict`、`constraint_violation`、`limit_exceeded`；PR2 进一步扩展 `unsupported_source_kind`、`os_action_failed`。

## 后果

- **ADR-0008 合规性保持**：`backend/mcp/` 作为独立一级模块落地，不扩大 Wails Service allowlist；前端仅通过 `settings.Service` 新增的两个窄方法（`GetMCPStatus`、`RetryMCP`）和 `mcp:status-changed` 事件观测与控制运行态。
- **零跨进程一致性风险**：单进程内嵌模型复用既有 `core.Library`、`writeMu` 与 `watcher`，GUI 打开态与托盘轻量常驻态体验一致，彻底避免多进程 SQLite 锁竞争与状态裂脑。
- **可控的演进路径**：首版以 7 个严格只读、带硬上限与白名单投影的 Tool 闭环交付；`core` 新增的分页搜索、标签列表与有界图谱能力可被前端与后续写能力直接复用。
- **安全取舍清晰**：首版为降低本地只读接入摩擦不设 Bearer Token，依赖 `127.0.0.1` + 浏览器头/Host/媒体类型纵深校验防护跨站攻击，本机其他非特权进程可读库内元数据（但不含文件内容与敏感设置）；二期开放写入或 OS 能力前须重新评审鉴权策略。

## 替代方案

- **独立 `stdio` 子命令直连 `library.db`**：虽支持 App 彻底退出时使用，但引入跨进程 SQLite 写锁竞争、无法共享 `watcher` 与前端实时刷新事件，且与 Windows `-H windowsgui` 存在摩擦；不采用。
- **随机端口 `127.0.0.1:0` + 发现文件**：虽避免端口冲突，但主流 MCP 客户端配置依赖静态 URL，需额外维护发现协议或桥接器；不采用。
- **1:1 镜像所有 Wails Service 方法为 MCP Tools**：会暴露前端交互态细节（如预览 token、找回扫描轮询）并导致工具数量迅速膨胀撑爆 Agent 上下文；不采用。
- **暴露 MCP Resources / Prompts**：首版以通用 Agent 工具调用为主，纯 Tools 兼容性 100% 且维护面最小；不采用。
