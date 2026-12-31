// cspell:ignore maximised unfullscreen unmaximised

package shell

import (
	"context"
	"log"
	"slices"
	"strings"
	"sync"

	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
)

// Presence 表示桌面壳主窗口的存在态。
// 单一状态枚举消除分散布尔标志可能产生的非法组合（如 lightMode && hiddenToTray）。
type Presence int

const (
	// PresenceUninitialized 表示尚未完成 Init() 创建初始窗口。
	PresenceUninitialized Presence = iota
	// PresenceVisible 表示主窗口已创建且处于正常可见状态。
	PresenceVisible
	// PresenceHiddenToTray 表示用户关闭窗口后隐藏至系统托盘（WebView 仍驻留内存）。
	PresenceHiddenToTray
	// PresenceLightMode 表示轻量模式（WebView 已销毁，仅保留后端服务与系统托盘）。
	PresenceLightMode
)

// TrayState 是系统托盘物化的不可变值快照。
// Locale 使用不透明字符串标签，保持 internal/shell 零 CGO 依赖（不导入含 darwin CGO 的 backend/i18n）。
type TrayState struct {
	Enabled    bool
	LightMode  bool
	MCPEnabled bool
	Locale     string
}

// WindowHooks 是创建窗口时由 DesktopShell 注入宿主的生命周期回调，
// 避免宿主反向持有 DesktopShell 造成循环晚绑定。
type WindowHooks struct {
	OnClosing      func(cancel func())
	OnRuntimeReady func()
}

// TrayActions 是同步托盘时由 DesktopShell 注入宿主的交互动作。
type TrayActions struct {
	OnShow            func()
	OnToggleLightMode func()
	OnSyncTrayForce   func()
	OnQuit            func()
}

// MenuState 是顶部菜单物化的不可变值快照（包含禁用命令集合与生效语种）。
// DisabledCommands 始终过滤空串并按字典序去重排序，消除 map 迭代无序导致的误判抖动；
// Locale 使用不透明字符串标签，保持 internal/shell 零 CGO 依赖。
type MenuState struct {
	DisabledCommands []menucontract.Command
	Locale           string
}

func normalizeDisabledCommands(disabled []menucontract.Command) []menucontract.Command {
	if len(disabled) == 0 {
		return nil
	}
	sorted := make([]menucontract.Command, 0, len(disabled))
	for _, cmd := range disabled {
		if cmd == "" {
			continue
		}
		sorted = append(sorted, cmd)
	}
	if len(sorted) == 0 {
		return nil
	}
	slices.Sort(sorted)
	return slices.Compact(sorted)
}

// NormalizeMenuState 构造规范化后的不可变 MenuState 快照。
func NormalizeMenuState(disabled []menucontract.Command, locale string) MenuState {
	return MenuState{
		DisabledCommands: normalizeDisabledCommands(disabled),
		Locale:           strings.TrimSpace(locale),
	}
}

// Equal 判断两份规范化后的菜单快照是否在语种与禁用集合上完全等价。
func (s MenuState) Equal(other MenuState) bool {
	return s.Locale == other.Locale && slices.Equal(s.DisabledCommands, other.DisabledCommands)
}

// IsDisabled 判断指定命令是否在快照的禁用集合中。
func (s MenuState) IsDisabled(command menucontract.Command) bool {
	_, found := slices.BinarySearch(s.DisabledCommands, command)
	return found
}

// WindowLifecycleHost 是窗口创建、显隐与按代际号销毁/解绑的宿主原语。
// 生产环境要求在启动主协程（app.Run 前）或 Wails main queue 调用。
type WindowLifecycleHost interface {
	CreateWindow(windowID uint64, hooks WindowHooks)
	ShowWindow()
	HideWindow()
	// DestroyWindow 仅当宿主当前窗口 ID 与 windowID 匹配且 windowID != 0 时置空并关闭窗口（天然幂等）。
	DestroyWindow(windowID uint64)
	// DetachWindow 在应用退出放行时清理当前窗口槽位（不调用 Close），windowID == 0 或不匹配时为 no-op。
	DetachWindow(windowID uint64)
}

