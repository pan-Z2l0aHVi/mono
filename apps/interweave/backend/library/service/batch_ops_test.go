package service_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	coreLibrary "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func newBatchTestEnv(t *testing.T) (*storage.DB, *coreLibrary.Library, *service.ResourceService, *service.SourceService, func()) {
	t.Helper()
	db, cleanup := setupTestDB(t)
	coreLib := coreLibrary.NewLibrary(db, remote.NewFetcher())
	resService := service.NewResourceService(coreLib)
	srcService := service.NewSourceService(coreLib)
	return db, coreLib, resService, srcService, cleanup
}

func TestDeleteResourcesEmpty(t *testing.T) {
	_, _, resService, _, cleanup := newBatchTestEnv(t)
	defer cleanup()

	result, err := resService.DeleteResources(context.Background(), nil)
	if err != nil {
		t.Fatalf("DeleteResources error: %v", err)
	}
	if result.DeletedIDs == nil || result.FailedIDs == nil || result.FailedItems == nil {
		t.Fatalf("expected non-nil slices, got %+v", result)
	}
	if len(result.DeletedIDs) != 0 || len(result.FailedIDs) != 0 || len(result.FailedItems) != 0 {
		t.Fatalf("expected empty result, got %+v", result)
	}
}

func TestDeleteResourcesDeduplicatesKeepsOrderAndTreatsNotFoundAsDeleted(t *testing.T) {
	_, _, resService, _, cleanup := newBatchTestEnv(t)
	defer cleanup()
	ctx := context.Background()

	first, err := addFileResource(ctx, resService, tempFile(t, "delete-first-*.txt"))
	if err != nil {
		t.Fatalf("add first resource: %v", err)
	}
	second, err := addFileResource(ctx, resService, tempFile(t, "delete-second-*.txt"))
	if err != nil {
		t.Fatalf("add second resource: %v", err)
	}

	input := []string{first.ID, "missing-resource", second.ID, first.ID}
	result, err := resService.DeleteResources(ctx, input)
	if err != nil {
		t.Fatalf("DeleteResources error: %v", err)
	}
	wantDeleted := []string{first.ID, "missing-resource", second.ID}
	if fmt.Sprint(result.DeletedIDs) != fmt.Sprint(wantDeleted) {
		t.Fatalf("deleted_ids = %v, want %v", result.DeletedIDs, wantDeleted)
	}
	if len(result.FailedIDs) != 0 || len(result.FailedItems) != 0 {
		t.Fatalf("expected no failures, got %+v", result)
	}
	for _, id := range []string{first.ID, second.ID} {
		if _, err := resService.GetResource(ctx, id); err == nil || err.Error() != "resource not found" {
			t.Fatalf("resource %s should be deleted, got err=%v", id, err)
		}
	}

	retry, err := resService.DeleteResources(ctx, input)
	if err != nil {
		t.Fatalf("DeleteResources retry error: %v", err)
	}
	if fmt.Sprint(retry.DeletedIDs) != fmt.Sprint(wantDeleted) {
		t.Fatalf("retry deleted_ids = %v, want %v", retry.DeletedIDs, wantDeleted)
	}
	if len(retry.FailedIDs) != 0 || len(retry.FailedItems) != 0 {
		t.Fatalf("retry should be idempotent success, got %+v", retry)
	}
}

