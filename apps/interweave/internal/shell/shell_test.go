// cspell:ignore maximised minimised unfullscreen unmaximised

package shell

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"

	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
)

type fakeDesktopHost struct {
	mu            sync.Mutex
	width         int
	height        int
	fullscreen    bool
	maximised     bool
	unfullscreen  int
	unmaximised   int
	createdIDs    []uint64
	destroyedIDs  []uint64
	detachedIDs   []uint64
	activeWinID   uint64
	windowHooks   map[uint64]WindowHooks
	shown         int
	hidden        int
	dockVisible   []bool
	trayStates    []TrayState
	lastTrayActs  TrayActions
	quits         int
	reloaded      int
	toggledMax    int
	aboutShown    int
	minimised     int
	closedWin     int
	emittedCmds   []menucontract.Command
	files         [][]string
	urls          [][]string
	openedURLs    []string
	installed     []MenuState
	lastMenuSink  func(menucontract.Command)
	snapshotCalls []MenuState
	onInstall     func(state MenuState)
	onDestroyHook func(windowID uint64, hooks WindowHooks)
	onCloseWindow func(windowID uint64, hooks WindowHooks)
}

func (f *fakeDesktopHost) Size() (int, int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.width, f.height
}

func (f *fakeDesktopHost) SetSize(width, height int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.width = width
	f.height = height
}

func (f *fakeDesktopHost) IsFullscreen() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.fullscreen
}

func (f *fakeDesktopHost) UnFullscreen() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.fullscreen = false
	f.unfullscreen++
}

func (f *fakeDesktopHost) IsMaximised() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.maximised
}

func (f *fakeDesktopHost) UnMaximise() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.maximised = false
	f.unmaximised++
}

func (f *fakeDesktopHost) CreateWindow(windowID uint64, hooks WindowHooks) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.windowHooks == nil {
		f.windowHooks = make(map[uint64]WindowHooks)
	}
	f.windowHooks[windowID] = hooks
	f.createdIDs = append(f.createdIDs, windowID)
	f.activeWinID = windowID
}

func (f *fakeDesktopHost) ShowWindow() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.shown++
}

func (f *fakeDesktopHost) HideWindow() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.hidden++
}

func (f *fakeDesktopHost) DestroyWindow(windowID uint64) {
	f.mu.Lock()
	if windowID == 0 || f.activeWinID != windowID {
		f.mu.Unlock()
		return
	}
	f.activeWinID = 0
	f.destroyedIDs = append(f.destroyedIDs, windowID)
	hooks := f.windowHooks[windowID]
	cb := f.onDestroyHook
	f.mu.Unlock()
	if cb != nil {
		cb(windowID, hooks)
	}
}

func (f *fakeDesktopHost) DetachWindow(windowID uint64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if windowID == 0 || f.activeWinID != windowID {
		return
	}
	f.activeWinID = 0
	f.detachedIDs = append(f.detachedIDs, windowID)
}

func (f *fakeDesktopHost) SetDockVisible(visible bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.dockVisible = append(f.dockVisible, visible)
}

func (f *fakeDesktopHost) SyncTray(state TrayState, actions TrayActions) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.trayStates = append(f.trayStates, state)
	f.lastTrayActs = actions
}

func (f *fakeDesktopHost) QuitApp() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.quits++
}

func (f *fakeDesktopHost) ReloadWindow() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.reloaded++
}

func (f *fakeDesktopHost) ToggleMaximise() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.toggledMax++
}

func (f *fakeDesktopHost) ShowAbout() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.aboutShown++
}

func (f *fakeDesktopHost) MinimiseWindow() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.minimised++
}

func (f *fakeDesktopHost) CloseWindow() {
	f.mu.Lock()
	f.closedWin++
	winID := f.activeWinID
	hooks := f.windowHooks[winID]
	cb := f.onCloseWindow
	f.mu.Unlock()
	if cb != nil {
		cb(winID, hooks)
	}
}

func (f *fakeDesktopHost) EmitMenuCommand(command menucontract.Command) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.emittedCmds = append(f.emittedCmds, command)
}

func (f *fakeDesktopHost) EmitFiles(paths []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.files = append(f.files, paths)
}

func (f *fakeDesktopHost) EmitURLs(urls []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.urls = append(f.urls, urls)
}

func (f *fakeDesktopHost) OpenExternal(_ context.Context, targetURL string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.openedURLs = append(f.openedURLs, targetURL)
	return nil
}

func (f *fakeDesktopHost) InstallMenu(state MenuState, sink func(menucontract.Command)) {
	f.mu.Lock()
	cb := f.onInstall
	f.installed = append(f.installed, state)
	f.lastMenuSink = sink
	f.mu.Unlock()
	if cb != nil {
		cb(state)
	}
}

func (f *fakeDesktopHost) SnapshotMenu(state MenuState) []menucontract.MenuItem {
	f.mu.Lock()
	f.snapshotCalls = append(f.snapshotCalls, state)
	f.mu.Unlock()
	items := []menucontract.MenuItem{{Label: state.Locale}}
	for _, cmd := range state.DisabledCommands {
		items = append(items, menucontract.MenuItem{Command: cmd, Disabled: true})
	}
	return items
}

func (f *fakeDesktopHost) installedSnapshots() []MenuState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]MenuState(nil), f.installed...)
}

func (f *fakeDesktopHost) traySnapshots() []TrayState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]TrayState(nil), f.trayStates...)
}

type fakeStateSource struct {
	mu             sync.Mutex
	minimizeToTray bool
	mcpEnabled     bool
	locale         string
	zoom           int
	zoomInCalls    int
	zoomOutCalls   int
	zoomResetCalls int
}

func (s *fakeStateSource) MinimizeToTrayOnCloseEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.minimizeToTray
}

func (s *fakeStateSource) MCPEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.mcpEnabled
}

func (s *fakeStateSource) Locale() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locale == "" {
		return "zh-CN"
	}
	return s.locale
}

func (s *fakeStateSource) Zoom() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.zoom == 0 {
		return 100
	}
	return s.zoom
}

