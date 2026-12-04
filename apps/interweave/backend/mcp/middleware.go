package mcp

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime"
	"net"
	"net/http"
	"net/http/httptest"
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
// Panic Recovery → 路由与方法门控 → 浏览器/DNS Rebinding/媒体类型防护 → 并发信号量 → MaxBytesReader → activeHandlers。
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

		// 3. 浏览器跨站、DNS Rebinding 与媒体类型防护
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

		// 4. 进程内并发信号量限流（短排队保护内存、桌面 GUI 与 SQLite 连接池余量）
		if cfg.sem != nil {
			timer := time.NewTimer(semQueueTimeout)
			select {
			case cfg.sem <- struct{}{}:
				timer.Stop()
				defer func() { <-cfg.sem }()
			case <-timer.C:
				w.Header().Set("Retry-After", "1")
				writeJSONRPCError(w, http.StatusTooManyRequests, nil, -32000, "too many concurrent requests; retry shortly")
				return
			case <-r.Context().Done():
				timer.Stop()
				return
			}
		}

		// 5. 请求体上限 + 6. 在途门控（关闭后直接拒绝，避免 WaitGroup Add/Wait 竞态）
		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
		if cfg.gate != nil {
			if !cfg.gate.enter() {
				writePlainError(w, http.StatusServiceUnavailable, "server shutting down")
				return
			}
			defer cfg.gate.leave()
		}

		// 7. 交由 SDK 处理，并仅把 SDK 对未知/非法 JSON-RPC 方法返回的 HTTP 400 纯文本
		//    映射为标准 JSON-RPC -32601 / -32600 响应，保留 SDK 对所有协议方法的完整判定权。
		rec := httptest.NewRecorder()
		inner.ServeHTTP(rec, r)

		if rec.Code == http.StatusBadRequest {
			bodyStr := strings.TrimSpace(rec.Body.String())
			if strings.HasPrefix(bodyStr, "JSON RPC not handled:") {
				writeJSONRPCError(w, http.StatusOK, nil, -32601, bodyStr)
				return
			}
			if strings.HasPrefix(bodyStr, "invalid request:") {
				writeJSONRPCError(w, http.StatusOK, nil, -32600, bodyStr)
				return
			}
		}

		for k, vals := range rec.Header() {
			for _, v := range vals {
				w.Header().Add(k, v)
			}
		}
		w.WriteHeader(rec.Code)
		_, _ = bytes.NewReader(rec.Body.Bytes()).WriteTo(w)
	})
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
