package core_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestSearchResources_ExtensionOriginAndExtensionID(t *testing.T) {
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	writeFile := func(name string) string {
		t.Helper()
		p := filepath.Join(tmpDir, name)
		if err := os.WriteFile(p, []byte(name), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		return p
	}

	extAFile := writeFile("ext_a.txt")
	extBFile := writeFile("ext_b.txt")
	extAImg := writeFile("ext_a.png")
	manualFile := writeFile("manual.txt")

	extA, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Ext A Doc",
		Kind:         storage.SourceTypeFile,
		Location:     extAFile,
	})
	if err != nil {
		t.Fatalf("create extA: %v", err)
	}
	extB, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Ext B Doc",
		Kind:         storage.SourceTypeFile,
		Location:     extBFile,
	})
	if err != nil {
		t.Fatalf("create extB: %v", err)
	}
	extAPng, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Ext A Image",
		Kind:         storage.SourceTypeFile,
		Location:     extAImg,
	})
	if err != nil {
		t.Fatalf("create extAPng: %v", err)
	}
	manualRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Manual Doc",
		Kind:         storage.SourceTypeFile,
		Location:     manualFile,
	})
	if err != nil {
		t.Fatalf("create manual: %v", err)
	}

	now := time.Now().UnixMilli()
	extStore := storage.ExtensionStore{}
	for _, item := range []struct {
		resourceID  string
		extensionID string
	}{
		{extA.Resource.ID, "ext-alpha"},
		{extAPng.Resource.ID, "ext-alpha"},
		{extB.Resource.ID, "ext-beta"},
	} {
		if err := extStore.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{
			ResourceID:  item.resourceID,
			ExtensionID: item.extensionID,
			UserEdited:  false,
			CreatedAt:   now,
		}); err != nil {
			t.Fatalf("insert extension origin for %s: %v", item.resourceID, err)
		}
	}

	// 1. Origin=extension 只命中 3 条扩展资源
	res, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		Origin: storage.IngestionOriginExtension,
	})
	if err != nil {
		t.Fatalf("search origin=extension: %v", err)
	}
	if res.Total != 3 {
		t.Fatalf("expected 3 extension resources, got %d", res.Total)
	}
	for _, item := range res.Items {
		if item.Resource.IngestionOrigin != storage.IngestionOriginExtension {
			t.Fatalf("expected ingestion origin %q, got %q", storage.IngestionOriginExtension, item.Resource.IngestionOrigin)
		}
		if item.Resource.ID == manualRes.Resource.ID {
			t.Fatalf("manual resource should not match origin=extension")
		}
	}

	// 2. Origin=manual 不误命中扩展资源
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		Origin: storage.IngestionOriginManual,
	})
	if err != nil {
		t.Fatalf("search origin=manual: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != manualRes.Resource.ID {
		t.Fatalf("expected only manual resource, got total=%d", res.Total)
	}

	// 3. ExtensionID 精确过滤（含空白规范化）
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		ExtensionID: "  ext-beta  ",
	})
	if err != nil {
		t.Fatalf("search extensionId=ext-beta: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != extB.Resource.ID {
		t.Fatalf("expected only extB, got total=%d", res.Total)
	}

	// 4. 全选 origins + ExtensionID 组合过滤（ExtensionID 不应被全选 origins 跳过）
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		Origins: []storage.IngestionOrigin{
			storage.IngestionOriginManual,
			storage.IngestionOriginSyncFolder,
			storage.IngestionOriginRSS,
			storage.IngestionOriginExtension,
		},
		ExtensionID: "ext-alpha",
	})
	if err != nil {
		t.Fatalf("search all origins + extensionId=ext-alpha: %v", err)
	}
	if res.Total != 2 {
		t.Fatalf("expected 2 ext-alpha resources with all origins, got %d", res.Total)
	}
	gotIDs := make(map[string]bool, len(res.Items))
	for _, item := range res.Items {
		gotIDs[item.Resource.ID] = true
	}
	if !gotIDs[extA.Resource.ID] || !gotIDs[extAPng.Resource.ID] {
		t.Fatalf("expected extA and extAPng, got %v", gotIDs)
	}

	// 5. 触发 Go 精筛路径（Kind != ""）时 ExtensionID 同样透传生效
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		Kind:        string(storage.ResourceKindImage),
		Origin:      storage.IngestionOriginExtension,
		ExtensionID: "ext-alpha",
	})
	if err != nil {
		t.Fatalf("search kind=image + extensionId=ext-alpha: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != extAPng.Resource.ID {
		t.Fatalf("expected only extAPng on Go-filter path, got total=%d", res.Total)
	}
}
