package core

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func TestGetResourceTagTopology_EmptyAndFullSnapshot(t *testing.T) {
	ctx := context.Background()
	lib := newTestLibrary(t)

	// 1. 空库返回非 nil 空切片。
	empty, err := lib.GetResourceTagTopology(ctx)
	if err != nil {
		t.Fatalf("empty GetResourceTagTopology failed: %v", err)
	}
	if empty.TagNodes == nil || empty.TagEdges == nil || empty.Resources == nil {
		t.Fatalf("expected non-nil slices on empty library")
	}
	if len(empty.TagNodes) != 0 || len(empty.TagEdges) != 0 || len(empty.Resources) != 0 {
		t.Fatalf("expected empty topology, got %+v", empty)
	}

	// 准备两个临时本地文件用于验证文件类型与首选 Source 派生。
	tmpDir := t.TempDir()
	txtFile := filepath.Join(tmpDir, "secondary.txt")
	txtFile2 := filepath.Join(tmpDir, "untagged.txt")
	pngFile := filepath.Join(tmpDir, "cover.png")
	mp4File := filepath.Join(tmpDir, "demo.mp4")
	if err := os.WriteFile(mp4File, []byte("mp4"), 0o600); err != nil {
		t.Fatalf("write mp4File failed: %v", err)
	}
	if err := os.WriteFile(txtFile, []byte("hello"), 0o600); err != nil {
		t.Fatalf("write txtFile failed: %v", err)
	}
	if err := os.WriteFile(txtFile2, []byte("untagged"), 0o600); err != nil {
		t.Fatalf("write txtFile2 failed: %v", err)
	}
	if err := os.WriteFile(pngFile, []byte("png"), 0o600); err != nil {
		t.Fatalf("write pngFile failed: %v", err)
	}

	// 2. 构造：1 个 0 资源空标签、2 个共现标签、1 个专属资源（切首选 .png）、1 个共享 URL 资源、1 个无标签文件资源。
	if err := lib.db.WithTx(ctx, func(tx *sql.Tx) error {
		return lib.tags.Insert(ctx, tx, storage.TagModel{ID: "empty-tag-id", Name: "空标签", CreatedAt: 1})
	}); err != nil {
		t.Fatalf("create empty tag failed: %v", err)
	}

	rExclusive, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     txtFile,
		InitialTitle: "封面图",
		Tags:         []string{"设计"},
	})
	if err != nil {
		t.Fatalf("CreateResource exclusive failed: %v", err)
	}
	afterAdd, err := lib.AddSource(ctx, rExclusive.Resource.ID, storage.SourceTypeFile, pngFile)
	if err != nil {
		t.Fatalf("AddSource png failed: %v", err)
	}
	var pngSourceID string
	for _, s := range afterAdd.Sources {
		if filepath.Base(s.Location) == "cover.png" {
			pngSourceID = s.ID
			break
		}
	}
	if pngSourceID == "" {
		t.Fatalf("png source not found in %+v", afterAdd.Sources)
	}
	if _, err := lib.SetPreferredSource(ctx, rExclusive.Resource.ID, pngSourceID); err != nil {
		t.Fatalf("SetPreferredSource failed: %v", err)
	}

	rShared, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     mp4File,
		InitialTitle: "演示视频",
		Tags:         []string{"工程", "设计"},
	})
	if err != nil {
		t.Fatalf("CreateResource shared failed: %v", err)
	}

	rUntagged, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     txtFile2,
		InitialTitle: "未标记文档",
	})
	if err != nil {
		t.Fatalf("CreateResource untagged failed: %v", err)
	}

	topo, err := lib.GetResourceTagTopology(ctx)
	if err != nil {
		t.Fatalf("GetResourceTagTopology failed: %v", err)
	}

	// 排除 0 资源空标签，只保留「设计」「工程」2 个活跃标签及 1 条共现边。
	if len(topo.TagNodes) != 2 {
		t.Fatalf("expected 2 active tag nodes (excluding empty tag), got %d", len(topo.TagNodes))
	}
	if len(topo.TagEdges) != 1 || topo.TagEdges[0].Weight != 1 {
		t.Fatalf("expected 1 tag edge with weight 1, got %+v", topo.TagEdges)
	}
	if len(topo.Resources) != 3 {
		t.Fatalf("expected 3 total resources, got %d", len(topo.Resources))
	}

	byID := make(map[string]ResourceTopologyItem, len(topo.Resources))
	for _, item := range topo.Resources {
		byID[item.ID] = item
	}

	ex := byID[rExclusive.Resource.ID]
	if ex.Kind != storage.ResourceKindImage || ex.PreferredSourceID != pngSourceID || !ex.Available {
		t.Fatalf("expected preferred source .png to derive image kind & available=true, got %+v", ex)
	}
	if len(ex.TagIDs) != 1 {
		t.Fatalf("expected 1 tag on exclusive resource, got %v", ex.TagIDs)
	}

	sh := byID[rShared.Resource.ID]
	if sh.Kind != storage.ResourceKindVideo || sh.PreferredSourceType != storage.SourceTypeFile {
		t.Fatalf("expected .mp4 source to derive video kind, got %+v", sh)
	}
	if len(sh.TagIDs) != 2 || sh.TagIDs[0] >= sh.TagIDs[1] {
		t.Fatalf("expected 2 sorted tag IDs on shared resource, got %v", sh.TagIDs)
	}

	ut := byID[rUntagged.Resource.ID]
	if ut.Kind != storage.ResourceKindDocument || !ut.Available {
		t.Fatalf("expected .txt untagged resource to derive document & available=true, got %+v", ut)
	}
	if ut.TagIDs == nil || len(ut.TagIDs) != 0 {
		t.Fatalf("expected empty non-nil tag slice for untagged resource, got %#v", ut.TagIDs)
	}
}
