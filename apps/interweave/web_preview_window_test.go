package main

import (
	"sync/atomic"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestComputeWebPreviewBounds(t *testing.T) {
	t.Run("normal parent insets 40px on all sides", func(t *testing.T) {
		b := computeWebPreviewBounds(100, 50, 1200, 800)
		if !b.positioned {
			t.Fatal("expected positioned=true")
		}
		if b.x != 140 || b.y != 90 || b.width != 1120 || b.height != 720 {
			t.Fatalf("unexpected bounds: %+v", b)
		}
	})

	t.Run("small parent clamps to min size without exceeding parent", func(t *testing.T) {
		b := computeWebPreviewBounds(10, 20, 400, 300)
		if !b.positioned {
			t.Fatal("expected positioned=true")
		}
		if b.width != webPreviewMinWidth || b.height != 300 {
			t.Fatalf("unexpected size: %dx%d", b.width, b.height)
		}
		if b.x != 30 || b.y != 20 {
			t.Fatalf("unexpected position: (%d,%d)", b.x, b.y)
		}
	})

	t.Run("missing parent falls back to centered default", func(t *testing.T) {
		b := computeWebPreviewBounds(0, 0, 0, 0)
		if b.positioned {
			t.Fatal("expected positioned=false")
		}
		if b.width != webPreviewDefaultWidth || b.height != webPreviewDefaultHeight {
			t.Fatalf("unexpected fallback size: %dx%d", b.width, b.height)
		}
	})
}

func TestFormatWebPreviewTitle(t *testing.T) {
	if got := formatWebPreviewTitle("GitHub", true, i18n.ZhCN); got != "加载中… · GitHub" {
		t.Fatalf("unexpected zh loading title: %q", got)
	}
	if got := formatWebPreviewTitle("GitHub", true, i18n.En); got != "Loading… · GitHub" {
		t.Fatalf("unexpected en loading title: %q", got)
	}
	if got := formatWebPreviewTitle("GitHub", false, i18n.ZhCN); got != "GitHub" {
		t.Fatalf("unexpected loaded title: %q", got)
	}
}

func TestWebPreviewWindowOptionsUsesNativeTitleBar(t *testing.T) {
	bounds := webPreviewBounds{x: 120, y: 80, width: 960, height: 680, positioned: true}
	opts := webPreviewWindowOptions("https://example.com/", "加载中… · Example", bounds, nil)
	if opts.Name != webPreviewWindowName {
		t.Fatalf("unexpected name: %q", opts.Name)
	}
	if opts.URL != "https://example.com/" {
		t.Fatalf("unexpected url: %q", opts.URL)
	}
	if opts.Frameless {
		t.Fatal("expected native titlebar (Frameless=false)")
	}
	if opts.InitialPosition != application.WindowXY || opts.X != 120 || opts.Y != 80 {
		t.Fatalf("unexpected initial position: %+v", opts)
	}

	centered := webPreviewWindowOptions("https://example.com/", "Example", webPreviewBounds{width: 960, height: 680}, nil)
	if centered.InitialPosition != application.WindowCentered {
		t.Fatalf("expected WindowCentered fallback, got %v", centered.InitialPosition)
	}
}

func TestWebPreviewManagerLoadingStateTransitions(t *testing.T) {
	var appPtr atomic.Pointer[application.App]
	var winPtr atomic.Pointer[windowSlot]
	locale := i18n.ZhCN
	mgr := newWebPreviewManager(&appPtr, &winPtr, func() i18n.Locale { return locale })

	fakeWin := &application.WebviewWindow{}
	mgr.mu.Lock()
	mgr.current = fakeWin
	mgr.currentURL = "https://example.com/a"
	mgr.baseTitle = "Interweave Docs"
	mgr.loading = true
	mgr.mu.Unlock()

	if title, ok := mgr.setLoadingState(fakeWin, true); ok || title != "" {
		t.Fatalf("duplicate loading=true should be no-op, got (%q, %v)", title, ok)
	}
	if title, ok := mgr.setLoadingState(fakeWin, false); !ok || title != "Interweave Docs" {
		t.Fatalf("expected loaded title, got (%q, %v)", title, ok)
	}
	// 已加载完成的相同 URL 再次打开时仅更新标题并聚焦，不重复导航或误置加载态
	if win, title, nav := mgr.prepareReuseDecision("https://example.com/a", "Interweave Docs Renamed"); win != fakeWin || nav || title != "Interweave Docs Renamed" {
		t.Fatalf("same-URL reopen should skip navigation and stay non-loading, got (%v, %q, %v)", win, title, nav)
	}
	// 切换到不同 URL 时进入加载态并触发导航
	if win, title, nav := mgr.prepareReuseDecision("https://example.com/b", "Page B"); win != fakeWin || !nav || title != "加载中… · Page B" {
		t.Fatalf("new-URL reopen should navigate with loading title, got (%v, %q, %v)", win, title, nav)
	}
	locale = i18n.En
	if title, ok := mgr.setLoadingState(fakeWin, false); !ok || title != "Page B" {
		t.Fatalf("expected loaded title, got (%q, %v)", title, ok)
	}
	if title, ok := mgr.setLoadingState(fakeWin, true); !ok || title != "Loading… · Page B" {
		t.Fatalf("expected en loading title on in-page navigation, got (%q, %v)", title, ok)
	}
	// 忽略已过期窗口实例的事件
	otherWin := &application.WebviewWindow{}
	if title, ok := mgr.setLoadingState(otherWin, false); ok || title != "" {
		t.Fatalf("stale window should be ignored, got (%q, %v)", title, ok)
	}
}
