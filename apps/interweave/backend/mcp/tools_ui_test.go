package mcp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type fakeUIViewController struct {
	mu           sync.Mutex
	state        UIViewState
	syncOK       bool
	appliedCalls []struct {
		targetView string
		criteria   UIFilterCriteria
	}
	clearedCalls []struct {
		targetView string
		resetKind  bool
	}
}

func newFakeUIViewController(windowAvail, synced bool, activeView string) *fakeUIViewController {
	return &fakeUIViewController{
		syncOK: windowAvail && synced,
		state: UIViewState{
			WindowAvailable: windowAvail,
			StateSynced:     synced,
			ActiveView:      activeView,
			Library:         emptyUILibraryFilterState(),
			Gallery:         emptyUIGalleryFilterState(),
		},
	}
}

func (f *fakeUIViewController) GetViewState() UIViewState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.state
}

func (f *fakeUIViewController) ApplyFilter(targetView string, criteria UIFilterCriteria) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.appliedCalls = append(f.appliedCalls, struct {
		targetView string
		criteria   UIFilterCriteria
	}{targetView: targetView, criteria: criteria})
	return f.syncOK
}

func (f *fakeUIViewController) ClearFilter(targetView string, resetKind bool) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.clearedCalls = append(f.clearedCalls, struct {
		targetView string
		resetKind  bool
	}{targetView: targetView, resetKind: resetKind})
	return f.syncOK
}

