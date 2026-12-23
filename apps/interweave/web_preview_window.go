// cspell:ignore minimised

package main

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	webPreviewWindowName          = "web-preview"
	webPreviewChildWindowPrefix   = "web-preview-child-"
	webPreviewInset               = 40
	webPreviewChildOffset         = 24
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
	Size() (int, int)
	Position() (int, int)
	SetSize(width, height int)
	SetMinSize(minWidth, minHeight int)
	SetPosition(x, y int)
	SetRelativePosition(x, y int)
	Center()
	GetScreen() (*application.Screen, error)
	NativeWindow() unsafe.Pointer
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
func (w wailsPreviewWindow) Size() (int, int)                        { return w.win.Size() }
func (w wailsPreviewWindow) Position() (int, int)                    { return w.win.Position() }
func (w wailsPreviewWindow) SetSize(width, height int)               { w.win.SetSize(width, height) }
func (w wailsPreviewWindow) SetMinSize(minW, minH int)               { w.win.SetMinSize(minW, minH) }
func (w wailsPreviewWindow) SetPosition(x, y int)                    { w.win.SetPosition(x, y) }
func (w wailsPreviewWindow) SetRelativePosition(x, y int)            { w.win.SetRelativePosition(x, y) }
func (w wailsPreviewWindow) Center()                                 { w.win.Center() }
func (w wailsPreviewWindow) GetScreen() (*application.Screen, error) { return w.win.GetScreen() }
func (w wailsPreviewWindow) NativeWindow() unsafe.Pointer            { return w.win.NativeWindow() }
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

type childPreviewEntry struct {
	win       previewWindow
	baseTitle string
	loading   bool
	cleanup   func()
}

