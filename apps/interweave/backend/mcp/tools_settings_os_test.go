package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type fakeOSExecutor struct {
	mu           sync.Mutex
	opened       []string
	revealed     []string
	wallpapers   []string
	defaultApp   string
	openErr      error
	revealErr    error
	wallpaperErr error
	defaultErr   error
}

func (f *fakeOSExecutor) OpenExternal(_ context.Context, target string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.openErr != nil {
		return f.openErr
	}
	f.opened = append(f.opened, target)
	return nil
}

func (f *fakeOSExecutor) ShowInFileManager(_ context.Context, filePath string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.revealErr != nil {
		return f.revealErr
	}
	f.revealed = append(f.revealed, filePath)
	return nil
}

func (f *fakeOSExecutor) SetWallpaper(_ context.Context, location string, _ bool) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.wallpaperErr != nil {
		return f.wallpaperErr
	}
	f.wallpapers = append(f.wallpapers, location)
	return nil
}

func (f *fakeOSExecutor) DefaultOpenWith(_ context.Context, _ string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.defaultErr != nil {
		return "", f.defaultErr
	}
	if f.defaultApp == "" {
		return "Preview", nil
	}
	return f.defaultApp, nil
}

func newPR2TestServer(t *testing.T, osExec OSExecutor) (*Server, *core.Library, string, *SettingsSnapshot) {
	t.Helper()
	dataDir := t.TempDir()
	rt, err := library.NewRuntime(library.RuntimeOptions{DataDir: dataDir})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	var settingsMu sync.Mutex
	cur := &SettingsSnapshot{
		Locale:                "zh-CN",
		Appearance:            "dark",
		Accent:                "#0088fe",
		ReducedMotion:         false,
		MinimizeToTrayOnClose: true,
		Zoom:                  100,
	}

	srv, err := NewServer(Options{
		Version:        "test",
		Library:        rt.Core(),
		Sync:           rt.SyncCoordinator(),
		DBMaxOpenConns: rt.DBMaxOpenConns(),
		ReadSettings: func() SettingsSnapshot {
			settingsMu.Lock()
			defer settingsMu.Unlock()
			return *cur
		},
		UpdateSettings: func(_ context.Context, patch SettingsPatchInput) (SettingsSnapshot, error) {
			settingsMu.Lock()
			defer settingsMu.Unlock()
			if patch.Locale != nil {
				switch *patch.Locale {
				case "system", "zh-CN", "en":
					cur.Locale = *patch.Locale
				default:
					return SettingsSnapshot{}, fmt.Errorf("%w: unsupported locale %q", ErrInvalidSettingInput, *patch.Locale)
				}
			}
			if patch.Appearance != nil {
				switch *patch.Appearance {
				case "system", "light", "dark":
					cur.Appearance = *patch.Appearance
				default:
					return SettingsSnapshot{}, fmt.Errorf("%w: unsupported appearance %q", ErrInvalidSettingInput, *patch.Appearance)
				}
			}
			if patch.Accent != nil {
				cur.Accent = *patch.Accent
			}
			if patch.ReducedMotion != nil {
				cur.ReducedMotion = *patch.ReducedMotion
			}
			if patch.MinimizeToTrayOnClose != nil {
				cur.MinimizeToTrayOnClose = *patch.MinimizeToTrayOnClose
			}
			if patch.Zoom != nil {
				if *patch.Zoom != 90 && *patch.Zoom != 100 && *patch.Zoom != 110 && *patch.Zoom != 120 {
					return SettingsSnapshot{}, fmt.Errorf("%w: unsupported zoom %d", ErrInvalidSettingInput, *patch.Zoom)
				}
				cur.Zoom = *patch.Zoom
			}
			return *cur, nil
		},
		OS: osExec,
		UI: newFakeUIViewController(true, true, "library"),
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)
	return srv, rt.Core(), "http://" + st.ListenAddr + "/mcp", cur
}

func TestAll38ToolsRegisteredWithExplicitAnnotations(t *testing.T) {
	_, _, endpoint, _ := newPR2TestServer(t, &fakeOSExecutor{})
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-pr2", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	listRes, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools: %v", err)
	}
	if len(listRes.Tools) != 49 {
		t.Fatalf("expected 49 total MCP tools without RSS (38 existing + 6 batch + 2 read/probe + 3 UI control), got %d", len(listRes.Tools))
	}

	byName := make(map[string]*mcpSDK.Tool, len(listRes.Tools))
	for _, tool := range listRes.Tools {
		byName[tool.Name] = tool
		if tool.Annotations == nil || tool.Annotations.DestructiveHint == nil || tool.Annotations.OpenWorldHint == nil {
			t.Errorf("tool %q missing explicit 4-tuple ToolAnnotations", tool.Name)
		}
	}

	pr2Expected := map[string][4]bool{
		"settings_get":                   {true, false, true, false},
		"settings_update":                {false, false, true, false},
		"os_open_resource":               {false, false, false, true},
		"os_reveal_resource":             {false, false, true, true},
		"os_set_wallpaper":               {false, true, true, true},
		"os_get_default_app":             {true, false, true, false},
		"ui_get_view_state":              {true, false, true, false},
		"ui_apply_filter":                {false, false, true, false},
		"ui_clear_filter":                {false, false, true, false},
		"ui_navigate":                    {false, false, true, false},
		"ui_open_drawer":                 {false, false, true, false},
		"ui_close_drawer":                {false, false, true, false},
		"library_get_resources_by_ids":   {true, false, true, false},
		"library_get_bridge_resources":   {true, false, true, false},
		"library_batch_add_tags":         {false, false, true, false},
		"library_batch_remove_tags":      {false, false, true, false},
		"library_batch_delete_resources": {false, true, true, false},
		"library_batch_restore_sources":  {false, true, false, true},
		"library_probe_url_source":       {false, false, true, true},
		"sync_batch_add_exclusion_paths": {false, false, true, false},
	}
	for name, want := range pr2Expected {
		tool, ok := byName[name]
		if !ok {
			t.Fatalf("missing PR2 tool %q", name)
		}
		got := [4]bool{
			tool.Annotations.ReadOnlyHint,
			*tool.Annotations.DestructiveHint,
			tool.Annotations.IdempotentHint,
			*tool.Annotations.OpenWorldHint,
		}
		if got != want {
			t.Errorf("tool %q annotations = %v, want %v", name, got, want)
		}
	}
}

