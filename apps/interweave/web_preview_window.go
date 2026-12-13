package main

import (
	"context"
	"errors"
	"log"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/clipboard"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/opener"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	webPreviewWindowName       = "web-preview"
	webPreviewStateEventName   = "web-preview:state"
	webPreviewContextMenuName  = "web-preview-tab"
	webPreviewProgressThrottle = 33 * time.Millisecond
)

var _ nativeService.WebPreviewController = (*webPreviewManager)(nil)

func webPreviewWindowOptionsFor(goos, title string, w, h, minW, minH int, dark bool) application.WebviewWindowOptions {
	isFrameless := goos == "windows" || goos == "linux"
	isWindows := goos == "windows"
	bg := application.NewRGB(252, 252, 253)
	if dark {
		bg = application.NewRGB(23, 23, 26)
	}
	return application.WebviewWindowOptions{
		Name:                 webPreviewWindowName,
		Title:                title,
		URL:                  "/web-preview",
		Width:                w,
		Height:               h,
		MinWidth:             minW,
		MinHeight:            minH,
		Frameless:            isFrameless,
		UseApplicationMenu:   false,
		EnableFileDrop:       false,
		AllowSimpleEventEmit: false,
		DevToolsEnabled:      !isProductionBuild,
		BackgroundColour:     bg,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropNormal,
			TitleBar: application.MacTitleBarHiddenInset,
		},
		Windows: application.WindowsWindow{
			NonClientRegionSupport:     isWindows,
			WebView2CompositionHosting: isWindows && !windowsSnapLayoutsDisabled(),
		},
	}
}

// collectBlockedPreviewOrigins 从本地媒体服务或开发服务器 URL 提取 origin，防止子 WebView 回跳到应用内部服务。
func collectBlockedPreviewOrigins(rawURLs ...string) []string {
	seen := make(map[string]struct{}, len(rawURLs))
	origins := make([]string, 0, len(rawURLs))
	for _, raw := range rawURLs {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		parsed, err := url.Parse(trimmed)
		if err != nil {
			continue
		}
		scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
		if (scheme != "http" && scheme != "https") || strings.TrimSpace(parsed.Host) == "" {
			continue
		}
		origin := scheme + "://" + strings.ToLower(parsed.Host)
		if _, exists := seen[origin]; exists {
			continue
		}
		seen[origin] = struct{}{}
		origins = append(origins, origin)
	}
	return origins
}

// webPreviewManager 编排单实例保活的迷你浏览器 Chrome 窗口、纯 Go 多标签状态机与三端原生子 WebView 宿主。
type webPreviewManager struct {
	app            *atomic.Pointer[application.App]
	windows        *atomic.Pointer[windowSlot]
	storageDir     string
	storageScopeID string
	blockedOrigins []string
	localeProvider func() i18n.Locale
	invokeSync     func(func())
	session        *webbrowser.Session

	mu              sync.Mutex
	win             *application.WebviewWindow
	host            webbrowser.Host
	dark            bool
	destroying      bool
	contextMenuInit bool

	throttleMu    sync.Mutex
	throttleTimer *time.Timer
	lastEmitAt    time.Time
}

func newWebPreviewManager(
	app *atomic.Pointer[application.App],
	windows *atomic.Pointer[windowSlot],
	storageDir string,
	storageScopeID string,
	blockedOrigins []string,
	localeProvider func() i18n.Locale,
) *webPreviewManager {
	return &webPreviewManager{
		app:            app,
		windows:        windows,
		storageDir:     storageDir,
		storageScopeID: storageScopeID,
		blockedOrigins: append([]string(nil), blockedOrigins...),
		localeProvider: localeProvider,
		session:        webbrowser.NewSession(webbrowser.DefaultMaxTabs),
		dark:           true,
	}
}

func (m *webPreviewManager) currentLocale() i18n.Locale {
	if m.localeProvider != nil {
		if loc := m.localeProvider(); loc != "" {
			return loc
		}
	}
	return i18n.ZhCN
}

func (m *webPreviewManager) runSyncUI(fn func()) {
	if m.invokeSync != nil {
		m.invokeSync(fn)
		return
	}
	application.InvokeSync(fn)
}