type previewWindowCloseItem struct {
	win     previewWindow
	cleanup func()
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

// computeChildWebPreviewBounds 基于来源预览窗的尺寸与位置向右下偏移 24px，避免与来源窗口完全重叠。
func computeChildWebPreviewBounds(srcX, srcY, srcW, srcH int) webPreviewBounds {
	if srcW <= 0 || srcH <= 0 {
		return webPreviewBounds{
			width:  webPreviewDefaultWidth,
			height: webPreviewDefaultHeight,
		}
	}
	return webPreviewBounds{
		x:          srcX + webPreviewChildOffset,
		y:          srcY + webPreviewChildOffset,
		width:      srcW,
		height:     srcH,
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

// validateWebPreviewChildURL 仅放行合法的外部 HTTP(S) URL，拒绝 javascript:/file:/wails: 等协议。
func validateWebPreviewChildURL(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", false
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return "", false
	}
	if strings.TrimSpace(parsed.Host) == "" {
		return "", false
	}
	return parsed.String(), true
}

func formatChildPreviewBaseTitle(targetURL string) string {
	if parsed, err := url.Parse(targetURL); err == nil {
		if host := strings.TrimSpace(parsed.Host); host != "" {
			return host
		}
	}
	return targetURL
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
	return webPreviewWindowOptionsWithName(webPreviewWindowName, targetURL, title, bounds, screen, goos)
}

func webPreviewWindowOptionsWithName(
	name string,
	targetURL string,
	title string,
	bounds webPreviewBounds,
	screen *application.Screen,
	goos string,
) application.WebviewWindowOptions {
	opts := application.WebviewWindowOptions{
		Name:      name,
		Title:     title,
		URL:       targetURL,
		Width:     bounds.width,
		Height:    bounds.height,
		MinWidth:  min(webPreviewMinWidth, bounds.width),
		MinHeight: min(webPreviewMinHeight, bounds.height),
		// 仅 macOS 初始隐藏再由 openOnUI / openChildOnUI 显式 Show()：规避 Wails v3.1.0 macOS 在 run() 中值拷贝
		// options.Hidden 并于每次 WebViewDidFinishNavigation（含软隐藏后的 about:blank）
		// 自动调用 Show() 导致白屏窗口复活；同时保留 Linux 原生 show()+applyScreenPlacement()。
		Hidden:               goos == "darwin",
		Frameless:            false,
		UseApplicationMenu:   false,
		EnableFileDrop:       false,
		AllowSimpleEventEmit: false,
		DevToolsEnabled:      !isProductionBuild,
		Mac: application.MacWindow{
			WebviewPreferences: application.MacWebviewPreferences{
				AllowsBackForwardNavigationGestures: application.Enabled,
			},
		},
		Windows: application.WindowsWindow{
			EnableSwipeGestures: true,
		},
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

// webPreviewManager 复用单个原生 Wails WebviewWindow 直接加载外部网页，并支持从预览页派生独立子预览窗：
// 主预览窗首次打开按需懒创建；切走或点击关闭按钮时隐藏并导航至 about:blank，空闲 15 分钟后自动销毁；
// 派生子预览窗不设硬性数量上限、关闭即销毁，且在切换资源、关闭主预览窗、轻量模式、隐藏到托盘及应用退出时一并销毁。
type webPreviewManager struct {
	app            *atomic.Pointer[application.App]
	windows        *atomic.Pointer[windowSlot]
	localeProvider func() i18n.Locale

	// 以下为包内可注入接缝，默认桥接 Wails 运行时与标准库时钟，供零 GUI 单测覆盖完整状态机。
	invokeSync            func(func())
	invokeAsync           func(func())
	invokeDeferred        func(func())
	createWindow          func(opts application.WebviewWindowOptions) (previewWindow, error)
	resolveParentFn       func(globalOnly bool) (parentBounds, bool)
	focusMainIfVisible    func()
	attachNewWindowHook   func(win previewWindow, onNewWindow func(targetURL string)) func()
	orderChildAboveSource func(child, source previewWindow)
	idleTTL               time.Duration
	afterFunc             func(d time.Duration, fn func()) previewTimer
	goos                  string

	mu             sync.Mutex
	current        previewWindow
	currentCleanup func()
	currentURL     string
	baseTitle      string
	loading        bool
	hidden         bool
	shuttingDown   bool
	idleToken      uint64
	openGen        uint64
	sessionGen     uint64
	idleTimer      previewTimer
	childSeq       uint64
	children       []*childPreviewEntry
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

// runDeferredOnUI 强制脱离当前 OS 主线程原生回调栈（macOS WebKit UI delegate
// createWebViewWithConfiguration: / Linux WebKitGTK create 信号）后再投递到主线程
// 下一轮事件循环：Wails v3.1.0 的 application.InvokeAsync 在 isOnMainThread()==true 时
// 会同步直调，直接调用会在 WebKit 回调尚未返回时重入创建新窗口并触发崩溃。
func (m *webPreviewManager) runDeferredOnUI(fn func()) {
	if m.invokeDeferred != nil {
		m.invokeDeferred(fn)
		return
	}
	go func() {
		m.runAsync(fn)
	}()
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

func (m *webPreviewManager) attachNewWindow(win previewWindow, onNewWindow func(targetURL string)) func() {
	if m.attachNewWindowHook != nil {
		if cleanup := m.attachNewWindowHook(win, onNewWindow); cleanup != nil {
			return cleanup
		}
		return func() {}
	}
	return attachWebPreviewNewWindowHook(win.NativeWindow(), onNewWindow)
}

func (m *webPreviewManager) orderChildAbove(child, source previewWindow) {
	if child == nil || source == nil || child == source {
		return
	}
	if m.orderChildAboveSource != nil {
		m.orderChildAboveSource(child, source)
		return
	}
	orderChildWebPreviewAboveSource(child.NativeWindow(), source.NativeWindow())
}

func (m *webPreviewManager) stopIdleTimerLocked() {
	if m.idleTimer != nil {
		m.idleTimer.Stop()
		m.idleTimer = nil
	}
}

func (m *webPreviewManager) detachChildrenLocked() []previewWindowCloseItem {
	if len(m.children) == 0 {
		return nil
	}
	items := make([]previewWindowCloseItem, 0, len(m.children))
	for _, ch := range m.children {
		if ch != nil && ch.win != nil {
			items = append(items, previewWindowCloseItem{
				win:     ch.win,
				cleanup: ch.cleanup,
			})
		}
	}
	m.children = nil
	return items
}

func (m *webPreviewManager) detachCurrentLocked() (previewWindowCloseItem, []previewWindowCloseItem) {
	m.stopIdleTimerLocked()
	m.idleToken++
	primary := previewWindowCloseItem{
		win:     m.current,
		cleanup: m.currentCleanup,
	}
	m.current = nil
	m.currentCleanup = nil
	m.currentURL = ""
	m.baseTitle = ""
	m.loading = false
	m.hidden = false
	children := m.detachChildrenLocked()
	return primary, children
}

func closePreviewItems(items ...previewWindowCloseItem) {
	for _, item := range items {
		if item.cleanup != nil {
			item.cleanup()
		}
		if item.win != nil {
			item.win.Close()
		}
	}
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

func (m *webPreviewManager) setChildLoadingState(entry *childPreviewEntry, loading bool) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.hasChildLocked(entry) || entry.baseTitle == "" {
		return "", false
	}
	if entry.loading == loading {
		return "", false
	}
	entry.loading = loading
	return formatWebPreviewTitle(entry.baseTitle, loading, m.currentLocale()), true
}

func (m *webPreviewManager) hasChildLocked(target *childPreviewEntry) bool {
	for _, ch := range m.children {
		if ch == target {
			return true
		}
	}
	return false
}

func (m *webPreviewManager) isActiveSourceLocked(win previewWindow) bool {
	if win == nil {
		return false
	}
	if m.current == win && !m.hidden {
		return true
	}
	for _, ch := range m.children {
		if ch != nil && ch.win == win {
			return true
		}
	}
	return false
}

func (m *webPreviewManager) removeChildLocked(target *childPreviewEntry) func() {
	for i, ch := range m.children {
		if ch == target {
			cleanup := ch.cleanup
			ch.cleanup = nil
			m.children = append(m.children[:i], m.children[i+1:]...)
			return cleanup
		}
	}
	return nil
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
	m.sessionGen++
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

func (m *webPreviewManager) registerChildNavigationHooks(entry *childPreviewEntry) {
	win := entry.win
	onStart := func(_ *application.WindowEvent) {
		if title, ok := m.setChildLoadingState(entry, true); ok {
			win.SetTitle(title)
		}
	}
	onFinish := func(_ *application.WindowEvent) {
		if title, ok := m.setChildLoadingState(entry, false); ok {
			win.SetTitle(title)
		}
	}
	switch m.platformOS() {
	case "darwin":
		win.RegisterHook(events.Mac.WebViewDidStartProvisionalNavigation, onStart)
		win.RegisterHook(events.Mac.WebViewDidFinishNavigation, onFinish)
		win.RegisterHook(events.Mac.WebViewWebContentProcessDidTerminate, onFinish)
	case "linux":
		win.RegisterHook(events.Linux.WindowLoadStarted, onStart)
		win.RegisterHook(events.Linux.WindowLoadFinished, onFinish)
	case "windows":
		win.RegisterHook(events.Windows.WebViewNavigationCompleted, onFinish)
	}
}

func (m *webPreviewManager) handleNewWindowRequest(sourceWin previewWindow, rawURL string) {
	targetURL, ok := validateWebPreviewChildURL(rawURL)
	if !ok {
		return
	}
	m.mu.Lock()
	if m.shuttingDown || m.current == nil || m.hidden || !m.isActiveSourceLocked(sourceWin) {
		m.mu.Unlock()
		return
	}
	sessionGen := m.sessionGen
	m.mu.Unlock()

	// 必须脱离当前主线程原生回调栈后在下一个主线程 tick 创建新窗口，避免在 WebKit
	// createWebViewWithConfiguration / create 同步回调栈内重入创建原生窗口。
	m.runDeferredOnUI(func() {
		m.openChildOnUI(sourceWin, sessionGen, targetURL)
	})
}

func (m *webPreviewManager) openChildOnUI(sourceWin previewWindow, expectedSessionGen uint64, targetURL string) {
	m.mu.Lock()
	if m.shuttingDown || m.current == nil || m.hidden || m.sessionGen != expectedSessionGen || !m.isActiveSourceLocked(sourceWin) {
		m.mu.Unlock()
		return
	}
	m.childSeq++
	windowName := fmt.Sprintf("%s%d", webPreviewChildWindowPrefix, m.childSeq)
	m.mu.Unlock()

	srcW, srcH := sourceWin.Size()
	srcX, srcY := sourceWin.Position()
	bounds := computeChildWebPreviewBounds(srcX, srcY, srcW, srcH)

	baseTitle := formatChildPreviewBaseTitle(targetURL)
	loadingTitle := formatWebPreviewTitle(baseTitle, true, m.currentLocale())
	// bounds 为全局坐标（sourceWin.Position），此处不传 Screen，避免 macOS run()
	// 将全局坐标误按屏幕内相对 DIP 坐标传递给 windowSetPositionOnScreen。
	opts := webPreviewWindowOptionsWithName(windowName, targetURL, loadingTitle, bounds, nil, m.platformOS())
	win, err := m.newWindow(opts)
	if err != nil {
		return
	}

	entry := &childPreviewEntry{
		win:       win,
		baseTitle: baseTitle,
		loading:   true,
	}

	m.mu.Lock()
	if m.shuttingDown || m.current == nil || m.hidden || m.sessionGen != expectedSessionGen || !m.isActiveSourceLocked(sourceWin) {
		m.mu.Unlock()
		win.Close()
		return
	}
	m.children = append(m.children, entry)
	m.mu.Unlock()

	cleanup := m.attachNewWindow(win, func(nextURL string) {
		m.handleNewWindowRequest(win, nextURL)
	})
	m.mu.Lock()
	if m.hasChildLocked(entry) {
		entry.cleanup = cleanup
		m.mu.Unlock()
	} else {
		m.mu.Unlock()
		cleanup()
		return
	}

	win.RegisterHook(events.Common.WindowClosing, func(_ *application.WindowEvent) {
		m.mu.Lock()
		cleanup := m.removeChildLocked(entry)
		m.mu.Unlock()
		if cleanup != nil {
			// WindowClosing 钩子运行在 Wails windowEvents 后台协程，必须切回主线程解绑
			// macOS WebKit UI delegate 与 Linux GTK4 信号，避免跨线程 UI 操作及 UAF 竞态。
			m.runAsync(cleanup)
		}
	})
	if m.platformOS() == "darwin" {
		minW := min(webPreviewMinWidth, bounds.width)
		minH := min(webPreviewMinHeight, bounds.height)
		win.OnWindowEvent(events.Mac.WindowDidExitFullScreen, func(_ *application.WindowEvent) {
			win.SetMinSize(minW, minH)
		})
	}
	m.registerChildNavigationHooks(entry)

	if bounds.positioned {
		// Width/Height 已通过 opts 传入，此处不再重复调用 SetSize，避免 macOS windowSetSize
		// 触发 [NSWindow setFrame:display:YES animate:YES] 嵌套 RunLoop。
		win.SetPosition(bounds.x, bounds.y)
	}
	win.Show()
	win.Focus()
	m.orderChildAbove(win, sourceWin)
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
		var staleChildren []previewWindowCloseItem
		if shouldNavigate {
			staleChildren = m.detachChildrenLocked()
		}
		m.mu.Unlock()

		closePreviewItems(staleChildren...)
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
	m.sessionGen++
	m.current = win
	m.currentURL = targetURL
	m.baseTitle = resolvedTitle
	m.loading = true
	m.hidden = false
	m.mu.Unlock()

	cleanup := m.attachNewWindow(win, func(nextURL string) {
		m.handleNewWindowRequest(win, nextURL)
	})
	m.mu.Lock()
	if m.current == win {
		m.currentCleanup = cleanup
	} else {
		m.mu.Unlock()
		cleanup()
		return nil
	}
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

// Close 收起当前网页预览（主预览窗隐藏并重置为空白页，空闲 15 分钟后自动销毁；所有派生子预览窗立即销毁）。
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
	children := m.detachChildrenLocked()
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

	closePreviewItems(children...)
	win.Hide()
	win.ExecJS(webPreviewClearBeforeUnloadJS)
	win.SetURL(webPreviewBlankURL)
	if source == webPreviewHideUserClose {
		m.focusMainWindow()
	}
}

// DestroyOnUI 在主队列（如轻量模式切换、主窗口隐藏到托盘）直接销毁预览窗及全部派生子窗，不二次嵌套 InvokeSync。
func (m *webPreviewManager) DestroyOnUI() {
	m.mu.Lock()
	primary, children := m.detachCurrentLocked()
	m.mu.Unlock()
	closePreviewItems(children...)
	closePreviewItems(primary)
}

// ShutdownOnUI 在应用退出主队列路径进入严格吸收态并立即销毁预览窗及全部派生子窗，防止排空期复活新窗口。
func (m *webPreviewManager) ShutdownOnUI() {
	m.mu.Lock()
	m.shuttingDown = true
	primary, children := m.detachCurrentLocked()
	m.mu.Unlock()
	closePreviewItems(children...)
	closePreviewItems(primary)
}

func (m *webPreviewManager) destroyIfOnUI(matchLocked func() bool) {
	m.mu.Lock()
	if !matchLocked() {
		m.mu.Unlock()
		return
	}
	primary, children := m.detachCurrentLocked()
	m.mu.Unlock()
	closePreviewItems(children...)
	closePreviewItems(primary)
}

// RefreshLocaleOnUI 在主队列（如语言切换 InvokeAsync 闭包）内直接刷新可见加载中预览窗及子窗的标题。
func (m *webPreviewManager) RefreshLocaleOnUI() {
	type titleUpdate struct {
		win   previewWindow
		title string
	}
	locale := m.currentLocale()
	var updates []titleUpdate

	m.mu.Lock()
	if m.current != nil && !m.hidden && m.loading && m.baseTitle != "" {
		updates = append(updates, titleUpdate{
			win:   m.current,
			title: formatWebPreviewTitle(m.baseTitle, true, locale),
		})
	}
	for _, ch := range m.children {
		if ch != nil && ch.win != nil && ch.loading && ch.baseTitle != "" {
			updates = append(updates, titleUpdate{
				win:   ch.win,
				title: formatWebPreviewTitle(ch.baseTitle, true, locale),
			})
		}
	}
	m.mu.Unlock()

	for _, u := range updates {
		u.win.SetTitle(u.title)
	}
}
