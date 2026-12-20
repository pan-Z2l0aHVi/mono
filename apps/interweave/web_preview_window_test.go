// cspell:ignore minimised

package main

import (
	"context"
	"errors"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

type fakePreviewTimer struct {
	mu      sync.Mutex
	stopped bool
	fn      func()
}

func (t *fakePreviewTimer) Stop() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.stopped {
		return false
	}
	t.stopped = true
	return true
}

func (t *fakePreviewTimer) fire() {
	t.mu.Lock()
	if t.stopped {
		t.mu.Unlock()
		return
	}
	fn := t.fn
	t.mu.Unlock()
	if fn != nil {
		fn()
	}
}

func (t *fakePreviewTimer) isStopped() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.stopped
}

type fakePreviewWindow struct {
	mu          sync.Mutex
	opts        application.WebviewWindowOptions
	calls       []string
	titles      []string
	urls        []string
	execJS      []string
	minimised   bool
	fullscreen  bool
	screen      *application.Screen
	screenErr   error
	closed      bool
	hooks       map[events.WindowEventType][]func(*application.WindowEvent)
	windowEvs   map[events.WindowEventType][]func(*application.WindowEvent)
	onCloseHook bool
}

func newFakePreviewWindow(opts application.WebviewWindowOptions) *fakePreviewWindow {
	return &fakePreviewWindow{
		opts:      opts,
		screen:    &application.Screen{Name: "primary"},
		hooks:     make(map[events.WindowEventType][]func(*application.WindowEvent)),
		windowEvs: make(map[events.WindowEventType][]func(*application.WindowEvent)),
	}
}

func (w *fakePreviewWindow) record(op string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.calls = append(w.calls, op)
}

func (w *fakePreviewWindow) snapshotCalls() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]string(nil), w.calls...)
}

func (w *fakePreviewWindow) resetCalls() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.calls = nil
}

func (w *fakePreviewWindow) Show() { w.record("Show") }
func (w *fakePreviewWindow) Hide() { w.record("Hide") }
func (w *fakePreviewWindow) UnMinimise() {
	w.mu.Lock()
	w.minimised = false
	w.calls = append(w.calls, "UnMinimise")
	w.mu.Unlock()
}
func (w *fakePreviewWindow) IsMinimised() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.minimised
}
func (w *fakePreviewWindow) IsFullscreen() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.fullscreen
}
func (w *fakePreviewWindow) Focus() { w.record("Focus") }
func (w *fakePreviewWindow) SetTitle(title string) {
	w.mu.Lock()
	w.titles = append(w.titles, title)
	w.calls = append(w.calls, "SetTitle:"+title)
	w.mu.Unlock()
}
func (w *fakePreviewWindow) SetURL(targetURL string) {
	w.mu.Lock()
	w.urls = append(w.urls, targetURL)
	w.calls = append(w.calls, "SetURL:"+targetURL)
	w.mu.Unlock()
}
func (w *fakePreviewWindow) SetSize(width, height int) { w.record("SetSize") }
func (w *fakePreviewWindow) SetMinSize(minW, minH int) { w.record("SetMinSize") }
func (w *fakePreviewWindow) SetPosition(x, y int)      { w.record("SetPosition") }
func (w *fakePreviewWindow) SetRelativePosition(x, y int) {
	w.record("SetRelativePosition")
}
func (w *fakePreviewWindow) Center() { w.record("Center") }
func (w *fakePreviewWindow) GetScreen() (*application.Screen, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.screen, w.screenErr
}
func (w *fakePreviewWindow) ExecJS(js string) {
	w.mu.Lock()
	w.execJS = append(w.execJS, js)
	w.calls = append(w.calls, "ExecJS")
	w.mu.Unlock()
}
func (w *fakePreviewWindow) Close() {
	w.mu.Lock()
	w.closed = true
	w.calls = append(w.calls, "Close")
	closingHooks := append([]func(*application.WindowEvent){}, w.hooks[events.Common.WindowClosing]...)
	triggerHook := w.onCloseHook
	w.mu.Unlock()
	// 模拟部分平台在 Close() 内同步触发 WindowClosing 钩子：不得发生死锁或误取消。
	if triggerHook {
		ev := application.NewWindowEvent()
		for _, fn := range closingHooks {
			fn(ev)
		}
		if ev.IsCancelled() {
			panic("WindowClosing unexpectedly cancelled programmatic Close()")
		}
	}
}
func (w *fakePreviewWindow) RegisterHook(eventType events.WindowEventType, callback func(event *application.WindowEvent)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.hooks[eventType] = append(w.hooks[eventType], callback)
}
func (w *fakePreviewWindow) OnWindowEvent(eventType events.WindowEventType, callback func(event *application.WindowEvent)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.windowEvs[eventType] = append(w.windowEvs[eventType], callback)
}
func (w *fakePreviewWindow) triggerHook(eventType events.WindowEventType, ev *application.WindowEvent) {
	w.mu.Lock()
	hooks := append([]func(*application.WindowEvent){}, w.hooks[eventType]...)
	w.mu.Unlock()
	for _, fn := range hooks {
		fn(ev)
	}
}
func (w *fakePreviewWindow) triggerWindowEvent(eventType events.WindowEventType, ev *application.WindowEvent) {
	w.mu.Lock()
	evs := append([]func(*application.WindowEvent){}, w.windowEvs[eventType]...)
	w.mu.Unlock()
	for _, fn := range evs {
		fn(ev)
	}
}

