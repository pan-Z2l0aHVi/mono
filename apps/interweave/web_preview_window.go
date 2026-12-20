// cspell:ignore minimised

package main

import (
	"context"
	"errors"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	webPreviewWindowName          = "web-preview"
	webPreviewInset               = 40
	webPreviewMinWidth            = 360
	webPreviewMinHeight           = 320
	webPreviewDefaultWidth        = 960
	webPreviewDefaultHeight       = 680
	webPreviewIdleTTL             = 15 * time.Minute
	webPreviewBlankURL            = "about:blank"
	webPreviewClearBeforeUnloadJS = "window.onbeforeunload = null"
)

var _ nativeService.WebPreviewController = (*webPreviewManager)(nil)

type previewTimer interface {
	Stop() bool
}

type previewWindow interface {
	Show()
	Hide()
	UnMinimise()
	IsMinimised() bool
	IsFullscreen() bool
	Focus()
	SetTitle(title string)
	SetURL(targetURL string)
	SetSize(width, height int)
	SetMinSize(minWidth, minHeight int)
	SetPosition(x, y int)
	SetRelativePosition(x, y int)
	Center()
	GetScreen() (*application.Screen, error)
	ExecJS(js string)
	Close()
	RegisterHook(eventType events.WindowEventType, callback func(event *application.WindowEvent))
	OnWindowEvent(eventType events.WindowEventType, callback func(event *application.WindowEvent))
}

type wailsPreviewWindow struct {
	win *application.WebviewWindow
}

func (w wailsPreviewWindow) Show()                                   { w.win.Show() }
func (w wailsPreviewWindow) Hide()                                   { w.win.Hide() }
func (w wailsPreviewWindow) UnMinimise()                             { w.win.UnMinimise() }
func (w wailsPreviewWindow) IsMinimised() bool                       { return w.win.IsMinimised() }
func (w wailsPreviewWindow) IsFullscreen() bool                      { return w.win.IsFullscreen() }
func (w wailsPreviewWindow) Focus()                                  { w.win.Focus() }
func (w wailsPreviewWindow) SetTitle(title string)                   { w.win.SetTitle(title) }
func (w wailsPreviewWindow) SetURL(targetURL string)                 { w.win.SetURL(targetURL) }
func (w wailsPreviewWindow) SetSize(width, height int)               { w.win.SetSize(width, height) }
func (w wailsPreviewWindow) SetMinSize(minW, minH int)               { w.win.SetMinSize(minW, minH) }
func (w wailsPreviewWindow) SetPosition(x, y int)                    { w.win.SetPosition(x, y) }
func (w wailsPreviewWindow) SetRelativePosition(x, y int)            { w.win.SetRelativePosition(x, y) }
func (w wailsPreviewWindow) Center()                                 { w.win.Center() }
func (w wailsPreviewWindow) GetScreen() (*application.Screen, error) { return w.win.GetScreen() }
func (w wailsPreviewWindow) ExecJS(js string)                        { w.win.ExecJS(js) }
func (w wailsPreviewWindow) Close()                                  { w.win.Close() }
func (w wailsPreviewWindow) RegisterHook(eventType events.WindowEventType, callback func(event *application.WindowEvent)) {
	w.win.RegisterHook(eventType, callback)
}
func (w wailsPreviewWindow) OnWindowEvent(eventType events.WindowEventType, callback func(event *application.WindowEvent)) {
	w.win.OnWindowEvent(eventType, callback)
}

type webPreviewBounds struct {
	x          int
	y          int
	width      int
	height     int
	positioned bool
}

type parentBounds struct {
	x      int
	y      int
	width  int
	height int
	screen *application.Screen
}

