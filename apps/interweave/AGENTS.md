# interweave

使用或修改任何 Wails API 前，先查阅 [Wails 3 官方文档](https://v3.wails.io/reference/overview/)，不依赖 Wails v2 API 或第三方示例。后端边界与持久化见 [ADR-0007](../../docs/adr/0007-interweave-backend.md)、[ADR-0008](../../docs/adr/0008-interweave-menu-and-settings.md) 与 [ADR-0020](../../docs/adr/0020-interweave-extension-architecture.md)。

## 架构与 Wails 硬边界

- **Wails Service Allowlist**：只有 `library`、`native`、`settings`、`menu` 与 `extensions` 可注册 Wails Service 并暴露给前端（`extensions` 并列暴露 `Service` 与 `HostService`）；`backend/remote/` 与 `backend/internal/` **禁止注册 Service 或被前端直接调用**，`backend/native/menu/` 只由 `main.go` 装配。公开 Go API 变更后跑 `pnpm exec turbo build --filter=@greypan/interweave-frontend` 重生 `frontend/bindings/`（见 [`generated-artifacts.md`](../../docs/agents/generated-artifacts.md)）。
- **native 子能力边界**：`backend/native/` 各能力子包不注册 Wails Service，也不被前端直接调用，统一通过 `backend/native/service/` 的 Wails Service facade 与 `OSService` 组合暴露。
- **扩展中心边界**：`backend/extensions/` 通过 `main.go` 注入窄接口查询已登记资源路径，不访问 `library/storage` SQLite；扩展状态目录显式共享 `<PathDataHome>/interweave/extensions/`（不区分 dev / prod），每扩展独立 `<id>/state.json` 原子落盘；第三方扩展静态资产经 `/extensions-assets/<id>/<entry>` 只读路由提供并校验路径穿越边界，内置 Vue SFC 扩展经 `builtin:<slot>` 通过 `defineAsyncComponent` 懒加载；宿主通过 `ExtensionHost.ui.theme` 统一向内置与第三方扩展暴露外观、强调色与 CSS 变量 `tokens`。详见 [ADR-0020](../../docs/adr/0020-interweave-extension-architecture.md)。
- **媒体元数据与封面边界**：格式知识只存在于 `backend/internal/formatprobe/`（`Probe` / `ExtractArtwork` / `JPEGOrientation`），`library/assets/` 只做展示资产与降级策略，`library/core/` 只做字段白名单、补全判定与写入模式；两边都不得再实现容器遍历、EXIF 或封面定位。宽高与时长以后端为权威，前端回写仅补缺且必须带 location。文档封面仅对 `backend/library/core/media_meta.go` 的 `DocumentThumbnailAllowed` / `ThumbnailAllowed` 白名单格式开放，其余文档不产生 `ThumbnailURL`、不能上传缩略图、pending 不暴露原文；不支持的远程媒体格式在打开详情时直接短路，不发起抓取。详见 [ADR-0015](../../docs/adr/0015-interweave-media-metadata-architecture.md)。
- **单应用壳**：[`frontend/src/app/components/app-layout/index.vue`](./frontend/src/app/components/app-layout/index.vue) 独占 `web-ui-layout`，页面需要顶栏时在根节点写 `slot="header"`，不得自带 `web-ui-layout` 或按 route meta 分叉壳（会重建 sidebar 并掐断 icon 动画）。不保留泛化 `@api/*` / `@bindings/*` alias。
- **Runtime 注入时序**：Go 在 `WebViewDidFinishNavigation` 后才注入 `window._wails`，启动序在挂载前等待 runtime 就绪后再一次性读取平台与 bindings，不改成先渲染再响应式重读。
- **窗口拖动区**：`data-window-drag` 必须挂在与控件同级的透明底层（`absolute inset-0 -z-10`），不挂容器（`--wails-draggable` 会继承），也禁止用 `Mac.InvisibleTitleBarHeight`（会把 header 按钮整条变成拖窗口）。
- **剪贴板、缩放与预览租约**：纯文本剪贴板走 `runtime.system`（Go 实现；`@wailsio/runtime` 仅限 `frontend/src/app/index.vue`、`app-layout/index.vue` 与 `src/services/**` 导入，由 oxlint 强制）；缩放档位归 `backend/settings/`，窗口缩放只由前端 `frontend/src/app/index.vue` 调 `Window.SetZoom`（Go 不直接调 `window.Zoom*`）；添加资源的 preview token 租约与 `waitForPreview` 时序由资源库添加队列 controller 统一拥有。
- **展开式字段焦点**：工具条展开式字段的收起/焦点交还策略归专用 composable，只用 ref 与 `document.activeElement` 判断，不枚举 `closest('web-ui-…')`。
- **Bindings 返回类型**：class-mode bindings 已将顶层 Wails slice 规范化为非 nullable 数组，前端直接消费生成类型，不重复写 `?? []`。

## 产品边界与领域词汇

- **产品边界（不得顺手扩大）**：只引用外部内容而不接管（不复制/移动/重命名/删除原文件或网页），移除 Resource 只删库内记录；应用运行期间（前台或后台）本地文件移动/重命名由 `watch` 静默跟随、不弹出确认，应用退出期间变更或找不到的本地文件直接标为已失效（`available = false`），失效后的手动找回仍须用户主动扫描并确认替换；支持用户显式配置的本地同步文件夹单向增量同步（启动/唤醒增量对账与实时监听），不做自动归类、自动修复、非同步目录的后台可用性轮询、云同步、内容托管、全文索引/OCR、版本历史、标签层级/别名或自动合并；不在前端复制领域规则。
- **Resource（资源）**：原子概念对象，含独立标题、短备注、语义标签、Source（外部文件或 URL 入口）与 `manual` 归属语义。标题首次纳入从首个 Source 取默认值，此后由用户显式编辑，新增/刷新不得覆盖；仅自动同步且未手动改名（`title_edited = 0`）的资源在同步目录内重命名时可同步更新标题为新文件名。
- **Source（来源）与首选 Source（GUI 1:1 / 底层 1:N）**：桌面端 GUI 面向用户只暴露单来源 1:1 交互（新增、浏览、找回与无损「更换资源」），对外文案与前端交互以单来源为准；底层存储、Go Service 与 MCP 保留 1:N 多 Source 能力（多 Source 为备用入口而非版本；每个 Resource 恰有一个首选 Source，首个自动首选，新增不切换，删除首选时最早剩余 Source 递补）。
- **重复 Source（全局唯一）**：库内任意两个 Resource 不可共享归一化后的同一 `(type, location)`（已置空的占位 Source 除外）。批量导入/批量找回/同步移动遇占用直接跳过；单条「更换资源」或单项找回遇占用时，经用户确认可强制接管（将原单来源冲突资源置空为占位状态，或从多来源冲突资源移除该冲突 Source 并顺位切换首选）；抓取重定向不改写初始 URL。
- **URL 展示分类**：直链图片（扩展名优先，`Content-Type: image/*` 兜底）归 `image`，页面链接保持 `web`；`available` 不拦预览与壁纸入口。
- **Source 可用性与 AvailabilityGate**：持久化 `available: boolean`（无 `unknown`）。URL 新建时同步抓基础元数据（失败仍写入 `false`），打开详情时按需复判（无法判定保留原值）；文件监听所在目录，**所有可用性写入统一经 [`backend/library/watch/`](./backend/library/watch/) 的 `AvailabilityGate`**，调用方不得绕开它落库或发事件。
- **Semantic Tag / Tagging / Map**：Tag 扁平不可变、按标准名自动复用；Tagging 只关联 `resource_id` 与 `tag_id`；Map 为派生探索视图，不持久化画布布局或手工连线。