// TrayHost 是系统托盘与 Dock 可见性的宿主原语。
// 生产环境要求在启动主协程（app.Run 前）或 Wails main queue 调用。
type TrayHost interface {
	SetDockVisible(visible bool)
	// SyncTray 幂等同步托盘存在态与菜单内容；Enabled=true 且 Locale 未变时不做二次去重，始终刷新 Checkbox 勾选态。
	SyncTray(state TrayState, actions TrayActions)
}

// MenuHost 是顶部菜单物化、快照序列化与菜单命令发射的宿主原语。
// 线程契约：
// - InstallMenu 必须在启动主协程或 Wails main queue 调用（不得在内部同步阻塞等待主队列）；
// - SnapshotMenu 必须是无 UI 副作用、不触碰 Wails 窗口/AppKit、并发安全的纯只读物化函数。
type MenuHost interface {
	InstallMenu(state MenuState, sink func(menucontract.Command))
	SnapshotMenu(state MenuState) []menucontract.MenuItem
	EmitMenuCommand(command menucontract.Command)
}

// DesktopHost 是桌面壳依赖宿主窗口、托盘、Dock 与顶部菜单物化的最小接缝。
// 生产环境由 package main 的 wailsDesktopHost 实现，测试由 fakeDesktopHost 实现，
// 使 internal/shell 零导入 Wails/CGO 包即可在任意平台运行 -race 测试。
type DesktopHost interface {
	WindowSizeController
	WindowLifecycleHost
	TrayHost
	MenuHost

	EmitFiles(paths []string)
	EmitURLs(urls []string)
	QuitApp()
	ReloadWindow()
	ToggleMaximise()
	ShowAbout()
	// MinimiseWindow 将当前活跃主窗口最小化；无活跃窗口时幂等 no-op。
	MinimiseWindow()
	// CloseWindow 发起用户级关闭主窗口请求（经由 WindowClosing 钩子走最小化到托盘/退出策略），
	// 区别于轻量模式按代际强拆窗口的 DestroyWindow(windowID)；无活跃窗口时幂等 no-op。
	CloseWindow()
	OpenExternal(ctx context.Context, targetURL string) error
}

// StateSource 是桌面壳读取已提交设置快照的纯 Go 窄接缝，
// 避免 internal/shell 间接依赖 Wails CGO 包。所有只读方法须并发安全。
type StateSource interface {
	MinimizeToTrayOnCloseEnabled() bool
	MCPEnabled() bool
	Locale() string
	Zoom() int
	ZoomIn(ctx context.Context) error
	ZoomOut(ctx context.Context) error
	ZoomReset(ctx context.Context) error
}

// Config 描述桌面壳的窗口尺寸边界、外部发布页地址与可选主队列调度器。
type Config struct {
	MinSize         WindowSize
	FallbackSize    WindowSize
	WebsiteURL      string
	ReleasesURL     string
	CheckForUpdates func()
	// IsCheckForUpdatesDisabled 由外部注入更新器只读状态判定（须无锁或独立于 shell.mu，在锁外调用）。
	IsCheckForUpdatesDisabled func() bool
	// ZoomBounds 返回当前平台缩放档位下限、上限与默认值（缺省回退 90/120/100）。
	ZoomBounds func() (minZoom, maxZoom, defZoom int)
	// StartInLightMode 为 true 且「关闭时最小化到托盘」开启时，Init 直接进入轻量模式，
	// 不创建主窗口、隐藏 Dock 并挂载托盘（用于开机自启后台静默启动）。
	StartInLightMode bool
	// StartInLightModeFn 可选动态判定：非 nil 时 Init 以它为准（用于 macOS 延迟到
	// DidFinishLaunching 捕获登录项事件后再决定 Init 的轻量模式判定）。
	StartInLightModeFn func() bool
	// DispatchMain 将需要在 UI 主队列执行的闭包投递到宿主主线程（如 application.InvokeAsync）。
	// 保持纯 Go 钩子，零 Wails 依赖；缺省（nil）时同步直调，便于纯内存单测。
	DispatchMain func(func())
}