func (s *fakeStateSource) ZoomIn(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.zoomInCalls++
	return nil
}

func (s *fakeStateSource) ZoomOut(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.zoomOutCalls++
	return nil
}

func (s *fakeStateSource) ZoomReset(context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.zoomResetCalls++
	return nil
}

func TestMenuStateDeduplicationAndLocaleChanges(t *testing.T) {
	host := &fakeDesktopHost{width: 1280, height: 800}
	state := &fakeStateSource{
		minimizeToTray: false,
		locale:         "zh-CN",
		zoom:           110,
	}
	sh := NewDesktopShell(host, state, Config{
		MinSize:      WindowSize{Width: 400, Height: 600},
		FallbackSize: WindowSize{Width: 1280, Height: 800},
		WebsiteURL:   "https://example.com",
		ReleasesURL:  "https://example.com/releases",
	})

	// Init 前上报的禁用集合必须被保留，并由 Init 一次性安装，不提前触发 InstallMenu。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateForward, menucontract.CommandNavigateBack, ""})
	if got := len(host.installedSnapshots()); got != 0 {
		t.Fatalf("expected no menu install before Init, got %d", got)
	}

	sh.Init()
	snaps := host.installedSnapshots()
	if len(snaps) != 1 {
		t.Fatalf("expected 1 menu install after Init, got %d", len(snaps))
	}
	wantDisabled := []menucontract.Command{menucontract.CommandNavigateBack, menucontract.CommandNavigateForward}
	if !reflect.DeepEqual(snaps[0].DisabledCommands, wantDisabled) || snaps[0].Locale != "zh-CN" {
		t.Fatalf("unexpected initial MenuState: %+v", snaps[0])
	}

	// 1. 仅改变非菜单设置（minimizeToTray）不得重建菜单。
	state.mu.Lock()
	state.minimizeToTray = true
	state.mu.Unlock()
	sh.SyncSettings()
	if got := len(host.installedSnapshots()); got != 1 {
		t.Fatalf("expected SyncSettings to skip menu rebuild when only non-menu settings changed, got %d", got)
	}

	// 2. 相同禁用集合以不同顺序或含重复项上报时，规范化后不得触发重建。
	sh.ReportDisabledCommands([]menucontract.Command{
		menucontract.CommandNavigateBack,
		menucontract.CommandNavigateForward,
		menucontract.CommandNavigateBack,
	})
	if got := len(host.installedSnapshots()); got != 1 {
		t.Fatalf("expected reordered/duplicate disabled commands to skip rebuild, got %d", got)
	}

	// 3. DisabledCommands 变化必须触发重建。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateBack})
	if got := len(host.installedSnapshots()); got != 2 {
		t.Fatalf("expected rebuild when DisabledCommands changes, got %d", got)
	}

	// 4. 清空禁用集合后切换语言，SyncSettings 必须识别 Locale 变化并重装菜单（含空切片场景）。
	sh.ReportDisabledCommands(nil)
	if got := len(host.installedSnapshots()); got != 3 {
		t.Fatalf("expected rebuild when clearing DisabledCommands, got %d", got)
	}
	state.mu.Lock()
	state.locale = "en"
	state.mu.Unlock()
	sh.SyncSettings()
	snaps = host.installedSnapshots()
	if len(snaps) != 4 {
		t.Fatalf("expected SyncSettings to reinstall menu on locale change, got %d", len(snaps))
	}
	if snaps[3].Locale != "en" || len(snaps[3].DisabledCommands) != 0 {
		t.Fatalf("expected empty disabled + en locale, got %+v", snaps[3])
	}

	// 再次调用 SyncSettings 无变化时去重跳过。
	sh.SyncSettings()
	if got := len(host.installedSnapshots()); got != 4 {
		t.Fatalf("expected SyncSettings dedup when locale unchanged, got %d", got)
	}
}

func TestReportDisabledCommandsCoalescesPendingMainDispatch(t *testing.T) {
	var pending []func()
	host := &fakeDesktopHost{}
	state := &fakeStateSource{locale: "zh-CN", zoom: 110}
	sh := NewDesktopShell(host, state, Config{
		WebsiteURL: "https://example.com",
		DispatchMain: func(fn func()) {
			pending = append(pending, fn)
		},
	})
	sh.Init()

	// 连续两次不同上报在主队列未消费前只投递一次同步闭包，消费后落地最新状态。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandFocusSearch})
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateBack})
	if len(pending) != 1 {
		t.Fatalf("expected coalesced single main dispatch, got %d", len(pending))
	}

	pending[0]()
	snaps := host.installedSnapshots()
	if len(snaps) != 2 {
		t.Fatalf("expected 2 total installs (init + coalesced), got %d", len(snaps))
	}
	want := NormalizeMenuState([]menucontract.Command{menucontract.CommandNavigateBack}, "zh-CN")
	if !snaps[1].Equal(want) {
		t.Fatalf("expected latest state %+v, got %+v", want, snaps[1])
	}
}

// 并发 S1 -> S2 状态变更时，opMu 串行锁回读最新快照并串行物化，
// 最终安装在宿主上的菜单必须等于最新状态 S2，绝不发生 S2 -> S1 乱序回退或漏装。
func TestSyncMenuConcurrentUpdatesNeverOverwriteNewerStateWithStale(t *testing.T) {
	firstEntered := make(chan struct{})
	releaseFirst := make(chan struct{})
	var enteredOnce sync.Once

	host := &fakeDesktopHost{
		onInstall: func(state MenuState) {
			if len(state.DisabledCommands) == 1 && state.DisabledCommands[0] == menucontract.CommandFocusSearch {
				enteredOnce.Do(func() {
					close(firstEntered)
					<-releaseFirst
				})
			}
		},
	}
	state := &fakeStateSource{locale: "zh-CN", zoom: 110}
	var wg sync.WaitGroup
	sh := NewDesktopShell(host, state, Config{
		WebsiteURL: "https://example.com",
		DispatchMain: func(fn func()) {
			wg.Add(1)
			go func() {
				defer wg.Done()
				fn()
			}()
		},
	})
	sh.Init()

	// 触发 S1 安装并阻塞在 host.InstallMenu。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandFocusSearch})
	<-firstEntered

	// 在 S1 安装阻塞期间，推进为 S2 并并发触发多次上报与 MenuSnapshot 读取。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateBack})
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = sh.MenuSnapshot()
			sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateBack})
		}()
	}

	close(releaseFirst)
	wg.Wait()

	snaps := host.installedSnapshots()
	if len(snaps) < 3 {
		t.Fatalf("expected at least 3 installs (init, S1, S2), got %d", len(snaps))
	}
	last := snaps[len(snaps)-1]
	wantFinal := NormalizeMenuState([]menucontract.Command{menucontract.CommandNavigateBack}, "zh-CN")
	if !last.Equal(wantFinal) {
		t.Fatalf("expected final installed menu state %+v, got %+v", wantFinal, last)
	}
}

