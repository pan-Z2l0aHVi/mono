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

	gotNewPath, found, err := lib.FindMovedFileCandidate(context.Background(), srcID, []string{newPath})
	if err != nil {
		t.Fatalf("FindMovedFileCandidate error: %v", err)
	}
	if !found || gotNewPath != newPath {
		t.Fatalf("expected moved candidate %q, got found=%v path=%q", newPath, found, gotNewPath)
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
	gotNewPath, found, err := lib.FindMovedFileCandidate(context.Background(), srcID, nil)
	if err != nil {
		t.Fatalf("FindMovedFileCandidate error: %v", err)
	}
	if !found || gotNewPath != newPath {
		t.Fatalf("expected layer 2 scan to find %q, got found=%v path=%q", newPath, found, gotNewPath)
	}
}

func TestFollowMovedFileSilentlyUpdatesLocation(t *testing.T) {
	lib := openTestMoveLibrary(t)
	dir := resolveFixtureRoot(t, t.TempDir())
	oldPath := filepath.Join(dir, "before.txt")
	if err := os.WriteFile(oldPath, []byte("silent follow payload"), 0o600); err != nil {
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

	newPath := filepath.Join(dir, "after.txt")
	if err := os.Rename(oldPath, newPath); err != nil {
		t.Fatalf("rename: %v", err)
	}

	followed, err := lib.FollowMovedFile(context.Background(), srcID, []string{newPath})
	if err != nil {
		t.Fatalf("FollowMovedFile error: %v", err)
	}
	if !followed {
		t.Fatalf("expected FollowMovedFile to succeed")
	}

	updated, err := lib.GetResource(context.Background(), res.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource: %v", err)
	}
	if updated.Sources[0].Location != newPath {
		t.Fatalf("expected updated location %q, got %q", newPath, updated.Sources[0].Location)
	}
	if !updated.Sources[0].Available {
		t.Fatalf("expected source to remain available after silent follow")
	}
}

func TestFollowMovedFileReturnsFalseWhenMissing(t *testing.T) {
	lib := openTestMoveLibrary(t)
	dir := resolveFixtureRoot(t, t.TempDir())
	oldPath := filepath.Join(dir, "deleted.txt")
	if err := os.WriteFile(oldPath, []byte("gone forever"), 0o600); err != nil {
		t.Fatalf("write original: %v", err)
	}

	res, err := lib.CreateResource(context.Background(), CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: oldPath,
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	if err := os.Remove(oldPath); err != nil {
		t.Fatalf("remove: %v", err)
	}

	followed, err := lib.FollowMovedFile(context.Background(), res.Sources[0].ID, nil)
	if err != nil {
		t.Fatalf("FollowMovedFile error: %v", err)
	}
	if followed {
		t.Fatalf("expected FollowMovedFile to return false when file is deleted")
	}
}

func TestReconcileSyncFolder_ManualFileLiveMoveFollowsWithoutDuplicate(t *testing.T) {
	lib := openTestMoveLibrary(t)
	ctx := context.Background()
	root := resolveFixtureRoot(t, t.TempDir())
	oldPath := filepath.Join(root, "manual-note.txt")
	if err := os.WriteFile(oldPath, []byte("manual file inside sync folder"), 0o600); err != nil {
		t.Fatalf("write original: %v", err)
	}

	// 先以手动资源纳入，再将所在目录配置为同步文件夹。
	res, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: oldPath,
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("initial reconcile: %v", err)
	}

	// 运行期重命名手动文件：实时对账应静默跟随更新，不额外创建重复的自动同步资源。
	newPath := filepath.Join(root, "manual-note-renamed.txt")
	if err := os.Rename(oldPath, newPath); err != nil {
		t.Fatalf("rename: %v", err)
	}
	recRes, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{FollowManualMoves: true})
	if err != nil {
		t.Fatalf("live reconcile after rename: %v", err)
	}
	if len(recRes.AddedIDs) != 0 {
		t.Fatalf("expected no duplicate auto-synced resource, got AddedIDs=%v", recRes.AddedIDs)
	}

	updated, err := lib.GetResource(ctx, res.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource: %v", err)
	}
	if updated.Sources[0].Location != newPath || !updated.Sources[0].Available {
		t.Fatalf("expected manual source silently followed to %q and available, got loc=%q avail=%v", newPath, updated.Sources[0].Location, updated.Sources[0].Available)
	}

	// 运行期删除该手动文件：实时对账应直接标记为已失效。
	if err := os.Remove(newPath); err != nil {
		t.Fatalf("remove: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{FollowManualMoves: true}); err != nil {
		t.Fatalf("live reconcile after delete: %v", err)
	}
	afterDelete, err := lib.GetResource(ctx, res.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource after delete: %v", err)
	}
	if afterDelete.Sources[0].Available {
		t.Fatalf("expected manual source to be marked unavailable after delete")
	}
}

func TestReconcileColdStartDoesNotFollowMovedManualFile(t *testing.T) {
	lib := openTestMoveLibrary(t)
	ctx := context.Background()
	root := resolveFixtureRoot(t, t.TempDir())
	oldPath := filepath.Join(root, "offline-manual.txt")
	if err := os.WriteFile(oldPath, []byte("offline moved manual file"), 0o600); err != nil {
		t.Fatalf("write original: %v", err)
	}

	res, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: oldPath,
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("initial reconcile: %v", err)
	}

	// 模拟应用关闭期间文件被移走，随后冷启动执行普通对账（IsInitialScan=false, IncludeManualHealth=true, FollowManualMoves=false）。
	newPath := filepath.Join(root, "offline-manual-moved.txt")
	if err := os.Rename(oldPath, newPath); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IncludeManualHealth: true}); err != nil {
		t.Fatalf("cold-start reconcile: %v", err)
	}

	after, err := lib.GetResource(ctx, res.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource: %v", err)
	}
	if after.Sources[0].Location != oldPath {
		t.Fatalf("cold-start reconcile must not silently follow moved manual file, got loc=%q", after.Sources[0].Location)
	}
	if after.Sources[0].Available {
		t.Fatalf("expected offline-moved manual file to be marked unavailable on cold-start reconcile")
	}
}