// DesktopShell 收敛 Interweave 桌面壳编排与顶部菜单状态管理：
// 窗口生命周期与代际号隔离、轻量模式、最小化到托盘与反孤儿恢复、Dock 可见性、
// 系统托盘同步、冷启动/轻量模式 Dock/URL 拖放缓冲、窗口尺寸模式切换，
// 以及语言感知的菜单去重物化、快照生成与命令/系统 Role 统一分发。
//
// 全局锁序严格为单向 DAG：MainQueue → opMu → mu。
// 严禁在持有 opMu 时同步阻塞等待 MainQueue，也严禁在持有 mu 时调用任何 host.* 或 state.*。
type DesktopShell struct {
	host                      DesktopHost
	state                     StateSource
	websiteURL                string
	releasesURL               string
	checkForUpdates           func()
	isCheckForUpdatesDisabled func() bool
	zoomBounds                func() (minZoom, maxZoom, defZoom int)
	startInLightMode          bool
	startInLightModeFn        func() bool
	dispatchMainFn            func(func())
	windowMode                *WindowModeToggler

	// opMu 串行化所有窗口生命周期、托盘与原生菜单物化操作（均在启动主协程或 MainQueue 调用），
	// 保证状态迁移与宿主副作用严格保序，防止并发下 S2 → S1 乱序覆写或旧操作误杀新窗口。
	opMu sync.Mutex

	// mu 是内层叶子短锁，仅保护内存状态与过期窗口快速路径，绝不在持 mu 时调用任何 host.* 或 state.*。
	// HandleWindowClosing 的过期窗口快速路径仅短持 mu，
	// 因此即使 DestroyWindow 同步触发旧窗口的 WindowClosing 也零自死锁。
	mu              sync.Mutex
	presence        Presence
	nextWindowID    uint64
	currentWindowID uint64
	quitting        bool
	dropReady       bool
	pendingFiles    []string
	pendingURLs     []string
	disabled        []menucontract.Command
	menuSyncPending bool

	// 以下去重状态均由 opMu 保护。
	menuInstalled bool
	lastMenuState MenuState
	traySynced    bool
	lastTrayState TrayState
}

var _ menucontract.MenuController = (*DesktopShell)(nil)

// NewDesktopShell 创建桌面壳控制器。
func NewDesktopShell(host DesktopHost, state StateSource, cfg Config) *DesktopShell {
	return &DesktopShell{
		host:                      host,
		state:                     state,
		websiteURL:                cfg.WebsiteURL,
		releasesURL:               cfg.ReleasesURL,
		checkForUpdates:           cfg.CheckForUpdates,
		isCheckForUpdatesDisabled: cfg.IsCheckForUpdatesDisabled,
		zoomBounds:                cfg.ZoomBounds,
		startInLightMode:          cfg.StartInLightMode,
		startInLightModeFn:        cfg.StartInLightModeFn,
		dispatchMainFn:            cfg.DispatchMain,
		windowMode:                NewWindowModeToggler(cfg.MinSize, cfg.FallbackSize),
	}
}

func (s *DesktopShell) dispatchMain(fn func()) {
	if s.dispatchMainFn != nil {
		s.dispatchMainFn(fn)
		return
	}
	fn()
}

