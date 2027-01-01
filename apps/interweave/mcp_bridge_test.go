package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"testing"
	"time"

	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
)

type stubMCPSettingsBackend struct {
	current      settings.Settings
	lastPatch    settings.SettingsPatch
	updateResp   settings.Snapshot
	updateErr    error
	updateCalled bool
}

func (s *stubMCPSettingsBackend) CurrentSettings() settings.Settings {
	return s.current
}

func (s *stubMCPSettingsBackend) UpdateSettingsStrict(_ context.Context, patch settings.SettingsPatch) (settings.Snapshot, error) {
	s.updateCalled = true
	s.lastPatch = patch
	if s.updateErr != nil {
		return settings.Snapshot{}, s.updateErr
	}
	return s.updateResp, nil
}

type stubOSBackend struct {
	openTarget        string
	openErr           error
	revealPath        string
	revealErr         error
	wallpaperLocation string
	wallpaperIsRemote bool
	wallpaperFetcher  nativeService.StreamFetcher
	wallpaperErr      error
	defaultOpenTarget string
	defaultOpenApp    string
	defaultOpenErr    error
}

func (s *stubOSBackend) OpenExternal(_ context.Context, target string) error {
	s.openTarget = target
	return s.openErr
}

func (s *stubOSBackend) ShowInFileManager(_ context.Context, filePath string) error {
	s.revealPath = filePath
	return s.revealErr
}

func (s *stubOSBackend) SetWallpaperWithFetcher(_ context.Context, location string, isRemote bool, fetcher nativeService.StreamFetcher) error {
	s.wallpaperLocation = location
	s.wallpaperIsRemote = isRemote
	s.wallpaperFetcher = fetcher
	return s.wallpaperErr
}

func (s *stubOSBackend) DefaultOpenWith(_ context.Context, target string) (string, error) {
	s.defaultOpenTarget = target
	return s.defaultOpenApp, s.defaultOpenErr
}

func TestToSettingsMCPStatusMapsAllFields(t *testing.T) {
	in := interweaveMCP.Status{
		State:       interweaveMCP.StateRunning,
		ListenAddr:  "127.0.0.1:38415",
		DesiredPort: 38415,
		LastError:   "none",
		UpdatedAt:   "2026-12-01T00:00:00Z",
	}
	got := toSettingsMCPStatus(in)
	want := settings.MCPStatus{
		State:       settings.MCPStateRunning,
		ListenAddr:  "127.0.0.1:38415",
		DesiredPort: 38415,
		LastError:   "none",
		UpdatedAt:   "2026-12-01T00:00:00Z",
	}
	if got != want {
		t.Fatalf("toSettingsMCPStatus() = %+v, want %+v", got, want)
	}
}

func TestMCPSettingsAdapterReadProjectsWhitelist(t *testing.T) {
	backend := &stubMCPSettingsBackend{
		current: settings.Settings{
			Locale:                settings.LocaleZhCN,
			Appearance:            settings.AppearanceDark,
			Accent:                "#3b82f6",
			ReducedMotion:         true,
			MinimizeToTrayOnClose: true,
			Zoom:                  110,
			MCPEnabled:            true,
			MCPPort:               38415,
		},
	}
	adapter := mcpSettingsAdapter{service: backend}

	got := adapter.Read()
	want := interweaveMCP.SettingsSnapshot{
		Locale:                "zh-CN",
		Appearance:            "dark",
		Accent:                "#3b82f6",
		ReducedMotion:         true,
		MinimizeToTrayOnClose: true,
		Zoom:                  110,
	}
	if got != want {
		t.Fatalf("Read() = %+v, want %+v", got, want)
	}
}