func (m *webPreviewManager) withHostSync(fn func(host webbrowser.Host)) {
	m.runSyncUI(func() {
		m.mu.Lock()
		h := m.host
		m.mu.Unlock()
		if h != nil {
			fn(h)
		}
	})
}

func (m *webPreviewManager) withWindowAndHostSync(fn func(win *application.WebviewWindow, host webbrowser.Host)) {
	m.runSyncUI(func() {
		m.mu.Lock()
		win := m.win
		h := m.host
		m.mu.Unlock()
		fn(win, h)
	})
}

func (m *webPreviewManager) mainNativeWindow() unsafe.Pointer {
	if controller := m.windows.Load(); controller != nil {
		if mainWin := controller.Window(); mainWin != nil {
			return mainWin.NativeWindow()
		}
	}
	return nil
}

func (m *webPreviewManager) Open(_ context.Context, targetURL, title, resourceID string) error {
	app := m.app.Load()
	if app == nil {
		return errors.New("application is not ready")
	}
	normalizedURL, _, _, err := webbrowser.ValidateExternalURL(targetURL, m.blockedOrigins...)
	if err != nil {
		return err
	}

	action := m.session.Open(normalizedURL, title, resourceID)

	var openErr error
	application.InvokeSync(func() {
		win, host, initErr := m.ensureWindowAndHostLockedUI(app, title)
		if initErr != nil {
			openErr = initErr
			return
		}
		if host == nil {
			openErr = webbrowser.ErrUnsupportedHost
			return
		}

		// 若尚未定位或未 Pin 且切换资源，按当前主窗口几何原子居中。
		if action.ResetAll || !action.Snapshot.Pinned {
			m.syncWindowGeometryUI(win, host)
		}

		_ = host.SetPinned(action.Snapshot.Pinned, m.mainNativeWindow())
		_ = host.SetContentVisible(true)
		if action.ResetAll {
			_ = host.CloseAllTabs()
		}
		if action.EvictedTabID != "" {
			_ = host.CloseTab(action.EvictedTabID)
		}
		if action.CreatedTabID != "" {
			if err := host.CreateTab(action.CreatedTabID, action.InitialURL); err != nil {
				log.Printf("interweave: create web preview tab failed (%s): %v", webbrowser.SanitizeURLForLog(action.InitialURL), err)
			}
		}
		if action.ActivatedTabID != "" {
			_ = host.ActivateTab(action.ActivatedTabID)
		}

		win.SetTitle(title)
		win.Show()
		win.Focus()
	})

	if openErr != nil {
		m.session.HideAndClear()
		return openErr
	}

	m.emitSnapshotImmediate(action.Snapshot)
	return nil
}