// Init 在应用启动阶段（app.Run 之前）完成初始存在态与菜单、托盘同步。重复调用幂等。
// 当 StartInLightMode 且「关闭时最小化到托盘」开启时，跳过主窗口创建并直接进入轻量模式。
func (s *DesktopShell) Init() {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	if s.quitting || s.presence != PresenceUninitialized {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()

	lightRequested := s.startInLightMode
	if s.startInLightModeFn != nil {
		lightRequested = s.startInLightModeFn()
	}
	if lightRequested && s.state.MinimizeToTrayOnCloseEnabled() {
		s.mu.Lock()
		if s.quitting || s.presence != PresenceUninitialized {
			s.mu.Unlock()
			return
		}
		s.currentWindowID = 0
		s.presence = PresenceLightMode
		s.dropReady = false
		s.mu.Unlock()

		s.host.SetDockVisible(false)
		s.syncMenuLocked(true)
		s.syncTrayLocked(true)
		return
	}

	s.mu.Lock()
	if s.quitting || s.presence != PresenceUninitialized {
		s.mu.Unlock()
		return
	}
	s.nextWindowID++
	id := s.nextWindowID
	s.currentWindowID = id
	s.presence = PresenceVisible
	s.dropReady = false
	s.mu.Unlock()

	s.host.CreateWindow(id, s.windowHooks(id))
	// presence 已在 mu 下迁出 PresenceUninitialized，随后安装菜单可无遗漏吸收 Init 前缓存的 disabled。
	s.syncMenuLocked(true)
	s.syncTrayLocked(true)
}

// Presence 返回当前窗口存在态。
func (s *DesktopShell) Presence() Presence {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.presence
}

// CurrentWindowID 返回当前活跃主窗口代际号（轻量模式、未初始化或退出中返回 0）。
func (s *DesktopShell) CurrentWindowID() uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.currentWindowID
}

// ReportDisabledCommands 接收前端上报的禁用命令集合：
// 先锁外规范化，再在 mu 下与当前集合比对去重；仅在真实变化且已初始化时通过 DispatchMain 合并投递一次菜单同步。
func (s *DesktopShell) ReportDisabledCommands(disabled []menucontract.Command) {
	next := normalizeDisabledCommands(disabled)

	s.mu.Lock()
	if s.quitting || slices.Equal(s.disabled, next) {
		s.mu.Unlock()
		return
	}
	s.disabled = next
	if s.presence == PresenceUninitialized || s.menuSyncPending {
		s.mu.Unlock()
		return
	}
	s.menuSyncPending = true
	s.mu.Unlock()

	s.dispatchMain(func() { s.syncMenu() })
}

// sampleGoDisabledCommands 在锁外采样 Go 侧真值决定的禁用命令（缩放边界、更新器态、官网空值、窗口态）。
func (s *DesktopShell) sampleGoDisabledCommands() []menucontract.Command {
	var out []menucontract.Command
	minZoom, maxZoom, defZoom := 90, 120, 100
	if s.zoomBounds != nil {
		minZoom, maxZoom, defZoom = s.zoomBounds()
	}
	zoom := s.state.Zoom()
	if zoom >= maxZoom {
		out = append(out, menucontract.CommandZoomIn)
	}
	if zoom <= minZoom {
		out = append(out, menucontract.CommandZoomOut)
	}
	if zoom == defZoom {
		out = append(out, menucontract.CommandZoomReset)
	}
	if s.isCheckForUpdatesDisabled != nil && s.isCheckForUpdatesDisabled() {
		out = append(out, menucontract.CommandCheckForUpdates)
	}
	if s.websiteURL == "" {
		out = append(out, menucontract.CommandOpenWebsite)
	}
	if !s.canActOnWindow() {
		out = append(out, menucontract.CommandReloadWindow, menucontract.CommandMaximiseWindow, menucontract.CommandToggleWindowMode)
	}
	return out
}

func mergeDisabledCommands(frontend, goSide []menucontract.Command) []menucontract.Command {
	if len(goSide) == 0 {
		return frontend
	}
	if len(frontend) == 0 {
		return goSide
	}
	merged := make([]menucontract.Command, 0, len(frontend)+len(goSide))
	merged = append(merged, frontend...)
	merged = append(merged, goSide...)
	return merged
}

// SyncMenu 主动投递一次异步菜单同步（供更新器状态变化等 Go 侧事件调用）。
func (s *DesktopShell) SyncMenu() {
	s.mu.Lock()
	if s.quitting || s.presence == PresenceUninitialized || s.menuSyncPending {
		s.mu.Unlock()
		return
	}
	s.menuSyncPending = true
	s.mu.Unlock()
	s.dispatchMain(func() { s.syncMenu() })
}

