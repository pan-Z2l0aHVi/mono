package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"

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

type stubMCPOSBackend struct {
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

func (s *stubMCPOSBackend) OpenExternal(_ context.Context, target string) error {
	s.openTarget = target
	return s.openErr
}

func (s *stubMCPOSBackend) ShowInFileManager(_ context.Context, filePath string) error {
	s.revealPath = filePath
	return s.revealErr
}

func (s *stubMCPOSBackend) SetWallpaperWithFetcher(_ context.Context, location string, isRemote bool, fetcher nativeService.StreamFetcher) error {
	s.wallpaperLocation = location
	s.wallpaperIsRemote = isRemote
	s.wallpaperFetcher = fetcher
	return s.wallpaperErr
}

func (s *stubMCPOSBackend) DefaultOpenWith(_ context.Context, target string) (string, error) {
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

func TestMCPOSAdapterSetWallpaperMapsConstraintErrors(t *testing.T) {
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
			backend := &stubMCPOSBackend{wallpaperErr: tc.backendErr}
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

func TestMCPOSAdapterDelegatesOtherActions(t *testing.T) {
	backend := &stubMCPOSBackend{defaultOpenApp: "Preview.app"}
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
