package core_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

type benchPNGProber struct{}

func (benchPNGProber) ProbeFileMediaMeta(_ context.Context, path string, _ storage.ResourceKind) (core.MediaProbe, bool) {
	f, err := os.Open(path)
	if err != nil {
		return core.MediaProbe{}, false
	}
	defer f.Close()
	img, err := png.Decode(f)
	if err != nil {
		return core.MediaProbe{}, false
	}
	b := img.Bounds()
	return core.MediaProbe{
		Meta: core.MediaMeta{Width: b.Dx(), Height: b.Dy()},
	}, true
}

func makeBenchPNG(t testing.TB, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, color.RGBA{R: uint8(x % 255), G: uint8(y % 255), B: 128, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func seedResources(b *testing.B, db *storage.DB, count int) []string {
	b.Helper()
	ctx := context.Background()
	resStore := storage.ResourceStore{}
	srcStore := storage.SourceStore{}
	tagStore := storage.TagStore{}
	tgStore := storage.TaggingStore{}
	ids := make([]string, count)

	err := db.WithTx(ctx, func(tx *sql.Tx) error {
		tagIDs := make([]string, 20)
		for i := range tagIDs {
			tid := fmt.Sprintf("tag-%02d", i)
			tagIDs[i] = tid
			if err := tagStore.Insert(ctx, tx, storage.TagModel{
				ID:        tid,
				Name:      fmt.Sprintf("topic-%02d", i),
				CreatedAt: int64(1000 + i),
			}); err != nil {
				return err
			}
		}
		for i := 0; i < count; i++ {
			rid := fmt.Sprintf("res-%04d", i)
			ids[i] = rid
			ts := int64(10000 + i)
			if err := resStore.Insert(ctx, tx, storage.ResourceModel{
				ID:        rid,
				Title:     fmt.Sprintf("Resource Title %04d", i),
				Note:      fmt.Sprintf("Note body for resource %04d", i),
				CreatedAt: ts,
				UpdatedAt: ts,
			}); err != nil {
				return err
			}
			if err := srcStore.Insert(ctx, tx, storage.SourceModel{
				ID:          fmt.Sprintf("src-%04d", i),
				ResourceID:  rid,
				Type:        storage.SourceTypeFile,
				Location:    fmt.Sprintf("/tmp/bench/file_%04d.png", i),
				Available:   true,
				IsPreferred: true,
				OrderIndex:  0,
				CreatedAt:   ts,
				UpdatedAt:   ts,
			}); err != nil {
				return err
			}
			for k := 0; k < 2; k++ {
				if err := tgStore.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: rid,
					TagID:      tagIDs[(i+k)%len(tagIDs)],
					CreatedAt:  ts,
				}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		b.Fatalf("seedResources: %v", err)
	}
	return ids
}

func BenchmarkSQLiteWriteAndSearch(b *testing.B) {
	db, err := storage.Open(filepath.Join(b.TempDir(), "bench.db"))
	if err != nil {
		b.Fatalf("open db: %v", err)
	}
	defer db.Close()

	ids := seedResources(b, db, 1000)
	lib := core.NewLibrary(db, nil)
	ctx := context.Background()

	var counter atomic.Int64
	b.ReportAllocs()
	b.ResetTimer()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			n := counter.Add(1)
			if n%8 == 0 {
				rid := ids[int(n)%len(ids)]
				note := fmt.Sprintf("updated-note-%d", n)
				if _, err := lib.UpdateResource(ctx, rid, core.UpdateResourceInput{Note: &note}); err != nil {
					b.Errorf("UpdateResource: %v", err)
				}
			} else {
				tag := fmt.Sprintf("topic-%02d", n%20)
				if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
					Tags:   []string{tag},
					SortBy: "updated_at",
					Limit:  20,
				}); err != nil {
					b.Errorf("SearchResources: %v", err)
				}
			}
		}
	})
}

