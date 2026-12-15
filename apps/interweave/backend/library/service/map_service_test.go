package service_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestMapServiceUniverseBridgeAndLocalPage(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	db, err := storage.Open(filepath.Join(tmpDir, "library.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	lib := core.NewLibrary(db, nil)
	mapSvc := service.NewMapService(lib)

	// 1. 空库：返回非 nil 空切片与 0 总数。
	emptyUni, err := mapSvc.GetUniverse(ctx)
	if err != nil {
		t.Fatalf("GetUniverse empty: %v", err)
	}
	if emptyUni.Systems == nil || emptyUni.Stars == nil || emptyUni.Planets == nil || emptyUni.Comets == nil || emptyUni.GravityLinks == nil {
		t.Fatalf("expected non-nil slices in empty UniverseDTO: %+v", emptyUni)
	}
	if emptyUni.TotalResourceCount != 0 {
		t.Fatalf("expected 0 total resources, got %d", emptyUni.TotalResourceCount)
	}

	// 2. 创建 4 个本地文件资源：r1(design, ui), r2(design, ui), r3(design), r4(untagged)。
	f1 := filepath.Join(tmpDir, "a.png")
	f2 := filepath.Join(tmpDir, "b.txt")
	f3 := filepath.Join(tmpDir, "c.txt")
	f4 := filepath.Join(tmpDir, "d.txt")
	for _, f := range []string{f1, f2, f3, f4} {
		if err := os.WriteFile(f, []byte("hello"), 0o600); err != nil {
			t.Fatalf("write temp file: %v", err)
		}
	}

	r1, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1})
	if err != nil {
		t.Fatalf("create r1: %v", err)
	}
	tags1 := []string{"design", "ui"}
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, core.UpdateResourceInput{Tags: &tags1}); err != nil {
		t.Fatalf("tag r1: %v", err)
	}

	r2, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2})
	if err != nil {
		t.Fatalf("create r2: %v", err)
	}
	tags2 := []string{"design", "ui"}
	if _, err := lib.UpdateResource(ctx, r2.Resource.ID, core.UpdateResourceInput{Tags: &tags2}); err != nil {
		t.Fatalf("tag r2: %v", err)
	}

	r3, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f3})
	if err != nil {
		t.Fatalf("create r3: %v", err)
	}
	tags3 := []string{"design"}
	if _, err := lib.UpdateResource(ctx, r3.Resource.ID, core.UpdateResourceInput{Tags: &tags3}); err != nil {
		t.Fatalf("tag r3: %v", err)
	}

	r4, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f4})
	if err != nil {
		t.Fatalf("create r4: %v", err)
	}

	uni, err := mapSvc.GetUniverse(ctx)
	if err != nil {
		t.Fatalf("GetUniverse: %v", err)
	}
	if len(uni.Systems) != 1 || !uni.Systems[0].MultiStar {
		t.Fatalf("expected 1 multi-star system, got %+v", uni.Systems)
	}
	if uni.Systems[0].CoreAngularSpeed == 0 {
		t.Fatalf("expected non-zero core_angular_speed for multi-star system, got %+v", uni.Systems[0])
	}
	if len(uni.Stars) != 2 || len(uni.GravityLinks) != 1 {
		t.Fatalf("unexpected stars/links: stars=%d links=%d", len(uni.Stars), len(uni.GravityLinks))
	}
	if len(uni.Planets) != 3 || len(uni.Comets) != 1 {
		t.Fatalf("unexpected planets/comets: planets=%d comets=%d", len(uni.Planets), len(uni.Comets))
	}
	if uni.TotalResourceCount != 4 || uni.TopologyHash == "" {
		t.Fatalf("unexpected universe metadata: total=%d hash=%q", uni.TotalResourceCount, uni.TopologyHash)
	}
	for _, st := range uni.Stars {
		if st.Color == "" || st.Name == "" || st.Radius <= 0 || st.Degree != 1 {
			t.Fatalf("unexpected star dto: %+v", st)
		}
	}
	if uni.Comets[0].ResourceID != r4.Resource.ID || uni.Comets[0].Title == "" || uni.Comets[0].ThumbnailURL != "" {
		t.Fatalf("unexpected comet dto: %+v", uni.Comets[0])
	}
	if uni.Comets[0].Orbit.Kind != "comet" || uni.Comets[0].Orbit.SemiMajor <= 0 || uni.Comets[0].Orbit.SemiMinor <= 0 || uni.Comets[0].Orbit.AngularSpeed == 0 {
		t.Fatalf("unexpected comet orbit dto: %+v", uni.Comets[0].Orbit)
	}
	versionedThumb := false
	for _, planet := range uni.Planets {
		if planet.ResourceID == r1.Resource.ID {
			versionedThumb = strings.Contains(planet.ThumbnailURL, "?v=")
		}
	}
	if !versionedThumb {
		t.Fatalf("expected topology thumbnail URL with version, got %+v", uni.Planets)
	}

	// 3. 元数据变更 100% 命中布局缓存且覆写最新标题。
	newTitle := "Poster v2"
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, core.UpdateResourceInput{Title: &newTitle}); err != nil {
		t.Fatalf("rename r1: %v", err)
	}
	uniAfterRename, err := mapSvc.GetUniverse(ctx)
	if err != nil {
		t.Fatalf("GetUniverse after rename: %v", err)
	}
	if uniAfterRename.TopologyHash != uni.TopologyHash {
		t.Fatalf("expected metadata-only rename to preserve topology hash: %q vs %q", uniAfterRename.TopologyHash, uni.TopologyHash)
	}
	foundUpdated := false
	for _, pl := range uniAfterRename.Planets {
		if pl.ResourceID == r1.Resource.ID {
			if pl.Title != newTitle || !pl.Shared || pl.Orbit.Kind != "shared" {
				t.Fatalf("expected updated shared planet dto, got %+v", pl)
			}
			foundUpdated = true
		}
	}
	if !foundUpdated {
		t.Fatalf("planet %s not found after rename", r1.Resource.ID)
	}

	// 4. 验证 GetBridgeResources 分页。
	tagA, tagB := uni.GravityLinks[0].SourceTagID, uni.GravityLinks[0].TargetTagID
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

	// 5. 验证 GetLocalMapPage。
	localPage, err := mapSvc.GetLocalMapPage(ctx, tagA, 1, 0)
	if err != nil {
		t.Fatalf("GetLocalMapPage: %v", err)
	}
	if localPage.Total < 2 || len(localPage.Resources) != 1 || !localPage.HasMore {
		t.Fatalf("unexpected local page: %+v", localPage)
	}
	if len(localPage.CooccurringTags) != 1 || localPage.CooccurringTags[0].Color == "" {
		t.Fatalf("expected cooccurring tag with color: %+v", localPage.CooccurringTags)
	}
}
