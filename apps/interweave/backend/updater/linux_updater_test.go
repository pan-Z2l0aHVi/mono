//go:build linux

package updater

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func buildFakeDebArchive(members map[string][]byte) []byte {
	var buf bytes.Buffer
	buf.WriteString(debArMagic)
	for name, content := range members {
		header := fmt.Sprintf("%-16s%-12d%-6d%-6d%-8o%-10d`\n", name, 0, 0, 0, 0o100644, len(content))
		buf.WriteString(header)
		buf.Write(content)
		if len(content)%2 == 1 {
			buf.WriteByte('\n')
		}
	}
	return buf.Bytes()
}

func TestExpectedAssetNameLinuxAndPlatformAssetUnavailable(t *testing.T) {
	v := SemVer{Major: 0, Minor: 3, Patch: 0}
	name, err := ExpectedAssetName(v, "linux", "amd64")
	if err != nil {
		t.Fatalf("ExpectedAssetName(linux/amd64): %v", err)
	}
	if want := "interweave-0.3.0-linux-x64.deb"; name != want {
		t.Fatalf("got %q, want %q", name, want)
	}

	client := NewReleaseClient(ReleaseClientOptions{
		GOOS:   "linux",
		GOARCH: "amd64",
	})
	dto := &githubReleaseDTO{
		TagName: "interweave/v0.3.0",
		HTMLURL: "https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave/v0.3.0",
		Assets: []githubAssetDTO{
			{Name: "interweave-0.3.0-macos-arm64.dmg", BrowserDownloadURL: "https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.3.0/interweave-0.3.0-macos-arm64.dmg", Size: 100},
			{Name: "checksums.txt", BrowserDownloadURL: "https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.3.0/checksums.txt", Size: 64},
			{Name: "checksums.txt.sig", BrowserDownloadURL: "https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.3.0/checksums.txt.sig", Size: 89},
		},
	}
	if _, err := client.buildReleaseInfo(dto, v); !errors.Is(err, ErrPlatformAssetUnavailable) {
		t.Fatalf("buildReleaseInfo err = %v, want ErrPlatformAssetUnavailable", err)
	}
}

