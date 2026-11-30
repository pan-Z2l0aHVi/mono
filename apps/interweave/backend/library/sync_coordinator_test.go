package library

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func newTestSyncRuntime(t *testing.T) *Runtime {
	t.Helper()
	dataDir := t.TempDir()
	rt, err := NewRuntime(RuntimeOptions{
		DataDir: dataDir,
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	rt.Start(context.Background())
	t.Cleanup(func() {
		_ = rt.Close()
	})
	return rt
}

func TestSyncCoordinator_RetryRecoversPausedRootMissing(t *testing.T) {
	rt := newTestSyncRuntime(t)
	coord := rt.SyncCoordinator()
	ctx := context.Background()

	rootParent := t.TempDir()
	syncRoot := filepath.Join(rootParent, "watch-dir")
	if err := os.MkdirAll(syncRoot, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(syncRoot, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write a.txt: %v", err)
	}

	view, err := coord.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}

	// 模拟根目录暂时离线并触发对账进入 paused_root_missing。
	if err := os.RemoveAll(syncRoot); err != nil {
		t.Fatalf("remove syncRoot: %v", err)
	}
	if _, err := rt.Core().RetrySyncFolder(ctx, view.ID); err != nil {
		t.Fatalf("force paused_root_missing: %v", err)
	}
	paused, err := coord.GetSyncFolder(ctx, view.ID)
	if err != nil {
		t.Fatalf("GetSyncFolder: %v", err)
	}
	if paused.Status != storage.SyncFolderStatusPausedRootMissing {
		t.Fatalf("expected paused_root_missing, got %q", paused.Status)
	}

	// 恢复目录并写入新文件，通过 SyncCoordinator.RetrySyncFolder 应重置熔断态并恢复同步。
	if err := os.MkdirAll(syncRoot, 0o755); err != nil {
		t.Fatalf("recreate syncRoot: %v", err)
	}
	if err := os.WriteFile(filepath.Join(syncRoot, "b.txt"), []byte("recovered"), 0o644); err != nil {
		t.Fatalf("write b.txt: %v", err)
	}

	recovered, err := coord.RetrySyncFolder(ctx, view.ID)
	if err != nil {
		t.Fatalf("RetrySyncFolder: %v", err)
	}
	if recovered.Status != storage.SyncFolderStatusActive {
		t.Fatalf("expected active status after retry, got %q (lastError=%q)", recovered.Status, recovered.LastError)
	}
}

func TestSyncCoordinator_RollbackUsesIndependentContextOnCancelledDisable(t *testing.T) {
	rt := newTestSyncRuntime(t)
	coord := rt.SyncCoordinator()
	ctx := context.Background()

	syncRoot := t.TempDir()
	view, err := coord.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}

	// 使用已取消的 ctx 调用 SetSyncFolderEnabled(false)，写库失败后应通过独立回滚 ctx 恢复监听，不留僵尸状态。
	cancelledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := coord.SetSyncFolderEnabled(cancelledCtx, view.ID, false); err == nil {
		t.Fatalf("expected cancelled context error")
	}

	// 数据库中目录仍为 enabled=true，且后续重试/启停可正常执行。
	after, err := coord.GetSyncFolder(ctx, view.ID)
	if err != nil {
		t.Fatalf("GetSyncFolder: %v", err)
	}
	if !after.Enabled {
		t.Fatalf("expected folder to remain enabled after cancelled disable")
	}
}

func TestSyncCoordinator_ConcurrentLifecycleOpsRaceFree(t *testing.T) {
	rt := newTestSyncRuntime(t)
	coord := rt.SyncCoordinator()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	syncRoot := t.TempDir()
	view, err := coord.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}

	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		enabled := i%2 == 0
		wg.Add(1)
		go func(en bool) {
			defer wg.Done()
			_, _ = coord.SetSyncFolderEnabled(ctx, view.ID, en)
		}(enabled)
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		_, _ = coord.RetrySyncFolder(ctx, view.ID)
	}()
	wg.Wait()

	if _, err := coord.RemoveSyncFolder(ctx, view.ID, false); err != nil {
		t.Fatalf("RemoveSyncFolder: %v", err)
	}
}
