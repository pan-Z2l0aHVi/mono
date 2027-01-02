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
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type fakeRSSPreviewCoordinator struct {
	preview core.RSSFeedPreview
	err     error
}

func (f *fakeRSSPreviewCoordinator) ListRSSFeeds(context.Context) ([]core.RSSFeedView, error) {
	return []core.RSSFeedView{}, nil
}
func (f *fakeRSSPreviewCoordinator) PreviewRSSFeed(context.Context, string) (core.RSSFeedPreview, error) {
	if f.err != nil {
		return core.RSSFeedPreview{}, f.err
	}
	return f.preview, nil
}
func (f *fakeRSSPreviewCoordinator) AddRSSFeed(context.Context, core.AddRSSFeedInput) (core.RSSFeedView, error) {
	return core.RSSFeedView{}, nil
}
func (f *fakeRSSPreviewCoordinator) RemoveRSSFeed(context.Context, string, bool) ([]string, error) {
	return []string{}, nil
}
func (f *fakeRSSPreviewCoordinator) SetRSSFeedEnabled(context.Context, string, bool) (core.RSSFeedView, error) {
	return core.RSSFeedView{}, nil
}
func (f *fakeRSSPreviewCoordinator) RefreshRSSFeed(context.Context, string) (core.RSSFeedView, error) {
	return core.RSSFeedView{}, nil
}

func callToolJSON[Out any](t *testing.T, ctx context.Context, session *mcpSDK.ClientSession, name string, args map[string]any) Out {
	t.Helper()
	res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("CallTool(%s) transport error: %v", name, err)
	}
	if res.IsError {
		t.Fatalf("CallTool(%s) returned unexpected error: %+v", name, decodeToolError(t, res))
	}
	if len(res.Content) == 0 {
		t.Fatalf("CallTool(%s) returned empty content", name)
	}
	tc, ok := res.Content[0].(*mcpSDK.TextContent)
	if !ok {
		t.Fatalf("CallTool(%s) expected TextContent, got %T", name, res.Content[0])
	}
	var out Out
	if err := json.Unmarshal([]byte(tc.Text), &out); err != nil {
		t.Fatalf("CallTool(%s) unmarshal %q: %v", name, tc.Text, err)
	}
	return out
}

func callToolExpectError(t *testing.T, ctx context.Context, session *mcpSDK.ClientSession, name string, args map[string]any) toolErrorPayload {
	t.Helper()
	res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("CallTool(%s) transport error: %v", name, err)
	}
	if !res.IsError {
		t.Fatalf("CallTool(%s) expected IsError=true, got success", name)
	}
	return decodeToolError(t, res)
}

