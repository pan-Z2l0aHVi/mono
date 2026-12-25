package core

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func setupCoreLibForReplaceTest(t *testing.T) (*Library, *storage.DB) {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "library.db"))
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	lib := NewLibrary(db, remote.NewFetcher())
	return lib, db
}

func TestReplaceSourceCrossTypePreservesMetadataAndInvalidatesCache(t *testing.T) {
	lib, _ := setupCoreLibForReplaceTest(t)
	ctx := context.Background()

	tmpDir := t.TempDir()
	imgPath := filepath.Join(tmpDir, "photo.png")
	if err := os.WriteFile(imgPath, []byte("fake-png"), 0o600); err != nil {
		t.Fatalf("write file: %v", err)
	}

	var mu sync.Mutex
	var invalidated []string
	lib.SetThumbnailInvalidator(func(sourceID string) {
		mu.Lock()
		invalidated = append(invalidated, sourceID)
		mu.Unlock()
	})

	var events []LibraryChangeEvent
	lib.onLibraryChanged = (func(ev LibraryChangeEvent) {
		mu.Lock()
		events = append(events, ev)
		mu.Unlock()
	})

	created, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     imgPath,
		InitialTitle: "自定义标题",
		Note:         "重要备注",
		Tags:         []string{"设计", "摄影"},
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	origCreatedAt := created.Resource.CreatedAt
	srcID := created.Sources[0].ID

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "audio/mpeg")
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	targetURL := srv.URL + "/track.mp3"
	outcome, err := lib.ReplaceSourceWithOptions(ctx, srcID, targetURL, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeURL,
		RequireServableFile: true,
	})
	if err != nil {
		t.Fatalf("ReplaceSourceWithOptions file->url: %v", err)
	}
	if outcome.Resource.Resource.Title != "自定义标题" {
		t.Fatalf("expected title preserved, got %q", outcome.Resource.Resource.Title)
	}
	if outcome.Resource.Resource.Note != "重要备注" {
		t.Fatalf("expected note preserved, got %q", outcome.Resource.Resource.Note)
	}
	if outcome.Resource.Resource.CreatedAt != origCreatedAt {
		t.Fatalf("expected created_at preserved, got %d vs %d", outcome.Resource.Resource.CreatedAt, origCreatedAt)
	}
	if len(outcome.Resource.Tags) != 2 {
		t.Fatalf("expected 2 tags preserved, got %d", len(outcome.Resource.Tags))
	}
	if outcome.Resource.Sources[0].Type != storage.SourceTypeURL {
		t.Fatalf("expected source type url, got %s", outcome.Resource.Sources[0].Type)
	}
	if kind := ResourceKindForSource(outcome.Resource.Sources[0]); kind != storage.ResourceKindAudio {
		t.Fatalf("expected derived kind audio, got %s", kind)
	}

	mu.Lock()
	gotInvalidated := append([]string(nil), invalidated...)
	gotEvents := append([]LibraryChangeEvent(nil), events...)
	mu.Unlock()
	if len(gotInvalidated) == 0 || gotInvalidated[0] != srcID {
		t.Fatalf("expected thumbnail invalidation for %s, got %v", srcID, gotInvalidated)
	}
	if len(gotEvents) == 0 {
		t.Fatalf("expected library change event after replace")
	}

	// 验证再切换回 file 时缺失文件被拒绝并返回 ErrFileNotServable
	missingPath := filepath.Join(tmpDir, "missing.txt")
	if _, err := lib.ReplaceSourceWithOptions(ctx, srcID, missingPath, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		RequireServableFile: true,
	}); !errors.Is(err, ErrFileNotServable) {
		t.Fatalf("expected ErrFileNotServable for missing file, got %v", err)
	}

	// 不可达 URL 允许落库且 Available=false
	closedSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	unreachableURL := closedSrv.URL + "/offline.html"
	closedSrv.Close()
	offlineOutcome, err := lib.ReplaceSourceWithOptions(ctx, srcID, unreachableURL, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeURL,
		RequireServableFile: true,
	})
	if err != nil {
		t.Fatalf("expected unreachable URL replace to succeed, got %v", err)
	}
	if offlineOutcome.Resource.Sources[0].Available {
		t.Fatalf("expected unreachable URL source to have Available=false")
	}
}

