package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestUpdateResource_AtomicThreeStateAndTags(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	filePath := filepath.Join(t.TempDir(), "sample.txt")
	if err := os.WriteFile(filePath, []byte("hello"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}

	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	created, err := lib.CreateResourceStrict(ctx, CreateResourceStrictInput{
		Kind:         storage.SourceTypeFile,
		Location:     filePath,
		InitialTitle: "Initial",
		Note:         "initial note",
		Tags:         []string{"alpha", "beta"},
		Origin:       MutationOriginMCP,
	})
	if err != nil {
		t.Fatalf("CreateResourceStrict: %v", err)
	}
	if created.Resource.Note != "initial note" {
		t.Fatalf("expected initial note, got %q", created.Resource.Note)
	}
	if len(events) != 1 || events[0].Origin != MutationOriginMCP {
		t.Fatalf("expected 1 mcp event, got %+v", events)
	}

	// Duplicate location must return *LocationConflictError
	_, err = lib.CreateResourceStrict(ctx, CreateResourceStrictInput{
		Kind:     storage.SourceTypeFile,
		Location: filePath,
		Origin:   MutationOriginMCP,
	})
	var conflictErr *LocationConflictError
	if !errors.As(err, &conflictErr) || conflictErr.ExistingResourceID != created.Resource.ID {
		t.Fatalf("expected LocationConflictError(%s), got %v", created.Resource.ID, err)
	}

	// Empty title rejected, DB unchanged, no extra event
	empty := "   "
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Title:  &empty,
		Origin: MutationOriginMCP,
	})
	if !errors.Is(err, ErrResourceTitleEmpty) {
		t.Fatalf("expected ErrResourceTitleEmpty, got %v", err)
	}

	// Mutually exclusive tags vs addTags rejected
	full := []string{"gamma"}
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Tags:    &full,
		AddTags: []string{"delta"},
		Origin:  MutationOriginMCP,
	})
	if !errors.Is(err, ErrConflictingTagParams) {
		t.Fatalf("expected ErrConflictingTagParams, got %v", err)
	}

	// Overlapping addTags & removeTags rejected
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		AddTags:    []string{"delta"},
		RemoveTags: []string{" delta "},
		Origin:     MutationOriginMCP,
	})
	if !errors.Is(err, ErrConflictingTagParams) {
		t.Fatalf("expected ErrConflictingTagParams for overlap, got %v", err)
	}

	// Update title only: note and tags must stay intact
	nextTitle := "Renamed"
	updated, err := lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Title:  &nextTitle,
		Origin: MutationOriginMCP,
	})
	if err != nil {
		t.Fatalf("UpdateResource title only: %v", err)
	}
	if updated.Resource.Title != "Renamed" || updated.Resource.Note != "initial note" || len(updated.Tags) != 2 {
		t.Fatalf("unexpected resource after title-only update: %+v", updated)
	}

	// Clear note explicitly + incremental addTags/removeTags (non-existent removeTag ignored idempotently)
	emptyNote := ""
	updated, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Note:       &emptyNote,
		AddTags:    []string{"gamma"},
		RemoveTags: []string{"alpha", "nonexistent"},
		Origin:     MutationOriginMCP,
	})
	if err != nil {
		t.Fatalf("UpdateResource note+inc tags: %v", err)
	}
	if updated.Resource.Note != "" {
		t.Fatalf("expected cleared note, got %q", updated.Resource.Note)
	}
	tagNames := make(map[string]bool)
	for _, tg := range updated.Tags {
		tagNames[tg.Name] = true
	}
	if tagNames["alpha"] || !tagNames["beta"] || !tagNames["gamma"] {
		t.Fatalf("unexpected tags after incremental update: %+v", tagNames)
	}
}

func TestBatchCreateResourcesMCP_EarlyStopAndCoalescedEvent(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	dir := t.TempDir()
	for i := range 5 {
		p := filepath.Join(dir, "file-"+string(rune('a'+i))+".txt")
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	// Limit = 3 should fail-fast with LimitExceeded=true and ExpandedCount=4 (limit+1)
	over, err := lib.BatchCreateResourcesMCP(ctx, []BatchCreateItemInput{
		{Kind: storage.SourceTypeFile, Location: dir},
	}, 3, MutationOriginMCP)
	if err != nil {
		t.Fatalf("BatchCreateResourcesMCP over limit: %v", err)
	}
	if !over.LimitExceeded || over.ExpandedCount != 4 {
		t.Fatalf("expected LimitExceeded=true, ExpandedCount=4, got %+v", over)
	}

	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	// Run with limit 10 + a duplicate + an SSRF-blocked URL
	res, err := lib.BatchCreateResourcesMCP(ctx, []BatchCreateItemInput{
		{Kind: storage.SourceTypeFile, Location: dir},
		{Kind: storage.SourceTypeFile, Location: filepath.Join(dir, "file-a.txt")},
		{Kind: storage.SourceTypeURL, Location: "http://127.0.0.1:9999/secret"},
	}, 10, MutationOriginMCP)
	if err != nil {
		t.Fatalf("BatchCreateResourcesMCP: %v", err)
	}
	if len(res.Created) != 5 {
		t.Fatalf("expected 5 created, got %d", len(res.Created))
	}
	if len(res.Skipped) != 1 || res.Skipped[0].ExistingResourceID == "" {
		t.Fatalf("expected 1 skipped with existingResourceId, got %+v", res.Skipped)
	}
	if len(res.Failed) != 1 || res.Failed[0].Code != "constraint_violation" {
		t.Fatalf("expected 1 SSRF constraint_violation failure, got %+v", res.Failed)
	}
	if len(events) != 1 || len(events[0].ResourceIDs) != 5 {
		t.Fatalf("expected exactly 1 coalesced library:changed event with 5 ids, got %+v", events)
	}
}

func TestRefreshSourceChecked_SSRFBlocked(t *testing.T) {
	lib := newTestLibrary(t)
	lib.ingest.fetcher = remote.NewFetcher()
	ctx := context.Background()

	// Create a loopback URL resource via GUI path (bypassing MCP SSRF check) to simulate existing loopback entry.
	created, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: "http://127.0.0.1:18080/internal",
	})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}

	_, err = lib.RefreshSourceChecked(ctx, created.Sources[0].ID, MutationOriginMCP)
	if !errors.Is(err, remote.ErrSSRFBlocked) {
		t.Fatalf("expected remote.ErrSSRFBlocked, got %v", err)
	}
}