// computeWebPreviewBounds 按当前主窗口位置与尺寸计算网页预览窗口首次打开的矩形：
// 常规尺寸下四周各向内缩进 40px（居中覆盖在主窗口内）；主窗口过小时按最小尺寸保底且不超出主窗口自身尺寸。
func computeWebPreviewBounds(parentX, parentY, parentW, parentH int) webPreviewBounds {
	if parentW <= 0 || parentH <= 0 {
		return webPreviewBounds{
			width:  webPreviewDefaultWidth,
			height: webPreviewDefaultHeight,
		}
	}
	w := clampPreviewEdge(parentW, webPreviewMinWidth)
	h := clampPreviewEdge(parentH, webPreviewMinHeight)
	return webPreviewBounds{
		x:          parentX + (parentW-w)/2,
		y:          parentY + (parentH-h)/2,
		width:      w,
		height:     h,
		positioned: true,
	}
}

func clampPreviewEdge(parentEdge, minEdge int) int {
	insetEdge := parentEdge - 2*webPreviewInset
	if insetEdge >= minEdge {
		return insetEdge
	}
	if parentEdge < minEdge {
		return parentEdge
	}
	return minEdge
}

// formatWebPreviewTitle 根据加载状态与当前语言格式化原生窗口标题栏文案。
func formatWebPreviewTitle(baseTitle string, loading bool, locale i18n.Locale) string {
	trimmed := strings.TrimSpace(baseTitle)
	if !loading {
		return trimmed
	}
	return i18n.TData(locale, i18n.KeyWebPreviewLoadingTitle, i18n.Data{
		"Title": trimmed,
	})
}

func webPreviewWindowOptions(
	targetURL string,
	title string,
	bounds webPreviewBounds,
	screen *application.Screen,
	goos string,
) application.WebviewWindowOptions {
	opts := application.WebviewWindowOptions{
		Name:      webPreviewWindowName,
		Title:     title,
		URL:       targetURL,
		Width:     bounds.width,
		Height:    bounds.height,
		MinWidth:  min(webPreviewMinWidth, bounds.width),
		MinHeight: min(webPreviewMinHeight, bounds.height),
		// 仅 macOS 初始隐藏再由 openOnUI 显式 Show()：规避 Wails v3.1.0 macOS 在 run() 中值拷贝
		// options.Hidden 并于每次 WebViewDidFinishNavigation（含软隐藏后的 about:blank）
		// 自动调用 Show() 导致白屏窗口复活；同时保留 Linux 原生 show()+applyScreenPlacement()。
		Hidden:               goos == "darwin",
		Frameless:            false,
		UseApplicationMenu:   false,
		EnableFileDrop:       false,
		AllowSimpleEventEmit: false,
		DevToolsEnabled:      !isProductionBuild,
	}
	if bounds.positioned {
		opts.InitialPosition = application.WindowXY
		opts.X = bounds.x
		opts.Y = bounds.y
		opts.Screen = screen
	} else {
		opts.InitialPosition = application.WindowCentered
	}
	return opts
}

// webPreviewManager 复用单个原生 Wails WebviewWindow 直接加载外部网页：
// 首次打开按需懒创建；切走或点击关闭按钮时隐藏并导航至 about:blank，空闲 15 分钟后自动销毁；
// 轻量模式、主窗口隐藏到托盘及应用退出路径立即销毁且不嵌套 InvokeSync。
type webPreviewManager struct {
	app            *atomic.Pointer[application.App]
	windows        *atomic.Pointer[windowSlot]
	localeProvider func() i18n.Locale

	// 以下为包内可注入接缝，默认桥接 Wails 运行时与标准库时钟，供零 GUI 单测覆盖完整状态机。
	invokeSync         func(func())
	invokeAsync        func(func())
	createWindow       func(opts application.WebviewWindowOptions) (previewWindow, error)
	resolveParentFn    func(globalOnly bool) (parentBounds, bool)
	focusMainIfVisible func()
	idleTTL            time.Duration
	afterFunc          func(d time.Duration, fn func()) previewTimer
	goos               string

	mu           sync.Mutex
	current      previewWindow
	currentURL   string
	baseTitle    string
	loading      bool
	hidden       bool
	shuttingDown bool
	idleToken    uint64
	openGen      uint64
	idleTimer    previewTimer
}

