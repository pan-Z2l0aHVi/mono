package main

import (
	"net/url"
	"strings"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/wailsapp/wails/v3/pkg/application"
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
