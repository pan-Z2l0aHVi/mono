package core_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestSearchResourcesFiltersPaginationAndLikeEscape(t *testing.T) {
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	f1 := filepath.Join(tmpDir, "100%_report.txt")
	f2 := filepath.Join(tmpDir, "notes_alpha.txt")
	if err := os.WriteFile(f1, []byte("hello"), 0o644); err != nil {
		t.Fatalf("write f1: %v", err)
	}
	if err := os.WriteFile(f2, []byte("world"), 0o644); err != nil {
		t.Fatalf("write f2: %v", err)
	}

	r1, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "100% Architecture",
		Kind:         storage.SourceTypeFile,
		Location:     f1,
		Tags:         []string{"go", "mcp"},
	})
	if err != nil {
		t.Fatalf("create r1: %v", err)
	}
	note1 := "core design note"
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, core.UpdateResourceInput{Note: &note1}); err != nil {
		t.Fatalf("update r1 note: %v", err)
	}

	r2, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Notes Beta",
		Kind:         storage.SourceTypeFile,
		Location:     f2,
		Tags:         []string{"go"},
	})
	if err != nil {
		t.Fatalf("create r2: %v", err)
	}
	note2 := "another memo"
	if _, err := lib.UpdateResource(ctx, r2.Resource.ID, core.UpdateResourceInput{Note: &note2}); err != nil {
		t.Fatalf("update r2 note: %v", err)
	}
	if err := os.Remove(f2); err != nil {
		t.Fatalf("remove f2: %v", err)
	}
	if _, err := lib.ApplyFileAvailability(ctx, r2.Sources[0].ID, false); err != nil {
		t.Fatalf("mark r2 unavailable: %v", err)
	}

	// 1. LIKE 通配符转义：查询 "100%" 只命中 r1，不误命中全部资源
	res, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Query: "100%"})
	if err != nil {
		t.Fatalf("search 100%%: %v", err)
	}
	if res.Total != 1 || len(res.Items) != 1 || res.Items[0].Resource.ID != r1.Resource.ID {
		t.Fatalf("expected only r1 for 100%%, got total=%d items=%d", res.Total, len(res.Items))
	}

	// 2. 多标签 AND 过滤
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{Tags: []string{"  go ", "mcp"}})
	if err != nil {
		t.Fatalf("search tags: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != r1.Resource.ID {
		t.Fatalf("expected only r1 for [go, mcp], got total=%d", res.Total)
	}

	// 3. 可用性过滤
	availFalse := false
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{Available: &availFalse})
	if err != nil {
		t.Fatalf("search available=false: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != r2.Resource.ID {
		t.Fatalf("expected only r2 for available=false, got total=%d", res.Total)
	}

	// 4. 分页 + title 升序
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		SortBy:    "title",
		SortOrder: "asc",
		Limit:     1,
		Offset:    1,
	})
	if err != nil {
		t.Fatalf("search paged: %v", err)
	}
	if res.Total != 2 || len(res.Items) != 1 || res.Items[0].Resource.ID != r2.Resource.ID {
		t.Fatalf("expected r2 on page 2, got total=%d items=%v", res.Total, res.Items)
	}

	// 5. 非法参数拒绝
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Limit: -1}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for negative limit, got %v", err)
	}
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Query: strings.Repeat("a", core.MaxQueryTextRunes+1)}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for overlong query, got %v", err)
	}
}

