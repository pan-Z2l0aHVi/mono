package storage

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPR1PragmasAndIndexes(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "pr1.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	if db.MaxOpenConns() < 4 || db.MaxOpenConns() > 8 {
		t.Fatalf("expected MaxOpenConns in [4,8], got %d", db.MaxOpenConns())
	}

	var syncMode, tempStore, cacheSize int
	var journalLimit int64
	if err := db.SqlDB().QueryRow(`PRAGMA synchronous;`).Scan(&syncMode); err != nil {
		t.Fatalf("PRAGMA synchronous: %v", err)
	}
	if syncMode != 1 {
		t.Fatalf("expected synchronous=1 (NORMAL), got %d", syncMode)
	}
	if err := db.SqlDB().QueryRow(`PRAGMA temp_store;`).Scan(&tempStore); err != nil {
		t.Fatalf("PRAGMA temp_store: %v", err)
	}
	if tempStore != 2 {
		t.Fatalf("expected temp_store=2 (MEMORY), got %d", tempStore)
	}
	if err := db.SqlDB().QueryRow(`PRAGMA cache_size;`).Scan(&cacheSize); err != nil {
		t.Fatalf("PRAGMA cache_size: %v", err)
	}
	if cacheSize != -8192 {
		t.Fatalf("expected cache_size=-8192, got %d", cacheSize)
	}
	if err := db.SqlDB().QueryRow(`PRAGMA journal_size_limit;`).Scan(&journalLimit); err != nil {
		t.Fatalf("PRAGMA journal_size_limit: %v", err)
	}
	if journalLimit != 67108864 {
		t.Fatalf("expected journal_size_limit=67108864, got %d", journalLimit)
	}

	// Verify idx_taggings_resource_id is dropped and new 4 indexes exist.
	var droppedCount int
	if err := db.SqlDB().QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_taggings_resource_id'`).Scan(&droppedCount); err != nil {
		t.Fatalf("query dropped index: %v", err)
	}
	if droppedCount != 0 {
		t.Fatalf("expected idx_taggings_resource_id to be dropped")
	}

	for _, idxName := range []string{
		"idx_resources_created_at",
		"idx_resources_updated_at",
		"idx_sources_resource_pref_order",
		"idx_sources_type_available",
	} {
		var cnt int
		if err := db.SqlDB().QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name=?`, idxName).Scan(&cnt); err != nil {
			t.Fatalf("query index %s: %v", idxName, err)
		}
		if cnt != 1 {
			t.Fatalf("expected index %s to exist", idxName)
		}
	}

	// Verify EXPLAIN QUERY PLAN for taggings lookup by resource_id uses primary key prefix index (SEARCH, not SCAN).
	rows, err := db.SqlDB().Query(`EXPLAIN QUERY PLAN SELECT tag_id FROM taggings WHERE resource_id = 'res-1'`)
	if err != nil {
		t.Fatalf("EXPLAIN QUERY PLAN: %v", err)
	}
	defer rows.Close()
	var planLines []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
			t.Fatalf("scan plan: %v", err)
		}
		planLines = append(planLines, detail)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("EXPLAIN rows.Err: %v", err)
	}
	plan := strings.Join(planLines, " | ")
	if !strings.Contains(strings.ToUpper(plan), "SEARCH") || !strings.Contains(plan, "sqlite_autoindex_taggings_1") {
		t.Fatalf("expected taggings lookup to use PK prefix index, got plan: %s", plan)
	}
}

func TestPR1ChunkedQueriesAndDeleteExcept(t *testing.T) {
	prev := locationQueryBatch
	locationQueryBatch = 5
	defer func() { locationQueryBatch = prev }()

	db, err := Open(filepath.Join(t.TempDir(), "chunk.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	ctx := context.Background()
	resStore := ResourceStore{}
	srcStore := SourceStore{}
	tagStore := TagStore{}
	tgStore := TaggingStore{}
	fpStore := FingerprintStore{}
	mapStore := MapStore{}

	const n = 17
	resIDs := make([]string, n)
	srcIDs := make([]string, n)
	tagIDs := make([]string, n)

	err = db.WithTx(ctx, func(tx *sql.Tx) error {
		for i := 0; i < n; i++ {
			rid := fmt.Sprintf("r-%02d", i)
			sid := fmt.Sprintf("s-%02d", i)
			tid := fmt.Sprintf("t-%02d", i)
			resIDs[i] = rid
			srcIDs[i] = sid
			tagIDs[i] = tid
			if err := resStore.Insert(ctx, tx, ResourceModel{
				ID: rid, Title: rid, CreatedAt: 1000, UpdatedAt: 1000,
			}); err != nil {
				return err
			}
			if err := srcStore.Insert(ctx, tx, SourceModel{
				ID: sid, ResourceID: rid, Type: SourceTypeFile, Location: fmt.Sprintf("/tmp/f_%02d.txt", i),
				Available: true, IsPreferred: true, OrderIndex: 0, CreatedAt: 1000, UpdatedAt: 1000,
			}); err != nil {
				return err
			}
			if err := fpStore.Upsert(ctx, tx, sid, fmt.Sprintf("/tmp/f_%02d.txt", i), FingerprintState{Size: int64(100 + i)}); err != nil {
				return err
			}
			if err := tagStore.Insert(ctx, tx, TagModel{
				ID: tid, Name: fmt.Sprintf("tag-%02d", i), CreatedAt: 1000,
			}); err != nil {
				return err
			}
			// Attach all tags to r-00 so DeleteExcept >5 and TagEdgesForNodes >5 are exercised.
			if err := tgStore.Insert(ctx, tx, TaggingModel{ResourceID: "r-00", TagID: tid, CreatedAt: int64(i)}); err != nil {
				return err
			}
			// Attach t-00 to all resources with identical created_at to verify r.id DESC tie-breaker.
			if err := tgStore.Insert(ctx, tx, TaggingModel{ResourceID: rid, TagID: "t-00", CreatedAt: int64(i)}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("seed: %v", err)
	}

	gotRes, err := resStore.GetByIDs(ctx, db.SqlDB(), resIDs)
	if err != nil || len(gotRes) != n {
		t.Fatalf("GetByIDs: len=%d err=%v", len(gotRes), err)
	}
	gotSources, err := srcStore.ListByResources(ctx, db.SqlDB(), resIDs)
	if err != nil || len(gotSources) != n {
		t.Fatalf("ListByResources: len=%d err=%v", len(gotSources), err)
	}
	gotSrcByID, err := srcStore.GetByIDs(ctx, db.SqlDB(), srcIDs)
	if err != nil || len(gotSrcByID) != n {
		t.Fatalf("SourceStore.GetByIDs: len=%d err=%v", len(gotSrcByID), err)
	}
	gotTags, err := tagStore.TagsByResources(ctx, db.SqlDB(), resIDs)
	if err != nil || len(gotTags["r-00"]) != n {
		t.Fatalf("TagsByResources: len(r-00)=%d err=%v", len(gotTags["r-00"]), err)
	}
	gotSizes, err := fpStore.ListSizesBySourceIDs(ctx, db.SqlDB(), srcIDs)
	if err != nil || len(gotSizes) != n {
		t.Fatalf("ListSizesBySourceIDs: len=%d err=%v", len(gotSizes), err)
	}
	gotFPs, err := fpStore.GetBySourceIDs(ctx, db.SqlDB(), srcIDs)
	if err != nil || len(gotFPs) != n {
		t.Fatalf("GetBySourceIDs: len=%d err=%v", len(gotFPs), err)
	}

	// TagEdgesForNodes with 17 > 5/2 tags (exercises chunked path).
	edges, err := mapStore.TagEdgesForNodes(ctx, db.SqlDB(), tagIDs, 200)
	if err != nil {
		t.Fatalf("TagEdgesForNodes: %v", err)
	}
	expectedEdges := n * (n - 1) / 2
	if len(edges) != expectedEdges {
		t.Fatalf("expected %d edges, got %d", expectedEdges, len(edges))
	}

	// ResourceIDsByTagBounded tie-breaker must be r.id DESC when created_at is equal.
	boundedRes, err := mapStore.ResourceIDsByTagBounded(ctx, db.SqlDB(), "t-00", 5)
	if err != nil {
		t.Fatalf("ResourceIDsByTagBounded: %v", err)
	}
	if len(boundedRes) != 5 || boundedRes[0] != "r-16" || boundedRes[4] != "r-12" {
		t.Fatalf("expected r.id DESC order [r-16..r-12], got %v", boundedRes)
	}

	// DeleteExcept with keepIDs > locationQueryBatch (keep 7 tags out of 17).
	keepIDs := tagIDs[:7]
	if err := db.WithTx(ctx, func(tx *sql.Tx) error {
		return tgStore.DeleteExcept(ctx, tx, "r-00", keepIDs)
	}); err != nil {
		t.Fatalf("DeleteExcept > batch: %v", err)
	}
	afterTags, err := tagStore.TagsByResources(ctx, db.SqlDB(), []string{"r-00"})
	if err != nil || len(afterTags["r-00"]) != 7 {
		t.Fatalf("expected 7 tags remaining on r-00, got %d (err=%v)", len(afterTags["r-00"]), err)
	}

	// ListWithCountsFiltered min/max count.
	min2 := 2
	filtered, total, err := tagStore.ListWithCountsFiltered(ctx, db.SqlDB(), "", &min2, nil, 50, 0)
	if err != nil {
		t.Fatalf("ListWithCountsFiltered: %v", err)
	}
	if total != 1 || len(filtered) != 1 || filtered[0].Tag.ID != "t-00" || filtered[0].ResourceCount != n {
		t.Fatalf("expected only t-00 with count %d, got total=%d items=%+v", n, total, filtered)
	}
}

func TestWithReadTxConcurrentSnapshotDoesNotSerialize(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "concurrent_read_tx.db")
	db, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	errCh := make(chan error, 2)

	for i := 0; i < 2; i++ {
		go func() {
			errCh <- db.WithReadTx(ctx, func(tx *sql.Tx) error {
				var cnt int
				if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM resources`).Scan(&cnt); err != nil {
					return err
				}
				entered <- struct{}{}
				select {
				case <-release:
					return nil
				case <-ctx.Done():
					return ctx.Err()
				}
			})
		}()
	}

	for i := 0; i < 2; i++ {
		select {
		case <-entered:
		case <-ctx.Done():
			close(release)
			t.Fatalf("concurrent WithReadTx deadlocked/serialized (likely BEGIN IMMEDIATE on read-only tx)")
		}
	}
	close(release)
	for i := 0; i < 2; i++ {
		if err := <-errCh; err != nil {
			t.Fatalf("WithReadTx err: %v", err)
		}
	}
}