func TestAll55ToolsRegisteredWithRSSAndExplicitAnnotations(t *testing.T) {
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: t.TempDir(),
		Fetcher: remote.NewFetcher(),
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	cur := SettingsSnapshot{Locale: "zh-CN", Appearance: "system", Accent: "#6B8E78", Zoom: 100}
	srv, err := NewServer(Options{
		Version:        "test-all-55",
		Library:        rt.Core(),
		Sync:           rt.SyncCoordinator(),
		RSS:            &fakeRSSPreviewCoordinator{},
		ReadSettings:   func() SettingsSnapshot { return cur },
		UpdateSettings: func(context.Context, SettingsPatchInput) (SettingsSnapshot, error) { return cur, nil },
		OS:             &fakeOSExecutor{},
		UI:             newFakeUIViewController(true, true, "library"),
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-55", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: "http://" + st.ListenAddr + "/mcp"}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	listRes, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools: %v", err)
	}
	if len(listRes.Tools) != 55 {
		t.Fatalf("expected 55 total MCP tools with RSS enabled, got %d", len(listRes.Tools))
	}
	for _, tool := range listRes.Tools {
		if tool.Annotations == nil || tool.Annotations.DestructiveHint == nil || tool.Annotations.OpenWorldHint == nil {
			t.Errorf("tool %q missing explicit 4-tuple annotations", tool.Name)
		}
	}
}

func TestBatchToolsAndCoreGaps(t *testing.T) {
	dir := t.TempDir()
	f1 := filepath.Join(dir, "alpha.txt")
	f2 := filepath.Join(dir, "beta.txt")
	f3 := filepath.Join(dir, "gamma.txt")
	for _, p := range []string{f1, f2, f3} {
		if err := os.WriteFile(p, []byte("hello"), 0o644); err != nil {
			t.Fatalf("write %s: %v", p, err)
		}
	}
	missingFile := filepath.Join(dir, "missing.txt")

	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: t.TempDir(),
		Fetcher: remote.NewFetcher(),
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	lib := rt.Core()
	ctx := context.Background()
	r1, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f1, InitialTitle: "Alpha", Tags: []string{"t1", "t2"}})
	if err != nil {
		t.Fatalf("CreateResource r1: %v", err)
	}
	r2, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: f2, InitialTitle: "Beta", Tags: []string{"t1"}})
	if err != nil {
		t.Fatalf("CreateResource r2: %v", err)
	}
	rUnavail, err := lib.CreateResource(ctx, core.CreateResourceInput{Kind: storage.SourceTypeFile, Location: missingFile, InitialTitle: "Missing"})
	if err != nil {
		t.Fatalf("CreateResource rUnavail: %v", err)
	}

	rssFake := &fakeRSSPreviewCoordinator{
		preview: core.RSSFeedPreview{
			FeedURL:          "https://user:secret@example.com/feed.xml",
			Title:            "Example Feed",
			SiteURL:          "https://admin:pw@example.com/",
			ItemCount:        12,
			SuggestedTagName: "example",
			ExistingTag:      false,
			TagConflict:      false,
		},
	}

	ui := newFakeUIViewController(true, true, "library")
	srv, err := NewServer(Options{
		Version: "test-batch",
		Library: lib,
		Sync:    rt.SyncCoordinator(),
		RSS:     rssFake,
		UI:      ui,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)

	callCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-batch", Version: "1.0.0"}, nil)
	session, err := client.Connect(callCtx, &mcpSDK.StreamableClientTransport{Endpoint: "http://" + st.ListenAddr + "/mcp"}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	// 1. library_get_resources_by_ids & library_search_resources.resourceIds
	byIDs := callToolJSON[GetResourcesByIDsOutput](t, callCtx, session, "library_get_resources_by_ids", map[string]any{
		"ids": []string{r2.Resource.ID, "non-existent", r1.Resource.ID, r2.Resource.ID},
	})
	if len(byIDs.Items) != 2 || byIDs.Items[0].ID != r2.Resource.ID || byIDs.Items[1].ID != r1.Resource.ID {
		t.Fatalf("unexpected byIDs items: %+v", byIDs.Items)
	}
	if len(byIDs.MissingIDs) != 1 || byIDs.MissingIDs[0] != "non-existent" {
		t.Fatalf("unexpected missingIds: %+v", byIDs.MissingIDs)
	}
	errPayload := callToolExpectError(t, callCtx, session, "library_get_resources_by_ids", map[string]any{
		"ids": []string{"  ", ""},
	})
	if errPayload.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for blank ids, got %+v", errPayload)
	}

	searchByIDs := callToolJSON[SearchResourcesOutput](t, callCtx, session, "library_search_resources", map[string]any{
		"resourceIds": []string{r1.Resource.ID},
	})
	if searchByIDs.Total != 1 || len(searchByIDs.Items) != 1 || searchByIDs.Items[0].ID != r1.Resource.ID {
		t.Fatalf("unexpected searchByIDs: %+v", searchByIDs)
	}

	// 2. library_batch_add_tags & library_batch_remove_tags
	addTagsOut := callToolJSON[BatchTagMutationOutput](t, callCtx, session, "library_batch_add_tags", map[string]any{
		"resourceIds": []string{r1.Resource.ID, r2.Resource.ID, rUnavail.Resource.ID, "missing-id"},
		"tagNames":    []string{"batch-tag", "t2"},
	})
	if addTagsOut.UpdatedCount != 2 {
		t.Fatalf("expected 2 updated resources, got %+v", addTagsOut)
	}
	if len(addTagsOut.FailedItems) != 1 || addTagsOut.FailedItems[0].ResourceID != "missing-id" || addTagsOut.FailedItems[0].Code != "not_found" {
		t.Fatalf("unexpected failedItems: %+v", addTagsOut.FailedItems)
	}
	if len(addTagsOut.SkippedUnavailableIDs) != 1 || addTagsOut.SkippedUnavailableIDs[0] != rUnavail.Resource.ID {
		t.Fatalf("unexpected skippedUnavailableIds: %+v", addTagsOut.SkippedUnavailableIDs)
	}

	// 3. library_get_bridge_resources (both r1 and r2 now have t1 and t2)
	tagsRes := callToolJSON[ListTagsOutput](t, callCtx, session, "library_list_tags", map[string]any{})
	var t1ID, t2ID string
	for _, tg := range tagsRes.Items {
		if tg.Name == "t1" {
			t1ID = tg.ID
		}
		if tg.Name == "t2" {
			t2ID = tg.ID
		}
	}
	bridgeOut := callToolJSON[GetBridgeResourcesOutput](t, callCtx, session, "library_get_bridge_resources", map[string]any{
		"tagAId": t1ID,
		"tagBId": t2ID,
	})
	if bridgeOut.TotalCount != 2 || len(bridgeOut.Items) != 2 {
		t.Fatalf("expected 2 bridge resources, got %+v", bridgeOut)
	}

	rmTagsOut := callToolJSON[BatchTagMutationOutput](t, callCtx, session, "library_batch_remove_tags", map[string]any{
		"resourceIds": []string{r1.Resource.ID, r2.Resource.ID},
		"tagNames":    []string{"batch-tag"},
	})
	if rmTagsOut.UpdatedCount != 2 {
		t.Fatalf("expected 2 updated on remove tags, got %+v", rmTagsOut)
	}

	// 4. library_replace_source with forceTakeover=false (conflict) vs true (displaces)
	conflictErr := callToolExpectError(t, callCtx, session, "library_replace_source", map[string]any{
		"sourceId": rUnavail.Sources[0].ID,
		"location": f2,
	})
	if conflictErr.Code != "conflict" {
		t.Fatalf("expected conflict without forceTakeover, got %+v", conflictErr)
	}
	takeoverOut := callToolJSON[ReplaceSourceOutput](t, callCtx, session, "library_replace_source", map[string]any{
		"sourceId":      rUnavail.Sources[0].ID,
		"location":      f2,
		"forceTakeover": true,
	})
	if len(takeoverOut.DisplacedResourceIDs) != 1 || takeoverOut.DisplacedResourceIDs[0] != r2.Resource.ID {
		t.Fatalf("expected displacedResourceIds=[%s], got %+v", r2.Resource.ID, takeoverOut.DisplacedResourceIDs)
	}

	// 5. library_batch_restore_sources (validation + conflict + success)
	badSnapErr := callToolExpectError(t, callCtx, session, "library_batch_restore_sources", map[string]any{
		"items": []map[string]any{
			{"sourceId": r2.Sources[0].ID, "targetType": "url", "location": "https://example.com", "snapshot": "abc"},
		},
	})
	if badSnapErr.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for snapshot on url, got %+v", badSnapErr)
	}
	restoreOut := callToolJSON[BatchRestoreSourcesOutput](t, callCtx, session, "library_batch_restore_sources", map[string]any{
		"items": []map[string]any{
			{"sourceId": r2.Sources[0].ID, "targetType": "file", "location": f3},
			{"sourceId": "missing-src", "targetType": "file", "location": f1},
		},
	})
	if restoreOut.SucceededCount != 1 || restoreOut.FailedCount != 1 || len(restoreOut.Results) != 2 {
		t.Fatalf("unexpected restoreOut: %+v", restoreOut)
	}
	if restoreOut.Results[1].ErrorCode != "not_found" {
		t.Fatalf("expected missing-src not_found, got %+v", restoreOut.Results[1])
	}
	// Conflict check: restoring r2 onto f1 (owned by r1) must return structured Conflicts, not internal_error
	restoreConflictOut := callToolJSON[BatchRestoreSourcesOutput](t, callCtx, session, "library_batch_restore_sources", map[string]any{
		"items": []map[string]any{
			{"sourceId": r2.Sources[0].ID, "targetType": "file", "location": f1},
		},
	})
	if restoreConflictOut.ConflictCount != 1 || len(restoreConflictOut.Results) != 1 {
		t.Fatalf("expected 1 structured conflict, got %+v", restoreConflictOut)
	}
	if item := restoreConflictOut.Results[0]; item.ErrorCode != "" || len(item.Conflicts) == 0 || item.Conflicts[0].ResourceID != r1.Resource.ID {
		t.Fatalf("expected conflict with r1 (%s), got %+v", r1.Resource.ID, item)
	}

	// 6. library_batch_delete_resources (+ limit_exceeded)
	tooManyIDs := make([]string, maxBatchResourceIDs+1)
	for i := range tooManyIDs {
		tooManyIDs[i] = fmt.Sprintf("id-%d", i)
	}
	limitErr := callToolExpectError(t, callCtx, session, "library_batch_delete_resources", map[string]any{
		"resourceIds": tooManyIDs,
	})
	if limitErr.Code != "limit_exceeded" {
		t.Fatalf("expected limit_exceeded for >200 resourceIds, got %+v", limitErr)
	}
	delOut := callToolJSON[BatchDeleteResourcesOutput](t, callCtx, session, "library_batch_delete_resources", map[string]any{
		"resourceIds": []string{rUnavail.Resource.ID, "already-gone"},
	})
	if len(delOut.DeletedIDs) != 2 || len(delOut.FailedItems) != 0 {
		t.Fatalf("unexpected delOut: %+v", delOut)
	}

	// 7. sync_batch_add_exclusion_paths & sync_add_exclusion(kind: "file")
	syncRoot := filepath.Join(t.TempDir(), "sync-root")
	subDir := filepath.Join(syncRoot, "sub")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatalf("mkdir sync-root: %v", err)
	}
	fileA := filepath.Join(syncRoot, "a.txt")
	fileB := filepath.Join(syncRoot, "b.txt")
	if err := os.WriteFile(fileA, []byte("a"), 0o644); err != nil {
		t.Fatalf("write fileA: %v", err)
	}
	if err := os.WriteFile(fileB, []byte("b"), 0o644); err != nil {
		t.Fatalf("write fileB: %v", err)
	}
	folderOut := callToolJSON[SyncFolderDTO](t, callCtx, session, "sync_add_folder", map[string]any{
		"rootPath": syncRoot,
	})
	exFileOut := callToolJSON[SyncFolderDTO](t, callCtx, session, "sync_add_exclusion", map[string]any{
		"folderId": folderOut.FolderID,
		"kind":     "file",
		"pattern":  "a.txt",
	})
	if len(exFileOut.Exclusions) == 0 {
		t.Fatalf("expected file exclusion added")
	}
	batchExOut := callToolJSON[SyncBatchAddExclusionPathsOutput](t, callCtx, session, "sync_batch_add_exclusion_paths", map[string]any{
		"folderId": folderOut.FolderID,
		"paths":    []string{subDir, fileB, filepath.Join(t.TempDir(), "outside.txt")},
	})
	if batchExOut.AddedCount != 2 || batchExOut.SkippedOutsideCount != 1 {
		t.Fatalf("unexpected batchExOut: %+v", batchExOut)
	}

	// 8. rss_preview_feed with userinfo redaction
	rssOut := callToolJSON[RSSFeedPreviewDTO](t, callCtx, session, "rss_preview_feed", map[string]any{
		"feedUrl": "https://user:secret@example.com/feed.xml",
	})
	if rssOut.FeedURL != "https://example.com/feed.xml" || rssOut.SiteURL != "https://example.com/" || rssOut.ItemCount != 12 {
		t.Fatalf("unexpected rssOut: %+v", rssOut)
	}

	// 9. library_probe_url_source (rejects file source with invalid_argument)
	probeFileErr := callToolExpectError(t, callCtx, session, "library_probe_url_source", map[string]any{
		"sourceId": r1.Sources[0].ID,
	})
	if probeFileErr.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument probing file source, got %+v", probeFileErr)
	}

	// 10. UI navigation & drawer tools
	navOut := callToolJSON[UINavigateOutput](t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsSubPage": "sync",
	})
	if !navOut.SyncedToWindow || navOut.SettingsTab != "library" || navOut.SettingsSubPage != "sync" {
		t.Fatalf("unexpected navOut: %+v", navOut)
	}
	badNav := callToolExpectError(t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsTab":     "general",
		"settingsSubPage": "rss",
	})
	if badNav.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for conflicting settingsTab/subPage, got %+v", badNav)
	}
	extNavOut := callToolJSON[UINavigateOutput](t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsSubPage": "extension",
		"extensionId":     "demo.my-ext",
	})
	if !extNavOut.SyncedToWindow || extNavOut.SettingsTab != "library" || extNavOut.SettingsSubPage != "extension" || extNavOut.ExtensionID != "demo.my-ext" {
		t.Fatalf("unexpected extNavOut: %+v", extNavOut)
	}
	ui.mu.Lock()
	lastNav := ui.navigateCalls[len(ui.navigateCalls)-1]
	ui.mu.Unlock()
	if lastNav.view != "settings" || lastNav.settingsTab != "library" || lastNav.settingsSubPage != "extension" || lastNav.extensionID != "demo.my-ext" {
		t.Fatalf("expected forwarded extension navigate call, got %+v", lastNav)
	}
	missingExtIDErr := callToolExpectError(t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsSubPage": "extension",
	})
	if missingExtIDErr.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for missing extensionId, got %+v", missingExtIDErr)
	}
	badExtTabErr := callToolExpectError(t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsTab":     "general",
		"settingsSubPage": "extension",
		"extensionId":     "demo.my-ext",
	})
	if badExtTabErr.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for extension subpage with non-library tab, got %+v", badExtTabErr)
	}
	unexpectedExtIDErr := callToolExpectError(t, callCtx, session, "ui_navigate", map[string]any{
		"view":            "settings",
		"settingsSubPage": "sync",
		"extensionId":     "demo.my-ext",
	})
	if unexpectedExtIDErr.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for extensionId on non-extension subpage, got %+v", unexpectedExtIDErr)
	}

	openOut := callToolJSON[UIOpenDrawerOutput](t, callCtx, session, "ui_open_drawer", map[string]any{
		"drawer":     "preview",
		"resourceId": r1.Resource.ID,
	})
	if !openOut.SyncedToWindow || openOut.Surface != "preview_drawer" {
		t.Fatalf("unexpected openOut: %+v", openOut)
	}
	closeOut := callToolJSON[UICloseDrawerOutput](t, callCtx, session, "ui_close_drawer", map[string]any{
		"drawer": "all",
	})
	if !closeOut.SyncedToWindow || closeOut.Drawer != "all" {
		t.Fatalf("unexpected closeOut: %+v", closeOut)
	}
}