func TestListTagsAndBoundedMapsZeroDanglingEdges(t *testing.T) {
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	makeFile := func(name string) string {
		p := filepath.Join(tmpDir, name)
		if err := os.WriteFile(p, []byte(name), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		return p
	}

	// 构造 3 个标签：alpha(3), beta(2), gamma(1)，形成三角形共现边
	_, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "R1", Kind: storage.SourceTypeFile, Location: makeFile("1.txt"),
		Tags: []string{"alpha", "beta", "gamma"},
	})
	if err != nil {
		t.Fatalf("create R1: %v", err)
	}
	_, err = lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "R2", Kind: storage.SourceTypeFile, Location: makeFile("2.txt"),
		Tags: []string{"alpha", "beta"},
	})
	if err != nil {
		t.Fatalf("create R2: %v", err)
	}
	_, err = lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "R3", Kind: storage.SourceTypeFile, Location: makeFile("3.txt"),
		Tags: []string{"alpha"},
	})
	if err != nil {
		t.Fatalf("create R3: %v", err)
	}

	// ListTags: 按引用数降序排列
	tagsRes, err := lib.ListTags(ctx, core.ListTagsQuery{Limit: 10})
	if err != nil {
		t.Fatalf("ListTags: %v", err)
	}
	if tagsRes.Total != 3 || len(tagsRes.Items) != 3 {
		t.Fatalf("expected 3 tags, got total=%d len=%d", tagsRes.Total, len(tagsRes.Items))
	}
	if tagsRes.Items[0].Tag.Name != "alpha" || tagsRes.Items[0].ResourceCount != 3 {
		t.Fatalf("expected alpha(3) first, got %+v", tagsRes.Items[0])
	}
	if tagsRes.Items[1].Tag.Name != "beta" || tagsRes.Items[1].ResourceCount != 2 {
		t.Fatalf("expected beta(2) second, got %+v", tagsRes.Items[1])
	}

	alphaID := tagsRes.Items[0].Tag.ID

	// GetGlobalMapBounded: maxNodes=2 只保留 alpha, beta -> gamma 被裁，必须零悬空边
	gm, err := lib.GetGlobalMapBounded(ctx, core.GlobalMapOptions{MaxNodes: 2, MaxEdges: 10})
	if err != nil {
		t.Fatalf("GetGlobalMapBounded: %v", err)
	}
	if !gm.Truncated {
		t.Fatalf("expected Truncated=true when 3 nodes capped to 2")
	}
	if len(gm.TagNodes) != 2 {
		t.Fatalf("expected 2 nodes, got %d", len(gm.TagNodes))
	}
	kept := map[string]bool{}
	for _, n := range gm.TagNodes {
		kept[n.TagID] = true
	}
	if len(gm.TagEdges) != 1 {
		t.Fatalf("expected exactly 1 edge between alpha & beta, got %d", len(gm.TagEdges))
	}
	for _, e := range gm.TagEdges {
		if !kept[e.SourceTagID] || !kept[e.TargetTagID] {
			t.Fatalf("dangling edge detected: %+v not in %+v", e, kept)
		}
	}

	// GetLocalMapBounded: 限制 maxResources=1, maxNodes=1
	lm, err := lib.GetLocalMapBounded(ctx, alphaID, core.LocalMapOptions{MaxNodes: 1, MaxResources: 1})
	if err != nil {
		t.Fatalf("GetLocalMapBounded: %v", err)
	}
	if !lm.Truncated {
		t.Fatalf("expected local map Truncated=true")
	}
	if len(lm.Resources) != 1 || len(lm.CooccurringTags) != 1 || lm.CooccurringTags[0].Name != "beta" {
		t.Fatalf("unexpected bounded local map: resources=%d cooccurring=%+v", len(lm.Resources), lm.CooccurringTags)
	}
}

