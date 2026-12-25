package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestPR1FilePathIndexCaseOnlySelfRename(t *testing.T) {
	dir := t.TempDir()
	oldPath := filepath.Join(dir, "Photo.JPG")
	newPath := filepath.Join(dir, "photo.jpg")
	if err := os.WriteFile(oldPath, []byte("img"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}

	src := Source{ID: "src-1", ResourceID: "res-1", Type: storage.SourceTypeFile, Location: oldPath}
	idx := newFilePathIndex([]Source{src})

	// Case-only self-rename must NEVER report self-conflict.
	if conflicts := idx.Conflicts(newPath, "src-1"); len(conflicts) != 0 {
		t.Fatalf("expected zero conflicts for self-rename, got %+v", conflicts)
	}
	// Another source targeting the exact same path must always conflict on every OS.
	if conflicts := idx.Conflicts(oldPath, "src-other"); len(conflicts) != 1 {
		t.Fatalf("expected 1 conflict for other source on exact path, got %d", len(conflicts))
	}
	// Case-variant conflict only applies on case-insensitive platforms (darwin/windows),
	// where PlatformPathKey folds case; on Linux paths are case-sensitive so Photo.JPG != photo.jpg.
	if runtime.GOOS == "darwin" || runtime.GOOS == "windows" {
		if conflicts := idx.Conflicts(newPath, "src-other"); len(conflicts) != 1 {
			t.Fatalf("expected 1 conflict for other source on case-insensitive FS, got %d", len(conflicts))
		}
	} else {
		if conflicts := idx.Conflicts(newPath, "src-other"); len(conflicts) != 0 {
			t.Fatalf("expected 0 conflicts for different-case path on case-sensitive FS, got %d", len(conflicts))
		}
	}

	idx.UpdateMove(oldPath, newPath, "src-1")
	if !idx.HasKey(newPath) {
		t.Fatalf("expected newPath key to be present after UpdateMove")
	}
	if conflicts := idx.Conflicts(newPath, "src-1"); len(conflicts) != 0 {
		t.Fatalf("expected zero self-conflicts after UpdateMove, got %+v", conflicts)
	}

	// Verify HasNormalizedConflictAgainst catches concurrently inserted sources (including symlink aliases)
	// that were not present in the initial filePathIndex snapshot.
	t.Run("concurrent_symlink_conflict", func(t *testing.T) {
		symlinkPath := filepath.Join(dir, "alias-photo.jpg")
		if err := os.Symlink(oldPath, symlinkPath); err != nil {
			t.Skipf("symlink unsupported: %v", err)
		}
		live := []Source{
			{ID: "src-1", ResourceID: "res-1", Type: storage.SourceTypeFile, Location: newPath},
			{ID: "src-concurrent", ResourceID: "res-2", Type: storage.SourceTypeFile, Location: symlinkPath},
		}
		if !idx.HasNormalizedConflictAgainst(oldPath, "src-1", live) {
			t.Fatalf("expected HasNormalizedConflictAgainst to detect concurrent symlink conflict")
		}
		if idx.HasNormalizedConflictAgainst(oldPath, "src-concurrent", []Source{{ID: "src-concurrent", ResourceID: "res-2", Type: storage.SourceTypeFile, Location: symlinkPath}}) {
			t.Fatalf("expected excludeSourceID to be excluded from live conflict check")
		}
	})
}

func TestPR1ListTagsCountFilterValidation(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "tags.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	lib := NewLibrary(db, nil)
	ctx := context.Background()

	f1 := filepath.Join(t.TempDir(), "a.txt")
	f2 := filepath.Join(t.TempDir(), "b.txt")
	_ = os.WriteFile(f1, []byte("a"), 0o644)
	_ = os.WriteFile(f2, []byte("b"), 0o644)

	if _, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, Tags: []string{"common", "solo"}}); err != nil {
		t.Fatalf("CreateResource 1: %v", err)
	}
	if _, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2, Tags: []string{"common"}}); err != nil {
		t.Fatalf("CreateResource 2: %v", err)
	}

	min2, max1, neg := 2, 1, -1
	res, err := lib.ListTags(ctx, ListTagsQuery{MinResourceCount: &min2})
	if err != nil {
		t.Fatalf("ListTags min=2: %v", err)
	}
	if res.Total != 1 || len(res.Items) != 1 || res.Items[0].Tag.Name != "common" {
		t.Fatalf("expected only 'common', got %+v", res)
	}

	resMax, err := lib.ListTags(ctx, ListTagsQuery{MaxResourceCount: &max1})
	if err != nil {
		t.Fatalf("ListTags max=1: %v", err)
	}
	if resMax.Total != 1 || len(resMax.Items) != 1 || resMax.Items[0].Tag.Name != "solo" {
		t.Fatalf("expected only 'solo', got %+v", resMax)
	}

	if _, err := lib.ListTags(ctx, ListTagsQuery{MinResourceCount: &neg}); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for negative min, got %v", err)
	}
	if _, err := lib.ListTags(ctx, ListTagsQuery{MinResourceCount: &min2, MaxResourceCount: &max1}); !errors.Is(err, ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for min > max, got %v", err)
	}
}