func TestInvokeMenuItemHandlesRolesDisabledGuardAndCloseWindowWithoutDeadlock(t *testing.T) {
	var mainDispatches int
	host := &fakeDesktopHost{width: 1280, height: 800}
	state := &fakeStateSource{minimizeToTray: true, locale: "en"}
	sh := NewDesktopShell(host, state, Config{
		DispatchMain: func(fn func()) {
			mainDispatches++
			fn()
		},
	})
	// 模拟 window.Close() 同步触发 WindowClosing 钩子回调 HandleWindowClosing：不得发生 opMu 重入死锁。
	host.onCloseWindow = func(_ uint64, hooks WindowHooks) {
		if hooks.OnClosing != nil {
			hooks.OnClosing(func() {})
		}
	}
	sh.Init()

	// 1. 业务命令禁用拦截（即使同时附带合法 role 也不得穿透）。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateBack})
	sh.InvokeMenuItem(menucontract.CommandNavigateBack, menucontract.RoleQuit)
	if len(host.emittedCmds) != 0 || host.quits != 0 {
		t.Fatalf("expected disabled command to block without role fallthrough: cmds=%v quits=%d", host.emittedCmds, host.quits)
	}

	// 2. 原生菜单 sink 也共用禁用拦截。
	host.mu.Lock()
	sink := host.lastMenuSink
	host.mu.Unlock()
	sink(menucontract.CommandNavigateBack)
	if len(host.emittedCmds) != 0 {
		t.Fatalf("expected native menu sink to honour disabled set, got %v", host.emittedCmds)
	}

	// 3. 启用命令走 HandleMenuCommand，不经 DispatchMain。
	beforeDispatch := mainDispatches
	sh.InvokeMenuItem(menucontract.CommandOpenSettings, "")
	if mainDispatches != beforeDispatch {
		t.Fatalf("expected command execution off main queue, dispatches went %d -> %d", beforeDispatch, mainDispatches)
	}
	if !reflect.DeepEqual(host.emittedCmds, []menucontract.Command{menucontract.CommandOpenSettings}) {
		t.Fatalf("expected open-settings emitted, got %v", host.emittedCmds)
	}

	// 4. 未知/空 role 早退，不向主队列投递无效闭包。
	beforeDispatch = mainDispatches
	sh.InvokeMenuItem("", "")
	sh.InvokeMenuItem("", "unknown-role")
	if mainDispatches != beforeDispatch {
		t.Fatalf("expected unknown/empty role to skip DispatchMain, dispatches went %d -> %d", beforeDispatch, mainDispatches)
	}

	// 5. RoleAbout 与 RoleMinimise 走 DispatchMain 并调用对应宿主原语。
	sh.InvokeMenuItem("", menucontract.RoleAbout)
	sh.InvokeMenuItem("", menucontract.RoleMinimise)
	if host.aboutShown != 1 || host.minimised != 1 {
		t.Fatalf("expected about=1 minimised=1, got about=%d minimised=%d", host.aboutShown, host.minimised)
	}

	// 6. RoleCloseWindow 同步触发 HandleWindowClosing（最小化到托盘）零死锁，进入 HiddenToTray 后再次连击应被拦截。
	sh.InvokeMenuItem("", menucontract.RoleCloseWindow)
	if sh.Presence() != PresenceHiddenToTray || host.closedWin != 1 || host.hidden != 1 {
		t.Fatalf("expected HiddenToTray after CloseWindow, got presence=%v closed=%d hidden=%d", sh.Presence(), host.closedWin, host.hidden)
	}
	sh.InvokeMenuItem("", menucontract.RoleCloseWindow)
	if host.closedWin != 1 {
		t.Fatalf("expected second CloseWindow while hidden to be ignored, got closed=%d", host.closedWin)
	}

	// 7. RoleQuit 走 DispatchMain -> Quit() 进入严格吸收态，后续角色调用全部拦截。
	sh.InvokeMenuItem("", menucontract.RoleQuit)
	if host.quits != 1 {
		t.Fatalf("expected quits=1, got %d", host.quits)
	}
	beforeDispatch = mainDispatches
	sh.InvokeMenuItem("", menucontract.RoleAbout)
	sh.InvokeMenuItem("", menucontract.RoleQuit)
	sh.InvokeMenuItem(menucontract.CommandOpenSettings, "")
	if mainDispatches != beforeDispatch || host.aboutShown != 1 || host.quits != 1 || len(host.emittedCmds) != 1 {
		t.Fatalf("expected post-quit InvokeMenuItem to be absorbed cleanly")
	}
}

func TestMenuSnapshotCarriesNormalizedDisabledAndLocale(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{locale: "en", zoom: 110}
	sh := NewDesktopShell(host, state, Config{WebsiteURL: "https://example.com"})
	sh.Init()
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandNavigateForward, menucontract.CommandNavigateBack})

	items := sh.MenuSnapshot()
	if len(items) != 3 || items[0].Label != "en" || items[1].Command != menucontract.CommandNavigateBack || items[2].Command != menucontract.CommandNavigateForward {
		t.Fatalf("unexpected MenuSnapshot result: %#v", items)
	}
}

