package mcp

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	mcpEndpointPath     = "/mcp"
	maxRequestBodyBytes = 1 << 20 // 1 MiB
	semQueueTimeout     = 2 * time.Second
)

var supportedJSONRPCMethods = map[string]bool{
	"initialize":                       true,
	"ping":                             true,
	"tools/list":                       true,
	"tools/call":                       true,
	"logging/setLevel":                 true,
	"notifications/initialized":        true,
	"notifications/cancelled":          true,
	"notifications/roots/list_changed": true,
	"notifications/progress":           true,
}

func isProtocolLightweightMethod(method string) bool {
	if strings.HasPrefix(method, "notifications/") {
		return true
	}
	switch method {
	case "initialize", "ping", "tools/list", "logging/setLevel":
		return true
	default:
		return false
	}
}

// inFlightGate 保护单实例的在途请求计数：在 markClosing 后拒绝新的 enter，
// 从根源消除 WaitGroup Add 与 Wait 的并发竞态。
type inFlightGate struct {
	mu      sync.Mutex
	closing bool
	wg      sync.WaitGroup
}

func (g *inFlightGate) enter() bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.closing {
		return false
	}
	g.wg.Add(1)
	return true
}

func (g *inFlightGate) leave() {
	g.wg.Done()
}

func (g *inFlightGate) markClosing() {
	g.mu.Lock()
	g.closing = true
	g.mu.Unlock()
}

func (g *inFlightGate) wait() {
	g.wg.Wait()
}

type middlewareConfig struct {
	expectedPort int
	sem          chan struct{}
	gate         *inFlightGate
	logf         func(format string, args ...any)
}

// buildHTTPHandler 按 ADR-0009 §3 固定顺序构建纵深安全与限流中间件链：
// Panic Recovery → 路由与方法门控 → 浏览器/DNS Rebinding/媒体类型防护 → JSON-RPC 预检 → 并发信号量 → activeHandlers。
func buildHTTPHandler(inner http.Handler, cfg middlewareConfig) http.Handler {
	expectedPortStr := strconv.Itoa(cfg.expectedPort)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 1. Panic Recovery（最外层）
		defer func() {
			if rec := recover(); rec != nil {
				if cfg.logf != nil {
					cfg.logf("interweave: mcp handler panic recovered: %v", rec)
				}
				writePlainError(w, http.StatusInternalServerError, "internal server error")
			}
		}()

		// 2. 路由与方法门控：仅放行 POST /mcp
		if r.URL.Path != mcpEndpointPath {
			writePlainError(w, http.StatusNotFound, "not found")
			return
		}
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			writePlainError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}

		// 3. 浏览器跨站与 DNS Rebinding 防护
		// 用 len(r.Header.Values("Origin")) > 0 检测存在性，拦住空值 Origin: 与 Origin: null。
		if len(r.Header.Values("Origin")) > 0 || hasBrowserFetchHeaders(r.Header) {
			writePlainError(w, http.StatusForbidden, "browser requests are not allowed")
			return
		}
		if !isAllowedHost(r.Host, expectedPortStr) {
			writePlainError(w, http.StatusForbidden, "invalid host header")
			return
		}
		if !isJSONContentType(r.Header.Get("Content-Type")) {
			writePlainError(w, http.StatusUnsupportedMediaType, "content-type must be application/json")
			return
		}
		if !hasRequiredAcceptHeader(r.Header.Values("Accept")) {
			writeJSONRPCError(w, http.StatusNotAcceptable, nil, -32000, "Accept must contain both 'application/json' and 'text/event-stream'")
			return
		}

		// 4. 请求体上限读取与 JSON-RPC 预检（未知方法、非法通知帧、轻量协议方法识别）
		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
		bodyBytes, err := io.ReadAll(r.Body)
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writePlainError(w, http.StatusRequestEntityTooLarge, "request body too large")
				return
			}
			writePlainError(w, http.StatusBadRequest, "failed to read request body")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(bodyBytes))

		var rpcID json.RawMessage
		lightweight := false
		if obj := parseSingleJSONRPCObject(bodyBytes); obj != nil {
			if rawID, hasID := obj["id"]; hasID && len(rawID) > 0 && string(bytes.TrimSpace(rawID)) != "null" {
				rpcID = rawID
			}
			rawMethod, hasMethod := obj["method"]
			if !hasMethod {
				if len(rpcID) > 0 {
					writeJSONRPCError(w, http.StatusOK, rpcID, -32600, "invalid request: missing method")
					return
				}
			} else {
				var method string
				if err := json.Unmarshal(rawMethod, &method); err != nil {
					writeJSONRPCError(w, http.StatusOK, rpcID, -32600, "invalid request: method must be a string")
					return
				}
				if strings.HasPrefix(method, "notifications/") && len(rpcID) > 0 {
					writeJSONRPCError(w, http.StatusOK, rpcID, -32600, fmt.Sprintf("invalid request: unexpected id for %q", method))
					return
				}
				if !supportedJSONRPCMethods[method] {
					writeJSONRPCError(w, http.StatusOK, rpcID, -32601, fmt.Sprintf("method not found: %q", method))
					return
				}
				lightweight = isProtocolLightweightMethod(method)
			}
		}

		// 5. 进程内并发信号量限流（轻量协议方法免排队；工具调用短排队后返回带 Retry-After 的 429 JSON-RPC 错误）
		if !lightweight && cfg.sem != nil {
			timer := time.NewTimer(semQueueTimeout)
			select {
			case cfg.sem <- struct{}{}:
				timer.Stop()
				defer func() { <-cfg.sem }()
			case <-timer.C:
				w.Header().Set("Retry-After", "1")
				writeJSONRPCError(w, http.StatusTooManyRequests, rpcID, -32000, "too many concurrent requests; retry shortly")
				return
			case <-r.Context().Done():
				timer.Stop()
				return
			}
		}

		// 6. 在途门控（关闭后直接拒绝，避免 WaitGroup Add/Wait 竞态）
		if cfg.gate != nil {
			if !cfg.gate.enter() {
				writePlainError(w, http.StatusServiceUnavailable, "server shutting down")
				return
			}
			defer cfg.gate.leave()
		}

		inner.ServeHTTP(w, r)
	})
}