func TestDeleteResourcesPartialFailureContinues(t *testing.T) {
	db, _, resService, _, cleanup := newBatchTestEnv(t)
	defer cleanup()
	ctx := context.Background()

	first, err := addFileResource(ctx, resService, tempFile(t, "delete-ok-first-*.txt"))
	if err != nil {
		t.Fatalf("add first resource: %v", err)
	}
	blocked, err := addFileResource(ctx, resService, tempFile(t, "delete-blocked-*.txt"))
	if err != nil {
		t.Fatalf("add blocked resource: %v", err)
	}
	last, err := addFileResource(ctx, resService, tempFile(t, "delete-ok-last-*.txt"))
	if err != nil {
		t.Fatalf("add last resource: %v", err)
	}

	triggerID := strings.ReplaceAll(blocked.ID, "'", "''")
	if _, err := db.SqlDB().Exec(fmt.Sprintf(
		`CREATE TRIGGER fail_specific_delete BEFORE DELETE ON resources WHEN old.id = '%s' BEGIN SELECT RAISE(ABORT, 'boom'); END;`,
		triggerID,
	)); err != nil {
		t.Fatalf("create trigger: %v", err)
	}

	result, err := resService.DeleteResources(ctx, []string{first.ID, blocked.ID, last.ID})
	if err != nil {
		t.Fatalf("DeleteResources error: %v", err)
	}
	if fmt.Sprint(result.DeletedIDs) != fmt.Sprint([]string{first.ID, last.ID}) {
		t.Fatalf("deleted_ids = %v, want %v", result.DeletedIDs, []string{first.ID, last.ID})
	}
	if fmt.Sprint(result.FailedIDs) != fmt.Sprint([]string{blocked.ID}) {
		t.Fatalf("failed_ids = %v, want %v", result.FailedIDs, []string{blocked.ID})
	}
	if len(result.FailedItems) != 1 {
		t.Fatalf("failed_items = %+v, want 1 item", result.FailedItems)
	}
	if result.FailedItems[0].ID != blocked.ID || !strings.Contains(result.FailedItems[0].Error, "boom") {
		t.Fatalf("failed_items[0] = %+v, want id=%s with boom", result.FailedItems[0], blocked.ID)
	}
	if _, err := resService.GetResource(ctx, first.ID); err == nil {
		t.Fatal("first resource should be deleted")
	}
	if _, err := resService.GetResource(ctx, last.ID); err == nil {
		t.Fatal("last resource should be deleted despite earlier failure")
	}
	if _, err := resService.GetResource(ctx, blocked.ID); err != nil {
		t.Fatalf("blocked resource should remain, got err=%v", err)
	}
}

func TestRestoreSourcesEmpty(t *testing.T) {
	_, _, _, srcService, cleanup := newBatchTestEnv(t)
	defer cleanup()

	results, err := srcService.RestoreSources(context.Background(), nil)
	if err != nil {
		t.Fatalf("RestoreSources error: %v", err)
	}
	if results == nil || len(results) != 0 {
		t.Fatalf("expected non-nil empty slice, got %#v", results)
	}
}

func TestRestoreSourcesMixedSnapshotReplaceAndPartialFailure(t *testing.T) {
	db, coreLib, resService, srcService, cleanup := newBatchTestEnv(t)
	defer cleanup()
	ctx := context.Background()

	first, err := addFileResource(ctx, resService, tempFile(t, "restore-first-old-*.txt"))
	if err != nil {
		t.Fatalf("add first resource: %v", err)
	}
	second, err := addFileResource(ctx, resService, tempFile(t, "restore-second-old-*.txt"))
	if err != nil {
		t.Fatalf("add second resource: %v", err)
	}
	firstNew := tempFile(t, "restore-first-new-*.txt")
	secondNew := tempFile(t, "restore-second-new-*.txt")

	snapshotSourceID, snapshotTarget, snapshotSnapshot := seedSnapshotCandidate(t, db, coreLib, t.TempDir())

	inputs := []service.RestoreSourceInputDTO{
		{SourceID: first.Sources[0].ID, TargetType: storage.SourceTypeFile, Location: firstNew},
		{SourceID: "   ", TargetType: storage.SourceTypeFile, Location: firstNew},
		{SourceID: snapshotSourceID, TargetType: storage.SourceTypeFile, Location: snapshotTarget, Snapshot: snapshotSnapshot},
		{SourceID: "missing-source", TargetType: storage.SourceTypeFile, Location: firstNew},
		{SourceID: second.Sources[0].ID, TargetType: storage.SourceTypeFile, Location: ""},
		{SourceID: snapshotSourceID, TargetType: storage.SourceTypeFile, Location: snapshotTarget, Snapshot: "not-a-snapshot"},
		{SourceID: second.Sources[0].ID, TargetType: storage.SourceTypeFile, Location: secondNew},
	}

	results, err := srcService.RestoreSources(ctx, inputs)
	if err != nil {
		t.Fatalf("RestoreSources error: %v", err)
	}
	if len(results) != len(inputs) {
		t.Fatalf("results len = %d, want %d", len(results), len(inputs))
	}
	for index, result := range results {
		if result.Index != index {
			t.Fatalf("results[%d].Index = %d, want %d", index, result.Index, index)
		}
	}

	if results[0].Error != "" || results[0].Result == nil || results[0].Result.Resource == nil {
		t.Fatalf("item 0 should succeed, got %+v", results[0])
	}
	firstSource := sourceByID(results[0].Result.Resource, first.Sources[0].ID)
	if firstSource == nil || firstSource.Location != firstNew {
		t.Fatalf("item 0 source location = %+v, want %s", firstSource, firstNew)
	}

	if results[1].Error != "source id is required" || results[1].Result != nil {
		t.Fatalf("item 1 should fail validation, got %+v", results[1])
	}

	if results[2].Error != "" || results[2].Result == nil || results[2].Result.Resource == nil {
		t.Fatalf("item 2 snapshot restore should succeed, got %+v", results[2])
	}
	snapshotSource := sourceByID(results[2].Result.Resource, snapshotSourceID)
	if snapshotSource == nil || snapshotSource.Location != canonicalPath(t, snapshotTarget) {
		t.Fatalf("item 2 source location = %+v, want %s", snapshotSource, snapshotTarget)
	}

	if results[3].Error != "source not found" || results[3].Result != nil {
		t.Fatalf("item 3 should fail not-found, got %+v", results[3])
	}
	if results[4].Error != "location is required" || results[4].Result != nil {
		t.Fatalf("item 4 should fail validation, got %+v", results[4])
	}
	if results[5].Error == "" || results[5].Result != nil {
		t.Fatalf("item 5 should fail with invalid snapshot, got %+v", results[5])
	}

	if results[6].Error != "" || results[6].Result == nil || results[6].Result.Resource == nil {
		t.Fatalf("item 6 should succeed after prior failures, got %+v", results[6])
	}
	secondSource := sourceByID(results[6].Result.Resource, second.Sources[0].ID)
	if secondSource == nil || secondSource.Location != secondNew {
		t.Fatalf("item 6 source location = %+v, want %s", secondSource, secondNew)
	}
}