func TestTagStoreListWithCountsFilteredPrefixEscape(t *testing.T) {
	ctx := context.Background()
	db, err := Open(filepath.Join(t.TempDir(), "prefix.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer db.Close()

	now := time.Now().UnixMilli()
	if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO resources (id, title, note, created_at, updated_at) VALUES ('r-1', 'r-1', '', ?, ?)`, now, now); err != nil {
		t.Fatalf("insert resource: %v", err)
	}
	for i, name := range []string{"100%_real", "100x_fake", "foo_bar", "foo-bar"} {
		tid := fmt.Sprintf("t-%d", i)
		if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)`, tid, name, now); err != nil {
			t.Fatalf("insert tag %s: %v", name, err)
		}
		if _, err := db.SqlDB().ExecContext(ctx, `INSERT INTO taggings (resource_id, tag_id, created_at) VALUES ('r-1', ?, ?)`, tid, now); err != nil {
			t.Fatalf("insert tagging %s: %v", name, err)
		}
	}

	tagStore := TagStore{}
	items, total, err := tagStore.ListWithCountsFiltered(ctx, db.SqlDB(), `100\%\_%`, nil, nil, 50, 0)
	if err != nil {
		t.Fatalf("ListWithCountsFiltered escaped prefix: %v", err)
	}
	if total != 1 || len(items) != 1 || items[0].Tag.Name != "100%_real" {
		t.Fatalf("expected only 100%%_real, got total=%d items=%+v", total, items)
	}

	items2, total2, err := tagStore.ListWithCountsFiltered(ctx, db.SqlDB(), `foo\_%`, nil, nil, 50, 0)
	if err != nil {
		t.Fatalf("ListWithCountsFiltered underscore prefix: %v", err)
	}
	if total2 != 1 || len(items2) != 1 || items2[0].Tag.Name != "foo_bar" {
		t.Fatalf("expected only foo_bar, got total=%d items=%+v", total2, items2)
	}
}
