package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestMCP_RSSToolsProtectedTagForbiddenAndOriginFilter(t *testing.T) {
	srvHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/feed.xml":
			w.Header().Set("Content-Type", "application/rss+xml")
			_, _ = fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>MCP Feed</title>
  <item><guid>m1</guid><title>MCP Item</title><link>http://%s/item/1</link></item>
</channel></rss>`, r.Host)
		default:
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte("<html><head><title>MCP Page</title></head><body>ok</body></html>"))
		}
	}))
	defer srvHTTP.Close()

	rt, err := library.NewRuntime(library.RuntimeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	fetcher := remote.NewFetcher()
	rt.Core().SetSafeFetcher(fetcher)
	rssCoord := library.NewRSSCoordinator(rt.Core(), fetcher, fetcher)
	t.Cleanup(rssCoord.Stop)

	srv, err := NewServer(Options{
		Version:        "test",
		Library:        rt.Core(),
		Sync:           rt.SyncCoordinator(),
		RSS:            rssCoord,
		DBMaxOpenConns: rt.DBMaxOpenConns(),
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)
	endpoint := "http://" + st.ListenAddr + "/mcp"

	ctx := context.Background()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "rss-test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	callTool := func(name string, args map[string]any) *mcpSDK.CallToolResult {
		t.Helper()
		res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: name, Arguments: args})
		if err != nil {
			t.Fatalf("CallTool(%s): %v", name, err)
		}
		return res
	}

	// 1. rss_add_feed
	addRes := callTool("rss_add_feed", map[string]any{
		"feedUrl": srvHTTP.URL + "/feed.xml",
		"tagName": "MCPFeedTag",
	})
	if addRes.IsError {
		t.Fatalf("rss_add_feed failed: %+v", addRes.Content)
	}
	var addedFeed RSSFeedDTO
	if err := json.Unmarshal([]byte(addRes.Content[0].(*mcpSDK.TextContent).Text), &addedFeed); err != nil {
		t.Fatalf("unmarshal addedFeed: %v", err)
	}
	if addedFeed.FeedID == "" || addedFeed.TagName != "MCPFeedTag" {
		t.Fatalf("unexpected addedFeed: %+v", addedFeed)
	}

	// 2. rss_refresh_feed (awaits initial backfill)
	refRes := callTool("rss_refresh_feed", map[string]any{"feedId": addedFeed.FeedID})
	if refRes.IsError {
		t.Fatalf("rss_refresh_feed failed: %+v", refRes.Content)
	}

	// 3. library_delete_tag on protected tag must return forbidden
	delTagRes := callTool("library_delete_tag", map[string]any{
		"tagId": addedFeed.TagID,
		"force": true,
	})
	errPayload := decodeToolError(t, delTagRes)
	if errPayload.Code != "forbidden" {
		t.Fatalf("library_delete_tag protected err code = %q, want forbidden", errPayload.Code)
	}

	// 4. library_search_resources with origin="rss"
	searchRes := callTool("library_search_resources", map[string]any{"origin": "rss"})
	if searchRes.IsError {
		t.Fatalf("library_search_resources(origin=rss) failed: %+v", searchRes.Content)
	}
	var searchOut SearchResourcesOutput
	if err := json.Unmarshal([]byte(searchRes.Content[0].(*mcpSDK.TextContent).Text), &searchOut); err != nil {
		t.Fatalf("unmarshal searchOut: %v", err)
	}
	if searchOut.Total != 1 || searchOut.Items[0].IngestionOrigin != "rss" {
		t.Fatalf("unexpected searchOut: %+v", searchOut)
	}

	// 4b. library_search_resources with multi origins union (manual + rss)
	manualPath := filepath.Join(t.TempDir(), "manual.txt")
	if err := os.WriteFile(manualPath, []byte("manual"), 0o644); err != nil {
		t.Fatalf("write manual file: %v", err)
	}
	if _, err := rt.Core().CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Manual Resource",
		Kind:         storage.SourceTypeFile,
		Location:     manualPath,
	}); err != nil {
		t.Fatalf("create manual resource: %v", err)
	}
	unionRes := callTool("library_search_resources", map[string]any{"origins": []string{"rss", "manual"}})
	if unionRes.IsError {
		t.Fatalf("library_search_resources(origins=rss,manual) failed: %+v", unionRes.Content)
	}
	var unionOut SearchResourcesOutput
	if err := json.Unmarshal([]byte(unionRes.Content[0].(*mcpSDK.TextContent).Text), &unionOut); err != nil {
		t.Fatalf("unmarshal unionOut: %v", err)
	}
	if unionOut.Total != 2 {
		t.Fatalf("unexpected unionOut total=%d, want 2: %+v", unionOut.Total, unionOut)
	}
	originsSeen := map[string]bool{}
	for _, item := range unionOut.Items {
		originsSeen[item.IngestionOrigin] = true
	}
	if !originsSeen["rss"] || !originsSeen["manual"] || originsSeen["sync_folder"] {
		t.Fatalf("unexpected origins in unionOut: %+v", unionOut.Items)
	}
	invalidOriginRes := callTool("library_search_resources", map[string]any{"origins": []string{"bogus"}})
	if !invalidOriginRes.IsError || decodeToolError(t, invalidOriginRes).Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for invalid origins, got %+v", invalidOriginRes)
	}

	// 5. library_list_tags exposes protected=true
	listTagsRes := callTool("library_list_tags", map[string]any{})
	if listTagsRes.IsError {
		t.Fatalf("library_list_tags failed: %+v", listTagsRes.Content)
	}
	var listTagsOut ListTagsOutput
	if err := json.Unmarshal([]byte(listTagsRes.Content[0].(*mcpSDK.TextContent).Text), &listTagsOut); err != nil {
		t.Fatalf("unmarshal listTagsOut: %v", err)
	}
	foundProtected := false
	for _, item := range listTagsOut.Items {
		if item.ID == addedFeed.TagID && item.Protected {
			foundProtected = true
		}
	}
	if !foundProtected {
		t.Fatalf("expected protected=true on tag %s in %+v", addedFeed.TagID, listTagsOut.Items)
	}

	// 6. rss_set_feed_enabled & rss_list_feeds & rss_remove_feed
	disRes := callTool("rss_set_feed_enabled", map[string]any{"feedId": addedFeed.FeedID, "enabled": false})
	if disRes.IsError {
		t.Fatalf("rss_set_feed_enabled failed: %+v", disRes.Content)
	}
	listRes := callTool("rss_list_feeds", map[string]any{})
	if listRes.IsError {
		t.Fatalf("rss_list_feeds failed: %+v", listRes.Content)
	}
	var listOut RSSListFeedsOutput
	if err := json.Unmarshal([]byte(listRes.Content[0].(*mcpSDK.TextContent).Text), &listOut); err != nil {
		t.Fatalf("unmarshal listOut: %v", err)
	}
	if len(listOut.Feeds) != 1 || listOut.Feeds[0].Enabled {
		t.Fatalf("expected 1 disabled feed, got %+v", listOut.Feeds)
	}

	remRes := callTool("rss_remove_feed", map[string]any{"feedId": addedFeed.FeedID, "removeUnedited": true})
	if remRes.IsError {
		t.Fatalf("rss_remove_feed failed: %+v", remRes.Content)
	}
	var remOut RSSRemoveFeedOutput
	if err := json.Unmarshal([]byte(remRes.Content[0].(*mcpSDK.TextContent).Text), &remOut); err != nil {
		t.Fatalf("unmarshal remOut: %v", err)
	}
	if len(remOut.RemovedResourceIDs) != 1 {
		t.Fatalf("expected 1 removed resource, got %+v", remOut)
	}

	// Confirm core has 0 RSS resources left.
	afterSearch, err := rt.Core().SearchResources(ctx, core.SearchResourcesQuery{Origin: "rss"})
	if err != nil || afterSearch.Total != 0 {
		t.Fatalf("expected 0 rss resources after remove, got total=%d err=%v", afterSearch.Total, err)
	}
}
