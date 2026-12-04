package mcp_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	interweaveMCP "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/mcp"
)

func startTestMCPServer(t *testing.T) (string, func()) {
	t.Helper()
	lib, cleanupDB := setupTestLibrary(t)
	srv, err := interweaveMCP.NewServer(interweaveMCP.Options{
		Version:        "0.1.0-test",
		Library:        lib,
		DBMaxOpenConns: 8,
	})
	if err != nil {
		cleanupDB()
		t.Fatalf("NewServer: %v", err)
	}
	port := reserveFreePort(t)
	srv.Reconcile(true, port)
	st := waitForStatus(t, srv, func(s interweaveMCP.Status) bool {
		return s.State == interweaveMCP.StateRunning && s.ListenAddr == fmt.Sprintf("127.0.0.1:%d", port)
	})
	endpoint := "http://" + st.ListenAddr + "/mcp"
	return endpoint, func() {
		srv.Close()
		cleanupDB()
	}
}

func postMCP(t *testing.T, endpoint string, body any, accept string) (int, http.Header, []byte) {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("NewRequest: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if accept != "" {
		req.Header.Set("Accept", accept)
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("Do: %v", err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, resp.Header, b
}

func TestIssuesRegression_784_786_787_788_789_790(t *testing.T) {
	endpoint, cleanup := startTestMCPServer(t)
	defer cleanup()
	accept := "application/json, text/event-stream"

	// #784: IPv6 literal URL must not panic/crash
	t.Run("784_ipv6_url_no_crash", func(t *testing.T) {
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      1,
			"method":  "tools/call",
			"params": map[string]any{
				"name": "library_create_resource",
				"arguments": map[string]any{
					"sourceType": "url",
					"location":   "http://[::1]:38415/mcp",
				},
			},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", status, string(body))
		}
	})

	// #786 & #787: isError=true must not have zero-valued structuredContent, and all errors must have {code, message}
	t.Run("786_787_error_envelope_and_no_zero_structured_content", func(t *testing.T) {
		// a) not_found error
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      2,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "library_get_resource",
				"arguments": map[string]any{"id": "00000000-0000-0000-0000-000000000000"},
			},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", status, string(body))
		}
		var rpcResp struct {
			Result map[string]any `json:"result"`
		}
		if err := json.Unmarshal(body, &rpcResp); err != nil {
			t.Fatalf("unmarshal: %v (%s)", err, string(body))
		}
		if _, hasSC := rpcResp.Result["structuredContent"]; hasSC {
			t.Fatalf("#786: expected no structuredContent on isError=true, got %v", rpcResp.Result["structuredContent"])
		}

		// b) missing required param -> must return structured {code, message}, not raw validator text
		status, _, body = postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      3,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "library_get_resource",
				"arguments": map[string]any{},
			},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("expected 200, got %d: %s", status, string(body))
		}
		var rpcResp2 struct {
			Result struct {
				IsError bool `json:"isError"`
				Content []struct {
					Text string `json:"text"`
				} `json:"content"`
			} `json:"result"`
		}
		if err := json.Unmarshal(body, &rpcResp2); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if !rpcResp2.Result.IsError || len(rpcResp2.Result.Content) == 0 {
			t.Fatalf("expected isError with content: %s", string(body))
		}
		var errPayload map[string]any
		if err := json.Unmarshal([]byte(rpcResp2.Result.Content[0].Text), &errPayload); err != nil {
			t.Fatalf("#787: expected JSON {code, message} in content[0].text, got raw text: %q", rpcResp2.Result.Content[0].Text)
		}
		if _, ok := errPayload["code"].(string); !ok {
			t.Fatalf("#787: expected string code in error payload, got %v", errPayload)
		}
	})

	// #788: library_batch_create_resources items description must mention object structure
	t.Run("788_batch_create_items_description", func(t *testing.T) {
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      4,
			"method":  "tools/list",
			"params":  map[string]any{},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("tools/list failed: %d %s", status, string(body))
		}
		if !strings.Contains(string(body), "sourceType") {
			t.Fatalf("expected sourceType in tools/list")
		}
		var listResp struct {
			Result struct {
				Tools []struct {
					Name        string         `json:"name"`
					InputSchema map[string]any `json:"inputSchema"`
				} `json:"tools"`
			} `json:"result"`
		}
		if err := json.Unmarshal(body, &listResp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		for _, tool := range listResp.Result.Tools {
			if tool.Name == "library_batch_create_resources" {
				props := tool.InputSchema["properties"].(map[string]any)
				items := props["items"].(map[string]any)
				desc, _ := items["description"].(string)
				if !strings.Contains(desc, "sourceType") || !strings.Contains(desc, "location") {
					t.Fatalf("#788: items description does not describe object fields {sourceType, location}: %q", desc)
				}
			}
		}
	})

	// #789: concurrent ping/initialize/tools/list must not return 429 plain text
	t.Run("789_concurrent_protocol_methods_not_429", func(t *testing.T) {
		const n = 12
		var wg sync.WaitGroup
		wg.Add(n)
		statuses := make([]int, n)
		for i := range n {
			go func(idx int) {
				defer wg.Done()
				st, _, _ := postMCP(t, endpoint, map[string]any{
					"jsonrpc": "2.0",
					"id":      100 + idx,
					"method":  "ping",
				}, accept)
				statuses[idx] = st
			}(i)
		}
		wg.Wait()
		for i, st := range statuses {
			if st != http.StatusOK {
				t.Fatalf("#789: concurrent ping[%d] returned HTTP %d (expected 200)", i, st)
			}
		}
	})

	// #790: unknown method must return JSON-RPC -32601 (HTTP 200), Accept mismatch -> 406
	t.Run("790_unknown_method_and_accept", func(t *testing.T) {
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      5,
			"method":  "foo/bar",
			"params":  map[string]any{},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("#790: expected HTTP 200 for unknown JSON-RPC method, got %d: %s", status, string(body))
		}
		var rpcErr struct {
			Error struct {
				Code int `json:"code"`
			} `json:"error"`
		}
		if err := json.Unmarshal(body, &rpcErr); err != nil || rpcErr.Error.Code != -32601 {
			t.Fatalf("#790: expected JSON-RPC -32601, got %s", string(body))
		}

		status2, _, _ := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      6,
			"method":  "ping",
		}, "application/json")
		if status2 != http.StatusNotAcceptable {
			t.Fatalf("#790: expected HTTP 406 for incomplete Accept header, got %d", status2)
		}
	})
}

