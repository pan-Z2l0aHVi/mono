package core

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type countingIndexSync struct {
	calls atomic.Int64
}

func (c *countingIndexSync) RequestSync() {
	c.calls.Add(1)
}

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

	created, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     filePath,
		InitialTitle: "Initial",
		Note:         "initial note",
		Tags:         []string{"alpha", "beta"},
	}, WithOrigin(MutationOriginMCP), WithUniqueLocation())
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	if created.Resource.Note != "initial note" {
		t.Fatalf("expected initial note, got %q", created.Resource.Note)
	}
	if len(events) != 1 || events[0].Origin != MutationOriginMCP {
		t.Fatalf("expected 1 mcp event, got %+v", events)
	}

	// Duplicate location must return *LocationConflictError when WithUniqueLocation is set
	_, err = lib.CreateResource(ctx, CreateResourceInput{
		Kind:     storage.SourceTypeFile,
		Location: filePath,
	}, WithOrigin(MutationOriginMCP), WithUniqueLocation())
	var conflictErr *LocationConflictError
	if !errors.As(err, &conflictErr) || conflictErr.ExistingResourceID != created.Resource.ID {
		t.Fatalf("expected LocationConflictError(%s), got %v", created.Resource.ID, err)
	}

	// Empty title rejected, DB unchanged, no extra event
	empty := "   "
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Title: &empty,
	}, WithOrigin(MutationOriginMCP))
	if !errors.Is(err, ErrResourceTitleEmpty) {
		t.Fatalf("expected ErrResourceTitleEmpty, got %v", err)
	}

	// Mutually exclusive tags vs addTags rejected
	full := []string{"gamma"}
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Tags:    &full,
		AddTags: []string{"delta"},
	}, WithOrigin(MutationOriginMCP))
	if !errors.Is(err, ErrConflictingTagParams) {
		t.Fatalf("expected ErrConflictingTagParams, got %v", err)
	}

	// Overlapping addTags & removeTags rejected
	_, err = lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		AddTags:    []string{"delta"},
		RemoveTags: []string{" delta "},
	}, WithOrigin(MutationOriginMCP))
	if !errors.Is(err, ErrConflictingTagParams) {
		t.Fatalf("expected ErrConflictingTagParams for overlap, got %v", err)
	}

	// Update title only: note and tags must stay intact
	nextTitle := "Renamed"
	updated, err := lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Title: &nextTitle,
	}, WithOrigin(MutationOriginMCP))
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
	}, WithOrigin(MutationOriginMCP))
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

func TestCreateResourcesBounded_EarlyStopAndCoalescedEvent(t *testing.T) {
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
	over, err := lib.CreateResourcesBounded(ctx, []CreateResourceInput{
		{Kind: storage.SourceTypeFile, Location: dir},
	}, 3, WithOrigin(MutationOriginMCP))
	if err != nil {
		t.Fatalf("CreateResourcesBounded over limit: %v", err)
	}
	if !over.LimitExceeded || over.ExpandedCount != 4 {
		t.Fatalf("expected LimitExceeded=true, ExpandedCount=4, got %+v", over)
	}

	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	// Run with limit 10 + a duplicate + an SSRF-blocked URL
	res, err := lib.CreateResourcesBounded(ctx, []CreateResourceInput{
		{Kind: storage.SourceTypeFile, Location: dir},
		{Kind: storage.SourceTypeFile, Location: filepath.Join(dir, "file-a.txt")},
		{Kind: storage.SourceTypeURL, Location: "http://127.0.0.1:9999/secret"},
	}, 10, WithOrigin(MutationOriginMCP))
	if err != nil {
		t.Fatalf("CreateResourcesBounded: %v", err)
	}
	if len(res.Created) != 5 {
		t.Fatalf("expected 5 created, got %d", len(res.Created))
	}
	if len(res.Skipped) != 1 || res.Skipped[0].ExistingResourceID == "" {
		t.Fatalf("expected 1 skipped with existingResourceId, got %+v", res.Skipped)
	}
	if len(res.Failed) != 1 || !errors.Is(res.Failed[0].Err, remote.ErrSSRFBlocked) {
		t.Fatalf("expected 1 SSRF failure with remote.ErrSSRFBlocked, got %+v", res.Failed)
	}
	if len(events) != 1 || len(events[0].ResourceIDs) != 5 || events[0].Origin != MutationOriginMCP {
		t.Fatalf("expected exactly 1 coalesced mcp library:changed event with 5 ids, got %+v", events)
	}
}