func TestPR2_SettingsGetAndUpdateGuards(t *testing.T) {
	_, _, endpoint, _ := newPR2TestServer(t, &fakeOSExecutor{})
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-pr2", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	// 1. settings_get returns all 6 fields including minimizeToTrayOnClose
	getRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: "settings_get"})
	if err != nil || getRes.IsError {
		t.Fatalf("settings_get failed: err=%v res=%+v", err, getRes)
	}
	var snap SettingsSnapshot
	_ = json.Unmarshal([]byte(getRes.Content[0].(*mcpSDK.TextContent).Text), &snap)
	if !snap.MinimizeToTrayOnClose || snap.Zoom != 100 || snap.Locale != "zh-CN" {
		t.Fatalf("unexpected settings_get snapshot: %+v", snap)
	}

	// 2. Pre-decode guard rejects mcpEnabled & mcpPort with constraint_violation
	for _, key := range []string{"mcpEnabled", "mcpPort"} {
		res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "settings_update",
			Arguments: map[string]any{key: false},
		})
		if err != nil || !res.IsError {
			t.Fatalf("expected IsError for reserved key %q", key)
		}
		ep := decodeToolError(t, res)
		if ep.Code != "constraint_violation" {
			t.Fatalf("reserved key %q: expected constraint_violation, got %q", key, ep.Code)
		}
	}

	// 3. Unknown key -> invalid_argument
	unknownRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "settings_update",
		Arguments: map[string]any{"fooBar": 123},
	})
	if err != nil || !unknownRes.IsError || decodeToolError(t, unknownRes).Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for unknown key, got err=%v res=%+v", err, unknownRes)
	}

	// 4. Invalid zoom preset -> invalid_argument
	badZoomRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "settings_update",
		Arguments: map[string]any{"zoom": 135},
	})
	if err != nil || !badZoomRes.IsError || decodeToolError(t, badZoomRes).Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for invalid zoom, got err=%v res=%+v", err, badZoomRes)
	}

	// 5. Valid partial update succeeds and persists
	updRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "settings_update",
		Arguments: map[string]any{
			"locale":                "en",
			"minimizeToTrayOnClose": false,
			"zoom":                  110,
		},
	})
	if err != nil || updRes.IsError {
		t.Fatalf("settings_update failed: err=%v res=%+v", err, updRes)
	}
	var updated SettingsSnapshot
	_ = json.Unmarshal([]byte(updRes.Content[0].(*mcpSDK.TextContent).Text), &updated)
	if updated.Locale != "en" || updated.MinimizeToTrayOnClose || updated.Zoom != 110 {
		t.Fatalf("unexpected updated settings: %+v", updated)
	}
}

