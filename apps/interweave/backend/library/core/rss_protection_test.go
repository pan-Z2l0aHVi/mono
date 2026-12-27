package core_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestRSSProtectedTagGuardsAndPruneExemption(t *testing.T) {
	db, cleanup := setupTestDB(t)
	defer cleanup()

	lib := core.NewLibrary(db, remote.NewFetcher())
	ctx := context.Background()

	feed, err := lib.CreateRSSFeed(ctx, "https://example.com/rss.xml", "Tech News", "https://example.com", "TechNews", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed failed: %v", err)
	}
	if feed.TagID == "" || feed.TagName != "TechNews" {
		t.Fatalf("unexpected feed tag: %+v", feed)
	}

	// 1. 0-resource protected tag must survive PruneOrphans.
	tagsRes, err := lib.ListTags(ctx, core.ListTagsQuery{Limit: 50})
	if err != nil {
		t.Fatalf("ListTags failed: %v", err)
	}
	if len(tagsRes.Items) != 1 || !tagsRes.Items[0].Tag.Protected {
		t.Fatalf("expected 1 protected tag surviving PruneOrphans, got %+v", tagsRes.Items)
	}

	// 2. DeleteTag(force=true) and RenameTag must reject with ErrProtectedTag.
	if _, err := lib.DeleteTag(ctx, feed.TagID, true); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("DeleteTag(force=true) err = %v, want ErrProtectedTag", err)
	}
	if _, err := lib.RenameTag(ctx, feed.TagID, "Renamed"); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("RenameTag err = %v, want ErrProtectedTag", err)
	}

	// 3. MergeTags must reject when protected tag is either source or target.
	manualRes, err := addFileResource(ctx, lib, tempFile(t, "rss-merge-*.txt"))
	if err != nil {
		t.Fatalf("addFileResource failed: %v", err)
	}
	otherTag, err := lib.AddTagToResource(ctx, manualRes.Resource.ID, "Other")
	if err != nil {
		t.Fatalf("AddTagToResource failed: %v", err)
	}
	if _, err := lib.MergeTags(ctx, []string{feed.TagID}, otherTag.ID); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("MergeTags(protected as source) err = %v, want ErrProtectedTag", err)
	}
	if _, err := lib.MergeTags(ctx, []string{otherTag.ID}, feed.TagID); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("MergeTags(protected as target) err = %v, want ErrProtectedTag", err)
	}

	// 4. Attach protected tag to a resource, then verify RemoveTagFromResource & UpdateResource(Tags) whole-tx rejection.
	if _, err := lib.AddTagToResource(ctx, manualRes.Resource.ID, feed.TagName); err != nil {
		t.Fatalf("AddTagToResource(protected) failed: %v", err)
	}
	if err := lib.RemoveTagFromResource(ctx, manualRes.Resource.ID, feed.TagID); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("RemoveTagFromResource err = %v, want ErrProtectedTag", err)
	}

	origTitle := manualRes.Resource.Title
	newTitle := "Should Rollback"
	emptyTags := []string{}
	if _, err := lib.UpdateResource(ctx, manualRes.Resource.ID, core.UpdateResourceInput{
		Title: &newTitle,
		Tags:  &emptyTags,
	}); !errors.Is(err, core.ErrProtectedTag) {
		t.Fatalf("UpdateResource omitting protected tag err = %v, want ErrProtectedTag", err)
	}
	reloaded, err := lib.GetResource(ctx, manualRes.Resource.ID)
	if err != nil {
		t.Fatalf("GetResource failed: %v", err)
	}
	if reloaded.Resource.Title != origTitle {
		t.Fatalf("whole-tx rejection failed: title changed from %q to %q", origTitle, reloaded.Resource.Title)
	}

	// 5. Updating tags while keeping protected tag must succeed.
	keepProtected := []string{feed.TagName, "ExtraTag"}
	if _, err := lib.UpdateResource(ctx, manualRes.Resource.ID, core.UpdateResourceInput{Tags: &keepProtected}); err != nil {
		t.Fatalf("UpdateResource keeping protected tag failed: %v", err)
	}

	// 6. Second feed cannot bind the same protected tag.
	if _, err := lib.CreateRSSFeed(ctx, "https://example.com/rss2.xml", "Tech 2", "https://example.com", "TechNews", 1800, 50); !errors.Is(err, core.ErrRSSTagConflict) {
		t.Fatalf("CreateRSSFeed duplicate protected tag err = %v, want ErrRSSTagConflict", err)
	}
}

