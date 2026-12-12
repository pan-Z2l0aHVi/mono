package main

import (
	"slices"
	"sync/atomic"
	"testing"
	"unsafe"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestWebPreviewWindowOptionsForPlatforms(t *testing.T) {
	macOpts := webPreviewWindowOptionsFor("darwin", "Docs", 960, 680, 360, 320, true)
	if macOpts.Frameless {
		t.Fatalf("darwin preview window must use MacTitleBarHiddenInset, not Frameless")
	}
	if macOpts.Mac.TitleBar != application.MacTitleBarHiddenInset {
		t.Fatalf("darwin TitleBar = %v, want MacTitleBarHiddenInset", macOpts.Mac.TitleBar)
	}
	if macOpts.URL != "/web-preview" || macOpts.Name != webPreviewWindowName {
		t.Fatalf("unexpected mac URL/Name: %q / %q", macOpts.URL, macOpts.Name)
	}

	winOpts := webPreviewWindowOptionsFor("windows", "Docs", 960, 680, 360, 320, false)
	if !winOpts.Frameless || !winOpts.Windows.NonClientRegionSupport {
		t.Fatalf("windows preview window must enable Frameless + NonClientRegionSupport")
	}

	linuxOpts := webPreviewWindowOptionsFor("linux", "Docs", 960, 680, 360, 320, true)
	if !linuxOpts.Frameless || linuxOpts.UseApplicationMenu {
		t.Fatalf("linux preview window must enable Frameless and disable application menu")
	}
}

func TestActiveTabHasVisibleContent(t *testing.T) {
	snap := webbrowser.BrowserSnapshot{
		Visible:     true,
		ActiveTabID: "tab-1",
		Tabs: []webbrowser.TabState{
			{ID: "tab-1", Status: webbrowser.TabStatusReady},
		},
	}
	if !activeTabHasVisibleContent(snap) {
		t.Fatalf("expected ready tab content visible")
	}

	snap.Tabs[0].Status = webbrowser.TabStatusError
	if activeTabHasVisibleContent(snap) {
		t.Fatalf("expected error tab to hide native child container and expose Chrome error page")
	}

	snap.Visible = false
	snap.Tabs[0].Status = webbrowser.TabStatusReady
	if activeTabHasVisibleContent(snap) {
		t.Fatalf("expected hidden window to report content not visible")
	}
}

func TestCollectBlockedPreviewOrigins(t *testing.T) {
	got := collectBlockedPreviewOrigins(
		"/media/source/s1",
		"http://127.0.0.1:45678/media/source/s1",
		"HTTP://127.0.0.1:45678/other",
		"http://localhost:9245/",
		"not-a-url",
		"",
	)
	want := []string{
		"http://127.0.0.1:45678",
		"http://localhost:9245",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("collectBlockedPreviewOrigins = %v, want %v", got, want)
	}
}

type threadCheckingPreviewHost struct {
	onUIThread     *atomic.Bool
	closeAllCalled bool
	setPinnedFalse bool
	violation      string
}

func (h *threadCheckingPreviewHost) checkUI(op string) {
	if !h.onUIThread.Load() && h.violation == "" {
		h.violation = op + " called off UI thread"
	}
}

func (h *threadCheckingPreviewHost) SyncBoundsToParent(unsafe.Pointer, int, int, int) (bool, error) {
	return false, nil
}
func (h *threadCheckingPreviewHost) SetPinned(pinned bool, _ unsafe.Pointer) error {
	h.checkUI("SetPinned")
	if !pinned {
		h.setPinnedFalse = true
	}
	return nil
}
func (h *threadCheckingPreviewHost) SetDarkAppearance(bool) error   { return nil }
func (h *threadCheckingPreviewHost) SetContentVisible(bool) error   { return nil }
func (h *threadCheckingPreviewHost) CreateTab(string, string) error { return nil }
func (h *threadCheckingPreviewHost) ActivateTab(string) error       { return nil }
func (h *threadCheckingPreviewHost) CloseTab(string) error          { return nil }
func (h *threadCheckingPreviewHost) CloseAllTabs() error {
	h.checkUI("CloseAllTabs")
	h.closeAllCalled = true
	return nil
}
func (h *threadCheckingPreviewHost) Navigate(string, string) error { return nil }
func (h *threadCheckingPreviewHost) GoBack(string) error           { return nil }
func (h *threadCheckingPreviewHost) GoForward(string) error        { return nil }
func (h *threadCheckingPreviewHost) Reload(string) error           { return nil }
func (h *threadCheckingPreviewHost) Stop(string) error             { return nil }
func (h *threadCheckingPreviewHost) AdjustZoom(string, int) error  { return nil }
func (h *threadCheckingPreviewHost) Destroy() error                { return nil }

func TestWebPreviewWindowClosingDispatchesHostTeardownOnUIThread(t *testing.T) {
	var appPtr atomic.Pointer[application.App]
	var winPtr atomic.Pointer[windowSlot]
	mgr := newWebPreviewManager(&appPtr, &winPtr, t.TempDir(), "test.scope", nil, nil)

	var onUIThread atomic.Bool
	mgr.invokeSync = func(fn func()) {
		onUIThread.Store(true)
		defer onUIThread.Store(false)
		fn()
	}
	host := &threadCheckingPreviewHost{onUIThread: &onUIThread}
	mgr.host = host
	mgr.session.Open("https://example.com", "Example", "res-1")

	cancelled := false
	// Simulate Wails WindowClosing hook firing on a background goroutine (onUIThread == false).
	mgr.handleWindowClosing(func() { cancelled = true })

	if !cancelled {
		t.Fatalf("expected WindowClosing to cancel native close when not destroying")
	}
	if host.violation != "" {
		t.Fatalf("native host teardown violated UI thread contract: %s", host.violation)
	}
	if !host.closeAllCalled || !host.setPinnedFalse {
		t.Fatalf("expected CloseAllTabs and SetPinned(false) to be invoked, got closeAll=%v setPinnedFalse=%v", host.closeAllCalled, host.setPinnedFalse)
	}
	if snap := mgr.session.Snapshot(); snap.Visible || len(snap.Tabs) != 0 {
		t.Fatalf("expected session hidden and cleared, got %+v", snap)
	}

	// When destroying=true, WindowClosing must pass through without cancelling or calling invokeSync.
	mgr.destroying = true
	cancelled = false
	host.closeAllCalled = false
	mgr.handleWindowClosing(func() { cancelled = true })
	if cancelled || host.closeAllCalled {
		t.Fatalf("expected destroying WindowClosing to pass through without cancel or teardown")
	}
}
