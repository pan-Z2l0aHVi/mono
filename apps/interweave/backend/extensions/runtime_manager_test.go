package extensions

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestHelperProcess 作为真实子进程运行双向 NDJSON JSON-RPC 2.0 协议，仅在设置 GO_WANT_EXT_HELPER=1 时激活。
func TestHelperProcess(_ *testing.T) {
	if os.Getenv("GO_WANT_EXT_HELPER") != "1" {
		return
	}
	mode := os.Getenv("EXT_HELPER_MODE")
	if mode == "crash-immediately" {
		os.Exit(42)
	}

	var writeMu sync.Mutex
	sendJSON := func(v any) {
		b, err := json.Marshal(v)
		if err != nil {
			return
		}
		b = append(b, '\n')
		writeMu.Lock()
		_, _ = os.Stdout.Write(b)
		writeMu.Unlock()
	}

	pendingMu := sync.Mutex{}
	pending := make(map[uint64]chan rpcResponse)
	var nextID uint64

	callHost := func(method string, params any) (json.RawMessage, *rpcError) {
		pendingMu.Lock()
		nextID++
		id := nextID
		ch := make(chan rpcResponse, 1)
		pending[id] = ch
		pendingMu.Unlock()

		rawParams, _ := json.Marshal(params)
		rawID, _ := json.Marshal(id)
		sendJSON(rpcEnvelope{
			JSONRPC: jsonRPCVersion,
			ID:      rawID,
			Method:  method,
			Params:  rawParams,
		})
		resp := <-ch
		return resp.result, resp.err
	}

	reply := func(id json.RawMessage, result any, rpcErr *rpcError) {
		env := rpcEnvelope{
			JSONRPC: jsonRPCVersion,
			ID:      id,
		}
		if rpcErr != nil {
			env.Error = rpcErr
		} else {
			b, _ := json.Marshal(result)
			env.Result = b
		}
		sendJSON(env)
	}

	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)

	var lastHostEvent string
	var stateMu sync.Mutex

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var env rpcEnvelope
		if err := json.Unmarshal([]byte(line), &env); err != nil {
			continue
		}
		if env.Method == "" {
			id, ok := parseNumericID(env.ID)
			if !ok {
				continue
			}
			pendingMu.Lock()
			ch, exists := pending[id]
			if exists {
				delete(pending, id)
			}
			pendingMu.Unlock()
			if exists {
				ch <- rpcResponse{result: env.Result, err: env.Error}
			}
			continue
		}

		// 并发处理请求，以便 handler 内部能同步回呼 host.* 而不会阻塞读循环。
		idCopy := append(json.RawMessage(nil), env.ID...)
		paramsCopy := append(json.RawMessage(nil), env.Params...)
		method := env.Method
		go func() {
			switch method {
			case "extension.mcpListTools":
				if mode == "no-mcp" {
					reply(idCopy, nil, &rpcError{Code: rpcCodeMethodNotFound, Message: "method not found"})
					return
				}
				reply(idCopy, map[string]any{
					"tools": []ExtensionMCPTool{
						{
							Name:        "helper.echo",
							Description: "Echo input args",
							InputSchema: json.RawMessage(`{"type":"object"}`),
						},
					},
				}, nil)

			case "extension.mcpCallTool":
				var p struct {
					Name      string          `json:"name"`
					Arguments json.RawMessage `json:"arguments"`
				}
				_ = json.Unmarshal(paramsCopy, &p)
				reply(idCopy, map[string]any{
					"tool": p.Name,
					"args": json.RawMessage(p.Arguments),
				}, nil)

			case "extension.hostEvent":
				var p struct {
					Event   string          `json:"event"`
					Payload json.RawMessage `json:"payload"`
				}
				_ = json.Unmarshal(paramsCopy, &p)
				stateMu.Lock()
				lastHostEvent = p.Event + ":" + string(p.Payload)
				stateMu.Unlock()

			case "extension.shutdown":
				reply(idCopy, map[string]bool{"ok": true}, nil)
				os.Exit(0)

			case "extension.invoke":
				var p struct {
					Action  string          `json:"action"`
					Payload json.RawMessage `json:"payload"`
				}
				_ = json.Unmarshal(paramsCopy, &p)
				switch p.Action {
				case "echo":
					reply(idCopy, map[string]any{
						"extId":   os.Getenv("INTERWEAVE_EXT_ID"),
						"dataDir": os.Getenv("INTERWEAVE_EXT_DATA_DIR"),
						"conn":    os.Getenv("INTERWEAVE_EXT_CONNECTIVITY"),
						"payload": json.RawMessage(p.Payload),
					}, nil)

				case "getLastHostEvent":
					stateMu.Lock()
					val := lastHostEvent
					stateMu.Unlock()
					reply(idCopy, map[string]string{"event": val}, nil)

				case "callHostLibrary":
					// 故意伪造 extensionId，验证宿主强制覆写。
					res, rpcErr := callHost("host.library.upsertUrlResource", map[string]any{
						"extensionId": "evil.spoofed",
						"scopeId":     "scope-1",
						"url":         "https://example.com/item",
						"title":       "Test Item",
					})
					if rpcErr != nil {
						reply(idCopy, nil, rpcErr)
						return
					}
					_, _ = callHost("host.library.protectTag", map[string]any{
						"scopeId": "scope-1",
						"name":    "ProtectedTag",
					})
					_, _ = callHost("host.library.emitBatchApplied", map[string]any{
						"scopeId":  "scope-1",
						"addedIds": []string{"r1"},
					})
					reply(idCopy, json.RawMessage(res), nil)

				case "callHostNet":
					var req struct {
						URL string `json:"url"`
					}
					_ = json.Unmarshal(p.Payload, &req)
					res, rpcErr := callHost("host.net.fetch", map[string]any{
						"url":    req.URL,
						"method": "GET",
					})
					if rpcErr != nil {
						reply(idCopy, nil, rpcErr)
						return
					}
					reply(idCopy, json.RawMessage(res), nil)

				case "emitCustomEvent":
					res, rpcErr := callHost("host.events.emit", map[string]any{
						"event":   "sync.progress",
						"payload": map[string]any{"done": 3, "total": 10},
					})
					if rpcErr != nil {
						reply(idCopy, nil, rpcErr)
						return
					}
					reply(idCopy, json.RawMessage(res), nil)

				case "crash":
					os.Exit(99)

				default:
					reply(idCopy, nil, &rpcError{Code: rpcCodeMethodNotFound, Message: "unknown action: " + p.Action})
				}

			default:
				reply(idCopy, nil, &rpcError{Code: rpcCodeMethodNotFound, Message: "unknown method: " + method})
			}
		}()
	}
	os.Exit(0)
}

