package mcp_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

type offlineRoundTripper struct{}

func (offlineRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("offline test transport")
}

func reserveFreePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("reserve free port: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func waitForStatus(t *testing.T, srv *interweaveMCP.Server, cond func(interweaveMCP.Status) bool) interweaveMCP.Status {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		st := srv.Status()
		if cond(st) {
			return st
		}
		time.Sleep(15 * time.Millisecond)
	}
	st := srv.Status()
	t.Fatalf("timed out waiting for status condition; last status=%+v", st)
	return st
}

func setupTestLibrary(t *testing.T) (*core.Library, func()) {
	t.Helper()
	tmpDir := t.TempDir()
	db, err := storage.Open(filepath.Join(tmpDir, "library.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	offlineFetcher := remote.NewFetcher(remote.WithTransport(offlineRoundTripper{}))
	lib := core.NewLibrary(db, offlineFetcher)
	lib.SetSafeFetcher(offlineFetcher)
	return lib, func() {
		lib.StopHashBackfill()
		_ = db.Close()
	}
}

func TestEndToEndMCPToolsAndSecurityMiddleware(t *testing.T) {
	ctx := context.Background()
	lib, cleanup := setupTestLibrary(t)
	defer cleanup()

	tmpDir := t.TempDir()
	f1 := filepath.Join(tmpDir, "design.md")
	if err := os.WriteFile(f1, []byte("# Design"), 0o644); err != nil {
		t.Fatalf("write file: %v", err)
	}

	r1, err := lib.CreateResource(ctx, core.CreateResourceInput{
		InitialTitle: "MCP Architecture",
		Kind:         storage.SourceTypeFile,
		Location:     f1,
		Tags:         []string{"go", "mcp"},
	})
	if err != nil {
		t.Fatalf("create r1: %v", err)
	}
	// 写入超长备注验证 32 KiB 截断标记，并添加一个带 userinfo 的 URL 来源验证脱敏
	bigNote := strings.Repeat("x", 35*1024)
	if _, err := lib.UpdateResource(ctx, r1.Resource.ID, core.UpdateResourceInput{Note: &bigNote}); err != nil {
		t.Fatalf("update note: %v", err)
	}
	if _, err := lib.AddSource(ctx, r1.Resource.ID, storage.SourceTypeURL, "https://alice:secret@example.com/docs"); err != nil {
		t.Fatalf("add url source: %v", err)
	}

	srv, err := interweaveMCP.NewServer(interweaveMCP.Options{
		Version:        "0.1.0-test",
		Library:        lib,
		DBMaxOpenConns: 8,
		ReadSettings: func() interweaveMCP.SettingsSnapshot {
			return interweaveMCP.SettingsSnapshot{
				Locale:        "zh-CN",
				Appearance:    "dark",
				Accent:        "#0088fe",
				ReducedMotion: true,
				Zoom:          110,
			}
		},
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	defer srv.Close()

	port := reserveFreePort(t)
	srv.Reconcile(true, port)
	st := waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning && s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", port)
	})
	endpoint := "http://" + st.ListenAddr + "/mcp"

	// 1. 验证安全中间件拒绝矩阵
	httpClient := &http.Client{Timeout: 3 * time.Second}
	checkStatus := func(name string, req *http.Request, wantStatus int) {
		t.Helper()
		resp, err := httpClient.Do(req)
		if err != nil {
			t.Fatalf("%s: request failed: %v", name, err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != wantStatus {
			t.Fatalf("%s: got status %d, want %d", name, resp.StatusCode, wantStatus)
		}
		if got := resp.Header.Get("X-Content-Type-Options"); got != "nosniff" {
			t.Fatalf("%s: missing nosniff header, got %q", name, got)
		}
	}

	req404, _ := http.NewRequest(http.MethodPost, "http://"+st.ListenAddr+"/other", strings.NewReader("{}"))
	req404.Header.Set("Content-Type", "application/json")
	checkStatus("wrong path", req404, http.StatusNotFound)

	req405, _ := http.NewRequest(http.MethodGet, endpoint, nil)
	checkStatus("GET /mcp blocked", req405, http.StatusMethodNotAllowed)

	reqOriginNull, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader("{}"))
	reqOriginNull.Header.Set("Content-Type", "application/json")
	reqOriginNull.Header.Set("Origin", "null")
	checkStatus("Origin: null blocked", reqOriginNull, http.StatusForbidden)

	reqOriginEmpty, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader("{}"))
	reqOriginEmpty.Header.Set("Content-Type", "application/json")
	reqOriginEmpty.Header["Origin"] = []string{""}
	checkStatus("empty Origin header blocked", reqOriginEmpty, http.StatusForbidden)

	reqSecFetch, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader("{}"))
	reqSecFetch.Header.Set("Content-Type", "application/json")
	reqSecFetch.Header.Set("Sec-Fetch-Site", "cross-site")
	checkStatus("Sec-Fetch-Site blocked", reqSecFetch, http.StatusForbidden)

	// 非浏览器 fetch 客户端（如 Node undici）会发送 Sec-Fetch-Mode/Dest 但从不发送
	// Sec-Fetch-Site：这类请求必须放行，否则所有基于 fetch 的本地 MCP 客户端都会被误判成浏览器。
	rpcBody := `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`
	checkAllowed := func(name string, req *http.Request) {
		t.Helper()
		resp, err := httpClient.Do(req)
		if err != nil {
			t.Fatalf("%s: request failed: %v", name, err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s: got status %d, want %d", name, resp.StatusCode, http.StatusOK)
		}
	}
	for _, header := range [][2]string{
		{"Sec-Fetch-Mode", "cors"},
		{"Sec-Fetch-Dest", "empty"},
	} {
		req, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader(rpcBody))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json, text/event-stream")
		req.Header.Set(header[0], header[1])
		checkAllowed(header[0]+" without Sec-Fetch-Site allowed", req)
	}

	reqAllFetchHeaders, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader(rpcBody))
	reqAllFetchHeaders.Header.Set("Content-Type", "application/json")
	reqAllFetchHeaders.Header.Set("Accept", "application/json, text/event-stream")
	reqAllFetchHeaders.Header.Set("Sec-Fetch-Site", "cross-site")
	reqAllFetchHeaders.Header.Set("Sec-Fetch-Mode", "cors")
	reqAllFetchHeaders.Header.Set("Sec-Fetch-Dest", "empty")
	checkStatus("Sec-Fetch-Site still blocked with Mode/Dest", reqAllFetchHeaders, http.StatusForbidden)

	reqBadHost, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader("{}"))
	reqBadHost.Host = fmt.Sprintf("evil.example:%d", port)
	reqBadHost.Header.Set("Content-Type", "application/json")
	checkStatus("DNS rebinding host blocked", reqBadHost, http.StatusForbidden)

	req415, _ := http.NewRequest(http.MethodPost, endpoint, strings.NewReader("{}"))
	req415.Header.Set("Content-Type", "text/plain")
	checkStatus("non-json content-type blocked", req415, http.StatusUnsupportedMediaType)

	// 1c. 复刻 Node undici 的请求头（恒定注入 Sec-Fetch-Mode/Dest，从不带 Sec-Fetch-Site），
	// 走完整 initialize → tools/list → tools/call 链路，锁定「基于 fetch 的客户端可用」回归。
	undiciLike := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "undici-like", Version: "1.0.0"}, nil)
	undiciSession, err := undiciLike.Connect(ctx, &mcpSDK.StreamableClientTransport{
		Endpoint:   endpoint,
		HTTPClient: &http.Client{Timeout: 5 * time.Second, Transport: secFetchModeTransport{base: http.DefaultTransport}},
	}, nil)
	if err != nil {
		t.Fatalf("undici-like client.Connect: %v", err)
	}
	defer undiciSession.Close()
	undiciTools, err := undiciSession.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("undici-like ListTools: %v", err)
	}
	if len(undiciTools.Tools) == 0 {
		t.Fatalf("undici-like ListTools returned no tools")
	}
	undiciTags, err := undiciSession.CallTool(ctx, &mcpSDK.CallToolParams{Name: "library_list_tags", Arguments: map[string]any{}})
	if err != nil || undiciTags.IsError {
		t.Fatalf("undici-like library_list_tags failed: err=%v res=%+v", err, undiciTags)
	}

	// 2. 用官方 MCP Client 端到端验证 7 个只读工具
	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: endpoint}, nil)
	if err != nil {
		t.Fatalf("client.Connect: %v", err)
	}
	defer session.Close()

	toolsRes, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools: %v", err)
	}
	if len(toolsRes.Tools) != 20 {
		t.Fatalf("expected 20 library+settings tools (sync omitted), got %d", len(toolsRes.Tools))
	}
	for _, tool := range toolsRes.Tools {
		if tool.Annotations == nil || tool.Annotations.DestructiveHint == nil || tool.Annotations.OpenWorldHint == nil {
			t.Fatalf("tool %s must explicitly set 4-tuple Annotations", tool.Name)
		}
	}

	// 2a. library_search_resources
	searchRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_search_resources",
		Arguments: map[string]any{"query": "MCP", "tags": []string{"go"}},
	})
	if err != nil || searchRes.IsError {
		t.Fatalf("library_search_resources failed: err=%v res=%+v", err, searchRes)
	}
	var searchOut interweaveMCP.SearchResourcesOutput
	mustUnmarshalStructured(t, searchRes.StructuredContent, &searchOut)
	if searchOut.Total != 1 || len(searchOut.Items) != 1 || searchOut.Items[0].ID != r1.Resource.ID {
		t.Fatalf("unexpected search output: %+v", searchOut)
	}

	// 2b. library_get_resource（验证 noteTruncated 与 URL userinfo 脱敏）
	detailRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_get_resource",
		Arguments: map[string]any{"id": r1.Resource.ID},
	})
	if err != nil || detailRes.IsError {
		t.Fatalf("library_get_resource failed: err=%v res=%+v", err, detailRes)
	}
	var detailOut interweaveMCP.ResourceDetailDTO
	mustUnmarshalStructured(t, detailRes.StructuredContent, &detailOut)
	if !detailOut.NoteTruncated {
		t.Fatalf("expected NoteTruncated=true for 35KiB note")
	}
	for _, s := range detailOut.Sources {
		if strings.Contains(s.Location, "secret") || strings.Contains(s.Location, "alice@") {
			t.Fatalf("URL userinfo leaked in source location: %s", s.Location)
		}
	}

	// 2c. not_found 业务错误映射
	missingRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_get_resource",
		Arguments: map[string]any{"id": "non-existent-id"},
	})
	if err != nil {
		t.Fatalf("not_found should return tool error, not protocol error: %v", err)
	}
	if !missingRes.IsError {
		t.Fatalf("expected IsError=true for missing resource")
	}

	// 2d. library_find_by_location
	findRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_find_resources_by_location",
		Arguments: map[string]any{"sourceType": "file", "location": f1},
	})
	if err != nil || findRes.IsError {
		t.Fatalf("library_find_by_location failed: err=%v res=%+v", err, findRes)
	}
	var findOut interweaveMCP.FindByLocationOutput
	mustUnmarshalStructured(t, findRes.StructuredContent, &findOut)
	if len(findOut.Matches) != 1 || findOut.Matches[0].ResourceID != r1.Resource.ID {
		t.Fatalf("unexpected find output: %+v", findOut)
	}

	// 2e. library_list_tags + library_get_global_map + library_get_local_map
	tagsRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: "library_list_tags", Arguments: map[string]any{}})
	if err != nil || tagsRes.IsError {
		t.Fatalf("library_list_tags failed: err=%v res=%+v", err, tagsRes)
	}
	var tagsOut interweaveMCP.ListTagsOutput
	mustUnmarshalStructured(t, tagsRes.StructuredContent, &tagsOut)
	if tagsOut.Total != 2 {
		t.Fatalf("expected 2 tags, got %+v", tagsOut)
	}

	gmRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: "library_get_global_map", Arguments: map[string]any{}})
	if err != nil || gmRes.IsError {
		t.Fatalf("library_get_global_map failed: err=%v res=%+v", err, gmRes)
	}
	lmRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "library_get_local_map",
		Arguments: map[string]any{"tagId": tagsOut.Items[0].ID},
	})
	if err != nil || lmRes.IsError {
		t.Fatalf("library_get_local_map failed: err=%v res=%+v", err, lmRes)
	}

	// 2f. settings_get 白名单投影
	setRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{Name: "settings_get", Arguments: map[string]any{}})
	if err != nil || setRes.IsError {
		t.Fatalf("settings_get failed: err=%v res=%+v", err, setRes)
	}
	var setOut interweaveMCP.SettingsSnapshot
	mustUnmarshalStructured(t, setRes.StructuredContent, &setOut)
	if setOut.Locale != "zh-CN" || setOut.Appearance != "dark" || setOut.Zoom != 110 {
		t.Fatalf("unexpected settings_get output: %+v", setOut)
	}
}

