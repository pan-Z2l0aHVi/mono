package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const (
	defaultLimit     = 50
	minLimit         = 1
	maxLimit         = 200
	minOffset        = 0
	maxOffset        = 1000000
	maxRequestBytes  = 1024
	readyTimeout     = 2 * time.Second
	jsonContentType  = "application/json; charset=utf-8"
	retryAfterShort  = "5"
	methodNotAllowed = "method not allowed"
)

type EntriesProvider interface {
	GetEntries(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error)
}

type RouterOptions struct {
	Normalizer            *source.Normalizer
	Service               EntriesProvider
	GatewayToken          string
	CacheTTL              time.Duration
	MaxConcurrentRequests int
	ResponseMemoryBudget  int64
	TrustedProxies        []string
	ReadyCheck            func(ctx context.Context) error
	Draining              *atomic.Bool
	Logger                *slog.Logger
}

// weightedBudget enforces a non-blocking upper bound on total in-flight response payload bytes.
type weightedBudget struct {
	mu   sync.Mutex
	max  int64
	used int64
}

func newWeightedBudget(maxBytes int64) *weightedBudget {
	if maxBytes <= 0 {
		maxBytes = 48 << 20
	}
	return &weightedBudget{max: maxBytes}
}

func (b *weightedBudget) tryAcquire(n int64) (release func(), ok bool) {
	if n < 0 {
		n = 0
	}
	b.mu.Lock()
	if n > b.max || n > b.max-b.used {
		b.mu.Unlock()
		return nil, false
	}
	b.used += n
	b.mu.Unlock()

	var once sync.Once
	return func() {
		once.Do(func() {
			b.mu.Lock()
			b.used -= n
			b.mu.Unlock()
		})
	}, true
}

func NewRouter(opts RouterOptions) (*gin.Engine, error) {
	if opts.Normalizer == nil {
		return nil, errors.New("router normalizer is required")
	}
	if opts.Service == nil {
		return nil, errors.New("router service is required")
	}
	if opts.GatewayToken == "" {
		return nil, errors.New("router gateway token is required")
	}
	if opts.CacheTTL <= 0 {
		opts.CacheTTL = 45 * time.Second
	}
	if opts.MaxConcurrentRequests <= 0 {
		opts.MaxConcurrentRequests = 32
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	router := gin.New()
	if err := router.SetTrustedProxies(opts.TrustedProxies); err != nil {
		return nil, errors.New("invalid HTTP_TRUSTED_PROXIES configuration")
	}
	router.HandleMethodNotAllowed = true
	router.RedirectTrailingSlash = false
	router.RedirectFixedPath = false

	router.Use(
		middleware.RequestID(),
		middleware.AccessLog(logger),
		middleware.Recovery(logger),
	)

	router.NoRoute(func(c *gin.Context) {
		httpx.WriteNotFound(c)
	})
	router.NoMethod(func(c *gin.Context) {
		if allow := allowedMethodsForPath(c.Request.URL.Path); allow != "" {
			c.Header("Allow", allow)
		}
		httpx.WriteError(c, http.StatusMethodNotAllowed, "method_not_allowed", methodNotAllowed)
	})

	tokenDigest := sha256.Sum256([]byte(opts.GatewayToken))
	respBudget := newWeightedBudget(opts.ResponseMemoryBudget)
	maxAgeStr := fmt.Sprintf("private, max-age=%d", int(opts.CacheTTL.Seconds()))

	router.GET("/health/live", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	router.GET("/health/ready", func(c *gin.Context) {
		if opts.Draining != nil && opts.Draining.Load() {
			httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "service is draining", retryAfterShort)
			return
		}
		if opts.ReadyCheck != nil {
			rCtx, cancel := context.WithTimeout(c.Request.Context(), readyTimeout)
			defer cancel()
			if err := opts.ReadyCheck(rCtx); err != nil {
				httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "upstream not ready", retryAfterShort)
				return
			}
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	v1 := router.Group("/v1")
	v1.Use(
		middleware.RequestBudget(opts.MaxConcurrentRequests),
		middleware.MaxBody(maxRequestBytes),
	)
	v1.GET("/entries", func(c *gin.Context) {
		if !checkBearerAuth(c.GetHeader("Authorization"), tokenDigest) {
			c.Header("WWW-Authenticate", "Bearer")
			httpx.WriteError(c, http.StatusUnauthorized, "unauthenticated", "authentication required")
			return
		}

		// Re-parse raw query strictly to catch invalid percent-encoding.
		if _, err := parseQueryStrict(c.Request.URL.RawQuery); err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "invalid query string")
			return
		}

		rawSource := c.Query("source")
		if strings.TrimSpace(rawSource) == "" {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "source query parameter is required")
			return
		}
		canon, err := opts.Normalizer.ParseClientSource(rawSource)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_source", "source is not an allowed RSSHub route")
			return
		}

		limit, err := parseBoundedInt(c.Query("limit"), defaultLimit, minLimit, maxLimit)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_limit", "limit must be an integer between 1 and 200")
			return
		}
		offset, err := parseBoundedInt(c.Query("offset"), 0, minOffset, maxOffset)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_offset", "offset must be an integer between 0 and 1000000")
			return
		}

		res, err := opts.Service.GetEntries(c.Request.Context(), service.EntriesRequest{
			Canonical: canon,
			Limit:     limit,
			Offset:    offset,
		})
		if err != nil {
			writeServiceError(c, err)
			return
		}

		release, ok := respBudget.tryAcquire(int64(len(res.Payload)))
		if !ok {
			httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "response memory budget saturated", retryAfterShort)
			return
		}
		defer release()

		cacheControl := "private, max-age=0, must-revalidate"
		if res.Cacheable {
			cacheControl = maxAgeStr
		}
		c.Header("ETag", res.ETag)
		c.Header("Cache-Control", cacheControl)

		if matchesIfNoneMatch(c.GetHeader("If-None-Match"), res.ETag) {
			c.Status(http.StatusNotModified)
			return
		}

		c.Data(http.StatusOK, jsonContentType, res.Payload)
	})

	return router, nil
}

