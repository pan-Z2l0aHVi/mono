package core

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func newTestLibrary(t *testing.T) *Library {
	t.Helper()
	db := openTestDB(t)
	return NewLibrary(db, nil)
}

func writeTestFile(t *testing.T, path string, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func TestSyncPrescanAndOverlapValidation(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	writeTestFile(t, filepath.Join(root, "a.png"), "img-a")
	writeTestFile(t, filepath.Join(root, "sub", "b.png"), "img-b")
	writeTestFile(t, filepath.Join(root, "sub", "nested", "c.txt"), "txt-c")
	writeTestFile(t, filepath.Join(root, ".hidden.png"), "hidden")
	writeTestFile(t, filepath.Join(root, ".git", "config"), "git")
	writeTestFile(t, filepath.Join(root, "node_modules", "pkg", "index.js"), "nm")
	writeTestFile(t, filepath.Join(root, "Thumbs.db"), "thumbs")
	writeTestFile(t, filepath.Join(root, "draft.tmp"), "tmp")
	writeTestFile(t, filepath.Join(root, "~$doc.docx"), "office-tmp")

	// 手动导入 a.png：预扫应跳过已有手动资源。
	if _, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: filepath.Join(root, "a.png"),
	}); err != nil {
		t.Fatalf("CreateResource: %v", err)
	}

	prescan, err := lib.PrescanSyncFolder(ctx, root, nil)
	if err != nil {
		t.Fatalf("PrescanSyncFolder: %v", err)
	}
	if prescan.TotalFiles != 2 {
		t.Fatalf("expected 2 prescan files (b.png + c.txt), got %d", prescan.TotalFiles)
	}
	if len(prescan.Subdirs) != 1 || prescan.Subdirs[0].RelPath != "sub" || prescan.Subdirs[0].FileCount != 2 {
		t.Fatalf("unexpected subdirs: %+v", prescan.Subdirs)
	}

	// 添加根目录后，重复或父子嵌套目录必须被拦截。
	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root}); err != ErrSyncRootOverlapsExisting {
		t.Fatalf("expected duplicate overlap error, got %v", err)
	}
	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: filepath.Join(root, "sub")}); err != ErrSyncRootOverlapsExisting {
		t.Fatalf("expected nested child overlap error, got %v", err)
	}
	if folder.Status != storage.SyncFolderStatusActive {
		t.Fatalf("expected active status, got %s", folder.Status)
	}
}

