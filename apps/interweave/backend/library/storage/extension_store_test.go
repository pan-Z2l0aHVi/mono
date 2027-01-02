package storage_test

import (
	"context"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func seedResourceAndSource(t *testing.T, ctx context.Context, db *storage.DB, resID, title, srcID, loc string, ts int64) {
	t.Helper()
	if err := (storage.ResourceStore{}).Insert(ctx, db.SqlDB(), storage.ResourceModel{
		ID: resID, Title: title, CreatedAt: ts, UpdatedAt: ts,
	}); err != nil {
		t.Fatalf("insert resource %s: %v", resID, err)
	}
	if err := (storage.SourceStore{}).Insert(ctx, db.SqlDB(), storage.SourceModel{
		ID: srcID, ResourceID: resID, Type: storage.SourceTypeURL,
		Location: loc, Available: true, IsPreferred: true, OrderIndex: 0,
		CreatedAt: ts, UpdatedAt: ts,
	}); err != nil {
		t.Fatalf("insert source %s: %v", srcID, err)
	}
}

func TestOpenMigratesLegacyProtectedTagsSchema(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "legacy-protected-tags.db")

	db1, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("open initial db: %v", err)
	}
	if err := (storage.TagStore{}).Insert(ctx, db1.SqlDB(), storage.TagModel{
		ID: "t-rss", Name: "rss-tag", CreatedAt: 1,
	}); err != nil {
		db1.Close()
		t.Fatalf("insert rss tag: %v", err)
	}
	if _, err := db1.SqlDB().ExecContext(ctx, `
		DROP INDEX IF EXISTS idx_protected_tags_owner;
		DROP TABLE protected_tags;
		CREATE TABLE protected_tags (
			tag_id TEXT PRIMARY KEY REFERENCES tags(id) ON DELETE CASCADE,
			owner_kind TEXT NOT NULL CHECK(owner_kind IN ('rss_feed')),
			owner_id TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE INDEX idx_protected_tags_owner ON protected_tags(owner_kind, owner_id);
		INSERT INTO protected_tags (tag_id, owner_kind, owner_id, created_at)
		VALUES ('t-rss', 'rss_feed', 'feed-1', 100);
	`); err != nil {
		db1.Close()
		t.Fatalf("seed legacy protected_tags: %v", err)
	}
	db1.Close()

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("reopen db after protected_tags migration: %v", err)
	}
	defer db2.Close()

	// 验证旧行完整保留且 owner_scope 默认为 ''
	got, ok, err := (storage.TagStore{}).GetProtection(ctx, db2.SqlDB(), "t-rss")
	if err != nil {
		t.Fatalf("get migrated protection: %v", err)
	}
	if !ok {
		t.Fatal("expected migrated rss protection row to exist")
	}
	if got.OwnerKind != "rss_feed" || got.OwnerID != "feed-1" || got.OwnerScope != "" || got.CreatedAt != 100 {
		t.Fatalf("unexpected migrated protection row: %+v", got)
	}

	// 验证新 CHECK 允许 extension 和 system
	for _, tc := range []struct {
		id, name, kind, owner, scope string
	}{
		{"t-ext", "ext-tag", "extension", "ext-a", "scope-1"},
		{"t-sys", "sys-tag", "system", "core", ""},
	} {
		if err := (storage.TagStore{}).Insert(ctx, db2.SqlDB(), storage.TagModel{
			ID: tc.id, Name: tc.name, CreatedAt: 200,
		}); err != nil {
			t.Fatalf("insert tag %s: %v", tc.id, err)
		}
		if err := (storage.TagStore{}).Protect(ctx, db2.SqlDB(), storage.ProtectedTagModel{
			TagID: tc.id, OwnerKind: tc.kind, OwnerID: tc.owner, OwnerScope: tc.scope, CreatedAt: 200,
		}); err != nil {
			t.Fatalf("protect tag %s (%s): %v", tc.id, tc.kind, err)
		}
	}

	// 验证 idx_protected_tags_owner 包含三列 (owner_kind, owner_id, owner_scope)
	rows, err := db2.SqlDB().QueryContext(ctx, `PRAGMA index_info('idx_protected_tags_owner')`)
	if err != nil {
		t.Fatalf("pragma index_info: %v", err)
	}
	defer rows.Close()
	var cols []string
	for rows.Next() {
		var seqNumber, cid int
		var name string
		if err := rows.Scan(&seqNumber, &cid, &name); err != nil {
			t.Fatalf("scan index_info: %v", err)
		}
		cols = append(cols, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("index_info rows err: %v", err)
	}
	wantCols := []string{"owner_kind", "owner_id", "owner_scope"}
	if !reflect.DeepEqual(cols, wantCols) {
		t.Fatalf("idx_protected_tags_owner columns = %v, want %v", cols, wantCols)
	}
}

