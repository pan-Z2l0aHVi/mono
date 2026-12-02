package mcp

import (
	"fmt"
	"mime"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

const (
	mcpEndpointPath     = "/mcp"
	maxRequestBodyBytes = 1 << 20 // 1 MiB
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

		// 4. 进程内并发信号量限流（保护桌面 GUI 与 SQLite 连接池余量）
		select {
		case cfg.sem <- struct{}{}:
			defer func() { <-cfg.sem }()
		default:
			writePlainError(w, http.StatusTooManyRequests, "too many concurrent requests")
			return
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

		inner.ServeHTTP(w, r)
	})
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