func helperCommandBuilder(mode string) func(binPath string, extID string) *exec.Cmd {
	return func(_ string, _ string) *exec.Cmd {
		cmd := exec.Command(os.Args[0], "-test.run=^TestHelperProcess$")
		cmd.Env = append(os.Environ(), "GO_WANT_EXT_HELPER=1")
		if mode != "" {
			cmd.Env = append(cmd.Env, "EXT_HELPER_MODE="+mode)
		}
		return cmd
	}
}

type mockHostLibrary struct {
	mu                sync.Mutex
	lastUpsert        HostUpsertInput
	protectedTags     []string
	unprotectedAllIDs []string
	batchScopes       []string
}

func (m *mockHostLibrary) ProbeURLForExtension(_ context.Context, targetURL string, _ time.Duration) (HostProbeResult, error) {
	return HostProbeResult{URL: targetURL, Reachable: true, StatusCode: 200}, nil
}

func (m *mockHostLibrary) UpsertExtensionURLResource(_ context.Context, in HostUpsertInput) (HostUpsertOutcome, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.lastUpsert = in
	return HostUpsertOutcome{ResourceID: "res-1", Created: true}, nil
}

func (m *mockHostLibrary) ProtectTagForExtension(_ context.Context, extensionID, scopeID, rawTagName string) (HostTag, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.protectedTags = append(m.protectedTags, fmt.Sprintf("%s|%s|%s", extensionID, scopeID, rawTagName))
	return HostTag{ID: "tag-1", Name: rawTagName}, nil
}

func (m *mockHostLibrary) UnprotectTagsForExtensionScope(_ context.Context, _, _ string) error {
	return nil
}

func (m *mockHostLibrary) UnprotectAllTagsForExtension(_ context.Context, extensionID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.unprotectedAllIDs = append(m.unprotectedAllIDs, extensionID)
	return nil
}

