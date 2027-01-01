package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"go/parser"
	"go/token"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

func newFullTestServer(t *testing.T) (*Server, *core.Library, string) {
	t.Helper()
	dataDir := t.TempDir()
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: dataDir,
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	srv, err := NewServer(Options{
		Version:        "test",
		Library:        rt.Core(),
		Sync:           rt.SyncCoordinator(),
		DBMaxOpenConns: rt.DBMaxOpenConns(),
		ReadSettings: func() SettingsSnapshot {
			return SettingsSnapshot{
				Locale:        "zh-CN",
				Appearance:    "dark",
				Accent:        "#0088fe",
				ReducedMotion: false,
				Zoom:          100,
			}
		},
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)
	endpoint := "http://" + st.ListenAddr + "/mcp"
	return srv, rt.Core(), endpoint
}

func decodeToolError(t *testing.T, res *mcpSDK.CallToolResult) toolErrorPayload {
	t.Helper()
	if !res.IsError {
		t.Fatalf("expected IsError=true, got false: %+v", res.Content)
	}
	tc, ok := res.Content[0].(*mcpSDK.TextContent)
	if !ok {
		t.Fatalf("expected TextContent, got %T", res.Content[0])
	}
	var payload toolErrorPayload
	if err := json.Unmarshal([]byte(tc.Text), &payload); err != nil {
		t.Fatalf("unmarshal error payload %q: %v", tc.Text, err)
	}
	return payload
}

func TestPR1_All27ToolsAndExplicitAnnotationsSnapshot(t *testing.T) {
	_, _, endpoint := newFullTestServer(t)

	ctx := context.Background()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	listRes, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools: %v", err)
	}

	expectedTools := map[string]struct {
		readOnly    bool
		destructive bool
		idempotent  bool
		openWorld   bool
	}{
		// Read (7)
		"library_search_resources":           {true, false, true, false},
		"library_get_resource":               {true, false, true, false},
		"library_get_resources_by_ids":       {true, false, true, false},
		"library_find_resources_by_location": {true, false, true, false},
		"library_list_tags":                  {true, false, true, false},
		"library_suggest_tags":               {true, false, true, false},
		"library_get_global_map":             {true, false, true, false},
		"library_get_local_map":              {true, false, true, false},
		"library_get_bridge_resources":       {true, false, true, false},
		// Settings read (1)
		"settings_get": {true, false, true, false},
		// Resource & Source write (9)
		"library_create_resource":        {false, false, false, true},
		"library_batch_create_resources": {false, false, false, true},
		"library_update_resource":        {false, true, false, false},
		"library_delete_resource":        {false, true, false, false},
		"library_add_source":             {false, false, false, true},
		"library_replace_source":         {false, true, false, true},
		"library_set_preferred_source":   {false, false, true, false},
		"library_remove_source":          {false, true, false, false},
		"library_refresh_source":         {false, false, true, true},
		"library_probe_url_source":       {false, false, true, true},
		"library_batch_add_tags":         {false, false, true, false},
		"library_batch_remove_tags":      {false, false, true, false},
		"library_batch_delete_resources": {false, true, true, false},
		"library_batch_restore_sources":  {false, true, false, true},
		"library_delete_tag":             {false, true, false, false},
		"library_rename_tag":             {false, false, true, false},
		"library_merge_tags":             {false, true, false, false},
		// Sync (10)
		"sync_list_folders":                  {true, false, true, false},
		"sync_prescan_folder":                {true, false, true, false},
		"sync_add_folder":                    {false, false, false, false},
		"sync_set_folder_enabled":            {false, false, true, false},
		"sync_retry_folder":                  {false, false, true, false},
		"sync_remove_folder":                 {false, true, false, false},
		"sync_add_exclusion":                 {false, false, true, false},
		"sync_batch_add_exclusion_paths":     {false, false, true, false},
		"sync_remove_exclusion":              {false, true, false, false},
		"sync_clear_deleted_file_exclusions": {false, true, true, false},
		"sync_confirm_folder_mass_delete":    {false, true, false, false},
	}

	if len(listRes.Tools) != len(expectedTools) {
		names := make([]string, len(listRes.Tools))
		for i, tool := range listRes.Tools {
			names[i] = tool.Name
		}
		t.Fatalf("expected %d tools, got %d: %v", len(expectedTools), len(listRes.Tools), names)
	}

	for _, tool := range listRes.Tools {
		want, ok := expectedTools[tool.Name]
		if !ok {
			t.Errorf("unexpected tool %q", tool.Name)
			continue
		}
		if tool.Annotations == nil {
			t.Errorf("tool %q missing Annotations", tool.Name)
			continue
		}
		if tool.Annotations.DestructiveHint == nil || tool.Annotations.OpenWorldHint == nil {
			t.Errorf("tool %q must explicitly set DestructiveHint and OpenWorldHint", tool.Name)
			continue
		}
		if tool.Annotations.ReadOnlyHint != want.readOnly ||
			*tool.Annotations.DestructiveHint != want.destructive ||
			tool.Annotations.IdempotentHint != want.idempotent ||
			*tool.Annotations.OpenWorldHint != want.openWorld {
			t.Errorf("tool %q annotations mismatch: got (%v,%v,%v,%v), want (%v,%v,%v,%v)",
				tool.Name,
				tool.Annotations.ReadOnlyHint, *tool.Annotations.DestructiveHint, tool.Annotations.IdempotentHint, *tool.Annotations.OpenWorldHint,
				want.readOnly, want.destructive, want.idempotent, want.openWorld,
			)
		}
	}
}

