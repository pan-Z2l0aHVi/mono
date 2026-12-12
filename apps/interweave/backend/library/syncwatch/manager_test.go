package syncwatch

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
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
	mgr.StartWorker(folder.ID, WorkerStartOptions{IsInitial: true})

	// 等待首扫完成且实时监听进入事件循环后再在目录内新建子目录与文件。
	w := mgr.activeWorker(folder.ID)
	if w == nil {
		t.Fatal("expected active worker for sync folder")
	}
	readyStart := time.Now()
	select {
	case <-w.ready:
	case <-w.done:
		f, _ := lib.GetSyncFolder(ctx, folder.ID)
		t.Fatalf("sync folder worker exited before becoming ready after %v (folder status=%q, lastError=%q)", time.Since(readyStart), f.Status, f.LastError)
	case <-time.After(3 * time.Second):
		f, _ := lib.GetSyncFolder(ctx, folder.ID)
		t.Fatalf("timed out after %v waiting for sync folder worker initial scan and watcher ready (folder status=%q, lastError=%q)", time.Since(readyStart), f.Status, f.LastError)
	}
	subDir := filepath.Join(root, "photos")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	fileA := filepath.Join(subDir, "hello.txt")
	if err := os.WriteFile(fileA, []byte("hello-world"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	describeResources := func() string {
		all, err := lib.ListResources(ctx)
		if err != nil {
			return fmt.Sprintf("ListResources error=%v", err)
		}
		titles := make([]string, 0, len(all))
		for _, item := range all {
			titles = append(titles, fmt.Sprintf("%q(manual=%v)", item.Resource.Title, item.Manual))
		}
		return fmt.Sprintf("count=%d titles=[%s]", len(all), strings.Join(titles, ", "))
	}

	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 1 && all[0].Resource.Title == "hello.txt" && !all[0].Manual
	}, "expected hello.txt to be auto-imported via live watcher", describeResources)

	// 目录内重命名：应原位更新标题而不新建重复资源。
	fileB := filepath.Join(subDir, "renamed.txt")
	if err := os.Rename(fileA, fileB); err != nil {
		t.Fatalf("rename: %v", err)
	}
	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 1 && all[0].Resource.Title == "renamed.txt"
	}, "expected renamed.txt to update in-place", describeResources)

	// 本地删除未编辑资源：应自动从库中移除。
	if err := os.Remove(fileB); err != nil {
		t.Fatalf("remove: %v", err)
	}
	waitForCondition(t, 3*time.Second, func() bool {
		all, _ := lib.ListResources(ctx)
		return len(all) == 0
	}, "expected deleted unedited file to be removed automatically", describeResources)
}

func waitForCondition(t *testing.T, timeout time.Duration, pred func() bool, msg string, describeState func() string) {
	t.Helper()
	start := time.Now()
	deadline := start.Add(timeout)
	for time.Now().Before(deadline) {
		if pred() {
			return
		}
		time.Sleep(40 * time.Millisecond)
	}
	state := ""
	if describeState != nil {
		state = " (" + describeState() + ")"
	}
	t.Fatalf("timed out after %v: %s%s", time.Since(start), msg, state)
}