func TestVerifyDebianPackage(t *testing.T) {
	dir := t.TempDir()

	validPath := filepath.Join(dir, "valid.deb")
	validBytes := buildFakeDebArchive(map[string][]byte{
		"debian-binary":  []byte("2.0\n"),
		"control.tar.xz": []byte("ctrl"),
		"data.tar.xz":    []byte("data"),
	})
	if err := os.WriteFile(validPath, validBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := verifyDebianPackage(validPath); err != nil {
		t.Fatalf("verifyDebianPackage valid: %v", err)
	}

	incompletePath := filepath.Join(dir, "incomplete.deb")
	incompleteBytes := buildFakeDebArchive(map[string][]byte{
		"debian-binary": []byte("2.0\n"),
	})
	if err := os.WriteFile(incompletePath, incompleteBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := verifyDebianPackage(incompletePath); err == nil {
		t.Fatal("expected error for incomplete deb archive")
	}

	notArPath := filepath.Join(dir, "bad.deb")
	if err := os.WriteFile(notArPath, []byte("not-an-archive"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := verifyDebianPackage(notArPath); err == nil {
		t.Fatal("expected error for non-ar file")
	}
}

func TestResolveLinuxDownloadDir(t *testing.T) {
	home := t.TempDir()
	cfgDir := filepath.Join(home, ".config")
	if err := os.MkdirAll(cfgDir, 0o755); err != nil {
		t.Fatal(err)
	}
	userDirs := filepath.Join(cfgDir, "user-dirs.dirs")
	if err := os.WriteFile(userDirs, []byte("XDG_DOWNLOAD_DIR=\"$HOME/下载\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := resolveLinuxDownloadDir(func(string) string { return "" }, func() (string, error) { return home, nil })
	if err != nil {
		t.Fatalf("resolveLinuxDownloadDir: %v", err)
	}
	if want := filepath.Join(home, "下载"); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestLinuxInstallerOpenDownloadedPackageAtomicAndFallback(t *testing.T) {
	dir := t.TempDir()
	downloadDir := filepath.Join(dir, "Downloads")
	stagedPath := filepath.Join(dir, "interweave-0.3.0-linux-x64.deb")
	debBytes := buildFakeDebArchive(map[string][]byte{
		"debian-binary":  []byte("2.0\n"),
		"control.tar.gz": []byte("c"),
		"data.tar.gz":    []byte("d"),
	})
	if err := os.WriteFile(stagedPath, debBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	var opened []string
	inst := &linuxInstaller{
		getenv: func(k string) string {
			if k == "XDG_DOWNLOAD_DIR" {
				return downloadDir
			}
			return ""
		},
		homeDir: func() (string, error) { return dir, nil },
		openTarget: func(_ context.Context, target string) error {
			opened = append(opened, target)
			if len(opened) == 1 {
				return errors.New("no handler for .deb")
			}
			return nil
		},
	}

	persisted, err := inst.OpenDownloadedPackage(context.Background(), stagedPath)
	if err != nil {
		t.Fatalf("OpenDownloadedPackage: %v", err)
	}
	wantPath := filepath.Join(downloadDir, "interweave-0.3.0-linux-x64.deb")
	if persisted != wantPath {
		t.Fatalf("persisted = %q, want %q", persisted, wantPath)
	}
	info, err := os.Stat(persisted)
	if err != nil {
		t.Fatalf("stat persisted: %v", err)
	}
	if info.Mode().Perm() != 0o644 {
		t.Fatalf("persisted perm = %o, want 0644", info.Mode().Perm())
	}
	if len(opened) != 2 || opened[0] != wantPath || opened[1] != downloadDir {
		t.Fatalf("expected fallback to open downloadDir, got %v", opened)
	}
}

func TestControllerExternalInstallerFlow(t *testing.T) {
	ui := newFakeUI()
	rel := &ReleaseInfo{
		Version:   SemVer{Major: 0, Minor: 3, Patch: 0},
		TagName:   "interweave/v0.3.0",
		HTMLURL:   "https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave/v0.3.0",
		AssetName: "interweave-0.3.0-linux-x64.deb",
		AssetSize: 16,
	}
	fetcher := &fakeFetcher{
		release: rel,
		payload: []byte("0123456789abcdef"),
	}
	inst := &fakeInstaller{
		status: TargetExternalInstaller,
	}
	ctrl := NewController(ControllerConfig{
		CurrentVersion: "0.2.4",
		IsProduction:   true,
		CacheDir:       t.TempDir(),
		ReleasesURL:    rel.HTMLURL,
		Fetcher:        fetcher,
		Installer:      inst,
		UI:             ui,
	})
	defer ctrl.Shutdown()

	ctrl.TriggerCheck()
	avail := ui.waitState(t, StateAvailable)
	sid := avail.SessionID

	ui.emit(UIEvent{SessionID: sid, Kind: EventInstallUpdate})
	ready := ui.waitState(t, StateReadyToInstall)
	if ready.PrimaryButtonLabel != "打开安装包" {
		t.Fatalf("ready primary button = %q, want 打开安装包", ready.PrimaryButtonLabel)
	}

	ui.emit(UIEvent{SessionID: sid, Kind: EventRestartAndInstall})
	opened := ui.waitState(t, StateExternalPackageOpened)
	if !strings.Contains(opened.Message, "interweave-0.3.0-linux-x64.deb") {
		t.Fatalf("opened message = %q, want to include deb filename", opened.Message)
	}
	if opened.PrimaryButtonLabel != "关闭" {
		t.Fatalf("opened primary button = %q, want 关闭", opened.PrimaryButtonLabel)
	}
}

type fakeLinuxUISink struct {
	mu             sync.Mutex
	rendered       []UISnapshot
	closed         bool
	rejectSchedule bool
	pending        func()
}

func (f *fakeLinuxUISink) ScheduleRender(flush func()) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.rejectSchedule {
		return false
	}
	f.pending = flush
	return true
}

func (f *fakeLinuxUISink) flush() {
	f.mu.Lock()
	fn := f.pending
	f.pending = nil
	f.mu.Unlock()
	if fn != nil {
		fn()
	}
}

func (f *fakeLinuxUISink) RenderOnMain(snap UISnapshot) {
	f.mu.Lock()
	f.rendered = append(f.rendered, snap)
	f.mu.Unlock()
}

func (f *fakeLinuxUISink) Focus() {}
func (f *fakeLinuxUISink) Hide()  {}
func (f *fakeLinuxUISink) Close() {
	f.mu.Lock()
	f.closed = true
	f.mu.Unlock()
}

func TestLinuxUISchedulerCoalescingAndCloseSafety(t *testing.T) {
	sink := &fakeLinuxUISink{}
	scheduler := newLinuxUIScheduler(sink)

	for p := 1; p <= 50; p++ {
		scheduler.Render(UISnapshot{SessionID: 1, State: StateDownloading, ProgressPercent: p})
	}
	sink.flush()

	sink.mu.Lock()
	if len(sink.rendered) != 1 || sink.rendered[0].ProgressPercent != 50 {
		t.Fatalf("expected coalesced render at 50%%, got %+v", sink.rendered)
	}
	sink.mu.Unlock()

	scheduler.Render(UISnapshot{SessionID: 1, State: StateDownloading, ProgressPercent: 60})
	scheduler.Close()
	sink.flush()
	scheduler.Render(UISnapshot{SessionID: 1, State: StateDownloading, ProgressPercent: 70})

	sink.mu.Lock()
	if !sink.closed || len(sink.rendered) != 1 {
		t.Fatalf("expected closed=true and no post-close renders, got closed=%v len=%d", sink.closed, len(sink.rendered))
	}
	sink.mu.Unlock()

	// Headless 环境下直接构造真实平台 UI（GTK4 CGO）并调用全套生命周期方法不得崩溃。
	realUI := NewPlatformUI()
	realUI.Render(UISnapshot{SessionID: 2, State: StateChecking, Title: "Checking"})
	realUI.Focus()
	realUI.Hide()
	realUI.Close()
}

func TestLinuxUISchedulerRecoversWhenScheduleRejected(t *testing.T) {
	sink := &fakeLinuxUISink{rejectSchedule: true}
	scheduler := newLinuxUIScheduler(sink)

	// 首次 GTK 尚未就绪时调度失败，不应把 scheduled 永久卡死为 true。
	scheduler.Render(UISnapshot{SessionID: 1, State: StateChecking, Title: "early"})
	sink.flush()
	if len(sink.rendered) != 0 {
		t.Fatalf("expected 0 renders while rejected, got %d", len(sink.rendered))
	}

	sink.mu.Lock()
	sink.rejectSchedule = false
	sink.mu.Unlock()

	scheduler.Render(UISnapshot{SessionID: 1, State: StateAvailable, Title: "ready"})
	sink.flush()
	if len(sink.rendered) != 1 || sink.rendered[0].Title != "ready" {
		t.Fatalf("expected scheduler to recover and render latest snapshot, got %+v", sink.rendered)
	}
}

func TestLaunchExternalOpenDetectsQuickFailure(t *testing.T) {
	err := launchExternalOpen(context.Background(), 500*time.Millisecond, "sh", "-c", "exit 4")
	if err == nil {
		t.Fatal("expected quick non-zero exit to return error for fallback")
	}
	// 持续运行的外部程序在探测窗口过后应异步返回 nil。
	if err := launchExternalOpen(context.Background(), 40*time.Millisecond, "sh", "-c", "sleep 0.2"); err != nil {
		t.Fatalf("expected long-running external opener to return nil after probe window, got %v", err)
	}
}

func TestLinuxActionsForSnapshot(t *testing.T) {
	cases := []struct {
		name      string
		state     State
		primary   int
		secondary int
		tertiary  int
	}{
		{"available", StateAvailable, iwActionInstallUpdate, iwActionLater, iwActionSkipVersion},
		{"ready", StateReadyToInstall, iwActionRestartAndInstall, iwActionLater, 0},
		{"downloading", StateDownloading, iwActionCancel, 0, 0},
		{"up_to_date", StateUpToDate, iwActionClose, 0, 0},
		{"error", StateError, iwActionClose, 0, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p, s, ter := linuxActionsForSnapshot(UISnapshot{State: tc.state})
			if p != tc.primary || s != tc.secondary || ter != tc.tertiary {
				t.Fatalf("linuxActionsForSnapshot(%s) = (%d, %d, %d), want (%d, %d, %d)", tc.state, p, s, ter, tc.primary, tc.secondary, tc.tertiary)
			}
		})
	}
}
