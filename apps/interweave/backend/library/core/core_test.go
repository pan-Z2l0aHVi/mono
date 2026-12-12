package core_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func setupTestDB(t *testing.T) (*storage.DB, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("failed to open test db: %v", err)
	}
	cleanup := func() {
		_ = db.Close()
	}
	return db, cleanup
}

func tempFile(t *testing.T, name string) string {
	t.Helper()
	f, err := os.CreateTemp("", name)
	if err != nil {
		t.Fatalf("failed to create temp file: %v", err)
	}
	f.Close()
	t.Cleanup(func() { _ = os.Remove(f.Name()) })
	return f.Name()
}

// 在 core 接缝验证资源视图装配与同名标签复用。
func TestCoreSeamRules(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, tagService := lib, lib
	ctx := context.Background()

	view, err := addFileResource(ctx, resService, tempFile(t, "core-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	if len(view.Sources) != 1 || !view.Sources[0].IsPreferred {
		t.Fatalf("expected single preferred source in view, got %+v", view.Sources)
	}

	tag1, err := tagService.AddTagToResource(ctx, view.Resource.ID, "Tokyo")
	if err != nil {
		t.Fatalf("AddTagToResource error: %v", err)
	}
	// 给既有行设置独立于当前时钟的时间，复用若重新生成 CreatedAt 必定可区分。
	const createdAt int64 = 1
	if _, err := db.SqlDB().ExecContext(ctx, "UPDATE tags SET created_at = ? WHERE id = ?", createdAt, tag1.ID); err != nil {
		t.Fatalf("seed tag timestamp: %v", err)
	}
	tag2, err := tagService.AddTagToResource(ctx, view.Resource.ID, "Tokyo")
	if err != nil {
		t.Fatalf("AddTagToResource duplicate error: %v", err)
	}
	if tag1.ID != tag2.ID {
		t.Errorf("expected same tag ID for identical name, got %s and %s", tag1.ID, tag2.ID)
	}
	if createdAt != tag2.CreatedAt {
		t.Errorf("expected reused tag to report original CreatedAt %d, got %d", createdAt, tag2.CreatedAt)
	}

	reloaded, err := resService.GetResource(ctx, view.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource error: %v", err)
	}
	if len(reloaded.Tags) != 1 || reloaded.Tags[0].Name != "Tokyo" {
		t.Errorf("expected single Tokyo tag in view, got %+v", reloaded.Tags)
	}
}

// 钉住哨兵错误的身份与空切片契约，避免文案相同但哨兵漂移导致测试假绿。
func TestCoreErrorIdentityAndEmptySlices(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, srcService, tagService, mapService := lib, lib, lib, lib
	ctx := context.Background()

	if _, err := resService.GetResource(ctx, "missing"); !errors.Is(err, core.ErrResourceNotFound) {
		t.Errorf("expected core.ErrResourceNotFound, got %v", err)
	}
	if _, err := tagService.AddTagToResource(ctx, "missing", "Tokyo"); !errors.Is(err, core.ErrResourceNotFound) {
		t.Errorf("expected core.ErrResourceNotFound for missing resource, got %v", err)
	}

	view, err := addFileResource(ctx, resService, tempFile(t, "err-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}

	if _, err := srcService.RemoveSource(ctx, view.Sources[0].ID); !errors.Is(err, core.ErrCannotRemoveOnlySource) {
		t.Errorf("expected core.ErrCannotRemoveOnlySource, got %v", err)
	}
	if _, err := srcService.RefreshSource(ctx, "missing"); !errors.Is(err, core.ErrSourceNotFound) {
		t.Errorf("expected core.ErrSourceNotFound, got %v", err)
	}

	// 空库的全局 Map 与列表保持非 nil 空切片，避免前端收到 null。
	list, err := resService.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources error: %v", err)
	}
	if list == nil {
		t.Errorf("expected non-nil empty resource list, got nil")
	}
	global, err := mapService.GetTagGraph(ctx)
	if err != nil {
		t.Fatalf("GetTagGraph error: %v", err)
	}
	if global.TagNodes == nil || global.TagEdges == nil {
		t.Errorf("expected non-nil empty map slices, got nodes=%v edges=%v", global.TagNodes == nil, global.TagEdges == nil)
	}
}

// 重复提示的查询必须以 normalizeInput 的归一化结果比对：等价写法命中同一条记录，
// 未命中返回非 nil 空切片，非法输入与纳入路径同源地报错。
func TestFindResourceLocationMatchesNormalizesBeforeComparing(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, srcService := lib, lib
	ctx := context.Background()

	path := tempFile(t, "dupe-*.txt")
	view, err := addFileResource(ctx, resService, path)
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}

	// 归一化等价写法：插入 . 与 .. 段后仍指向同一绝对路径。
	equivalent := filepath.Join(filepath.Dir(path), ".", "..", filepath.Base(filepath.Dir(path)), filepath.Base(path))
	matches, err := resService.FindResourceLocationMatches(ctx, equivalent, storage.SourceTypeFile)
	if err != nil {
		t.Fatalf("FindResourceLocationMatches error: %v", err)
	}
	if len(matches) != 1 {
		t.Fatalf("expected the normalized-equivalent path to match once, got %+v", matches)
	}
	if matches[0].ResourceID != view.Resource.ID || matches[0].Title != view.Resource.Title {
		t.Errorf("expected match on %q, got %+v", view.Resource.Title, matches[0])
	}
	// 回传位置必须是库里那条归一化位置，前端无从自行归一化。
	if matches[0].Location != view.Sources[0].Location {
		t.Errorf("expected stored location %q, got %q", view.Sources[0].Location, matches[0].Location)
	}

	empty, err := resService.FindResourceLocationMatches(ctx, tempFile(t, "other-*.txt"), storage.SourceTypeFile)
	if err != nil {
		t.Fatalf("FindResourceLocationMatches (miss) error: %v", err)
	}
	if empty == nil {
		t.Error("expected non-nil empty matches so the caller can render an empty list")
	}
	if len(empty) != 0 {
		t.Errorf("expected no matches for an unadded file, got %+v", empty)
	}

	if _, err := resService.FindResourceLocationMatches(ctx, "   ", storage.SourceTypeFile); err == nil {
		t.Error("expected a normalize error for a blank file path, got nil")
	}
	if _, err := resService.FindResourceLocationMatches(ctx, "not-a-url", storage.SourceTypeURL); err == nil {
		t.Error("expected a normalize error for a schemeless URL, got nil")
	}

	// 全局唯一约束：同一 Resource 重复登记同一位置应返回 ErrDuplicateSourceOnResource。
	if _, err := srcService.AddSource(ctx, view.Resource.ID, storage.SourceTypeFile, path); !errors.Is(err, core.ErrDuplicateSourceOnResource) {
		t.Fatalf("expected ErrDuplicateSourceOnResource, got: %v", err)
	}
	// 兼容历史库内同一 Resource 存在多条相同位置 Source 时按 Resource 去重。
	if _, err := db.SqlDB().ExecContext(ctx,
		`INSERT INTO sources (id, resource_id, type, location, available, is_preferred, order_index, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 0, 1, '', 1, 1)`,
		"legacy-dup-src", view.Resource.ID, string(storage.SourceTypeFile), view.Sources[0].Location,
	); err != nil {
		t.Fatalf("seed legacy duplicate source: %v", err)
	}
	deduped, err := resService.FindResourceLocationMatches(ctx, path, storage.SourceTypeFile)
	if err != nil {
		t.Fatalf("FindResourceLocationMatches (duplicate sources) error: %v", err)
	}
	if len(deduped) != 1 {
		t.Errorf("expected duplicate sources on one resource to collapse to one match, got %+v", deduped)
	}
}

// URL 查询走同一套归一化（scheme/host 大小写、默认端口、空路径），并且不与文件入口串味。
func TestFindResourceLocationMatchesCoversURLSources(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	resService := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	view, err := addURLResource(ctx, resService, srv.URL+"/page")
	if err != nil {
		t.Fatalf("addURLResource error: %v", err)
	}

	upper := strings.Replace(srv.URL, "http://", "HTTP://", 1) + "/page"
	matches, err := resService.FindResourceLocationMatches(ctx, upper, storage.SourceTypeURL)
	if err != nil {
		t.Fatalf("FindResourceLocationMatches error: %v", err)
	}
	if len(matches) != 1 || matches[0].ResourceID != view.Resource.ID {
		t.Fatalf("expected the scheme-normalized URL to match once, got %+v", matches)
	}
	if matches[0].Location != view.Sources[0].Location {
		t.Errorf("expected stored location %q, got %q", view.Sources[0].Location, matches[0].Location)
	}

	// URL 位置不参与文件查询：按 file 反查时非绝对路径被直接拒绝，不会命中这条记录。
	asFile, err := resService.FindResourceLocationMatches(ctx, upper, storage.SourceTypeFile)
	if err == nil || !strings.Contains(err.Error(), "must be absolute") {
		t.Errorf("expected non-absolute file path error for URL input, got err=%v matches=%+v", err, asFile)
	}
}

// 同一位置挂在多个 Resource 上时按纳入时间倒序返回，与资源库浏览顺序一致。
func TestFindResourceLocationMatchesOrdersNewestFirst(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	resService := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	path := tempFile(t, "shared-*.txt")
	otherPath := tempFile(t, "shared-other-*.txt")
	older, err := addFileResource(ctx, resService, path)
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	// 全局唯一约束下直接导入同路径会被拒绝；模拟历史存量重复记录以验证排序逻辑。
	if _, err := addFileResource(ctx, resService, path); err == nil {
		t.Fatalf("expected duplicate CreateResource to fail with LocationConflictError")
	}
	newer, err := addFileResource(ctx, resService, otherPath)
	if err != nil {
		t.Fatalf("addFileResource other error: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `UPDATE sources SET location = ? WHERE resource_id = ?`, older.Sources[0].Location, newer.Resource.ID); err != nil {
		t.Fatalf("seed legacy duplicate resource location: %v", err)
	}

	for id, createdAt := range map[string]int64{older.Resource.ID: 1, newer.Resource.ID: 2} {
		if _, err := db.SqlDB().ExecContext(ctx, "UPDATE resources SET created_at = ? WHERE id = ?", createdAt, id); err != nil {
			t.Fatalf("seed resource timestamp: %v", err)
		}
	}

	matches, err := resService.FindResourceLocationMatches(ctx, path, storage.SourceTypeFile)
	if err != nil {
		t.Fatalf("FindResourceLocationMatches error: %v", err)
	}
	if len(matches) != 2 {
		t.Fatalf("expected both resources to match, got %+v", matches)
	}
	if matches[0].ResourceID != newer.Resource.ID || matches[1].ResourceID != older.Resource.ID {
		t.Errorf("expected newest first, got %s then %s", matches[0].ResourceID, matches[1].ResourceID)
	}
}

// 三个变更方法都必须先确认目标存在；纳入 Source 前必须确认归属目标存在，且 URL 路径在抓取前短路，不为无效目标等待 10 秒。
func TestSourceAddChecksExistenceBeforeFetch(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, srcService := lib, lib
	ctx := context.Background()

	if _, err := srcService.AddSource(ctx, "missing", storage.SourceTypeFile, tempFile(t, "add-*.txt")); !errors.Is(err, core.ErrResourceNotFound) {
		t.Errorf("expected core.ErrResourceNotFound for AddSource(file) on missing resource, got %v", err)
	}

	// 计数桩服务器：只要发出请求就说明短路失败。
	var requests int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&requests, 1)
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	if _, err := srcService.AddSource(ctx, "missing", storage.SourceTypeURL, srv.URL); !errors.Is(err, core.ErrResourceNotFound) {
		t.Errorf("expected core.ErrResourceNotFound for AddSource(URL) on missing resource, got %v", err)
	}
	if _, err := srcService.ReplaceSource(ctx, "missing", srv.URL); !errors.Is(err, core.ErrSourceNotFound) {
		t.Errorf("expected core.ErrSourceNotFound for ReplaceSource on missing source, got %v", err)
	}
	if _, err := srcService.RefreshSource(ctx, "missing"); !errors.Is(err, core.ErrSourceNotFound) {
		t.Errorf("expected core.ErrSourceNotFound for RefreshSource on missing source, got %v", err)
	}
	if got := atomic.LoadInt32(&requests); got != 0 {
		t.Errorf("expected no fetch for missing targets, got %d requests", got)
	}

	// 正常归属不受存在性检查影响。
	view, err := addFileResource(ctx, resService, tempFile(t, "exists-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	if _, err := srcService.AddSource(ctx, view.Resource.ID, storage.SourceTypeFile, tempFile(t, "second-*.txt")); err != nil {
		t.Errorf("AddSource on existing resource error: %v", err)
	}
}

// 钉住 LIKE 通配符转义：查询中的 % 与 _ 只按字面匹配。
func TestSearchEscapesLikeWildcards(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, tagService := lib, lib
	ctx := context.Background()

	plain, err := addFileResource(ctx, resService, tempFile(t, "plain-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	for _, name := range []string{"go_lang", "golang", "100%"} {
		if _, err := tagService.AddTagToResource(ctx, plain.Resource.ID, name); err != nil {
			t.Fatalf("AddTagToResource(%q) error: %v", name, err)
		}
	}

	underscoreTags, err := tagService.SuggestTags(ctx, "_", 10)
	if err != nil {
		t.Fatalf("SuggestTags error: %v", err)
	}
	if len(underscoreTags) != 1 || underscoreTags[0].Name != "go_lang" {
		t.Errorf("expected search _ to match only the literal underscore tag, got %+v", underscoreTags)
	}

	percentTags, err := tagService.SuggestTags(ctx, "%", 10)
	if err != nil {
		t.Fatalf("SuggestTags error: %v", err)
	}
	if len(percentTags) != 1 || percentTags[0].Name != "100%" {
		t.Errorf("expected search %% to match only the literal percent tag, got %+v", percentTags)
	}
}

// addFileResource / addURLResource 是测试最常用的纳入封装，只按入口类型补 Kind，
// 创建规则本身统一走 CreateResource。
func addFileResource(ctx context.Context, svc *core.Library, inputPath string) (*core.ResourceView, error) {
	return svc.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: inputPath})
}

func addURLResource(ctx context.Context, svc *core.Library, inputURL string) (*core.ResourceView, error) {
	return svc.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeURL, Location: inputURL})
}