func TestDesktopShellWindowClosingMinimizeToTray(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()
	winID := sh.CurrentWindowID()

	cancelled := false
	if !sh.HandleWindowClosing(winID, func() { cancelled = true }) {
		t.Fatal("expected HandleWindowClosing to intercept when minimizeToTray is enabled")
	}
	if !cancelled || host.hidden != 1 || host.quits != 0 || sh.Presence() != PresenceHiddenToTray {
		t.Fatalf("expected cancel=true hidden=1 quits=0 presence=HiddenToTray, got cancel=%v hidden=%d quits=%d presence=%v", cancelled, host.hidden, host.quits, sh.Presence())
	}
	if !reflect.DeepEqual(host.dockVisible, []bool{false}) {
		t.Fatalf("expected Dock hidden on minimize to tray, got %v", host.dockVisible)
	}

	// 恢复可见后再次关闭且已关闭托盘开关：放行关闭并触发退出。
	sh.PresentWindow()
	if sh.Presence() != PresenceVisible || host.shown != 1 {
		t.Fatalf("expected visible & shown=1, got presence=%v shown=%d", sh.Presence(), host.shown)
	}
	if !reflect.DeepEqual(host.dockVisible, []bool{false, true}) {
		t.Fatalf("expected Dock restored on PresentWindow, got %v", host.dockVisible)
	}

	state.minimizeToTray = false
	cancelled = false
	if sh.HandleWindowClosing(winID, func() { cancelled = true }) {
		t.Fatal("expected HandleWindowClosing to allow exit when minimizeToTray is disabled")
	}
	if cancelled || host.hidden != 1 || host.quits != 1 || sh.CurrentWindowID() != 0 {
		t.Fatalf("expected cancel=false hidden=1 quits=1 currentID=0, got cancel=%v hidden=%d quits=%d id=%d", cancelled, host.hidden, host.quits, sh.CurrentWindowID())
	}
	if !reflect.DeepEqual(host.detachedIDs, []uint64{winID}) {
		t.Fatalf("expected window %d detached on exit, got %v", winID, host.detachedIDs)
	}
}