func TestSyncReconcileMoveDeleteGradingAndDeletedFileLoop(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := resolveFixtureRoot(t, t.TempDir())
	fUnedited := filepath.Join(root, "unedited.txt")
	fEdited := filepath.Join(root, "edited.txt")
	fMove := filepath.Join(root, "move-me.txt")
	fManual := filepath.Join(root, "manual.txt")
	writeTestFile(t, fUnedited, "u1")
	writeTestFile(t, fEdited, "e1")
	writeTestFile(t, fMove, "m1-unique-content")
	writeTestFile(t, fManual, "man1")

	manualRes, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: fManual,
	})
	if err != nil {
		t.Fatalf("CreateResource manual: %v", err)
	}
	if !manualRes.Manual {
		t.Fatalf("expected manual resource to have Manual=true")
	}

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	rec, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder initial: %v", err)
	}
	if len(rec.AddedIDs) != 3 {
		t.Fatalf("expected 3 auto-synced resources, got %d", len(rec.AddedIDs))
	}

	// 校验 GetResourcesByIDs 与 Manual=false 投影。
	views, err := lib.GetResourcesByIDs(ctx, rec.AddedIDs)
	if err != nil {
		t.Fatalf("GetResourcesByIDs: %v", err)
	}
	byTitle := make(map[string]ResourceView)
	for _, v := range views {
		if v.Manual {
			t.Errorf("expected auto-synced resource %s to have Manual=false", v.Resource.Title)
		}
		byTitle[v.Resource.Title] = v
	}

	// 给 fEdited 打标签；把 fMove 在目录内重命名移动；把 fUnedited 与 fEdited 从磁盘删除。
	editedID := byTitle["edited.txt"].Resource.ID
	impTags := []string{"重要"}
	if _, err := lib.UpdateResource(ctx, editedID, UpdateResourceInput{Tags: &impTags}); err != nil {
		t.Fatalf("SetResourceTags: %v", err)
	}
	movedPath := filepath.Join(root, "sub", "renamed.txt")
	if err := os.MkdirAll(filepath.Dir(movedPath), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.Rename(fMove, movedPath); err != nil {
		t.Fatalf("rename: %v", err)
	}
	_ = os.Remove(fUnedited)
	_ = os.Remove(fEdited)
	_ = os.Remove(fManual)

	rec2, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IncludeManualHealth: true})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder 2: %v", err)
	}
	if len(rec2.AddedIDs) != 0 {
		t.Fatalf("expected 0 newly added after in-place move, got %d", len(rec2.AddedIDs))
	}
	if len(rec2.RemovedIDs) != 1 || rec2.RemovedIDs[0] != byTitle["unedited.txt"].Resource.ID {
		t.Fatalf("expected unedited.txt to be removed, got %+v", rec2.RemovedIDs)
	}

	// 验证 fEdited 保留并转为不可用。
	editedView, err := lib.GetResource(ctx, editedID)
	if err != nil {
		t.Fatalf("expected edited resource to survive delete: %v", err)
	}
	if editedView.Sources[0].Available {
		t.Fatalf("expected edited resource source to be marked unavailable")
	}

	// 验证 fManual 保留（只读自愈标为不可用，不被自动删除）。
	manualView, err := lib.GetResource(ctx, manualRes.Resource.ID)
	if err != nil {
		t.Fatalf("expected manual resource to survive: %v", err)
	}
	if manualView.Sources[0].Available {
		t.Fatalf("expected manual resource to be marked unavailable by read-only health check")
	}

	// 验证 fMove 原位更新了 location 与未编辑标题。
	movedID := byTitle["move-me.txt"].Resource.ID
	movedView, err := lib.GetResource(ctx, movedID)
	if err != nil {
		t.Fatalf("GetResource moved: %v", err)
	}
	if movedView.Resource.Title != "renamed.txt" {
		t.Fatalf("expected unedited title to update to renamed.txt, got %q", movedView.Resource.Title)
	}
	if movedView.Sources[0].Location != movedPath {
		t.Fatalf("expected location %q, got %q", movedPath, movedView.Sources[0].Location)
	}

	// 验证本地删除未编辑文件不写 deleted_file：放回同名文件可重新同步。
	writeTestFile(t, fUnedited, "u1-restored")
	rec3, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder 3: %v", err)
	}
	if len(rec3.AddedIDs) != 1 {
		t.Fatalf("expected locally restored file to re-import, got %d", len(rec3.AddedIDs))
	}

	// 验证用户在 App 内显式 DeleteResource 会写入 deleted_file，防止下次对账回流。
	if err := lib.DeleteResource(ctx, movedID); err != nil {
		t.Fatalf("DeleteResource: %v", err)
	}
	rec4, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder 4: %v", err)
	}
	if len(rec4.AddedIDs) != 0 {
		t.Fatalf("expected deleted_file exclusion to prevent re-import, got %+v", rec4.AddedIDs)
	}
	folderView, err := lib.GetSyncFolder(ctx, folder.ID)
	if err != nil {
		t.Fatalf("GetSyncFolder: %v", err)
	}
	if len(folderView.Exclusions) != 1 || folderView.Exclusions[0].Kind != storage.SyncExclusionKindDeletedFile || folderView.Exclusions[0].Pattern != "sub/renamed.txt" {
		t.Fatalf("unexpected exclusions after user delete: %+v", folderView.Exclusions)
	}

	// 删除该 deleted_file 排除规则后，单路径补扫立即恢复。
	if _, err := lib.RemoveSyncExclusion(ctx, folderView.Exclusions[0].ID); err != nil {
		t.Fatalf("RemoveSyncExclusion: %v", err)
	}
	rec5, err := lib.ReconcileSinglePath(ctx, folder.ID, "sub/renamed.txt")
	if err != nil {
		t.Fatalf("ReconcileSinglePath: %v", err)
	}
	if len(rec5.AddedIDs) != 1 {
		t.Fatalf("expected deleted_file recovery to re-import 1 item, got %d", len(rec5.AddedIDs))
	}
}