func TestPR2_OSToolsSecurityGuardsAndExecution(t *testing.T) {
	fakeOS := &fakeOSExecutor{defaultApp: "Safari"}
	_, lib, endpoint, _ := newPR2TestServer(t, fakeOS)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-pr2", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	tmpDir := t.TempDir()
	safeImg := filepath.Join(tmpDir, "photo.png")
	scriptFile := filepath.Join(tmpDir, "evil.sh")
	scriptTarget := filepath.Join(tmpDir, "evil_target.sh")
	symlinkToScript := filepath.Join(tmpDir, "disguised.png")
	_ = os.WriteFile(safeImg, []byte("png"), 0o644)
	_ = os.WriteFile(scriptFile, []byte("#!/bin/sh\necho hi"), 0o755)
	_ = os.WriteFile(scriptTarget, []byte("#!/bin/sh\necho hi"), 0o755)
	_ = os.Symlink(scriptTarget, symlinkToScript)

	safeRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeFile, Location: safeImg,
	})
	if err != nil {
		t.Fatalf("create safe resource: %v", err)
	}
	scriptRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeFile, Location: scriptFile,
	})
	if err != nil {
		t.Fatalf("create script resource: %v", err)
	}
	symRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeFile, Location: symlinkToScript,
	})
	if err != nil {
		t.Fatalf("create symlink resource: %v", err)
	}
	urlRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeURL, Location: "https://alice:secret@example.com/pic.png",
	})
	if err != nil {
		t.Fatalf("create url resource: %v", err)
	}

	// 1. os_open_resource allows passive safe image
	openOK, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_open_resource",
		Arguments: map[string]any{"resourceId": safeRes.Resource.ID},
	})
	if err != nil || openOK.IsError {
		t.Fatalf("os_open_resource safe image failed: err=%v res=%+v", err, openOK)
	}

	// 2. os_open_resource blocks .sh AND symlink disguised as .png -> .sh
	for _, id := range []string{scriptRes.Resource.ID, symRes.Resource.ID} {
		blocked, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "os_open_resource",
			Arguments: map[string]any{"resourceId": id},
		})
		if err != nil || !blocked.IsError || decodeToolError(t, blocked).Code != "constraint_violation" {
			t.Fatalf("expected constraint_violation for unsafe file %s, got err=%v res=%+v", id, err, blocked)
		}
	}

	// 3. os_reveal_resource works on file, rejects URL with unsupported_source_kind
	revOK, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_reveal_resource",
		Arguments: map[string]any{"resourceId": safeRes.Resource.ID},
	})
	if err != nil || revOK.IsError {
		t.Fatalf("os_reveal_resource file failed: err=%v res=%+v", err, revOK)
	}
	revURL, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_reveal_resource",
		Arguments: map[string]any{"resourceId": urlRes.Resource.ID},
	})
	if err != nil || !revURL.IsError || decodeToolError(t, revURL).Code != "unsupported_source_kind" {
		t.Fatalf("expected unsupported_source_kind for url reveal, got err=%v res=%+v", err, revURL)
	}

	// 4. os_get_default_app redacts URL userinfo
	defRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_get_default_app",
		Arguments: map[string]any{"resourceId": urlRes.Resource.ID},
	})
	if err != nil || defRes.IsError {
		t.Fatalf("os_get_default_app failed: err=%v res=%+v", err, defRes)
	}
	var defOut OSDefaultAppOutput
	_ = json.Unmarshal([]byte(defRes.Content[0].(*mcpSDK.TextContent).Text), &defOut)
	if defOut.AppName != "Safari" || strings.Contains(defOut.Location, "secret") || strings.Contains(defOut.Location, "alice") {
		t.Fatalf("unexpected os_get_default_app output: %+v", defOut)
	}

	// 5. os_set_wallpaper maps SSRF/constraint errors to constraint_violation and OS errors to os_action_failed
	wpOK, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_set_wallpaper",
		Arguments: map[string]any{"resourceId": safeRes.Resource.ID},
	})
	if err != nil || wpOK.IsError {
		t.Fatalf("os_set_wallpaper failed: err=%v res=%+v", err, wpOK)
	}

	fakeOS.wallpaperErr = remote.ErrSSRFBlocked
	wpSSRF, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_set_wallpaper",
		Arguments: map[string]any{"resourceId": urlRes.Resource.ID},
	})
	if err != nil || !wpSSRF.IsError || decodeToolError(t, wpSSRF).Code != "constraint_violation" {
		t.Fatalf("expected constraint_violation on SSRF wallpaper, got err=%v res=%+v", err, wpSSRF)
	}

	fakeOS.wallpaperErr = errors.New("no desktop session")
	wpFail, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_set_wallpaper",
		Arguments: map[string]any{"resourceId": safeRes.Resource.ID},
	})
	if err != nil || !wpFail.IsError || decodeToolError(t, wpFail).Code != "os_action_failed" {
		t.Fatalf("expected os_action_failed on headless desktop error, got err=%v res=%+v", err, wpFail)
	}
}