func TestRestoreSourcesSequentialAndConflictInResult(t *testing.T) {
	_, _, resService, srcService, cleanup := newBatchTestEnv(t)
	defer cleanup()
	ctx := context.Background()

	first, err := addFileResource(ctx, resService, tempFile(t, "restore-seq-old-*.txt"))
	if err != nil {
		t.Fatalf("add first resource: %v", err)
	}
	second, err := addFileResource(ctx, resService, tempFile(t, "restore-conflict-old-*.txt"))
	if err != nil {
		t.Fatalf("add second resource: %v", err)
	}
	sourceID := first.Sources[0].ID
	stepOne := tempFile(t, "restore-seq-one-*.txt")
	stepTwo := tempFile(t, "restore-seq-two-*.txt")

	// 同一 source 连续两次替换必须按输入顺序执行，最终落在第二个目标位置。
	results, err := srcService.RestoreSources(ctx, []service.RestoreSourceInputDTO{
		{SourceID: sourceID, TargetType: storage.SourceTypeFile, Location: stepOne},
		{SourceID: sourceID, TargetType: storage.SourceTypeFile, Location: stepTwo},
	})
	if err != nil {
		t.Fatalf("RestoreSources sequential error: %v", err)
	}
	if len(results) != 2 || results[0].Error != "" || results[1].Error != "" {
		t.Fatalf("sequential restores should both succeed, got %+v", results)
	}
	finalResource, err := resService.GetResource(ctx, first.ID)
	if err != nil {
		t.Fatalf("GetResource error: %v", err)
	}
	finalSource := sourceByID(finalResource, sourceID)
	if finalSource == nil || finalSource.Location != stepTwo {
		t.Fatalf("final source location = %+v, want %s", finalSource, stepTwo)
	}

	// 目标位置已被其他资源占用时，冲突作为该 item 的 Result.Conflicts 返回而不是整批错误。
	conflictTarget := second.Sources[0].Location
	conflictResults, err := srcService.RestoreSources(ctx, []service.RestoreSourceInputDTO{
		{SourceID: sourceID, TargetType: storage.SourceTypeFile, Location: conflictTarget},
	})
	if err != nil {
		t.Fatalf("RestoreSources conflict error: %v", err)
	}
	if len(conflictResults) != 1 {
		t.Fatalf("conflict results len = %d, want 1", len(conflictResults))
	}
	conflict := conflictResults[0]
	if conflict.Error != "" || conflict.Result == nil {
		t.Fatalf("conflict should be returned in result, got %+v", conflict)
	}
	if len(conflict.Result.Conflicts) != 1 {
		t.Fatalf("conflicts = %+v, want 1", conflict.Result.Conflicts)
	}
	if conflict.Result.Conflicts[0].ResourceID != second.ID || conflict.Result.Conflicts[0].Location != conflictTarget {
		t.Fatalf("conflict detail = %+v, want resource %s at %s", conflict.Result.Conflicts[0], second.ID, conflictTarget)
	}
	if conflict.Result.Resource != nil {
		t.Fatalf("conflict result should not carry a resource, got %+v", conflict.Result.Resource)
	}
}