func TestRefreshSource_SSRFBlockedForMCP(t *testing.T) {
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

	_, err = lib.RefreshSource(ctx, created.Sources[0].ID, WithOrigin(MutationOriginMCP))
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

func TestCreateResourcesBounded_EmptyDirAtLimitNotExceeded(t *testing.T) {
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

	summary, err := lib.CreateResourcesBounded(ctx, []CreateResourceInput{
		{Kind: storage.SourceTypeFile, Location: f1},
		{Kind: storage.SourceTypeFile, Location: f2},
		{Kind: storage.SourceTypeFile, Location: emptyDir},
	}, 2, WithOrigin(MutationOriginMCP))
	if err != nil {
		t.Fatalf("CreateResourcesBounded: %v", err)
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
	created, err := lib.CreateResource(ctx, CreateResourceInput{
		Kind:         storage.SourceTypeFile,
		Location:     f,
		InitialTitle: "Original",
		Tags:         []string{"alpha", "beta"},
	}, WithOrigin(MutationOriginMCP), WithUniqueLocation())
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	events = nil

	emptyTags := []string{}
	cleared, err := lib.UpdateResource(ctx, created.Resource.ID, UpdateResourceInput{
		Tags: &emptyTags,
	}, WithOrigin(MutationOriginMCP))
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
	}, WithOrigin(MutationOriginMCP))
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

func TestGUIWritePathsEmitDefaultGUIOriginEvents(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	dir := t.TempDir()
	f1 := filepath.Join(dir, "a.txt")
	f2 := filepath.Join(dir, "b.txt")
	f3 := filepath.Join(dir, "c.txt")
	for _, p := range []string{f1, f2, f3} {
		if err := os.WriteFile(p, []byte("ok"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	res, err := lib.CreateResource(ctx, CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1})
	if err != nil {
		t.Fatalf("CreateResource: %v", err)
	}
	tag, err := lib.AddTagToResource(ctx, res.Resource.ID, "design")
	if err != nil {
		t.Fatalf("AddTagToResource: %v", err)
	}
	if err := lib.RemoveTagFromResource(ctx, res.Resource.ID, tag.ID); err != nil {
		t.Fatalf("RemoveTagFromResource: %v", err)
	}
	withSecond, err := lib.AddSource(ctx, res.Resource.ID, storage.SourceTypeFile, f2)
	if err != nil {
		t.Fatalf("AddSource: %v", err)
	}
	secondID := withSecond.Sources[1].ID
	if _, err := lib.ReplaceSource(ctx, secondID, f3); err != nil {
		t.Fatalf("ReplaceSource: %v", err)
	}
	if _, err := lib.RefreshSource(ctx, secondID); err != nil {
		t.Fatalf("RefreshSource: %v", err)
	}
	if _, err := lib.SetPreferredSource(ctx, res.Resource.ID, secondID); err != nil {
		t.Fatalf("SetPreferredSource: %v", err)
	}
	if _, err := lib.RemoveSource(ctx, secondID); err != nil {
		t.Fatalf("RemoveSource: %v", err)
	}
	if err := lib.DeleteResource(ctx, res.Resource.ID); err != nil {
		t.Fatalf("DeleteResource: %v", err)
	}

	if len(events) != 9 {
		t.Fatalf("expected 9 GUI library:changed events, got %d: %+v", len(events), events)
	}
	for i, ev := range events {
		if ev.Origin != MutationOriginGUI {
			t.Errorf("event[%d] expected origin=%q, got %q", i, MutationOriginGUI, ev.Origin)
		}
		if len(ev.ResourceIDs) != 1 || ev.ResourceIDs[0] != res.Resource.ID {
			t.Errorf("event[%d] unexpected ResourceIDs: %+v", i, ev.ResourceIDs)
		}
	}
}

func TestCreateResourceBatch_CoalescesIndexSyncAndEvent(t *testing.T) {
	lib := newTestLibrary(t)
	ctx := context.Background()

	syncCounter := &countingIndexSync{}
	lib.SetIndexSync(syncCounter)
	var events []LibraryChangeEvent
	lib.SetLibraryChangedHandler(func(ev LibraryChangeEvent) {
		events = append(events, ev)
	})

	dir := t.TempDir()
	inputs := make([]CreateResourceInput, 0, 3)
	for i := range 3 {
		p := filepath.Join(dir, "b-"+string(rune('a'+i))+".txt")
		if err := os.WriteFile(p, []byte("ok"), 0o644); err != nil {
			t.Fatal(err)
		}
		inputs = append(inputs, CreateResourceInput{
			Kind:     storage.SourceTypeFile,
			Location: p,
			Tags:     []string{"batch"},
		})
	}

	results := lib.CreateResourceBatch(ctx, inputs, 2, nil)
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %d", len(results))
	}
	if syncCounter.calls.Load() != 1 {
		t.Fatalf("expected exactly 1 coalesced resyncIndex call, got %d", syncCounter.calls.Load())
	}
	if len(events) != 1 || events[0].Origin != MutationOriginGUI || events[0].Scope != LibraryChangeScopeAll || len(events[0].ResourceIDs) != 3 {
		t.Fatalf("unexpected coalesced batch event: %+v", events)
	}

	// Canceled context before start -> 0 created -> 0 additional resyncIndex / events
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	lib.CreateResourceBatch(canceledCtx, inputs, 2, nil)
	if syncCounter.calls.Load() != 1 || len(events) != 1 {
		t.Fatalf("expected no resyncIndex or event for all-canceled batch, got sync=%d events=%d", syncCounter.calls.Load(), len(events))
	}
}