// MenuSnapshot 返回当前平台物化后的菜单快照（含双源合并禁用态与生效语种），供 Windows 一体化顶栏同步读取。
// 仅短持 mu 拷贝禁用集合后释放，在锁外读取语种、Go 侧禁用态并调用并发安全的 host.SnapshotMenu。
func (s *DesktopShell) MenuSnapshot() []menucontract.MenuItem {
	s.mu.Lock()
	disabled := slices.Clone(s.disabled)
	s.mu.Unlock()

	merged := mergeDisabledCommands(disabled, s.sampleGoDisabledCommands())
	state := NormalizeMenuState(merged, s.state.Locale())
	return s.host.SnapshotMenu(state)
}

// InvokeMenuItem 统一处理来自前端自定义顶栏与原生菜单的条目点击：
// - 非空 command：合并前端禁用集合与 Go 侧禁用态（锁外采样），禁用立即返回，绝不穿透到 role，再交 HandleMenuCommand；
// - 空 command + 系统 role：仅识别已知系统 role，前置校验 quitting/窗口态后经 DispatchMain 切主队列执行。
func (s *DesktopShell) InvokeMenuItem(command menucontract.Command, role string) {
	if command != "" {
		s.mu.Lock()
		quitting := s.quitting
		frontendDisabled := s.isDisabledLocked(command)
		s.mu.Unlock()
		if quitting || frontendDisabled {
			return
		}
		if slices.Contains(s.sampleGoDisabledCommands(), command) {
			return
		}
		s.HandleMenuCommand(command)
		return
	}

	switch role {
	case menucontract.RoleQuit:
		if s.isQuitting() {
			return
		}
		s.dispatchMain(s.Quit)
	case menucontract.RoleAbout:
		if s.isQuitting() {
			return
		}
		s.dispatchMain(func() {
			if s.isQuitting() {
				return
			}
			s.host.ShowAbout()
		})
	case menucontract.RoleMinimise:
		if !s.canActOnWindow() {
			return
		}
		s.dispatchMain(func() {
			if !s.canActOnWindow() {
				return
			}
			s.host.MinimiseWindow()
		})
	case menucontract.RoleCloseWindow:
		if !s.canActOnWindow() {
			return
		}
		// CloseWindow 不持 opMu 调用：Wails 的 window.Close() 可能同步触发 WindowClosing -> HandleWindowClosing（后者会获取 opMu）。
		s.dispatchMain(func() {
			if !s.canActOnWindow() {
				return
			}
			s.host.CloseWindow()
		})
	}
}

func (s *DesktopShell) syncMenu() bool {
	s.opMu.Lock()
	defer s.opMu.Unlock()
	return s.syncMenuLocked(false)
}

func (s *DesktopShell) syncMenuLocked(force bool) bool {
	s.mu.Lock()
	quitting := s.quitting
	s.menuSyncPending = false
	disabled := slices.Clone(s.disabled)
	s.mu.Unlock()
	if quitting {
		return false
	}

	// 在 opMu 串行化下、s.mu 锁外采样 Go 侧状态，既避免持 mu 调外部回调死锁，也避免并发乱序覆盖 lastMenuState。
	merged := mergeDisabledCommands(disabled, s.sampleGoDisabledCommands())
	next := NormalizeMenuState(merged, s.state.Locale())
	if !force && s.menuInstalled && s.lastMenuState.Equal(next) {
		return false
	}
	s.host.InstallMenu(next, func(cmd menucontract.Command) {
		s.InvokeMenuItem(cmd, "")
	})
	// 严格写回本次实际安装的快照 next，避免并发新上报的 s.disabled 覆盖 lastMenuState 导致漏装。
	s.lastMenuState = next
	s.menuInstalled = true
	return true
}