func TestReconcileListenBeforeStopRetryAndPermanentClose(t *testing.T) {
	lib, cleanup := setupTestLibrary(t)
	defer cleanup()

	var eventsMu sync.Mutex
	var statusEvents []interweaveMCP.Status
	srv, err := interweaveMCP.NewServer(interweaveMCP.Options{
		Library:        lib,
		DBMaxOpenConns: 4,
		OnStatusChange: func(st interweaveMCP.Status) {
			eventsMu.Lock()
			statusEvents = append(statusEvents, st)
			eventsMu.Unlock()
		},
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	portA := reserveFreePort(t)
	srv.Reconcile(true, portA)
	waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning && s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", portA)
	})

	// 占用 portB 模拟端口冲突
	blocker, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen blocker: %v", err)
	}
	portB := blocker.Addr().(*net.TCPAddr).Port

	// 切换到被占用的 portB：旧服务必须在 portA 保持 running，且如实报告 DesiredPort=portB 与 LastError
	srv.Reconcile(true, portB)
	waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning &&
			s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", portA) &&
			s.DesiredPort == portB &&
			s.LastError != ""
	})

	// 释放 portB 并调用 Retry()，应自动切换至 portB 并清空 LastError
	_ = blocker.Close()
	srv.Retry()
	waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning &&
			s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", portB) &&
			s.LastError == ""
	})

	// 停用 → 再次启用（可重入验证）
	srv.Reconcile(false, portB)
	waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateStopped && s.ListenAddr == ""
	})
	srv.Reconcile(true, portB)
	waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning && s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", portB)
	})

	// 终态关停：静默抑制前端事件推送，且后续 Reconcile 永久失效
	eventsMu.Lock()
	countBeforeClose := len(statusEvents)
	eventsMu.Unlock()

	srv.Close()
	if st := srv.Status(); st.State != interweaveMCP.StateStopped {
		t.Fatalf("expected stopped after Close, got %+v", st)
	}
	eventsMu.Lock()
	countAfterClose := len(statusEvents)
	eventsMu.Unlock()
	if countAfterClose != countBeforeClose {
		t.Fatalf("expected Close() to suppress OnStatusChange events (before=%d after=%d)", countBeforeClose, countAfterClose)
	}

	srv.Reconcile(true, portA)
	if st := srv.Status(); st.State != interweaveMCP.StateStopped {
		t.Fatalf("expected permanently closed server to ignore Reconcile, got %+v", st)
	}
	eventsMu.Lock()
	countAfterReconcile := len(statusEvents)
	eventsMu.Unlock()
	if countAfterReconcile != countAfterClose {
		t.Fatalf("expected closed server Reconcile to emit no status events (before=%d after=%d)", countAfterClose, countAfterReconcile)
	}
}

// secFetchModeTransport 复刻 Node undici（内置 fetch）的请求特征：恒定向每个请求注入
// Sec-Fetch-Mode/Dest，且从不发送 Sec-Fetch-Site。用于锁定非浏览器 fetch 客户端的可用性。
type secFetchModeTransport struct{ base http.RoundTripper }

func (t secFetchModeTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.Header.Set("Sec-Fetch-Mode", "cors")
	clone.Header.Set("Sec-Fetch-Dest", "empty")
	return t.base.RoundTrip(clone)
}

func mustUnmarshalStructured(t *testing.T, structured any, dst any) {
	t.Helper()
	raw, err := json.Marshal(structured)
	if err != nil {
		t.Fatalf("marshal structured content: %v", err)
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		t.Fatalf("unmarshal structured content into %T: %v (raw=%s)", dst, err, string(raw))
	}
}