func TestLightModeRoundTripAndStaleWindowEventIsolation(t *testing.T) {
	var staleClosingCancelled bool
	host := &fakeDesktopHost{}
	// 模拟 Wails 在 DestroyWindow 时同步触发旧窗口的 WindowClosing 回调：必须零死锁且不取消、不退出。
	host.onDestroyHook = func(_ uint64, hooks WindowHooks) {
		if hooks.OnClosing != nil {
			hooks.OnClosing(func() { staleClosingCancelled = true })
		}
	}
	state := &fakeStateSource{minimizeToTray: true, mcpEnabled: true, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()
	// Init 仅安装一次菜单，且幂等。
	sh.Init()
	if !reflect.DeepEqual(host.createdIDs, []uint64{1}) {
		t.Fatalf("expected Init to create window 1 once, got %v", host.createdIDs)
	}
	if got := len(host.installedSnapshots()); got != 1 {
		t.Fatalf("expected Init to install menu once, got %d", got)
	}

	// 进入轻量模式：同步触发的旧窗口关闭不得死锁、不得取消、不得退出。
	if !sh.EnterLightMode() {
		t.Fatal("expected EnterLightMode to succeed")
	}
	if staleClosingCancelled || host.quits != 0 || host.hidden != 0 {
		t.Fatalf("stale window close must pass through cleanly: cancelled=%v quits=%d hidden=%d", staleClosingCancelled, host.quits, host.hidden)
	}
	if sh.Presence() != PresenceLightMode || sh.CurrentWindowID() != 0 {
		t.Fatalf("expected PresenceLightMode & id=0, got presence=%v id=%d", sh.Presence(), sh.CurrentWindowID())
	}
	if !reflect.DeepEqual(host.destroyedIDs, []uint64{1}) {
		t.Fatalf("expected window 1 destroyed, got %v", host.destroyedIDs)
	}
	if !reflect.DeepEqual(host.dockVisible, []bool{false}) {
		t.Fatalf("expected Dock hidden in light mode, got %v", host.dockVisible)
	}
	// 重复进入保持幂等。
	if sh.EnterLightMode() {
		t.Fatal("expected repeated EnterLightMode to be idempotent false")
	}

	// 退出轻量模式：重建窗口 2，恢复 Dock，重装菜单，更新托盘。
	if !sh.LeaveLightMode() {
		t.Fatal("expected LeaveLightMode to return true")
	}
	if sh.Presence() != PresenceVisible || sh.CurrentWindowID() != 2 {
		t.Fatalf("expected PresenceVisible & id=2, got presence=%v id=%d", sh.Presence(), sh.CurrentWindowID())
	}
	if !reflect.DeepEqual(host.createdIDs, []uint64{1, 2}) {
		t.Fatalf("expected window 2 created, got %v", host.createdIDs)
	}
	if got := len(host.installedSnapshots()); got != 2 {
		t.Fatalf("expected menu reinstalled on window recreation, got %d installs", got)
	}

	// 旧窗口 1 延迟到达的 MarkRuntimeReady 必须被忽略，不能提前冲刷缓冲事件。
	sh.DeliverOpenedItems([]string{"/tmp/after-recreate.png"}, nil)
	sh.MarkRuntimeReady(1)
	if len(host.files) != 0 {
		t.Fatalf("stale MarkRuntimeReady(1) must not flush drops, got %v", host.files)
	}

	// 新窗口 2 就绪后才冲刷缓冲。
	sh.MarkRuntimeReady(2)
	if !reflect.DeepEqual(host.files, [][]string{{"/tmp/after-recreate.png"}}) {
		t.Fatalf("expected buffered drop flushed on window 2 ready, got %v", host.files)
	}
}

func TestAntiOrphanGuardsAndRecovery(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: false, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()

	// 未开启最小化到托盘时，拒绝进入轻量模式。
	if sh.EnterLightMode() {
		t.Fatal("expected EnterLightMode refused when minimizeToTray is disabled")
	}
	if sh.Presence() != PresenceVisible || len(host.destroyedIDs) != 0 {
		t.Fatalf("window must stay visible when light mode refused: presence=%v destroyed=%v", sh.Presence(), host.destroyedIDs)
	}

	// ToggleLightMode 被拒时返回 false，且强制同步托盘（纠偏 OS 翻转的 Checkbox）。
	beforeTray := len(host.traySnapshots())
	if sh.ToggleLightMode() {
		t.Fatal("expected ToggleLightMode to return false when refused")
	}
	if len(host.traySnapshots()) != beforeTray+1 {
		t.Fatalf("expected ToggleLightMode to force SyncTray even when refused, before=%d after=%d", beforeTray, len(host.traySnapshots()))
	}

	// 开启托盘开关后进入轻量模式，再关掉托盘开关 → SyncSettings 必须自动反孤儿重建窗口并销毁托盘。
	state.mu.Lock()
	state.minimizeToTray = true
	state.mu.Unlock()
	sh.SyncSettings()
	if !sh.EnterLightMode() {
		t.Fatal("expected EnterLightMode to succeed when minimizeToTray enabled")
	}

	state.mu.Lock()
	state.minimizeToTray = false
	state.mu.Unlock()
	sh.SyncSettings()
	if sh.Presence() != PresenceVisible || sh.CurrentWindowID() != 2 {
		t.Fatalf("expected anti-orphan recovery from light mode, got presence=%v id=%d", sh.Presence(), sh.CurrentWindowID())
	}
	lastTray := host.traySnapshots()[len(host.traySnapshots())-1]
	if lastTray.Enabled || lastTray.LightMode {
		t.Fatalf("expected tray disabled & lightMode=false after recovery, got %+v", lastTray)
	}

	// 再次开启托盘开关 → 关闭窗口进入 HiddenToTray → 关掉托盘开关 → SyncSettings 必须显窗并显示 Dock。
	state.mu.Lock()
	state.minimizeToTray = true
	state.mu.Unlock()
	sh.SyncSettings()
	if !sh.HandleWindowClosing(2, func() {}) || sh.Presence() != PresenceHiddenToTray {
		t.Fatalf("expected HiddenToTray, got presence=%v", sh.Presence())
	}

	shownBefore := host.shown
	state.mu.Lock()
	state.minimizeToTray = false
	state.mu.Unlock()
	sh.SyncSettings()
	if sh.Presence() != PresenceVisible || host.shown != shownBefore+1 {
		t.Fatalf("expected anti-orphan recovery from HiddenToTray, got presence=%v shown=%d", sh.Presence(), host.shown)
	}
	if !host.dockVisible[len(host.dockVisible)-1] {
		t.Fatalf("expected Dock visible after HiddenToTray recovery, got %v", host.dockVisible)
	}
}

func TestDeliverOpenedItemsWakesLightModeAndHiddenToTray(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()
	sh.MarkRuntimeReady(1)

	// 1. HiddenToTray（已就绪）：立即派发并恢复可见与 Dock。
	sh.HandleWindowClosing(1, func() {})
	sh.DeliverOpenedItems([]string{"/tmp/a.png", " /tmp/a.png "}, []string{"https://example.com"})
	if sh.Presence() != PresenceVisible {
		t.Fatalf("expected PresenceVisible after drop in HiddenToTray, got %v", sh.Presence())
	}
	if !reflect.DeepEqual(host.files, [][]string{{"/tmp/a.png"}}) {
		t.Fatalf("expected deduped immediate file emit, got %v", host.files)
	}
	if !reflect.DeepEqual(host.urls, [][]string{{"https://example.com"}}) {
		t.Fatalf("expected immediate url emit, got %v", host.urls)
	}

	// 2. LightMode：自动重建窗口并缓冲，待新窗口 MarkRuntimeReady(2) 后冲刷。
	if !sh.EnterLightMode() {
		t.Fatal("expected EnterLightMode")
	}
	sh.DeliverOpenedItems([]string{"/tmp/b.png"}, nil)
	if sh.Presence() != PresenceVisible || sh.CurrentWindowID() != 2 {
		t.Fatalf("expected window 2 recreated on drop in light mode, got presence=%v id=%d", sh.Presence(), sh.CurrentWindowID())
	}
	if len(host.files) != 1 {
		t.Fatalf("expected drop buffered until window 2 ready, got %v", host.files)
	}
	sh.MarkRuntimeReady(2)
	if !reflect.DeepEqual(host.files, [][]string{{"/tmp/a.png"}, {"/tmp/b.png"}}) {
		t.Fatalf("expected drop flushed after window 2 ready, got %v", host.files)
	}
}

func TestQuitIsStrictAbsorbingState(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()

	sh.Quit()
	if host.quits != 1 || sh.CurrentWindowID() != 0 {
		t.Fatalf("expected quits=1 & id=0, got quits=%d id=%d", host.quits, sh.CurrentWindowID())
	}

	trayBefore := len(host.traySnapshots())
	createdBefore := len(host.createdIDs)
	shownBefore := host.shown
	menuBefore := len(host.installedSnapshots())

	// 退出排空期内所有后续操作必须幂等空转。
	sh.Quit()
	sh.PresentWindow()
	sh.EnterLightMode()
	sh.LeaveLightMode()
	sh.ToggleLightMode()
	sh.SyncSettings()
	sh.SyncTrayForce()
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandFocusSearch})
	sh.InvokeMenuItem(menucontract.CommandOpenSettings, "")
	sh.InvokeMenuItem("", menucontract.RoleAbout)
	sh.DeliverOpenedItems([]string{"/tmp/late.png"}, nil)
	sh.MarkRuntimeReady(1)
	sh.HandleWindowClosing(1, func() {})

	if host.quits != 1 || len(host.traySnapshots()) != trayBefore || len(host.createdIDs) != createdBefore || host.shown != shownBefore || len(host.installedSnapshots()) != menuBefore {
		t.Fatalf("quitting must be strict absorbing state: quits=%d tray=%d created=%d shown=%d menu=%d",
			host.quits, len(host.traySnapshots()), len(host.createdIDs), host.shown, len(host.installedSnapshots()))
	}
}

