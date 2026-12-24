# ADR-0020: Interweave 扩展中心架构与宿主能力边界

- **Date**: 2026-12-23
- **Status**: 已接受

## 1. 上下文与目标

Interweave 核心定位保持为「只引用外部内容而不接管」的桌面资源库；在线编辑、AI 助手、专项格式预览/渲染等高演进、差异化能力通过**扩展中心（Extensions Center）**承载，既保证核心应用精简可控，又为内置扩展与后续第三方扩展提供统一、同构、可热插拔的运行时底座。

## 2. 目录结构与热插拔规范

每个扩展为内聚的独立目录，第三方 ZIP 包扩展与内置预编译 JS 扩展目录同构；内置 Vue SFC 扩展清单位于 `apps/interweave/extensions/<dir>/manifest.json`（源码目录名可与 `manifest.id` 解耦，运行时状态仍以 `manifest.id` 为键），其前端组件位于 `apps/interweave/frontend/src/extensions/<dir>/` 并以 `builtin:<slot>` 经 Vue `defineAsyncComponent` 按需懒加载：

```text
# 仓库内置扩展目录
apps/interweave/extensions/
  text-editor/
    manifest.json
    frontend/
      preview.ts            # 源码入口
      dist/
        preview.js          # 预编译单文件 ESM（由构建链路输出并随应用分发）
    # backend/              # 可选；自带后端进程的扩展使用

# 用户运行时共享目录（dev 与 prod 通用）
<PathDataHome>/interweave/extensions/
  builtin.document-editor/
    state.json              # 仅持久化开关状态：{ "enabled": false }
  <third-party-id>/         # 第三方 ZIP 包解压目录（同构热插拔）
    manifest.json
    frontend/...
    backend/...
    state.json              # { "enabled": true }
```

- **全环境共享目录**：扩展目录显式锚定 `filepath.Join(application.Path(application.PathDataHome), "interweave", "extensions")`，dev 与 prod 共享同一扩展目录与启停状态。
- **状态隔离**：内置扩展静态资产只读；所有扩展的启停状态统一以独立文件 `<id>/state.json` 原子落盘（`{ "enabled": bool }`），文件缺失或损坏时安全回退 `enabled: false`。
- **封包与热插拔**：第三方扩展采用标准 ZIP 封包，解压至共享扩展目录即可识别，卸载时删除对应目录即连同状态一起回收；前端通过动态 `import()` 按需加载与卸载。

## 3. 清单契约（`manifest.json`）

```json
{
  "schemaVersion": 1,
  "id": "builtin.document-editor",
  "name": "纯文本编辑",
  "version": "0.2.0",
  "description": "在预览中直接编辑纯文本文件，自动保存并支持撤销重做。支持格式：.txt、.text、.log、.csv、.tsv、.tex、.srt、.vtt、.sub、.nfo、.asc",
  "connectivity": "offline",
  "frontend": {
    "preview": {
      "entry": "builtin:preview",
      "arg1": [".txt", ".text", ".log", ".csv", ".tsv", ".tex", ".srt", ".vtt", ".sub", ".nfo", ".asc"]
    }
  }
}
```

- `id`：全局唯一标识，严格匹配 `^[a-z0-9][a-z0-9._-]*$`。
- `connectivity`：`"offline" | "online"`（离线 / 联网）。
- `source`：`"builtin" | "third-party"`，由宿主按安装来源自动判定，不由清单自报。
- `frontend`：`Record<string, FrontendSlotConfig>`，每个槽位包含相对扩展根目录的 `entry` 以及通用可选参数 `arg1` / `arg2` / `arg3`（任意 JSON 值）。首期开放 `preview` 槽位，其 `arg1` 为匹配的文件后缀数组（统一归一化为小写含前导点 `.ext`）。
- `backend`：可选字段（如 `{ "entry": "./backend/..." }`），预留给自带独立后端进程的扩展。
- 信任模型：启用即授权，已启用扩展可直接调用宿主开放的通用能力。

## 4. Go 后端：职责分离的双 Service（`backend/extensions/`）

`apps/interweave/backend/extensions/` 正式纳入 Wails Service Allowlist（Allowlist 由 4 个模块扩充为 5 个：`library`、`native`、`settings`、`menu`、`extensions`），并列暴露两个职责分离的 Service：

