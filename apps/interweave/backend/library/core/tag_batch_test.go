package core_test

import (
	"context"
	"database/sql"
	"slices"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func assertTagExistsInDB(t *testing.T, db interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, name string, wantExists bool) {
	t.Helper()
	ctx := context.Background()
	var tagCount, colorCount int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM tags WHERE name = ?`, name).Scan(&tagCount); err != nil {
		t.Fatalf("query tags(%q): %v", name, err)
	}
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM tag_colors WHERE name = ?`, name).Scan(&colorCount); err != nil {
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

func tagNamesOf(view core.ResourceView) []string {
	out := make([]string, 0, len(view.Tags))
	for _, t := range view.Tags {
		out = append(out, t.Name)
	}
	return out
}

func TestBatchAddTagsToResources(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	var events []core.LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(evt core.LibraryChangeEvent) {
		events = append(events, evt)
	})

	r1, err := addFileResource(ctx, lib, tempFile(t, "batch-add-1-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r1: %v", err)
	}
	r2, err := addFileResource(ctx, lib, tempFile(t, "batch-add-2-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r2: %v", err)
	}
	r3, err := addFileResource(ctx, lib, tempFile(t, "batch-add-3-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r3: %v", err)
	}

	// Mark r1 already having "Alpha"; mark r3 unavailable.
	if _, err := lib.AddTagToResource(ctx, r1.Resource.ID, "Alpha"); err != nil {
		t.Fatalf("AddTagToResource: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `UPDATE sources SET available = 0 WHERE resource_id = ?`, r3.Resource.ID); err != nil {
		t.Fatalf("mark r3 unavailable: %v", err)
	}
	events = nil

	// Batch add "Alpha", "Beta" across r1, r2, r3 (unavailable), and a missing ID.
	res, err := lib.BatchAddTagsToResources(
		ctx,
		[]string{r1.Resource.ID, r2.Resource.ID, r1.Resource.ID, r3.Resource.ID, "missing-id"},
		[]string{" Alpha ", "Beta", "Beta"},
	)
	if err != nil {
		t.Fatalf("BatchAddTagsToResources failed: %v", err)
	}

	if len(res.FailedResources) != 1 || res.FailedResources[0].ResourceID != "missing-id" {
		t.Fatalf("FailedResources = %+v, want [missing-id]", res.FailedResources)
	}
	if !slices.Equal(res.SkippedUnavailableIDs, []string{r3.Resource.ID}) {
		t.Fatalf("SkippedUnavailableIDs = %+v, want [%s]", res.SkippedUnavailableIDs, r3.Resource.ID)
	}
	if len(res.UpdatedResources) != 2 {
		t.Fatalf("UpdatedResources len = %d, want 2", len(res.UpdatedResources))
	}
	if !slices.Equal(tagNamesOf(res.UpdatedResources[0]), []string{"Alpha", "Beta"}) {
		t.Fatalf("r1 tags = %v, want [Alpha Beta]", tagNamesOf(res.UpdatedResources[0]))
	}
	if !slices.Equal(tagNamesOf(res.UpdatedResources[1]), []string{"Alpha", "Beta"}) {
		t.Fatalf("r2 tags = %v, want [Alpha Beta]", tagNamesOf(res.UpdatedResources[1]))
	}
	if len(events) != 1 || events[0].Scope != core.LibraryChangeScopeTags || len(events[0].ResourceIDs) != 2 {
		t.Fatalf("events = %+v, want 1 tags event with 2 resources", events)
	}

	// Re-adding identical tags should be a full idempotent no-op (0 touched, 0 events).
	events = nil
	resNoop, err := lib.BatchAddTagsToResources(ctx, []string{r1.Resource.ID, r2.Resource.ID}, []string{"Alpha", "Beta"})
	if err != nil {
		t.Fatalf("idempotent BatchAddTagsToResources failed: %v", err)
	}
	if len(resNoop.UpdatedResources) != 0 {
		t.Fatalf("idempotent UpdatedResources = %d, want 0", len(resNoop.UpdatedResources))
	}
	if len(events) != 0 {
		t.Fatalf("idempotent events = %d, want 0", len(events))
	}

	// Invalid blank tag name rejects cleanly.
	if _, err := lib.BatchAddTagsToResources(ctx, []string{r1.Resource.ID}, []string{"   "}); err == nil {
		t.Fatal("expected error for blank tag name, got nil")
	}
}

func TestBatchRemoveTagsFromResources(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	var events []core.LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(evt core.LibraryChangeEvent) {
		events = append(events, evt)
	})

	feed, err := lib.CreateRSSFeed(ctx, "https://example.com/rss.xml", "Daily", "https://example.com", "ProtectedRSS", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed: %v", err)
	}

	r1, err := addFileResource(ctx, lib, tempFile(t, "batch-rem-1-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r1: %v", err)
	}
	r2, err := addFileResource(ctx, lib, tempFile(t, "batch-rem-2-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r2: %v", err)
	}
	r3, err := addFileResource(ctx, lib, tempFile(t, "batch-rem-3-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource r3: %v", err)
	}

	// r1 has ProtectedRSS, Common, OnlyR1; r2 has Common; r3 has Common but is unavailable.
	if _, err := lib.BatchAddTagsToResources(ctx, []string{r1.Resource.ID}, []string{feed.TagName, "Common", "OnlyR1"}); err != nil {
		t.Fatalf("seed r1 tags: %v", err)
	}
	if _, err := lib.BatchAddTagsToResources(ctx, []string{r2.Resource.ID, r3.Resource.ID}, []string{"Common"}); err != nil {
		t.Fatalf("seed r2/r3 tags: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `UPDATE sources SET available = 0 WHERE resource_id = ?`, r3.Resource.ID); err != nil {
		t.Fatalf("mark r3 unavailable: %v", err)
	}
	events = nil

	// Remove ProtectedRSS (protected), OnlyR1 (only on r1 -> tests ErrTaggingNotFound on r2 + PruneOrphans),
	// Common (on r1, r2, r3), and NonExistentTag (idempotent skip).
	res, err := lib.BatchRemoveTagsFromResources(
		ctx,
		[]string{r1.Resource.ID, r2.Resource.ID, r3.Resource.ID, "missing-id"},
		[]string{feed.TagName, "OnlyR1", "Common", "NonExistentTag"},
	)
	if err != nil {
		t.Fatalf("BatchRemoveTagsFromResources failed: %v", err)
	}

	if len(res.FailedResources) != 1 || res.FailedResources[0].ResourceID != "missing-id" {
		t.Fatalf("FailedResources = %+v, want [missing-id]", res.FailedResources)
	}
	if !slices.Equal(res.SkippedUnavailableIDs, []string{r3.Resource.ID}) {
		t.Fatalf("SkippedUnavailableIDs = %+v, want [%s]", res.SkippedUnavailableIDs, r3.Resource.ID)
	}
	if !slices.Equal(res.SkippedProtectedTags, []string{feed.TagName}) {
		t.Fatalf("SkippedProtectedTags = %+v, want [%s]", res.SkippedProtectedTags, feed.TagName)
	}
	if len(res.UpdatedResources) != 2 {
		t.Fatalf("UpdatedResources len = %d, want 2", len(res.UpdatedResources))
	}
	if !slices.Equal(tagNamesOf(res.UpdatedResources[0]), []string{feed.TagName}) {
		t.Fatalf("r1 remaining tags = %v, want [%s]", tagNamesOf(res.UpdatedResources[0]), feed.TagName)
	}
	if len(res.UpdatedResources[1].Tags) != 0 {
		t.Fatalf("r2 remaining tags = %v, want []", tagNamesOf(res.UpdatedResources[1]))
	}
	if len(events) != 1 || events[0].Scope != core.LibraryChangeScopeTags || len(events[0].ResourceIDs) != 2 {
		t.Fatalf("events = %+v, want 1 tags event with 2 resources", events)
	}

	// OnlyR1 must be pruned as an orphan; Common still attached to unavailable r3; ProtectedRSS preserved.
	assertTagExistsInDB(t, db.SqlDB(), "OnlyR1", false)
	assertTagExistsInDB(t, db.SqlDB(), "Common", true)
	assertTagExistsInDB(t, db.SqlDB(), feed.TagName, true)
}