func (m *mockHostLibrary) ReconcileExtensionProtectedTags(_ context.Context, _ string, _ []string) (int, error) {
	return 0, nil
}

func (m *mockHostLibrary) DeleteExtensionScopeResources(_ context.Context, _, _ string, _ bool) ([]string, error) {
	return []string{"r1"}, nil
}

func (m *mockHostLibrary) SearchExtensionResources(_ context.Context, _ string, _ HostSearchQuery) (HostSearchResult, error) {
	return HostSearchResult{Items: []HostSearchResultItem{{ID: "r1"}}, Total: 1}, nil
}

func (m *mockHostLibrary) EmitExtensionBatchApplied(scopeID string, _, _, _ []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.batchScopes = append(m.batchScopes, scopeID)
}

type mockHostNet struct {
	mu       sync.Mutex
	requests []HostFetchRequest
}

func (m *mockHostNet) Fetch(_ context.Context, req HostFetchRequest) (HostFetchResponse, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.requests = append(m.requests, req)
	return HostFetchResponse{StatusCode: 200, Body: "ok:" + req.URL}, nil
}

func setupBackendExtensionState(t *testing.T, userDir, extID string, conn Connectivity) {
	t.Helper()
	extDir := filepath.Join(userDir, extID)
	if err := os.MkdirAll(extDir, 0o750); err != nil {
		t.Fatal(err)
	}
	manifest := Manifest{
		SchemaVersion: 1,
		ID:            extID,
		Version:       "1.0.0",
		Connectivity:  conn,
		Locales: map[string]ManifestLocale{
			"en": {Name: extID, Description: "test backend ext"},
		},
		Backend: &BackendConfig{Entry: "ext-bin"},
	}
	raw, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(extDir, "manifest.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := writeEnabledState(userDir, extID, true); err != nil {
		t.Fatal(err)
	}
}