1. **`extensions.Service`（扩展生命周期与调度）**
   - `List() []ExtensionState`：返回全部扩展的清单、`source` 与当前 `enabled` 状态。
   - `SetEnabled(id string, enabled bool) error`：原子写入 `<id>/state.json` 并推送统一事件 `extensions:event`（`{ action: "enabled", revision, payload: { id, enabled } }`）。
   - `Invoke(ctx context.Context, extensionID string, action string, payload json.RawMessage) (json.RawMessage, error)`：调用扩展自有后端的通用分发入口（强制校验扩展已启用）。
2. **`extensions.HostService`（宿主通用能力门面）**
   - 首期提供受控本地文本文件读写能力：
     - `ReadResourceText(ctx context.Context, resourceID string, sourceID string) (ResourceTextDocument, error)`
     - `WriteResourceText(ctx context.Context, input WriteResourceTextInput) (WriteResourceTextResult, error)`
   - 通过 `main.go` 注入窄接口向 `library/core` 查询已登记资源的本地文件路径，保持模块边界隔离、不访问 `library/storage` SQLite。
   - 安全边界：仅允许常规本地文件（`os.Lstat` 拒绝符号链接）、限制单文件 512KB（与前端 `TEXT_PREVIEW_BYTE_LIMIT` 对齐，超限直接拒读以避免截断回写损坏原文件）、校验有效 UTF-8 且无 NUL 字节、按路径加互斥锁校验 SHA-256 `revision` 乐观锁、保留原文件权限位并通过 `atomicfile.WriteFile` 原子替换。
3. **只读静态资产路由中间件**
   - `main.go` 在 `AssetOptions.Middleware` 挂载 `/extensions-assets/<id>/<entry>` 只读路由，仅允许 `GET`/`HEAD`、严格校验 `id` 与相对路径穿越（`EvalSymlinks` + `filepath.Rel` 边界检查），仅以 `text/javascript; charset=utf-8`、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store` 提供 `.js`/`.mjs` 资产。

## 5. 前端运行时、槽位与 `ExtensionHost`

- **直接挂载宿主 DOM**：通过 ES Module 动态 `import()` 加载入口，`<ExtensionSlot>` 统一支持三种导出形态：
  1. `mount(container, host)`（或 `default` 为挂载函数），返回清理函数 `() => void` 或 `{ unmount, update? }`；
  2. `default` 为 Vue 组件，直接 `<component :is :host="host" />` 挂载；
  3. 纯函数接入点（面向后续非 UI 槽位）。
- **统一 `ExtensionHost` 对象**：与 Go `HostService` 1:1 镜像，包含 `context`（`slot`、`resource`、`arg1`~`arg3`）、`fs`（`readText` / `writeText`）、`ui`（`toast` / `confirm` / `theme`）、`invoke`、`setDirty`、`onSaved` 与 `signal`（`AbortSignal`）。其中 `ui.theme` 响应式暴露 `appearance`、`accent` / `onAccent`（仅用户显式覆盖强调色时非空，默认态为空字符串 `''`）、`reducedMotion` 与始终非空的 CSS 变量映射 `tokens`（内置与第三方扩展的 DOM 样式一律优先消费 `tokens.*`）；框架无关扩展的 `update(nextHost)` 必须幂等，主题/语种/只读态变更均可能触发，仅在资源标识变更时重载文档。
- **`preview` 槽位接管与回退**：单个资源预览采用单扩展接管模式，按文件后缀匹配已启用扩展（多扩展冲突时 `third-party` 优先，其次按 `id` 字典序）；支持未保存脏状态拦截（关闭抽屉、切换资源、禁用扩展）与异步禁用时的只读抢救提示；未启用、未匹配或加载失败时自动回退宿主只读预览。

## 6. 菜单与扩展中心界面

- 侧边栏主导航与原生菜单 `appMenu` 设置项下方均提供「扩展中心」（`/extensions`、`CommandOpenExtensions`）入口。
- 扩展中心页采用极简卡片列表，展示扩展名称、简介、来源（内置 / 三方）、类型（离线 / 联网）、启用状态与开关，并在末尾保留 1 张预留占位卡。

## 后果

- 扩展生命周期管理与宿主通用能力在 Go 与 TS 两侧严格分层，后续新增宿主能力（私有存储、受控网络、资源检索等）或新 UI/非 UI 槽位无需改动核心调度模型。
- 内置扩展与第三方扩展共享同一目录协议、清单格式与 ES Module 挂载契约，保证从内置能力平滑演进到第三方热插拔生态。