type previewTestHarness struct {
	mgr            *webPreviewManager
	mu             sync.Mutex
	created        []*fakePreviewWindow
	timers         []*fakePreviewTimer
	timerDurations []time.Duration
	asyncQueue     []func()
	deferAsync     bool
	focusMainCt    int
	locale         i18n.Locale
}

func newPreviewTestHarness(goos string) *previewTestHarness {
	h := &previewTestHarness{locale: i18n.ZhCN}
	var appPtr atomic.Pointer[application.App]
	var winPtr atomic.Pointer[windowSlot]
	h.mgr = newWebPreviewManager(&appPtr, &winPtr, func() i18n.Locale { return h.locale })
	h.mgr.goos = goos
	h.mgr.invokeSync = func(fn func()) { fn() }
	h.mgr.invokeAsync = func(fn func()) {
		h.mu.Lock()
		deferAsync := h.deferAsync
		if deferAsync {
			h.asyncQueue = append(h.asyncQueue, fn)
		}
		h.mu.Unlock()
		if !deferAsync {
			fn()
		}
	}
	h.mgr.createWindow = func(opts application.WebviewWindowOptions) (previewWindow, error) {
		w := newFakePreviewWindow(opts)
		w.onCloseHook = true
		h.mu.Lock()
		h.created = append(h.created, w)
		h.mu.Unlock()
		return w, nil
	}
	h.mgr.resolveParentFn = func(_ bool) (parentBounds, bool) {
		return parentBounds{x: 100, y: 50, width: 1200, height: 800}, true
	}
	h.mgr.focusMainIfVisible = func() {
		h.mu.Lock()
		h.focusMainCt++
		h.mu.Unlock()
	}
	h.mgr.afterFunc = func(d time.Duration, fn func()) previewTimer {
		tm := &fakePreviewTimer{fn: fn}
		h.mu.Lock()
		h.timers = append(h.timers, tm)
		h.timerDurations = append(h.timerDurations, d)
		h.mu.Unlock()
		return tm
	}
	return h
}

func (h *previewTestHarness) drainAsync() {
	for {
		h.mu.Lock()
		if len(h.asyncQueue) == 0 {
			h.mu.Unlock()
			return
		}
		q := h.asyncQueue
		h.asyncQueue = nil
		h.mu.Unlock()
		for _, fn := range q {
			fn()
		}
	}
}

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
	darwinOpts := webPreviewWindowOptions("https://example.com/", "加载中… · Example", bounds, nil, "darwin")
	if darwinOpts.Name != webPreviewWindowName {
		t.Fatalf("unexpected name: %q", darwinOpts.Name)
	}
	if darwinOpts.URL != "https://example.com/" {
		t.Fatalf("unexpected url: %q", darwinOpts.URL)
	}
	if !darwinOpts.Hidden {
		t.Fatal("expected initial Hidden=true on darwin so Wails WebViewDidFinishNavigation does not auto-show about:blank")
	}
	if darwinOpts.Frameless {
		t.Fatal("expected native titlebar (Frameless=false)")
	}
	if darwinOpts.InitialPosition != application.WindowXY || darwinOpts.X != 120 || darwinOpts.Y != 80 {
		t.Fatalf("unexpected initial position: %+v", darwinOpts)
	}

	linuxOpts := webPreviewWindowOptions("https://example.com/", "Example", bounds, nil, "linux")
	if linuxOpts.Hidden {
		t.Fatal("expected Hidden=false on linux to preserve Wails applyScreenPlacement on initial show")
	}

	centered := webPreviewWindowOptions("https://example.com/", "Example", webPreviewBounds{width: 960, height: 680}, nil, "windows")
	if centered.InitialPosition != application.WindowCentered {
		t.Fatalf("expected WindowCentered fallback, got %v", centered.InitialPosition)
	}
	if centered.Hidden {
		t.Fatal("expected Hidden=false on windows")
	}
}