func TestPR1_EndToEndWriteAndSyncTools(t *testing.T) {
	_, _, endpoint := newFullTestServer(t)

	ctx := context.Background()
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	workDir := t.TempDir()
	f1 := filepath.Join(workDir, "one.txt")
	f2 := filepath.Join(workDir, "two.txt")
	f3 := filepath.Join(workDir, "three.txt")
	for _, p := range []string{f1, f2, f3} {
		if err := os.WriteFile(p, []byte("data"), 0o644); err != nil {
			t.Fatalf("write %s: %v", p, err)
		}
	}

	// 1. library_create_resource
	createRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_create_resource",
		Arguments: map[string]any{
			"sourceType": "file",
			"location":   f1,
			"title":      "Doc One",
			"note":       "hello",
			"tags":       []string{"work"},
		},
	})
	if err != nil || createRes.IsError {
		t.Fatalf("library_create_resource failed: err=%v res=%+v", err, createRes)
	}
	var created ResourceDetailDTO
	if err := json.Unmarshal([]byte(createRes.Content[0].(*mcpSDK.TextContent).Text), &created); err != nil {
		t.Fatalf("unmarshal created: %v", err)
	}
	if created.ID == "" || created.PreferredSourceID == "" || created.Title != "Doc One" {
		t.Fatalf("unexpected created DTO: %+v", created)
	}

	// Duplicate location -> conflict with existingResourceId
	dupRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_create_resource",
		Arguments: map[string]any{
			"sourceType": "file",
			"location":   f1,
		},
	})
	if err != nil {
		t.Fatalf("dup call: %v", err)
	}
	dupErr := decodeToolError(t, dupRes)
	if dupErr.Code != "conflict" || dupErr.Details["existingResourceId"] != created.ID {
		t.Fatalf("expected conflict with existingResourceId=%s, got %+v", created.ID, dupErr)
	}

	// 2. library_update_resource
	updRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_update_resource",
		Arguments: map[string]any{
			"id":      created.ID,
			"title":   "Doc One Updated",
			"addTags": []string{"urgent"},
		},
	})
	if err != nil || updRes.IsError {
		t.Fatalf("library_update_resource failed: err=%v res=%+v", err, updRes)
	}

	// 3. library_add_source + library_set_preferred_source + library_remove_source (auto-promote & last-source guard)
	addSrcRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_add_source",
		Arguments: map[string]any{
			"resourceId": created.ID,
			"sourceType": "file",
			"location":   f2,
		},
	})
	if err != nil || addSrcRes.IsError {
		t.Fatalf("library_add_source failed: err=%v res=%+v", err, addSrcRes)
	}
	var withTwo ResourceDetailDTO
	_ = json.Unmarshal([]byte(addSrcRes.Content[0].(*mcpSDK.TextContent).Text), &withTwo)
	if len(withTwo.Sources) != 2 {
		t.Fatalf("expected 2 sources, got %d", len(withTwo.Sources))
	}

	// Remove preferred source -> remaining source promoted automatically
	rmSrcRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_remove_source",
		Arguments: map[string]any{
			"sourceId": withTwo.PreferredSourceID,
		},
	})
	if err != nil || rmSrcRes.IsError {
		t.Fatalf("library_remove_source failed: err=%v res=%+v", err, rmSrcRes)
	}
	var afterRm ResourceDetailDTO
	_ = json.Unmarshal([]byte(rmSrcRes.Content[0].(*mcpSDK.TextContent).Text), &afterRm)
	if len(afterRm.Sources) != 1 || afterRm.PreferredSourceID != afterRm.Sources[0].ID {
		t.Fatalf("expected remaining source promoted, got %+v", afterRm)
	}

	// Removing last source -> constraint_violation
	rmLastRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_remove_source",
		Arguments: map[string]any{
			"sourceId": afterRm.PreferredSourceID,
		},
	})
	if err != nil {
		t.Fatalf("rm last call: %v", err)
	}
	if errPayload := decodeToolError(t, rmLastRes); errPayload.Code != "constraint_violation" {
		t.Fatalf("expected constraint_violation, got %+v", errPayload)
	}

	// 4. library_suggest_tags
	sugRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_suggest_tags",
		Arguments: map[string]any{"query": "urg"},
	})
	if err != nil || sugRes.IsError {
		t.Fatalf("library_suggest_tags failed: err=%v res=%+v", err, sugRes)
	}

	// 5. library_batch_create_resources (partial failure IsError=false)
	batchRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_batch_create_resources",
		Arguments: map[string]any{
			"items": []map[string]any{
				{"sourceType": "file", "location": f3},
				{"sourceType": "file", "location": f2},                       // duplicate -> skipped
				{"sourceType": "url", "location": "http://127.0.0.1:9/ssrf"}, // SSRF -> failed
			},
		},
	})
	if err != nil || batchRes.IsError {
		t.Fatalf("library_batch_create_resources should return IsError=false on partial failure: err=%v res=%+v", err, batchRes)
	}
	var batchOut BatchCreateResourcesOutput
	_ = json.Unmarshal([]byte(batchRes.Content[0].(*mcpSDK.TextContent).Text), &batchOut)
	if len(batchOut.Created) != 1 || len(batchOut.Skipped) != 1 || len(batchOut.Failed) != 1 {
		t.Fatalf("unexpected batch output: %+v", batchOut)
	}

	// 6. Sync folder lifecycle via MCP
	syncDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(syncDir, "synced.md"), []byte("# hi"), 0o644); err != nil {
		t.Fatalf("write synced.md: %v", err)
	}

	prescanRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_prescan_folder",
		Arguments: map[string]any{"rootPath": syncDir},
	})
	if err != nil || prescanRes.IsError {
		t.Fatalf("sync_prescan_folder failed: err=%v res=%+v", err, prescanRes)
	}

	addFolderRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_add_folder",
		Arguments: map[string]any{"rootPath": syncDir},
	})
	if err != nil || addFolderRes.IsError {
		t.Fatalf("sync_add_folder failed: err=%v res=%+v", err, addFolderRes)
	}
	var folder SyncFolderDTO
	_ = json.Unmarshal([]byte(addFolderRes.Content[0].(*mcpSDK.TextContent).Text), &folder)
	if folder.FolderID == "" {
		t.Fatalf("expected non-empty folderId")
	}

	addExclRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "sync_add_exclusion",
		Arguments: map[string]any{
			"folderId": folder.FolderID,
			"kind":     "glob",
			"pattern":  "*.tmp",
		},
	})
	if err != nil || addExclRes.IsError {
		t.Fatalf("sync_add_exclusion failed: err=%v res=%+v", err, addExclRes)
	}
	var folderWithExcl SyncFolderDTO
	_ = json.Unmarshal([]byte(addExclRes.Content[0].(*mcpSDK.TextContent).Text), &folderWithExcl)
	if len(folderWithExcl.Exclusions) != 1 {
		t.Fatalf("expected 1 exclusion, got %+v", folderWithExcl.Exclusions)
	}

	rmExclRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_remove_exclusion",
		Arguments: map[string]any{"exclusionId": folderWithExcl.Exclusions[0].ExclusionID},
	})
	if err != nil || rmExclRes.IsError {
		t.Fatalf("sync_remove_exclusion failed: err=%v res=%+v", err, rmExclRes)
	}

	disableRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_set_folder_enabled",
		Arguments: map[string]any{"folderId": folder.FolderID, "enabled": false},
	})
	if err != nil || disableRes.IsError {
		t.Fatalf("sync_set_folder_enabled failed: err=%v res=%+v", err, disableRes)
	}

	rmFolderRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_remove_folder",
		Arguments: map[string]any{"folderId": folder.FolderID},
	})
	if err != nil || rmFolderRes.IsError {
		t.Fatalf("sync_remove_folder failed: err=%v res=%+v", err, rmFolderRes)
	}

	// 7. library_delete_resource
	delRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_delete_resource",
		Arguments: map[string]any{"id": created.ID},
	})
	if err != nil || delRes.IsError {
		t.Fatalf("library_delete_resource failed: err=%v res=%+v", err, delRes)
	}
}