func TestIssuesRegression_785_791_792(t *testing.T) {
	endpoint, cleanup := startTestMCPServer(t)
	defer cleanup()
	accept := "application/json, text/event-stream"

	// #791: library_search_resources limit > 100 must return invalid_argument, not silent clamp
	t.Run("791_search_limit_validation", func(t *testing.T) {
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      201,
			"method":  "tools/call",
			"params": map[string]any{
				"name":      "library_search_resources",
				"arguments": map[string]any{"limit": 101},
			},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("expected 200, got %d", status)
		}
		var resp struct {
			Result struct {
				IsError bool `json:"isError"`
				Content []struct {
					Text string `json:"text"`
				} `json:"content"`
			} `json:"result"`
		}
		if err := json.Unmarshal(body, &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if !resp.Result.IsError || !strings.Contains(resp.Result.Content[0].Text, "invalid_argument") {
			t.Fatalf("#791: expected invalid_argument for limit=101, got %s", string(body))
		}
	})

	// #792: library_rename_tag, library_merge_tags, library_delete_tag, library_list_tags isOrphan/maxResourceCount
	t.Run("792_tag_lifecycle_management", func(t *testing.T) {
		callTool := func(id int, name string, args map[string]any) (bool, map[string]any) {
			t.Helper()
			status, _, body := postMCP(t, endpoint, map[string]any{
				"jsonrpc": "2.0",
				"id":      id,
				"method":  "tools/call",
				"params": map[string]any{
					"name":      name,
					"arguments": args,
				},
			}, accept)
			if status != http.StatusOK {
				t.Fatalf("%s HTTP %d: %s", name, status, string(body))
			}
			var rpc struct {
				Result struct {
					IsError           bool           `json:"isError"`
					StructuredContent map[string]any `json:"structuredContent"`
					Content           []struct {
						Text string `json:"text"`
					} `json:"content"`
				} `json:"result"`
			}
			if err := json.Unmarshal(body, &rpc); err != nil {
				t.Fatalf("unmarshal %s: %v", name, err)
			}
			if rpc.Result.IsError {
				var errObj map[string]any
				_ = json.Unmarshal([]byte(rpc.Result.Content[0].Text), &errObj)
				return true, errObj
			}
			return false, rpc.Result.StructuredContent
		}

		// Create 2 resources with tags alpha, beta, gamma
		isErr, _ := callTool(301, "library_create_resource", map[string]any{
			"sourceType": "url",
			"location":   "https://example.com/tag-a",
			"tags":       []string{"alpha", "beta"},
		})
		if isErr {
			t.Fatalf("create resource 1 failed")
		}
		isErr, _ = callTool(302, "library_create_resource", map[string]any{
			"sourceType": "url",
			"location":   "https://example.com/tag-b",
			"tags":       []string{"gamma"},
		})
		if isErr {
			t.Fatalf("create resource 2 failed")
		}

		// List tags to get IDs
		isErr, listOut := callTool(303, "library_list_tags", map[string]any{})
		if isErr {
			t.Fatalf("list tags failed")
		}
		tagIDByName := map[string]string{}
		for _, raw := range listOut["items"].([]any) {
			m := raw.(map[string]any)
			tagIDByName[m["name"].(string)] = m["id"].(string)
			if m["isOrphan"].(bool) {
				t.Fatalf("expected non-orphan tag %s", m["name"])
			}
		}

		// Delete in-use tag without force -> conflict
		isErr, errOut := callTool(304, "library_delete_tag", map[string]any{
			"tagId": tagIDByName["alpha"],
		})
		if !isErr || errOut["code"] != "conflict" {
			t.Fatalf("expected conflict deleting in-use tag, got isErr=%v %v", isErr, errOut)
		}

		// Rename beta -> beta-renamed (preserves ID)
		isErr, renamed := callTool(305, "library_rename_tag", map[string]any{
			"tagId": tagIDByName["beta"],
			"name":  "beta-renamed",
		})
		if isErr || renamed["id"] != tagIDByName["beta"] || renamed["name"] != "beta-renamed" {
			t.Fatalf("rename failed: isErr=%v %v", isErr, renamed)
		}

		// Rename alpha -> beta-renamed -> conflict
		isErr, errOut = callTool(306, "library_rename_tag", map[string]any{
			"tagId": tagIDByName["alpha"],
			"name":  "beta-renamed",
		})
		if !isErr || errOut["code"] != "conflict" {
			t.Fatalf("expected conflict on duplicate tag name, got %v", errOut)
		}

		// Merge alpha + gamma into beta-renamed
		isErr, merged := callTool(307, "library_merge_tags", map[string]any{
			"sourceTagIds": []string{tagIDByName["alpha"], tagIDByName["gamma"]},
			"targetTagId":  tagIDByName["beta"],
		})
		if isErr {
			t.Fatalf("merge failed: %v", merged)
		}

		// Force delete beta-renamed -> creates 0 tags remaining
		isErr, delOut := callTool(308, "library_delete_tag", map[string]any{
			"tagId": tagIDByName["beta"],
			"force": true,
		})
		if isErr || delOut["detachedResourceCount"].(float64) != 2 {
			t.Fatalf("force delete failed: isErr=%v %v", isErr, delOut)
		}
	})
}