func TestProtectedTagsScopeOperations(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	ts := storage.TagStore{}

	for _, id := range []string{"t1", "t2", "t3"} {
		if err := ts.Insert(ctx, db.SqlDB(), storage.TagModel{ID: id, Name: "tag-" + id, CreatedAt: 1}); err != nil {
			t.Fatalf("insert tag %s: %v", id, err)
		}
	}
	// t1: ext-a / scope-1, t2: ext-a / scope-2, t3: ext-b / scope-1
	if err := ts.Protect(ctx, db.SqlDB(), storage.ProtectedTagModel{TagID: "t1", OwnerKind: "extension", OwnerID: "ext-a", OwnerScope: "scope-1", CreatedAt: 10}); err != nil {
		t.Fatalf("protect t1: %v", err)
	}
	if err := ts.Protect(ctx, db.SqlDB(), storage.ProtectedTagModel{TagID: "t2", OwnerKind: "extension", OwnerID: "ext-a", OwnerScope: "scope-2", CreatedAt: 20}); err != nil {
		t.Fatalf("protect t2: %v", err)
	}
	if err := ts.Protect(ctx, db.SqlDB(), storage.ProtectedTagModel{TagID: "t3", OwnerKind: "extension", OwnerID: "ext-b", OwnerScope: "scope-1", CreatedAt: 30}); err != nil {
		t.Fatalf("protect t3: %v", err)
	}

	if _, ok, err := ts.GetProtection(ctx, db.SqlDB(), "nonexistent"); err != nil || ok {
		t.Fatalf("expected nonexistent protection to return (zero, false, nil), got ok=%v err=%v", ok, err)
	}

	listed, err := ts.ListProtectedByOwner(ctx, db.SqlDB(), "extension", "ext-a")
	if err != nil {
		t.Fatalf("list protected by owner: %v", err)
	}
	if len(listed) != 2 || listed[0].TagID != "t1" || listed[1].TagID != "t2" {
		t.Fatalf("unexpected listed protected tags: %+v", listed)
	}

	// 按 scope 解锁只移除 t1
	if err := ts.UnprotectByOwnerScope(ctx, db.SqlDB(), "extension", "ext-a", "scope-1"); err != nil {
		t.Fatalf("unprotect by scope: %v", err)
	}
	if _, ok, _ := ts.GetProtection(ctx, db.SqlDB(), "t1"); ok {
		t.Fatal("expected t1 to be unprotected")
	}
	if _, ok, _ := ts.GetProtection(ctx, db.SqlDB(), "t2"); !ok {
		t.Fatal("expected t2 to remain protected")
	}

	// 按 owner 全量解锁移除 ext-a 剩余的 t2，不影响 ext-b 的 t3
	if err := ts.UnprotectByOwner(ctx, db.SqlDB(), "extension", "ext-a"); err != nil {
		t.Fatalf("unprotect by owner: %v", err)
	}
	if _, ok, _ := ts.GetProtection(ctx, db.SqlDB(), "t2"); ok {
		t.Fatal("expected t2 to be unprotected after UnprotectByOwner")
	}
	if _, ok, _ := ts.GetProtection(ctx, db.SqlDB(), "t3"); !ok {
		t.Fatal("expected t3 (other owner) to remain protected")
	}
}