func TestWebPreviewManagerLoadingStateTransitions(t *testing.T) {
	var appPtr atomic.Pointer[application.App]
	var winPtr atomic.Pointer[windowSlot]
	locale := i18n.ZhCN
	mgr := newWebPreviewManager(&appPtr, &winPtr, func() i18n.Locale { return locale })

	fakeWin := newFakePreviewWindow(application.WebviewWindowOptions{})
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
	mgr.mu.Lock()
	win, title, nav, wasHidden := mgr.prepareReuseDecisionLocked("https://example.com/a", "Interweave Docs Renamed")
	mgr.mu.Unlock()
	if win != fakeWin || nav || wasHidden || title != "Interweave Docs Renamed" {
		t.Fatalf("same-URL reopen should skip navigation and stay non-loading, got (%v, %q, %v, %v)", win, title, nav, wasHidden)
	}
	// 切换到不同 URL 时进入加载态并触发导航
	mgr.mu.Lock()
	win, title, nav, wasHidden = mgr.prepareReuseDecisionLocked("https://example.com/b", "Page B")
	mgr.mu.Unlock()
	if win != fakeWin || !nav || wasHidden || title != "加载中… · Page B" {
		t.Fatalf("new-URL reopen should navigate with loading title, got (%v, %q, %v, %v)", win, title, nav, wasHidden)
	}
	locale = i18n.En
	if title, ok := mgr.setLoadingState(fakeWin, false); !ok || title != "Page B" {
		t.Fatalf("expected loaded title, got (%q, %v)", title, ok)
	}
	if title, ok := mgr.setLoadingState(fakeWin, true); !ok || title != "Loading… · Page B" {
		t.Fatalf("expected en loading title on in-page navigation, got (%q, %v)", title, ok)
	}
	// 忽略已过期窗口实例的事件
	otherWin := newFakePreviewWindow(application.WebviewWindowOptions{})
	if title, ok := mgr.setLoadingState(otherWin, false); ok || title != "" {
		t.Fatalf("stale window should be ignored, got (%q, %v)", title, ok)
	}
}

func TestWebPreviewCloseSoftHidesIdempotentlyAndIdleTTLDestroys(t *testing.T) {
	h := newPreviewTestHarness("windows")

	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	if len(h.created) != 1 {
		t.Fatalf("expected 1 created window, got %d", len(h.created))
	}
	win := h.created[0]
	win.resetCalls()

	// 第一次 Close() 进入软隐藏：Hide -> ExecJS(clear beforeunload) -> SetURL(about:blank)，并启动 15m 定时器。
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("Close: %v", err)
	}
	wantCloseCalls := []string{"Hide", "ExecJS", "SetURL:about:blank"}
	if !slices.Equal(win.snapshotCalls(), wantCloseCalls) {
		t.Fatalf("unexpected close calls: got %v, want %v", win.snapshotCalls(), wantCloseCalls)
	}
	if win.closed {
		t.Fatal("soft close must not destroy native window immediately")
	}
	if len(h.timers) != 1 || h.timerDurations[0] != webPreviewIdleTTL {
		t.Fatalf("expected 1 idle timer of %v, got %d (%v)", webPreviewIdleTTL, len(h.timers), h.timerDurations)
	}
	if h.focusMainCt != 0 {
		t.Fatalf("programmatic Close() should not steal/focus main window, got %d", h.focusMainCt)
	}

	// 重复 Close() 必须幂等短路：不得重复隐藏、导航或重置 15 分钟定时器。
	win.resetCalls()
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("second Close: %v", err)
	}
	if len(win.snapshotCalls()) != 0 {
		t.Fatalf("repeated Close() while hidden should be no-op, got %v", win.snapshotCalls())
	}
	if len(h.timers) != 1 {
		t.Fatalf("repeated Close() must not reset idle timer, got %d timers", len(h.timers))
	}

	// 隐藏态下迟到的导航完成事件与 RefreshLocaleOnUI 均应忽略。
	win.triggerHook(events.Windows.WebViewNavigationCompleted, application.NewWindowEvent())
	h.mgr.RefreshLocaleOnUI()
	if len(win.snapshotCalls()) != 0 {
		t.Fatalf("hidden window should ignore navigation/locale updates, got %v", win.snapshotCalls())
	}

	// 15 分钟空闲到期后自动销毁窗口。
	h.timers[0].fire()
	if !win.closed {
		t.Fatal("expected idle TTL to destroy hidden window")
	}
	if h.mgr.current != nil {
		t.Fatal("expected current window cleared after idle destroy")
	}

	// 销毁后再 Open() 会按需懒创建新窗口。
	if err := h.mgr.Open(context.Background(), "https://example.com/b", "Page B"); err != nil {
		t.Fatalf("re-Open after idle destroy: %v", err)
	}
	if len(h.created) != 2 {
		t.Fatalf("expected new window after idle destroy, got %d", len(h.created))
	}
}

