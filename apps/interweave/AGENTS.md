# interweave

Wails 3 桌面应用（API 以 [Wails 3 官方文档](https://v3.wails.io/reference/overview/)为准，不用 v2 API）。深入设计按需查 [ADR-0007](../../docs/adr/0007-interweave-backend.md)（后端）、[ADR-0008](../../docs/adr/0008-interweave-menu-and-settings.md)（菜单/设置）、[ADR-0015](../../docs/adr/0015-interweave-media-metadata-architecture.md)（媒体元数据）与 [ADR-0020](../../docs/adr/0020-interweave-extension-architecture.md)（扩展中心）。

## 架构与运行时硬边界

- **Wails Service Allowlist**：仅 `library`、`native`（经 `backend/native/service/` facade 聚合子包）、`settings`、`menu`、`extensions`（并列暴露 `Service` 与 `HostService`）可注册 Wails Service；`backend/remote/` 与 `backend/internal/` 禁止注册 Service 或被前端直调。公开 Go API 变更后跑 `pnpm exec turbo build --filter=@greypan/interweave-frontend` 重生 `frontend/bindings/`。
- **Bindings 返回类型**：class-mode bindings 已将顶层 Wails slice 规范化为非 nullable 数组，前端直接消费，不写冗余 `?? []`。
- **单应用壳与 Runtime 时序**：[`app-layout/index.vue`](./frontend/src/app/components/app-layout/index.vue) 独占 `web-ui-layout`，页面顶栏用根节点 `slot="header"`；Go 在 `WebViewDidFinishNavigation` 后注入 `window._wails`，启动序须等待 runtime 就绪后再挂载；窗口拖动区 `data-window-drag` 挂控件同级底层（`absolute inset-0 -z-10`），禁止用 `Mac.InvisibleTitleBarHeight`。
- **`<web-ui-theme>` ShadowRoot 陷阱**：`<web-ui-theme>` 是 LitElement ShadowRoot，挂载运行时注入 `adoptedStyleSheets` 的库（如 CodeMirror 6 `EditorView`）必须显式传 `root: document`，并附真实浏览器回归测试。
- **扩展槽位原地切换契约**：[`extension-slot/index.vue`](./frontend/src/components/extension-slot/index.vue) 不传 `:key`，切换资源时复用组件实例——扩展须用 `v-show` 保活 DOM 或在切换时 `destroy()` 并校验 `dom.parentElement === parent`，单测须覆盖 `r1 → r2` 原地切换。
- **扩展中心与独立扩展包**：独立扩展位于 `extensions/<dir>/`（`@greypan/interweave-ext-<dir>`），版本以 `package.json` 为单一真相并与 `manifest.json` 同步（`node apps/interweave/scripts/sync-extension-versions.mjs --check`）；样式优先消费 `ExtensionHost.ui.theme.tokens.*`，`HOST_SHARED_RUNTIME_MODULES` 须标记为 build external；内置 Vue SFC 扩展经 `builtin:<slot>` + `defineAsyncComponent` 懒加载；`backend/extensions/` 通过窄接口查路径，不直访 SQLite。
- **媒体元数据分层**：格式探测/封面提取只归 `backend/internal/formatprobe/`，`library/assets/` 与 `library/core/` 不再实现容器/EXIF 解析；文档封面白名单见 `backend/library/core/media_meta.go`。

## 产品与领域边界

- **只引用不接管**：不复制/移动/重命名/删除原文件或网页，删除 Resource 只删库记录；支持显式配置的本地同步文件夹单向增量同步与 `watch` 静默跟随移动，不做云同步、内容托管、全文索引/OCR 或自动归类。
- **Resource & Source**：GUI 暴露 1:1 单来源，底层/MCP 保留 1:N（唯一首选 Source）；归一化 `(type, location)` 全局唯一（占位空 Source 除外）；标题首次取自首个 Source，此后仅未手动改名（`title_edited = 0`）的自动同步资源随改名更新。
- **AvailabilityGate**：`available: boolean`（无 `unknown`），**所有可用性写入统一经 [`backend/library/watch/`](./backend/library/watch/) 的 `AvailabilityGate`**，不得绕开落库或发事件。
- **Tag / Map**：Tag 扁平不可变按名复用；Map 为派生视图，不持久化布局。
