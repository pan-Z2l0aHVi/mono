package main

import (
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestAppDescriptionCarriesVersion(t *testing.T) {
	if got := appDescription("1.2.3"); got != "Interweave 1.2.3 桌面应用" {
		t.Fatalf("native about panel has no version field of its own, so the description must carry it; got %q", got)
	}
}

func TestMainWindowEnablesMacTabFocus(t *testing.T) {
	opts := mainWindowOptionsFor("darwin")
	if !opts.Mac.WebviewPreferences.TabFocusesLinks.IsSet() || !opts.Mac.WebviewPreferences.TabFocusesLinks.Get() {
		t.Fatalf("expected Mac.WebviewPreferences.TabFocusesLinks to be enabled so Tab reaches buttons and links on macOS")
	}
	if opts.Frameless {
		t.Fatal("expected macOS window not to be frameless")
	}
	if !opts.UseApplicationMenu {
		t.Fatal("expected macOS window to keep UseApplicationMenu enabled")
	}
}

func TestMainWindowUsesFramelessIntegratedTitleBarOnWindows(t *testing.T) {
	opts := mainWindowOptionsFor("windows")
	if !opts.Frameless {
		t.Fatal("expected Windows window to enable Frameless for integrated titlebar")
	}
	if opts.UseApplicationMenu {
		t.Fatal("expected Windows window to disable native Win32 menu bar")
	}
	if !opts.Windows.NonClientRegionSupport {
		t.Fatal("expected Windows window to enable NonClientRegionSupport for native drag")
	}
}

func TestWindowsSnapLayoutsEnabledByDefault(t *testing.T) {
	t.Setenv(disableWindowsSnapEnv, "")
	opts := mainWindowOptionsFor("windows")
	if !opts.Windows.WebView2CompositionHosting {
		t.Fatal("expected WebView2CompositionHosting so the custom maximize button can provide Snap Layouts")
	}
	if mainWindowOptionsFor("darwin").Windows.WebView2CompositionHosting {
		t.Fatal("expected non-Windows window to leave WebView2CompositionHosting disabled")
	}
}

func TestWindowsSnapLayoutsFallbackSwitch(t *testing.T) {
	for _, value := range []string{"1", "true", "YES"} {
		t.Run(value, func(t *testing.T) {
			t.Setenv(disableWindowsSnapEnv, value)
			if mainWindowOptionsFor("windows").Windows.WebView2CompositionHosting {
				t.Fatalf("expected %s=%q to disable composition hosting", disableWindowsSnapEnv, value)
			}
		})
	}
}

func TestWebviewUserDataDirUsesDataSubdirectory(t *testing.T) {
	dir := filepath.Join("data", "interweave-dev")
	if got, want := webviewUserDataDir(dir), filepath.Join(dir, "webview"); got != want {
		t.Fatalf("expected WebView2 data path %q, got %q", want, got)
	}
}

func TestMacOptionsAllowMinimizeToTrayWithoutTerminating(t *testing.T) {
	opts := macOptions()
	if opts.ApplicationShouldTerminateAfterLastWindowClosed {
		t.Fatal("expected Mac.ApplicationShouldTerminateAfterLastWindowClosed to be false so window.Hide() does not terminate the app on macOS")
	}
	if opts.ActivationPolicy != application.ActivationPolicyRegular {
		t.Fatalf("expected Mac.ActivationPolicy to start as Regular, got %v", opts.ActivationPolicy)
	}
}

func TestWindowsOptionsAnchorWebView2ToTaggedDataDir(t *testing.T) {
	dir, err := dataDirAt(t.TempDir())
	if err != nil {
		t.Fatalf("dataDirAt: %v", err)
	}
	if filepath.Base(dir) != appDataDirName {
		t.Fatalf("expected data dir to carry the build-tag name %q, got %q", appDataDirName, dir)
	}
	opts := windowsOptions(dir)
	if got, want := opts.WebviewUserDataPath, filepath.Join(dir, "webview"); got != want {
		t.Fatalf("expected WebView2 user data at %q, got %q", want, got)
	}
	if !opts.DisableQuitOnLastWindowClosed {
		t.Fatal("expected Windows app to survive WebView destruction in light mode")
	}
}

func TestLinuxOptionsKeepAppAliveInLightMode(t *testing.T) {
	opts := linuxOptions()
	if !opts.DisableQuitOnLastWindowClosed {
		t.Fatal("expected Linux app to survive WebView destruction in light mode")
	}
	if got, want := opts.ApplicationID, singleInstanceUniqueID(); got != want {
		t.Fatalf("Linux ApplicationID = %q, want %q", got, want)
	}
	if opts.ProgramName != "" {
		t.Fatalf("Linux ProgramName = %q, want empty so Wayland app_id inherits ApplicationID", opts.ProgramName)
	}
}

func TestMacOptionsForLightModeStartup(t *testing.T) {
	if got := macOptionsFor(false).ActivationPolicy; got != application.ActivationPolicyRegular {
		t.Fatalf("normal startup ActivationPolicy = %v, want Regular", got)
	}
	if got := macOptionsFor(true).ActivationPolicy; got != application.ActivationPolicyAccessory {
		t.Fatalf("light-mode startup ActivationPolicy = %v, want Accessory", got)
	}
}

func TestShouldOpenWebsiteAfterUpgrade(t *testing.T) {
	cases := []struct {
		name           string
		isProd         bool
		lightMode      bool
		versionChanged bool
		prev           string
		cur            string
		want           bool
	}{
		{
			name:           "production upgrade opens website once",
			isProd:         true,
			lightMode:      false,
			versionChanged: true,
			prev:           "0.1.8",
			cur:            "0.1.9",
			want:           true,
		},
		{
			name:           "fresh install without previous version does not open",
			isProd:         true,
			lightMode:      false,
			versionChanged: true,
			prev:           "",
			cur:            "0.1.9",
			want:           false,
		},
		{
			name:           "same version restart does not open",
			isProd:         true,
			lightMode:      false,
			versionChanged: false,
			prev:           "0.1.9",
			cur:            "0.1.9",
			want:           false,
		},
		{
			name:           "downgrade does not open",
			isProd:         true,
			lightMode:      false,
			versionChanged: true,
			prev:           "0.2.0",
			cur:            "0.1.9",
			want:           false,
		},
		{
			name:           "dev build never opens",
			isProd:         false,
			lightMode:      false,
			versionChanged: true,
			prev:           "0.1.8",
			cur:            "0.1.9",
			want:           false,
		},
		{
			name:           "silent autostart light mode does not open",
			isProd:         true,
			lightMode:      true,
			versionChanged: true,
			prev:           "0.1.8",
			cur:            "0.1.9",
			want:           false,
		},
		{
			name:           "prerelease or invalid semver does not open",
			isProd:         true,
			lightMode:      false,
			versionChanged: true,
			prev:           "0.1.8-beta.1",
			cur:            "0.1.9",
			want:           false,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := shouldOpenWebsiteAfterUpgrade(tc.isProd, tc.lightMode, tc.versionChanged, tc.prev, tc.cur); got != tc.want {
				t.Fatalf("shouldOpenWebsiteAfterUpgrade(%v, %v, %v, %q, %q) = %v, want %v",
					tc.isProd, tc.lightMode, tc.versionChanged, tc.prev, tc.cur, got, tc.want)
			}
		})
	}
}