func (m *webPreviewManager) ensureWindowAndHostLockedUI(app *application.App, title string) (*application.WebviewWindow, webbrowser.Host, error) {
	m.mu.Lock()
	win := m.win
	host := m.host
	dark := m.dark
	menuInit := m.contextMenuInit
	m.mu.Unlock()

	if !menuInit {
		m.registerTabContextMenu(app)
		m.mu.Lock()
		m.contextMenuInit = true
		m.mu.Unlock()
	}

	if win != nil {
		return win, host, nil
	}

	bounds, hasParent, screen := m.computeParentBoundsUI()
	minW := min(webbrowser.DefaultPreviewMinWidth, bounds.Width)
	minH := min(webbrowser.DefaultPreviewMinHeight, bounds.Height)
	opts := webPreviewWindowOptionsFor(runtime.GOOS, title, bounds.Width, bounds.Height, minW, minH, dark)
	if hasParent {
		opts.InitialPosition = application.WindowXY
		opts.X = bounds.X
		opts.Y = bounds.Y
		opts.Screen = screen
	} else {
		opts.InitialPosition = application.WindowCentered
	}

	win = app.Window.NewWithOptions(opts)
	if win == nil {
		return nil, nil, errors.New("failed to create web preview window")
	}

	// 拦截关闭事件转为隐藏保活，仅在应用退出或进入轻量模式（destroying=true）时真正放行销毁。
	// Wails v3 的 WindowClosing 钩子运行在后台事件协程而非原生 UI 主线程，原生宿主清理必须经 runSyncUI 切回主线程。
	win.RegisterHook(events.Common.WindowClosing, func(ev *application.WindowEvent) {
		m.handleWindowClosing(ev.Cancel)
	})

	nativeHost, hostErr := webbrowser.NewHost(webbrowser.HostConfig{
		PreviewNativeWindow: win.NativeWindow(),
		MainNativeWindow:    m.mainNativeWindow(),
		StorageDir:          m.storageDir,
		StorageScopeID:      m.storageScopeID,
		TopInsetDIP:         webbrowser.DefaultTopInsetDIP,
		DarkAppearance:      dark,
		DevToolsEnabled:     !isProductionBuild,
		BlockedOrigins:      m.blockedOrigins,
		Callbacks:           m.buildHostCallbacks(),
	})
	if hostErr != nil {
		if !errors.Is(hostErr, webbrowser.ErrUnsupportedHost) {
			log.Printf("interweave: web preview native host init failed: %v", hostErr)
		}
		m.mu.Lock()
		m.destroying = true
		m.mu.Unlock()
		win.Close()
		m.mu.Lock()
		m.destroying = false
		m.mu.Unlock()
		return nil, nil, hostErr
	}

	m.mu.Lock()
	m.win = win
	m.host = nativeHost
	m.mu.Unlock()

	return win, nativeHost, nil
}

func (m *webPreviewManager) registerTabContextMenu(app *application.App) {
	locale := m.currentLocale()
	menu := app.ContextMenu.New()
	menu.Add(i18n.T(locale, i18n.KeyWebPreviewMenuCopyLink)).SetAccelerator("CmdOrCtrl+L").OnClick(func(ctx *application.Context) {
		tabID := strings.TrimSpace(ctx.ContextMenuData())
		if tab, ok := m.session.TabByID(tabID); ok && tab.URL != "" {
			_ = clipboard.WriteText(context.Background(), tab.URL)
		}
	})
	menu.Add(i18n.T(locale, i18n.KeyWebPreviewMenuOpenInBrowser)).OnClick(func(ctx *application.Context) {
		tabID := strings.TrimSpace(ctx.ContextMenuData())
		_ = m.OpenTabExternal(context.Background(), tabID)
	})
	menu.AddSeparator()
	menu.Add(i18n.T(locale, i18n.KeyWebPreviewMenuCloseTab)).SetAccelerator("CmdOrCtrl+W").OnClick(func(ctx *application.Context) {
		tabID := strings.TrimSpace(ctx.ContextMenuData())
		_, _ = m.CloseTab(context.Background(), tabID)
	})
	menu.Add(i18n.T(locale, i18n.KeyWebPreviewMenuCloseOtherTabs)).OnClick(func(ctx *application.Context) {
		tabID := strings.TrimSpace(ctx.ContextMenuData())
		_, _ = m.CloseOtherTabs(context.Background(), tabID)
	})
	app.ContextMenu.Add(webPreviewContextMenuName, menu)
}

// RefreshLocale 在应用语言切换后重新注册标签右键菜单，确保原生菜单项与当前语言一致。
func (m *webPreviewManager) RefreshLocale() {
	app := m.app.Load()
	if app == nil {
		return
	}
	m.mu.Lock()
	menuInit := m.contextMenuInit
	m.mu.Unlock()
	if !menuInit {
		return
	}
	m.registerTabContextMenu(app)
}

// EmitSettingsChanged 将设置快照同步推送到已创建的预览窗口，便于前端动态响应语言与外观变更。
func (m *webPreviewManager) EmitSettingsChanged(snapshot settings.Snapshot) {
	m.mu.Lock()
	win := m.win
	m.mu.Unlock()
	if win != nil {
		win.EmitEvent(settings.SettingsChangedEventName, snapshot)
	}
}