// HandleMenuCommand 分发菜单触发的业务命令：窗口/OS/缩放命令在 Go 侧执行，
// 其余命令通过宿主事件转发给前端。不获取 opMu，以免磁盘缩放写盘或外部链接打开阻塞生命周期锁。
func (s *DesktopShell) HandleMenuCommand(command menucontract.Command) {
	switch command {
	case menucontract.CommandReloadWindow:
		s.host.ReloadWindow()
	case menucontract.CommandMaximiseWindow:
		s.host.ToggleMaximise()
	case menucontract.CommandToggleWindowMode:
		s.windowMode.Toggle(s.host)
	case menucontract.CommandZoomIn:
		s.applyZoom(s.state.ZoomIn)
	case menucontract.CommandZoomOut:
		s.applyZoom(s.state.ZoomOut)
	case menucontract.CommandZoomReset:
		s.applyZoom(s.state.ZoomReset)
	case menucontract.CommandCheckForUpdates:
		if s.checkForUpdates != nil {
			s.checkForUpdates()
			return
		}
		if err := s.host.OpenExternal(context.Background(), s.releasesURL); err != nil {
			log.Printf("interweave: failed to open the releases page: %v", err)
		}
	case menucontract.CommandOpenWebsite:
		if s.websiteURL == "" {
			return
		}
		if err := s.host.OpenExternal(context.Background(), s.websiteURL); err != nil {
			log.Printf("interweave: failed to open the official website: %v", err)
		}
	default:
		s.host.EmitMenuCommand(command)
	}
}

func (s *DesktopShell) applyZoom(change func(context.Context) error) {
	if err := change(context.Background()); err != nil {
		log.Printf("interweave: failed to change the interface zoom: %v", err)
	}
}

// HandleWindowClosing 决定窗口关闭请求是放行旧窗口销毁、隐藏到系统托盘还是显式退出。
// 非当前窗口（如轻量模式主动销毁的旧 WebView）走无 opMu 快速路径直接返回 false 且不取消、不退出；
// 当前窗口在开启最小化到托盘时取消关闭并隐藏窗口与 Dock，返回 true；否则进入退出态并触发宿主退出，返回 false。
func (s *DesktopShell) HandleWindowClosing(windowID uint64, cancel func()) bool {
	s.mu.Lock()
	isCurrent := windowID != 0 && windowID == s.currentWindowID && !s.quitting
	s.mu.Unlock()
	if !isCurrent {
		return false
	}

	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	if windowID == 0 || windowID != s.currentWindowID || s.quitting {
		s.mu.Unlock()
		return false
	}
	s.mu.Unlock()

	if !s.state.MinimizeToTrayOnCloseEnabled() {
		s.mu.Lock()
		s.quitting = true
		s.currentWindowID = 0
		s.dropReady = false
		s.mu.Unlock()

		s.host.DetachWindow(windowID)
		s.host.QuitApp()
		return false
	}

	s.mu.Lock()
	s.presence = PresenceHiddenToTray
	s.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	s.host.HideWindow()
	s.host.SetDockVisible(false)
	return true
}

// PresentWindow 确保主窗口可见并置前；若处于轻量模式则先重建窗口与菜单。
func (s *DesktopShell) PresentWindow() {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	quitting := s.quitting
	presence := s.presence
	s.mu.Unlock()
	if quitting || presence == PresenceUninitialized {
		return
	}
	if presence == PresenceLightMode {
		s.recreateWindowLocked()
		s.syncTrayLocked(false)
		return
	}
	s.presentVisibleLocked()
}

// EnterLightMode 销毁当前 WebView 窗口，仅保留后端服务与托盘。
// 未开启「关闭时最小化到托盘」、尚未初始化、已处于轻量模式或正在退出时拒绝进入并返回 false。
func (s *DesktopShell) EnterLightMode() bool {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	entered := s.enterLightModeLocked()
	if entered {
		s.syncTrayLocked(false)
	}
	return entered
}

// LeaveLightMode 从轻量模式重建窗口并置前，返回本次是否确实退出了轻量模式。
// 非轻量模式下若已初始化且未退出，等价于将窗口置前恢复并返回 false。
func (s *DesktopShell) LeaveLightMode() bool {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	quitting := s.quitting
	presence := s.presence
	s.mu.Unlock()
	if quitting || presence == PresenceUninitialized {
		return false
	}
	if presence == PresenceLightMode {
		s.recreateWindowLocked()
		s.syncTrayLocked(false)
		return true
	}
	s.presentVisibleLocked()
	return false
}