func TestMCPSettingsAdapterUpdateConvertsPatchAndSnapshot(t *testing.T) {
	locale := "en"
	appearance := "light"
	accent := "#10b981"
	reducedMotion := false
	minimize := true
	zoom := 125

	backend := &stubMCPSettingsBackend{
		updateResp: settings.Snapshot{
			Locale:                settings.LocaleEn,
			Appearance:            settings.AppearanceLight,
			Accent:                accent,
			ReducedMotion:         reducedMotion,
			MinimizeToTrayOnClose: minimize,
			Zoom:                  zoom,
			MCPEnabled:            true,
			MCPPort:               38415,
		},
	}
	adapter := mcpSettingsAdapter{service: backend}

	got, err := adapter.Update(context.Background(), interweaveMCP.SettingsPatchInput{
		Locale:                &locale,
		Appearance:            &appearance,
		Accent:                &accent,
		ReducedMotion:         &reducedMotion,
		MinimizeToTrayOnClose: &minimize,
		Zoom:                  &zoom,
	})
	if err != nil {
		t.Fatalf("Update() unexpected error: %v", err)
	}
	if !backend.updateCalled {
		t.Fatal("expected UpdateSettingsStrict to be called")
	}
	if backend.lastPatch.Locale == nil || *backend.lastPatch.Locale != settings.LocaleEn {
		t.Fatalf("expected Locale patch %q, got %v", settings.LocaleEn, backend.lastPatch.Locale)
	}
	if backend.lastPatch.Appearance == nil || *backend.lastPatch.Appearance != settings.AppearanceLight {
		t.Fatalf("expected Appearance patch %q, got %v", settings.AppearanceLight, backend.lastPatch.Appearance)
	}
	if backend.lastPatch.Accent == nil || *backend.lastPatch.Accent != accent {
		t.Fatalf("expected Accent patch %q, got %v", accent, backend.lastPatch.Accent)
	}
	if backend.lastPatch.ReducedMotion == nil || *backend.lastPatch.ReducedMotion != reducedMotion {
		t.Fatalf("expected ReducedMotion patch %v, got %v", reducedMotion, backend.lastPatch.ReducedMotion)
	}
	if backend.lastPatch.MinimizeToTrayOnClose == nil || *backend.lastPatch.MinimizeToTrayOnClose != minimize {
		t.Fatalf("expected MinimizeToTrayOnClose patch %v, got %v", minimize, backend.lastPatch.MinimizeToTrayOnClose)
	}
	if backend.lastPatch.Zoom == nil || *backend.lastPatch.Zoom != zoom {
		t.Fatalf("expected Zoom patch %d, got %v", zoom, backend.lastPatch.Zoom)
	}
	if backend.lastPatch.MCPEnabled != nil || backend.lastPatch.MCPPort != nil {
		t.Fatalf("expected MCP control fields to stay nil in patch, got %+v", backend.lastPatch)
	}

	want := interweaveMCP.SettingsSnapshot{
		Locale:                "en",
		Appearance:            "light",
		Accent:                accent,
		ReducedMotion:         reducedMotion,
		MinimizeToTrayOnClose: minimize,
		Zoom:                  zoom,
	}
	if got != want {
		t.Fatalf("Update() = %+v, want %+v", got, want)
	}
}

func TestMCPSettingsAdapterUpdateMapsInvalidSettingAndPassesThroughOtherErrors(t *testing.T) {
	t.Run("invalid setting maps to ErrInvalidSettingInput", func(t *testing.T) {
		backend := &stubMCPSettingsBackend{
			updateErr: fmt.Errorf("zoom out of range: %w", settings.ErrInvalidSetting),
		}
		adapter := mcpSettingsAdapter{service: backend}

		_, err := adapter.Update(context.Background(), interweaveMCP.SettingsPatchInput{})
		if !errors.Is(err, interweaveMCP.ErrInvalidSettingInput) {
			t.Fatalf("expected errors.Is(err, ErrInvalidSettingInput), got %v", err)
		}
		if !strings.Contains(err.Error(), "zoom out of range") {
			t.Fatalf("expected wrapped error message to preserve details, got %q", err.Error())
		}
	})

	t.Run("non-validation error passes through unchanged", func(t *testing.T) {
		ioErr := errors.New("disk full")
		backend := &stubMCPSettingsBackend{updateErr: ioErr}
		adapter := mcpSettingsAdapter{service: backend}

		_, err := adapter.Update(context.Background(), interweaveMCP.SettingsPatchInput{})
		if !errors.Is(err, ioErr) {
			t.Fatalf("expected passthrough error %v, got %v", ioErr, err)
		}
		if errors.Is(err, interweaveMCP.ErrInvalidSettingInput) {
			t.Fatalf("unexpected ErrInvalidSettingInput wrap for %v", err)
		}
	})
}

