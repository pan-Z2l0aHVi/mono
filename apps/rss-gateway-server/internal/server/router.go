package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/catalog"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

const (
	defaultLimit        = 50
	minLimit            = 1
	maxLimit            = 200
	defaultSourcesLimit = 20
	maxSourcesLimit     = 100
	minOffset           = 0
	maxOffset           = 1000000
	maxChangedAfter     = int64(253402300799) // 9999-12-31T23:59:59Z
	maxRequestBytes     = 1024
	readyTimeout        = 2 * time.Second
	jsonContentType     = "application/json; charset=utf-8"
	retryAfterShort     = "5"
	methodNotAllowed    = "method not allowed"
)

type EntriesProvider interface {
	GetEntries(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error)
}

type CatalogProvider interface {
	SearchSources(ctx context.Context, req catalog.SearchRequest) (catalog.SearchResult, error)
}

type RouterOptions struct {
	Normalizer            *source.Normalizer
	Service               EntriesProvider
	Catalog               CatalogProvider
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
	hasCatalog := opts.Catalog != nil
	router.NoMethod(func(c *gin.Context) {
		if allow := allowedMethodsForPath(c.Request.URL.Path, hasCatalog); allow != "" {
			c.Header("Allow", allow)
		}
		httpx.WriteError(c, http.StatusMethodNotAllowed, "method_not_allowed", methodNotAllowed)
	})

	tokenDigest := sha256.Sum256([]byte(opts.GatewayToken))
	respBudget := newWeightedBudget(opts.ResponseMemoryBudget)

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

		// Re-parse raw query strictly to catch invalid percent-encoding, forbidden
		// token/key query parameters, unknown parameters, and duplicates.
		queryParams, err := parseQueryStrict(c.Request.URL.RawQuery)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "invalid query string")
			return
		}
		if msg := validateEntriesQuery(queryParams); msg != "" {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", msg)
			return
		}

		rawSource := firstQueryValue(queryParams, "source")
		if strings.TrimSpace(rawSource) == "" {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "source query parameter is required")
			return
		}
		canon, err := opts.Normalizer.ParseClientSource(rawSource)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_source", "source is not an allowed RSSHub route")
			return
		}

		limit, err := parseBoundedInt(firstQueryValue(queryParams, "limit"), defaultLimit, minLimit, maxLimit)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_limit", "limit must be an integer between 1 and 200")
			return
		}
		offset, err := parseBoundedInt(firstQueryValue(queryParams, "offset"), 0, minOffset, maxOffset)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_offset", "offset must be an integer between 0 and 1000000")
			return
		}
		afterID, hasAfterID, err := parseStrictOptionalInt64(queryParams, "after_id", math.MaxInt64)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_after_id", "after_id must be a non-negative integer")
			return
		}
		changedAfter, hasChangedAfter, err := parseStrictOptionalInt64(queryParams, "changed_after", maxChangedAfter)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_changed_after", "changed_after must be a Unix timestamp in seconds between 0 and 253402300799")
			return
		}
		includeContent, err := parseStrictOptionalBool(queryParams, "include_content", true)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_include_content", "include_content must be true or false")
			return
		}
		if hasAfterID && offset > 0 {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "offset cannot be combined with after_id")
			return
		}

		res, err := opts.Service.GetEntries(c.Request.Context(), service.EntriesRequest{
			Canonical:       canon,
			Limit:           limit,
			Offset:          offset,
			AfterID:         afterID,
			HasAfterID:      hasAfterID,
			ChangedAfter:    changedAfter,
			HasChangedAfter: hasChangedAfter,
			OmitContent:     !includeContent,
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
			ttl := opts.CacheTTL
			if res.HasMaxAge {
				ttl = res.MaxAge
			}
			if ttl < 0 {
				ttl = 0
			}
			cacheControl = fmt.Sprintf("private, max-age=%d", int(ttl/time.Second))
		}
		c.Header("ETag", res.ETag)
		c.Header("Cache-Control", cacheControl)

		if matchesIfNoneMatch(c.GetHeader("If-None-Match"), res.ETag) {
			c.Status(http.StatusNotModified)
			return
		}

		c.Data(http.StatusOK, jsonContentType, res.Payload)
	})

	if opts.Catalog != nil {
		v1.GET("/sources", func(c *gin.Context) {
			if !checkBearerAuth(c.GetHeader("Authorization"), tokenDigest) {
				c.Header("WWW-Authenticate", "Bearer")
				httpx.WriteError(c, http.StatusUnauthorized, "unauthenticated", "authentication required")
				return
			}

			queryParams, err := parseQueryStrict(c.Request.URL.RawQuery)
			if err != nil {
				httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "invalid query string")
				return
			}
			if msg := validateSourcesQuery(queryParams); msg != "" {
				httpx.WriteError(c, http.StatusBadRequest, "invalid_request", msg)
				return
			}

			rawQ := firstQueryValue(queryParams, "q")
			if _, err := catalog.ParseQuery(rawQ); err != nil {
				httpx.WriteError(c, http.StatusBadRequest, "invalid_q", "q must be valid UTF-8 without control characters, up to 128 characters and 16 terms")
				return
			}

			limit, err := parseBoundedInt(firstQueryValue(queryParams, "limit"), defaultSourcesLimit, minLimit, maxSourcesLimit)
			if err != nil {
				httpx.WriteError(c, http.StatusBadRequest, "invalid_limit", "limit must be an integer between 1 and 100")
				return
			}
			offset, err := parseBoundedInt(firstQueryValue(queryParams, "offset"), 0, minOffset, maxOffset)
			if err != nil {
				httpx.WriteError(c, http.StatusBadRequest, "invalid_offset", "offset must be an integer between 0 and 1000000")
				return
			}

			res, err := opts.Catalog.SearchSources(c.Request.Context(), catalog.SearchRequest{
				Query:  rawQ,
				Limit:  limit,
				Offset: offset,
			})
			if err != nil {
				writeCatalogError(c, err)
				return
			}

			cacheControl := fmt.Sprintf("private, max-age=%d", int(opts.CacheTTL/time.Second))
			c.Header("ETag", res.ETag)
			c.Header("Cache-Control", cacheControl)

			if matchesIfNoneMatch(c.GetHeader("If-None-Match"), res.ETag) {
				c.Status(http.StatusNotModified)
				return
			}

			release, ok := respBudget.tryAcquire(int64(len(res.Payload)))
			if !ok {
				httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "response memory budget saturated", retryAfterShort)
				return
			}
			defer release()

			c.Data(http.StatusOK, jsonContentType, res.Payload)
		})
	}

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
		var part string
		part, raw, _ = strings.Cut(raw, "&")
		if strings.Contains(part, ";") {
			return nil, errors.New("semicolon in query")
		}
		if part == "" {
			continue
		}
		k, v, _ := strings.Cut(part, "=")
		dk, err := url.QueryUnescape(k)
		if err != nil {
			return nil, err
		}
		dv, err := url.QueryUnescape(v)
		if err != nil {
			return nil, err
		}
		out[dk] = append(out[dk], dv)
	}
	return out, nil
}