func parseSingleJSONRPCObject(body []byte) map[string]json.RawMessage {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return nil
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &obj); err != nil {
		return nil
	}
	return obj
}

func hasRequiredAcceptHeader(values []string) bool {
	hasJSON := false
	hasSSE := false
	for _, raw := range values {
		for _, part := range strings.Split(raw, ",") {
			mediaType, _, err := mime.ParseMediaType(strings.TrimSpace(part))
			if err != nil {
				continue
			}
			if strings.EqualFold(mediaType, "application/json") {
				hasJSON = true
			} else if strings.EqualFold(mediaType, "text/event-stream") {
				hasSSE = true
			}
		}
	}
	return hasJSON && hasSSE
}

func hasBrowserFetchHeaders(h http.Header) bool {
	return len(h.Values("Sec-Fetch-Site")) > 0 ||
		len(h.Values("Sec-Fetch-Mode")) > 0 ||
		len(h.Values("Sec-Fetch-Dest")) > 0
}

func isAllowedHost(rawHost string, expectedPort string) bool {
	host, port, err := net.SplitHostPort(strings.TrimSpace(rawHost))
	if err != nil {
		return false
	}
	if port != expectedPort {
		return false
	}
	switch strings.ToLower(host) {
	case "127.0.0.1", "localhost":
		return true
	default:
		return false
	}
}

func isJSONContentType(raw string) bool {
	if strings.TrimSpace(raw) == "" {
		return false
	}
	mediaType, _, err := mime.ParseMediaType(raw)
	if err != nil {
		return false
	}
	return strings.EqualFold(mediaType, "application/json")
}

func writePlainError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = fmt.Fprintln(w, msg)
}

func writeJSONRPCError(w http.ResponseWriter, status int, id json.RawMessage, code int, msg string) {
	var idVal any
	if len(id) > 0 {
		idVal = id
	}
	payload := struct {
		JSONRPC string `json:"jsonrpc"`
		ID      any    `json:"id"`
		Error   struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}{
		JSONRPC: "2.0",
		ID:      idVal,
	}
	payload.Error.Code = code
	payload.Error.Message = msg

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