func TestMcpOSAdapterSetWallpaperMapsConstraintErrors(t *testing.T) {
	cases := []struct {
		name           string
		backendErr     error
		wantConstraint bool
	}{
		{name: "too large", backendErr: nativeService.ErrWallpaperTooLarge, wantConstraint: true},
		{name: "invalid image", backendErr: fmt.Errorf("decode failed: %w", nativeService.ErrWallpaperInvalidImage), wantConstraint: true},
		{name: "pixel limit", backendErr: nativeService.ErrWallpaperPixelLimit, wantConstraint: true},
		{name: "other os error", backendErr: errors.New("permission denied"), wantConstraint: false},
		{name: "success", backendErr: nil, wantConstraint: false},
	}

	fakeFetcher := func(_ context.Context, _ string) (io.ReadCloser, error) {
		return nil, nil
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			backend := &stubOSBackend{wallpaperErr: tc.backendErr}
			adapter := mcpOSAdapter{os: backend, fetcher: fakeFetcher}

			err := adapter.SetWallpaper(context.Background(), "https://example.com/wall.png", true)
			if backend.wallpaperLocation != "https://example.com/wall.png" || !backend.wallpaperIsRemote {
				t.Fatalf("unexpected forwarded args: location=%q isRemote=%v", backend.wallpaperLocation, backend.wallpaperIsRemote)
			}
			if backend.wallpaperFetcher == nil {
				t.Fatal("expected fetcher to be forwarded to SetWallpaperWithFetcher")
			}
			if tc.backendErr == nil {
				if err != nil {
					t.Fatalf("expected nil error, got %v", err)
				}
				return
			}
			if tc.wantConstraint {
				if !errors.Is(err, interweaveMCP.ErrOSActionConstraint) {
					t.Fatalf("expected ErrOSActionConstraint, got %v", err)
				}
			} else {
				if errors.Is(err, interweaveMCP.ErrOSActionConstraint) {
					t.Fatalf("did not expect ErrOSActionConstraint for %v", err)
				}
				if !errors.Is(err, tc.backendErr) {
					t.Fatalf("expected passthrough error %v, got %v", tc.backendErr, err)
				}
			}
		})
	}
}

func TestMcpOSAdapterDelegatesOtherActions(t *testing.T) {
	backend := &stubOSBackend{defaultOpenApp: "Preview.app"}
	adapter := mcpOSAdapter{os: backend}

	if err := adapter.OpenExternal(context.Background(), "https://example.com"); err != nil {
		t.Fatalf("OpenExternal: %v", err)
	}
	if backend.openTarget != "https://example.com" {
		t.Fatalf("OpenExternal target = %q", backend.openTarget)
	}

	if err := adapter.ShowInFileManager(context.Background(), "/tmp/a.png"); err != nil {
		t.Fatalf("ShowInFileManager: %v", err)
	}
	if backend.revealPath != "/tmp/a.png" {
		t.Fatalf("ShowInFileManager path = %q", backend.revealPath)
	}

	app, err := adapter.DefaultOpenWith(context.Background(), "/tmp/a.png")
	if err != nil {
		t.Fatalf("DefaultOpenWith: %v", err)
	}
	if backend.defaultOpenTarget != "/tmp/a.png" || app != "Preview.app" {
		t.Fatalf("DefaultOpenWith target=%q app=%q", backend.defaultOpenTarget, app)
	}
}

