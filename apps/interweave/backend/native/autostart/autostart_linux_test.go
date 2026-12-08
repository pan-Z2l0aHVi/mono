//go:build linux

package autostart

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestResolveLinuxAutostartDir(t *testing.T) {
	got, err := resolveLinuxAutostartDir("/custom/xdg", "/home/alice")
	if err != nil {
		t.Fatalf("resolveLinuxAutostartDir absolute: %v", err)
	}
	if want := "/custom/xdg/autostart"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}

	// 相对路径违反 XDG Base Directory 规范，必须回退 ~/.config/autostart。
	got, err = resolveLinuxAutostartDir("relative/path", "/home/alice")
	if err != nil {
		t.Fatalf("resolveLinuxAutostartDir relative fallback: %v", err)
	}
	if want := "/home/alice/.config/autostart"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}

	got, err = resolveLinuxAutostartDir("", "/home/alice")
	if err != nil {
		t.Fatalf("resolveLinuxAutostartDir empty fallback: %v", err)
	}
	if want := "/home/alice/.config/autostart"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestEscapeDesktopExecArg(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"/usr/local/bin/interweave", "/usr/local/bin/interweave"},
		{"/opt/My App/interweave", `"/opt/My App/interweave"`},
		{`/opt/100% "real" $bin/\x` + "`" + `/app`, `"/opt/100%% \\"real\\" \\$bin/\\\\x\\` + "`" + `/app"`},
		{"/opt/bin/100%", "/opt/bin/100%%"},
	}
	for _, tc := range cases {
		if got := escapeDesktopExecArg(tc.in); got != tc.want {
			t.Fatalf("escapeDesktopExecArg(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestSyncLinuxAutostartFile(t *testing.T) {
	dir := t.TempDir()
	desktopPath := filepath.Join(dir, "autostart", "com.greypan.interweave.desktop")

	if err := syncLinuxAutostartFile(desktopPath, "Interweave", "/opt/My App/100%/interweave", true); err != nil {
		t.Fatalf("enable linux autostart: %v", err)
	}

	raw, err := os.ReadFile(desktopPath)
	if err != nil {
		t.Fatalf("read written desktop file: %v", err)
	}
	content := string(raw)
	for _, want := range []string{
		"[Desktop Entry]",
		"Type=Application",
		"Name=Interweave",
		"TryExec=/opt/My App/100%/interweave",
		`Exec="/opt/My App/100%%/interweave" --autostart`,
		"X-GNOME-Autostart-enabled=true",
	} {
		if !strings.Contains(content, want) {
			t.Fatalf("desktop entry missing %q:\n%s", want, content)
		}
	}

	if err := syncLinuxAutostartFile(desktopPath, "Interweave", "", false); err != nil {
		t.Fatalf("disable linux autostart: %v", err)
	}
	if _, err := os.Stat(desktopPath); !os.IsNotExist(err) {
		t.Fatalf("expected desktop entry to be removed, stat err = %v", err)
	}
	// 幂等删除。
	if err := syncLinuxAutostartFile(desktopPath, "Interweave", "", false); err != nil {
		t.Fatalf("second disable should be idempotent: %v", err)
	}
}