// ToggleLightMode 在正常模式与轻量模式之间切换，返回切换后是否处于轻量模式。
// 无论切换是否被拒绝，均强制同步一次托盘以纠偏 OS 自动翻转的 Checkbox。
func (s *DesktopShell) ToggleLightMode() bool {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	quitting := s.quitting
	presence := s.presence
	s.mu.Unlock()
	if quitting || presence == PresenceUninitialized {
		return false
	}

	if presence == PresenceLightMode {
		s.recreateWindowLocked()
		s.syncTrayLocked(true)
		return false
	}
	entered := s.enterLightModeLocked()
	s.syncTrayLocked(true)
	return entered
}

// SyncSettings 在主队列拉取最新已提交设置快照：
// 关闭托盘开关时触发反孤儿恢复，随后按需去重同步系统托盘与语言感知的顶部菜单。
func (s *DesktopShell) SyncSettings() {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	quitting := s.quitting
	presence := s.presence
	s.mu.Unlock()
	if quitting {
		return
	}

	if !s.state.MinimizeToTrayOnCloseEnabled() {
		switch presence {
		case PresenceLightMode:
			s.recreateWindowLocked()
		case PresenceHiddenToTray:
			s.presentVisibleLocked()
		}
	}
	s.syncTrayLocked(false)
	s.syncMenuLocked(false)
}

// SyncTrayForce 绕过状态去重强制刷新系统托盘（供后台 ToggleMCP 完成后纠偏 OS 自动翻转的 Checkbox）。
func (s *DesktopShell) SyncTrayForce() {
	s.opMu.Lock()
	defer s.opMu.Unlock()
	s.syncTrayLocked(true)
}

// Quit 将桌面壳切换为严格吸收态 quitting，解绑当前窗口并触发宿主退出。重复调用幂等。
func (s *DesktopShell) Quit() {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	if s.quitting {
		s.mu.Unlock()
		return
	}
	s.quitting = true
	oldID := s.currentWindowID
	s.currentWindowID = 0
	s.dropReady = false
	s.mu.Unlock()

	s.host.DetachWindow(oldID)
	s.host.QuitApp()
}

// MarkRuntimeReady 标记指定代际号窗口的前端运行时就绪，并一次性冲刷缓冲的 Dock/URL 拖放事件。
// 旧窗口异步到达的 ready 事件直接忽略。
func (s *DesktopShell) MarkRuntimeReady(windowID uint64) {
	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	if windowID == 0 || windowID != s.currentWindowID || s.quitting {
		s.mu.Unlock()
		return
	}
	s.dropReady = true
	files := dedupeTrimmed(s.pendingFiles)
	urls := dedupeTrimmed(s.pendingURLs)
	s.pendingFiles = nil
	s.pendingURLs = nil
	s.mu.Unlock()

	if len(files) > 0 {
		s.host.EmitFiles(files)
	}
	if len(urls) > 0 {
		s.host.EmitURLs(urls)
	}
	if len(files) > 0 || len(urls) > 0 {
		s.presentVisibleLocked()
	}
}