func TestMcpUIViewBridge_WindowGenerationAndPendingSeqTTL(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	hasWin := true
	var emitted []libraryService.UIFilterCommandDTO
	bridge := newMcpUIViewBridge(
		func() bool { return hasWin },
		func(cmd libraryService.UIFilterCommandDTO) bool {
			emitted = append(emitted, cmd)
			return true
		},
	)
	bridge.now = func() time.Time { return now }

	// Unsynced window: ApplyFilter returns false and does not mutate state
	bridge.OnWindowCreated()
	if bridge.ApplyFilter("library", interweaveMCP.UIFilterCriteria{Query: "nope"}) {
		t.Fatalf("expected ApplyFilter=false before first frontend sync")
	}

	// First frontend sync sets stateSynced=true
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "init"},
	})
	st := bridge.GetViewState()
	if !st.WindowAvailable || !st.StateSynced || st.Library.Query != "init" {
		t.Fatalf("unexpected synced state: %+v", st)
	}

	// ApplyFilter emits seq=1, optimistically updates state
	if !bridge.ApplyFilter("gallery", interweaveMCP.UIFilterCriteria{Kind: "image", Query: "cat"}) {
		t.Fatalf("expected ApplyFilter=true")
	}
	if len(emitted) != 1 || emitted[0].WindowGeneration != 1 || emitted[0].CommandSeq != 1 {
		t.Fatalf("unexpected emitted cmd: %+v", emitted)
	}
	if got := bridge.GetViewState(); got.ActiveView != "gallery" || got.Gallery.Query != "cat" {
		t.Fatalf("expected optimistic gallery update, got %+v", got)
	}

	// Stale debounced report (seq=0) within 2s TTL is ignored
	now = now.Add(500 * time.Millisecond)
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "stale"},
	})
	if got := bridge.GetViewState(); got.ActiveView != "gallery" || got.Gallery.Query != "cat" {
		t.Fatalf("stale report within TTL should be ignored, got %+v", got)
	}

	// After 2s TTL expires (e.g. dropped event), latest frontend state unlocks pending lock
	now = now.Add(2 * time.Second)
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "recovered"},
	})
	if got := bridge.GetViewState(); got.ActiveView != "library" || got.Library.Query != "recovered" {
		t.Fatalf("expected TTL unlock to accept recovered state, got %+v", got)
	}

	// Subsequent regular frontend reports (still seq=0) must continue to be accepted after TTL recovery
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "user-edit-after-ttl"},
	})
	if got := bridge.GetViewState(); got.ActiveView != "library" || got.Library.Query != "user-edit-after-ttl" {
		t.Fatalf("expected subsequent seq=0 report after TTL recovery to update state, got %+v", got)
	}

	// Next command gets monotonic seq=2; once acked, older out-of-order seq=1 must be rejected
	if !bridge.ApplyFilter("library", interweaveMCP.UIFilterCriteria{Query: "agent-2"}) {
		t.Fatalf("expected second ApplyFilter=true")
	}
	if len(emitted) != 2 || emitted[1].CommandSeq != 2 {
		t.Fatalf("expected monotonic seq=2, got %+v", emitted)
	}
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       2,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "agent-2"},
	})
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       1,
		ActiveView:       "library",
		Library:          libraryService.UILibraryFilterStateDTO{Query: "out-of-order"},
	})
	if got := bridge.GetViewState(); got.Library.Query != "agent-2" {
		t.Fatalf("out-of-order seq=1 after acked seq=2 must be rejected, got %+v", got)
	}

	// Window destroyed & recreated: generation increments to 2, old gen=1 reports dropped
	bridge.OnWindowDestroyed()
	if got := bridge.GetViewState(); got.StateSynced {
		t.Fatalf("expected StateSynced=false after OnWindowDestroyed")
	}
	bridge.OnWindowCreated()
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       99,
		ActiveView:       "gallery",
	})
	if got := bridge.GetViewState(); got.StateSynced {
		t.Fatalf("old windowGeneration=1 report must be ignored after generation=2")
	}

	// Concurrent safety smoke test
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 2,
		CommandSeq:       0,
		ActiveView:       "library",
	})
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = bridge.GetViewState()
			bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
				WindowGeneration: 2,
				CommandSeq:       0,
				ActiveView:       "library",
			})
		}()
	}
	wg.Wait()
}

