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
	"unsafe"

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
	width       int
	height      int
	x           int
	y           int
	minimised   bool
	fullscreen  bool
	screen      *application.Screen
	screenErr   error
	closed      bool
	hooks       map[events.WindowEventType][]func(*application.WindowEvent)
	windowEvs   map[events.WindowEventType][]func(*application.WindowEvent)
	onCloseHook bool
	onNewWindow func(targetURL string)
	hookCleaned bool
}

func newFakePreviewWindow(opts application.WebviewWindowOptions) *fakePreviewWindow {
	return &fakePreviewWindow{
		opts:      opts,
		width:     opts.Width,
		height:    opts.Height,
		x:         opts.X,
		y:         opts.Y,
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
func (w *fakePreviewWindow) Size() (int, int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.width, w.height
}
func (w *fakePreviewWindow) Position() (int, int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.x, w.y
}
func (w *fakePreviewWindow) SetSize(width, height int) {
	w.mu.Lock()
	w.width = width
	w.height = height
	w.calls = append(w.calls, "SetSize")
	w.mu.Unlock()
}
func (w *fakePreviewWindow) SetMinSize(minW, minH int) { w.record("SetMinSize") }
func (w *fakePreviewWindow) SetPosition(x, y int) {
	w.mu.Lock()
	w.x = x
	w.y = y
	w.calls = append(w.calls, "SetPosition")
	w.mu.Unlock()
}
func (w *fakePreviewWindow) SetRelativePosition(x, y int) {
	w.mu.Lock()
	w.x = x
	w.y = y
	w.calls = append(w.calls, "SetRelativePosition")
	w.mu.Unlock()
}
func (w *fakePreviewWindow) Center() { w.record("Center") }
func (w *fakePreviewWindow) GetScreen() (*application.Screen, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.screen, w.screenErr
}
func (w *fakePreviewWindow) NativeWindow() unsafe.Pointer { return nil }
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
func (w *fakePreviewWindow) triggerNewWindow(targetURL string) {
	w.mu.Lock()
	fn := w.onNewWindow
	w.mu.Unlock()
	if fn != nil {
		fn(targetURL)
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
	h.mgr.invokeDeferred = h.mgr.invokeAsync
	h.mgr.createWindow = func(opts application.WebviewWindowOptions) (previewWindow, error) {
		w := newFakePreviewWindow(opts)
		w.onCloseHook = true
		h.mu.Lock()
		h.created = append(h.created, w)
		h.mu.Unlock()
		return w, nil
	}
	h.mgr.attachNewWindowHook = func(win previewWindow, onNewWindow func(targetURL string)) func() {
		fw, ok := win.(*fakePreviewWindow)
		if !ok {
			return func() {}
		}
		fw.mu.Lock()
		fw.onNewWindow = onNewWindow
		fw.hookCleaned = false
		fw.mu.Unlock()
		return func() {
			fw.mu.Lock()
			fw.onNewWindow = nil
			fw.hookCleaned = true
			fw.mu.Unlock()
		}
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

func TestWebPreviewWindowOptionsUsesNativeTitleBarAndSwipeGestures(t *testing.T) {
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
	if !darwinOpts.Mac.WebviewPreferences.AllowsBackForwardNavigationGestures.IsSet() ||
		!darwinOpts.Mac.WebviewPreferences.AllowsBackForwardNavigationGestures.Get() {
		t.Fatal("expected macOS back/forward navigation gestures enabled")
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
	if !centered.Windows.EnableSwipeGestures {
		t.Fatal("expected Windows swipe gestures enabled")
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
	if !win.closed || !win.hookCleaned {
		t.Fatalf("expected idle TTL to destroy hidden window and cleanup hook, closed=%v hookCleaned=%v", win.closed, win.hookCleaned)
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

	// 场景 0：页面加载完成后用户点 X，异步隐藏执行前极速重开同一个已加载 URL，过期隐藏也必须被 openGen 拦截，且不打断同会话子窗。
	win.triggerHook(events.Mac.WebViewDidFinishNavigation, application.NewWindowEvent())
	evSame := application.NewWindowEvent()
	win.triggerHook(events.Common.WindowClosing, evSame)
	if !evSame.IsCancelled() {
		t.Fatal("user WindowClosing must synchronously cancel close")
	}
	if err := h.mgr.Open(context.Background(), "https://example.com/a", "Page A"); err != nil {
		t.Fatalf("re-Open A: %v", err)
	}
	win.resetCalls()
	h.drainAsync()
	if len(win.snapshotCalls()) != 0 || h.mgr.hidden {
		t.Fatalf("stale WindowClosing must not hide same-URL reopened Page A, got calls=%v hidden=%v", win.snapshotCalls(), h.mgr.hidden)
	}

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
	win.triggerNewWindow("https://example.com/child")
	child := h.created[1]

	h.mgr.ShutdownOnUI()
	if !win.closed || !win.hookCleaned || h.mgr.current != nil {
		t.Fatalf("ShutdownOnUI must destroy primary window and cleanup hook immediately: closed=%v cleaned=%v", win.closed, win.hookCleaned)
	}
	if !child.closed || !child.hookCleaned {
		t.Fatalf("ShutdownOnUI must destroy child window and cleanup hook immediately: closed=%v cleaned=%v", child.closed, child.hookCleaned)
	}
	if err := h.mgr.Open(context.Background(), "https://example.com/b", "Page B"); err == nil {
		t.Fatal("Open after ShutdownOnUI must fail")
	}
	if len(h.created) != 2 {
		t.Fatalf("ShutdownOnUI must prevent reviving new window, created=%d", len(h.created))
	}
}

type trackedPreviewTimer struct {
	t    *time.Timer
	done func()
}

func (tt *trackedPreviewTimer) Stop() bool {
	if tt.t.Stop() {
		tt.done()
		return true
	}
	return false
}

func TestWebPreviewManagerConcurrentRaceSafety(t *testing.T) {
	h := newPreviewTestHarness("linux")
	h.mgr.idleTTL = 5 * time.Millisecond
	var asyncWG sync.WaitGroup
	h.mgr.afterFunc = func(d time.Duration, fn func()) previewTimer {
		var once sync.Once
		done := func() { once.Do(asyncWG.Done) }
		asyncWG.Add(1)
		timer := time.AfterFunc(d, func() {
			defer done()
			fn()
		})
		return &trackedPreviewTimer{t: timer, done: done}
	}
	var uiMu sync.Mutex
	h.mgr.invokeSync = func(fn func()) {
		uiMu.Lock()
		defer uiMu.Unlock()
		fn()
	}
	h.mgr.invokeAsync = func(fn func()) {
		asyncWG.Add(1)
		go func() {
			defer asyncWG.Done()
			uiMu.Lock()
			defer uiMu.Unlock()
			fn()
		}()
	}

	var wg sync.WaitGroup
	t.Cleanup(func() {
		wg.Wait()
		h.mgr.runSync(h.mgr.DestroyOnUI)
		asyncWG.Wait()
	})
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
	h.mgr.runSync(h.mgr.DestroyOnUI)
	asyncWG.Wait()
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

func TestWebPreviewChildWindowsSpawnRecursivelyOffsetAndFilterSchemes(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	if err := h.mgr.Open(context.Background(), "https://wallhaven.cc/toplist", "Wallhaven"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	primary := h.created[0]
	px, py := primary.Position()
	pw, ph := primary.Size()

	// 非法协议必须被忽略，不创建子窗口。
	for _, bad := range []string{"", "   ", "javascript:alert(1)", "file:///etc/passwd", "wails://localhost/", "mailto:test@example.com"} {
		primary.triggerNewWindow(bad)
	}
	if len(h.created) != 1 {
		t.Fatalf("disallowed URLs must not spawn child windows, got %d windows", len(h.created))
	}

	// 从主预览窗打开第 1 个派生子窗：相对主窗右下偏移 +24px。
	primary.triggerNewWindow("https://wallhaven.cc/w/abc123")
	if len(h.created) != 2 {
		t.Fatalf("expected 1 child window spawned, total=%d", len(h.created))
	}
	child1 := h.created[1]
	if child1.opts.Name != "web-preview-child-1" {
		t.Fatalf("unexpected child1 name: %q", child1.opts.Name)
	}
	if child1.opts.URL != "https://wallhaven.cc/w/abc123" {
		t.Fatalf("unexpected child1 url: %q", child1.opts.URL)
	}
	if child1.opts.Title != "加载中… · wallhaven.cc" {
		t.Fatalf("unexpected child1 title: %q", child1.opts.Title)
	}
	c1x, c1y := child1.Position()
	c1w, c1h := child1.Size()
	if c1x != px+webPreviewChildOffset || c1y != py+webPreviewChildOffset || c1w != pw || c1h != ph {
		t.Fatalf("unexpected child1 bounds: pos=(%d,%d) size=(%d,%d), want pos=(%d,%d) size=(%d,%d)",
			c1x, c1y, c1w, c1h, px+webPreviewChildOffset, py+webPreviewChildOffset, pw, ph)
	}

	// 子窗加载完成更新标题；语言切换时刷新仍处于加载态的子窗标题。
	child1.triggerHook(events.Mac.WebViewDidFinishNavigation, application.NewWindowEvent())
	if got := child1.titles[len(child1.titles)-1]; got != "wallhaven.cc" {
		t.Fatalf("expected child1 loaded title wallhaven.cc, got %q", got)
	}

	// 从 child1 递归打开 child2，再从主窗打开 child3（验证无硬性数量限制）。
	child1.triggerNewWindow("https://images.example.org/full/1.png")
	primary.triggerNewWindow("https://images.example.org/full/2.png")
	if len(h.created) != 4 {
		t.Fatalf("expected 3 child windows spawned recursively, total=%d", len(h.created))
	}
	child2 := h.created[2]
	c2x, c2y := child2.Position()
	if c2x != c1x+webPreviewChildOffset || c2y != c1y+webPreviewChildOffset {
		t.Fatalf("child2 should cascade from child1: got (%d,%d), want (%d,%d)", c2x, c2y, c1x+webPreviewChildOffset, c1y+webPreviewChildOffset)
	}

	h.locale = i18n.En
	h.mgr.RefreshLocaleOnUI()
	if got := child2.titles[len(child2.titles)-1]; got != "Loading… · images.example.org" {
		t.Fatalf("expected child2 locale refreshed to English, got %q", got)
	}

	// 单独关闭 child1：不取消关闭，只摘除并清理 child1 的原生 hook，不影响主窗和其他子窗。
	ev := application.NewWindowEvent()
	child1.triggerHook(events.Common.WindowClosing, ev)
	if ev.IsCancelled() {
		t.Fatal("child window closing must not be cancelled (ephemeral destroy)")
	}
	if !child1.hookCleaned {
		t.Fatal("child1 hook should be cleaned up on close")
	}
	h.mgr.mu.Lock()
	remaining := len(h.mgr.children)
	h.mgr.mu.Unlock()
	if remaining != 2 {
		t.Fatalf("expected 2 remaining child windows after closing child1, got %d", remaining)
	}
}

func TestWebPreviewChildWindowsCloseWithPrimaryCloseOrResourceSwitch(t *testing.T) {
	t.Run("same-URL reopen preserves children while switching resource closes all children", func(t *testing.T) {
		h := newPreviewTestHarness("darwin")
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-a", "Resource A"); err != nil {
			t.Fatalf("Open A: %v", err)
		}
		primary := h.created[0]
		primary.triggerHook(events.Mac.WebViewDidFinishNavigation, application.NewWindowEvent())

		primary.triggerNewWindow("https://example.com/detail-1")
		primary.triggerNewWindow("https://example.com/detail-2")
		child1, child2 := h.created[1], h.created[2]

		// 重复打开同一资源（已加载完成）：只聚焦主窗，不关闭当前资源的子窗口。
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-a", "Resource A"); err != nil {
			t.Fatalf("re-Open A: %v", err)
		}
		if child1.closed || child2.closed {
			t.Fatal("reopening the same loaded resource must not close its child windows")
		}

		// 切换到另一个资源 B：立即关闭并清理所有旧资源的派生子窗口。
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-b", "Resource B"); err != nil {
			t.Fatalf("Open B: %v", err)
		}
		if !child1.closed || !child2.closed || !child1.hookCleaned || !child2.hookCleaned {
			t.Fatalf("switching resource must close and cleanup all child windows: c1=(%v,%v) c2=(%v,%v)",
				child1.closed, child1.hookCleaned, child2.closed, child2.hookCleaned)
		}
		if primary.closed {
			t.Fatal("primary preview window must be reused, not destroyed, on resource switch")
		}
	})

	t.Run("closing primary preview hides primary and destroys all children", func(t *testing.T) {
		h := newPreviewTestHarness("darwin")
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-a", "Resource A"); err != nil {
			t.Fatalf("Open A: %v", err)
		}
		primary := h.created[0]
		primary.triggerNewWindow("https://example.com/detail-1")
		child1 := h.created[1]

		if err := h.mgr.Close(context.Background()); err != nil {
			t.Fatalf("Close: %v", err)
		}
		if primary.closed || !h.mgr.hidden {
			t.Fatalf("primary window should soft-hide, got closed=%v hidden=%v", primary.closed, h.mgr.hidden)
		}
		if !child1.closed || !child1.hookCleaned {
			t.Fatalf("closing primary must destroy child window and cleanup hook, got closed=%v cleaned=%v", child1.closed, child1.hookCleaned)
		}
	})

	t.Run("stale queued child spawn is dropped after resource switch or close", func(t *testing.T) {
		h := newPreviewTestHarness("darwin")
		h.deferAsync = true
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-a", "Resource A"); err != nil {
			t.Fatalf("Open A: %v", err)
		}
		primary := h.created[0]

		// 排队打开子窗，但在异步回调执行前用户切换了资源。
		primary.triggerNewWindow("https://example.com/stale-detail")
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-b", "Resource B"); err != nil {
			t.Fatalf("Open B: %v", err)
		}
		h.drainAsync()
		if len(h.created) != 1 {
			t.Fatalf("stale child spawn after resource switch must be ignored, created=%d", len(h.created))
		}

		// 排队打开子窗，但在异步回调执行前关闭了主预览窗。
		primary.triggerNewWindow("https://example.com/stale-after-close")
		if err := h.mgr.Close(context.Background()); err != nil {
			t.Fatalf("Close: %v", err)
		}
		h.drainAsync()
		if len(h.created) != 1 {
			t.Fatalf("stale child spawn after primary close must be ignored, created=%d", len(h.created))
		}
	})

	t.Run("DestroyOnUI destroys primary and all children together", func(t *testing.T) {
		h := newPreviewTestHarness("linux")
		if err := h.mgr.Open(context.Background(), "https://example.com/resource-a", "Resource A"); err != nil {
			t.Fatalf("Open A: %v", err)
		}
		primary := h.created[0]
		primary.triggerNewWindow("https://example.com/detail-1")
		child1 := h.created[1]

		h.mgr.DestroyOnUI()
		if !primary.closed || !primary.hookCleaned || !child1.closed || !child1.hookCleaned {
			t.Fatalf("DestroyOnUI must close and cleanup primary and children: primary=(%v,%v) child=(%v,%v)",
				primary.closed, primary.hookCleaned, child1.closed, child1.hookCleaned)
		}
	})
}

func TestWebPreviewChildWindowDefersSpawnAvoidsSetSizeAndRunsCleanupOnUI(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	h.deferAsync = true
	if err := h.mgr.Open(context.Background(), "https://example.com/root", "Root"); err != nil {
		t.Fatalf("Open: %v", err)
	}
	primary := h.created[0]

	// 1. 走生产默认 runDeferredOnUI 路径（不注入 invokeDeferred），验证其通过独立 goroutine
	//    脱离原生回调调用栈后再调用 runAsync；若退回直接调用 m.runAsync，则会在回调返回前同步执行并触发失败。
	h.mgr.invokeDeferred = nil
	callbackReturned := make(chan struct{})
	queuedCh := make(chan func(), 1)
	h.mgr.invokeAsync = func(fn func()) {
		select {
		case <-callbackReturned:
		case <-time.After(time.Second):
			t.Error("runDeferredOnUI must hop off the caller stack before invoking runAsync")
		}
		queuedCh <- fn
	}

	primary.triggerNewWindow("https://example.com/child")
	close(callbackReturned)
	if len(h.created) != 1 {
		t.Fatalf("new-window request must defer child creation, created=%d", len(h.created))
	}
	select {
	case fn := <-queuedCh:
		fn()
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for deferred child spawn callback")
	}
	if len(h.created) != 2 {
		t.Fatalf("expected child window after draining deferred callback, created=%d", len(h.created))
	}

	// 恢复同步队列用于后续 WindowClosing 断言。
	h.mgr.invokeAsync = func(fn func()) {
		h.mu.Lock()
		h.asyncQueue = append(h.asyncQueue, fn)
		h.mu.Unlock()
	}

	child := h.created[1]
	// 2. 子窗使用全局 Position 坐标，不应传 Screen，也不应重复调 SetSize（避免 macOS animate:YES 嵌套 RunLoop）。
	if child.opts.Screen != nil {
		t.Fatalf("child window using global coordinates must not set opts.Screen, got %+v", child.opts.Screen)
	}
	if slices.Contains(child.snapshotCalls(), "SetSize") {
		t.Fatalf("child window must not call redundant SetSize after creation, calls=%v", child.snapshotCalls())
	}

	// 3. 子窗 WindowClosing 在 Wails 后台协程触发，native hook 解绑必须经 runAsync 回到主线程执行。
	ev := application.NewWindowEvent()
	child.triggerHook(events.Common.WindowClosing, ev)
	if ev.IsCancelled() {
		t.Fatal("child window closing must not be cancelled")
	}
	if child.hookCleaned {
		t.Fatal("child hook cleanup must be dispatched onto UI thread via runAsync, not synchronously in WindowClosing")
	}
	h.drainAsync()
	if !child.hookCleaned {
		t.Fatal("child hook cleanup should execute once UI async queue drains")
	}
}

func TestWebPreviewChildWindowOrdersSourceDirectlyBelowWithoutHiding(t *testing.T) {
	h := newPreviewTestHarness("darwin")
	type orderPair struct {
		child  previewWindow
		source previewWindow
		calls  []string
	}
	var pairs []orderPair
	h.mgr.orderChildAboveSource = func(child, source previewWindow) {
		var calls []string
		if fw, ok := child.(*fakePreviewWindow); ok {
			calls = fw.snapshotCalls()
		}
		pairs = append(pairs, orderPair{child: child, source: source, calls: calls})
	}

	if err := h.mgr.Open(context.Background(), "https://wallhaven.cc/w/8g81rj", "Wallhaven"); err != nil {
		t.Fatalf("Open primary failed: %v", err)
	}
	primary := h.created[0]
	primary.triggerNewWindow("https://w.wallhaven.cc/full/8g/wallhaven-8g81rj.png")
	h.drainAsync()

	if len(h.created) != 2 {
		t.Fatalf("expected child window to be created, got %d", len(h.created))
	}
	child1 := h.created[1]
	child1.triggerNewWindow("https://example.com/nested")
	h.drainAsync()

	if len(h.created) != 3 {
		t.Fatalf("expected nested child window to be created, got %d", len(h.created))
	}
	child2 := h.created[2]

	if len(pairs) != 2 {
		t.Fatalf("expected 2 relative ordering calls, got %d", len(pairs))
	}
	if pairs[0].child != child1 || pairs[0].source != primary {
		t.Fatalf("first child ordering mismatch: got (%v, %v)", pairs[0].child, pairs[0].source)
	}
	if pairs[1].child != child2 || pairs[1].source != child1 {
		t.Fatalf("second child ordering mismatch: got (%v, %v)", pairs[1].child, pairs[1].source)
	}
	for i, p := range pairs {
		showIdx := slices.Index(p.calls, "Show")
		focusIdx := slices.Index(p.calls, "Focus")
		if showIdx < 0 || focusIdx < 0 || showIdx > focusIdx {
			t.Fatalf("pair %d expected Show then Focus before ordering, calls=%v", i, p.calls)
		}
	}
	if slices.Contains(primary.snapshotCalls(), "Hide") || slices.Contains(primary.snapshotCalls(), "Close") {
		t.Fatalf("primary window must not be hidden or closed when spawning child, calls=%v", primary.snapshotCalls())
	}
	if slices.Contains(child1.snapshotCalls(), "Hide") || slices.Contains(child1.snapshotCalls(), "Close") {
		t.Fatalf("source child window must not be hidden or closed when spawning nested child, calls=%v", child1.snapshotCalls())
	}
}
