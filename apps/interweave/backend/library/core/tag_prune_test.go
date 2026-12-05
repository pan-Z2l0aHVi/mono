package core

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func assertTagAndColorAbsence(t *testing.T, lib *Library, name string, wantExists bool) {
	t.Helper()
	ctx := context.Background()
	var tagCount int
	if err := lib.db.SqlDB().QueryRowContext(ctx, `SELECT COUNT(*) FROM tags WHERE name = ?`, name).Scan(&tagCount); err != nil {
		t.Fatalf("query tags(%q): %v", name, err)
	}
	var colorCount int
	if err := lib.db.SqlDB().QueryRowContext(ctx, `SELECT COUNT(*) FROM tag_colors WHERE name = ?`, name).Scan(&colorCount); err != nil {
		t.Fatalf("query tag_colors(%q): %v", name, err)
	}
	want := 0
	if wantExists {
		want = 1
	}
	if tagCount != want || colorCount != want {
		t.Fatalf("tag %q existence mismatch: tags=%d tag_colors=%d (want %d)", name, tagCount, colorCount, want)
	}
}

func TestOrphanTagPrunedOnRemoveTagFromResource(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	f1 := filepath.Join(t.TempDir(), "a.txt")
	f2 := filepath.Join(t.TempDir(), "b.txt")
	writeTestFile(t, f1, "a")
	writeTestFile(t, f2, "b")

	r1, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, Tags: []string{"solo", "shared"}})
	if err != nil {
		t.Fatalf("CreateResource r1: %v", err)
	}
	r2, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2, Tags: []string{"shared"}})
	if err != nil {
		t.Fatalf("CreateResource r2: %v", err)
	}
	_ = r2

	var soloTagID, sharedTagID string
	for _, tag := range r1.Tags {
		switch tag.Name {
		case "solo":
			soloTagID = tag.ID
		case "shared":
			sharedTagID = tag.ID
		}
	}

	// 从 r1 摘掉共享标签：r2 仍引用它，必须保留 tags 与 tag_colors。
	if err := lib.RemoveTagFromResource(ctx, r1.Resource.ID, sharedTagID); err != nil {
		t.Fatalf("RemoveTagFromResource(shared): %v", err)
	}
	assertTagAndColorAbsence(t, lib, "shared", true)

	// 从 r1 摘掉唯一标签：引用归零，tags 与 tag_colors 必须同事务清理。
	if err := lib.RemoveTagFromResource(ctx, r1.Resource.ID, soloTagID); err != nil {
		t.Fatalf("RemoveTagFromResource(solo): %v", err)
	}
	assertTagAndColorAbsence(t, lib, "solo", false)

	// 重建同名标签会分配新的 ID 与颜色。
	recreated, err := lib.AddTagToResource(ctx, r1.Resource.ID, "solo")
	if err != nil {
		t.Fatalf("AddTagToResource(solo): %v", err)
	}
	if recreated.ID == soloTagID {
		t.Fatalf("expected recreated tag to receive a new ID, still got %q", recreated.ID)
	}
	assertTagAndColorAbsence(t, lib, "solo", true)
}

func TestOrphanTagPrunedOnUpdateResource(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	f1 := filepath.Join(t.TempDir(), "u1.txt")
	f2 := filepath.Join(t.TempDir(), "u2.txt")
	writeTestFile(t, f1, "1")
	writeTestFile(t, f2, "2")

	r1, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, Tags: []string{"alpha", "beta", "keep"}})
	if err != nil {
		t.Fatalf("CreateResource r1: %v", err)
	}
	if _, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2, Tags: []string{"keep"}}); err != nil {
		t.Fatalf("CreateResource r2: %v", err)
	}

	// 1) removeTags 移除 alpha（唯一引用）和 keep（仍有 r2 引用）
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, UpdateResourceInput{
		RemoveTags: []string{"alpha", "keep"},
	}); err != nil {
		t.Fatalf("UpdateResource(removeTags): %v", err)
	}
	assertTagAndColorAbsence(t, lib, "alpha", false)
	assertTagAndColorAbsence(t, lib, "keep", true)
	assertTagAndColorAbsence(t, lib, "beta", true)

	// 2) 全量替换 tags=[] 清空剩余 beta
	empty := []string{}
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, UpdateResourceInput{
		Tags: &empty,
	}); err != nil {
		t.Fatalf("UpdateResource(tags=[]): %v", err)
	}
	assertTagAndColorAbsence(t, lib, "beta", false)
	assertTagAndColorAbsence(t, lib, "keep", true)
}

func TestOrphanTagPrunedOnDeleteResourceAndAutoSyncedResource(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	f1 := filepath.Join(t.TempDir(), "d1.txt")
	f2 := filepath.Join(t.TempDir(), "d2.txt")
	writeTestFile(t, f1, "1")
	writeTestFile(t, f2, "2")

	r1, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, Tags: []string{"del-manual"}})
	if err != nil {
		t.Fatalf("CreateResource r1: %v", err)
	}
	r2, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2, Tags: []string{"del-sync"}})
	if err != nil {
		t.Fatalf("CreateResource r2: %v", err)
	}

	if err := lib.DeleteResource(ctx, r1.Resource.ID); err != nil {
		t.Fatalf("DeleteResource: %v", err)
	}
	assertTagAndColorAbsence(t, lib, "del-manual", false)

	if err := lib.DeleteAutoSyncedResource(ctx, r2.Resource.ID); err != nil {
		t.Fatalf("DeleteAutoSyncedResource: %v", err)
	}
	assertTagAndColorAbsence(t, lib, "del-sync", false)
}

func TestDeleteTagAndMergeTagsAlsoDeleteTagColors(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	f1 := filepath.Join(t.TempDir(), "m1.txt")
	writeTestFile(t, f1, "m")
	r1, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, Tags: []string{"kill-me", "src-merge", "dst-merge"}})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}

	ids := map[string]string{}
	for _, tag := range r1.Tags {
		ids[tag.Name] = tag.ID
	}

	if _, err := lib.DeleteTag(ctx, ids["kill-me"], true); err != nil {
		t.Fatalf("DeleteTag: %v", err)
	}
	assertTagAndColorAbsence(t, lib, "kill-me", false)

	if _, err := lib.MergeTags(ctx, []string{ids["src-merge"]}, ids["dst-merge"]); err != nil {
		t.Fatalf("MergeTags: %v", err)
	}
	assertTagAndColorAbsence(t, lib, "src-merge", false)
	assertTagAndColorAbsence(t, lib, "dst-merge", true)
}