func TestSyncFolder_BlocksInternalProtectedDirsBidirectionally(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	parent := t.TempDir()
	dataDir := filepath.Join(parent, "interweave-data")
	subDir := filepath.Join(dataDir, "thumbnails")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	lib.SetInternalProtectedDirs([]string{dataDir})

	// Candidate inside internal dir -> rejected
	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: subDir}); !errors.Is(err, ErrSyncRootOverlapsInternalDir) {
		t.Fatalf("expected ErrSyncRootOverlapsInternalDir for subdir, got %v", err)
	}
	// Candidate containing internal dir (reverse containment) -> rejected
	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: parent}); !errors.Is(err, ErrSyncRootOverlapsInternalDir) {
		t.Fatalf("expected ErrSyncRootOverlapsInternalDir for parent dir, got %v", err)
	}
	// Sibling dir with prefix collision (interweave-data2) -> allowed
	sibling := filepath.Join(parent, "interweave-data2")
	if err := os.MkdirAll(sibling, 0o755); err != nil {
		t.Fatalf("mkdir sibling: %v", err)
	}
	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: sibling}); err != nil {
		t.Fatalf("expected sibling dir allowed, got %v", err)
	}
}

func TestBatchCreateResourcesMCP_EmptyDirAtLimitNotExceeded(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	root := t.TempDir()
	f1 := filepath.Join(root, "f1.txt")
	f2 := filepath.Join(root, "f2.txt")
	emptyDir := filepath.Join(root, "empty-subdir")
	if err := os.WriteFile(f1, []byte("1"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f2, []byte("2"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(emptyDir, 0o755); err != nil {
		t.Fatal(err)
	}

	summary, err := lib.BatchCreateResourcesMCP(ctx, []BatchCreateItemInput{
		{Kind: storage.SourceTypeFile, Location: f1},
		{Kind: storage.SourceTypeFile, Location: f2},
		{Kind: storage.SourceTypeFile, Location: emptyDir},
	}, 2, MutationOriginMCP)
	if err != nil {
		t.Fatalf("BatchCreateResourcesMCP: %v", err)
	}
	if summary.LimitExceeded {
		t.Fatalf("expected empty directory at limit not to trigger LimitExceeded, got %+v", summary)
	}
	if len(summary.Created) != 2 {
		t.Fatalf("expected 2 created resources, got %d", len(summary.Created))
	}
}

func TestUpdateResource_ClearTagsAndAtomicRollback(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	f := filepath.Join(t.TempDir(), "doc.txt")
	if err := os.WriteFile(f, []byte("doc"), 0o644); err != nil {
		t.Fatal(err)
	}
	created, err := lib.CreateResourceStrict(ctx, CreateResourceStrictInput{
		Kind:         storage.SourceTypeFile,
		Location:     f,
		InitialTitle: "Original",
		Tags:         []string{"alpha", "beta"},
		Origin:       MutationOriginMCP,
	})
	if err != nil {
		t.Fatalf("CreateResourceStrict: %v", err)
	}
	events = nil

	emptyTags := []string{}
	cleared, err := lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Tags:   &emptyTags,
		Origin: MutationOriginMCP,
	})
	if err != nil {
		t.Fatalf("UpdateResource clear tags: %v", err)
	}
	if len(cleared.Tags) != 0 {
		t.Fatalf("expected 0 tags after clear, got %+v", cleared.Tags)
	}
	events = nil

	newTitle := "ShouldNotPersist"
	replaceTags := []string{"gamma"}
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Title:   &newTitle,
		Tags:    &replaceTags,
		AddTags: []string{"delta"},
		Origin:  MutationOriginMCP,
	})
	if !errors.Is(err, ErrConflictingTagParams) {
		t.Fatalf("expected ErrConflictingTagParams, got %v", err)
	}
	if len(events) != 0 {
		t.Fatalf("expected 0 events on rolled-back update, got %d", len(events))
	}
	after, err := lib.GetResource(ctx, created.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource: %v", err)
	}
	if after.Resource.Title != "Original" {
		t.Fatalf("expected title rollback to Original, got %q", after.Resource.Title)
	}
}

func TestSetInternalProtectedDirs_MultiLevelNonExistentPath(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	parent := t.TempDir()
	nestedProtected := filepath.Join(parent, "app-data", "cache", "wallpapers")
	lib.SetInternalProtectedDirs([]string{nestedProtected})

	if _, err := lib.AddSyncFolder(ctx, AddSyncFolderInput{RootPath: parent}); !errors.Is(err, ErrSyncRootOverlapsInternalDir) {
		t.Fatalf("expected ErrSyncRootOverlapsInternalDir for ancestor of non-existent protected dir, got %v", err)
	}
}
