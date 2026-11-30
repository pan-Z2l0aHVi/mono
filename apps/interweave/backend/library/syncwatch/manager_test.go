package syncwatch

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestSyncWatchLiveCreateRenameAndDelete(t *testing.T) {
	origDebounce := debounceWindow
	debounceWindow = 50 * time.Millisecond
	t.Cleanup(func() { debounceWindow = origDebounce })

	dbPath := filepath.Join(t.TempDir(), "library.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	lib := core.NewLibrary(db, nil)
	mgr := NewManager(lib)
	ctx := context.Background()
	mgr.Start(ctx)
	t.Cleanup(mgr.Stop)

	root := t.TempDir()
	folder, err := lib.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	mgr.OnFolderAdded(folder.ID)

	// 等待首扫就绪后在目录内新建子目录与文件。
	time.Sleep(100 * time.Millisecond)
	subDir := filepath.Join(root, "photos")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	fileA := filepath.Join(subDir, "hello.txt")
	if err := os.WriteFile(fileA, []byte("hello-world"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 1 && all[0].Resource.Title == "hello.txt" && !all[0].Manual
	}, "expected hello.txt to be auto-imported via live watcher")

	// 目录内重命名：应原位更新标题而不新建重复资源。
	fileB := filepath.Join(subDir, "renamed.txt")
	if err := os.Rename(fileA, fileB); err != nil {
		t.Fatalf("rename: %v", err)
	}
	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 1 && all[0].Resource.Title == "renamed.txt"
	}, "expected renamed.txt to update in-place")

	// 本地删除未编辑资源：应自动从库中移除。
	if err := os.Remove(fileB); err != nil {
		t.Fatalf("remove: %v", err)
	}
	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 0
	}, "expected deleted unedited file to be removed automatically")
}

func TestSyncWatchAutoRecoversMissingRoot(t *testing.T) {
	origPoll := rootMissingPollInterval
	origDebounce := debounceWindow
	rootMissingPollInterval = 40 * time.Millisecond
	debounceWindow = 40 * time.Millisecond
	t.Cleanup(func() {
		rootMissingPollInterval = origPoll
		debounceWindow = origDebounce
	})

	dbPath := filepath.Join(t.TempDir(), "library.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	lib := core.NewLibrary(db, nil)
	ctx := context.Background()

	root := filepath.Join(t.TempDir(), "sync-root")
	if err := os.MkdirAll(root, 0o755); err != nil {
		t.Fatalf("mkdir root: %v", err)
	}
	folder, err := lib.AddSyncFolder(ctx, core.AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if err := os.RemoveAll(root); err != nil {
		t.Fatalf("remove root: %v", err)
	}
	if _, err := lib.RetrySyncFolder(ctx, folder.ID); err != nil {
		t.Fatalf("RetrySyncFolder missing: %v", err)
	}
	current, err := lib.GetSyncFolder(ctx, folder.ID)
	if err != nil || current.Status != storage.SyncFolderStatusPausedRootMissing {
		t.Fatalf("expected paused_root_missing, got %+v err=%v", current, err)
	}

	mgr := NewManager(lib)
	mgr.Start(ctx)
	t.Cleanup(mgr.Stop)

	// 把原路径目录建回来并放入文件，应无需手工触发自动恢复为 active 并同步入库。
	if err := os.MkdirAll(root, 0o755); err != nil {
		t.Fatalf("recreate root: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "recovered.txt"), []byte("back"), 0o644); err != nil {
		t.Fatalf("write recovered.txt: %v", err)
	}

	waitForCondition(t, 3*time.Second, func() bool {
		f, fErr := lib.GetSyncFolder(ctx, folder.ID)
		all, _ := lib.ListResources(ctx)
		return fErr == nil && f.Status == storage.SyncFolderStatusActive && len(all) == 1 && all[0].Resource.Title == "recovered.txt"
	}, "expected paused_root_missing folder to auto-recover once directory returned")
}

func waitForCondition(t *testing.T, timeout time.Duration, pred func() bool, msg string) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if pred() {
			return
		}
		time.Sleep(40 * time.Millisecond)
	}
	t.Fatal(msg)
}