func TestReplaceSourceForceTakeoverSingleAndMultiSource(t *testing.T) {
	lib, _ := setupCoreLibForReplaceTest(t)
	ctx := context.Background()

	tmpDir := t.TempDir()
	fileA := filepath.Join(tmpDir, "a.txt")
	fileB := filepath.Join(tmpDir, "b.txt")
	fileC := filepath.Join(tmpDir, "c.txt")
	for _, f := range []string{fileA, fileB, fileC} {
		if err := os.WriteFile(f, []byte(f), 0o600); err != nil {
			t.Fatalf("write %s: %v", f, err)
		}
	}

	resA, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: fileA, InitialTitle: "资源A"})
	if err != nil {
		t.Fatalf("CreateResource A: %v", err)
	}
	resB, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: fileB, InitialTitle: "资源B"})
	if err != nil {
		t.Fatalf("CreateResource B: %v", err)
	}

	// 1. 不允许强占时返回 LocationConflictError 且包含冲突标题
	_, err = lib.ReplaceSourceWithOptions(ctx, resA.Sources[0].ID, fileB, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		ForceTakeover:       false,
		RequireServableFile: true,
	})
	var conflictErr *LocationConflictError
	if !errors.As(err, &conflictErr) {
		t.Fatalf("expected LocationConflictError, got %v", err)
	}
	if len(conflictErr.Conflicts) != 1 || conflictErr.Conflicts[0].ResourceTitle != "资源B" {
		t.Fatalf("unexpected conflicts payload: %+v", conflictErr.Conflicts)
	}

	// 2. 强占单 Source 资源：原资源 B 应被置为空占位，且空占位支持被 RefreshSource / SetPreferredSource 安全拒绝
	var invalidated []string
	lib.SetThumbnailInvalidator(func(sourceID string) {
		invalidated = append(invalidated, sourceID)
	})
	takeoverRes, err := lib.ReplaceSourceWithOptions(ctx, resA.Sources[0].ID, fileB, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		ForceTakeover:       true,
		RequireServableFile: true,
	})
	if err != nil {
		t.Fatalf("force takeover single source: %v", err)
	}
	if len(takeoverRes.DisplacedResources) != 1 || takeoverRes.DisplacedResources[0].Resource.ID != resB.Resource.ID {
		t.Fatalf("expected displaced resource B, got %+v", takeoverRes.DisplacedResources)
	}
	displacedB, err := lib.GetResource(ctx, resB.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource B: %v", err)
	}
	if len(displacedB.Sources) != 1 || displacedB.Sources[0].Location != "" || displacedB.Sources[0].Available {
		t.Fatalf("expected empty unavailable placeholder on B, got %+v", displacedB.Sources)
	}
	if _, err := lib.RefreshSource(ctx, displacedB.Sources[0].ID); !errors.Is(err, ErrEmptySourceLocation) {
		t.Fatalf("expected ErrEmptySourceLocation on RefreshSource, got %v", err)
	}
	if _, err := lib.SetPreferredSource(ctx, displacedB.Resource.ID, displacedB.Sources[0].ID); !errors.Is(err, ErrEmptySourceLocation) {
		t.Fatalf("expected ErrEmptySourceLocation on SetPreferredSource, got %v", err)
	}
	if change, err := lib.ApplyFileAvailability(ctx, displacedB.Sources[0].ID, true); err != nil || change != nil {
		t.Fatalf("expected ApplyFileAvailability on empty source to no-op, got change=%+v err=%v", change, err)
	}

	// 3. 向仅含空占位的资源 B 执行 AddSource 应原地回填该空占位
	filledB, err := lib.AddSource(ctx, displacedB.Resource.ID, storage.SourceTypeFile, fileA)
	if err != nil {
		t.Fatalf("AddSource fill empty placeholder: %v", err)
	}
	if len(filledB.Sources) != 1 || filledB.Sources[0].ID != displacedB.Sources[0].ID || filledB.Sources[0].Location == "" {
		t.Fatalf("expected in-place fill of empty source, got %+v", filledB.Sources)
	}

	// 4. 多 Source 资源强占：给 B 增加第二条源 fileC，强占 B 的首选源 fileA 后应删除冲突源并切首选到 fileC
	if _, err := lib.AddSource(ctx, resB.Resource.ID, storage.SourceTypeFile, fileC); err != nil {
		t.Fatalf("AddSource C to B: %v", err)
	}
	if _, err := lib.ReplaceSourceWithOptions(ctx, resA.Sources[0].ID, fileA, ReplaceSourceOptions{
		TargetType:          storage.SourceTypeFile,
		ForceTakeover:       true,
		RequireServableFile: true,
	}); err != nil {
		t.Fatalf("force takeover multi source: %v", err)
	}
	afterB, err := lib.GetResource(ctx, resB.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource B after multi takeover: %v", err)
	}
	if len(afterB.Sources) != 1 || !afterB.Sources[0].IsPreferred || filepath.Base(afterB.Sources[0].Location) != "c.txt" {
		t.Fatalf("expected B to keep only preferred c.txt, got %+v", afterB.Sources)
	}
}

