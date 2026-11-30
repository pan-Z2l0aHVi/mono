package service_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/i18n"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestSyncServiceChooseSyncExclusionPaths(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	tmpDir := t.TempDir()
	syncRoot := filepath.Join(tmpDir, "photos")
	subDir := filepath.Join(syncRoot, "raw")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}

	coreLib := core.NewLibrary(db, remote.NewFetcher())
	coord := library.NewSyncCoordinator(coreLib, nil)

	var captured service.ExclusionPickerRequest
	svc := service.NewSyncService(
		coord,
		service.WithLocaleProvider(func() i18n.Locale { return i18n.ZhCN }),
		service.WithExclusionPathPicker(func(_ context.Context, req service.ExclusionPickerRequest) ([]string, error) {
			captured = req
			return []string{subDir}, nil
		}),
	)

	ctx := context.Background()
	folder, err := svc.AddSyncFolder(ctx, service.AddSyncFolderInputDTO{RootPath: syncRoot})
	if err != nil {
		t.Fatalf("AddSyncFolder failed: %v", err)
	}

	paths, err := svc.ChooseSyncExclusionPaths(ctx, folder.ID, "dir")
	if err != nil {
		t.Fatalf("ChooseSyncExclusionPaths failed: %v", err)
	}
	if len(paths) != 1 || paths[0] != subDir {
		t.Fatalf("unexpected picked paths: %#v", paths)
	}
	if captured.RootPath != folder.RootPath {
		t.Fatalf("picker root = %q, want %q", captured.RootPath, folder.RootPath)
	}
	if captured.Mode != "dir" {
		t.Fatalf("picker mode = %q, want dir", captured.Mode)
	}
	if captured.Title == "" || captured.InvalidMessage == "" {
		t.Fatalf("expected non-empty localized copy, got title=%q invalid=%q", captured.Title, captured.InvalidMessage)
	}

	if _, err := svc.ChooseSyncExclusionPaths(ctx, "missing-folder", "any"); err == nil {
		t.Fatal("expected error for unknown folder ID")
	}
}