func newWebPreviewManager(
	app *atomic.Pointer[application.App],
	windows *atomic.Pointer[windowSlot],
	localeProvider func() i18n.Locale,
) *webPreviewManager {
	return &webPreviewManager{
		app:            app,
		windows:        windows,
		localeProvider: localeProvider,
		idleTTL:        webPreviewIdleTTL,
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

func (m *webPreviewManager) platformOS() string {
	if m.goos != "" {
		return m.goos
	}
	return runtime.GOOS
}

func (m *webPreviewManager) isReady() bool {
	if m.createWindow != nil {
		return true
	}
	return m.app != nil && m.app.Load() != nil
}

func (m *webPreviewManager) runSync(fn func()) {
	if m.invokeSync != nil {
		m.invokeSync(fn)
		return
	}
	application.InvokeSync(fn)
}

func (m *webPreviewManager) runAsync(fn func()) {
	if m.invokeAsync != nil {
		m.invokeAsync(fn)
		return
	}
	application.InvokeAsync(fn)
}

func (m *webPreviewManager) effectiveIdleTTL() time.Duration {
	if m.idleTTL > 0 {
		return m.idleTTL
	}
	return webPreviewIdleTTL
}

func (m *webPreviewManager) scheduleAfter(d time.Duration, fn func()) previewTimer {
	if m.afterFunc != nil {
		return m.afterFunc(d, fn)
	}
	return time.AfterFunc(d, fn)
}

func (m *webPreviewManager) stopIdleTimerLocked() {
	if m.idleTimer != nil {
		m.idleTimer.Stop()
		m.idleTimer = nil
	}
}

func (m *webPreviewManager) detachCurrentLocked() previewWindow {
	m.stopIdleTimerLocked()
	m.idleToken++
	win := m.current
	m.current = nil
	m.currentURL = ""
	m.baseTitle = ""
	m.loading = false
	m.hidden = false
	return win
}

func (m *webPreviewManager) newWindow(opts application.WebviewWindowOptions) (previewWindow, error) {
	if m.createWindow != nil {
		return m.createWindow(opts)
	}
	app := m.app.Load()
	if app == nil {
		return nil, errors.New("application is not ready")
	}
	win := app.Window.NewWithOptions(opts)
	if win == nil {
		return nil, errors.New("failed to create web preview window")
	}
	return wailsPreviewWindow{win: win}, nil
}

func (m *webPreviewManager) mainWindow() *application.WebviewWindow {
	if m.windows == nil {
		return nil
	}
	controller := m.windows.Load()
	if controller == nil {
		return nil
	}
	return controller.Window()
}

func (m *webPreviewManager) resolveParentBounds(globalOnly bool) (parentBounds, bool) {
	if m.resolveParentFn != nil {
		return m.resolveParentFn(globalOnly)
	}
	mainWin := m.mainWindow()
	if mainWin == nil {
		return parentBounds{}, false
	}
	if globalOnly {
		if !mainWin.IsVisible() || mainWin.IsMinimised() {
			return parentBounds{}, false
		}
		w, h := mainWin.Size()
		if w <= 0 || h <= 0 {
			return parentBounds{}, false
		}
		x, y := mainWin.Position()
		return parentBounds{x: x, y: y, width: w, height: h}, true
	}
	w, h := mainWin.Size()
	var (
		x, y   int
		screen *application.Screen
	)
	if s, err := mainWin.GetScreen(); err == nil && s != nil {
		screen = s
		x, y = mainWin.RelativePosition()
	} else {
		x, y = mainWin.Position()
	}
	return parentBounds{x: x, y: y, width: w, height: h, screen: screen}, w > 0 && h > 0
}

func (m *webPreviewManager) focusMainWindow() {
	if m.focusMainIfVisible != nil {
		m.focusMainIfVisible()
		return
	}
	mainWin := m.mainWindow()
	if mainWin != nil && mainWin.IsVisible() && !mainWin.IsMinimised() {
		mainWin.Focus()
	}
}

func (m *webPreviewManager) setLoadingState(win previewWindow, loading bool) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current != win || m.hidden || m.baseTitle == "" {
		return "", false
	}
	if m.loading == loading {
		return "", false
	}
	m.loading = loading
	return formatWebPreviewTitle(m.baseTitle, loading, m.currentLocale()), true
}

// prepareReuseDecisionLocked 在窗口已存在且持有 m.mu 时决定是仅聚焦更新标题，还是需要切换 URL 并进入加载态。
// 可见态下重复打开当前已加载完成的相同 URL 时，避免无条件重置为“加载中…”并在未触发导航完成事件时永久卡住；
// 隐藏态恢复时因已清空 currentURL，必然重新导航并进入加载态。
func (m *webPreviewManager) prepareReuseDecisionLocked(targetURL, resolvedTitle string) (win previewWindow, title string, shouldNavigate bool, wasHidden bool) {
	win = m.current
	if win == nil {
		return nil, "", false, false
	}
	m.stopIdleTimerLocked()
	m.idleToken++
	m.openGen++
	wasHidden = m.hidden
	m.hidden = false
	m.baseTitle = resolvedTitle
	if !wasHidden && m.currentURL == targetURL && !m.loading {
		return win, formatWebPreviewTitle(resolvedTitle, false, m.currentLocale()), false, false
	}
	m.currentURL = targetURL
	m.loading = true
	return win, formatWebPreviewTitle(resolvedTitle, true, m.currentLocale()), true, wasHidden
}

func (m *webPreviewManager) registerNavigationHooks(win previewWindow) {
	onStart := func(_ *application.WindowEvent) {
		if title, ok := m.setLoadingState(win, true); ok {
			win.SetTitle(title)
		}
	}
	onFinish := func(_ *application.WindowEvent) {
		if title, ok := m.setLoadingState(win, false); ok {
			win.SetTitle(title)
		}
	}
	switch m.platformOS() {
	case "darwin":
		win.RegisterHook(events.Mac.WebViewDidStartProvisionalNavigation, onStart)
		win.RegisterHook(events.Mac.WebViewDidFinishNavigation, onFinish)
		win.RegisterHook(events.Mac.WebViewWebContentProcessDidTerminate, func(_ *application.WindowEvent) {
			m.mu.Lock()
			isHiddenCurrent := m.current == win && m.hidden
			m.mu.Unlock()
			if isHiddenCurrent {
				m.runAsync(func() {
					m.destroyIfOnUI(func() bool {
						return m.current == win && m.hidden
					})
				})
				return
			}
			onFinish(nil)
		})
	case "linux":
		win.RegisterHook(events.Linux.WindowLoadStarted, onStart)
		win.RegisterHook(events.Linux.WindowLoadFinished, onFinish)
	case "windows":
		win.RegisterHook(events.Windows.WebViewNavigationCompleted, onFinish)
	}
}

func (m *webPreviewManager) Open(_ context.Context, targetURL string, title string) error {
	if !m.isReady() {
		return errors.New("application is not ready")
	}

	resolvedTitle := strings.TrimSpace(title)
	if resolvedTitle == "" {
		resolvedTitle = targetURL
	}

	var openErr error
	m.runSync(func() {
		openErr = m.openOnUI(targetURL, resolvedTitle)
	})
	return openErr
}

func (m *webPreviewManager) openOnUI(targetURL, resolvedTitle string) error {
	m.mu.Lock()
	if m.shuttingDown {
		m.mu.Unlock()
		return errors.New("application is shutting down")
	}
	if m.current != nil {
		win, nextTitle, shouldNavigate, wasHidden := m.prepareReuseDecisionLocked(targetURL, resolvedTitle)
		m.mu.Unlock()

		win.SetTitle(nextTitle)
		if win.IsMinimised() {
			win.UnMinimise()
		}
		if wasHidden {
			if s, err := win.GetScreen(); err != nil || s == nil {
				if pb, ok := m.resolveParentBounds(true); ok {
					b := computeWebPreviewBounds(pb.x, pb.y, pb.width, pb.height)
					win.SetSize(b.width, b.height)
					if b.positioned {
						win.SetPosition(b.x, b.y)
					} else {
						win.Center()
					}
				} else {
					win.Center()
				}
			}
		}
		// Show 必须在 SetURL 之前：Windows WebView2 在 setURL 会将 webviewNavigationCompleted 置 false，
		// 导致 show() 跳过显示并等待 3 秒兜底超时。
		win.Show()
		if shouldNavigate {
			win.SetURL(targetURL)
		}
		win.Focus()
		return nil
	}
	m.mu.Unlock()

	loadingTitle := formatWebPreviewTitle(resolvedTitle, true, m.currentLocale())
	pb, _ := m.resolveParentBounds(false)
	bounds := computeWebPreviewBounds(pb.x, pb.y, pb.width, pb.height)
	opts := webPreviewWindowOptions(targetURL, loadingTitle, bounds, pb.screen, m.platformOS())
	win, err := m.newWindow(opts)
	if err != nil {
		return err
	}

	m.mu.Lock()
	if m.shuttingDown {
		m.mu.Unlock()
		win.Close()
		return errors.New("application is shutting down")
	}
	m.stopIdleTimerLocked()
	m.idleToken++
	m.openGen++
	m.current = win
	m.currentURL = targetURL
	m.baseTitle = resolvedTitle
	m.loading = true
	m.hidden = false
	m.mu.Unlock()

	win.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		m.mu.Lock()
		if m.current != win || m.shuttingDown {
			m.mu.Unlock()
			return
		}
		gen := m.openGen
		m.mu.Unlock()
		if event != nil {
			event.Cancel()
		}
		m.runAsync(func() {
			m.hideWindowOnUI(win, gen, webPreviewHideUserClose)
		})
	})
	if m.platformOS() == "darwin" {
		minW := min(webPreviewMinWidth, bounds.width)
		minH := min(webPreviewMinHeight, bounds.height)
		win.OnWindowEvent(events.Mac.WindowDidExitFullScreen, func(_ *application.WindowEvent) {
			win.SetMinSize(minW, minH)
		})
	}
	m.registerNavigationHooks(win)

	if bounds.positioned {
		win.SetSize(bounds.width, bounds.height)
		if pb.screen != nil {
			win.SetRelativePosition(bounds.x, bounds.y)
		} else {
			win.SetPosition(bounds.x, bounds.y)
		}
	}
	win.Show()
	win.Focus()
	return nil
}