func TestSyncTrayDeduplicationAndForceRefresh(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true, mcpEnabled: false, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()

	if len(host.traySnapshots()) != 1 {
		t.Fatalf("expected 1 initial tray sync, got %d", len(host.traySnapshots()))
	}
	// 无变化时去重跳过。
	sh.SyncSettings()
	if len(host.traySnapshots()) != 1 {
		t.Fatalf("expected SyncSettings dedup, got %d", len(host.traySnapshots()))
	}
	// SyncTrayForce 绕过去重（用于 ToggleMCP 落盘失败后纠偏 Checkbox）。
	sh.SyncTrayForce()
	if len(host.traySnapshots()) != 2 {
		t.Fatalf("expected SyncTrayForce to bypass dedup, got %d", len(host.traySnapshots()))
	}
	// Locale 与 MCPEnabled 变化触发刷新（同时触发菜单语种重建）。
	state.mu.Lock()
	state.mcpEnabled = true
	state.locale = "en"
	state.mu.Unlock()
	sh.SyncSettings()
	snaps := host.traySnapshots()
	if len(snaps) != 3 {
		t.Fatalf("expected tray sync on state change, got %d", len(snaps))
	}
	want := TrayState{Enabled: true, LightMode: false, MCPEnabled: true, Locale: "en"}
	if snaps[2] != want {
		t.Fatalf("expected %+v, got %+v", want, snaps[2])
	}
	menuSnaps := host.installedSnapshots()
	if len(menuSnaps) != 2 || menuSnaps[1].Locale != "en" {
		t.Fatalf("expected menu reinstalled with en locale, got %+v", menuSnaps)
	}
}

func TestConcurrentLifecycleAndMenuOperationsPreserveInvariants(t *testing.T) {
	host := &fakeDesktopHost{}
	host.onDestroyHook = func(_ uint64, hooks WindowHooks) {
		if hooks.OnClosing != nil {
			hooks.OnClosing(func() {})
		}
	}
	state := &fakeStateSource{minimizeToTray: true, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{})
	sh.Init()

	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				switch (idx + j) % 8 {
				case 0:
					sh.ToggleLightMode()
				case 1:
					sh.PresentWindow()
				case 2:
					sh.SyncSettings()
				case 3:
					sh.SyncTrayForce()
				case 4:
					sh.MarkRuntimeReady(sh.CurrentWindowID())
				case 5:
					sh.DeliverOpenedItems([]string{"/tmp/race.png"}, nil)
				case 6:
					sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandFocusSearch})
				case 7:
					_ = sh.MenuSnapshot()
				}
			}
		}(i)
	}
	wg.Wait()

	// 最终宿主活跃窗口 ID 必须与 DesktopShell.CurrentWindowID 严格一致。
	host.mu.Lock()
	activeID := host.activeWinID
	host.mu.Unlock()
	if got := sh.CurrentWindowID(); got != activeID {
		t.Fatalf("state/host split detected: shell currentWindowID=%d, host activeWinID=%d", got, activeID)
	}
}

func TestDesktopShellMenuCommandDispatch(t *testing.T) {
	host := &fakeDesktopHost{width: 1280, height: 800}
	state := &fakeStateSource{}
	sh := NewDesktopShell(host, state, Config{
		MinSize:      WindowSize{Width: 400, Height: 600},
		FallbackSize: WindowSize{Width: 1280, Height: 800},
		ReleasesURL:  "https://example.com/releases",
	})

	sh.HandleMenuCommand(menucontract.CommandReloadWindow)
	sh.HandleMenuCommand(menucontract.CommandMaximiseWindow)
	sh.HandleMenuCommand(menucontract.CommandToggleWindowMode)
	sh.HandleMenuCommand(menucontract.CommandZoomIn)
	sh.HandleMenuCommand(menucontract.CommandZoomOut)
	sh.HandleMenuCommand(menucontract.CommandZoomReset)
	sh.HandleMenuCommand(menucontract.CommandCheckForUpdates)
	sh.HandleMenuCommand(menucontract.CommandNavigateBack)

	if host.reloaded != 1 || host.toggledMax != 1 {
		t.Fatalf("unexpected window action counts: reload=%d max=%d", host.reloaded, host.toggledMax)
	}
	if host.width != 400 || host.height != 600 {
		t.Fatalf("expected ToggleWindowMode to shrink to 400x600, got %dx%d", host.width, host.height)
	}
	if state.zoomInCalls != 1 || state.zoomOutCalls != 1 || state.zoomResetCalls != 1 {
		t.Fatalf("unexpected zoom calls: in=%d out=%d reset=%d", state.zoomInCalls, state.zoomOutCalls, state.zoomResetCalls)
	}
	if !reflect.DeepEqual(host.openedURLs, []string{"https://example.com/releases"}) {
		t.Fatalf("expected releases URL opened, got %v", host.openedURLs)
	}
	if !reflect.DeepEqual(host.emittedCmds, []menucontract.Command{menucontract.CommandNavigateBack}) {
		t.Fatalf("expected frontend command forwarded, got %v", host.emittedCmds)
	}

	checked := 0
	shWithUpdater := NewDesktopShell(host, state, Config{
		MinSize:         WindowSize{Width: 400, Height: 600},
		FallbackSize:    WindowSize{Width: 1280, Height: 800},
		ReleasesURL:     "https://example.com/releases",
		CheckForUpdates: func() { checked++ },
	})
	shWithUpdater.HandleMenuCommand(menucontract.CommandCheckForUpdates)
	if checked != 1 {
		t.Fatalf("expected CheckForUpdates callback called once, got %d", checked)
	}
}