func TestRSSIngestionOriginCollisionTombstonesAndUnsubscribe(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte("<html><head><title>Article</title></head><body>ok</body></html>"))
	}))
	defer srv.Close()

	db, cleanup := setupTestDB(t)
	defer cleanup()

	fetcher := remote.NewFetcher()
	lib := core.NewLibrary(db, fetcher)
	lib.SetSafeFetcher(fetcher)
	ctx := context.Background()

	// Create a manual URL resource first to test URL collision behavior.
	manualURL := srv.URL + "/shared"
	manualView, err := lib.CreateResource(ctx, core.CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: manualURL,
	})
	if err != nil {
		t.Fatalf("CreateResource manual URL failed: %v", err)
	}
	if manualView.Resource.IngestionOrigin != storage.IngestionOriginManual {
		t.Fatalf("manual resource origin = %q, want manual", manualView.Resource.IngestionOrigin)
	}

	feedA, err := lib.CreateRSSFeed(ctx, "https://feed-a.example.com/rss", "Feed A", "https://feed-a.example.com", "FeedA", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed A failed: %v", err)
	}
	feedB, err := lib.CreateRSSFeed(ctx, "https://feed-b.example.com/rss", "Feed B", "https://feed-b.example.com", "FeedB", 1800, 50)
	if err != nil {
		t.Fatalf("CreateRSSFeed B failed: %v", err)
	}

	commitItem := func(feed core.RSSFeedView, itemKey, targetURL, title string) core.RSSItemCommitOutcome {
		t.Helper()
		probe, err := lib.ProbeRSSURL(ctx, targetURL, fetcher, 5*time.Second)
		if err != nil {
			t.Fatalf("ProbeRSSURL(%s) failed: %v", itemKey, err)
		}
		out, err := lib.CommitRSSItem(ctx, core.RSSItemCommitInput{
			FeedID:    feed.ID,
			TagID:     feed.TagID,
			ItemKey:   itemKey,
			ItemLink:  targetURL,
			TargetURL: targetURL,
			Title:     title,
			Probe:     probe,
		})
		if err != nil {
			t.Fatalf("CommitRSSItem(%s) failed: %v", itemKey, err)
		}
		return out
	}

	// Collision with existing manual resource: should attach link + tag without creating rss_resource_meta.
	collOut := commitItem(feedA, "key-manual", manualURL, "Manual Collide")
	if collOut.ResourceID != manualView.Resource.ID || collOut.Created {
		t.Fatalf("expected collision to reuse manual resource %s, got %+v", manualView.Resource.ID, collOut)
	}

	// Pure RSS item 1 (unedited, exclusive to Feed A) -> will be deleted on removeUnedited=true.
	rssOnly1 := commitItem(feedA, "key-1", srv.URL+"/rss-1", "RSS One")
	// Pure RSS item 2 (edited by user) -> must survive removeUnedited=true.
	rssEdited := commitItem(feedA, "key-2", srv.URL+"/rss-2", "RSS Two")
	editedTitle := "User Edited Title"
	if _, err := lib.UpdateResource(ctx, rssEdited.ResourceID, core.UpdateResourceInput{Title: &editedTitle}); err != nil {
		t.Fatalf("UpdateResource failed: %v", err)
	}
	// Pure RSS item 3 (shared by Feed A and Feed B) -> must survive Feed A removal & transfer meta to Feed B.
	rssShared := commitItem(feedA, "key-3", srv.URL+"/rss-3", "RSS Shared")
	_ = commitItem(feedB, "key-3-b", srv.URL+"/rss-3", "RSS Shared")

	// Pure RSS item 4 (deleted by user) -> must write tombstone.
	rssDeleted := commitItem(feedA, "key-4", srv.URL+"/rss-4", "RSS Deleted")
	if err := lib.DeleteResource(ctx, rssDeleted.ResourceID); err != nil {
		t.Fatalf("DeleteResource failed: %v", err)
	}
	skipKeys, err := lib.ListRSSSkipKeys(ctx, feedA.ID)
	if err != nil {
		t.Fatalf("ListRSSSkipKeys failed: %v", err)
	}
	if _, ok := skipKeys["key-4"]; !ok {
		t.Fatalf("expected deleted item key-4 in skip keys (tombstone), got %+v", skipKeys)
	}

	// Verify origin='rss' search filter.
	rssSearch, err := lib.SearchResources(ctx, core.SearchResourcesQuery{Origin: storage.IngestionOriginRSS})
	if err != nil {
		t.Fatalf("SearchResources(origin=rss) failed: %v", err)
	}
	if rssSearch.Total != 3 {
		t.Fatalf("SearchResources(origin=rss) total = %d, want 3 (rssOnly1, rssEdited, rssShared)", rssSearch.Total)
	}

	// Unsubscribe Feed A with removeUnedited=true.
	removedIDs, err := lib.RemoveRSSFeed(ctx, feedA.ID, true)
	if err != nil {
		t.Fatalf("RemoveRSSFeed failed: %v", err)
	}
	if len(removedIDs) != 1 || removedIDs[0] != rssOnly1.ResourceID {
		t.Fatalf("removedIDs = %v, want only [%s]", removedIDs, rssOnly1.ResourceID)
	}

	// Manual collided resource, edited resource, and shared resource must all still exist.
	for _, keepID := range []string{manualView.Resource.ID, rssEdited.ResourceID, rssShared.ResourceID} {
		if _, err := lib.GetResource(ctx, keepID); err != nil {
			t.Fatalf("expected resource %s to survive unsubscribe, got err: %v", keepID, err)
		}
	}

	// Feed A's tag should now be unprotected and removable from manual resource.
	if err := lib.RemoveTagFromResource(ctx, manualView.Resource.ID, feedA.TagID); err != nil {
		t.Fatalf("expected Feed A tag to be unprotected after unsubscribe, got err: %v", err)
	}

	// Removing Feed B with removeUnedited=true should now delete rssShared (whose meta transferred from A to B).
	removedB, err := lib.RemoveRSSFeed(ctx, feedB.ID, true)
	if err != nil {
		t.Fatalf("RemoveRSSFeed B failed: %v", err)
	}
	if len(removedB) != 1 || removedB[0] != rssShared.ResourceID {
		t.Fatalf("removedB = %v, want [%s] (transferred meta)", removedB, rssShared.ResourceID)
	}
}