func TestExtensionStoreCRUD(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	es := storage.ExtensionStore{}

	seedResourceAndSource(t, ctx, db, "r1", "Res 1", "s1", "https://example.com/1", 100)
	if err := (storage.SourceStore{}).Insert(ctx, db.SqlDB(), storage.SourceModel{
		ID: "s2", ResourceID: "r1", Type: storage.SourceTypeURL,
		Location: "https://example.com/1-mirror", Available: true, IsPreferred: false, OrderIndex: 1,
		CreatedAt: 101, UpdatedAt: 101,
	}); err != nil {
		t.Fatalf("insert s2: %v", err)
	}

	// InsertOriginOrIgnore 幂等且不覆盖
	if err := es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{
		ResourceID: "r1", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 100,
	}); err != nil {
		t.Fatalf("insert origin: %v", err)
	}
	if err := es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{
		ResourceID: "r1", ExtensionID: "ext-other", UserEdited: true, CreatedAt: 999,
	}); err != nil {
		t.Fatalf("insert duplicate origin: %v", err)
	}

	origin, ok, err := es.GetOrigin(ctx, db.SqlDB(), "r1")
	if err != nil || !ok {
		t.Fatalf("get origin: ok=%v err=%v", ok, err)
	}
	if origin.ExtensionID != "ext-1" || origin.UserEdited || origin.CreatedAt != 100 {
		t.Fatalf("unexpected origin: %+v", origin)
	}

	if _, ok, err := es.GetOrigin(ctx, db.SqlDB(), "missing"); err != nil || ok {
		t.Fatalf("expected missing origin to return false, got ok=%v err=%v", ok, err)
	}

	if err := es.MarkUserEditedIfExtension(ctx, db.SqlDB(), "r1"); err != nil {
		t.Fatalf("mark user edited: %v", err)
	}
	origin, ok, err = es.GetOrigin(ctx, db.SqlDB(), "r1")
	if err != nil || !ok || !origin.UserEdited {
		t.Fatalf("expected user_edited=true, got %+v ok=%v err=%v", origin, ok, err)
	}
	// 对非扩展资源调用 MarkUserEditedIfExtension 不报错
	if err := es.MarkUserEditedIfExtension(ctx, db.SqlDB(), "missing"); err != nil {
		t.Fatalf("mark user edited on missing resource: %v", err)
	}

	// Scope CRUD
	for _, sc := range []storage.ExtensionResourceScopeModel{
		{ExtensionID: "ext-1", ScopeID: "sc-a", SourceID: "s1", ResourceID: "r1", CreatedAt: 10},
		{ExtensionID: "ext-1", ScopeID: "sc-a", SourceID: "s1", ResourceID: "r1", CreatedAt: 99}, // duplicate ignored
		{ExtensionID: "ext-1", ScopeID: "sc-a", SourceID: "s2", ResourceID: "r1", CreatedAt: 20},
		{ExtensionID: "ext-1", ScopeID: "sc-b", SourceID: "s1", ResourceID: "r1", CreatedAt: 30},
	} {
		if err := es.InsertScopeOrIgnore(ctx, db.SqlDB(), sc); err != nil {
			t.Fatalf("insert scope %+v: %v", sc, err)
		}
	}

	bySrc, err := es.ListScopesBySource(ctx, db.SqlDB(), "s1")
	if err != nil {
		t.Fatalf("list scopes by source: %v", err)
	}
	if len(bySrc) != 2 || bySrc[0].ScopeID != "sc-a" || bySrc[1].ScopeID != "sc-b" {
		t.Fatalf("unexpected scopes by source: %+v", bySrc)
	}

	byRes, err := es.ListScopesByResource(ctx, db.SqlDB(), "r1")
	if err != nil {
		t.Fatalf("list scopes by resource: %v", err)
	}
	if len(byRes) != 3 {
		t.Fatalf("expected 3 scopes for r1, got %d: %+v", len(byRes), byRes)
	}

	if err := es.DeleteScopesBySource(ctx, db.SqlDB(), "s2"); err != nil {
		t.Fatalf("delete scopes by source: %v", err)
	}
	byRes, err = es.ListScopesByResource(ctx, db.SqlDB(), "r1")
	if err != nil || len(byRes) != 2 {
		t.Fatalf("expected 2 scopes after deleting s2, got %d err=%v", len(byRes), err)
	}

	if err := es.DeleteScopesByExtensionScope(ctx, db.SqlDB(), "ext-1", "sc-a"); err != nil {
		t.Fatalf("delete scopes by extension scope: %v", err)
	}
	byRes, err = es.ListScopesByResource(ctx, db.SqlDB(), "r1")
	if err != nil || len(byRes) != 1 || byRes[0].ScopeID != "sc-b" {
		t.Fatalf("expected only sc-b remaining, got %+v err=%v", byRes, err)
	}
}