func (m *webPreviewManager) computeParentBoundsUI() (webbrowser.Bounds, bool, *application.Screen) {
	var (
		parent webbrowser.Bounds
		screen *application.Screen
	)
	if controller := m.windows.Load(); controller != nil {
		if mainWin := controller.Window(); mainWin != nil {
			parent.Width, parent.Height = mainWin.Size()
			if s, err := mainWin.GetScreen(); err == nil && s != nil {
				screen = s
				parent.X, parent.Y = mainWin.RelativePosition()
			} else {
				parent.X, parent.Y = mainWin.Position()
			}
		}
	}
	target, positioned := webbrowser.ComputeCenteredBounds(
		parent,
		nil,
		webbrowser.DefaultPreviewInset,
		webbrowser.DefaultPreviewMinWidth,
		webbrowser.DefaultPreviewMinHeight,
	)
	return target, positioned, screen
}

func (m *webPreviewManager) syncWindowGeometryUI(win *application.WebviewWindow, host webbrowser.Host) {
	if win == nil {
		return
	}
	if host != nil {
		if applied, err := host.SyncBoundsToParent(
			m.mainNativeWindow(),
			webbrowser.DefaultPreviewInset,
			webbrowser.DefaultPreviewMinWidth,
			webbrowser.DefaultPreviewMinHeight,
		); err == nil && applied {
			return
		}
	}
	target, positioned, screen := m.computeParentBoundsUI()
	win.SetMinSize(min(webbrowser.DefaultPreviewMinWidth, target.Width), min(webbrowser.DefaultPreviewMinHeight, target.Height))
	win.SetSize(target.Width, target.Height)
	if positioned {
		if screen != nil {
			win.SetRelativePosition(target.X, target.Y)
		} else {
			win.SetPosition(target.X, target.Y)
		}
	}
}

func (m *webPreviewManager) buildHostCallbacks() webbrowser.HostCallbacks {
	return webbrowser.HostCallbacks{
		OnNavigationChanged: func(tabID, rawURL string, isSecure, canGoBack, canGoForward bool) {
			if snap, ok := m.session.UpdateTabNavigation(tabID, rawURL, isSecure, canGoBack, canGoForward); ok {
				m.emitSnapshotImmediate(snap)
			}
		},
		OnTitleChanged: func(tabID, title string) {
			if snap, ok := m.session.UpdateTabTitle(tabID, title); ok {
				m.emitSnapshotImmediate(snap)
			}
		},
		OnProgressChanged: func(tabID string, progress float64, loading bool) {
			snap, ok := m.session.UpdateTabProgress(tabID, progress, loading)
			if !ok {
				return
			}
			if !loading {
				m.emitSnapshotImmediate(snap)
			} else {
				m.emitSnapshotThrottled()
			}
		},
		OnLoadError: func(tabID string, tabErr webbrowser.TabError) {
			if snap, ok := m.session.SetTabError(tabID, tabErr); ok {
				m.syncContentVisibilityAsync(snap)
				m.emitSnapshotImmediate(snap)
			}
		},
		OnNewTabRequested: func(_sourceTabID, targetURL string, attachNative func(newTabID string)) {
			// 注意：此回调在原生 UI 线程同步触发，绝不可在内部调用 application.InvokeSync。
			action := m.session.CreatePopupTab(targetURL, "")
			if action.EvictedTabID != "" {
				m.mu.Lock()
				h := m.host
				m.mu.Unlock()
				if h != nil {
					_ = h.CloseTab(action.EvictedTabID)
				}
			}
			attachNative(action.CreatedTabID)
			go m.emitSnapshotImmediate(action.Snapshot)
		},
		OnDownloadBlocked: func(tabID, targetURL, filename string) {
			msg := filename
			if msg == "" {
				msg = webbrowser.ExtractDisplayHost(targetURL)
			}
			snap := m.session.SetNotice(webbrowser.NewNotice(webbrowser.NoticeKindDownloadBlocked, msg, targetURL))
			m.emitSnapshotImmediate(snap)
		},
		OnShortcut: func(action webbrowser.ShortcutAction) {
			m.handleShortcut(action)
		},
	}
}