func newUIToolsTestServer(t *testing.T, ui *fakeUIViewController) (*core.Library, string) {
	t.Helper()
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: t.TempDir(),
		Fetcher: remote.NewFetcher(),
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	srv, err := NewServer(Options{
		Version: "test-ui",
		Library: rt.Core(),
		UI:      ui,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)
	return rt.Core(), "http://" + st.ListenAddr + "/mcp"
}

func writeTinyPNG(t *testing.T, path string) {
	t.Helper()
	// Minimal valid 1x1 PNG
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
	if err := os.WriteFile(path, pngBytes, 0o644); err != nil {
		t.Fatalf("write tiny png: %v", err)
	}
}

func TestUITools_GetApplyClearAndRouting(t *testing.T) {
	ui := newFakeUIViewController(true, true, "gallery")
	lib, endpoint := newUIToolsTestServer(t, ui)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	tmpDir := t.TempDir()
	imgPath := filepath.Join(tmpDir, "hero.png")
	docPath := filepath.Join(tmpDir, "spec.pdf")
	writeTinyPNG(t, imgPath)
	if err := os.WriteFile(docPath, []byte("%PDF-1.4\n"), 0o644); err != nil {
		t.Fatalf("write doc: %v", err)
	}

	if _, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Hero Banner",
		Kind:         storage.SourceTypeFile,
		Location:     imgPath,
		Tags:         []string{"design", "banner"},
	}); err != nil {
		t.Fatalf("create image: %v", err)
	}
	if _, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Architecture Spec",
		Kind:         storage.SourceTypeFile,
		Location:     docPath,
		Tags:         []string{"design"},
	}); err != nil {
		t.Fatalf("create doc: %v", err)
	}

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-ui-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer func() { _ = session.Close() }()

	// 1. ui_get_view_state
	getRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: "ui_get_view_state"})
	if err != nil || getRes.IsError {
		t.Fatalf("ui_get_view_state failed: err=%v res=%+v", err, getRes)
	}
	var stOut UIGetViewStateOutput
	if err := json.Unmarshal([]byte(getRes.Content[0].(*mcpSDK.TextContent).Text), &stOut); err != nil {
		t.Fatalf("unmarshal view state: %v", err)
	}
	if !stOut.WindowAvailable || !stOut.StateSynced || stOut.ActiveView != "gallery" {
		t.Fatalf("unexpected view state: %+v", stOut)
	}

	// 2. ui_apply_filter auto routes to gallery when activeView=gallery & compatible
	applyRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "ui_apply_filter",
		Arguments: map[string]any{
			"tags": []string{"design"},
		},
	})
	if err != nil || applyRes.IsError {
		t.Fatalf("ui_apply_filter auto gallery failed: err=%v res=%+v", err, applyRes)
	}
	var applyOut UIApplyFilterOutput
	if err := json.Unmarshal([]byte(applyRes.Content[0].(*mcpSDK.TextContent).Text), &applyOut); err != nil {
		t.Fatalf("unmarshal apply out: %v", err)
	}
	if applyOut.AppliedView != "gallery" || !applyOut.SyncedToWindow {
		t.Fatalf("expected gallery + syncedToWindow=true, got %+v", applyOut)
	}
	if !applyOut.AppliedCriteria.GalleryOnly || applyOut.AppliedCriteria.SourceTypeScope != "preferred" {
		t.Fatalf("expected galleryOnly=true & sourceTypeScope=preferred, got %+v", applyOut.AppliedCriteria)
	}
	if applyOut.AppliedCriteria.Available != nil {
		t.Fatalf("expected appliedCriteria.available=nil when omitted, got %v", *applyOut.AppliedCriteria.Available)
	}
	if applyOut.MatchedTotal != 1 || len(applyOut.Items) != 1 || applyOut.Items[0].Title != "Hero Banner" {
		t.Fatalf("expected 1 gallery match (Hero Banner), got total=%d items=%+v", applyOut.MatchedTotal, applyOut.Items)
	}

	// 3a. Explicit targetView=gallery now supports sortBy=tag_name
	tagSortRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "ui_apply_filter",
		Arguments: map[string]any{
			"targetView": "gallery",
			"sortBy":     "tag_name",
		},
	})
	if err != nil || tagSortRes.IsError {
		t.Fatalf("expected gallery + tag_name to succeed, got err=%v res=%+v", err, tagSortRes)
	}

	// 3b. Explicit targetView=gallery with incompatible criteria (kind=document, multi-select kinds, available=false) -> invalid_argument
	for _, badArgs := range []map[string]any{
		{"targetView": "gallery", "kind": "document"},
		{"targetView": "gallery", "kinds": []string{"image", "video"}},
		{"targetView": "gallery", "available": false},
	} {
		badRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "ui_apply_filter",
			Arguments: badArgs,
		})
		if err != nil || !badRes.IsError || decodeToolError(t, badRes).Code != "invalid_argument" {
			t.Fatalf("expected invalid_argument for gallery + %v, got err=%v res=%+v", badArgs, err, badRes)
		}
	}

	// 3c. Library multi-select kinds returns non-null kinds and matches union
	multiRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "ui_apply_filter",
		Arguments: map[string]any{
			"targetView": "library",
			"kinds":      []string{"image", "document"},
		},
	})
	if err != nil || multiRes.IsError {
		t.Fatalf("ui_apply_filter library multi-kinds failed: err=%v res=%+v", err, multiRes)
	}
	var multiOut UIApplyFilterOutput
	if err := json.Unmarshal([]byte(multiRes.Content[0].(*mcpSDK.TextContent).Text), &multiOut); err != nil {
		t.Fatalf("unmarshal multiOut: %v", err)
	}
	if multiOut.AppliedView != "library" || multiOut.MatchedTotal != 2 || multiOut.AppliedCriteria.Kind != "" || len(multiOut.AppliedCriteria.Kinds) != 2 {
		t.Fatalf("unexpected multi-kinds output: %+v", multiOut)
	}

	// 4. previewLimit=0 returns matchedTotal without items and hasMore=true
	zeroRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "ui_apply_filter",
		Arguments: map[string]any{
			"targetView":   "library",
			"tags":         []string{"design"},
			"previewLimit": 0,
		},
	})
	if err != nil || zeroRes.IsError {
		t.Fatalf("ui_apply_filter previewLimit=0 failed: err=%v res=%+v", err, zeroRes)
	}
	var zeroOut UIApplyFilterOutput
	_ = json.Unmarshal([]byte(zeroRes.Content[0].(*mcpSDK.TextContent).Text), &zeroOut)
	if zeroOut.AppliedView != "library" || zeroOut.MatchedTotal != 2 || len(zeroOut.Items) != 0 || !zeroOut.HasMore {
		t.Fatalf("unexpected previewLimit=0 output: %+v", zeroOut)
	}
	if zeroOut.AppliedCriteria.GalleryOnly || zeroOut.AppliedCriteria.SourceTypeScope != "any" {
		t.Fatalf("expected library sourceTypeScope=any & galleryOnly=false, got %+v", zeroOut.AppliedCriteria)
	}

	// 5. previewLimit out of bounds -> invalid_argument
	for _, badLimit := range []int{-1, 51} {
		oobRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "ui_apply_filter",
			Arguments: map[string]any{"previewLimit": badLimit},
		})
		if err != nil || !oobRes.IsError || decodeToolError(t, oobRes).Code != "invalid_argument" {
			t.Fatalf("expected invalid_argument for previewLimit=%d, got err=%v res=%+v", badLimit, err, oobRes)
		}
	}

	// 6. ui_clear_filter with targetView=current resolves to gallery
	clearRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "ui_clear_filter",
		Arguments: map[string]any{"resetKind": true},
	})
	if err != nil || clearRes.IsError {
		t.Fatalf("ui_clear_filter failed: err=%v res=%+v", err, clearRes)
	}
	var clearOut UIClearFilterOutput
	_ = json.Unmarshal([]byte(clearRes.Content[0].(*mcpSDK.TextContent).Text), &clearOut)
	if !clearOut.SyncedToWindow || len(clearOut.ClearedViews) != 1 || clearOut.ClearedViews[0] != "gallery" {
		t.Fatalf("unexpected clear output: %+v", clearOut)
	}

	// 7. Unsynced window: ui_clear_filter returns clearedViews=[] and syncedToWindow=false
	ui.mu.Lock()
	ui.syncOK = false
	ui.state.StateSynced = false
	ui.mu.Unlock()

	unsyncedClear, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "ui_clear_filter",
		Arguments: map[string]any{"targetView": "all"},
	})
	if err != nil || unsyncedClear.IsError {
		t.Fatalf("unsynced ui_clear_filter failed: err=%v res=%+v", err, unsyncedClear)
	}
	var unsyncedOut UIClearFilterOutput
	_ = json.Unmarshal([]byte(unsyncedClear.Content[0].(*mcpSDK.TextContent).Text), &unsyncedOut)
	if unsyncedOut.SyncedToWindow || len(unsyncedOut.ClearedViews) != 0 {
		t.Fatalf("expected syncedToWindow=false and clearedViews=[], got %+v", unsyncedOut)
	}
}