func checkBearerAuth(header string, expectedDigest [32]byte) bool {
	if header == "" {
		return false
	}
	parts := strings.SplitN(header, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return false
	}
	token := parts[1]
	if token == "" || strings.ContainsAny(token, " \t\r\n") {
		return false
	}
	actual := sha256.Sum256([]byte(token))
	return subtle.ConstantTimeCompare(actual[:], expectedDigest[:]) == 1
}

func parseQueryStrict(raw string) (map[string][]string, error) {
	if raw == "" {
		return nil, nil
	}
	out := make(map[string][]string)
	for raw != "" {
		var key string
		key, raw, _ = strings.Cut(raw, "&")
		if strings.Contains(key, ";") {
			return nil, errors.New("semicolon in query")
		}
		if key == "" {
			continue
		}
		k, v, _ := strings.Cut(key, "=")
		dk, err := unescapeQuery(k)
		if err != nil {
			return nil, err
		}
		dv, err := unescapeQuery(v)
		if err != nil {
			return nil, err
		}
		out[dk] = append(out[dk], dv)
	}
	return out, nil
}

func unescapeQuery(s string) (string, error) {
	for i := 0; i < len(s); i++ {
		if s[i] == '%' {
			if i+2 >= len(s) || !isHex(s[i+1]) || !isHex(s[i+2]) {
				return "", errors.New("invalid escape")
			}
			i += 2
		}
	}
	return s, nil
}

func isHex(b byte) bool {
	return (b >= '0' && b <= '9') || (b >= 'a' && b <= 'f') || (b >= 'A' && b <= 'F')
}

func parseBoundedInt(raw string, def, minVal, maxVal int) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return def, nil
	}
	n, err := strconv.Atoi(trimmed)
	if err != nil || n < minVal || n > maxVal {
		return 0, errors.New("out of range")
	}
	return n, nil
}

func writeServiceError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrSourceDisabled):
		httpx.WriteError(c, http.StatusConflict, "source_disabled", "source feed is disabled")
	case errors.Is(err, service.ErrSourceMigrationRequired):
		httpx.WriteError(c, http.StatusConflict, "source_migration_required", "source feed requires migration")
	case errors.Is(err, service.ErrUpstreamUnavailable):
		httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "upstream_unavailable", "upstream service unavailable", retryAfterShort)
	case errors.Is(err, service.ErrShuttingDown), errors.Is(err, service.ErrServiceBusy):
		httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "service temporarily unavailable", retryAfterShort)
	case errors.Is(err, service.ErrUpstreamError):
		httpx.WriteError(c, http.StatusBadGateway, "upstream_error", "upstream request failed")
	case errors.Is(err, context.DeadlineExceeded):
		httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "upstream_unavailable", "upstream request timed out", retryAfterShort)
	case errors.Is(err, context.Canceled):
		httpx.WriteError(c, http.StatusBadGateway, "upstream_error", "request canceled")
	default:
		httpx.WriteError(c, http.StatusInternalServerError, "internal", "internal server error")
	}
}

func matchesIfNoneMatch(header, etag string) bool {
	if header == "" || etag == "" {
		return false
	}
	target := strings.TrimPrefix(etag, "W/")
	for _, part := range strings.Split(header, ",") {
		cand := strings.TrimSpace(part)
		if cand == "" {
			continue
		}
		if cand == "*" {
			return true
		}
		cand = strings.TrimPrefix(cand, "W/")
		if cand == target {
			return true
		}
	}
	return false
}

func allowedMethodsForPath(path string) string {
	switch path {
	case "/health/live", "/health/ready", "/v1/entries":
		return "GET"
	default:
		return ""
	}
}