func TestIsWebPreviewResourceParity(t *testing.T) {
	cases := []struct {
		name string
		res  core.ResourceView
		want bool
	}{
		{
			name: "web_http_url",
			res: core.ResourceView{
				Kind:    storage.ResourceKindWeb,
				Sources: []core.Source{{Type: storage.SourceTypeURL, Location: "https://example.com/article", IsPreferred: true}},
			},
			want: true,
		},
		{
			name: "image_url_uses_preview_drawer",
			res: core.ResourceView{
				Kind:    storage.ResourceKindImage,
				Sources: []core.Source{{Type: storage.SourceTypeURL, Location: "https://example.com/a.png", IsPreferred: true}},
			},
			want: false,
		},
		{
			name: "local_file_uses_preview_drawer",
			res: core.ResourceView{
				Kind:    storage.ResourceKindDocument,
				Sources: []core.Source{{Type: storage.SourceTypeFile, Location: "/tmp/a.pdf", IsPreferred: true}},
			},
			want: false,
		},
		{
			name: "non_http_scheme",
			res: core.ResourceView{
				Kind:    storage.ResourceKindWeb,
				Sources: []core.Source{{Type: storage.SourceTypeURL, Location: "ftp://example.com/a", IsPreferred: true}},
			},
			want: false,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isWebPreviewResource(tc.res); got != tc.want {
				t.Fatalf("isWebPreviewResource() = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestProbeURLSourceLiveServer(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte("<html><head><title>Live</title></head><body>ok</body></html>"))
	}))
	defer ts.Close()

	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: t.TempDir(),
		Fetcher: remote.NewFetcher(),
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	res, err := rt.Core().CreateResource(context.Background(), core.CreateResourceInput{
		Kind:     storage.SourceTypeURL,
		Location: ts.URL,
	})
	if err != nil {
		t.Fatalf("CreateResource url: %v", err)
	}

	srv, err := NewServer(Options{
		Version: "test-probe",
		Library: rt.Core(),
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)
	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-probe", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: "http://" + st.ListenAddr + "/mcp"}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	probeOut := callToolJSON[ProbeURLSourceOutput](t, ctx, session, "library_probe_url_source", map[string]any{
		"sourceId": res.Sources[0].ID,
	})
	if probeOut.Outcome != "available" {
		t.Fatalf("expected reachable outcome, got %+v", probeOut)
	}
}