func (m *webPreviewManager) handleShortcut(action webbrowser.ShortcutAction) {
	ctx := context.Background()
	active, hasActive := m.session.ActiveTab()

	switch action {
	case webbrowser.ShortcutCloseTab:
		if hasActive {
			_, _ = m.CloseTab(ctx, active.ID)
		}
	case webbrowser.ShortcutCloseWindow:
		_ = m.Close(ctx)
	case webbrowser.ShortcutReload:
		if hasActive {
			if active.Status == webbrowser.TabStatusLoading {
				_ = m.Stop(ctx, active.ID)
			} else {
				_ = m.Reload(ctx, active.ID)
			}
		}
	case webbrowser.ShortcutGoBack:
		if hasActive {
			_ = m.GoBack(ctx, active.ID)
		}
	case webbrowser.ShortcutGoForward:
		if hasActive {
			_ = m.GoForward(ctx, active.ID)
		}
	case webbrowser.ShortcutPrevTab:
		if nextID, snap, ok := m.session.SwitchRelativeTab(-1); ok {
			m.activateHostTabAsync(nextID, snap)
		}
	case webbrowser.ShortcutNextTab:
		if nextID, snap, ok := m.session.SwitchRelativeTab(1); ok {
			m.activateHostTabAsync(nextID, snap)
		}
	case webbrowser.ShortcutCopyURL:
		if hasActive && active.URL != "" {
			_ = clipboard.WriteText(ctx, active.URL)
		}
	case webbrowser.ShortcutZoomIn:
		if hasActive {
			m.adjustZoomAsync(active.ID, 1)
		}
	case webbrowser.ShortcutZoomOut:
		if hasActive {
			m.adjustZoomAsync(active.ID, -1)
		}
	case webbrowser.ShortcutZoomReset:
		if hasActive {
			m.adjustZoomAsync(active.ID, 0)
		}
	}
}

func (m *webPreviewManager) activateHostTabAsync(tabID string, snap webbrowser.BrowserSnapshot) {
	application.InvokeAsync(func() {
		m.mu.Lock()
		h := m.host
		m.mu.Unlock()
		if h != nil {
			_ = h.ActivateTab(tabID)
			_ = h.SetContentVisible(activeTabHasVisibleContent(snap))
		}
	})
	m.emitSnapshotImmediate(snap)
}

func (m *webPreviewManager) adjustZoomAsync(tabID string, delta int) {
	application.InvokeAsync(func() {
		m.mu.Lock()
		h := m.host
		m.mu.Unlock()
		if h != nil {
			_ = h.AdjustZoom(tabID, delta)
		}
	})
}

func (m *webPreviewManager) syncContentVisibilityAsync(snap webbrowser.BrowserSnapshot) {
	visible := activeTabHasVisibleContent(snap)
	application.InvokeAsync(func() {
		m.mu.Lock()
		h := m.host
		m.mu.Unlock()
		if h != nil {
			_ = h.SetContentVisible(visible)
		}
	})
}

func activeTabHasVisibleContent(snap webbrowser.BrowserSnapshot) bool {
	if !snap.Visible || len(snap.Tabs) == 0 {
		return false
	}
	for _, tab := range snap.Tabs {
		if tab.ID == snap.ActiveTabID {
			return tab.Status != webbrowser.TabStatusError
		}
	}
	return true
}

func (m *webPreviewManager) emitSnapshotImmediate(snap webbrowser.BrowserSnapshot) {
	m.throttleMu.Lock()
	if m.throttleTimer != nil {
		m.throttleTimer.Stop()
		m.throttleTimer = nil
	}
	m.lastEmitAt = time.Now()
	m.throttleMu.Unlock()

	m.mu.Lock()
	win := m.win
	m.mu.Unlock()
	if win != nil {
		win.EmitEvent(webPreviewStateEventName, snap)
	}
}