func TestWebPreviewReopenFromHiddenCancelsIdleTimerAndOrdersShowBeforeSetURL(t *testing.T) {
	h := newPreviewTestHarness("windows")

	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	win := h.created[0]
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("Close: %v", err)
	}
	idleTimer := h.timers[0]
	win.minimised = true
	win.screen = nil
	win.screenErr = errors.New("screen disconnected")
	win.resetCalls()

	// 重新打开同一 URL：因隐藏时清空了 currentURL，必须重新导航，且顺序为 SetTitle -> UnMinimise -> 归位 -> Show -> SetURL -> Focus。
	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("re-Open: %v", err)
	}
	if !idleTimer.isStopped() {
		t.Fatal("re-Open must stop idle timer")
	}
	calls := win.snapshotCalls()
	want := []string{
		"SetTitle:加载中… · Page A",
		"UnMinimise",
		"SetSize",
		"SetPosition",
		"Show",
		"SetURL:https://example.com/a",
		"Focus",
	}
	if !slices.Equal(calls, want) {
		t.Fatalf("unexpected reopen call order:\ngot:  %v\nwant: %v", calls, want)
	}

	// 即使旧定时器回调在竞态下仍触发，也不得误杀已恢复可见的窗口。
	idleTimer.fn()
	if win.closed || h.mgr.current != win {
		t.Fatal("stale idle timer callback must not destroy active window")
	}
}

func TestWebPreviewReopenDisconnectedScreenWithoutParentCentersWindow(t *testing.T) {
	h := newPreviewTestHarness("windows")

	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	win := h.created[0]
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("Close: %v", err)
	}

	win.screen = nil
	win.screenErr = errors.New("screen disconnected")
	h.mgr.resolveParentFn = func(_ bool) (parentBounds, bool) {
		return parentBounds{}, false
	}
	win.resetCalls()

	if err := h.mgr.Open(context.Background(), "https://example.com/b", "Page B"); err != nil {
		t.Fatalf("re-Open: %v", err)
	}
	calls := win.snapshotCalls()
	want := []string{
		"SetTitle:加载中… · Page B",
		"Center",
		"Show",
		"SetURL:https://example.com/b",
		"Focus",
	}
	if !slices.Equal(calls, want) {
		t.Fatalf("unexpected fallback center call order:\ngot:  %v\nwant: %v", calls, want)
	}
}

