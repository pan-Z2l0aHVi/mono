//go:build darwin

// cspell:ignore oapp
package autostart

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func stubDarwinAutostart(t *testing.T) {
	t.Helper()
	t.Setenv("HOME", t.TempDir())
	origStatus, origRegister, origUnregister := smStatusFn, smRegisterFn, smUnregisterFn
	origLaunchEvent, origTTY, origObserver := launchEventFn, stdinIsTTYFn, installLaunchObserver
	origBundleID, origInBundle, origMajor := bundleHasIDFn, executableInBundleFn, darwinMajorVersionFn
	origBootout, origRemoveLegacy := bootoutLaunchAgentFn, removeLegacyAgentFn
	origCurrentPID, origLoadedPID := currentProcessIDFn, launchAgentLoadedPIDFn

	launchEventFn = func() int { return launchEventNormal }
	stdinIsTTYFn = func() bool { return false }
	installLaunchObserver = func() {}
	bootoutLaunchAgentFn = func(string, string) {}
	launchAgentLoadedPIDFn = func(string) (int, bool) { return 0, false }

	t.Cleanup(func() {
		smStatusFn, smRegisterFn, smUnregisterFn = origStatus, origRegister, origUnregister
		launchEventFn, stdinIsTTYFn, installLaunchObserver = origLaunchEvent, origTTY, origObserver
		bundleHasIDFn, executableInBundleFn, darwinMajorVersionFn = origBundleID, origInBundle, origMajor
		bootoutLaunchAgentFn, removeLegacyAgentFn = origBootout, origRemoveLegacy
		currentProcessIDFn, launchAgentLoadedPIDFn = origCurrentPID, origLoadedPID
	})
}

func TestExecutableInAppBundle(t *testing.T) {
	cases := []struct {
		path string
		want bool
	}{
		{"/Applications/Interweave.app/Contents/MacOS/interweave", true},
		{"/Users/me/bin/interweave.dev.app/Contents/MacOS/interweave", true},
		{"/Applications/Interweave.app/Contents/MacOS/sub/interweave", false},
		{"/usr/local/bin/interweave", false},
		{"", false},
	}
	for _, tc := range cases {
		if got := executableInAppBundle(tc.path); got != tc.want {
			t.Errorf("executableInAppBundle(%q) = %v, want %v", tc.path, got, tc.want)
		}
	}
}

