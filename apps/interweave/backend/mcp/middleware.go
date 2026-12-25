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
	maxPooledBodyBufCap = 64 << 10
	semQueueTimeout     = 2 * time.Second
)

var mcpBodyBufPool = sync.Pool{
	New: func() any {
		return bytes.NewBuffer(make([]byte, 0, 4096))
	},
}

func getMCPBodyBuf() *bytes.Buffer {
	buf, _ := mcpBodyBufPool.Get().(*bytes.Buffer)
	if buf == nil {
		return bytes.NewBuffer(make([]byte, 0, 4096))
	}
	buf.Reset()
	return buf
}

func putMCPBodyBuf(buf *bytes.Buffer) {
	if buf == nil || buf.Cap() > maxPooledBodyBufCap {
		return
	}
	buf.Reset()
	mcpBodyBufPool.Put(buf)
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
		if len(r.Header.Values("Origin")) > 0 || hasBrowserFetchSiteHeader(r.Header) {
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
			select {
			case cfg.sem <- struct{}{}:
				defer func() { <-cfg.sem }()
			default:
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
		}

		// 5. 请求体上限 + 6. 在途门控（并发已受控后读取请求体，保留 413 语义并提取 id 供错误回显）
		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
		if cfg.gate != nil {
			if !cfg.gate.enter() {
				writePlainError(w, http.StatusServiceUnavailable, "server shutting down")
				return
			}
			defer cfg.gate.leave()
		}

		bodyBuf := getMCPBodyBuf()
		defer putMCPBodyBuf(bodyBuf)
		if _, err := bodyBuf.ReadFrom(r.Body); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writePlainError(w, http.StatusRequestEntityTooLarge, "request body too large")
				return
			}
			writePlainError(w, http.StatusBadRequest, "failed to read request body")
			return
		}
		bodyBytes := append([]byte(nil), bodyBuf.Bytes()...)
		r.Body = io.NopCloser(bytes.NewReader(bodyBytes))
		rpcID := extractRequestID(bodyBytes)

		// 7. 交由 SDK 处理：非 400 响应（含 200 / SSE 流）零缓冲直接透传并支持 Flush；
		//    仅截获 SDK 对未知/非法 JSON-RPC 方法返回的 HTTP 400 纯文本并映射为 -32601 / -32600。
		iw := newStatus400InterceptWriter(w)
		inner.ServeHTTP(iw, r)

		if iw.intercepted400() {
			bodyStr := strings.TrimSpace(iw.buf.String())
			if strings.HasPrefix(bodyStr, "JSON RPC not handled:") {
				writeJSONRPCError(w, http.StatusOK, rpcID, -32601, bodyStr)
				return
			}
			if strings.HasPrefix(bodyStr, "invalid request:") {
				writeJSONRPCError(w, http.StatusOK, rpcID, -32600, bodyStr)
				return
			}
			iw.flushIntercepted400()
		}
	})
}

type status400InterceptWriter struct {
	w           http.ResponseWriter
	header      http.Header
	status      int
	wroteHeader bool
	intercepted bool
	buf         bytes.Buffer
}

func newStatus400InterceptWriter(w http.ResponseWriter) *status400InterceptWriter {
	return &status400InterceptWriter{
		w:      w,
		header: make(http.Header),
	}
}

func (iw *status400InterceptWriter) Header() http.Header {
	if iw.wroteHeader && !iw.intercepted {
		return iw.w.Header()
	}
	return iw.header
}

func (iw *status400InterceptWriter) WriteHeader(statusCode int) {
	if iw.wroteHeader {
		return
	}
	iw.wroteHeader = true
	iw.status = statusCode
	if statusCode == http.StatusBadRequest {
		iw.intercepted = true
		return
	}
	copyHeaders(iw.w.Header(), iw.header)
	iw.w.WriteHeader(statusCode)
}

func (iw *status400InterceptWriter) Write(p []byte) (int, error) {
	if !iw.wroteHeader {
		iw.WriteHeader(http.StatusOK)
	}
	if iw.intercepted {
		return iw.buf.Write(p)
	}
	return iw.w.Write(p)
}

func (iw *status400InterceptWriter) Flush() {
	if iw.intercepted {
		return
	}
	if fl, ok := iw.w.(http.Flusher); ok {
		fl.Flush()
	}
}

func (iw *status400InterceptWriter) intercepted400() bool {
	return iw.intercepted
}

func (iw *status400InterceptWriter) flushIntercepted400() {
	copyHeaders(iw.w.Header(), iw.header)
	iw.w.WriteHeader(http.StatusBadRequest)
	if iw.buf.Len() > 0 {
		_, _ = iw.w.Write(iw.buf.Bytes())
	}
}

func copyHeaders(dst, src http.Header) {
	for k, vals := range src {
		for _, v := range vals {
			dst.Add(k, v)
		}
	}
}

func extractRequestID(body []byte) json.RawMessage {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return nil
	}
	var envelope struct {
		ID json.RawMessage `json:"id"`
	}
	if err := json.Unmarshal(trimmed, &envelope); err != nil {
		return nil
	}
	if len(envelope.ID) == 0 || bytes.Equal(bytes.TrimSpace(envelope.ID), []byte("null")) {
		return nil
	}
	return envelope.ID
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

// hasBrowserFetchSiteHeader 只以 Sec-Fetch-Site 判定浏览器来源：浏览器在每个请求上都会
// 发送它，而非浏览器的 fetch 客户端（如 Node undici）从不发送。
// 不能用 Sec-Fetch-Mode/Dest 的存在性判定：它们是 Fetch 规范定义、由实现自行注入的请求
// 元数据（undici 恒定发送 "Sec-Fetch-Mode: cors"），据此拒绝会把所有基于 fetch 的本地
// MCP 客户端误判为浏览器。跨站页面请求另有 Origin 拦截，DNS Rebinding 由 Host 校验拦截。
func hasBrowserFetchSiteHeader(h http.Header) bool {
	return len(h.Values("Sec-Fetch-Site")) > 0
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
