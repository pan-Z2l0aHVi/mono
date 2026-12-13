package main

import (
	"context"
	"errors"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	webPreviewWindowName    = "web-preview"
	webPreviewInset         = 40
	webPreviewMinWidth      = 360
	webPreviewMinHeight     = 320
	webPreviewDefaultWidth  = 960
	webPreviewDefaultHeight = 680
)

var _ nativeService.WebPreviewController = (*webPreviewManager)(nil)

type webPreviewBounds struct {
	x          int
	y          int
	width      int
	height     int
	positioned bool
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
) application.WebviewWindowOptions {
	opts := application.WebviewWindowOptions{
		Name:                 webPreviewWindowName,
		Title:                title,
		URL:                  targetURL,
		Width:                bounds.width,
		Height:               bounds.height,
		MinWidth:             min(webPreviewMinWidth, bounds.width),
		MinHeight:            min(webPreviewMinHeight, bounds.height),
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

// webPreviewManager 复用单个原生 Wails WebviewWindow 直接加载外部网页，
// 并通过平台导航事件在系统标题栏同步加载中状态。
type webPreviewManager struct {
	app            *atomic.Pointer[application.App]
	windows        *atomic.Pointer[windowSlot]
	localeProvider func() i18n.Locale
	invokeSync     func(func())

	mu         sync.Mutex
	current    *application.WebviewWindow
	currentURL string
	baseTitle  string
	loading    bool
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

func (m *webPreviewManager) runSync(fn func()) {
	if m.invokeSync != nil {
		m.invokeSync(fn)
		return
	}
	application.InvokeSync(fn)
}

func (m *webPreviewManager) setLoadingState(win *application.WebviewWindow, loading bool) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.current != win || m.baseTitle == "" {
		return "", false
	}
	if m.loading == loading {
		return "", false
	}
	m.loading = loading
	return formatWebPreviewTitle(m.baseTitle, loading, m.currentLocale()), true
}

// prepareReuseDecision 在窗口已打开时决定是仅聚焦更新标题，还是需要切换 URL 并进入加载态。
// 重复打开当前已加载完成的相同 URL 时，避免无条件重置为“加载中…”并在未触发导航完成事件时永久卡住。
func (m *webPreviewManager) prepareReuseDecision(targetURL, resolvedTitle string) (win *application.WebviewWindow, title string, shouldNavigate bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	win = m.current
	if win == nil {
		return nil, "", false
	}
	m.baseTitle = resolvedTitle
	if m.currentURL == targetURL && !m.loading {
		return win, formatWebPreviewTitle(resolvedTitle, false, m.currentLocale()), false
	}
	m.currentURL = targetURL
	m.loading = true
	return win, formatWebPreviewTitle(resolvedTitle, true, m.currentLocale()), true
}

func (m *webPreviewManager) registerNavigationHooks(win *application.WebviewWindow) {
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
	switch runtime.GOOS {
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

func (m *webPreviewManager) Open(_ context.Context, targetURL string, title string) error {
	app := m.app.Load()
	if app == nil {
		return errors.New("application is not ready")
	}

	resolvedTitle := strings.TrimSpace(title)
	if resolvedTitle == "" {
		resolvedTitle = targetURL
	}
	loadingTitle := formatWebPreviewTitle(resolvedTitle, true, m.currentLocale())

	var openErr error
	m.runSync(func() {
		// 窗口已打开时复用并保留用户拖放后的尺寸与位置，仅切换标题、按需切换 URL 并聚焦。
		if win, nextTitle, shouldNavigate := m.prepareReuseDecision(targetURL, resolvedTitle); win != nil {
			win.SetTitle(nextTitle)
			if shouldNavigate {
				win.SetURL(targetURL)
			}
			win.Show()
			win.Focus()
			return
		}

		var (
			screen  *application.Screen
			parentX int
			parentY int
			parentW int
			parentH int
		)
		if controller := m.windows.Load(); controller != nil {
			if mainWin := controller.Window(); mainWin != nil {
				parentW, parentH = mainWin.Size()
				if s, err := mainWin.GetScreen(); err == nil && s != nil {
					screen = s
					parentX, parentY = mainWin.RelativePosition()
				} else {
					parentX, parentY = mainWin.Position()
				}
			}
		}

		bounds := computeWebPreviewBounds(parentX, parentY, parentW, parentH)
		opts := webPreviewWindowOptions(targetURL, loadingTitle, bounds, screen)
		win := app.Window.NewWithOptions(opts)
		if win == nil {
			openErr = errors.New("failed to create web preview window")
			return
		}

		m.mu.Lock()
		m.current = win
		m.currentURL = targetURL
		m.baseTitle = resolvedTitle
		m.loading = true
		m.mu.Unlock()

		win.RegisterHook(events.Common.WindowClosing, func(_ *application.WindowEvent) {
			m.mu.Lock()
			if m.current == win {
				m.current = nil
				m.currentURL = ""
				m.baseTitle = ""
				m.loading = false
			}
			m.mu.Unlock()
		})
		m.registerNavigationHooks(win)

		if bounds.positioned {
			win.SetSize(bounds.width, bounds.height)
			if screen != nil {
				win.SetRelativePosition(bounds.x, bounds.y)
			} else {
				win.SetPosition(bounds.x, bounds.y)
			}
		}
		win.Show()
		win.Focus()
	})
	return openErr
}

// Close 真正关闭并销毁当前网页预览窗口。
func (m *webPreviewManager) Close(_ context.Context) error {
	m.Destroy()
	return nil
}

// Destroy 在进入轻量模式、应用退出或主窗口触发关闭时立即销毁预览窗。
func (m *webPreviewManager) Destroy() {
	if m.app.Load() == nil {
		m.mu.Lock()
		m.current = nil
		m.currentURL = ""
		m.baseTitle = ""
		m.loading = false
		m.mu.Unlock()
		return
	}
	m.runSync(func() {
		m.mu.Lock()
		win := m.current
		m.current = nil
		m.currentURL = ""
		m.baseTitle = ""
		m.loading = false
		m.mu.Unlock()
		if win != nil {
			win.Close()
		}
	})
}

// RefreshLocale 在界面语言切换且预览窗正处于加载中时，实时刷新标题栏加载中文案。
func (m *webPreviewManager) RefreshLocale() {
	if m.app.Load() == nil {
		return
	}
	m.runSync(func() {
		m.mu.Lock()
		win := m.current
		loading := m.loading
		baseTitle := m.baseTitle
		m.mu.Unlock()
		if win != nil && loading && baseTitle != "" {
			win.SetTitle(formatWebPreviewTitle(baseTitle, true, m.currentLocale()))
		}
	})
}