func TestWebPreviewWindowClosingInterceptsHidesAndPreventsStaleOpenRace(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	h.deferAsync = true

	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open A: %v", err)
	}
	win := h.created[0]

	// 场景 1：用户点 X，同步 Cancel 并排队异步隐藏；在异步隐藏执行前用户极速 Open(B)，过期隐藏必须被 openGen 拦截。
	evStale := application.NewWindowEvent()
	win.triggerHook(events.Common.WindowClosing, evStale)
	if !evStale.IsCancelled() {
		t.Fatal("user WindowClosing must synchronously cancel close")
	}
	if err := h.mgr.Open(context.Background(), "https://example.com/b", "Page B"); err != nil {
		t.Fatalf("Open B: %v", err)
	}
	win.resetCalls()
	h.drainAsync()
	if len(win.snapshotCalls()) != 0 || h.mgr.hidden {
		t.Fatalf("stale WindowClosing must not hide newly opened Page B, got calls=%v hidden=%v", win.snapshotCalls(), h.mgr.hidden)
	}

	// 场景 2：正常点 X 隐藏并归还焦点给主窗口。
	evHide := application.NewWindowEvent()
	win.triggerHook(events.Common.WindowClosing, evHide)
	if !evHide.IsCancelled() {
		t.Fatal("user WindowClosing must cancel close")
	}
	h.drainAsync()
	if !h.mgr.hidden || win.closed {
		t.Fatalf("expected hidden=true closed=false, got hidden=%v closed=%v", h.mgr.hidden, win.closed)
	}
	if h.focusMainCt != 1 {
		t.Fatalf("expected main window focused once on user close, got %d", h.focusMainCt)
	}

	// 场景 3：程序主动 DestroyOnUI 触发同步 WindowClosing 时必须直接放行（不 Cancel、不死锁）。
	h.mgr.DestroyOnUI()
	if !win.closed || h.mgr.current != nil {
		t.Fatal("DestroyOnUI must close and detach window")
	}
}

func TestWebPreviewFullscreenSoftCloseDowngradesToDestroyAndExitFullscreenRestoresMinSize(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	win := h.created[0]
	win.resetCalls()

	// macOS 退出全屏应恢复 SetMinSize。
	win.triggerWindowEvent(events.Mac.WindowDidExitFullScreen, application.NewWindowEvent())
	if !slices.Contains(win.snapshotCalls(), "SetMinSize") {
		t.Fatalf("expected WindowDidExitFullScreen to restore SetMinSize, got %v", win.snapshotCalls())
	}

	// 原生全屏态下软关闭直接降级为强销毁。
	win.fullscreen = true
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("Close in fullscreen: %v", err)
	}
	if !win.closed || h.mgr.current != nil {
		t.Fatal("fullscreen soft close should downgrade to immediate destroy")
	}
}

func TestWebPreviewMacContentProcessTerminateDestroysOnlyWhenHidden(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	win := h.created[0]

	// 可见态触发进程终止：仅结束加载态，不销毁窗口。
	win.triggerHook(events.Mac.WebViewWebContentProcessDidTerminate, application.NewWindowEvent())
	if win.closed || h.mgr.current != win || h.mgr.loading {
		t.Fatalf("visible terminate should clear loading without destroying, got closed=%v loading=%v", win.closed, h.mgr.loading)
	}

	// 隐藏态触发进程终止：直接销毁，下次 Open 重建。
	if err := h.mgr.Close(context.Background()); err != nil {
		t.Fatalf("Close: %v", err)
	}
	win.triggerHook(events.Mac.WebViewWebContentProcessDidTerminate, application.NewWindowEvent())
	if !win.closed || h.mgr.current != nil {
		t.Fatal("hidden terminate should destroy window")
	}
}

func TestWebPreviewShutdownOnUIIsAbsorbingState(t *testing.T) {
	h := newPreviewTestHarness("linux")
	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	win := h.created[0]

	h.mgr.ShutdownOnUI()
	if !win.closed || h.mgr.current != nil {
		t.Fatal("ShutdownOnUI must destroy window immediately")
	}
	if err := h.mgr.Open(context.Background(), "https://example.com/b", "Page B"); err == nil {
		t.Fatal("Open after ShutdownOnUI must fail")
	}
	if len(h.created) != 1 {
		t.Fatalf("ShutdownOnUI must prevent reviving new window, created=%d", len(h.created))
	}
}

func TestWebPreviewManagerConcurrentRaceSafety(t *testing.T) {
	h := newPreviewTestHarness("linux")
	h.mgr.idleTTL = 5 * time.Millisecond
	h.mgr.afterFunc = func(d time.Duration, fn func()) previewTimer {
		return time.AfterFunc(d, fn)
	}
	var uiMu sync.Mutex
	h.mgr.invokeSync = func(fn func()) {
		uiMu.Lock()
		defer uiMu.Unlock()
		fn()
	}
	h.mgr.invokeAsync = func(fn func()) {
		go func() {
			uiMu.Lock()
			defer uiMu.Unlock()
			fn()
		}()
	}

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for j := range 20 {
				if (id+j)%3 == 0 {
					_ = h.mgr.Open(context.Background(), "https://example.com/a", "A")
				} else if (id+j)%3 == 1 {
					_ = h.mgr.Close(context.Background())
				} else {
					h.mgr.runSync(h.mgr.RefreshLocaleOnUI)
				}
				time.Sleep(time.Millisecond)
			}
		}(i)
	}
	wg.Wait()
	time.Sleep(15 * time.Millisecond)
	h.mgr.runSync(h.mgr.DestroyOnUI)
}