func BenchmarkApplyInPlaceMove(b *testing.B) {
	dir := b.TempDir()
	db, err := storage.Open(filepath.Join(dir, "bench.db"))
	if err != nil {
		b.Fatalf("open db: %v", err)
	}
	defer db.Close()

	syncRoot := filepath.Join(dir, "sync")
	if err := os.MkdirAll(syncRoot, 0o755); err != nil {
		b.Fatalf("mkdir sync: %v", err)
	}
	const totalFiles = 2000
	const moveCount = 100
	for i := 0; i < totalFiles; i++ {
		p := filepath.Join(syncRoot, fmt.Sprintf("file_%04d_a.txt", i))
		if err := os.WriteFile(p, []byte(fmt.Sprintf("content-%04d", i)), 0o644); err != nil {
			b.Fatalf("write file: %v", err)
		}
	}

	ctx := context.Background()
	lib := core.NewLibrary(db, nil)
	folder, err := lib.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		b.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, core.ReconcileOptions{IsInitialScan: true}); err != nil {
		b.Fatalf("initial reconcile: %v", err)
	}

	toggle := false
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		b.StopTimer()
		fromSuffix, toSuffix := "a", "b"
		if toggle {
			fromSuffix, toSuffix = "b", "a"
		}
		toggle = !toggle
		for j := 0; j < moveCount; j++ {
			oldP := filepath.Join(syncRoot, fmt.Sprintf("file_%04d_%s.txt", j, fromSuffix))
			newP := filepath.Join(syncRoot, fmt.Sprintf("file_%04d_%s.txt", j, toSuffix))
			if err := os.Rename(oldP, newP); err != nil {
				b.Fatalf("rename %s -> %s: %v", oldP, newP, err)
			}
		}
		b.StartTimer()
		res, err := lib.ReconcileSyncFolder(ctx, folder.ID, core.ReconcileOptions{})
		if err != nil {
			b.Fatalf("reconcile move: %v", err)
		}
		if len(res.UpdatedIDs) < moveCount {
			b.Fatalf("expected >= %d updated, got %d", moveCount, len(res.UpdatedIDs))
		}
	}
}

func BenchmarkCreateResourcesBounded(b *testing.B) {
	filesDir := b.TempDir()
	pngData := makeBenchPNG(b, 512, 512)
	const batchSize = 32
	items := make([]core.CreateResourceInput, batchSize)
	for i := 0; i < batchSize; i++ {
		p := filepath.Join(filesDir, fmt.Sprintf("img_%02d.png", i))
		if err := os.WriteFile(p, pngData, 0o644); err != nil {
			b.Fatalf("write png: %v", err)
		}
		items[i] = core.CreateResourceInput{
			Kind:     storage.SourceTypeFile,
			Location: p,
		}
	}

	ctx := context.Background()
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		b.StopTimer()
		db, err := storage.Open(filepath.Join(b.TempDir(), "bench.db"))
		if err != nil {
			b.Fatalf("open db: %v", err)
		}
		lib := core.NewLibrary(db, nil)
		lib.SetMediaMetaProber(benchPNGProber{})
		b.StartTimer()

		summary, err := lib.CreateResourcesBounded(ctx, items, 100)
		if err != nil {
			b.Fatalf("CreateResourcesBounded: %v", err)
		}
		if len(summary.Created) != batchSize {
			b.Fatalf("expected %d created, got %d", batchSize, len(summary.Created))
		}

		b.StopTimer()
		_ = db.Close()
	}
}