func TestSearchResources_AdvancedFiltersAndSorts(t *testing.T) {
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	pngSmall := filepath.Join(tmpDir, "small.png")
	pngBig := filepath.Join(tmpDir, "big.png")
	docFile := filepath.Join(tmpDir, "guide.pdf")
	untaggedFile := filepath.Join(tmpDir, "plain.txt")

	pngHeader := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
		0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
		0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
		0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
		0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
		0x42, 0x60, 0x82,
	}
	bigPNG := append(append([]byte{}, pngHeader...), make([]byte, 512)...)
	if err := os.WriteFile(pngSmall, pngHeader, 0o644); err != nil {
		t.Fatalf("write pngSmall: %v", err)
	}
	if err := os.WriteFile(pngBig, bigPNG, 0o644); err != nil {
		t.Fatalf("write pngBig: %v", err)
	}
	if err := os.WriteFile(docFile, []byte("%PDF-1.4\nhello world"), 0o644); err != nil {
		t.Fatalf("write docFile: %v", err)
	}
	if err := os.WriteFile(untaggedFile, []byte("untagged"), 0o644); err != nil {
		t.Fatalf("write untaggedFile: %v", err)
	}

	rSmall, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Zeta Small", Kind: storage.SourceTypeFile, Location: pngSmall, Tags: []string{"ui", "beta"},
	})
	if err != nil {
		t.Fatalf("create rSmall: %v", err)
	}
	rBig, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Alpha Big", Kind: storage.SourceTypeFile, Location: pngBig, Tags: []string{"ui", "alpha"},
	})
	if err != nil {
		t.Fatalf("create rBig: %v", err)
	}
	rDoc, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Doc Guide", Kind: storage.SourceTypeFile, Location: docFile, Tags: []string{"docs"},
	})
	if err != nil {
		t.Fatalf("create rDoc: %v", err)
	}
	rUntagged, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Plain Note", Kind: storage.SourceTypeFile, Location: untaggedFile,
	})
	if err != nil {
		t.Fatalf("create rUntagged: %v", err)
	}

	// 1. TagMatchMode OR + ExcludeTags (ui OR docs -> rSmall, rBig, rDoc; exclude beta -> rBig, rDoc)
	res, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		Tags:         []string{"ui", "docs"},
		TagMatchMode: "or",
		ExcludeTags:  []string{"beta"},
	})
	if err != nil || res.Total != 2 {
		t.Fatalf("OR + excludeTags expected 2 items (rBig, rDoc), got err=%v total=%d", err, res.Total)
	}

	// 2. UntaggedOnly
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{UntaggedOnly: true})
	if err != nil || res.Total != 1 || res.Items[0].Resource.ID != rUntagged.Resource.ID {
		t.Fatalf("UntaggedOnly expected rUntagged, got err=%v total=%d", err, res.Total)
	}

	// 3. Query matches tag names
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{Query: "docs"})
	if err != nil || res.Total != 1 || res.Items[0].Resource.ID != rDoc.Resource.ID {
		t.Fatalf("Query tag name expected rDoc, got err=%v total=%d", err, res.Total)
	}

	// 4. Formats + GalleryOnly + NoItems (width/height=0 excluded; populated dimensions included)
	resZero, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		Formats:     []string{".PNG"},
		GalleryOnly: true,
		NoItems:     true,
	})
	if err != nil || resZero.Total != 0 {
		t.Fatalf("GalleryOnly without dimensions expected 0, got err=%v total=%d", err, resZero.Total)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `INSERT OR REPLACE INTO source_media_meta (source_id, width, height, duration_ms, updated_at) VALUES (?, 100, 100, 0, 1), (?, 100, 100, 0, 1)`, rSmall.Sources[0].ID, rBig.Sources[0].ID); err != nil {
		t.Fatalf("set source dimensions: %v", err)
	}
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		Formats:     []string{".PNG"},
		GalleryOnly: true,
		NoItems:     true,
	})
	if err != nil || res.Total != 2 || len(res.Items) != 0 {
		t.Fatalf("Formats+GalleryOnly+NoItems expected total=2 items=0, got err=%v total=%d len=%d", err, res.Total, len(res.Items))
	}

	// 5. SortBy tag_name asc & desc
	resAsc, err := lib.SearchResources(ctx, core.SearchResourcesQuery{SortBy: "tag_name", SortOrder: "asc"})
	if err != nil || len(resAsc.Items) != 4 || resAsc.Items[0].Resource.ID != rUntagged.Resource.ID || resAsc.Items[1].Resource.ID != rBig.Resource.ID {
		t.Fatalf("tag_name asc unexpected order: err=%v items=%v", err, resAsc.Items)
	}
	resDesc, err := lib.SearchResources(ctx, core.SearchResourcesQuery{SortBy: "tag_name", SortOrder: "desc"})
	if err != nil || len(resDesc.Items) != 4 || resDesc.Items[3].Resource.ID != rUntagged.Resource.ID {
		t.Fatalf("tag_name desc unexpected order: err=%v items=%v", err, resDesc.Items)
	}

	// 6. SortBy size_bytes desc (fingerprint-backed)
	fpStore := storage.FingerprintStore{}
	if err := fpStore.Upsert(ctx, db.SqlDB(), rSmall.Sources[0].ID, rSmall.Sources[0].Location, storage.FingerprintState{Size: 67, Modified: 1}); err != nil {
		t.Fatalf("upsert small fp: %v", err)
	}
	if err := fpStore.Upsert(ctx, db.SqlDB(), rBig.Sources[0].ID, rBig.Sources[0].Location, storage.FingerprintState{Size: 579, Modified: 1}); err != nil {
		t.Fatalf("upsert big fp: %v", err)
	}
	resSize, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		Kind:      "image",
		SortBy:    "size_bytes",
		SortOrder: "desc",
	})
	if err != nil || len(resSize.Items) != 2 || resSize.Items[0].Resource.ID != rBig.Resource.ID || resSize.Items[1].Resource.ID != rSmall.Resource.ID {
		t.Fatalf("size_bytes desc expected rBig then rSmall, got err=%v items=%v", err, resSize.Items)
	}

	// 7. ExtractSourceFormat handles URL trailing slashes & query
	if got := core.ExtractSourceFormat(storage.SourceModel{Type: storage.SourceTypeURL, Location: "https://example.com/assets/photo.WEBP/?v=1#top"}); got != "webp" {
		t.Fatalf("ExtractSourceFormat URL = %q, want webp", got)
	}

	// 8. Validation errors: mutually exclusive untaggedOnly + tags, overlapping tags/excludeTags, invalid kind
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{UntaggedOnly: true, Tags: []string{"ui"}}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for untaggedOnly+tags, got %v", err)
	}
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Tags: []string{"ui"}, ExcludeTags: []string{"ui"}}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for overlapping tags/excludeTags, got %v", err)
	}
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Kind: "bogus"}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for invalid kind, got %v", err)
	}
}

