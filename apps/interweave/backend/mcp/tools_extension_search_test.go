package mcp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func TestMCP_SearchResourcesExtensionOriginAndExtensionID(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	db, err := storage.Open(filepath.Join(tmpDir, "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	lib := core.NewLibrary(db, remote.NewFetcher())

	writeFile := func(name string) string {
		t.Helper()
		p := filepath.Join(tmpDir, name)
		if err := os.WriteFile(p, []byte(name), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		return p
	}

	extARes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Ext Alpha Note",
		Kind:         storage.SourceTypeFile,
		Location:     writeFile("ext_alpha.txt"),
	})
	if err != nil {
		t.Fatalf("create extA: %v", err)
	}
	extBRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Ext Beta Note",
		Kind:         storage.SourceTypeFile,
		Location:     writeFile("ext_beta.txt"),
	})
	if err != nil {
		t.Fatalf("create extB: %v", err)
	}
	rssRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "RSS Article",
		Kind:         storage.SourceTypeFile,
		Location:     writeFile("rss_article.txt"),
	})
	if err != nil {
		t.Fatalf("create rssRes: %v", err)
	}
	manualRes, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "Manual Note",
		Kind:         storage.SourceTypeFile,
		Location:     writeFile("manual.txt"),
	})
	if err != nil {
		t.Fatalf("create manualRes: %v", err)
	}

	now := time.Now().UnixMilli()
	extStore := storage.ExtensionStore{}
	for _, item := range []struct {
		resourceID  string
		extensionID string
	}{
		{extARes.Resource.ID, "ext-alpha"},
		{extBRes.Resource.ID, "ext-beta"},
	} {
		if err := extStore.InsertOriginOrIgnore(ctx, db.SqlDB(), storage.ExtensionResourceOriginModel{
			ResourceID:  item.resourceID,
			ExtensionID: item.extensionID,
			UserEdited:  false,
			CreatedAt:   now,
		}); err != nil {
			t.Fatalf("insert extension origin: %v", err)
		}
	}

	// 插入最小 RSS 订阅与 rss_resource_meta 记录，验证 extension 与 rss 互不干扰。
	if _, err := db.SqlDB().ExecContext(ctx, `
		INSERT INTO tags (id, name, created_at) VALUES ('tag-rss', 'rss-feed', ?)
	`, now); err != nil {
		t.Fatalf("insert rss tag: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `
		INSERT INTO rss_feeds (id, feed_url, title, site_url, tag_id, enabled, poll_interval_sec, initial_limit, status, created_at, updated_at)
		VALUES ('feed-1', 'https://example.com/feed.xml', 'Example Feed', 'https://example.com', 'tag-rss', 1, 1800, 50, 'active', ?, ?)
	`, now, now); err != nil {
		t.Fatalf("insert rss feed: %v", err)
	}
	if _, err := db.SqlDB().ExecContext(ctx, `
		INSERT INTO rss_resource_meta (resource_id, feed_id, user_edited) VALUES (?, 'feed-1', 0)
	`, rssRes.Resource.ID); err != nil {
		t.Fatalf("insert rss_resource_meta: %v", err)
	}

	srv, err := NewServer(Options{
		Version:        "test",
		Library:        lib,
		DBMaxOpenConns: 1,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)
	endpoint := "http://" + st.ListenAddr + "/mcp"

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "ext-search-test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	search := func(args map[string]any) SearchResourcesOutput {
		t.Helper()
		res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
			Name:      "library_search_resources",
			Arguments: args,
		})
		if err != nil {
			t.Fatalf("CallTool(library_search_resources): %v", err)
		}
		if res.IsError {
			t.Fatalf("unexpected tool error: %+v", res.Content)
		}
		var out SearchResourcesOutput
		if len(res.Content) == 0 {
			t.Fatalf("empty tool response")
		}
		tc, ok := res.Content[0].(*mcpSDK.TextContent)
		if !ok {
			t.Fatalf("expected TextContent, got %T", res.Content[0])
		}
		if err := json.Unmarshal([]byte(tc.Text), &out); err != nil {
			t.Fatalf("unmarshal SearchResourcesOutput: %v", err)
		}
		return out
	}

	// 1. origin: "extension" 只命中 ext-alpha 与 ext-beta
	out := search(map[string]any{"origin": "extension"})
	if out.Total != 2 {
		t.Fatalf("expected 2 extension resources, got %d", out.Total)
	}
	for _, item := range out.Items {
		if item.IngestionOrigin != "extension" {
			t.Fatalf("expected ingestionOrigin=extension, got %q", item.IngestionOrigin)
		}
		if item.ID == rssRes.Resource.ID || item.ID == manualRes.Resource.ID {
			t.Fatalf("unexpected non-extension resource %s in extension search", item.ID)
		}
	}

	// 2. origin: "extension" + extensionId: "ext-alpha" 精确命中
	out = search(map[string]any{
		"origin":      "extension",
		"extensionId": "  ext-alpha ",
	})
	if out.Total != 1 || out.Items[0].ID != extARes.Resource.ID {
		t.Fatalf("expected only extARes, got total=%d items=%+v", out.Total, out.Items)
	}

	// 3. origin: "rss" 只命中 rssRes，不命中 extension 资源
	out = search(map[string]any{"origin": "rss"})
	if out.Total != 1 || out.Items[0].ID != rssRes.Resource.ID {
		t.Fatalf("expected only rssRes, got total=%d items=%+v", out.Total, out.Items)
	}

	// 4. 全选 origins + extensionId 组合过滤
	out = search(map[string]any{
		"origins":     []string{"manual", "sync_folder", "rss", "extension"},
		"extensionId": "ext-beta",
	})
	if out.Total != 1 || out.Items[0].ID != extBRes.Resource.ID {
		t.Fatalf("expected only extBRes with all origins + extensionId, got total=%d items=%+v", out.Total, out.Items)
	}
}