func TestWebPreviewWindowClosingDefensiveHideAndFullscreenDestroyWhileHidden(t *testing.T) {
	t.Run("normal hidden window hides again on user close without resetting idle timer", func(t *testing.T) {
		h := newPreviewTestHarness("darwin")
		if err := h.mgr.Open(context.Background(), "https://example.com/session", "Private session"); err != nil {
			t.Fatalf("Open: %v", err)
		}
		win := h.created[0]

		// 首次用户关闭进入软隐藏。
		ev1 := application.NewWindowEvent()
		win.triggerHook(events.Common.WindowClosing, ev1)
		if !ev1.IsCancelled() {
			t.Fatal("expected initial WindowClosing to cancel native destroy")
		}
		win.resetCalls()
		focusBefore := h.focusMainCt
		timersBefore := len(h.timers)
		h.mgr.mu.Lock()
		idleTokenBefore := h.mgr.idleToken
		h.mgr.mu.Unlock()

		// 软隐藏态下若窗口再次触发用户关闭（如被系统或运行时重新显示），必须兜底 Hide 并聚焦主窗，
		// 且不重复导航 about:blank、不重置 15 分钟空闲计时器。
		ev2 := application.NewWindowEvent()
		win.triggerHook(events.Common.WindowClosing, ev2)
		if !ev2.IsCancelled() {
			t.Fatal("expected defensive WindowClosing to cancel native destroy and hide")
		}
		if got := win.snapshotCalls(); !slices.Equal(got, []string{"Hide"}) {
			t.Fatalf("unexpected calls on defensive hide: got %v, want [Hide]", got)
		}
		if h.focusMainCt != focusBefore+1 {
			t.Fatalf("expected main window focus on user close, got %d -> %d", focusBefore, h.focusMainCt)
		}
		if len(h.timers) != timersBefore {
			t.Fatalf("defensive hide must not reset idle timer: got %d, want %d", len(h.timers), timersBefore)
		}
		if len(h.timers) == 0 || h.timers[0].isStopped() {
			t.Fatal("defensive hide must keep existing idle timer active")
		}
		h.mgr.mu.Lock()
		idleTokenAfter := h.mgr.idleToken
		h.mgr.mu.Unlock()
		if idleTokenAfter != idleTokenBefore {
			t.Fatalf("defensive hide must not advance idleToken: got %d, want %d", idleTokenAfter, idleTokenBefore)
		}

		// 程序侧 Close() 在隐藏态下仍保持幂等无副作用。
		win.resetCalls()
		if err := h.mgr.Close(context.Background()); err != nil {
			t.Fatalf("programmatic Close: %v", err)
		}
		if got := win.snapshotCalls(); len(got) != 0 {
			t.Fatalf("programmatic Close while hidden must remain no-op, got %v", got)
		}
	})

	t.Run("fullscreen hidden window downgrades to destroy on user close", func(t *testing.T) {
		h := newPreviewTestHarness("darwin")
		if err := h.mgr.Open(context.Background(), "https://example.com/session", "Private session"); err != nil {
			t.Fatalf("Open: %v", err)
		}
		win := h.created[0]

		ev1 := application.NewWindowEvent()
		win.triggerHook(events.Common.WindowClosing, ev1)
		if !ev1.IsCancelled() || win.closed {
			t.Fatalf("expected soft hide on first close, closed=%v", win.closed)
		}

		win.mu.Lock()
		win.fullscreen = true
		win.mu.Unlock()

		ev2 := application.NewWindowEvent()
		win.triggerHook(events.Common.WindowClosing, ev2)
		if !win.closed || h.mgr.current != nil {
			t.Fatalf("expected fullscreen hidden window to destroy on user close (closed=%v, current=%v)", win.closed, h.mgr.current)
		}
	})
}