// canonicalPath 解析 macOS 上 /var 到 /private/var 的符号链接，与 core 归一化后的位置对齐。
func canonicalPath(t *testing.T, path string) string {
	t.Helper()
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		return resolved
	}
	if abs, err := filepath.Abs(path); err == nil {
		return abs
	}
	return path
}

// seedSnapshotCandidate 直接写入一个不可用文件入口与带内容哈希的旧指纹，
// 再用真实恢复扫描取得候选快照，避免在测试里手写与平台相关的文件身份格式。
func seedSnapshotCandidate(t *testing.T, db *storage.DB, coreLib *coreLibrary.Library, root string) (string, string, string) {
	t.Helper()
	const sourceID = "snap-source"
	const resourceID = "snap-resource"
	oldLocation := filepath.Join(root, "lost", "original.txt")
	content := []byte("recoverable snapshot content")
	sum := sha256.Sum256(content)
	hash := hex.EncodeToString(sum[:])

	if _, err := db.SqlDB().Exec(
		`INSERT INTO resources (id,title,note,created_at,updated_at) VALUES (?,?,?,?,?)`,
		resourceID, "Snapshot", "", 0, 0,
	); err != nil {
		t.Fatalf("insert resource: %v", err)
	}
	if _, err := db.SqlDB().Exec(
		`INSERT INTO sources (id,resource_id,type,location,available,is_preferred,order_index,metadata_json,created_at,updated_at)
		 VALUES (?,?,?,?,0,1,0,'',0,0)`,
		sourceID, resourceID, storage.SourceTypeFile, oldLocation,
	); err != nil {
		t.Fatalf("insert source: %v", err)
	}
	if _, err := db.SqlDB().Exec(
		`INSERT INTO source_fingerprints (source_id,location,size,modified,identity,changed,hash) VALUES (?,?,?,?,?,?,?)`,
		sourceID, oldLocation, int64(len(content)), int64(0), "", int64(0), hash,
	); err != nil {
		t.Fatalf("insert fingerprint: %v", err)
	}

	scanDir := filepath.Join(root, "scan")
	if err := os.MkdirAll(scanDir, 0o700); err != nil {
		t.Fatalf("mkdir scan dir: %v", err)
	}
	candidatePath := filepath.Join(scanDir, "renamed.txt")
	if err := os.WriteFile(candidatePath, content, 0o600); err != nil {
		t.Fatalf("write candidate: %v", err)
	}

	var candidate *coreLibrary.RecoveryCandidate
	if err := coreLib.ScanRecovery(context.Background(), []string{sourceID}, scanDir, func(_ coreLibrary.RecoveryProgress, c *coreLibrary.RecoveryCandidate) {
		if c != nil && c.Path == candidatePath {
			copied := *c
			candidate = &copied
		}
	}); err != nil {
		t.Fatalf("ScanRecovery error: %v", err)
	}
	if candidate == nil || candidate.Snapshot == "" {
		t.Fatalf("expected snapshot candidate for %s, got %+v", candidatePath, candidate)
	}
	return sourceID, candidatePath, candidate.Snapshot
}

func TestBatchOperationsStopOnCanceledContext(t *testing.T) {
	_, _, resService, srcService, cleanup := newBatchTestEnv(t)
	defer cleanup()
	ctx := context.Background()
	resource, err := addFileResource(ctx, resService, tempFile(t, "cancel-*.txt"))
	if err != nil {
		t.Fatalf("add resource: %v", err)
	}

	canceled, cancel := context.WithCancel(context.Background())
	cancel()

	delResult, err := resService.DeleteResources(canceled, []string{resource.ID})
	if err == nil {
		t.Fatal("expected DeleteResources to return context cancellation error")
	}
	if len(delResult.DeletedIDs) != 0 || len(delResult.FailedIDs) != 0 {
		t.Fatalf("expected no processed items on canceled context, got %+v", delResult)
	}
	if _, getErr := resService.GetResource(ctx, resource.ID); getErr != nil {
		t.Fatalf("resource should remain when operation canceled, got %v", getErr)
	}

	restoreResults, err := srcService.RestoreSources(canceled, []service.RestoreSourceInputDTO{
		{SourceID: resource.Sources[0].ID, TargetType: storage.SourceTypeFile, Location: tempFile(t, "cancel-new-*.txt")},
	})
	if err == nil {
		t.Fatal("expected RestoreSources to return context cancellation error")
	}
	if len(restoreResults) != 0 {
		t.Fatalf("expected no processed restore results on canceled context, got %+v", restoreResults)
	}
}