func TestSyncAutoLaunchUsesSMAppServiceInBundle(t *testing.T) {
	stubDarwinAutostart(t)
	executableInBundleFn = func(string) bool { return true }
	bundleHasIDFn = func() bool { return true }
	darwinMajorVersionFn = func() int { return 14 }

	registered, unregistered := 0, 0
	smRegisterFn = func() error { registered++; return nil }
	smUnregisterFn = func() error { unregistered++; return nil }

	// 预置旧版 LaunchAgent，开启时应被迁移清理。
	home := os.Getenv("HOME")
	legacyPath := filepath.Join(home, "Library", "LaunchAgents", "com.greypan.interweave.plist")
	if err := os.MkdirAll(filepath.Dir(legacyPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacyPath, buildLaunchAgentPlist("com.greypan.interweave", "/Applications/Interweave.app/Contents/MacOS/interweave"), 0o644); err != nil {
		t.Fatal(err)
	}

	cfg := AutoLaunchConfig{
		Label:          "com.greypan.interweave",
		ExecutablePath: "/Applications/Interweave.app/Contents/MacOS/interweave",
	}
	if err := SyncAutoLaunch(cfg, true); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	if registered != 1 {
		t.Fatalf("expected SMAppService register once, got %d", registered)
	}
	if _, err := os.Stat(legacyPath); !os.IsNotExist(err) {
		t.Fatalf("expected legacy LaunchAgent removed, stat err=%v", err)
	}

	if err := SyncAutoLaunch(cfg, false); err != nil {
		t.Fatalf("disable failed: %v", err)
	}
	if unregistered != 1 {
		t.Fatalf("expected SMAppService unregister once, got %d", unregistered)
	}
}

func TestSyncAutoLaunchFallsBackToLaunchAgentOutsideBundle(t *testing.T) {
	stubDarwinAutostart(t)
	executableInBundleFn = func(string) bool { return false }
	smRegisterFn = func() error { t.Fatal("SMAppService must not be used outside bundle"); return nil }

	cfg := AutoLaunchConfig{
		Label:          "com.greypan.interweave",
		ExecutablePath: "/usr/local/bin/interweave",
	}
	if err := SyncAutoLaunch(cfg, true); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	plistPath, err := launchAgentPlistPath(cfg.Label)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(plistPath); err != nil {
		t.Fatalf("expected legacy plist written: %v", err)
	}
	if err := SyncAutoLaunch(cfg, false); err != nil {
		t.Fatalf("disable failed: %v", err)
	}
	if _, err := os.Stat(plistPath); !os.IsNotExist(err) {
		t.Fatalf("expected legacy plist removed, stat err=%v", err)
	}
}

func TestSyncAutoLaunchFallsBackOnMacOS12(t *testing.T) {
	stubDarwinAutostart(t)
	executableInBundleFn = func(string) bool { return true }
	bundleHasIDFn = func() bool { return true }
	darwinMajorVersionFn = func() int { return 12 }
	smRegisterFn = func() error { t.Fatal("SMAppService requires macOS 13+"); return nil }

	cfg := AutoLaunchConfig{
		Label:          "com.greypan.interweave",
		ExecutablePath: "/Applications/Interweave.app/Contents/MacOS/interweave",
	}
	if err := SyncAutoLaunch(cfg, true); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	plistPath, _ := launchAgentPlistPath(cfg.Label)
	if _, err := os.Stat(plistPath); err != nil {
		t.Fatalf("expected legacy plist written on macOS 12: %v", err)
	}
}

func TestSyncAutoLaunchPropagatesSMPromotionError(t *testing.T) {
	stubDarwinAutostart(t)
	executableInBundleFn = func(string) bool { return true }
	bundleHasIDFn = func() bool { return true }
	darwinMajorVersionFn = func() int { return 15 }
	smRegisterFn = func() error { return os.ErrPermission }

	cfg := AutoLaunchConfig{
		Label:          "com.greypan.interweave",
		ExecutablePath: "/Applications/Interweave.app/Contents/MacOS/interweave",
	}
	if err := SyncAutoLaunch(cfg, true); err == nil {
		t.Fatal("expected register error to propagate so settings can roll back")
	}
}

func TestMapSMRegisterResultTreatsRequiresApprovalAsSuccess(t *testing.T) {
	if err := mapSMRegisterResult(0, ""); err != nil {
		t.Fatalf("ok result returned error: %v", err)
	}
	if err := mapSMRegisterResult(3, "approval pending"); err != nil {
		t.Fatalf("requires-approval should be treated as registered request, got %v", err)
	}
	if err := mapSMRegisterResult(4, "invalid signature"); err == nil {
		t.Fatal("expected generic SMAppService error to propagate")
	}
	if err := mapSMRegisterResult(1, ""); err == nil {
		t.Fatal("expected unavailable SMAppService error")
	}
}

func TestSyncAutoLaunchRollsBackSMOnLegacyCleanupFailure(t *testing.T) {
	stubDarwinAutostart(t)
	executableInBundleFn = func(string) bool { return true }
	bundleHasIDFn = func() bool { return true }
	darwinMajorVersionFn = func() int { return 15 }
	registered, unregistered := 0, 0
	smRegisterFn = func() error { registered++; return nil }
	smUnregisterFn = func() error { unregistered++; return nil }
	removeLegacyAgentFn = func(AutoLaunchConfig) error { return errors.New("remove legacy failed") }

	cfg := AutoLaunchConfig{
		Label:          "com.greypan.interweave",
		ExecutablePath: "/Applications/Interweave.app/Contents/MacOS/interweave",
	}
	if err := SyncAutoLaunch(cfg, true); err == nil {
		t.Fatal("expected legacy cleanup failure")
	}
	if registered != 1 || unregistered != 1 {
		t.Fatalf("expected SM register then rollback unregister, got registered=%d unregistered=%d", registered, unregistered)
	}

	// 关闭路径先清理旧项：清理失败时不得注销 SM，避免半状态。
	registered, unregistered = 0, 0
	if err := SyncAutoLaunch(cfg, false); err == nil {
		t.Fatal("expected legacy cleanup failure on disable")
	}
	if unregistered != 0 {
		t.Fatalf("expected SM unregister skipped when legacy cleanup fails, got %d", unregistered)
	}
}

func TestBootoutSkipsCurrentProcessLaunchAgent(t *testing.T) {
	stubDarwinAutostart(t)
	home := os.Getenv("HOME")
	plistPath := filepath.Join(home, "Library", "LaunchAgents", "com.greypan.interweave.plist")
	if err := os.MkdirAll(filepath.Dir(plistPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(plistPath, []byte("plist"), 0o644); err != nil {
		t.Fatal(err)
	}
	bootoutCalls := 0
	bootoutLaunchAgentFn = func(string, string) { bootoutCalls++ }
	currentProcessIDFn = func() int { return 4242 }
	launchAgentLoadedPIDFn = func(string) (int, bool) { return 4242, true }

	if err := removeLegacyLaunchAgent(AutoLaunchConfig{Label: "com.greypan.interweave"}); err != nil {
		t.Fatalf("remove legacy failed: %v", err)
	}
	if bootoutCalls != 0 {
		t.Fatalf("expected bootout skipped for current process job, got %d", bootoutCalls)
	}
	if _, err := os.Stat(plistPath); !os.IsNotExist(err) {
		t.Fatalf("expected plist removed even when bootout skipped, stat err=%v", err)
	}

	// 非当前进程的旧 job 仍允许 bootout。
	if err := os.WriteFile(plistPath, []byte("plist"), 0o644); err != nil {
		t.Fatal(err)
	}
	launchAgentLoadedPIDFn = func(string) (int, bool) { return 9999, true }
	bootoutLaunchAgentFn = func(path, label string) {
		bootoutCalls++
		if err := syncLaunchAgentFile(path, label, "", false); err != nil {
			t.Fatalf("bootout stub remove failed: %v", err)
		}
	}
	if err := removeLegacyLaunchAgent(AutoLaunchConfig{Label: "com.greypan.interweave"}); err != nil {
		t.Fatalf("remove legacy second call failed: %v", err)
	}
	if bootoutCalls != 1 {
		t.Fatalf("expected bootout called once for non-current job, got %d", bootoutCalls)
	}
}

func TestParseLaunchAgentListOutput(t *testing.T) {
	outputWithPID := `{
	"LimitLoadToSessionType" = "Aqua";
	"Label" = "com.greypan.interweave";
	"PID" = 901;
	"Program" = "/Applications/Interweave.app/Contents/MacOS/interweave";
};`
	if pid, loaded := parseLaunchAgentListOutput(outputWithPID); !loaded || pid != 901 {
		t.Fatalf("parse output with PID = (%d, %v), want (901, true)", pid, loaded)
	}

	outputWithoutPID := `{
	"Label" = "com.greypan.interweave";
	"OnDemand" = true;
	"LastExitStatus" = 78;
};`
	if pid, loaded := parseLaunchAgentListOutput(outputWithoutPID); !loaded || pid != 0 {
		t.Fatalf("parse output without PID = (%d, %v), want (0, true)", pid, loaded)
	}

	if pid, loaded := parseLaunchAgentListOutput("Could not find service"); loaded || pid != 0 {
		t.Fatalf("parse missing output = (%d, %v), want (0, false)", pid, loaded)
	}
}

func TestLaunchedAtLoginPlatformUsesCapturedAppleEvent(t *testing.T) {
	stubDarwinAutostart(t)

	// 1) AppleEvent 明确标记登录项启动。
	launchEventFn = func() int { return launchEventLogin }
	smStatusFn = func() int { return smStatusNotRegistered }
	if !launchedAtLoginPlatform() {
		t.Fatal("expected login event to report launched at login")
	}

	// 2) AppleEvent 明确为普通启动：即使登录项已启用且 stdin 非 TTY 也不得误判。
	launchEventFn = func() int { return launchEventNormal }
	smStatusFn = func() int { return smStatusEnabled }
	stdinIsTTYFn = func() bool { return false }
	if launchedAtLoginPlatform() {
		t.Fatal("explicit normal launch must not be treated as login launch")
	}

	// 3) 捕获不到 oapp 事件且登录项已启用、非终端直接拉起：按登录项处理。
	launchEventFn = func() int { return launchEventNoOpen }
	smStatusFn = func() int { return smStatusEnabled }
	stdinIsTTYFn = func() bool { return false }
	if !launchedAtLoginPlatform() {
		t.Fatal("expected enabled login item without launch event to report launched at login")
	}

	// 4) 捕获不到 oapp 事件且从终端直接拉起：按普通启动处理。
	launchEventFn = func() int { return launchEventUnknown }
	stdinIsTTYFn = func() bool { return true }
	if launchedAtLoginPlatform() {
		t.Fatal("terminal launch must not be treated as login launch")
	}

	// 5) 无事件且未注册登录项：普通启动。
	launchEventFn = func() int { return launchEventNoOpen }
	smStatusFn = func() int { return smStatusNotRegistered }
	stdinIsTTYFn = func() bool { return false }
	if launchedAtLoginPlatform() {
		t.Fatal("unregistered app must not report launched at login")
	}
}

func TestLaunchedAtLoginRecognizesAutostartArg(t *testing.T) {
	stubDarwinAutostart(t)
	if !LaunchedAtLogin([]string{"interweave", AutostartArg}) {
		t.Fatal("expected --autostart arg to report launched at login")
	}
	if LaunchedAtLogin([]string{"interweave"}) {
		t.Fatal("plain launch should not report launched at login")
	}
}