func TestNormalizeSearchKindsAndMultiKindSearch(t *testing.T) {
	// invalid kind with empty kinds must error
	if _, _, err := core.NormalizeSearchKinds("unknown", nil); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for unknown kind, got %v", err)
	}
	if _, _, err := core.NormalizeSearchKinds("foo", []string{"image"}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for invalid kind with valid kinds, got %v", err)
	}
	// empty entry in kinds must error
	if _, _, err := core.NormalizeSearchKinds("", []string{"image", "   "}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for blank entry in kinds, got %v", err)
	}
	// whitespace-only kind is ignored
	k, ks, err := core.NormalizeSearchKinds("   ", nil)
	if err != nil || k != "" || ks == nil || len(ks) != 0 {
		t.Fatalf("expected empty non-nil kinds, got k=%q ks=%#v err=%v", k, ks, err)
	}
	// deduplicated union preserving order
	k, ks, err = core.NormalizeSearchKinds("IMAGE", []string{"document", "image", "video"})
	if err != nil || k != "" || len(ks) != 3 || ks[0] != "image" || ks[1] != "document" || ks[2] != "video" {
		t.Fatalf("unexpected union: k=%q ks=%v err=%v", k, ks, err)
	}
	// single kind backfills Kind
	k, ks, err = core.NormalizeSearchKinds("", []string{"Video"})
	if err != nil || k != "video" || len(ks) != 1 || ks[0] != "video" {
		t.Fatalf("unexpected single kind: k=%q ks=%v err=%v", k, ks, err)
	}

	// Integration: SearchResources with multi-select Kinds
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	imgPath := filepath.Join(tmpDir, "pic.png")
	docPath := filepath.Join(tmpDir, "spec.md")
	zipPath := filepath.Join(tmpDir, "bundle.zip")
	for _, fp := range []string{imgPath, docPath, zipPath} {
		if err := os.WriteFile(fp, []byte("data"), 0o644); err != nil {
			t.Fatalf("write %s: %v", fp, err)
		}
	}
	if _, err := lib.CreateResource(ctx, core.CreateResourceInput{InitialTitle: "Pic", Kind: storage.SourceTypeFile, Location: imgPath}); err != nil {
		t.Fatalf("create img: %v", err)
	}
	if _, err := lib.CreateResource(ctx, core.CreateResourceInput{InitialTitle: "Spec", Kind: storage.SourceTypeFile, Location: docPath}); err != nil {
		t.Fatalf("create doc: %v", err)
	}
	if _, err := lib.CreateResource(ctx, core.CreateResourceInput{InitialTitle: "Bundle", Kind: storage.SourceTypeFile, Location: zipPath}); err != nil {
		t.Fatalf("create zip: %v", err)
	}

	res, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Kinds: []string{"image", "document"}})
	if err != nil {
		t.Fatalf("SearchResources multi-kinds: %v", err)
	}
	if res.Total != 2 || len(res.Items) != 2 {
		t.Fatalf("expected 2 matches for [image, document], got total=%d items=%d", res.Total, len(res.Items))
	}
}

