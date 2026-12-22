// cspell:ignore maximised unfullscreen unmaximised

package main

import (
	"context"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
	nativeMenu "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/menu"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/internal/shell"
)

// wailsDesktopHost 是 internal/shell.DesktopHost 在 Wails 宿主的纯无状态适配器：
// 只做窗口生命周期、托盘/Dock 与顶部菜单物化转发，不包含存在态与业务编排。
// 线程契约：
//   - WindowLifecycleHost / TrayHost / MenuHost.InstallMenu / ShowAbout / MinimiseWindow / CloseWindow
//     均假定在启动主协程或 Wails main queue 调用（不在内部同步阻塞等待主队列）；
//   - MenuHost.SnapshotMenu 是无 UI 副作用、不触碰 Wails app/window 的并发安全纯只读构建。
type wailsDesktopHost struct {
	app         *application.App
	windows     *windowSlot
	tray        *wailsTrayAdapter
	osService   *nativeService.OSService
	webPreviews *webPreviewManager
	// quit 由宿主注入，退出前先排空 Dock 调用；缺省时保持直接退出。
	quit func()
	// presence 只在 macOS 上异步切换 Dock 可见性（通过 serialDispatcher 避开主线程 dispatch_sync 死锁）。
	presence *platformDockPresence
}

var _ shell.DesktopHost = (*wailsDesktopHost)(nil)

func (h *wailsDesktopHost) currentWindow() *application.WebviewWindow {
	if h.windows == nil {
		return nil
	}
	return h.windows.Window()
}

func (h *wailsDesktopHost) Size() (int, int) {
	if window := h.currentWindow(); window != nil {
		return window.Size()
	}
	return 0, 0
}

func (h *wailsDesktopHost) SetSize(w, ht int) {
	if window := h.currentWindow(); window != nil {
		window.SetSize(w, ht)
	}
}

func (h *wailsDesktopHost) IsFullscreen() bool {
	if window := h.currentWindow(); window != nil {
		return window.IsFullscreen()
	}
	return false
}

func (h *wailsDesktopHost) UnFullscreen() {
	if window := h.currentWindow(); window != nil {
		window.UnFullscreen()
	}
}

func (h *wailsDesktopHost) IsMaximised() bool {
	if window := h.currentWindow(); window != nil {
		return window.IsMaximised()
	}
	return false
}

func (h *wailsDesktopHost) UnMaximise() {
	if window := h.currentWindow(); window != nil {
		window.UnMaximise()
	}
}

func (h *wailsDesktopHost) CreateWindow(windowID uint64, hooks shell.WindowHooks) {
	if h.windows != nil {
		h.windows.Create(windowID, hooks)
	}
}

func (h *wailsDesktopHost) ShowWindow() {
	if h.windows != nil {
		h.windows.Show()
	}
}

func (h *wailsDesktopHost) HideWindow() {
	if h.webPreviews != nil {
		h.webPreviews.DestroyOnUI()
	}
	if h.windows != nil {
		h.windows.Hide()
	}
}

func (h *wailsDesktopHost) DestroyWindow(windowID uint64) {
	if h.webPreviews != nil {
		h.webPreviews.DestroyOnUI()
	}
	if h.windows != nil {
		h.windows.Destroy(windowID)
	}
}

func (h *wailsDesktopHost) DetachWindow(windowID uint64) {
	if h.windows != nil {
		h.windows.Detach(windowID)
	}
}

func (h *wailsDesktopHost) SetDockVisible(visible bool) {
	if h.presence == nil {
		return
	}
	if visible {
		h.presence.show()
		return
	}
	h.presence.hide()
}

func (h *wailsDesktopHost) SyncTray(state shell.TrayState, actions shell.TrayActions) {
	if h.tray != nil {
		h.tray.Sync(state, actions)
	}
}

func (h *wailsDesktopHost) QuitApp() {
	if h.quit != nil {
		h.quit()
		return
	}
	go h.app.Quit()
}

func (h *wailsDesktopHost) ReloadWindow() {
	if window := h.currentWindow(); window != nil {
		window.Reload()
	}
}