func TestRuntimeManagerEndToEnd(t *testing.T) {
	root := t.TempDir()
	userDir := filepath.Join(root, "extensions")
	dataDir := filepath.Join(root, "data")
	const onlineID = "test.online-ext"
	const offlineID = "test.offline-ext"

	setupBackendExtensionState(t, userDir, onlineID, ConnectivityOnline)
	setupBackendExtensionState(t, userDir, offlineID, ConnectivityOffline)

	lib := &mockHostLibrary{}
	netFetcher := &mockHostNet{}

	var (
		eventsMu     sync.Mutex
		customEvents []ExtensionCustomEvent
		mcpUpdates   = make(map[string][]ExtensionMCPTool)
	)
	emitter := func(name string, data any) {
		if name != CustomEventName {
			return
		}
		if ev, ok := data.(ExtensionCustomEvent); ok {
			eventsMu.Lock()
			customEvents = append(customEvents, ev)
			eventsMu.Unlock()
		}
	}

	svc := NewService(ServiceOptions{
		UserDir:      userDir,
		DataDir:      dataDir,
		EventEmitter: emitter,
		HostLibrary:  lib,
		HostNet:      netFetcher,
		OnMCPToolsChanged: func(extID string, tools []ExtensionMCPTool) {
			eventsMu.Lock()
			mcpUpdates[extID] = tools
			eventsMu.Unlock()
		},
	})
	svc.runtime.commandBuilder = helperCommandBuilder("")
	defer svc.Shutdown(context.Background())

	ctx := context.Background()

	// 1. 懒启动 + Invoke 透传 + 环境变量注入验证
	rawOut, err := svc.Invoke(ctx, onlineID, "echo", `{"msg":"hello"}`)
	if err != nil {
		t.Fatalf("Invoke echo failed: %v", err)
	}
	var echoResp struct {
		ExtID   string         `json:"extId"`
		DataDir string         `json:"dataDir"`
		Conn    string         `json:"conn"`
		Payload map[string]any `json:"payload"`
	}
	if err := json.Unmarshal([]byte(rawOut), &echoResp); err != nil {
		t.Fatalf("unmarshal echoResp failed: %v (%s)", err, rawOut)
	}
	expectedDataDir := filepath.Join(dataDir, "extensions-data", onlineID)
	if echoResp.ExtID != onlineID || echoResp.DataDir != expectedDataDir || echoResp.Conn != string(ConnectivityOnline) {
		t.Fatalf("unexpected env injected: %+v", echoResp)
	}
	if echoResp.Payload["msg"] != "hello" {
		t.Fatalf("unexpected payload echo: %+v", echoResp.Payload)
	}

	// 2. MCP 工具注册与调用
	eventsMu.Lock()
	tools := mcpUpdates[onlineID]
	eventsMu.Unlock()
	if len(tools) != 1 || tools[0].Name != "helper.echo" {
		t.Fatalf("expected MCP tool helper.echo, got %+v", tools)
	}
	mcpOut, err := svc.CallExtensionMCPTool(ctx, onlineID, "helper.echo", `{"x":42}`)
	if err != nil {
		t.Fatalf("CallExtensionMCPTool failed: %v", err)
	}
	if !strings.Contains(mcpOut, `"x":42`) {
		t.Fatalf("unexpected mcp tool output: %s", mcpOut)
	}

	// 3. host.library.* 回调自动注入扩展 ID，防伪造
	if _, err := svc.Invoke(ctx, onlineID, "callHostLibrary", `{}`); err != nil {
		t.Fatalf("callHostLibrary failed: %v", err)
	}
	lib.mu.Lock()
	gotUpsert := lib.lastUpsert
	gotTags := append([]string(nil), lib.protectedTags...)
	gotBatches := append([]string(nil), lib.batchScopes...)
	lib.mu.Unlock()
	if gotUpsert.ExtensionID != onlineID {
		t.Fatalf("expected host to override extensionId to %s, got %s", onlineID, gotUpsert.ExtensionID)
	}
	if len(gotTags) != 1 || gotTags[0] != onlineID+"|scope-1|ProtectedTag" {
		t.Fatalf("unexpected protected tags: %+v", gotTags)
	}
	if len(gotBatches) != 1 || gotBatches[0] != "scope-1" {
		t.Fatalf("unexpected batch scopes: %+v", gotBatches)
	}

	// 4. host.net.fetch：online 放行，offline 拦截
	netOut, err := svc.Invoke(ctx, onlineID, "callHostNet", `{"url":"https://api.example.com/ok"}`)
	if err != nil {
		t.Fatalf("online host.net.fetch should succeed, got %v", err)
	}
	if !strings.Contains(netOut, "ok:https://api.example.com/ok") {
		t.Fatalf("unexpected online net response: %s", netOut)
	}
	if _, err := svc.Invoke(ctx, offlineID, "callHostNet", `{"url":"https://api.example.com/blocked"}`); err == nil {
		t.Fatalf("offline host.net.fetch must be rejected")
	}

	// 5. host.events.emit 走 CustomEventName 独立信道
	if _, err := svc.Invoke(ctx, onlineID, "emitCustomEvent", `{}`); err != nil {
		t.Fatalf("emitCustomEvent failed: %v", err)
	}
	eventsMu.Lock()
	if len(customEvents) != 1 || customEvents[0].ExtensionID != onlineID || customEvents[0].Event != "sync.progress" {
		eventsMu.Unlock()
		t.Fatalf("unexpected custom events: %+v", customEvents)
	}
	eventsMu.Unlock()

	// 6. DispatchHostEvent 下发到子进程
	if err := svc.DispatchHostEvent(ctx, onlineID, "library.updated", map[string]string{"id": "res-9"}); err != nil {
		t.Fatalf("DispatchHostEvent failed: %v", err)
	}
	var hostEvResp struct {
		Event string `json:"event"`
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		raw, err := svc.Invoke(ctx, onlineID, "getLastHostEvent", `{}`)
		if err == nil {
			_ = json.Unmarshal([]byte(raw), &hostEvResp)
			if strings.Contains(hostEvResp.Event, "library.updated") {
				break
			}
		}
		time.Sleep(15 * time.Millisecond)
	}
	if !strings.Contains(hostEvResp.Event, "library.updated") {
		t.Fatalf("expected child process to receive hostEvent, got %q", hostEvResp.Event)
	}

	// 7. 卸载停进程 + 解锁标签 + 删 userDir/<id> + 静默保留 extensions-data/<id>
	privateFile := filepath.Join(expectedDataDir, "user-settings.json")
	if err := os.WriteFile(privateFile, []byte(`{"keep":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := svc.Uninstall(onlineID); err != nil {
		t.Fatalf("Uninstall failed: %v", err)
	}
	lib.mu.Lock()
	unprotected := append([]string(nil), lib.unprotectedAllIDs...)
	lib.mu.Unlock()
	if len(unprotected) != 1 || unprotected[0] != onlineID {
		t.Fatalf("expected UnprotectAllTagsForExtension(%s), got %+v", onlineID, unprotected)
	}
	if _, err := os.Stat(filepath.Join(userDir, onlineID)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected extension install dir to be removed")
	}
	if _, err := os.Stat(privateFile); err != nil {
		t.Fatalf("expected private data dir file to be preserved on uninstall: %v", err)
	}
}

func TestRuntimeManagerNoMCPAndCrashCleanup(t *testing.T) {
	root := t.TempDir()
	userDir := filepath.Join(root, "extensions")
	dataDir := filepath.Join(root, "data")
	const extID = "test.no-mcp"
	setupBackendExtensionState(t, userDir, extID, ConnectivityOffline)

	var (
		mu          sync.Mutex
		mcpHistory  [][]ExtensionMCPTool
		toolCleared = make(chan struct{}, 1)
	)
	rt := newRuntimeManager(runtimeManagerOptions{
		userDir: userDir,
		dataDir: dataDir,
		onMCPToolsChanged: func(id string, tools []ExtensionMCPTool) {
			if id != extID {
				return
			}
			mu.Lock()
			mcpHistory = append(mcpHistory, tools)
			cleared := len(mcpHistory) >= 2 && len(tools) == 0
			mu.Unlock()
			if cleared {
				select {
				case toolCleared <- struct{}{}:
				default:
				}
			}
		},
	})
	rt.commandBuilder = helperCommandBuilder("no-mcp")

	st := ExtensionState{
		Manifest: Manifest{
			SchemaVersion: 1,
			ID:            extID,
			Version:       "1.0.0",
			Connectivity:  ConnectivityOffline,
			Backend:       &BackendConfig{Entry: "ext-bin"},
		},
		Installed: true,
		Enabled:   true,
	}

	if err := rt.Start(context.Background(), st); err != nil {
		t.Fatalf("Start failed: %v", err)
	}
	// -32601 视为空工具列表，不阻塞启动。
	mu.Lock()
	if len(mcpHistory) != 1 || len(mcpHistory[0]) != 0 {
		mu.Unlock()
		t.Fatalf("expected empty mcp tools on -32601, got %+v", mcpHistory)
	}
	mu.Unlock()

	// 触发子进程异常退出，验证清理 processes 与 MCP 工具回调。
	_, _ = rt.Invoke(context.Background(), st, "crash", `{}`)

	select {
	case <-toolCleared:
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for crash cleanup callback")
	}
	if _, running := rt.getRunning(extID); running {
		t.Fatalf("expected crashed process to be removed from processes map")
	}
}

func TestStageWindowsBinaryAtomicCopy(t *testing.T) {
	root := t.TempDir()
	srcDir := filepath.Join(root, "src")
	dataDir := filepath.Join(root, "data")
	if err := os.MkdirAll(srcDir, 0o750); err != nil {
		t.Fatal(err)
	}
	srcPath := filepath.Join(srcDir, "helper.exe")
	payload := []byte("fake-windows-binary-content")
	if err := os.WriteFile(srcPath, payload, 0o600); err != nil {
		t.Fatal(err)
	}

	rt := newRuntimeManager(runtimeManagerOptions{
		dataDir: dataDir,
		goos:    "windows",
		goarch:  "amd64",
	})
	dest1, err := rt.stageWindowsBinary("test.win-ext", "helper", srcPath)
	if err != nil {
		t.Fatalf("stageWindowsBinary failed: %v", err)
	}
	if !strings.HasPrefix(dest1, filepath.Join(dataDir, "extensions-runtime", "test.win-ext")) {
		t.Fatalf("unexpected staged path: %s", dest1)
	}
	got, err := os.ReadFile(dest1)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(payload) {
		t.Fatalf("staged binary content mismatch")
	}

	// 幂等复用同一路径。
	dest2, err := rt.stageWindowsBinary("test.win-ext", "helper", srcPath)
	if err != nil {
		t.Fatalf("second stageWindowsBinary failed: %v", err)
	}
	if dest2 != dest1 {
		t.Fatalf("expected same staged path, got %s vs %s", dest2, dest1)
	}
}
