package service

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestPR1BatchIDEntryPointerNoClobber(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "batch.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	lib := core.NewLibrary(db, nil)
	svc := NewResourceService(lib)

	// Simulate an existing batch entry registered with batchID "dup" and ensure a concurrent/older
	// CreateResources completing does NOT remove a newer entry that replaced the same batchID.
	dir := t.TempDir()
	f := filepath.Join(dir, "sample.txt")
	_ = os.WriteFile(f, []byte("hello"), 0o644)

	newerCancelled := make(chan struct{})
	newerEntry := &batchEntry{cancel: func() { close(newerCancelled) }}

	// Start batch 1 and let a hook replace s.batches["dup"] mid-flight.
	done := make(chan struct{})
	svc.emitMu.Lock()
	svc.emit = func(name string, data any) {
		if name == ResourceBatchProgressEventName {
			svc.batchesMu.Lock()
			svc.batches["dup"] = newerEntry
			svc.batchesMu.Unlock()
		}
	}
	svc.emitMu.Unlock()

	go func() {
		defer close(done)
		_, _ = svc.CreateResources(context.Background(), "dup", []CreateResourceInputDTO{
			{Kind: storage.SourceTypeFile, Location: f},
		})
	}()

	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("CreateResources timed out")
	}

	// Newer entry must still be present in s.batches["dup"] and cancellable.
	if err := svc.CancelResourceBatch("dup"); err != nil {
		t.Fatalf("CancelResourceBatch: %v", err)
	}
	select {
	case <-newerCancelled:
	case <-time.After(time.Second):
		t.Fatal("expected newer batch entry to remain registered and be cancelled")
	}
}
