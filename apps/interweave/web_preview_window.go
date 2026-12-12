package main

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"sync/atomic"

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

// blockWebPreviewAssetServer 拦截来自独立网页预览窗口（X-Wails-Window-Name == web-preview）对本地
// AssetServer 与 /wails/runtime* IPC 的任何请求，防止加载外部页面时触达应用后端绑定或本地资源。
func blockWebPreviewAssetServer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Wails-Window-Name") == webPreviewWindowName {
			http.Error(w, "forbidden for web preview window", http.StatusForbidden)
			return
		}
		if next != nil {
			next.ServeHTTP(w, r)
		}
	})
}

// computeWebPreviewBounds 按当前主窗口位置与尺寸计算网页预览新窗口的矩形：
// 常规尺寸下四周各向内缩进 40px（宽/高各减 80px，居中覆盖在主窗口内）；
// 主窗口过小时按最小尺寸保底且不超出主窗口自身尺寸。
func computeWebPreviewBounds(parentX, parentY, parentW, parentH int) (x, y, w, h int, positioned bool) {
	if parentW <= 0 || parentH <= 0 {
		return 0, 0, webPreviewDefaultWidth, webPreviewDefaultHeight, false
	}
	w = clampPreviewEdge(parentW, webPreviewMinWidth)
	h = clampPreviewEdge(parentH, webPreviewMinHeight)
	x = parentX + (parentW-w)/2
	y = parentY + (parentH-h)/2
	return x, y, w, h, true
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

// webPreviewWindowManager 负责在 Wails 宿主中按主窗口几何位置复用单个独立原生网页预览窗口。
type webPreviewWindowManager struct {
	app     *atomic.Pointer[application.App]
	windows *atomic.Pointer[windowSlot]

	mu      sync.Mutex
	current *application.WebviewWindow
}

func newWebPreviewWindowManager(
	app *atomic.Pointer[application.App],
	windows *atomic.Pointer[windowSlot],
) *webPreviewWindowManager {
	return &webPreviewWindowManager{
		app:     app,
		windows: windows,
	}
}

func (m *webPreviewWindowManager) Open(_ context.Context, targetURL string, title string) error {
	app := m.app.Load()
	if app == nil {
		return errors.New("application is not ready")
	}

	var openErr error
	application.InvokeSync(func() {
		var (
			screen     *application.Screen
			parentX    int
			parentY    int
			parentW    int
			parentH    int
			hasMainWin bool
		)
		if controller := m.windows.Load(); controller != nil {
			if mainWin := controller.Window(); mainWin != nil {
				hasMainWin = true
				parentW, parentH = mainWin.Size()
				if s, err := mainWin.GetScreen(); err == nil && s != nil {
					screen = s
					parentX, parentY = mainWin.RelativePosition()
				} else {
					parentX, parentY = mainWin.Position()
				}
			}
		}

		x, y, w, h, positioned := computeWebPreviewBounds(parentX, parentY, parentW, parentH)
		minW := min(webPreviewMinWidth, w)
		minH := min(webPreviewMinHeight, h)

		m.mu.Lock()
		win := m.current
		m.mu.Unlock()

		if win != nil {
			win.SetTitle(title)
			win.SetMinSize(minW, minH)
			win.SetSize(w, h)
			if hasMainWin && positioned {
				if screen != nil {
					win.SetRelativePosition(x, y)
				} else {
					win.SetPosition(x, y)
				}
			}
			win.SetURL(targetURL)
			win.Show()
			win.Focus()
			return
		}

		opts := application.WebviewWindowOptions{
			Name:                 webPreviewWindowName,
			Title:                title,
			URL:                  targetURL,
			Width:                w,
			Height:               h,
			MinWidth:             minW,
			MinHeight:            minH,
			EnableFileDrop:       false,
			AllowSimpleEventEmit: false,
			DevToolsEnabled:      !isProductionBuild,
		}
		if hasMainWin && positioned {
			opts.InitialPosition = application.WindowXY
			opts.X = x
			opts.Y = y
			opts.Screen = screen
		} else {
			opts.InitialPosition = application.WindowCentered
		}

		win = app.Window.NewWithOptions(opts)
		if win == nil {
			openErr = errors.New("failed to create web preview window")
			return
		}
		m.mu.Lock()
		m.current = win
		m.mu.Unlock()

		win.RegisterHook(events.Common.WindowClosing, func(_ *application.WindowEvent) {
			m.mu.Lock()
			if m.current == win {
				m.current = nil
			}
			m.mu.Unlock()
		})
		if hasMainWin && positioned {
			win.SetSize(w, h)
			if screen != nil {
				win.SetRelativePosition(x, y)
			} else {
				win.SetPosition(x, y)
			}
		}
		win.Show()
		win.Focus()
	})
	return openErr
}