func TestSyncExclusionDetachAndRemoveFolderInvariant(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	for i := range 3 {
		writeTestFile(t, filepath.Join(root, "keep", fmt.Sprintf("k%d.txt", i)), "keep")
		writeTestFile(t, filepath.Join(root, "drop", fmt.Sprintf("d%d.txt", i)), "drop")
	}

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}

	// 新增 dir 排除 drop：同事务移除未编辑的自动同步资源，保留未排除的 keep 资源。
	if _, err := lib.AddSyncExclusion(ctx, folder.ID, storage.SyncExclusionKindDir, "drop"); err != nil {
		t.Fatalf("AddSyncExclusion: %v", err)
	}
	// 再次对账不应误删或误熔断。
	rec, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder after excl: %v", err)
	}
	if rec.TrippedState != "" || len(rec.RemovedIDs) != 0 {
		t.Fatalf("expected no trip and no removal after adding dir exclusion, got %+v", rec)
	}
	all, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources: %v", err)
	}
	manualCount, autoCount := 0, 0
	for _, v := range all {
		if v.Manual {
			manualCount++
		} else {
			autoCount++
		}
	}
	if manualCount != 0 || autoCount != 3 {
		t.Fatalf("expected 0 manual (removed unedited drop) + 3 auto (keep), got manual=%d auto=%d", manualCount, autoCount)
	}

	// 移除同步目录默认保留资源并全部转为 manual=true，重加目录不会重复建库。
	if _, err := lib.RemoveSyncFolder(ctx, folder.ID, false); err != nil {
		t.Fatalf("RemoveSyncFolder: %v", err)
	}
	folder2, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder again: %v", err)
	}
	recAgain, err := lib.ReconcileSyncFolder(ctx, folder2.ID, ReconcileOptions{IsInitialScan: true})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder again: %v", err)
	}
	// keep/ 的 3 个资源已转为 manual 保留，重加不重复建库；drop/ 曾被排除移除，无排除规则重加时会重新同步这 3 个文件。
	if len(recAgain.AddedIDs) != 3 {
		t.Fatalf("expected 3 re-synced drop files and 0 duplicates for keep, got %d", len(recAgain.AddedIDs))
	}
}

func TestSyncMassDeleteCircuitBreakerAndRecovery(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	for i := range 22 {
		writeTestFile(t, filepath.Join(root, fmt.Sprintf("f%02d.txt", i)), fmt.Sprintf("body-%d", i))
	}
	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder initial: %v", err)
	}

	// 删除 20 个文件（≥20 且 ≥50%），应触发 paused_mass_delete 熔断，不删任何资源。
	for i := range 20 {
		_ = os.Remove(filepath.Join(root, fmt.Sprintf("f%02d.txt", i)))
	}
	rec, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil {
		t.Fatalf("ReconcileSyncFolder breaker: %v", err)
	}
	if rec.TrippedState != storage.SyncFolderStatusPausedMassDelete {
		t.Fatalf("expected paused_mass_delete, got %s", rec.TrippedState)
	}
	all, _ := lib.ListResources(ctx)
	if len(all) != 22 {
		t.Fatalf("expected all 22 resources protected during breaker, got %d", len(all))
	}

	// 错误代际号被拒绝，并刷新最新熔断代际快照。
	view, _ := lib.GetSyncFolder(ctx, folder.ID)
	if _, err := lib.ConfirmSyncFolderMassDelete(ctx, folder.ID, view.BreakerGeneration+999); err != ErrSyncRecoveryGenerationStale {
		t.Fatalf("expected stale generation error, got %v", err)
	}

	// 读取刷新后的正确代际号放行并清理 20 条未编辑资源。
	view, _ = lib.GetSyncFolder(ctx, folder.ID)
	recConfirm, err := lib.ConfirmSyncFolderMassDelete(ctx, folder.ID, view.BreakerGeneration)
	if err != nil {
		t.Fatalf("ConfirmSyncFolderMassDelete: %v", err)
	}
	if len(recConfirm.RemovedIDs) != 20 {
		t.Fatalf("expected 20 removed after confirm, got %d", len(recConfirm.RemovedIDs))
	}
	allAfter, _ := lib.ListResources(ctx)
	if len(allAfter) != 2 {
		t.Fatalf("expected 2 remaining resources, got %d", len(allAfter))
	}
}

