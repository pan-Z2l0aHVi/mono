<!-- cspell:ignore HMENU HTMAXBUTTON -->

# ADR-0008: Interweave 顶部菜单、Go 拥有设置与 Win11 Snap 特殊处理

- **Date**: 2026-11-14
- **Status**: 已接受
- **关联**: [ADR-0007](./0007-interweave-backend.md)（Wails 暴露面 allowlist）

## 背景

应用设置此前存于前端 `localStorage`，Go 侧无法读取也无法参与菜单构建；同时 macOS（屏幕顶部 NSMenu）与 Windows（HWND 菜单栏）对原生菜单与窗口标题栏的处理存在平台差异。

## 决策

### 1. 顶部菜单由 Go 拥有；macOS/Linux 走原生菜单，Windows 走 Frameless 一体化顶栏

- **平台分支**：macOS/Linux 使用 `app.Menu.Set` 与 `window.SetMenu` 设置原生菜单；Windows 因 Win32 原生标题栏与 `HMENU` 无法合并同行，启用 `Frameless: true` + `Windows.NonClientRegionSupport: true` 并关闭 `UseApplicationMenu`，由前端 `WindowsTitleBar` 消费 Go 下发的菜单快照渲染一体化顶栏。
- **解耦与多语言文案**：`backend/native/menu` 的 `DescribeForLocale(goos, locale)` 产出纯数据菜单树（便于单测断言；`Describe(goos)` 保留为默认 `i18n.ZhCN` 兼容入口），`Build` 负责物化。文案统一走 `backend/i18n`，不沿用 Wails 默认英文 role 生成器；role 条目仅挂系统 selector（`undo:`、`cut:`、`terminate:` 等），文案与快捷键仍由节点定义。视图菜单提供 `CommandReloadWindow`（macOS 为 `CmdOrCtrl+R`，其余平台为 `F5`）；不包含 `OpenDevTools` 与 AppKit `Find` role（`CmdOrCtrl+F` 交还网页原生）。
- **命令与状态通道**：`backend/menu` 注册窄 Service 暴露 `ReportDisabledCommands`、`GetMenu` 与 `InvokeMenuItem`，菜单点击发统一事件 `{command, payload}`；`backend/native/menu` 不注册 Service。禁用集合属于呈现态，不持久化。

### 2. 应用设置由 Go 拥有，纯前端布局记忆分离

- **Go 拥有设置（`backend/settings/`）**：`locale`、`appearance`、`accent`、`reducedMotion`、`minimizeToTrayOnClose`、`autoLaunch`、`autoCheckUpdates`、`zoom`、`mcpEnabled` 与 `mcpPort` 由 Go 持有、校验并持久化至官方 `pkg/services/kvstore`（`AutoSave` 恒为 `false`，在 `backend/settings/store.go` 内通过 `TempPath`（`.tmp`）+ `os.Rename` 原子写入 `settings.json`，不直接暴露 `kvstore` 的 `Set`/`Clear`）。变更监听器在**锁外**调用以防菜单重建回读自死锁。前端 Pinia store 仅作为 Go 快照中转。
- **dev / prod 数据隔离**：数据目录统一走 `application.Path(application.PathDataHome)`，由 Go `production` build tag 区分 `interweave/` 与 `interweave-dev/`（`library.db`、缩略图、`settings.json` 与 Windows `WebviewUserDataPath` 同构隔离；macOS dev 产物改写 `CFBundleIdentifier` 为 `com.greypan.interweave.dev`）。
- **纯前端视图布局记忆**：Go 不消费的纯视图状态（侧边栏桌面折叠态/宽度、筛选排序面板展开态）由前端 Pinia store `useUiStore`（由原 `useLayoutStore` 演进，沿用 `localStorage` 命名空间 `interweave:layout`）同步持久化，保持首帧零闪烁且不耦合进 Go bindings。

### 3. 启动遮罩与 runtime 注入时序

- 设置拉取完成或超时（3s）前由纯 HTML/CSS 静态启动层遮住首帧，避免默认主题闪烁。
- Go 侧在 `WebViewDidFinishNavigation` 后才注入 `window._wails`，首次渲染须挡在注入之后，平台、flags 与 bindings 仅在注入后读取。

### 4. Windows 11 Snap Layouts 特殊处理

- Windows 在 Frameless 自绘顶栏下同时开启 `Windows.NonClientRegionSupport` 与实验性 `Windows.WebView2CompositionHosting`，且**仅**为最大化按钮声明 `--wails-non-client-region: maximize`（触发 DWM `WM_NCHITTEST → HTMAXBUTTON` 分屏面板）；拖动底只用 `--wails-draggable`、不叠原生 `caption` 防双触发。
- 因上游 composition hosting 存在原生文件拖放回归风险（上游 PR #6566 未合入前），提供环境变量 `INTERWEAVE_DISABLE_WINDOWS_SNAP=1` 一键关闭该非客户区路由作安全回退。

## 后果

- 设置真值统一归属 Go 侧；菜单重建需整体替换，不能仅靠逐项 `Menu.Update()`。
- Windows 一体化顶栏与 Snap Layouts 依赖实机验证，可通过环境变量快速回退。