func TestWindowModeTogglerBehavior(t *testing.T) {
	t.Run("round trip", func(t *testing.T) {
		win := &fakeDesktopHost{width: 1280, height: 800}
		toggler := NewWindowModeToggler(WindowSize{400, 600}, WindowSize{1280, 800})
		toggler.Toggle(win)
		if win.width != 400 || win.height != 600 {
			t.Fatalf("expected 400x600, got %dx%d", win.width, win.height)
		}
		toggler.Toggle(win)
		if win.width != 1280 || win.height != 800 {
			t.Fatalf("expected 1280x800, got %dx%d", win.width, win.height)
		}
	})

	t.Run("already at min size uses fallback", func(t *testing.T) {
		win := &fakeDesktopHost{width: 400, height: 600}
		toggler := NewWindowModeToggler(WindowSize{400, 600}, WindowSize{1280, 800})
		toggler.Toggle(win)
		if win.width != 1280 || win.height != 800 {
			t.Fatalf("expected 1280x800, got %dx%d", win.width, win.height)
		}
		toggler.Toggle(win)
		if win.width != 400 || win.height != 600 {
			t.Fatalf("expected 400x600, got %dx%d", win.width, win.height)
		}
	})

	t.Run("manual resize re-enters min mode", func(t *testing.T) {
		win := &fakeDesktopHost{width: 1280, height: 800}
		toggler := NewWindowModeToggler(WindowSize{400, 600}, WindowSize{1280, 800})
		toggler.Toggle(win)
		win.width, win.height = 960, 720
		toggler.Toggle(win)
		if win.width != 400 || win.height != 600 {
			t.Fatalf("expected 400x600, got %dx%d", win.width, win.height)
		}
		toggler.Toggle(win)
		if win.width != 960 || win.height != 720 {
			t.Fatalf("expected 960x720, got %dx%d", win.width, win.height)
		}
	})

	t.Run("exits fullscreen and maximised", func(t *testing.T) {
		win := &fakeDesktopHost{width: 1440, height: 900, fullscreen: true, maximised: true}
		toggler := NewWindowModeToggler(WindowSize{400, 600}, WindowSize{1280, 800})
		toggler.Toggle(win)
		if win.unfullscreen != 1 || win.unmaximised != 1 || win.width != 400 || win.height != 600 {
			t.Fatalf("unexpected state: unfullscreen=%d unmaximised=%d size=%dx%d", win.unfullscreen, win.unmaximised, win.width, win.height)
		}
		toggler.Toggle(win)
		if win.width != 1440 || win.height != 900 {
			t.Fatalf("expected 1440x900, got %dx%d", win.width, win.height)
		}
	})

	t.Run("handles nil window", func(t *testing.T) {
		NewWindowModeToggler(WindowSize{400, 600}, WindowSize{1280, 800}).Toggle(nil)
	})
}

func TestParseOpenedPathsAndDeliverOpenedItemsBuffersUntilReady(t *testing.T) {
	dir := t.TempDir()
	webloc := filepath.Join(dir, "example.webloc")
	if err := os.WriteFile(webloc, []byte(`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
	<key>URL</key>
	<string>https://example.com/article</string>
</dict>
</plist>`), 0o644); err != nil {
		t.Fatal(err)
	}
	urlShortcut := filepath.Join(dir, "site.url")
	if err := os.WriteFile(urlShortcut, []byte("[InternetShortcut]\r\nURL=https://example.org/docs\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	host := &fakeDesktopHost{}
	sh := NewDesktopShell(host, &fakeStateSource{}, Config{})
	sh.Init()

	files1, urls1 := ParseOpenedPaths([]string{"/tmp/photo.png", webloc, "/tmp/photo.png", " "})
	sh.DeliverOpenedItems(files1, urls1)
	if u, ok := NormalizeHTTPURL("https://example.org/docs"); ok {
		sh.DeliverOpenedItems(nil, []string{u})
	}
	files2, urls2 := ParseOpenedPaths([]string{urlShortcut})
	sh.DeliverOpenedItems(files2, urls2)
	if u, ok := NormalizeHTTPURL("javascript:alert(1)"); ok {
		sh.DeliverOpenedItems(nil, []string{u})
	}

	if len(host.files) != 0 || len(host.urls) != 0 || host.shown != 0 {
		t.Fatalf("expected events to buffer until ready, got files=%v urls=%v shown=%d", host.files, host.urls, host.shown)
	}

	sh.MarkRuntimeReady(1)

	wantFiles := [][]string{{"/tmp/photo.png"}}
	wantURLs := [][]string{{"https://example.com/article", "https://example.org/docs"}}
	if !reflect.DeepEqual(host.files, wantFiles) {
		t.Fatalf("expected files %v, got %v", wantFiles, host.files)
	}
	if !reflect.DeepEqual(host.urls, wantURLs) {
		t.Fatalf("expected urls %v, got %v", wantURLs, host.urls)
	}
	if host.shown != 1 {
		t.Fatalf("expected window shown once on flush, got %d", host.shown)
	}

	sh.DeliverOpenedItems([]string{"/tmp/video.mp4"}, nil)
	if len(host.files) != 2 || host.shown != 2 {
		t.Fatalf("expected immediate dispatch after ready, got files=%v shown=%d", host.files, host.shown)
	}
}

func TestDesktopShellInitStartsInLightModeWhenAutostartAndTrayEnabled(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{
		MinSize:          WindowSize{Width: 400, Height: 600},
		FallbackSize:     WindowSize{Width: 1280, Height: 800},
		StartInLightMode: true,
	})

	sh.Init()

	if sh.Presence() != PresenceLightMode {
		t.Fatalf("expected PresenceLightMode, got %v", sh.Presence())
	}
	if sh.CurrentWindowID() != 0 {
		t.Fatalf("expected no active window, got %d", sh.CurrentWindowID())
	}
	if len(host.createdIDs) != 0 {
		t.Fatalf("expected zero created windows, got %v", host.createdIDs)
	}
	if len(host.dockVisible) == 0 || host.dockVisible[len(host.dockVisible)-1] != false {
		t.Fatalf("expected dock hidden on light-mode startup, got %v", host.dockVisible)
	}
	if len(host.trayStates) == 0 {
		t.Fatal("expected tray synced on light-mode startup")
	}
	lastTray := host.trayStates[len(host.trayStates)-1]
	if !lastTray.Enabled || !lastTray.LightMode {
		t.Fatalf("expected tray enabled + lightMode=true, got %+v", lastTray)
	}

	// 从托盘或二次拉起恢复主界面时，应按需创建首个主窗口并恢复 Dock。
	sh.PresentWindow()
	if sh.Presence() != PresenceVisible {
		t.Fatalf("expected PresenceVisible after PresentWindow, got %v", sh.Presence())
	}
	if len(host.createdIDs) != 1 {
		t.Fatalf("expected 1 created window after PresentWindow, got %v", host.createdIDs)
	}
	if host.dockVisible[len(host.dockVisible)-1] != true {
		t.Fatalf("expected dock restored after PresentWindow, got %v", host.dockVisible)
	}
}

func TestDesktopShellInitUsesStartInLightModeResolver(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: true, locale: "zh-CN"}
	lightRequested := false
	sh := NewDesktopShell(host, state, Config{
		MinSize:            WindowSize{Width: 400, Height: 600},
		FallbackSize:       WindowSize{Width: 1280, Height: 800},
		StartInLightMode:   false,
		StartInLightModeFn: func() bool { return lightRequested },
	})

	// 延迟判定场景：构造时 false，Init 前才由启动事件解析为 true。
	lightRequested = true
	sh.Init()
	if sh.Presence() != PresenceLightMode || len(host.createdIDs) != 0 {
		t.Fatalf("expected resolver-driven light mode without window, got presence=%v created=%v", sh.Presence(), host.createdIDs)
	}
}