func TestListUneditedDeletableByScope(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	es := storage.ExtensionStore{}

	// 准备 RSS feed 供 rss_resource_meta 外键使用
	if err := (storage.TagStore{}).Insert(ctx, db.SqlDB(), storage.TagModel{ID: "t-feed", Name: "feed", CreatedAt: 1}); err != nil {
		t.Fatalf("insert feed tag: %v", err)
	}
	if err := (storage.RSSStore{}).InsertFeed(ctx, db.SqlDB(), storage.RSSFeedModel{
		ID: "feed-1", FeedURL: "https://example.com/rss", Title: "Feed", TagID: "t-feed",
		Enabled: true, Status: storage.RSSFeedStatusActive, PollIntervalSec: 1800, InitialLimit: 50,
		CreatedAt: 1, UpdatedAt: 1,
	}); err != nil {
		t.Fatalf("insert rss feed: %v", err)
	}

	// r-del: 独占、未编辑、同 scope 下双 source（验证 DISTINCT 去重）
	seedResourceAndSource(t, ctx, db, "r-del", "Deletable", "s-del-1", "https://example.com/del-1", 1)
	if err := (storage.SourceStore{}).Insert(ctx, db.SqlDB(), storage.SourceModel{
		ID: "s-del-2", ResourceID: "r-del", Type: storage.SourceTypeURL,
		Location: "https://example.com/del-2", Available: true, IsPreferred: false, OrderIndex: 1,
		CreatedAt: 2, UpdatedAt: 2,
	}); err != nil {
		t.Fatalf("insert s-del-2: %v", err)
	}
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-del", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-del-1", ResourceID: "r-del", CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-del-2", ResourceID: "r-del", CreatedAt: 2})

	// r-edited: 已编辑
	seedResourceAndSource(t, ctx, db, "r-edited", "Edited", "s-edited", "https://example.com/edited", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-edited", ExtensionID: "ext-1", UserEdited: true, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-edited", ResourceID: "r-edited", CreatedAt: 1})

	// r-sync: 被 sync_resource_meta 拥有
	seedResourceAndSource(t, ctx, db, "r-sync", "Sync", "s-sync", "https://example.com/sync", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-sync", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-sync", ResourceID: "r-sync", CreatedAt: 1})
	if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO sync_resource_meta (resource_id, title_edited) VALUES ('r-sync', 0)`); err != nil {
		t.Fatalf("insert sync_resource_meta: %v", err)
	}

	// r-rss: 被 rss_resource_meta 拥有
	seedResourceAndSource(t, ctx, db, "r-rss", "RSS", "s-rss", "https://example.com/rss-item", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-rss", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-rss", ResourceID: "r-rss", CreatedAt: 1})
	if err := (storage.RSSStore{}).InsertResourceMetaOrIgnore(ctx, db.SqlDB(), storage.RSSResourceMetaModel{ResourceID: "r-rss", FeedID: "feed-1", UserEdited: false}); err != nil {
		t.Fatalf("insert rss_resource_meta: %v", err)
	}

	// r-shared-scope: 被同扩展的另一个 scope 引用
	seedResourceAndSource(t, ctx, db, "r-shared-scope", "Shared Scope", "s-shared-scope", "https://example.com/shared-scope", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-shared-scope", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-shared-scope", ResourceID: "r-shared-scope", CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-2", SourceID: "s-shared-scope", ResourceID: "r-shared-scope", CreatedAt: 2})

	// r-shared-ext: 被另一个扩展的 scope 引用
	seedResourceAndSource(t, ctx, db, "r-shared-ext", "Shared Ext", "s-shared-ext", "https://example.com/shared-ext", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-shared-ext", ExtensionID: "ext-1", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-shared-ext", ResourceID: "r-shared-ext", CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-2", ScopeID: "sc-1", SourceID: "s-shared-ext", ResourceID: "r-shared-ext", CreatedAt: 2})

	// r-other-origin: scope 挂在 ext-1/sc-1，但 origin 属于 ext-2
	seedResourceAndSource(t, ctx, db, "r-other-origin", "Other Origin", "s-other-origin", "https://example.com/other-origin", 1)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-other-origin", ExtensionID: "ext-2", UserEdited: false, CreatedAt: 1})
	_ = es.InsertScopeOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceScopeModel{ExtensionID: "ext-1", ScopeID: "sc-1", SourceID: "s-other-origin", ResourceID: "r-other-origin", CreatedAt: 1})

	deletable, err := es.ListUneditedDeletableByScope(ctx, db.SqlDB(), "ext-1", "sc-1")
	if err != nil {
		t.Fatalf("list unedited deletable: %v", err)
	}
	want := []string{"r-del"}
	if !reflect.DeepEqual(deletable, want) {
		t.Fatalf("deletable = %v, want %v", deletable, want)
	}
}

func TestSearchByExtensionOriginAndExtensionID(t *testing.T) {
	ctx := context.Background()
	db := openTestDB(t)
	rs := storage.ResourceStore{}
	es := storage.ExtensionStore{}

	seedResourceAndSource(t, ctx, db, "r-manual", "Manual", "s-manual", "https://example.com/manual", 1)

	seedResourceAndSource(t, ctx, db, "r-ext-a", "Ext A", "s-ext-a", "https://example.com/ext-a", 2)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-ext-a", ExtensionID: "ext-a", CreatedAt: 2})

	seedResourceAndSource(t, ctx, db, "r-ext-b", "Ext B", "s-ext-b", "https://example.com/ext-b", 3)
	_ = es.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{ResourceID: "r-ext-b", ExtensionID: "ext-b", CreatedAt: 3})

	// ResourceStore.Get 派生 IngestionOrigin 正确
	gotExt, err := rs.Get(ctx, db.SqlDB(), "r-ext-a")
	if err != nil {
		t.Fatalf("get r-ext-a: %v", err)
	}
	if gotExt.IngestionOrigin != storage.IngestionOriginExtension || !gotExt.Manual {
		t.Fatalf("unexpected r-ext-a model: origin=%s manual=%v", gotExt.IngestionOrigin, gotExt.Manual)
	}

	gotManual, err := rs.Get(ctx, db.SqlDB(), "r-manual")
	if err != nil {
		t.Fatalf("get r-manual: %v", err)
	}
	if gotManual.IngestionOrigin != storage.IngestionOriginManual {
		t.Fatalf("unexpected r-manual origin: %s", gotManual.IngestionOrigin)
	}

	// 按 IngestionOriginExtension 过滤
	items, total, err := rs.Search(ctx, db.SqlDB(), storage.ResourceSearchFilter{
		IngestionOrigin: storage.IngestionOriginExtension,
		SortColumn:      "created_at",
		SortDesc:        false,
		Limit:           20,
	})
	if err != nil || total != 2 || len(items) != 2 || items[0].ID != "r-ext-a" || items[1].ID != "r-ext-b" {
		t.Fatalf("search extension origin: total=%d items=%+v err=%v", total, items, err)
	}

	// 按 IngestionOriginManual 过滤不应包含 extension 资源
	items, total, err = rs.Search(ctx, db.SqlDB(), storage.ResourceSearchFilter{
		IngestionOrigin: storage.IngestionOriginManual,
		Limit:           20,
	})
	if err != nil || total != 1 || len(items) != 1 || items[0].ID != "r-manual" {
		t.Fatalf("search manual origin: total=%d items=%+v err=%v", total, items, err)
	}

	// 全选所有 origins 时 ExtensionID 仍必须独立生效
	items, total, err = rs.Search(ctx, db.SqlDB(), storage.ResourceSearchFilter{
		IngestionOrigins: []storage.IngestionOrigin{
			storage.IngestionOriginManual,
			storage.IngestionOriginSyncFolder,
			storage.IngestionOriginRSS,
			storage.IngestionOriginExtension,
		},
		ExtensionID: "ext-b",
		Limit:       20,
	})
	if err != nil || total != 1 || len(items) != 1 || items[0].ID != "r-ext-b" {
		t.Fatalf("search all origins + extension_id=ext-b: total=%d items=%+v err=%v", total, items, err)
	}
}