// Close 收起当前网页预览（隐藏并重置为空白页，空闲 15 分钟后自动销毁）。
func (m *webPreviewManager) Close(_ context.Context) error {
	if !m.isReady() {
		return nil
	}
	m.runSync(func() {
		m.hideWindowOnUI(nil, 0, webPreviewHideProgrammatic)
	})
	return nil
}

type webPreviewHideSource uint8

const (
	webPreviewHideProgrammatic webPreviewHideSource = iota
	webPreviewHideUserClose
)

func (m *webPreviewManager) hideAlreadyHiddenOnUI(win previewWindow, expectedWin previewWindow, expectedGen uint64) {
	// 防御性兜底：若原生窗口在软隐藏态下因系统或运行时行为重新可见，
	// 用户点击关闭按钮时仍需重新隐藏（全屏态则销毁），不重置空闲计时器也不重复导航 about:blank。
	if win.IsFullscreen() {
		m.destroyIfOnUI(func() bool {
			return m.current == win && m.hidden && (expectedWin == nil || m.openGen == expectedGen)
		})
		return
	}
	win.Hide()
	m.focusMainWindow()
}

func (m *webPreviewManager) hideWindowOnUI(expectedWin previewWindow, expectedGen uint64, source webPreviewHideSource) {
	m.mu.Lock()
	if m.current == nil || m.shuttingDown {
		m.mu.Unlock()
		return
	}
	if expectedWin != nil && (m.current != expectedWin || m.openGen != expectedGen) {
		m.mu.Unlock()
		return
	}
	win := m.current
	if m.hidden {
		m.mu.Unlock()
		if source == webPreviewHideUserClose {
			m.hideAlreadyHiddenOnUI(win, expectedWin, expectedGen)
		}
		return
	}
	m.mu.Unlock()

	// 原生全屏态下不尝试隐藏复用，直接降级强销毁（规避 macOS 全屏 Space 残留与 minSize 清零）。
	if win.IsFullscreen() {
		m.destroyIfOnUI(func() bool {
			return m.current == win && (expectedWin == nil || m.openGen == expectedGen)
		})
		return
	}

	m.mu.Lock()
	if m.current != win || m.hidden || m.shuttingDown {
		m.mu.Unlock()
		return
	}
	if expectedWin != nil && m.openGen != expectedGen {
		m.mu.Unlock()
		return
	}
	m.hidden = true
	m.currentURL = ""
	m.baseTitle = ""
	m.loading = false
	m.stopIdleTimerLocked()
	m.idleToken++
	token := m.idleToken
	ttl := m.effectiveIdleTTL()
	m.idleTimer = m.scheduleAfter(ttl, func() {
		m.mu.Lock()
		stillMatches := m.current == win && m.hidden && m.idleToken == token
		m.mu.Unlock()
		if !stillMatches {
			return
		}
		m.runAsync(func() {
			m.destroyIfOnUI(func() bool {
				return m.current == win && m.hidden && m.idleToken == token
			})
		})
	})
	m.mu.Unlock()

	win.Hide()
	win.ExecJS(webPreviewClearBeforeUnloadJS)
	win.SetURL(webPreviewBlankURL)
	if source == webPreviewHideUserClose {
		m.focusMainWindow()
	}
}