func TestPR1BoundedMapSnapshotAndCreateBoundedOrder(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "snap.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	lib := NewLibrary(db, nil)
	ctx := context.Background()
	dir := t.TempDir()

	items := make([]CreateResourceInput, 12)
	for i := range items {
		p := filepath.Join(dir, string(rune('a'+i))+".txt")
		_ = os.WriteFile(p, []byte("x"), 0o644)
		items[i] = CreateResourceInput{
			Kind:     storage.SourceTypeFile,
			Location: p,
			Tags:     []string{"shared", string(rune('a' + i))},
		}
	}
	// Append duplicate of item 0 to verify deterministic skipping in parallel CreateResourcesBounded.
	items = append(items, items[0])

	summary, err := lib.CreateResourcesBounded(ctx, items, 50)
	if err != nil {
		t.Fatalf("CreateResourcesBounded: %v", err)
	}
	if len(summary.Created) != 12 || len(summary.Skipped) != 1 || summary.Skipped[0].Index != 12 {
		t.Fatalf("unexpected summary: created=%d skipped=%+v failed=%+v", len(summary.Created), summary.Skipped, summary.Failed)
	}
	for i, c := range summary.Created {
		if c.Index != i {
			t.Fatalf("expected deterministic order index %d, got %d", i, c.Index)
		}
	}

	// Verify CreateResourcesBounded preserves createResourceNoNotify semantics (requireServableFile=false):
	// missing local files are persisted as unavailable rather than rejected with ErrFileNotServable.
	missingPath := filepath.Join(dir, "does-not-exist.txt")
	missingSummary, err := lib.CreateResourcesBounded(ctx, []CreateResourceInput{
		{Kind: storage.SourceTypeFile, Location: missingPath},
	}, 50)
	if err != nil {
		t.Fatalf("CreateResourcesBounded missing file: %v", err)
	}
	if len(missingSummary.Created) != 1 || len(missingSummary.Failed) != 0 {
		t.Fatalf("expected missing file to be created as unavailable, got created=%d failed=%+v", len(missingSummary.Created), missingSummary.Failed)
	}
	missingView := missingSummary.Created[0].View
	if missingView == nil || len(missingView.Sources) != 1 || missingView.Sources[0].Available {
		t.Fatalf("expected persisted source available=false, got %+v", missingView)
	}

	// Concurrent reads of GetGlobalMapBounded + writes under -race.
	var wg sync.WaitGroup
	for g := 0; g < 4; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for k := 0; k < 10; k++ {
				if _, err := lib.GetGlobalMapBounded(ctx, GlobalMapOptions{MaxNodes: 10, MaxEdges: 20}); err != nil {
					t.Errorf("GetGlobalMapBounded: %v", err)
				}
			}
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		for k := 0; k < 5; k++ {
			fp := filepath.Join(dir, string(rune('m'+k))+".txt")
			_ = os.WriteFile(fp, []byte("w"), 0o644)
			if _, err := lib.CreateResourcesBounded(ctx, []CreateResourceInput{{Kind: storage.SourceTypeFile, Location: fp}}, 50); err != nil {
				t.Errorf("concurrent CreateResourcesBounded: %v", err)
			}
		}
	}()
	wg.Wait()
}