// SetResourceTags 以一次替换式集合写入收敛标签：归一化去重、同名复用、集合外归属整体解除。
func TestSetResourceTagsReplacesWholeSet(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, tagService := lib, lib
	ctx := context.Background()

	view, err := addFileResource(ctx, resService, tempFile(t, "set-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	resourceID := view.Resource.ID

	tokyo, err := tagService.AddTagToResource(ctx, resourceID, "Tokyo")
	if err != nil {
		t.Fatalf("AddTagToResource error: %v", err)
	}
	if _, err := tagService.AddTagToResource(ctx, resourceID, "Travel"); err != nil {
		t.Fatalf("AddTagToResource error: %v", err)
	}
	// 给既有行设置独立于当前时钟的时间，复用若重新生成 CreatedAt 必定可区分。
	if _, err := db.SqlDB().ExecContext(ctx, "UPDATE tags SET created_at = ? WHERE id = ?", 1, tokyo.ID); err != nil {
		t.Fatalf("seed tag timestamp: %v", err)
	}

	nextTags := []string{"  Tokyo  ", "Photography", "Photography"}
	updated, err := tagService.UpdateResource(ctx, resourceID, core.UpdateResourceInput{Tags: &nextTags})
	if err != nil {
		t.Fatalf("SetResourceTags error: %v", err)
	}
	tags := updated.Tags
	if len(tags) != 2 || tags[0].Name != "Tokyo" || tags[1].Name != "Photography" {
		t.Fatalf("expected normalized deduped target set [Tokyo Photography], got %+v", tags)
	}
	if tags[0].ID != tokyo.ID || tags[0].CreatedAt != 1 {
		t.Errorf("expected same-name tag to be reused without recreation, got %+v", tags[0])
	}

	reloaded, err := resService.GetResource(ctx, resourceID)
	if err != nil {
		t.Fatalf("GetResource error: %v", err)
	}
	if len(reloaded.Tags) != 2 || reloaded.Tags[0].Name != "Tokyo" || reloaded.Tags[1].Name != "Photography" {
		t.Errorf("expected Travel's tagging to be replaced by Photography, got %+v", reloaded.Tags)
	}

	// 空集合清空全部归属，返回完整视图且 Tags 为空。
	var nilTags []string
	clearedView, err := tagService.UpdateResource(ctx, resourceID, core.UpdateResourceInput{Tags: &nilTags})
	if err != nil {
		t.Fatalf("SetResourceTags (clear) error: %v", err)
	}
	if clearedView == nil || len(clearedView.Tags) != 0 {
		t.Errorf("expected empty tag set on returned view, got %+v", clearedView)
	}
	empty, err := resService.GetResource(ctx, resourceID)
	if err != nil {
		t.Fatalf("GetResource after clear error: %v", err)
	}
	if len(empty.Tags) != 0 {
		t.Errorf("expected no tags after clearing, got %+v", empty.Tags)
	}
}

// SetResourceTags 同一批新建的归属按请求顺序递增时间戳，读取顺序不依赖 SQLite 的行序。
func TestSetResourceTagsKeepsRequestOrderForNewTaggings(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, tagService := lib, lib
	ctx := context.Background()

	view, err := addFileResource(ctx, resService, tempFile(t, "order-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	requested := []string{"Work", "Travel", "Archive"}
	if _, err := tagService.UpdateResource(ctx, view.Resource.ID, core.UpdateResourceInput{Tags: &requested}); err != nil {
		t.Fatalf("SetResourceTags error: %v", err)
	}

	rows, err := db.SqlDB().QueryContext(
		ctx,
		"SELECT created_at FROM taggings WHERE resource_id = ? ORDER BY created_at",
		view.Resource.ID,
	)
	if err != nil {
		t.Fatalf("query taggings error: %v", err)
	}
	defer rows.Close()
	var stamps []int64
	for rows.Next() {
		var stamp int64
		if err := rows.Scan(&stamp); err != nil {
			t.Fatalf("scan created_at error: %v", err)
		}
		stamps = append(stamps, stamp)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate taggings error: %v", err)
	}
	if len(stamps) != len(requested) {
		t.Fatalf("expected %d taggings, got %v", len(requested), stamps)
	}
	for i := 1; i < len(stamps); i++ {
		if stamps[i] <= stamps[i-1] {
			t.Fatalf("expected strictly increasing created_at for a new batch, got %v", stamps)
		}
	}

	reloaded, err := resService.GetResource(ctx, view.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource error: %v", err)
	}
	names := make([]string, len(reloaded.Tags))
	for i, tag := range reloaded.Tags {
		names[i] = tag.Name
	}
	if !slices.Equal(names, requested) {
		t.Errorf("expected tag order %v, got %v", requested, names)
	}
}

// SetResourceTags 的名称校验在写库之前整体完成：任一非法名整体失败，不留半应用的集合。
func TestSetResourceTagsRejectsInvalidNamesAtomically(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	resService, tagService := lib, lib
	ctx := context.Background()

	view, err := addFileResource(ctx, resService, tempFile(t, "atomic-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource error: %v", err)
	}
	resourceID := view.Resource.ID
	if _, err := tagService.AddTagToResource(ctx, resourceID, "Existing"); err != nil {
		t.Fatalf("AddTagToResource error: %v", err)
	}

	badTags := []string{"Valid", "   "}
	if _, err := tagService.UpdateResource(ctx, resourceID, core.UpdateResourceInput{Tags: &badTags}); err == nil {
		t.Fatal("expected a blank tag name to fail the whole set, got nil")
	}
	validTags := []string{"Valid"}
	if _, err := tagService.UpdateResource(ctx, "missing", core.UpdateResourceInput{Tags: &validTags}); !errors.Is(err, core.ErrResourceNotFound) {
		t.Errorf("expected core.ErrResourceNotFound for missing resource, got %v", err)
	}

	reloaded, err := resService.GetResource(ctx, resourceID)
	if err != nil {
		t.Fatalf("GetResource error: %v", err)
	}
	if len(reloaded.Tags) != 1 || reloaded.Tags[0].Name != "Existing" {
		t.Errorf("expected failed set write to leave Existing untouched, got %+v", reloaded.Tags)
	}
}

// CreateResource 是唯一创建入口：标题与初始标签随 Resource + 首选 Source 在一次调用里建齐。
func TestCreateResourceBuildsResourceWithSourceAndTags(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	resService := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	view, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     tempFile(t, "built-*.txt"),
		InitialTitle: "  自定义标题  ",
		Tags:         []string{"Travel", " Travel "},
	})
	if err != nil {
		t.Fatalf("CreateResource error: %v", err)
	}
	if view.Resource.Title != "自定义标题" {
		t.Errorf("expected trimmed explicit title, got %q", view.Resource.Title)
	}
	if len(view.Sources) != 1 || !view.Sources[0].IsPreferred || view.Sources[0].OrderIndex != 0 {
		t.Errorf("expected single preferred first source, got %+v", view.Sources)
	}
	if len(view.Tags) != 1 || view.Tags[0].Name != "Travel" {
		t.Errorf("expected normalized single initial tag, got %+v", view.Tags)
	}

	// 同批建齐的多个初始标签按请求顺序展示：归属时间相同时 SQLite 的返回顺序不确定。
	multi, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: tempFile(t, "multi-*.txt"),
		Tags:     []string{"Work", "Travel", "Archive"},
	})
	if err != nil {
		t.Fatalf("CreateResource (multiple tags) error: %v", err)
	}
	names := make([]string, 0, len(multi.Tags))
	for _, tag := range multi.Tags {
		names = append(names, tag.Name)
	}
	if want := []string{"Work", "Travel", "Archive"}; !slices.Equal(names, want) {
		t.Errorf("expected initial tags in request order %v, got %v", want, names)
	}

	// 不带标题时回退 probe 的默认标题：文件取文件名。
	fallback, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: tempFile(t, "fallback-*.txt"),
	})
	if err != nil {
		t.Fatalf("CreateResource (no title) error: %v", err)
	}
	if fallback.Resource.Title != filepath.Base(fallback.Sources[0].Location) {
		t.Errorf("expected file name as default title, got %q", fallback.Resource.Title)
	}
}