func TestDesktopShellInitOpensWindowWhenAutostartWithoutTray(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{minimizeToTray: false, locale: "zh-CN"}
	sh := NewDesktopShell(host, state, Config{
		MinSize:          WindowSize{Width: 400, Height: 600},
		FallbackSize:     WindowSize{Width: 1280, Height: 800},
		StartInLightMode: true,
	})

	sh.Init()

	if sh.Presence() != PresenceVisible {
		t.Fatalf("expected PresenceVisible when tray is disabled, got %v", sh.Presence())
	}
	if len(host.createdIDs) != 1 {
		t.Fatalf("expected 1 created window, got %v", host.createdIDs)
	}
}

func TestDesktopShellHandleMenuCommandOpensOfficialWebsite(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{locale: "zh-CN"}
	const wantURL = "https://greypan.com/mono/official-website/interweave"
	sh := NewDesktopShell(host, state, Config{
		MinSize:      WindowSize{Width: 400, Height: 600},
		FallbackSize: WindowSize{Width: 1280, Height: 800},
		WebsiteURL:   wantURL,
	})
	sh.Init()

	sh.InvokeMenuItem(menucontract.CommandOpenWebsite, "")

	if len(host.openedURLs) != 1 || host.openedURLs[0] != wantURL {
		t.Fatalf("expected OpenExternal(%q), got %v", wantURL, host.openedURLs)
	}
	if len(host.emittedCmds) != 0 {
		t.Fatalf("expected CommandOpenWebsite to be handled in Go without emitting to frontend, got %v", host.emittedCmds)
	}
}

func TestMenuGoSideDisabledCommandsAndSyncMenu(t *testing.T) {
	host := &fakeDesktopHost{}
	state := &fakeStateSource{locale: "zh-CN", zoom: 100}
	checkDisabled := false
	var checkMu sync.Mutex

	sh := NewDesktopShell(host, state, Config{
		WebsiteURL: "",
		ZoomBounds: func() (int, int, int) { return 100, 120, 100 }, // Windows bounds
		IsCheckForUpdatesDisabled: func() bool {
			checkMu.Lock()
			defer checkMu.Unlock()
			return checkDisabled
		},
	})
	sh.Init()

	// 初始：zoom=100(min & default)、websiteURL 为空 → zoom-out/zoom-reset/open-website 禁用。
	snaps := host.installedSnapshots()
	last := snaps[len(snaps)-1]
	wantInit := NormalizeMenuState([]menucontract.Command{
		menucontract.CommandZoomOut,
		menucontract.CommandZoomReset,
		menucontract.CommandOpenWebsite,
	}, "zh-CN")
	if !last.Equal(wantInit) {
		t.Fatalf("unexpected initial Go-side disabled commands: got=%v want=%v", last.DisabledCommands, wantInit.DisabledCommands)
	}

	// InvokeMenuItem 拦截 Go 侧禁用命令，不透传到 state/host。
	sh.InvokeMenuItem(menucontract.CommandZoomOut, "")
	sh.InvokeMenuItem(menucontract.CommandZoomReset, "")
	sh.InvokeMenuItem(menucontract.CommandOpenWebsite, "")
	if state.zoomOutCalls != 0 || state.zoomResetCalls != 0 || len(host.openedURLs) != 0 {
		t.Fatalf("expected Go-side disabled commands blocked: out=%d reset=%d urls=%v", state.zoomOutCalls, state.zoomResetCalls, host.openedURLs)
	}

	// 更新 zoom=120(max) 且 checkDisabled=true，通过 SyncMenu 刷新并合并前端禁用项。
	sh.ReportDisabledCommands([]menucontract.Command{menucontract.CommandFocusSearch})
	state.mu.Lock()
	state.zoom = 120
	state.mu.Unlock()
	checkMu.Lock()
	checkDisabled = true
	checkMu.Unlock()
	sh.SyncMenu()

	snaps = host.installedSnapshots()
	last = snaps[len(snaps)-1]
	wantMerged := NormalizeMenuState([]menucontract.Command{
		menucontract.CommandFocusSearch,
		menucontract.CommandZoomIn,
		menucontract.CommandCheckForUpdates,
		menucontract.CommandOpenWebsite,
	}, "zh-CN")
	if !last.Equal(wantMerged) {
		t.Fatalf("unexpected merged disabled commands: got=%v want=%v", last.DisabledCommands, wantMerged.DisabledCommands)
	}
}
