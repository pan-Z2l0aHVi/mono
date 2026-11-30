package service_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestMapServiceGlobalLayoutBridgeAndUnconnected(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	db, err := storage.Open(filepath.Join(tmpDir, "library.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	lib := core.NewLibrary(db, nil)
	mapSvc := service.NewMapService(lib)

	// 1. 空库：返回非 nil 空切片。
	emptyGlobal, err := mapSvc.GetGlobalMap(ctx)
	if err != nil {
		t.Fatalf("GetGlobalMap empty: %v", err)
	}
	if emptyGlobal.TagNodes == nil || emptyGlobal.TagEdges == nil {
		t.Fatalf("expected non-nil slices in empty GlobalMapDTO")
	}
	emptyUnconnected, err := mapSvc.ListUnconnectedResources(ctx, 20, 0)
	if err != nil {
		t.Fatalf("ListUnconnectedResources empty: %v", err)
	}
	if emptyUnconnected.Resources == nil || emptyUnconnected.Total != 0 || emptyUnconnected.HasMore {
		t.Fatalf("unexpected empty unconnected: %+v", emptyUnconnected)
	}

	// 2. 创建 3 个本地文件资源：r1(design, ui), r2(design, ui), r3(untagged)。
	f1 := filepath.Join(tmpDir, "a.txt")
	f2 := filepath.Join(tmpDir, "b.txt")
	f3 := filepath.Join(tmpDir, "c.txt")
	for _, f := range []string{f1, f2, f3} {
		if err := os.WriteFile(f, []byte("hello"), 0o600); err != nil {
			t.Fatalf("write temp file: %v", err)
		}
	}

	r1, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: f1,
	})
	if err != nil {
		t.Fatalf("create r1: %v", err)
	}
	tags1 := []string{"design", "ui"}
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, core.UpdateResourceInput{Tags: &tags1}); err != nil {
		t.Fatalf("tag r1: %v", err)
	}

	r2, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: f2,
	})
	if err != nil {
		t.Fatalf("create r2: %v", err)
	}
	tags2 := []string{"design", "ui"}
	if _, err := lib.UpdateResource(ctx, r2.Resource.ID, core.UpdateResourceInput{Tags: &tags2}); err != nil {
		t.Fatalf("tag r2: %v", err)
	}

	r3, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: f3,
	})
	if err != nil {
		t.Fatalf("create r3: %v", err)
	}

	gm, err := mapSvc.GetGlobalMap(ctx)
	if err != nil {
		t.Fatalf("GetGlobalMap: %v", err)
	}
	if len(gm.TagNodes) != 2 || len(gm.TagEdges) != 1 {
		t.Fatalf("unexpected graph counts: nodes=%d edges=%d", len(gm.TagNodes), len(gm.TagEdges))
	}
	if gm.UnconnectedCount != 1 || gm.TotalResourceCount != 3 || gm.TopologyHash == "" {
		t.Fatalf("unexpected graph metadata: %+v", gm)
	}
	for _, n := range gm.TagNodes {
		if n.Color == "" || n.Isolated || n.Degree != 1 || n.ComponentHash == "" {
			t.Fatalf("unexpected node layout/color: %+v", n)
		}
	}

	// 3. 验证 GetBridgeResources 分页。
	tagA, tagB := gm.TagEdges[0].SourceTagID, gm.TagEdges[0].TargetTagID
	bridgePage1, err := mapSvc.GetBridgeResources(ctx, tagA, tagB, 1, 0)
	if err != nil {
		t.Fatalf("GetBridgeResources page 1: %v", err)
	}
	if bridgePage1.Total != 2 || len(bridgePage1.Resources) != 1 || !bridgePage1.HasMore {
		t.Fatalf("unexpected bridge page 1: %+v", bridgePage1)
	}
	bridgePage2, err := mapSvc.GetBridgeResources(ctx, tagA, tagB, 1, 1)
	if err != nil {
		t.Fatalf("GetBridgeResources page 2: %v", err)
	}
	if bridgePage2.Total != 2 || len(bridgePage2.Resources) != 1 || bridgePage2.HasMore {
		t.Fatalf("unexpected bridge page 2: %+v", bridgePage2)
	}
	if bridgePage1.Resources[0].ID == bridgePage2.Resources[0].ID {
		t.Fatalf("bridge pagination returned duplicate resource")
	}

	// 4. 验证 ListUnconnectedResources。
	unconnected, err := mapSvc.ListUnconnectedResources(ctx, 10, 0)
	if err != nil {
		t.Fatalf("ListUnconnectedResources: %v", err)
	}
	if unconnected.Total != 1 || len(unconnected.Resources) != 1 || unconnected.Resources[0].ID != r3.Resource.ID {
		t.Fatalf("unexpected unconnected result: %+v", unconnected)
	}

	// 5. 验证 GetLocalMapPage。
	localPage, err := mapSvc.GetLocalMapPage(ctx, tagA, 1, 0)
	if err != nil {
		t.Fatalf("GetLocalMapPage: %v", err)
	}
	if localPage.Total != 2 || len(localPage.Resources) != 1 || !localPage.HasMore {
		t.Fatalf("unexpected local page: %+v", localPage)
	}
	if len(localPage.CooccurringTags) != 1 || localPage.CooccurringTags[0].Color == "" {
		t.Fatalf("expected cooccurring tag with color: %+v", localPage.CooccurringTags)
	}
}