// 初始标签名非法时 CreateResource 整体失败：Resource 与 Source 同事务回滚，不留半成品。
func TestCreateResourceRejectsInvalidTagsAtomically(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	resService := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	if _, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: tempFile(t, "atomic-create-*.txt"),
		Tags:     []string{"Valid", "   "},
	}); err == nil {
		t.Fatal("expected an invalid initial tag name to fail the whole creation, got nil")
	}

	listed, err := resService.ListResources(ctx)
	if err != nil {
		t.Fatalf("ListResources error: %v", err)
	}
	if len(listed) != 0 {
		t.Errorf("expected failed creation to leave no resource behind, got %d", len(listed))
	}
}

// URL 纳入保持既有定名规则：无显式标题时取页面标题，显式标题只在首次纳入时生效。
func TestCreateResourceURLTitleRules(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	resService := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(`<title>Remote Title</title>`))
	}))
	defer srv.Close()

	fromPage, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: srv.URL + "/page",
	})
	if err != nil {
		t.Fatalf("CreateResource (URL) error: %v", err)
	}
	if fromPage.Resource.Title != "Remote Title" {
		t.Errorf("expected page title, got %q", fromPage.Resource.Title)
	}

	explicit, err := resService.CreateResource(ctx, core.CreateResourceInput{
		Kind:         storage.SourceTypeURL,
		Location:     srv.URL + "/other",
		InitialTitle: "用户起的名字",
	})
	if err != nil {
		t.Fatalf("CreateResource (URL with title) error: %v", err)
	}
	if explicit.Resource.Title != "用户起的名字" {
		t.Errorf("expected explicit initial title to win on first ingest, got %q", explicit.Resource.Title)
	}
}

