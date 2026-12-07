package scopedpicker

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolveScopedPickerMode(t *testing.T) {
	cases := []struct {
		mode      string
		wantFiles bool
		wantDirs  bool
	}{
		{mode: ScopedPickerModeAny, wantFiles: true, wantDirs: true},
		{mode: ScopedPickerModeDir, wantFiles: false, wantDirs: true},
		{mode: ScopedPickerModeFile, wantFiles: true, wantDirs: false},
		{mode: "unknown", wantFiles: true, wantDirs: true},
	}
	for _, tc := range cases {
		gotFiles, gotDirs := ResolveScopedPickerMode(tc.mode)
		if gotFiles != tc.wantFiles || gotDirs != tc.wantDirs {
			t.Fatalf("mode %q: got (%v, %v), want (%v, %v)", tc.mode, gotFiles, gotDirs, tc.wantFiles, tc.wantDirs)
		}
	}
}

func TestIsPathStrictlyInsideRoot(t *testing.T) {
	tmp := t.TempDir()
	root := filepath.Join(tmp, "sync-root")
	sub := filepath.Join(root, "nested")
	fileInSub := filepath.Join(sub, "asset.png")
	outside := filepath.Join(tmp, "sync-root-sibling", "asset.png")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(outside), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(fileInSub, []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside, []byte("no"), 0o644); err != nil {
		t.Fatal(err)
	}

	resolvedRoot, err := ResolvePickerRoot(root)
	if err != nil {
		t.Fatalf("ResolvePickerRoot failed: %v", err)
	}

	if IsPathStrictlyInsideRoot(resolvedRoot, root) {
		t.Fatal("root itself must not be strictly inside root")
	}
	if !IsPathStrictlyInsideRoot(resolvedRoot, sub) {
		t.Fatal("subdirectory inside root must be accepted")
	}
	if !IsPathStrictlyInsideRoot(resolvedRoot, fileInSub) {
		t.Fatal("file inside root must be accepted")
	}
	if IsPathStrictlyInsideRoot(resolvedRoot, tmp) {
		t.Fatal("parent dir must not be accepted")
	}
	if IsPathStrictlyInsideRoot(resolvedRoot, outside) {
		t.Fatal("sibling prefix dir outside root must not be accepted")
	}
}