func TestIssuesRegression_SDKDelegationAnd413AndListTagsPagination(t *testing.T) {
	endpoint, cleanup := startTestMCPServer(t)
	defer cleanup()
	accept := "application/json, text/event-stream"

	// 1. Standard MCP methods reach SDK and return valid JSON-RPC result with echoed id
	for _, method := range []string{"resources/list", "prompts/list"} {
		status, _, body := postMCP(t, endpoint, map[string]any{
			"jsonrpc": "2.0",
			"id":      401,
			"method":  method,
			"params":  map[string]any{},
		}, accept)
		if status != http.StatusOK {
			t.Fatalf("%s returned HTTP %d: %s", method, status, string(body))
		}
		var resp struct {
			JSONRPC string         `json:"jsonrpc"`
			ID      float64        `json:"id"`
			Result  map[string]any `json:"result"`
			Error   any            `json:"error"`
		}
		if err := json.Unmarshal(body, &resp); err != nil {
			t.Fatalf("unmarshal %s: %v (%s)", method, err, string(body))
		}
		if resp.JSONRPC != "2.0" || resp.ID != 401 || resp.Result == nil || resp.Error != nil {
			t.Fatalf("%s expected valid JSON-RPC result with id=401, got %s", method, string(body))
		}
	}

	// 2. Unknown method mapped from SDK 400 to JSON-RPC -32601 with echoed id
	status, _, body := postMCP(t, endpoint, map[string]any{
		"jsonrpc": "2.0",
		"id":      402,
		"method":  "unknown/method",
		"params":  map[string]any{},
	}, accept)
	if status != http.StatusOK {
		t.Fatalf("unknown/method returned HTTP %d: %s", status, string(body))
	}
	var errResp struct {
		JSONRPC string  `json:"jsonrpc"`
		ID      float64 `json:"id"`
		Error   struct {
			Code int `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &errResp); err != nil || errResp.JSONRPC != "2.0" || errResp.ID != 402 || errResp.Error.Code != -32601 {
		t.Fatalf("expected JSON-RPC -32601 with id=402, got %s", string(body))
	}

	// 3. Request body > 1 MiB returns HTTP 413
	oversized := map[string]any{
		"jsonrpc": "2.0",
		"id":      403,
		"method":  "ping",
		"params":  map[string]any{"pad": strings.Repeat("a", (1<<20)+1024)},
	}
	status413, _, _ := postMCP(t, endpoint, oversized, accept)
	if status413 != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected HTTP 413 for oversized request, got %d", status413)
	}

	// 4. library_list_tags with >100 tags and maxResourceCount filter returns all matching tags
	tags := make([]string, 105)
	for i := range 105 {
		tags[i] = fmt.Sprintf("bulk-tag-%03d", i)
	}
	_, _, _ = postMCP(t, endpoint, map[string]any{
		"jsonrpc": "2.0",
		"id":      404,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "library_create_resource",
			"arguments": map[string]any{
				"sourceType": "url",
				"location":   "https://example.com/bulk-105",
				"tags":       tags,
			},
		},
	}, accept)

	status, _, listBody := postMCP(t, endpoint, map[string]any{
		"jsonrpc": "2.0",
		"id":      405,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "library_list_tags",
			"arguments": map[string]any{
				"minResourceCount": 1,
				"limit":            100,
			},
		},
	}, accept)
	if status != http.StatusOK {
		t.Fatalf("library_list_tags HTTP %d: %s", status, string(listBody))
	}
	var listRPC struct {
		Result struct {
			StructuredContent struct {
				Total int `json:"total"`
			} `json:"structuredContent"`
		} `json:"result"`
	}
	if err := json.Unmarshal(listBody, &listRPC); err != nil {
		t.Fatalf("unmarshal listBody: %v", err)
	}
	if listRPC.Result.StructuredContent.Total != 105 {
		t.Fatalf("expected total=105 matching tags across >100 boundary, got %d", listRPC.Result.StructuredContent.Total)
	}
}