func TestSyncReviewRegressions(t *testing.T) {
	ctx := context.Background()
	lib := newTestLibrary(t)
	parent := t.TempDir()
	root := filepath.Join(parent, "syncroot")
	if err := os.MkdirAll(root, 0o755); err != nil {
		t.Fatalf("mkdir root: %v", err)
	}
	outsideFile := filepath.Join(parent, "outside.txt")
	if err := os.WriteFile(outsideFile, []byte("secret"), 0o644); err != nil {
		t.Fatalf("write outside: %v", err)
	}

	// P0-3: 路径穿越拦截（AddSyncExclusion 与 ReconcileSinglePath）
	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.AddSyncExclusion(ctx, folder.ID, storage.SyncExclusionKindDir, "../outside"); err != ErrSyncExclusionOutsideRoot {
		t.Fatalf("expected ErrSyncExclusionOutsideRoot for .. dir exclusion, got %v", err)
	}
	if _, err := lib.ReconcileSinglePath(ctx, folder.ID, "../outside.txt"); err != ErrSyncExclusionOutsideRoot {
		t.Fatalf("expected ErrSyncExclusionOutsideRoot for .. single path, got %v", err)
	}

	// P0-2 & P1-2: 20 个已编辑资源被删后经模拟重启确认，后续对账不再无限复熔。
	for i := range 22 {
		p := filepath.Join(root, fmt.Sprintf("e%02d.txt", i))
		if err := os.WriteFile(p, []byte(fmt.Sprintf("edited-%d", i)), 0o644); err != nil {
			t.Fatalf("write file: %v", err)
		}
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("initial reconcile: %v", err)
	}
	resources, _ := lib.ListResources(ctx)
	for _, r := range resources {
		keepNote := "keep-me"
		if _, err := lib.UpdateResource(ctx, r.Resource.ID, UpdateResourceInput{Note: &keepNote}); err != nil {
			t.Fatalf("UpdateResourceNote: %v", err)
		}
	}
	for i := range 20 {
		_ = os.Remove(filepath.Join(root, fmt.Sprintf("e%02d.txt", i)))
	}
	rec, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil || rec.TrippedState != storage.SyncFolderStatusPausedMassDelete {
		t.Fatalf("expected paused_mass_delete, got state=%s err=%v", rec.TrippedState, err)
	}

	// 模拟应用重启清空内存熔断快照：首次以 generation=0 确认会刷新快照，二次确认即可放行。
	lib.syncState.clearBreaker(folder.ID)
	if _, err := lib.ConfirmSyncFolderMassDelete(ctx, folder.ID, 0); err != ErrSyncRecoveryGenerationStale {
		t.Fatalf("expected stale generation on post-restart first confirm, got %v", err)
	}
	refreshed, _ := lib.GetSyncFolder(ctx, folder.ID)
	if refreshed.BreakerGeneration == 0 || refreshed.BreakerMissingCount != 20 {
		t.Fatalf("expected refreshed breaker snapshot (20, gen>0), got count=%d gen=%d", refreshed.BreakerMissingCount, refreshed.BreakerGeneration)
	}
	if _, err := lib.ConfirmSyncFolderMassDelete(ctx, folder.ID, refreshed.BreakerGeneration); err != nil {
		t.Fatalf("confirm with refreshed generation failed: %v", err)
	}

	// 20 个已编辑资源现已标 available=false；再次对账不得再次触发 paused_mass_delete。
	recAgain, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{})
	if err != nil {
		t.Fatalf("reconcile after edited unavailable: %v", err)
	}
	if recAgain.TrippedState != "" {
		t.Fatalf("expected no re-trip for already unavailable edited resources, got %s", recAgain.TrippedState)
	}
}

