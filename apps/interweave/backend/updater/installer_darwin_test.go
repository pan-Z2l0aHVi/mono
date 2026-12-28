//go:build darwin

package updater

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func createTestMacApp(t *testing.T, parentDir, appName, plistXML string) string {
	t.Helper()
	appDir := filepath.Join(parentDir, appName)
	contentsDir := filepath.Join(appDir, "Contents")
	if err := os.MkdirAll(contentsDir, 0o755); err != nil {
		t.Fatalf("mkdir Contents: %v", err)
	}
	if plistXML != "" {
		if err := os.WriteFile(filepath.Join(contentsDir, "Info.plist"), []byte(plistXML), 0o644); err != nil {
			t.Fatalf("write Info.plist: %v", err)
		}
	}
	return appDir
}

func makeInfoPlist(bundleID, version string, includeBundleID, includeVersion bool) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n")
	b.WriteString(`<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">` + "\n")
	b.WriteString(`<plist version="1.0"><dict>` + "\n")
	if includeBundleID {
		fmt.Fprintf(&b, "<key>CFBundleIdentifier</key><string>%s</string>\n", bundleID)
	}
	if includeVersion {
		fmt.Fprintf(&b, "<key>CFBundleShortVersionString</key><string>%s</string>\n", version)
	}
	b.WriteString(`</dict></plist>` + "\n")
	return b.String()
}