func TestNormalizeSearchOriginsAndUnionSearch(t *testing.T) {
	// invalid origin with empty origins must error
	if _, _, err := core.NormalizeSearchOrigins("unknown", nil); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for unknown origin, got %v", err)
	}
	if _, _, err := core.NormalizeSearchOrigins("foo", []storage.IngestionOrigin{storage.IngestionOriginManual}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for invalid origin with valid origins, got %v", err)
	}
	// empty entry in origins must error
	if _, _, err := core.NormalizeSearchOrigins("", []storage.IngestionOrigin{storage.IngestionOriginManual, "   "}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for blank entry in origins, got %v", err)
	}
	// whitespace-only single origin is ignored
	origin, origins, err := core.NormalizeSearchOrigins("   ", nil)
	if err != nil || origin != "" || origins == nil || len(origins) != 0 {
		t.Fatalf("expected empty non-nil origins, got origin=%q origins=%#v err=%v", origin, origins, err)
	}
	// deduplicated union preserving order
	origin, origins, err = core.NormalizeSearchOrigins(" MANUAL ", []storage.IngestionOrigin{
		storage.IngestionOriginRSS,
		storage.IngestionOriginManual,
		storage.IngestionOriginRSS,
	})
	if err != nil || origin != "" || len(origins) != 2 ||
		origins[0] != storage.IngestionOriginManual || origins[1] != storage.IngestionOriginRSS {
		t.Fatalf("unexpected union: origin=%q origins=%v err=%v", origin, origins, err)
	}
	// single origin backfills Origin
	origin, origins, err = core.NormalizeSearchOrigins("", []storage.IngestionOrigin{storage.IngestionOriginSyncFolder})
	if err != nil || origin != storage.IngestionOriginSyncFolder || len(origins) != 1 || origins[0] != storage.IngestionOriginSyncFolder {
		t.Fatalf("unexpected single origin: origin=%q origins=%v err=%v", origin, origins, err)
	}

	// Integration: SearchResources with multi-select Origins union
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	tmpDir := t.TempDir()
	createResource := func(name string) *core.ResourceView {
		t.Helper()
		path := filepath.Join(tmpDir, name)
		if err := os.WriteFile(path, []byte(name), 0o644); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
		view, err := lib.CreateResource(ctx, core.CreateResourceInput{
			InitialTitle: name,
			Kind:         storage.SourceTypeFile,
			Location:     path,
		})
		if err != nil {
			t.Fatalf("create %s: %v", name, err)
		}
		return view
	}

	manualView := createResource("manual.txt")
	syncView := createResource("sync.txt")
	rssView := createResource("rss.txt")
	if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO sync_resource_meta (resource_id, title_edited) VALUES (?, 0)`, syncView.Resource.ID); err != nil {
		t.Fatalf("insert sync_resource_meta: %v", err)
	}
	feed, err := lib.CreateRSSFeed(ctx, "https://example.com/origin-feed.xml", "Origin Feed", "https://example.com", "OriginFeedTag", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO rss_resource_meta (resource_id, feed_id, user_edited) VALUES (?, ?, 0)`, rssView.Resource.ID, feed.ID); err != nil {
		t.Fatalf("insert rss_resource_meta: %v", err)
	}

	// 1. backward-compatible single Origin
	res, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Origin: storage.IngestionOriginSyncFolder})
	if err != nil {
		t.Fatalf("SearchResources single origin: %v", err)
	}
	if res.Total != 1 || res.Items[0].Resource.ID != syncView.Resource.ID {
		t.Fatalf("expected only sync resource, got total=%d", res.Total)
	}

	// 2. multi Origins union: manual + rss matches manual & rss, excludes sync_folder
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{Origins: []storage.IngestionOrigin{
		storage.IngestionOriginManual,
		storage.IngestionOriginRSS,
	}})
	if err != nil {
		t.Fatalf("SearchResources origins union: %v", err)
	}
	if res.Total != 2 {
		t.Fatalf("expected 2 matches for [manual, rss], got total=%d", res.Total)
	}
	gotIDs := map[string]bool{}
	for _, item := range res.Items {
		gotIDs[item.Resource.ID] = true
	}
	if !gotIDs[manualView.Resource.ID] || !gotIDs[rssView.Resource.ID] || gotIDs[syncView.Resource.ID] {
		t.Fatalf("unexpected union ids: %v", gotIDs)
	}

	// 3. singular + plural merged and deduplicated
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{
		Origin:  storage.IngestionOriginSyncFolder,
		Origins: []storage.IngestionOrigin{storage.IngestionOriginSyncFolder, storage.IngestionOriginManual},
	})
	if err != nil {
		t.Fatalf("SearchResources merged origin/origins: %v", err)
	}
	if res.Total != 2 {
		t.Fatalf("expected 2 matches for merged [sync_folder, manual], got total=%d", res.Total)
	}

	// 4. selecting all three origins matches everything (no redundant filter)
	res, err = lib.SearchResources(ctx, core.SearchResourcesQuery{Origins: []storage.IngestionOrigin{
		storage.IngestionOriginManual,
		storage.IngestionOriginSyncFolder,
		storage.IngestionOriginRSS,
	}})
	if err != nil {
		t.Fatalf("SearchResources all origins: %v", err)
	}
	if res.Total != 3 {
		t.Fatalf("expected 3 matches for all origins, got total=%d", res.Total)
	}

	// 5. invalid origin entry rejected
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Origins: []storage.IngestionOrigin{"bogus"}}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for invalid origin entry, got %v", err)
	}
}