func TestAddSyncExclusionPathsBatchAndExactFileMatch(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	outside := t.TempDir()
	writeTestFile(t, filepath.Join(root, "dup.txt"), "root")
	writeTestFile(t, filepath.Join(root, "sub", "dup.txt"), "sub")
	writeTestFile(t, filepath.Join(root, "ignored-dir", "item.txt"), "dir")
	writeTestFile(t, filepath.Join(outside, "external.txt"), "ext")

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("initial reconcile: %v", err)
	}

	res, err := lib.AddSyncExclusionPaths(ctx, folder.ID, []string{
		filepath.Join(root, "dup.txt"),
		filepath.Join(root, "ignored-dir"),
		filepath.Join(outside, "external.txt"),
		filepath.Join(root, "vanished.txt"),
	})
	if err != nil {
		t.Fatalf("AddSyncExclusionPaths: %v", err)
	}
	if res.AddedCount != 2 || res.SkippedOutsideCount != 1 || res.SkippedMissingCount != 1 {
		t.Fatalf(
			"expected added=2 skippedOutside=1 skippedMissing=1, got added=%d skippedOutside=%d skippedMissing=%d",
			res.AddedCount,
			res.SkippedOutsideCount,
			res.SkippedMissingCount,
		)
	}

	// 根目录 dup.txt（file）与 ignored-dir（dir）未编辑资源应已从资源库移除；sub/dup.txt 不应被根目录同名文件误伤。
	all, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources: %v", err)
	}
	byTitle := make(map[string]bool)
	for _, r := range all {
		byTitle[r.Resource.Title+":"+r.Sources[0].Location] = r.Manual
	}
	if _, exists := byTitle["dup.txt:"+filepath.Join(folder.RootPath, "dup.txt")]; exists {
		t.Fatalf("expected root dup.txt removed after exclusion, got %+v", byTitle)
	}
	if _, exists := byTitle["item.txt:"+filepath.Join(folder.RootPath, "ignored-dir", "item.txt")]; exists {
		t.Fatalf("expected ignored-dir/item.txt removed after exclusion, got %+v", byTitle)
	}
	if manual, exists := byTitle["dup.txt:"+filepath.Join(folder.RootPath, "sub", "dup.txt")]; !exists || manual {
		t.Fatalf("expected sub/dup.txt to stay auto-synced, got exists=%v manual=%v (%+v)", exists, manual, byTitle)
	}
}