func (m *webPreviewManager) emitSnapshotThrottled() {
	m.throttleMu.Lock()
	defer m.throttleMu.Unlock()

	elapsed := time.Since(m.lastEmitAt)
	if elapsed >= webPreviewProgressThrottle {
		m.lastEmitAt = time.Now()
		snap := m.session.Snapshot()
		m.mu.Lock()
		win := m.win
		m.mu.Unlock()
		if win != nil {
			win.EmitEvent(webPreviewStateEventName, snap)
		}
		return
	}
	if m.throttleTimer != nil {
		return
	}
	wait := webPreviewProgressThrottle - elapsed
	m.throttleTimer = time.AfterFunc(wait, func() {
		m.throttleMu.Lock()
		m.throttleTimer = nil
		m.lastEmitAt = time.Now()
		m.throttleMu.Unlock()

		snap := m.session.Snapshot()
		m.mu.Lock()
		win := m.win
		m.mu.Unlock()
		if win != nil {
			win.EmitEvent(webPreviewStateEventName, snap)
		}
	})
}

func (m *webPreviewManager) GetState(_ context.Context) (webbrowser.BrowserSnapshot, error) {
	return m.session.Snapshot(), nil
}

func (m *webPreviewManager) NotifyFocusedResource(ctx context.Context, resourceID string) error {
	if !m.session.ShouldCloseForFocusedResource(resourceID) {
		return nil
	}
	return m.Close(ctx)
}

func (m *webPreviewManager) CloseIfUnpinned(ctx context.Context) error {
	if !m.session.ShouldCloseIfUnpinned() {
		return nil
	}
	return m.Close(ctx)
}

func (m *webPreviewManager) handleWindowClosing(cancel func()) {
	m.mu.Lock()
	destroying := m.destroying
	m.mu.Unlock()

	if destroying {
		return
	}
	if cancel != nil {
		cancel()
	}
	_, snap := m.session.HideAndClear()
	m.withWindowAndHostSync(func(win *application.WebviewWindow, h webbrowser.Host) {
		if h != nil {
			_ = h.CloseAllTabs()
			_ = h.SetPinned(false, m.mainNativeWindow())
		}
		if win != nil {
			win.Hide()
		}
	})
	m.emitSnapshotImmediate(snap)
}

func (m *webPreviewManager) Close(_ context.Context) error {
	_, snap := m.session.HideAndClear()
	m.withWindowAndHostSync(func(win *application.WebviewWindow, h webbrowser.Host) {
		if h != nil {
			_ = h.CloseAllTabs()
			_ = h.SetPinned(false, m.mainNativeWindow())
		}
		if win != nil {
			win.Hide()
		}
	})
	m.emitSnapshotImmediate(snap)
	return nil
}

func (m *webPreviewManager) SetPinned(_ context.Context, pinned bool) (webbrowser.BrowserSnapshot, error) {
	snap := m.session.SetPinned(pinned)
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.SetPinned(pinned, m.mainNativeWindow())
	})
	m.emitSnapshotImmediate(snap)
	return snap, nil
}

func (m *webPreviewManager) ActivateTab(_ context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	snap, ok := m.session.ActivateTab(tabID)
	if !ok {
		return snap, nil
	}
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.ActivateTab(tabID)
		_ = h.SetContentVisible(activeTabHasVisibleContent(snap))
	})
	m.emitSnapshotImmediate(snap)
	return snap, nil
}

func (m *webPreviewManager) CloseTab(_ context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	action := m.session.CloseTab(tabID)
	if !action.Closed {
		return action.Snapshot, nil
	}
	m.withWindowAndHostSync(func(win *application.WebviewWindow, h webbrowser.Host) {
		if h != nil {
			_ = h.CloseTab(tabID)
			if action.ShouldHideWindow {
				_ = h.SetPinned(false, m.mainNativeWindow())
			} else if action.NewActiveTabID != "" {
				_ = h.ActivateTab(action.NewActiveTabID)
				_ = h.SetContentVisible(activeTabHasVisibleContent(action.Snapshot))
			}
		}
		if action.ShouldHideWindow && win != nil {
			win.Hide()
		}
	})
	m.emitSnapshotImmediate(action.Snapshot)
	return action.Snapshot, nil
}

func (m *webPreviewManager) CloseOtherTabs(_ context.Context, tabID string) (webbrowser.BrowserSnapshot, error) {
	closedIDs, snap, ok := m.session.CloseOtherTabs(tabID)
	if !ok {
		return snap, nil
	}
	m.withHostSync(func(h webbrowser.Host) {
		for _, id := range closedIDs {
			_ = h.CloseTab(id)
		}
		_ = h.ActivateTab(tabID)
		_ = h.SetContentVisible(activeTabHasVisibleContent(snap))
	})
	m.emitSnapshotImmediate(snap)
	return snap, nil
}

