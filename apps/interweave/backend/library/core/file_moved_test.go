package core

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func openTestMoveLibrary(t *testing.T) *Library {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	lib := NewLibrary(db, remote.NewFetcher())
	t.Cleanup(func() {
		lib.ShutdownRecoveryScans()
		_ = db.Close()
	})
	return lib
}

func TestFindMovedFileCandidate_Layer1RecentCreate(t *testing.T) {
	lib := openTestMoveLibrary(t)
	dir := resolveFixtureRoot(t, t.TempDir())
	oldPath := filepath.Join(dir, "original.txt")
	if err := os.WriteFile(oldPath, []byte("hello moved world"), 0o600); err != nil {
		t.Fatalf("write original: %v", err)
	}

	res, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: oldPath,
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	srcID := res.Sources[0].ID

	newPath := filepath.Join(dir, "renamed.txt")
	if err := os.Rename(oldPath, newPath); err != nil {
		t.Fatalf("rename: %v", err)
	}

	cand, found, err := lib.FindMovedFileCandidate(context.Background(), srcID, []string{newPath})
	if err != nil {
		t.Fatalf("FindMovedFileCandidate error: %v", err)
	}
	if !found || cand == nil {
		t.Fatalf("expected moved candidate to be found")
	}
	if cand.OldLocation != oldPath || cand.NewLocation != newPath {
		t.Fatalf("unexpected locations: %+v", cand)
	}
	if cand.ResourceTitle != res.Resource.Title {
		t.Fatalf("expected title %q, got %q", res.Resource.Title, cand.ResourceTitle)
	}
}

func TestFindMovedFileCandidate_Layer2UnwatchedSiblingDir(t *testing.T) {
	lib := openTestMoveLibrary(t)
	root := resolveFixtureRoot(t, t.TempDir())
	srcDir := filepath.Join(root, "inbox")
	dstDir := filepath.Join(root, "archive")
	if err := os.MkdirAll(srcDir, 0o755); err != nil {
		t.Fatalf("mkdir srcDir: %v", err)
	}
	if err := os.MkdirAll(dstDir, 0o755); err != nil {
		t.Fatalf("mkdir dstDir: %v", err)
	}
	oldPath := filepath.Join(srcDir, "photo.txt")
	if err := os.WriteFile(oldPath, []byte("unique moved payload for layer2"), 0o600); err != nil {
		t.Fatalf("write original: %v", err)
	}

	res, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: oldPath,
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	srcID := res.Sources[0].ID

	newPath := filepath.Join(dstDir, "photo-moved.txt")
	if err := os.Rename(oldPath, newPath); err != nil {
		t.Fatalf("rename across dirs: %v", err)
	}

	// 空 recentCreates，强制走第 2 层轻量定向扫描。
	cand, found, err := lib.FindMovedFileCandidate(context.Background(), srcID, nil)
	if err != nil {
		t.Fatalf("FindMovedFileCandidate error: %v", err)
	}
	if !found || cand == nil {
		t.Fatalf("expected layer 2 scan to find moved file")
	}
	if cand.NewLocation != newPath {
		t.Fatalf("expected %q, got %q", newPath, cand.NewLocation)
	}
}