func TestSyncOwnershipRoutingAndCircuitBreaker(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	outsideRoot := resolveFixtureRoot(t, t.TempDir())
	outsideFile := filepath.Join(outsideRoot, "outside.png")
	writeTestFile(t, outsideFile, "outside")
	outsideRes, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: outsideFile,
	})
	if err != nil {
		t.Fatalf("CreateResource outside: %v", err)
	}
	outsideSourceID := outsideRes.Sources[0].ID

	syncRoot := resolveFixtureRoot(t, t.TempDir())
	syncedFile := filepath.Join(syncRoot, "synced.png")
	excludedFile := filepath.Join(syncRoot, "ignored", "kept.png")
	manualInSyncFile := filepath.Join(syncRoot, "manual-in-sync.png")
	writeTestFile(t, syncedFile, "synced")
	writeTestFile(t, excludedFile, "excluded")
	writeTestFile(t, manualInSyncFile, "manual")

	// 目录内手动导入的文件：不在 sync_source_links 中。
	manualInSyncRes, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: manualInSyncFile,
	})
	if err != nil {
		t.Fatalf("CreateResource manual in sync: %v", err)
	}
	manualInSyncSourceID := manualInSyncRes.Sources[0].ID

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{
		RootPath: syncRoot,
		Exclusions: []SyncExclusionInput{
			{Kind: storage.SyncExclusionKindDir, Pattern: "ignored"},
		},
	})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}

	// 手动为 excluded 路径建一个普通资源，模拟 dir 排除放行监听的场景。
	excludedRes, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: excludedFile,
	})
	if err != nil {
		t.Fatalf("CreateResource excluded: %v", err)
	}
	excludedSourceID := excludedRes.Sources[0].ID

	// 找到 synced.png 对应的 sourceID。
	allRes, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources: %v", err)
	}
	var syncedSourceID string
	for _, r := range allRes {
		for _, s := range r.Sources {
			if s.Location == syncedFile {
				syncedSourceID = s.ID
			}
		}
	}
	if syncedSourceID == "" {
		t.Fatalf("expected synced source for %s", syncedFile)
	}

	// 1. ListFileSourceLocations：活跃同步目录路径被剪枝；目录外手动与 dir 排除路径保留。
	locs, err := lib.ListFileSourceLocations(ctx)
	if err != nil {
		t.Fatalf("ListFileSourceLocations: %v", err)
	}
	locSet := make(map[string]bool, len(locs))
	for _, l := range locs {
		locSet[l] = true
	}
	if !locSet[outsideFile] || !locSet[excludedFile] {
		t.Fatalf("expected outside and dir-excluded files in ListFileSourceLocations, got %v", locs)
	}
	if locSet[syncedFile] || locSet[manualInSyncFile] {
		t.Fatalf("expected active sync folder paths to be pruned from ListFileSourceLocations, got %v", locs)
	}

	// 2. FileSourceIDsByLocations：保留目录外手动、dir 排除以及目录内手动 Source；排除 synced Source。
	refs, err := lib.FileSourceIDsByLocations(ctx, []string{outsideFile, syncedFile, excludedFile, manualInSyncFile})
	if err != nil {
		t.Fatalf("FileSourceIDsByLocations: %v", err)
	}
	refIDs := make(map[string]bool, len(refs))
	for _, ref := range refs {
		refIDs[ref.ID] = true
	}
	if !refIDs[outsideSourceID] || !refIDs[excludedSourceID] || !refIDs[manualInSyncSourceID] {
		t.Fatalf("expected outside, excluded, and manual-in-sync sources retained, got %+v", refs)
	}
	if refIDs[syncedSourceID] {
		t.Fatalf("expected active synced source %s to be filtered out", syncedSourceID)
	}

	// 3. ResolveMedia404Route：普通文件回落 gate，活跃同步文件通知 syncwatch。
	if route, err := lib.ResolveMedia404Route(ctx, outsideSourceID); err != nil || route.Action != Media404FallbackGate {
		t.Fatalf("expected Media404FallbackGate for outside source, got %+v err=%v", route, err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, manualInSyncSourceID); err != nil || route.Action != Media404FallbackGate {
		t.Fatalf("expected Media404FallbackGate for manual-in-sync source, got %+v err=%v", route, err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, syncedSourceID); err != nil || route.Action != Media404NotifySync || route.FolderID != folder.ID {
		t.Fatalf("expected Media404NotifySync(%s) for synced source, got %+v err=%v", folder.ID, route, err)
	}

	// 4. 针对已链接的同步 subdir 文件，新增 dir 排除规则后：ResolveMedia404Route 与 FileSourceIDsByLocations 必须同步回落放行。
	subSyncedFile := filepath.Join(syncRoot, "sub", "nested.png")
	writeTestFile(t, subSyncedFile, "nested")
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{}); err != nil {
		t.Fatalf("ReconcileSyncFolder nested: %v", err)
	}
	allResAfterSub, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources after nested: %v", err)
	}
	var subSyncedSourceID string
	for _, r := range allResAfterSub {
		for _, s := range r.Sources {
			if s.Location == subSyncedFile {
				subSyncedSourceID = s.ID
			}
		}
	}
	if subSyncedSourceID == "" {
		t.Fatalf("expected synced source for %s", subSyncedFile)
	}
	// 直接写入 dir 排除规则（保留 sync_source_links 不解绑），确保真正命中 isLocationInSyncScope 的排除回落分支而非无链接分支。
	if err := lib.sync.InsertExclusionOrIgnore(ctx, lib.db.SqlDB(), storage.SyncExclusionModel{
		ID:        "exclude-dir-sub",
		FolderID:  folder.ID,
		Pattern:   "sub",
		Kind:      storage.SyncExclusionKindDir,
		CreatedAt: 1,
	}); err != nil {
		t.Fatalf("InsertExclusionOrIgnore sub: %v", err)
	}
	if link, ok, err := lib.sync.GetSourceLink(ctx, lib.db.SqlDB(), subSyncedSourceID); err != nil || !ok || link.FolderID != folder.ID {
		t.Fatalf("expected sync_source_links to remain intact for %s, got link=%+v ok=%v err=%v", subSyncedSourceID, link, ok, err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, subSyncedSourceID); err != nil || route.Action != Media404FallbackGate {
		t.Fatalf("expected Media404FallbackGate for dir-excluded synced source, got %+v err=%v", route, err)
	}
	if refsSub, err := lib.FileSourceIDsByLocations(ctx, []string{subSyncedFile}); err != nil || len(refsSub) != 1 || refsSub[0].ID != subSyncedSourceID {
		t.Fatalf("expected dir-excluded synced source released by FileSourceIDsByLocations, got %+v err=%v", refsSub, err)
	}

	// 5. 切到熔断态验证抑制逻辑与监听放行。
	if err := lib.SetSyncFolderStatus(ctx, folder.ID, storage.SyncFolderStatusPausedRootMissing, "missing"); err != nil {
		t.Fatalf("SetSyncFolderStatus paused_root_missing: %v", err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, syncedSourceID); err != nil || route.Action != Media404SuppressCircuitOpen {
		t.Fatalf("expected Media404SuppressCircuitOpen for paused_root_missing, got %+v err=%v", route, err)
	}
	if err := lib.SetSyncFolderStatus(ctx, folder.ID, storage.SyncFolderStatusPausedMassDelete, "mass delete"); err != nil {
		t.Fatalf("SetSyncFolderStatus paused_mass_delete: %v", err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, syncedSourceID); err != nil || route.Action != Media404SuppressCircuitOpen {
		t.Fatalf("expected Media404SuppressCircuitOpen for paused_mass_delete, got %+v err=%v", route, err)
	}
	// 熔断态下 ListFileSourceLocations 与 FileSourceIDsByLocations 均放行。
	locsPaused, err := lib.ListFileSourceLocations(ctx)
	if err != nil {
		t.Fatalf("ListFileSourceLocations paused: %v", err)
	}
	foundSyncedLoc := false
	for _, l := range locsPaused {
		if l == syncedFile {
			foundSyncedLoc = true
		}
	}
	if !foundSyncedLoc {
		t.Fatalf("expected syncedFile released during circuit-open state, got %v", locsPaused)
	}
	refsPaused, err := lib.FileSourceIDsByLocations(ctx, []string{syncedFile})
	if err != nil || len(refsPaused) != 1 || refsPaused[0].ID != syncedSourceID {
		t.Fatalf("expected syncedSourceID released during circuit-open state, got %+v err=%v", refsPaused, err)
	}

	// 6. 禁用目录：ResolveMedia404Route 回落 Media404FallbackGate。
	if err := lib.SetSyncFolderStatus(ctx, folder.ID, storage.SyncFolderStatusActive, ""); err != nil {
		t.Fatalf("SetSyncFolderStatus active: %v", err)
	}
	if _, err := lib.SetSyncFolderEnabled(ctx, folder.ID, false); err != nil {
		t.Fatalf("SetSyncFolderEnabled(false): %v", err)
	}
	if route, err := lib.ResolveMedia404Route(ctx, syncedSourceID); err != nil || route.Action != Media404FallbackGate {
		t.Fatalf("expected Media404FallbackGate for disabled folder, got %+v err=%v", route, err)
	}

	// 7. 关闭 DB 后 ResolveMedia404Route 必须 fail-closed 返回错误。
	_ = lib.db.Close()
	if _, err := lib.ResolveMedia404Route(ctx, syncedSourceID); err == nil {
		t.Fatal("expected error (fail-closed) when DB is closed")
	}
}

func TestSyncFolderChangedEmittedViaSyncEventHandler(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	syncRoot := t.TempDir()
	f1 := filepath.Join(syncRoot, "one.txt")
	writeTestFile(t, f1, "one")

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}

	var folderEvents []SyncFolderEvent
	lib.SetSyncEventHandlers(nil, func(ev SyncFolderEvent) {
		folderEvents = append(folderEvents, ev)
	})

	resources, err := lib.ListResources(ctx)
	if err != nil || len(resources) != 1 {
		t.Fatalf("ListResources: %v len=%d", err, len(resources))
	}
	if err := lib.DeleteResource(ctx, resources[0].Resource.ID); err != nil {
		t.Fatalf("DeleteResource: %v", err)
	}
	if len(folderEvents) != 1 || folderEvents[0].Folder.ID != folder.ID || folderEvents[0].Syncing {
		t.Fatalf("expected 1 non-syncing SyncFolderEvent for %s, got %+v", folder.ID, folderEvents)
	}
}

func TestRemoveSyncFolderDetailed_ReportsKeptAndRemovedIDs(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := resolveFixtureRoot(t, t.TempDir())
	f1 := filepath.Join(root, "a.txt")
	f2 := filepath.Join(root, "edited.txt")
	writeTestFile(t, f1, "alpha")
	writeTestFile(t, f2, "beta")

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}

	// Mark edited.txt as edited via title update
	all, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources: %v", err)
	}
	sourceIDByLocation := make(map[string]string, len(all))
	for _, v := range all {
		sourceIDByLocation[v.Sources[0].Location] = v.Sources[0].ID
		if v.Sources[0].Location == f2 {
			newTitle := "Custom Edited"
			if _, err := lib.UpdateResource(ctx, v.Resource.ID, UpdateResourceInput{Title: &newTitle}); err != nil {
				t.Fatalf("UpdateResource: %v", err)
			}
		}
	}
	removedSourceID := sourceIDByLocation[f1]
	keptSourceID := sourceIDByLocation[f2]
	if removedSourceID == "" || keptSourceID == "" {
		t.Fatalf("expected sources for both fixtures, got %v", sourceIDByLocation)
	}
	if !lib.claimMediaMetaAttempt(removedSourceID) || !lib.claimMediaMetaAttempt(keptSourceID) {
		t.Fatal("expected fresh probe state for both sources")
	}

	removedIDs, keptIDs, err := lib.RemoveSyncFolderDetailed(ctx, folder.ID, true)
	if err != nil {
		t.Fatalf("RemoveSyncFolderDetailed: %v", err)
	}
	if len(removedIDs) != 1 || len(keptIDs) != 1 {
		t.Fatalf("expected 1 removed and 1 kept, got removed=%v kept=%v", removedIDs, keptIDs)
	}
	// 只有被删资源的 Source 探测缓存被清空，保留资源的负缓存不受影响。
	if !lib.claimMediaMetaAttempt(removedSourceID) {
		t.Fatal("removed resource sources must have probe state cleared")
	}
	if lib.claimMediaMetaAttempt(keptSourceID) {
		t.Fatal("unrelated kept source probe state must be preserved")
	}
}