// validateEntriesQuery enforces deterministic precedence:
// 1. forbid token/key query parameters (case-insensitive)
// 2. forbid any parameter outside {source, limit, offset, after_id, changed_after, include_content}
// 3. forbid duplicate parameters
func validateEntriesQuery(params map[string][]string) string {
	for k := range params {
		if strings.EqualFold(k, "token") || strings.EqualFold(k, "key") {
			return "query token parameters are not allowed"
		}
	}
	for k := range params {
		switch k {
		case "source", "limit", "offset", "after_id", "changed_after", "include_content":
		default:
			return "unknown query parameter"
		}
	}
	for _, vals := range params {
		if len(vals) > 1 {
			return "duplicate query parameter"
		}
	}
	return ""
}

func firstQueryValue(params map[string][]string, key string) string {
	if vals := params[key]; len(vals) > 0 {
		return vals[0]
	}
	return ""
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

func allowedMethodsForPath(path string, hasCatalog bool) string {
	switch path {
	case "/health/live", "/health/ready", "/v1/entries":
		return "GET"
	case "/v1/sources":
		if hasCatalog {
			return "GET"
		}
		return ""
	default:
		return ""
	}
}

func validateSourcesQuery(params map[string][]string) string {
	for k := range params {
		if strings.EqualFold(k, "token") || strings.EqualFold(k, "key") {
			return "query token parameters are not allowed"
		}
	}
	for k := range params {
		switch k {
		case "q", "limit", "offset":
		default:
			return "unknown query parameter"
		}
	}
	for _, vals := range params {
		if len(vals) > 1 {
			return "duplicate query parameter"
		}
	}
	return ""
}

func writeCatalogError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, catalog.ErrInvalidQuery):
		httpx.WriteError(c, http.StatusBadRequest, "invalid_q", "q must be valid UTF-8 without control characters, up to 128 characters and 16 terms")
	case errors.Is(err, catalog.ErrUpstreamError):
		httpx.WriteError(c, http.StatusBadGateway, "upstream_error", "upstream request failed")
	default:
		writeServiceError(c, err)
	}
}

func parseStrictOptionalInt64(params map[string][]string, key string, maxVal int64) (int64, bool, error) {
	vals, ok := params[key]
	if !ok {
		return 0, false, nil
	}
	if len(vals) == 0 || vals[0] == "" {
		return 0, false, errors.New("empty integer")
	}
	raw := vals[0]
	for i := 0; i < len(raw); i++ {
		if raw[i] < '0' || raw[i] > '9' {
			return 0, false, errors.New("non-digit character")
		}
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 0 || n > maxVal {
		return 0, false, errors.New("out of range")
	}
	return n, true, nil
}

func parseStrictOptionalBool(params map[string][]string, key string, def bool) (bool, error) {
	vals, ok := params[key]
	if !ok {
		return def, nil
	}
	if len(vals) == 0 {
		return false, errors.New("empty boolean")
	}
	switch vals[0] {
	case "true":
		return true, nil
	case "false":
		return false, nil
	default:
		return false, errors.New("invalid boolean")
	}
}