func TestValidateDMGAppBundleFailClosed(t *testing.T) {
	t.Run("valid bundle id and version passes", func(t *testing.T) {
		mountDir := t.TempDir()
		appDir := createTestMacApp(t, mountDir, "Interweave.app", makeInfoPlist("com.greypan.interweave", "0.4.0", true, true))
		got, err := validateDMGAppBundle(mountDir, "com.greypan.interweave", "0.4.0")
		if err != nil {
			t.Fatalf("expected valid DMG app bundle, got: %v", err)
		}
		if got != appDir {
			t.Fatalf("got %q, want %q", got, appDir)
		}
	})

	cases := []struct {
		name            string
		plistXML        string
		expectedBundle  string
		expectedVersion string
	}{
		{
			name:            "empty expected bundle id fails closed",
			plistXML:        makeInfoPlist("com.greypan.interweave", "0.4.0", true, true),
			expectedBundle:  "",
			expectedVersion: "0.4.0",
		},
		{
			name:            "empty expected version fails closed",
			plistXML:        makeInfoPlist("com.greypan.interweave", "0.4.0", true, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "",
		},
		{
			name:            "missing Info.plist fails closed",
			plistXML:        "",
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "missing CFBundleIdentifier fails closed",
			plistXML:        makeInfoPlist("", "0.4.0", false, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "empty CFBundleIdentifier fails closed",
			plistXML:        makeInfoPlist("", "0.4.0", true, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "mismatched CFBundleIdentifier fails closed",
			plistXML:        makeInfoPlist("com.evil.other", "0.4.0", true, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "missing CFBundleShortVersionString fails closed",
			plistXML:        makeInfoPlist("com.greypan.interweave", "", true, false),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "empty CFBundleShortVersionString fails closed",
			plistXML:        makeInfoPlist("com.greypan.interweave", "", true, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
		{
			name:            "mismatched CFBundleShortVersionString fails closed",
			plistXML:        makeInfoPlist("com.greypan.interweave", "0.3.9", true, true),
			expectedBundle:  "com.greypan.interweave",
			expectedVersion: "0.4.0",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mountDir := t.TempDir()
			createTestMacApp(t, mountDir, "Interweave.app", tc.plistXML)
			if _, err := validateDMGAppBundle(mountDir, tc.expectedBundle, tc.expectedVersion); err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
		})
	}
}

func TestValidateTargetAppBundleIDAndRunApplyUpdateFailClosed(t *testing.T) {
	t.Run("valid target bundle id passes", func(t *testing.T) {
		dir := t.TempDir()
		appDir := createTestMacApp(t, dir, "Interweave.app", makeInfoPlist("com.greypan.interweave", "0.3.0", true, true))
		if err := validateTargetAppBundleID(appDir, "com.greypan.interweave"); err != nil {
			t.Fatalf("expected valid target bundle id, got: %v", err)
		}
	})

	t.Run("matching target bundle id passes gate and reaches dmg verification", func(t *testing.T) {
		dir := t.TempDir()
		appDir := createTestMacApp(t, dir, "Interweave.app", makeInfoPlist("com.greypan.interweave", "0.3.0", true, true))
		sourceDMG := filepath.Join(dir, "Interweave-0.4.0.dmg")
		if err := os.WriteFile(sourceDMG, []byte("dummy-dmg-payload"), 0o600); err != nil {
			t.Fatalf("write sourceDMG: %v", err)
		}
		doneFile := filepath.Join(dir, "done.status")
		err := runApplyUpdate(ApplyUpdateArgs{
			SourcePath:   sourceDMG,
			TargetPath:   appDir,
			ExpectedHash: strings.Repeat("0", 64),
			BundleID:     "com.greypan.interweave",
			Version:      "0.4.0",
			DoneFile:     doneFile,
		})
		if err == nil {
			t.Fatal("expected sha256 verification error after passing target bundle id gate, got nil")
		}
		if !strings.Contains(err.Error(), "re-verify dmg sha256") {
			t.Fatalf("expected error from dmg sha256 stage after passing bundle id gate, got: %v", err)
		}
	})

	cases := []struct {
		name           string
		plistXML       string
		expectedBundle string
		wantErrSubstr  string
	}{
		{
			name:           "empty expected bundle id",
			plistXML:       makeInfoPlist("com.greypan.interweave", "0.3.0", true, true),
			expectedBundle: "",
			wantErrSubstr:  "expected target bundle id must not be empty",
		},
		{
			name:           "missing Info.plist",
			plistXML:       "",
			expectedBundle: "com.greypan.interweave",
			wantErrSubstr:  "read target CFBundleIdentifier",
		},
		{
			name:           "missing CFBundleIdentifier key",
			plistXML:       makeInfoPlist("", "0.3.0", false, true),
			expectedBundle: "com.greypan.interweave",
			wantErrSubstr:  "read target CFBundleIdentifier",
		},
		{
			name:           "empty CFBundleIdentifier value",
			plistXML:       makeInfoPlist("", "0.3.0", true, true),
			expectedBundle: "com.greypan.interweave",
			wantErrSubstr:  "target bundle id mismatch",
		},
		{
			name:           "mismatched CFBundleIdentifier value",
			plistXML:       makeInfoPlist("com.other.app", "0.3.0", true, true),
			expectedBundle: "com.greypan.interweave",
			wantErrSubstr:  "target bundle id mismatch",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			appDir := createTestMacApp(t, dir, "Interweave.app", tc.plistXML)
			sourceDMG := filepath.Join(dir, "Interweave-0.4.0.dmg")
			if err := os.WriteFile(sourceDMG, []byte("dummy-dmg-payload"), 0o600); err != nil {
				t.Fatalf("write sourceDMG: %v", err)
			}
			doneFile := filepath.Join(dir, "done.status")
			err := runApplyUpdate(ApplyUpdateArgs{
				SourcePath:   sourceDMG,
				TargetPath:   appDir,
				ExpectedHash: strings.Repeat("0", 64),
				BundleID:     tc.expectedBundle,
				Version:      "0.4.0",
				DoneFile:     doneFile,
			})
			if err == nil {
				t.Fatalf("expected runApplyUpdate error for %s, got nil", tc.name)
			}
			if !strings.Contains(err.Error(), tc.wantErrSubstr) {
				t.Fatalf("runApplyUpdate error = %q, want substring %q", err.Error(), tc.wantErrSubstr)
			}
			gotDone, readErr := os.ReadFile(doneFile)
			if readErr != nil {
				t.Fatalf("expected doneFile to be written on error: %v", readErr)
			}
			if strings.TrimSpace(string(gotDone)) != "err" {
				t.Fatalf("doneFile = %q, want %q", string(gotDone), "err")
			}
		})
	}
}