func (h *wailsDesktopHost) ToggleMaximise() {
	if window := h.currentWindow(); window != nil {
		window.ToggleMaximise()
	}
}

func (h *wailsDesktopHost) ShowAbout() {
	if h.app != nil {
		h.app.Menu.ShowAbout()
	}
}

func (h *wailsDesktopHost) MinimiseWindow() {
	if window := h.currentWindow(); window != nil {
		window.Minimise()
	}
}

func (h *wailsDesktopHost) CloseWindow() {
	if window := h.currentWindow(); window != nil {
		window.Close()
	}
}

func (h *wailsDesktopHost) EmitMenuCommand(command menucontract.Command) {
	if window := h.currentWindow(); window != nil {
		window.EmitEvent(menucontract.CommandEventName, menucontract.MenuCommand{
			Command: command,
			Payload: map[string]string{},
		})
	}
}

func (h *wailsDesktopHost) EmitFiles(paths []string) {
	if window := h.currentWindow(); window != nil {
		window.EmitEvent(libraryService.FileDropEventName, paths)
	}
}

func (h *wailsDesktopHost) EmitURLs(urls []string) {
	if window := h.currentWindow(); window != nil {
		window.EmitEvent(libraryService.URLDropEventName, urls)
	}
}

func (h *wailsDesktopHost) OpenExternal(ctx context.Context, targetURL string) error {
	return h.osService.OpenExternal(ctx, targetURL)
}

func toNativeMenuState(state shell.MenuState) nativeMenu.State {
	locale := i18n.Locale(state.Locale)
	if locale == "" {
		locale = i18n.ZhCN
	}
	return nativeMenu.State{
		Disabled: state.IsDisabled,
		Locale:   locale,
	}
}

// SnapshotMenu 纯只读构建当前平台的顶部菜单快照，不触碰 Wails 窗口或主队列，天然并发安全。
func (h *wailsDesktopHost) SnapshotMenu(state shell.MenuState) []menucontract.MenuItem {
	return nativeMenu.Snapshot(toNativeMenuState(state), runtime.GOOS)
}

// InstallMenu 整体重建菜单并同步到当前平台呈现面：
// - Windows 使用 Frameless 一体化顶栏，不挂 Win32 菜单条，改向前端推送最新菜单快照；
// - macOS / Linux 挂原生应用菜单（macOS 上 window.SetMenu 是 no-op，app.Menu.Set 才是生效点）。
func (h *wailsDesktopHost) InstallMenu(state shell.MenuState, sink func(menucontract.Command)) {
	nativeState := toNativeMenuState(state)
	window := h.currentWindow()
	if runtime.GOOS == "windows" {
		if window != nil {
			window.EmitEvent(menucontract.TreeChangedEventName, nativeMenu.Snapshot(nativeState, runtime.GOOS))
		}
		return
	}
	tree := nativeMenu.Build(nativeState, sink)
	h.app.Menu.Set(tree.Menu)
	if window != nil {
		window.SetMenu(tree.Menu)
	}
}

// wailsShellState 把 settings.Service 适配成纯 Go 的 shell.StateSource。
type wailsShellState struct {
	settings *settings.Service
}

var _ shell.StateSource = (*wailsShellState)(nil)

func (s *wailsShellState) MinimizeToTrayOnCloseEnabled() bool {
	return s.settings.MinimizeToTrayOnCloseEnabled()
}

func (s *wailsShellState) MCPEnabled() bool {
	return s.settings.CurrentSettings().MCPEnabled
}

func (s *wailsShellState) Locale() string {
	return string(s.settings.ResolvedLocale())
}

func (s *wailsShellState) Zoom() int {
	return s.settings.CurrentSettings().Zoom
}

func (s *wailsShellState) ZoomIn(ctx context.Context) error {
	_, err := s.settings.ZoomIn(ctx)
	return err
}

func (s *wailsShellState) ZoomOut(ctx context.Context) error {
	_, err := s.settings.ZoomOut(ctx)
	return err
}

func (s *wailsShellState) ZoomReset(ctx context.Context) error {
	_, err := s.settings.ZoomReset(ctx)
	return err
}