func TestMcpUIViewBridge_AIFilterSyncAndSummaryTruncation(t *testing.T) {
	var emitted []libraryService.UIFilterCommandDTO
	bridge := newMcpUIViewBridge(
		func() bool { return true },
		func(cmd libraryService.UIFilterCommandDTO) bool {
			emitted = append(emitted, cmd)
			return true
		},
	)
	bridge.OnWindowCreated()
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "gallery",
	})

	// ApplyFilter with AIFilter & UseAIOrder
	if !bridge.ApplyFilter("gallery", interweaveMCP.UIFilterCriteria{
		AIFilter: &interweaveMCP.UIAIFilter{
			ResourceIDs: []string{"r2", "r1"},
			Label:       "这个人的所有图片",
			Description: "按相关度排序",
		},
		UseAIOrder: true,
	}) {
		t.Fatalf("expected ApplyFilter=true")
	}
	if len(emitted) != 1 || emitted[0].Criteria == nil || emitted[0].Criteria.AIFilter == nil || !emitted[0].Criteria.UseAIOrder {
		t.Fatalf("expected emitted cmd with AIFilter and UseAIOrder=true, got %+v", emitted)
	}
	st := bridge.GetViewState()
	if !st.Gallery.UseAIOrder || st.Gallery.AIFilter == nil || len(st.Gallery.AIFilter.ResourceIDs) != 2 || st.Gallery.AIFilter.Label != "这个人的所有图片" {
		t.Fatalf("unexpected optimistic gallery AI filter state: %+v", st.Gallery)
	}

	// Frontend reports >50 resourceIds -> bridge preserves full copy for downstream MCP summarization
	manyIDs := make([]string, 65)
	for i := range manyIDs {
		manyIDs[i] = fmt.Sprintf("res-%02d", i)
	}
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       1,
		ActiveView:       "library",
		Library: libraryService.UILibraryFilterStateDTO{
			AIFilter: &libraryService.UIAIFilterDTO{
				ResourceIDs: manyIDs,
				Label:       "大集合",
			},
			UseAIOrder: true,
		},
	})
	st = bridge.GetViewState()
	if st.Library.AIFilter == nil || len(st.Library.AIFilter.ResourceIDs) != 65 || !st.Library.UseAIOrder {
		t.Fatalf("expected bridge to preserve all 65 resourceIds, got %+v", st.Library)
	}

	// ClearFilter resets AIFilter and UseAIOrder
	if !bridge.ClearFilter("all", false) {
		t.Fatalf("expected ClearFilter=true")
	}
	st = bridge.GetViewState()
	if st.Library.AIFilter != nil || st.Library.UseAIOrder || st.Gallery.AIFilter != nil || st.Gallery.UseAIOrder {
		t.Fatalf("expected ClearFilter to clear aiFilter and useAIOrder on both views, got %+v", st)
	}
}