func TestApplyInPlaceMoveSkipsOccupiedLocationWithoutDeletingExclusion(t *testing.T) {
	lib, db := setupCoreLibForReplaceTest(t)
	ctx := context.Background()

	dir := t.TempDir()
	srcPath := filepath.Join(dir, "old.txt")
	dstPath := filepath.Join(dir, "taken.txt")
	if err := os.WriteFile(srcPath, []byte("same-content"), 0o600); err != nil {
		t.Fatalf("write src: %v", err)
	}
	if err := os.WriteFile(dstPath, []byte("same-content"), 0o600); err != nil {
		t.Fatalf("write dst: %v", err)
	}

	res1, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: srcPath})
	if err != nil {
		t.Fatalf("CreateResource 1: %v", err)
	}
	if _, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: dstPath}); err != nil {
		t.Fatalf("CreateResource 2: %v", err)
	}

	folder, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: dir})
	if err != nil {
		t.Fatalf("AddSyncFolder: %v", err)
	}
	// 预先在 dstPath 上插入一条 deleted_file 排除项
	if err := lib.sync.InsertExclusionOrIgnore(ctx, db.SqlDB(), storage.SyncExclusionModel{
		ID:        "excl-1",
		FolderID:  folder.ID,
		Kind:      storage.SyncExclusionKindDeletedFile,
		Pattern:   "taken.txt",
		CreatedAt: 1,
	}); err != nil {
		t.Fatalf("AddExclusion: %v", err)
	}

	moved, err := lib.applyInPlaceMove(
		ctx,
		storage.SyncFolderModel{ID: folder.ID, RootPath: folder.RootPath},
		storage.SyncLinkedSource{
			SourceID:   res1.Sources[0].ID,
			ResourceID: res1.Resource.ID,
			Available:  true,
		},
		diskEntry{relPath: "taken.txt", absPath: dstPath},
		fileFingerprint{},
		nil,
	)
	if err != nil {
		t.Fatalf("applyInPlaceMove: %v", err)
	}
	if moved {
		t.Fatalf("expected applyInPlaceMove to skip occupied destination")
	}
	exclusions, err := lib.sync.ListExclusionsByFolder(ctx, db.SqlDB(), folder.ID)
	if err != nil {
		t.Fatalf("ListExclusionsByFolder: %v", err)
	}
	found := false
	for _, e := range exclusions {
		if e.ID == "excl-1" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected deleted_file exclusion to be preserved when move is skipped")
	}
}
