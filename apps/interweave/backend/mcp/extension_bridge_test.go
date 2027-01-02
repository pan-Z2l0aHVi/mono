package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

func newExtensionBridgeTestServer(t *testing.T) (*Server, *mcpSDK.ClientSession, func() []string) {
	t.Helper()
	rt, err := library.NewRuntime(library.RuntimeOptions{
		DataDir: t.TempDir(),
		Fetcher: remote.NewFetcher(),
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}
	t.Cleanup(func() { _ = rt.Close() })

	var logMu sync.Mutex
	var logs []string
	logf := func(format string, args ...any) {
		logMu.Lock()
		defer logMu.Unlock()
		logs = append(logs, fmt.Sprintf(format, args...))
	}
	getLogs := func() []string {
		logMu.Lock()
		defer logMu.Unlock()
		out := make([]string, len(logs))
		copy(out, logs)
		return out
	}

	srv, err := NewServer(Options{
		Version: "test-ext-bridge",
		Library: rt.Core(),
		Logger:  logf,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	t.Cleanup(srv.Close)

	port := pickFreePort(t)
	srv.Reconcile(true, port)
	st := waitForState(t, srv, StateRunning)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)

	client := mcpSDK.NewClient(&mcpSDK.Implementation{Name: "test-ext-bridge", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcpSDK.StreamableClientTransport{Endpoint: "http://" + st.ListenAddr + "/mcp"}, nil)
	if err != nil {
		t.Fatalf("Connect: %v", err)
	}
	t.Cleanup(func() { _ = session.Close() })

	return srv, session, getLogs
}

func listToolNames(t *testing.T, ctx context.Context, session *mcpSDK.ClientSession) []string {
	t.Helper()
	res, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools: %v", err)
	}
	names := make([]string, 0, len(res.Tools))
	for _, tool := range res.Tools {
		names = append(names, tool.Name)
	}
	return names
}

func TestExtensionBridge_RegisterCallValidateAndErrors(t *testing.T) {
	srv, session, _ := newExtensionBridgeTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var lastTool, lastArgs string
	registered := srv.RegisterExtensionTools("Com.Example-Tool", false, []ExtensionToolSpec{
		{
			Name:        "ext_com_example_tool_echo",
			Description: "Echo greeting message",
			InputSchema: json.RawMessage(`{"type":"object","properties":{"name":{"type":"string","minLength":2}},"required":["name"],"additionalProperties":false}`),
		},
		{
			Name:        "ext_com_example_tool_ping",
			Description: "No-arg ping with empty schema defaulting to object",
		},
		{
			Name:        "ext_com_example_tool_fail",
			Description: "Always fails",
		},
	}, func(_ context.Context, toolName string, argsJSON string) (string, error) {
		lastTool = toolName
		lastArgs = argsJSON
		if toolName == "ext_com_example_tool_fail" {
			return "", errors.New("boom")
		}
		return `{"ok":true}`, nil
	})

	want := []string{
		"ext_com_example_tool_echo",
		"ext_com_example_tool_ping",
		"ext_com_example_tool_fail",
	}
	if !slices.Equal(registered, want) {
		t.Fatalf("registered = %v, want %v", registered, want)
	}

	// Valid call
	res, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name:      "ext_com_example_tool_echo",
		Arguments: map[string]any{"name": "Ada"},
	})
	if err != nil || res.IsError {
		t.Fatalf("echo failed: err=%v res=%+v", err, res)
	}
	if lastTool != "ext_com_example_tool_echo" || !strings.Contains(lastArgs, `"Ada"`) {
		t.Fatalf("unexpected caller args: tool=%q args=%q", lastTool, lastArgs)
	}
	if got := res.Content[0].(*mcpSDK.TextContent).Text; got != `{"ok":true}` {
		t.Fatalf("unexpected tool output: %q", got)
	}

	// Empty schema defaults to object and accepts empty call
	pingRes, err := session.CallTool(ctx, &mcpSDK.CallToolParams{
		Name: "ext_com_example_tool_ping",
	})
	if err != nil || pingRes.IsError {
		t.Fatalf("ping failed: err=%v res=%+v", err, pingRes)
	}
	if lastArgs != "{}" {
		t.Fatalf("expected empty call to pass '{}', got %q", lastArgs)
	}

	// Schema validation rejects missing required field and extra field
	for _, badArgs := range []map[string]any{
		{},
		{"name": "a"},
		{"name": "Ada", "extra": true},
	} {
		errPayload := callToolExpectError(t, ctx, session, "ext_com_example_tool_echo", badArgs)
		if errPayload.Code != "invalid_argument" {
			t.Fatalf("expected invalid_argument for %v, got %+v", badArgs, errPayload)
		}
	}

	// Caller error returned cleanly
	failPayload := callToolExpectError(t, ctx, session, "ext_com_example_tool_fail", map[string]any{})
	if failPayload.Code != "internal_error" || !strings.Contains(failPayload.Message, "boom") {
		t.Fatalf("unexpected fail payload: %+v", failPayload)
	}
}

