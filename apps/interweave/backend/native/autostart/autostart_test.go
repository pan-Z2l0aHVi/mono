package autostart

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHasAutostartArg(t *testing.T) {
	cases := []struct {
		name string
		args []string
		want bool
	}{
		{name: "empty", args: nil, want: false},
		{name: "binary only", args: []string{"/Applications/Interweave.app/Contents/MacOS/interweave"}, want: false},
		{name: "arg matches binary name only", args: []string{AutostartArg}, want: false},
		{name: "contains autostart flag", args: []string{"interweave", AutostartArg}, want: true},
		{name: "contains autostart among other args", args: []string{"interweave", "--foo", AutostartArg, "--bar"}, want: true},
		{name: "different flag", args: []string{"interweave", "--autostart=true"}, want: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := HasAutostartArg(tc.args); got != tc.want {
				t.Fatalf("HasAutostartArg(%v) = %v, want %v", tc.args, got, tc.want)
			}
		})
	}
}

func TestBuildLaunchAgentPlist(t *testing.T) {
	got := string(buildLaunchAgentPlist("com.greypan.interweave", "/Applications/Interweave & Co.app/Contents/MacOS/interweave"))

	for _, fragment := range []string{
		"<key>Label</key>",
		"<string>com.greypan.interweave</string>",
		"<string>/Applications/Interweave &amp; Co.app/Contents/MacOS/interweave</string>",
		"<string>--autostart</string>",
		"<key>RunAtLoad</key>",
		"<true/>",
		"<key>KeepAlive</key>",
		"<false/>",
		"<key>ProcessType</key>",
		"<string>Interactive</string>",
	} {
		if !strings.Contains(got, fragment) {
			t.Fatalf("plist missing %q:\n%s", fragment, got)
		}
	}
}

func TestSyncLaunchAgentFile(t *testing.T) {
	dir := t.TempDir()
	plistPath := filepath.Join(dir, "LaunchAgents", "com.greypan.interweave.plist")

	// 首次关闭时文件不存在应幂等成功。
	if err := syncLaunchAgentFile(plistPath, "com.greypan.interweave", "", false); err != nil {
		t.Fatalf("disable non-existent plist failed: %v", err)
	}

	// 开启应创建目录并原子写入 plist。
	if err := syncLaunchAgentFile(plistPath, "com.greypan.interweave", "/Applications/Interweave.app/Contents/MacOS/interweave", true); err != nil {
		t.Fatalf("enable plist failed: %v", err)
	}
	raw, err := os.ReadFile(plistPath)
	if err != nil {
		t.Fatalf("read written plist failed: %v", err)
	}
	if !strings.Contains(string(raw), "<string>/Applications/Interweave.app/Contents/MacOS/interweave</string>") {
		t.Fatalf("unexpected plist content:\n%s", string(raw))
	}

	// 关闭应删除 plist 文件。
	if err := syncLaunchAgentFile(plistPath, "com.greypan.interweave", "", false); err != nil {
		t.Fatalf("disable existing plist failed: %v", err)
	}
	if _, err := os.Stat(plistPath); !os.IsNotExist(err) {
		t.Fatalf("expected plist to be removed, stat err = %v", err)
	}
}

func TestBuildWindowsRunCommand(t *testing.T) {
	got := buildWindowsRunCommand(`C:\Program Files\Interweave\Interweave.exe`)
	want := `"C:\Program Files\Interweave\Interweave.exe" --autostart`
	if got != want {
		t.Fatalf("buildWindowsRunCommand = %q, want %q", got, want)
	}
}