// DestroyOnUI 在主队列（如轻量模式切换、主窗口隐藏到托盘）直接销毁预览窗，不二次嵌套 InvokeSync。
func (m *webPreviewManager) DestroyOnUI() {
	m.mu.Lock()
	win := m.detachCurrentLocked()
	m.mu.Unlock()
	if win != nil {
		win.Close()
	}
}

// ShutdownOnUI 在应用退出主队列路径进入严格吸收态并立即销毁预览窗，防止排空期复活新窗口。
func (m *webPreviewManager) ShutdownOnUI() {
	m.mu.Lock()
	m.shuttingDown = true
	win := m.detachCurrentLocked()
	m.mu.Unlock()
	if win != nil {
		win.Close()
	}
}

func (m *webPreviewManager) destroyIfOnUI(matchLocked func() bool) {
	m.mu.Lock()
	if !matchLocked() {
		m.mu.Unlock()
		return
	}
	win := m.detachCurrentLocked()
	m.mu.Unlock()
	if win != nil {
		win.Close()
	}
}

// RefreshLocaleOnUI 在主队列（如语言切换 InvokeAsync 闭包）内直接刷新可见加载中预览窗的标题。
func (m *webPreviewManager) RefreshLocaleOnUI() {
	m.mu.Lock()
	win := m.current
	visible := !m.hidden
	loading := m.loading
	baseTitle := m.baseTitle
	m.mu.Unlock()
	if win != nil && visible && loading && baseTitle != "" {
		win.SetTitle(formatWebPreviewTitle(baseTitle, true, m.currentLocale()))
	}
}