func TestExtensionBridge_InvalidSchemasSkippedWithoutPanic(t *testing.T) {
	srv, session, getLogs := newExtensionBridgeTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	registered := srv.RegisterExtensionTools("demo.schema", false, []ExtensionToolSpec{
		{
			Name:        "ext_demo_schema_bad_json",
			InputSchema: json.RawMessage(`{not valid json`),
		},
		{
			Name:        "ext_demo_schema_not_object",
			InputSchema: json.RawMessage(`{"type":"string"}`),
		},
		{
			Name:        "ext_demo_schema_bad_ref",
			InputSchema: json.RawMessage(`{"type":"object","properties":{"x":{"$ref":"#/definitions/missing"}}}`),
		},
		{
			Name:        "ext_demo_schema_valid",
			InputSchema: json.RawMessage(`{"type":"object","properties":{"ok":{"type":"boolean"}}}`),
		},
	}, func(context.Context, string, string) (string, error) {
		return "ok", nil
	})

	if !slices.Equal(registered, []string{"ext_demo_schema_valid"}) {
		t.Fatalf("registered = %v, want [ext_demo_schema_valid]", registered)
	}

	names := listToolNames(t, ctx, session)
	if !slices.Contains(names, "ext_demo_schema_valid") {
		t.Fatalf("expected valid tool to be listed")
	}
	for _, rejected := range []string{"ext_demo_schema_bad_json", "ext_demo_schema_not_object", "ext_demo_schema_bad_ref"} {
		if slices.Contains(names, rejected) {
			t.Fatalf("expected rejected tool %q not to be listed", rejected)
		}
	}
	if len(getLogs()) < 3 {
		t.Fatalf("expected logs for rejected schemas, got %v", getLogs())
	}
}

func TestExtensionBridge_NamespaceIsolationAndBuiltinWhitelist(t *testing.T) {
	srv, session, getLogs := newExtensionBridgeTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	noop := func(context.Context, string, string) (string, error) { return "ok", nil }

	// Third-party extension cannot use rss_, wrong prefix, uppercase, hyphen, or built-in name
	thirdParty := srv.RegisterExtensionTools("my.third-party", false, []ExtensionToolSpec{
		{Name: "rss_custom_tool"},
		{Name: "library_search_resources"},
		{Name: "ext_other_tool"},
		{Name: "ext_my_third_party_BadCase"},
		{Name: "ext_my_third_party_bad-char"},
		{Name: "ext_my_third_party_"},
		{Name: "ext_my_third_party_ok"},
	}, noop)
	if !slices.Equal(thirdParty, []string{"ext_my_third_party_ok"}) {
		t.Fatalf("thirdParty registered = %v, want [ext_my_third_party_ok]", thirdParty)
	}

	// Non-builtin cannot spoof builtin.rss-sync
	spoof := srv.RegisterExtensionTools("builtin.rss-sync", false, []ExtensionToolSpec{
		{Name: "rss_spoofed"},
	}, noop)
	if len(spoof) != 0 {
		t.Fatalf("expected spoofed builtin.rss-sync to be rejected, got %v", spoof)
	}

	// Real builtin.rss-sync allows rss_ prefix, but still blocks colliding fixed tool names
	builtin := srv.RegisterExtensionTools("builtin.rss-sync", true, []ExtensionToolSpec{
		{Name: "rss_list_feeds"},
		{Name: "rss_custom_sync_tool"},
	}, noop)
	if !slices.Equal(builtin, []string{"rss_custom_sync_tool"}) {
		t.Fatalf("builtin registered = %v, want [rss_custom_sync_tool]", builtin)
	}

	names := listToolNames(t, ctx, session)
	if !slices.Contains(names, "ext_my_third_party_ok") || !slices.Contains(names, "rss_custom_sync_tool") {
		t.Fatalf("expected accepted tools in list, got %v", names)
	}
	if slices.Contains(names, "rss_custom_tool") || slices.Contains(names, "rss_spoofed") {
		t.Fatalf("expected rejected tools absent from list, got %v", names)
	}
	if len(getLogs()) == 0 {
		t.Fatalf("expected rejection logs")
	}
}

func TestExtensionBridge_ReregisterAndUnregister(t *testing.T) {
	srv, session, _ := newExtensionBridgeTestServer(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	noop := func(context.Context, string, string) (string, error) { return "ok", nil }

	first := srv.RegisterExtensionTools("demo.life", false, []ExtensionToolSpec{
		{Name: "ext_demo_life_old"},
		{Name: "ext_demo_life_keep"},
	}, noop)
	if len(first) != 2 {
		t.Fatalf("expected 2 registered tools, got %v", first)
	}

	// Re-register replaces old tool set
	second := srv.RegisterExtensionTools("demo.life", false, []ExtensionToolSpec{
		{Name: "ext_demo_life_new"},
	}, noop)
	if !slices.Equal(second, []string{"ext_demo_life_new"}) {
		t.Fatalf("expected [ext_demo_life_new], got %v", second)
	}

	names := listToolNames(t, ctx, session)
	if slices.Contains(names, "ext_demo_life_old") || slices.Contains(names, "ext_demo_life_keep") {
		t.Fatalf("expected old tools removed after re-register, got %v", names)
	}
	if !slices.Contains(names, "ext_demo_life_new") {
		t.Fatalf("expected new tool present after re-register")
	}

	// Unregister removes remaining tools
	srv.UnregisterExtensionTools("demo.life")
	names = listToolNames(t, ctx, session)
	if slices.Contains(names, "ext_demo_life_new") {
		t.Fatalf("expected ext_demo_life_new removed after unregister")
	}
}