// DeliverOpenedItems 接收已解析的文件路径与 URL 列表：
// - 轻量模式下入队并自动重建窗口，待新窗口 MarkRuntimeReady 后冲刷；
// - 尚未就绪（冷启动或窗口重建中）时入队缓冲；
// - 就绪态下立即去重派发并将窗口恢复至可见置前。
func (s *DesktopShell) DeliverOpenedItems(files, urls []string) {
	cleanFiles := dedupeTrimmed(files)
	cleanURLs := dedupeTrimmed(urls)
	if len(cleanFiles) == 0 && len(cleanURLs) == 0 {
		return
	}

	s.opMu.Lock()
	defer s.opMu.Unlock()

	s.mu.Lock()
	if s.quitting {
		s.mu.Unlock()
		return
	}
	if s.presence == PresenceLightMode {
		s.pendingFiles = append(s.pendingFiles, cleanFiles...)
		s.pendingURLs = append(s.pendingURLs, cleanURLs...)
		s.mu.Unlock()

		s.recreateWindowLocked()
		s.syncTrayLocked(false)
		return
	}
	if !s.dropReady {
		s.pendingFiles = append(s.pendingFiles, cleanFiles...)
		s.pendingURLs = append(s.pendingURLs, cleanURLs...)
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()

	if len(cleanFiles) > 0 {
		s.host.EmitFiles(cleanFiles)
	}
	if len(cleanURLs) > 0 {
		s.host.EmitURLs(cleanURLs)
	}
	s.presentVisibleLocked()
}

func (s *DesktopShell) isQuitting() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.quitting
}

func (s *DesktopShell) canActOnWindow() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.quitting && s.currentWindowID != 0 && s.presence == PresenceVisible
}

func (s *DesktopShell) isDisabledLocked(command menucontract.Command) bool {
	_, found := slices.BinarySearch(s.disabled, command)
	return found
}

func (s *DesktopShell) windowHooks(windowID uint64) WindowHooks {
	return WindowHooks{
		OnClosing: func(cancel func()) {
			s.HandleWindowClosing(windowID, cancel)
		},
		OnRuntimeReady: func() {
			s.MarkRuntimeReady(windowID)
		},
	}
}

func (s *DesktopShell) trayActions() TrayActions {
	return TrayActions{
		OnShow:            s.PresentWindow,
		OnToggleLightMode: func() { s.ToggleLightMode() },
		OnSyncTrayForce:   s.SyncTrayForce,
		OnQuit:            s.Quit,
	}
}

func (s *DesktopShell) enterLightModeLocked() bool {
	s.mu.Lock()
	canEnter := !s.quitting && s.currentWindowID != 0 && s.presence != PresenceLightMode && s.presence != PresenceUninitialized
	s.mu.Unlock()
	if !canEnter || !s.state.MinimizeToTrayOnCloseEnabled() {
		return false
	}

	s.mu.Lock()
	oldID := s.currentWindowID
	s.currentWindowID = 0
	s.presence = PresenceLightMode
	s.dropReady = false
	s.mu.Unlock()

	s.host.DestroyWindow(oldID)
	s.host.SetDockVisible(false)
	return true
}

// recreateWindowLocked 是从轻量模式重建主窗口的单一内部原语：
// 分配新代际号、重置就绪态、创建并展示窗口、恢复 Dock 并强制重装菜单。
func (s *DesktopShell) recreateWindowLocked() {
	s.mu.Lock()
	s.nextWindowID++
	id := s.nextWindowID
	s.currentWindowID = id
	s.presence = PresenceVisible
	s.dropReady = false
	s.mu.Unlock()

	s.host.CreateWindow(id, s.windowHooks(id))
	s.host.ShowWindow()
	s.host.SetDockVisible(true)
	s.syncMenuLocked(true)
}

func (s *DesktopShell) presentVisibleLocked() {
	s.mu.Lock()
	prev := s.presence
	s.presence = PresenceVisible
	s.mu.Unlock()

	s.host.ShowWindow()
	if prev == PresenceHiddenToTray || prev == PresenceLightMode {
		s.host.SetDockVisible(true)
	}
}

func (s *DesktopShell) syncTrayLocked(force bool) {
	s.mu.Lock()
	quitting := s.quitting
	light := s.presence == PresenceLightMode
	s.mu.Unlock()
	if quitting {
		return
	}

	next := TrayState{
		Enabled:    s.state.MinimizeToTrayOnCloseEnabled(),
		LightMode:  light,
		MCPEnabled: s.state.MCPEnabled(),
		Locale:     s.state.Locale(),
	}
	if !force && s.traySynced && s.lastTrayState == next {
		return
	}
	s.host.SyncTray(next, s.trayActions())
	s.lastTrayState = next
	s.traySynced = true
}
