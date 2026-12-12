package main

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	webPreviewInset         = 40
	webPreviewMinWidth      = 360
	webPreviewMinHeight     = 320
	webPreviewDefaultWidth  = 960
	webPreviewDefaultHeight = 680
)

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

// webPreviewWindowManager 负责在 Wails 宿主中按主窗口几何位置创建独立原生网页预览窗口。
type webPreviewWindowManager struct {
	app     *atomic.Pointer[application.App]
	windows *atomic.Pointer[windowSlot]
	nextID  atomic.Uint64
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

	windowID := m.nextID.Add(1)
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
		opts := application.WebviewWindowOptions{
			Name:            fmt.Sprintf("web-preview-%d", windowID),
			Title:           title,
			URL:             targetURL,
			Width:           w,
			Height:          h,
			MinWidth:        webPreviewMinWidth,
			MinHeight:       webPreviewMinHeight,
			DevToolsEnabled: !isProductionBuild,
		}
		if hasMainWin && positioned {
			opts.InitialPosition = application.WindowXY
			opts.X = x
			opts.Y = y
			opts.Screen = screen
		} else {
			opts.InitialPosition = application.WindowCentered
		}

		win := app.Window.NewWithOptions(opts)
		if win == nil {
			openErr = errors.New("failed to create web preview window")
			return
		}
		win.Show()
		win.Focus()
	})
	return openErr
}