func (m *webPreviewManager) GoBack(_ context.Context, tabID string) error {
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.GoBack(tabID)
	})
	return nil
}

func (m *webPreviewManager) GoForward(_ context.Context, tabID string) error {
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.GoForward(tabID)
	})
	return nil
}

func (m *webPreviewManager) Reload(_ context.Context, tabID string) error {
	if snap, ok := m.session.ClearTabError(tabID); ok {
		m.emitSnapshotImmediate(snap)
	}
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.SetContentVisible(true)
		_ = h.Reload(tabID)
	})
	return nil
}

func (m *webPreviewManager) Stop(_ context.Context, tabID string) error {
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.Stop(tabID)
	})
	return nil
}

func (m *webPreviewManager) RetryTab(_ context.Context, tabID string) error {
	tab, ok := m.session.TabByID(tabID)
	if !ok {
		return nil
	}
	targetURL := tab.URL
	if tab.Error != nil && tab.Error.FailedURL != "" {
		targetURL = tab.Error.FailedURL
	}
	if snap, updated := m.session.ClearTabError(tabID); updated {
		m.emitSnapshotImmediate(snap)
	}
	m.withHostSync(func(h webbrowser.Host) {
		_ = h.SetContentVisible(true)
		if targetURL != "" {
			_ = h.Navigate(tabID, targetURL)
		} else {
			_ = h.Reload(tabID)
		}
	})
	return nil
}

func (m *webPreviewManager) OpenTabExternal(ctx context.Context, tabID string) error {
	var targetURL string
	if tab, ok := m.session.TabByID(tabID); ok {
		targetURL = tab.URL
	} else if active, ok := m.session.ActiveTab(); ok {
		targetURL = active.URL
	}
	if strings.TrimSpace(targetURL) == "" {
		return nil
	}
	return opener.OpenExternal(ctx, targetURL)
}

func (m *webPreviewManager) DismissNotice(_ context.Context) (webbrowser.BrowserSnapshot, error) {
	snap := m.session.ClearNotice()
	m.emitSnapshotImmediate(snap)
	return snap, nil
}

func (m *webPreviewManager) SetTheme(_ context.Context, dark bool) error {
	m.mu.Lock()
	m.dark = dark
	h := m.host
	m.mu.Unlock()

	if h != nil {
		application.InvokeAsync(func() {
			_ = h.SetDarkAppearance(dark)
		})
	}
	return nil
}

func (m *webPreviewManager) WindowAction(ctx context.Context, action webbrowser.WindowAction) error {
	switch action {
	case webbrowser.WindowActionMinimize:
		m.withWindowAndHostSync(func(win *application.WebviewWindow, _ webbrowser.Host) {
			if win != nil {
				win.Minimise()
			}
		})
	case webbrowser.WindowActionToggleMaximize:
		m.withWindowAndHostSync(func(win *application.WebviewWindow, _ webbrowser.Host) {
			if win != nil {
				win.ToggleMaximise()
			}
		})
	case webbrowser.WindowActionClose:
		return m.Close(ctx)
	}
	return nil
}

// Destroy 在应用进入托盘轻量模式（Light Mode）或退出时彻底销毁预览窗口与原生宿主。
func (m *webPreviewManager) Destroy() {
	m.throttleMu.Lock()
	if m.throttleTimer != nil {
		m.throttleTimer.Stop()
		m.throttleTimer = nil
	}
	m.throttleMu.Unlock()

	m.session.HideAndClear()

	m.mu.Lock()
	win := m.win
	h := m.host
	if win == nil && h == nil {
		m.mu.Unlock()
		return
	}
	m.destroying = true
	m.win = nil
	m.host = nil
	m.mu.Unlock()

	application.InvokeSync(func() {
		if h != nil {
			_ = h.Destroy()
		}
		if win != nil {
			win.Close()
		}
	})

	m.mu.Lock()
	m.destroying = false
	m.mu.Unlock()
}