func TestSearchResourcesAIFilterAndPreserveOrder(t *testing.T) {
	ctx := context.Background()
	db, cleanup := setupTestDB(t)
	defer cleanup()
	lib := core.NewLibrary(db, remote.NewFetcher())

	// 1. Validation order: > MaxResourceIDFilters (even with duplicates) -> ErrInvalidQuery
	tooMany := make([]string, core.MaxResourceIDFilters+1)
	for i := range tooMany {
		tooMany[i] = "dup-id"
	}
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{ResourceIDs: tooMany}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for >%d resourceIds, got %v", core.MaxResourceIDFilters, err)
	}
	// Blank element -> ErrInvalidQuery
	if _, err := lib.SearchResources(ctx, core.SearchResourcesQuery{ResourceIDs: []string{"id-1", "   "}}); !errors.Is(err, core.ErrInvalidQuery) {
		t.Fatalf("expected ErrInvalidQuery for blank resourceId, got %v", err)
	}

	// Minimal valid 1x1 PNG so image dimensions are probed (>0) for GalleryOnly tests
	pngBytes := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
		0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
		0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
		0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
		0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
		0x42, 0x60, 0x82,
	}

	tmpDir := t.TempDir()
	files := []struct {
		name  string
		title string
		tags  []string
		isPNG bool
	}{
		{"a.png", "Alpha", []string{"hero"}, true},
		{"b.png", "Bravo", []string{"hero"}, true},
		{"c.png", "Charlie", []string{"other"}, true},
		{"d.md", "Doc", []string{"hero"}, false},
	}
	ids := make(map[string]string, len(files))
	for _, f := range files {
		fp := filepath.Join(tmpDir, f.name)
		data := []byte("payload-" + f.name)
		if f.isPNG {
			data = pngBytes
		}
		if err := os.WriteFile(fp, data, 0o644); err != nil {
			t.Fatalf("write %s: %v", fp, err)
		}
		res, err := lib.CreateResource(ctx, core.CreateResourceInput{
			InitialTitle: f.title,
			Kind:         storage.SourceTypeFile,
			Location:     fp,
			Tags:         f.tags,
		})
		if err != nil {
			t.Fatalf("create %s: %v", f.title, err)
		}
		ids[f.title] = res.Resource.ID
		if f.isPNG && len(res.Sources) > 0 {
			if _, err := db.SqlDB().ExecContext(ctx, `INSERT OR REPLACE INTO source_media_meta (source_id, width, height, duration_ms, updated_at) VALUES (?, 100, 100, 0, 1)`, res.Sources[0].ID); err != nil {
				t.Fatalf("set source dimensions for %s: %v", f.title, err)
			}
		}
	}

	// 2. PreserveResourceIDOrder with duplicates & whitespace trimming + pagination after sorting
	reqIDs := []string{" " + ids["Charlie"] + " ", ids["Alpha"], ids["Charlie"], ids["Bravo"], "missing-id"}
	page1, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		ResourceIDs:             reqIDs,
		PreserveResourceIDOrder: true,
		Limit:                   2,
		Offset:                  0,
	})
	if err != nil {
		t.Fatalf("SearchResources page1: %v", err)
	}
	if page1.Total != 3 || len(page1.Items) != 2 {
		t.Fatalf("expected total=3 len=2, got total=%d len=%d", page1.Total, len(page1.Items))
	}
	if page1.Items[0].Resource.ID != ids["Charlie"] || page1.Items[1].Resource.ID != ids["Alpha"] {
		t.Fatalf("expected AI order [Charlie, Alpha], got [%s, %s]", page1.Items[0].Resource.Title, page1.Items[1].Resource.Title)
	}

	page2, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		ResourceIDs:             reqIDs,
		PreserveResourceIDOrder: true,
		Limit:                   2,
		Offset:                  2,
	})
	if err != nil {
		t.Fatalf("SearchResources page2: %v", err)
	}
	if page2.Total != 3 || len(page2.Items) != 1 || page2.Items[0].Resource.ID != ids["Bravo"] {
		t.Fatalf("expected page2 [Bravo], got total=%d items=%d", page2.Total, len(page2.Items))
	}

	// 3. PreserveResourceIDOrder=false uses deterministic sort (title asc)
	detRes, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		ResourceIDs:             []string{ids["Charlie"], ids["Alpha"], ids["Bravo"]},
		PreserveResourceIDOrder: false,
		SortBy:                  "title",
		SortOrder:               "asc",
	})
	if err != nil {
		t.Fatalf("SearchResources deterministic: %v", err)
	}
	if len(detRes.Items) != 3 || detRes.Items[0].Resource.ID != ids["Alpha"] || detRes.Items[1].Resource.ID != ids["Bravo"] || detRes.Items[2].Resource.ID != ids["Charlie"] {
		t.Fatalf("expected deterministic order [Alpha, Bravo, Charlie], got [%s, %s, %s]", detRes.Items[0].Resource.Title, detRes.Items[1].Resource.Title, detRes.Items[2].Resource.Title)
	}

	// 4. Intersection with Tags + GalleryOnly pre-filter
	galRes, err := lib.SearchResources(ctx, core.SearchResourcesQuery{
		ResourceIDs:             []string{ids["Doc"], ids["Bravo"], ids["Alpha"]},
		Tags:                    []string{"hero"},
		GalleryOnly:             true,
		PreserveResourceIDOrder: true,
	})
	if err != nil {
		t.Fatalf("SearchResources gallery+tags+ai: %v", err)
	}
	if galRes.Total != 2 || len(galRes.Items) != 2 || galRes.Items[0].Resource.ID != ids["Bravo"] || galRes.Items[1].Resource.ID != ids["Alpha"] {
		t.Fatalf("expected gallery intersection [Bravo, Alpha], got total=%d items=%d", galRes.Total, len(galRes.Items))
	}
}