func BenchmarkFingerprintBackfill(b *testing.B) {
	dir := b.TempDir()
	filesDir := filepath.Join(dir, "files")
	if err := os.MkdirAll(filesDir, 0o755); err != nil {
		b.Fatalf("mkdir files: %v", err)
	}
	payload := make([]byte, 512*1024) // 512 KiB per file × 200 = 100 MiB
	_, _ = rand.Read(payload)

	const fileCount = 200
	db, err := storage.Open(filepath.Join(dir, "bench.db"))
	if err != nil {
		b.Fatalf("open db: %v", err)
	}
	defer db.Close()

	ctx := context.Background()
	resStore := storage.ResourceStore{}
	srcStore := storage.SourceStore{}
	err = db.WithTx(ctx, func(tx *sql.Tx) error {
		for i := 0; i < fileCount; i++ {
			p := filepath.Join(filesDir, fmt.Sprintf("blob_%03d.bin", i))
			if err := os.WriteFile(p, payload, 0o644); err != nil {
				return err
			}
			rid := fmt.Sprintf("res-%03d", i)
			if err := resStore.Insert(ctx, tx, storage.ResourceModel{
				ID: rid, Title: rid, CreatedAt: int64(i), UpdatedAt: int64(i),
			}); err != nil {
				return err
			}
			if err := srcStore.Insert(ctx, tx, storage.SourceModel{
				ID: fmt.Sprintf("src-%03d", i), ResourceID: rid,
				Type: storage.SourceTypeFile, Location: p,
				Available: true, IsPreferred: true, OrderIndex: 0,
				CreatedAt: int64(i), UpdatedAt: int64(i),
			}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		b.Fatalf("seed files: %v", err)
	}

	lib := core.NewLibrary(db, nil)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		b.StopTimer()
		if _, err := db.SqlDB().ExecContext(ctx, `DELETE FROM source_fingerprints`); err != nil {
			b.Fatalf("clear fingerprints: %v", err)
		}
		b.StartTimer()
		lib.BackfillMissingHashes(ctx)
	}
}

func BenchmarkListLinkedSourcesByFolder(b *testing.B) {
	dir := b.TempDir()
	db, err := storage.Open(filepath.Join(dir, "bench.db"))
	if err != nil {
		b.Fatalf("open db: %v", err)
	}
	defer db.Close()

	ctx := context.Background()
	syncStore := storage.SyncStore{}
	resStore := storage.ResourceStore{}
	srcStore := storage.SourceStore{}
	tagStore := storage.TagStore{}
	tgStore := storage.TaggingStore{}
	folderID := "folder-bench"

	err = db.WithTx(ctx, func(tx *sql.Tx) error {
		if err := syncStore.InsertFolder(ctx, tx, storage.SyncFolderModel{
			ID: folderID, RootPath: "/tmp/bench-sync", Enabled: true, Status: storage.SyncFolderStatusActive, CreatedAt: 1,
		}); err != nil {
			return err
		}
		for t := 0; t < 10; t++ {
			if err := tagStore.Insert(ctx, tx, storage.TagModel{
				ID: fmt.Sprintf("t-%d", t), Name: fmt.Sprintf("tag-%d", t), CreatedAt: 1,
			}); err != nil {
				return err
			}
		}
		for i := 0; i < 1000; i++ {
			rid := fmt.Sprintf("r-%04d", i)
			sid := fmt.Sprintf("s-%04d", i)
			if err := resStore.Insert(ctx, tx, storage.ResourceModel{
				ID: rid, Title: rid, CreatedAt: int64(i), UpdatedAt: int64(i),
			}); err != nil {
				return err
			}
			if err := srcStore.Insert(ctx, tx, storage.SourceModel{
				ID: sid, ResourceID: rid, Type: storage.SourceTypeFile,
				Location:  fmt.Sprintf("/tmp/bench-sync/f_%04d.txt", i),
				Available: true, IsPreferred: true, OrderIndex: 0,
				CreatedAt: int64(i), UpdatedAt: int64(i),
			}); err != nil {
				return err
			}
			if err := syncStore.InsertSourceLink(ctx, tx, storage.SyncSourceLinkModel{
				SourceID: sid, FolderID: folderID,
			}); err != nil {
				return err
			}
			for k := 0; k < 3; k++ {
				if err := tgStore.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: rid, TagID: fmt.Sprintf("t-%d", (i+k)%10), CreatedAt: int64(i),
				}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		b.Fatalf("seed linked sources: %v", err)
	}

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		items, err := syncStore.ListLinkedSourcesByFolder(ctx, db.SqlDB(), folderID)
		if err != nil {
			b.Fatalf("ListLinkedSourcesByFolder: %v", err)
		}
		if len(items) != 1000 {
			b.Fatalf("expected 1000 items, got %d", len(items))
		}
	}
}