func TestToResourceSummaryDTO_AggregateAvailability(t *testing.T) {
	view := core.ResourceView{
		Resource: storage.ResourceModel{ID: "r1", Title: "Dual Source"},
		Kind:     "file",
		Sources: []storage.SourceModel{
			{ID: "s1", Type: storage.SourceTypeFile, Location: "/missing.txt", IsPreferred: true, Available: false},
			{ID: "s2", Type: storage.SourceTypeURL, Location: "https://example.com", IsPreferred: false, Available: true},
		},
	}
	dto := toResourceSummaryDTO(view)
	if !dto.Available {
		t.Fatalf("expected aggregate Available=true when backup source is available, got false")
	}
}

func TestNormalizeKindsPairAndAutoRouting(t *testing.T) {
	single, list := NormalizeKindsPair("image", nil)
	if single != "image" || len(list) != 1 || list[0] != "image" {
		t.Fatalf("unexpected single kind result: single=%q list=%v", single, list)
	}

	single, list = NormalizeKindsPair("image", []string{"video", "IMAGE"})
	if single != "" || len(list) != 2 || list[0] != "image" || list[1] != "video" {
		t.Fatalf("unexpected multi kind result: single=%q list=%v", single, list)
	}

	single, list = NormalizeKindsPair("", nil)
	if single != "" || list == nil || len(list) != 0 {
		t.Fatalf("expected non-nil empty list, got single=%q list=%#v", single, list)
	}

	// resolveAutoTargetView: ActiveView priority preserved
	libSynced := UIViewState{StateSynced: true, ActiveView: "library"}
	if got := resolveAutoTargetView(libSynced, UIFilterCriteria{Kind: "image", Kinds: []string{"image"}}, true); got != "library" {
		t.Fatalf("expected active library view to stay library, got %q", got)
	}
	// unsynced single gallery kind -> gallery
	unsynced := UIViewState{StateSynced: false, ActiveView: "other"}
	if got := resolveAutoTargetView(unsynced, UIFilterCriteria{Kind: "video", Kinds: []string{"video"}}, true); got != "gallery" {
		t.Fatalf("expected single gallery kind to route to gallery, got %q", got)
	}
	// unsynced multi-kinds -> library
	if got := resolveAutoTargetView(unsynced, UIFilterCriteria{Kinds: []string{"image", "video"}}, false); got != "library" {
		t.Fatalf("expected multi-kinds to route to library, got %q", got)
	}
}