type stubPendingPreviewStore struct {
	tokens map[string]string
	seq    int
}

func (s *stubPendingPreviewStore) Register(path string) (string, string, string, error) {
	if s.tokens == nil {
		s.tokens = make(map[string]string)
	}
	s.seq++
	token := filepath.Base(path) + "-tok"
	s.tokens[token] = path
	return token, "/pending/" + token, "/pending-thumb/" + token, nil
}

func (s *stubPendingPreviewStore) Release(token string) bool {
	if _, ok := s.tokens[token]; !ok {
		return false
	}
	delete(s.tokens, token)
	return true
}

func (s *stubPendingPreviewStore) ReleaseMany(tokens []string) {
	for _, tok := range tokens {
		s.Release(tok)
	}
}

func TestPrepareAndReleaseFilePreviewKindGating(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	dir := t.TempDir()
	files := map[string]string{
		"image":    filepath.Join(dir, "pic.png"),
		"video":    filepath.Join(dir, "clip.mp4"),
		"text":     filepath.Join(dir, "note.txt"),
		"audio":    filepath.Join(dir, "song.mp3"),
		"document": filepath.Join(dir, "book.epub"),
		"other":    filepath.Join(dir, "archive.zip"),
	}
	for _, p := range files {
		if err := os.WriteFile(p, []byte("preview"), 0o600); err != nil {
			t.Fatalf("write fixture %s: %v", p, err)
		}
	}

	// previews == nil 时不授予 token，且 ReleaseFilePreview 返回 false。
	imgNoStore, err := lib.PrepareFilePreview(files["image"])
	if err != nil {
		t.Fatalf("PrepareFilePreview (nil store) error: %v", err)
	}
	if imgNoStore.Kind != storage.ResourceKindImage || imgNoStore.Token != "" || imgNoStore.MediaURL != "" {
		t.Fatalf("expected image without token when previews == nil, got %+v", imgNoStore)
	}
	if lib.ReleaseFilePreview("any-token") {
		t.Fatal("expected ReleaseFilePreview to return false when previews == nil")
	}

	// 注入 store 后仅 image / video / audio 授予 token，text / other 不授予。
	store := &stubPendingPreviewStore{}
	lib.SetPendingPreviews(store)

	img, err := lib.PrepareFilePreview(files["image"])
	if err != nil {
		t.Fatalf("PrepareFilePreview image error: %v", err)
	}
	if img.Kind != storage.ResourceKindImage || img.Token == "" || img.MediaURL == "" {
		t.Fatalf("expected image with token & mediaURL, got %+v", img)
	}

	vid, err := lib.PrepareFilePreview(files["video"])
	if err != nil {
		t.Fatalf("PrepareFilePreview video error: %v", err)
	}
	if vid.Kind != storage.ResourceKindVideo || vid.Token == "" || vid.MediaURL == "" {
		t.Fatalf("expected video with token & mediaURL, got %+v", vid)
	}

	aud, err := lib.PrepareFilePreview(files["audio"])
	if err != nil {
		t.Fatalf("PrepareFilePreview audio error: %v", err)
	}
	if aud.Kind != storage.ResourceKindAudio || aud.Token == "" || aud.MediaURL == "" {
		t.Fatalf("expected audio with token & mediaURL, got %+v", aud)
	}

	// 白名单文档只授予封面路由，不暴露 pending 原文；文本类文档不授予 token。
	doc, err := lib.PrepareFilePreview(files["document"])
	if err != nil {
		t.Fatalf("PrepareFilePreview document error: %v", err)
	}
	if doc.Kind != storage.ResourceKindDocument || doc.Token == "" || doc.ThumbnailURL == "" || doc.MediaURL != "" {
		t.Fatalf("expected document with thumbnail only, got %+v", doc)
	}

	for _, key := range []string{"text", "other"} {
		res, err := lib.PrepareFilePreview(files[key])
		if err != nil {
			t.Fatalf("PrepareFilePreview %s error: %v", key, err)
		}
		if res.Token != "" || res.MediaURL != "" {
			t.Fatalf("expected %s without preview token, got %+v", key, res)
		}
	}

	if lib.ReleaseFilePreview("") {
		t.Fatal("expected empty token release to return false")
	}
	if !lib.ReleaseFilePreview(img.Token) {
		t.Fatal("expected first ReleaseFilePreview to return true")
	}
	if lib.ReleaseFilePreview(img.Token) {
		t.Fatal("expected duplicate ReleaseFilePreview to return false")
	}
}
