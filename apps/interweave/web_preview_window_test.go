package main

import (
	"slices"
	"testing"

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