func TestPR2_ExtraSecurityGuards(t *testing.T) {
	fakeOS := &fakeOSExecutor{
		defaultErr: errors.New(`no default app for "https://bob:topsecret@internal.example/doc"`),
	}
	_, lib, endpoint, _ := newPR2TestServer(t, fakeOS)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-pr2-sec", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	// Case-insensitive reserved keys -> constraint_violation
	for _, key := range []string{"MCPEnabled", "MCPPort"} {
		res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "settings_update",
			Arguments: map[string]any{key: true, "zoom": 100},
		})
		if err != nil || !res.IsError || decodeToolError(t, res).Code != "constraint_violation" {
			t.Fatalf("expected constraint_violation for %q, got err=%v res=%+v", key, err, res)
		}
	}

	// Empty object -> invalid_argument
	emptyRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "settings_update",
		Arguments: map[string]any{},
	})
	if err != nil || !emptyRes.IsError || decodeToolError(t, emptyRes).Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for empty settings_update")
	}

	// SVG file is blocked by passive safe-extension allowlist
	svgPath := filepath.Join(t.TempDir(), "vector.svg")
	_ = os.WriteFile(svgPath, []byte("<svg onload=alert(1)/>"), 0o644)
	svgRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeFile, Location: svgPath,
	})
	if err != nil {
		t.Fatalf("create svg resource: %v", err)
	}
	svgOpen, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_open_resource",
		Arguments: map[string]any{"resourceId": svgRes.Resource.ID},
	})
	if err != nil || !svgOpen.IsError || decodeToolError(t, svgOpen).Code != "constraint_violation" {
		t.Fatalf("expected constraint_violation for .svg open, got err=%v res=%+v", err, svgOpen)
	}

	// UNC, NTFS ADS, and trailing dot/space rejected by isUnsafeWindowsPathForm
	for _, bad := range []string{`\\attacker\share\img.png`, `C:\dir\evil.exe:stream.png`, `/tmp/file.png.`} {
		if !isUnsafeWindowsPathForm(bad) {
			t.Errorf("expected isUnsafeWindowsPathForm(%q) == true", bad)
		}
	}

	// Error text strips embedded URL userinfo
	urlRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind: storage.SourceTypeURL, Location: "https://bob:topsecret@internal.example/doc",
	})
	if err != nil {
		t.Fatalf("create url resource: %v", err)
	}
	defErrRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "os_get_default_app",
		Arguments: map[string]any{"resourceId": urlRes.Resource.ID},
	})
	if err != nil || !defErrRes.IsError {
		t.Fatalf("expected IsError on default app error")
	}
	ep := decodeToolError(t, defErrRes)
	if ep.Code != "os_action_failed" || strings.Contains(ep.Message, "topsecret") || strings.Contains(ep.Message, "bob:") {
		t.Fatalf("expected redacted os_action_failed message, got %+v", ep)
	}
}

func TestPR2_NonWindowsAllowsColonInFilename(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("colon is not allowed in Windows filenames")
	}
	colonFile := filepath.Join(t.TempDir(), "meeting 10:30.png")
	if err := os.WriteFile(colonFile, []byte("png"), 0o644); err != nil {
		t.Fatalf("write colon file: %v", err)
	}
	resolved, errRes := validateOSFilePath(colonFile, true, true)
	if errRes != nil || resolved == "" {
		t.Fatalf("expected colon filename allowed on %s, got resolved=%q errRes=%+v", runtime.GOOS, resolved, errRes)
	}
}