func TestADR0008_ZeroWailsImportsInMCPAndCore(t *testing.T) {
	dirs := []string{
		".",
		filepath.Join("..", "library"),
		filepath.Join("..", "library", "core"),
	}
	fileSet := token.NewFileSet()
	for _, dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatalf("read dir %s: %v", dir, err)
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".go") {
				continue
			}
			fullPath := filepath.Join(dir, entry.Name())
			parsed, err := parser.ParseFile(fileSet, fullPath, nil, parser.ImportsOnly)
			if err != nil {
				t.Fatalf("parse %s: %v", fullPath, err)
			}
			for _, imp := range parsed.Imports {
				val := strings.Trim(imp.Path.Value, `"`)
				if strings.Contains(val, "github.com/wailsapp/wails") {
					t.Errorf("ADR-0007 violation: %s imports %q", fullPath, val)
				}
			}
		}
	}
}

// Keep unused import check happy if storage is referenced only in types.
var _ = storage.SourceTypeFile

func pickFreePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("pick free port: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func waitForState(t *testing.T, srv *Server, want State) Status {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		st := srv.Status()
		if st.State == want {
			return st
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for MCP state %s (last=%+v)", want, srv.Status())
	return Status{}
}

func TestWriteAndSyncTools_RemainingToolsAndErrorPaths(t *testing.T) {
	srv, lib, endpoint := newFullTestServer(t)
	_ = lib
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{
		Endpoint: endpoint,
	}, nil)
	if err != nil {
		t.Fatalf("connect mcp client: %v", err)
	}
	defer func() { _ = session.Close() }()

	tmpDir := t.TempDir()
	f1 := filepath.Join(tmpDir, "one.txt")
	f2 := filepath.Join(tmpDir, "two.txt")
	f3 := filepath.Join(tmpDir, "three.txt")
	for _, f := range []string{f1, f2, f3} {
		if err := os.WriteFile(f, []byte("data"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	createRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_create_resource",
		Arguments: map[string]any{"sourceType": "file", "location": f1, "title": "One"},
	})
	if err != nil || createRes.IsError {
		t.Fatalf("create failed: err=%v res=%+v", err, createRes)
	}
	var resDTO ResourceDetailDTO
	_ = json.Unmarshal([]byte(createRes.Content[0].(*mcpSDK.TextContent).Text), &resDTO)

	addSrcRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_add_source",
		Arguments: map[string]any{"resourceId": resDTO.ID, "sourceType": "file", "location": f2},
	})
	if err != nil || addSrcRes.IsError {
		t.Fatalf("add_source failed: err=%v res=%+v", err, addSrcRes)
	}
	var withTwo ResourceDetailDTO
	_ = json.Unmarshal([]byte(addSrcRes.Content[0].(*mcpSDK.TextContent).Text), &withTwo)
	secondSrcID := withTwo.Sources[1].ID

	prefRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_set_preferred_source",
		Arguments: map[string]any{"resourceId": resDTO.ID, "sourceId": secondSrcID},
	})
	if err != nil || prefRes.IsError {
		t.Fatalf("set_preferred_source failed: err=%v res=%+v", err, prefRes)
	}

	repRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_replace_source",
		Arguments: map[string]any{"sourceId": secondSrcID, "location": f3},
	})
	if err != nil || repRes.IsError {
		t.Fatalf("replace_source failed: err=%v res=%+v", err, repRes)
	}

	refRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_refresh_source",
		Arguments: map[string]any{"sourceId": secondSrcID},
	})
	if err != nil || refRes.IsError {
		t.Fatalf("refresh_source failed: err=%v res=%+v", err, refRes)
	}

	emptyTitleRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_update_resource",
		Arguments: map[string]any{"id": resDTO.ID, "title": "   "},
	})
	if err != nil || !emptyTitleRes.IsError {
		t.Fatalf("expected IsError for empty title, got err=%v res=%+v", err, emptyTitleRes)
	}
	var errPayload toolErrorPayload
	_ = json.Unmarshal([]byte(emptyTitleRes.Content[0].(*mcpSDK.TextContent).Text), &errPayload)
	if errPayload.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for empty title, got %q", errPayload.Code)
	}

	overDir := t.TempDir()
	for i := 0; i < 101; i++ {
		_ = os.WriteFile(filepath.Join(overDir, fmt.Sprintf("f-%03d.txt", i)), []byte("x"), 0o644)
	}
	overRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "library_batch_create_resources",
		Arguments: map[string]any{
			"items": []map[string]any{{"sourceType": "file", "location": overDir}},
		},
	})
	if err != nil || !overRes.IsError {
		t.Fatalf("expected IsError for >100 items, got err=%v res=%+v", err, overRes)
	}
	_ = json.Unmarshal([]byte(overRes.Content[0].(*mcpSDK.TextContent).Text), &errPayload)
	if errPayload.Code != "limit_exceeded" {
		t.Fatalf("expected limit_exceeded, got %q", errPayload.Code)
	}

	badPrescanRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "sync_prescan_folder",
		Arguments: map[string]any{
			"rootPath":   tmpDir,
			"exclusions": []map[string]any{{"kind": "glob", "pattern": "   "}},
		},
	})
	if err != nil || !badPrescanRes.IsError {
		t.Fatalf("expected IsError for empty exclusion pattern")
	}
	_ = json.Unmarshal([]byte(badPrescanRes.Content[0].(*mcpSDK.TextContent).Text), &errPayload)
	if errPayload.Code != "invalid_argument" {
		t.Fatalf("expected invalid_argument for empty exclusion pattern, got %q", errPayload.Code)
	}

	missingExclRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_remove_exclusion",
		Arguments: map[string]any{"exclusionId": "nonexistent-excl-id"},
	})
	if err != nil || !missingExclRes.IsError {
		t.Fatalf("expected IsError for missing exclusionId")
	}
	_ = json.Unmarshal([]byte(missingExclRes.Content[0].(*mcpSDK.TextContent).Text), &errPayload)
	if errPayload.Code != "not_found" {
		t.Fatalf("expected not_found for missing exclusionId, got %q", errPayload.Code)
	}

	syncDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(syncDir, "sync.txt"), []byte("s"), 0o644)
	addFolderRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_add_folder",
		Arguments: map[string]any{"rootPath": syncDir},
	})
	if err != nil || addFolderRes.IsError {
		t.Fatalf("sync_add_folder failed: err=%v res=%+v", err, addFolderRes)
	}
	var folderDTO SyncFolderDTO
	_ = json.Unmarshal([]byte(addFolderRes.Content[0].(*mcpSDK.TextContent).Text), &folderDTO)

	retryRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_retry_folder",
		Arguments: map[string]any{"folderId": folderDTO.FolderID},
	})
	if err != nil || retryRes.IsError {
		t.Fatalf("sync_retry_folder failed: err=%v res=%+v", err, retryRes)
	}

	clearExclRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_clear_deleted_file_exclusions",
		Arguments: map[string]any{"folderId": folderDTO.FolderID},
	})
	if err != nil || clearExclRes.IsError {
		t.Fatalf("sync_clear_deleted_file_exclusions failed: err=%v res=%+v", err, clearExclRes)
	}

	confirmRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "sync_confirm_folder_mass_delete",
		Arguments: map[string]any{"folderId": folderDTO.FolderID, "recoveryGeneration": 1},
	})
	if err != nil {
		t.Fatalf("sync_confirm_folder_mass_delete transport err: %v", err)
	}
	_ = confirmRes

	nextPort := pickFreePort(t)
	srv.Reconcile(true, nextPort)
	waitForState(t, srv, StateRunning)
	srv.Reconcile(false, nextPort)
	waitForState(t, srv, StateStopped)
}

func TestRedactLocationIfURL_StripsUserinfo(t *testing.T) {
	got := redactLocationIfURL("https://alice:supersecret@example.com/path?a=1")
	if strings.Contains(got, "supersecret") || strings.Contains(got, "alice") {
		t.Fatalf("expected userinfo stripped, got %q", got)
	}
	if got != "https://example.com/path?a=1" {
		t.Fatalf("unexpected redacted URL: %q", got)
	}
	if local := redactLocationIfURL("/tmp/alice:pass/file.png"); local != "/tmp/alice:pass/file.png" {
		t.Fatalf("local path should remain untouched, got %q", local)
	}
}
