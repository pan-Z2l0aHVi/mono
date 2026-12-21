# ADR-0009: Interweave 内嵌无状态 MCP 后端架构与安全边界

- **Date**: 2026-11-29
- **Status**: 已接受
- **关联**: [ADR-0007](./0007-interweave-backend.md)（后端分层与 Wails allowlist）、[ADR-0008](./0008-interweave-menu-and-settings.md)（Go 拥有应用设置）

## 背景

Interweave 采用单实例进程与托盘轻量常驻模式，本地 SQLite 启用 WAL 与进程内 `writeMu` 串行写。为让本机 Agent 通过 MCP 安全操作资源库且避免跨进程写锁竞争与状态裂脑，将 MCP 服务端内嵌于 Go 主进程。

## 决策

### 1. 宿主形态与可重入生命周期

- **内嵌单进程 Streamable HTTP**：暴露 `http://127.0.0.1:<port>/mcp`，随主进程覆盖 GUI 打开态与托盘常驻态，App 退出即停，不驻留独立后台守护进程。
- **配置归属与端口校验**：`mcpEnabled`（默认 `false`）与 `mcpPort`（缺省按 build tag 补齐正式版 `38415` / 开发版 `38416`）归属 `backend/settings/`，强制校验 `1024 <= mcpPort <= 65535`，绝不传 `0` 给 `net.Listen`；损坏的越界配置启动时降级回默认端口。
- **Desired-State Reconciler 与热切换**：`backend/mcp.Server` 由单一协调协程独占 `net.Listener` 与 `*http.Server` 生命周期。端口热切换采用 listen-before-stop（新端口绑定成功后再排空旧实例，失败则保持旧监听不中断）。停机关停排在 `rt.Close()` 之前，通过独立 `inFlightGate` 门控拒新、取消 `BaseContext`、`Shutdown(300ms)`/`Close()` 释放端口并有界等待（3s）在途请求退出。

### 2. 配置与运行态解耦（严守 ADR-0007 Allowlist）

- `backend/mcp/` **不注册 Wails Service**，零 Wails 依赖，零导入 `backend/settings`。
- `settings.Snapshot` 仅存持久化配置；`settings.Service` 通过构造期注入的窄闭包 `MCPStatusProvider` / `MCPRetryFunc` 暴露 `GetMCPStatus()` 与 `RetryMCP()`，配合 `mcp:status-changed` 事件向前端推送 `MCPStatus`（`stopped` / `running` / `error`），此特例不演变为泛化 `bridge/`。

### 3. 协议栈、纵深安全与过载防护

- **无状态纯 Tools**：采用 `github.com/modelcontextprotocol/go-sdk/mcp` 启用 `Stateless: true` 与短生命期 JSON 响应；只暴露纯 Tools（不暴露 Resources / Prompts），所有工具显式声明 `ToolAnnotations` 四元组（`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint`）并按风险同质拆分，具体 Tool 清单与 Schema 以 `backend/mcp/` 源码为准。
- **固定中间件链**：Panic Recovery → 路由/方法门控（仅放行 `POST /mcp`，`GET`/`DELETE` 返回 `405` 封堵长挂 SSE）→ 浏览器/DNS Rebinding 防护（仅监听 `127.0.0.1`，含 `Origin` 或 `Sec-Fetch-Site` 头一律 `403`（不用 `Sec-Fetch-Mode`/`Dest` 判定，理由见下；严格校验 `Host` 匹配当前监听端口、`Content-Type` 为 `application/json`，拒绝响应带 `X-Content-Type-Options: nosniff`）→ 分级并发信号量限流（全局 `sem` 与重型子信号量 `heavySem`）→ 连接超时与 1 MiB 请求体上限 → Tool 硬超时与统一错误信封（`CallToolResult{IsError: true}` + `{code, message, details?}`，底层 SQL/IO 错误脱敏为 `internal_error`）。
  - **浏览器指纹只取 `Sec-Fetch-Site`**：浏览器在每个请求上都会发送它；`Sec-Fetch-Mode`/`Dest` 是符合 Fetch 规范的请求元数据，Node 内置 fetch（undici）会恒定注入 `Sec-Fetch-Mode: cors` 且客户端无法覆盖，据此拒绝会把所有基于 fetch 的本地 MCP 客户端误判为浏览器。纵深覆盖不靠该头补齐：跨站页面请求由 `Origin` 拦截（JSON 载荷还会先触发 preflight 被方法门控 `405` 挡掉），DNS Rebinding 由 `Host` 校验拦截。

### 4. 分层边界、白名单投影与四阶段写管线

- **独立 DTO 与白名单投影**：`backend/mcp/` 直接编排 `core.Library` 与 `library.SyncCoordinator`，不写 SQL、不复制领域规则；所有 Tool 定义独立 Input/Output struct，禁止直接复用 `core.ResourceView` 或 `settings.Snapshot`。
- **四阶段写管线与防护**：锁外 I/O（URL 探测走共享 SSRF 安全 `remote.NewSSRFSafeFetcherWithProxy` / `remote.NewSSRFSafeFetcher`，遵循系统/环境代理（可通过开关禁用），命中代理时经 `ssrfProxyPrecheckTransport` 强校验协议、本地主机、字面量 IP 与本地 DNS 预检（代理远端 DNS 解析边界依赖代理本身），未命中代理或代理失败回退直连时走完整 `ValidatePublicIP` 拦截私网/环回/保留段）→ `writeMu` 事务与二次校验 → `tx.Commit()` + `resyncIndex()` → 释放锁后非阻塞发射 `library:changed`（附 `origin`，前端忽略 `"gui"` 并对外部变更防抖刷新）。`core.Library` 对应用内部数据/数据库/缩略图/壁纸目录实施双向包含拒绝，OS 动作走两段式路径校验与安全扩展名白名单。

## 后果

- 保持 Wails allowlist 零扩大与单进程 SQLite 一致性；首版为降低本地接入摩擦采用 0 Token + 纵深 HTTP 防护，本机其他非特权进程可读库内元数据，后续若扩展远程或更高风险动作再行评估 Bearer Token。