func TestMcpUIViewBridge_OriginsRoundTrip(t *testing.T) {
	var emitted []libraryService.UIFilterCommandDTO
	bridge := newMcpUIViewBridge(
		func() bool { return true },
		func(cmd libraryService.UIFilterCommandDTO) bool {
			emitted = append(emitted, cmd)
			return true
		},
	)
	bridge.OnWindowCreated()
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		ActiveView:       "library",
		Library: libraryService.UILibraryFilterStateDTO{
			Origin:  "",
			Origins: []string{"manual", "rss"},
		},
		Gallery: libraryService.UIGalleryFilterStateDTO{
			Origin:  "sync_folder",
			Origins: []string{"sync_folder"},
		},
	})
	st := bridge.GetViewState()
	if st.Library.Origin != "" || len(st.Library.Origins) != 2 || st.Library.Origins[0] != "manual" || st.Library.Origins[1] != "rss" {
		t.Fatalf("unexpected library origins state: %+v", st.Library)
	}
	if st.Gallery.Origin != "sync_folder" || len(st.Gallery.Origins) != 1 || st.Gallery.Origins[0] != "sync_folder" {
		t.Fatalf("unexpected gallery origins state: %+v", st.Gallery)
	}

	if !bridge.ApplyFilter("library", interweaveMCP.UIFilterCriteria{
		Origins: []string{"rss", "MANUAL", "rss"},
	}) {
		t.Fatalf("expected ApplyFilter=true")
	}
	if len(emitted) != 1 || emitted[0].Criteria == nil || emitted[0].Criteria.Origin != "" ||
		len(emitted[0].Criteria.Origins) != 2 || emitted[0].Criteria.Origins[0] != "rss" || emitted[0].Criteria.Origins[1] != "manual" {
		t.Fatalf("unexpected emitted origins criteria: %+v", emitted)
	}
	st = bridge.GetViewState()
	if st.Library.Origin != "" || len(st.Library.Origins) != 2 {
		t.Fatalf("unexpected optimistic library origins: %+v", st.Library)
	}

	if !bridge.ClearFilter("all", false) {
		t.Fatalf("expected ClearFilter=true")
	}
	st = bridge.GetViewState()
	if len(st.Library.Origins) != 0 || len(st.Gallery.Origins) != 0 || st.Library.Origin != "" || st.Gallery.Origin != "" {
		t.Fatalf("expected ClearFilter to reset origins on both views, got %+v", st)
	}
}

func TestMcpUIViewBridge_NavigateDrawerAndWebPreviewFallback(t *testing.T) {
	var emitted []libraryService.UIFilterCommandDTO
	webPreviewVisible := true
	bridge := newMcpUIViewBridge(
		func() bool { return true },
		func(cmd libraryService.UIFilterCommandDTO) bool {
			emitted = append(emitted, cmd)
			return true
		},
	)
	bridge.SetWebPreviewChecker(func() bool { return webPreviewVisible })
	bridge.OnWindowCreated()
	bridge.UpdateFromFrontend(libraryService.UIViewStateDTO{
		WindowGeneration: 1,
		CommandSeq:       0,
		ActiveView:       "library",
	})

	// Navigate to settings -> library -> rss
	if !bridge.Navigate("settings", "library", "rss") {
		t.Fatal("expected Navigate(settings) to succeed")
	}
	st := bridge.GetViewState()
	if !st.Settings.Open || st.Settings.Tab != "library" || st.Settings.LibrarySubPage != "rss" {
		t.Fatalf("unexpected optimistic settings state: %+v", st.Settings)
	}

	// Navigate to extensions closes settings optimistically
	if !bridge.Navigate("extensions", "", "") {
		t.Fatal("expected Navigate(extensions) to succeed")
	}
	st = bridge.GetViewState()
	if st.ActiveView != "extensions" || st.Settings.Open {
		t.Fatalf("unexpected optimistic extensions state: activeView=%q settings=%+v", st.ActiveView, st.Settings)
	}

	// OpenDrawer with web_preview surface sets drawer.kind="web_preview"
	if !bridge.OpenDrawer("preview", "res-web-1", "web_preview") {
		t.Fatal("expected OpenDrawer(preview, web_preview) to succeed")
	}
	st = bridge.GetViewState()
	if st.Drawer.Kind != "web_preview" || st.Drawer.ResourceID != "res-web-1" {
		t.Fatalf("unexpected web_preview drawer state: %+v", st.Drawer)
	}

	// When native WebPreview window is closed externally, GetViewState normalizes to none
	webPreviewVisible = false
	st = bridge.GetViewState()
	if st.Drawer.Kind != "none" || st.Drawer.ResourceID != "" {
		t.Fatalf("expected fallback to none when webPreviewVisible=false, got %+v", st.Drawer)
	}

	// CloseDrawer("all") emits close_drawer command
	if !bridge.CloseDrawer("all") {
		t.Fatal("expected CloseDrawer(all) to succeed")
	}
	if len(emitted) != 4 || emitted[3].Action != "close_drawer" || emitted[3].DrawerKind != "all" {
		t.Fatalf("unexpected emitted commands: %+v", emitted)
	}
}