func TestSyncExclusionRemovesUneditedAndDetachesEditedResources(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	writeTestFile(t, filepath.Join(root, "keep", "k0.txt"), "keep")
	writeTestFile(t, filepath.Join(root, "drop", "unedited.txt"), "drop-unedited")
	writeTestFile(t, filepath.Join(root, "drop", "edited.txt"), "drop-edited")
	writeTestFile(t, filepath.Join(root, "drop-batch", "b0.txt"), "drop-batch")

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: root})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	if _, err := lib.ReconcileSyncFolder(ctx, folder.ID, ReconcileOptions{IsInitialScan: true}); err != nil {
		t.Fatalf("ReconcileSyncFolder: %v", err)
	}

	// 手动编辑 drop/edited.txt 的备注，验证不会被排除误删，而是脱钩保留为 manual=true。
	allBefore, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources before: %v", err)
	}
	note := "user note"
	for _, r := range allBefore {
		if r.Resource.Title == "edited.txt" {
			if _, err := lib.UpdateResource(ctx, r.Resource.ID, UpdateResourceInput{Note: &note}); err != nil {
				t.Fatalf("UpdateResource: %v", err)
			}
		}
	}

	if _, err := lib.AddSyncExclusion(ctx, folder.ID, storage.SyncExclusionKindDir, "drop"); err != nil {
		t.Fatalf("AddSyncExclusion: %v", err)
	}
	if _, err := lib.AddSyncExclusionPaths(ctx, folder.ID, []string{filepath.Join(root, "drop-batch")}); err != nil {
		t.Fatalf("AddSyncExclusionPaths: %v", err)
	}

	allAfter, err := lib.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources after: %v", err)
	}
	byTitle := make(map[string]ResourceView, len(allAfter))
	for _, r := range allAfter {
		byTitle[r.Resource.Title] = r
	}
	if _, exists := byTitle["unedited.txt"]; exists {
		t.Fatalf("expected unedited excluded resource unedited.txt to be removed from library")
	}
	if _, exists := byTitle["b0.txt"]; exists {
		t.Fatalf("expected unedited batch-excluded resource b0.txt to be removed from library")
	}
	if edited, exists := byTitle["edited.txt"]; !exists || !edited.Manual {
		t.Fatalf("expected edited excluded resource edited.txt to be kept as manual=true, got exists=%v manual=%v", exists, edited.Manual)
	}
	if keep, exists := byTitle["k0.txt"]; !exists || keep.Manual {
		t.Fatalf("expected non-excluded k0.txt to remain auto-synced, got exists=%v manual=%v", exists, keep.Manual)
	}
}
