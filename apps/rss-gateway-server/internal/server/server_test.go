package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

func init() {
	gin.SetMode(gin.TestMode)
}

type stubEntries struct {
	fn func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error)
}

func (s *stubEntries) GetEntries(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
	return s.fn(ctx, req)
}

func newTestRouter(t *testing.T, svc EntriesProvider, opts func(*RouterOptions)) *gin.Engine {
	t.Helper()
	norm, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
		BlockedPrefixes:       []string{"/transform", "/rsshub/transform"},
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}
	ro := RouterOptions{
		Normalizer:            norm,
		Service:               svc,
		GatewayToken:          "gateway-token-16b",
		CacheTTL:              45 * time.Second,
		MaxConcurrentRequests: 32,
		ResponseMemoryBudget:  1024,
	}
	if opts != nil {
		opts(&ro)
	}
	r, err := NewRouter(ro)
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}
	return r
}

func TestRouterAuthValidationETagAndNoCORS(t *testing.T) {
	payload := []byte(`{"source":"https://rss.greypan.com/a/b","feed":{"id":1,"title":"T"},"entries":[],"total":0,"limit":50,"offset":0}`)
	etag := `"0123456789abcdef0123456789abcdef"`

	r := newTestRouter(t, &stubEntries{
		fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
			return service.EntriesResult{Payload: payload, ETag: etag, Cacheable: req.Offset == 0 && req.Limit <= 100}, nil
		},
	}, nil)

	// Missing auth -> 401.
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil))
	if w.Code != http.StatusUnauthorized || w.Header().Get("WWW-Authenticate") != "Bearer" {
		t.Fatalf("expected 401 Bearer, got %d %q", w.Code, w.Header().Get("WWW-Authenticate"))
	}

	// Query token must NOT authenticate.
	wTok := httptest.NewRecorder()
	r.ServeHTTP(wTok, httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b&token=gateway-token-16b", nil))
	if wTok.Code != http.StatusUnauthorized {
		t.Fatalf("query token must be rejected with 401, got %d", wTok.Code)
	}

	// OPTIONS -> 405 with no CORS allow-origin header.
	wOpt := httptest.NewRecorder()
	reqOpt := httptest.NewRequest(http.MethodOptions, "/v1/entries?source=/a/b", nil)
	reqOpt.Header.Set("Authorization", "Bearer gateway-token-16b")
	r.ServeHTTP(wOpt, reqOpt)
	if wOpt.Code != http.StatusMethodNotAllowed || wOpt.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("OPTIONS must return 405 without CORS, got %d %v", wOpt.Code, wOpt.Header())
	}

	// Missing source / strict query validation / invalid source / invalid limit / invalid offset.
	badCases := []struct {
		url     string
		code    string
		wantMsg string
	}{
		{"/v1/entries", "invalid_request", "source query parameter is required"},
		{"/v1/entries?source=/a/b&x=%ZZ", "invalid_request", "invalid query string"},
		{"/v1/entries?source=/a/b;limit=1", "invalid_request", "invalid query string"},
		{"/v1/entries?source=/a/b&token=secret", "invalid_request", "query token parameters are not allowed"},
		{"/v1/entries?source=/a/b&TOKEN=secret", "invalid_request", "query token parameters are not allowed"},
		{"/v1/entries?source=/a/b&key=secret", "invalid_request", "query token parameters are not allowed"},
		{"/v1/entries?source=/a/b&%74oken=secret", "invalid_request", "query token parameters are not allowed"},
		{"/v1/entries?source=/a/b&foo=1&token=secret&source=/c/d", "invalid_request", "query token parameters are not allowed"},
		{"/v1/entries?source=/a/b&foo=1", "invalid_request", "unknown query parameter"},
		{"/v1/entries?source=/a/b&foo=1&source=/c/d", "invalid_request", "unknown query parameter"},
		{"/v1/entries?source=/a/b&source=/c/d", "invalid_request", "duplicate query parameter"},
		{"/v1/entries?source=/a/b&%73ource=/c/d", "invalid_request", "duplicate query parameter"},
		{"/v1/entries?source=/a/b&limit=10&limit=20", "invalid_request", "duplicate query parameter"},
		{"/v1/entries?source=https://evil.com/a", "invalid_source", ""},
		{"/v1/entries?source=/a/b&limit=0", "invalid_limit", ""},
		{"/v1/entries?source=/a/b&limit=201", "invalid_limit", ""},
		{"/v1/entries?source=/a/b&offset=-1", "invalid_offset", ""},
		{"/v1/entries?source=/a/b&offset=1000001", "invalid_offset", ""},
	}
	for _, tc := range badCases {
		wBad := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, tc.url, nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		r.ServeHTTP(wBad, req)
		if wBad.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d", tc.url, wBad.Code)
		}
		var env httpx.ErrorEnvelope
		_ = json.Unmarshal(wBad.Body.Bytes(), &env)
		if env.Error.Code != tc.code {
			t.Fatalf("%s: expected code %q, got %q", tc.url, tc.code, env.Error.Code)
		}
		if tc.wantMsg != "" && env.Error.Message != tc.wantMsg {
			t.Fatalf("%s: expected message %q, got %q", tc.url, tc.wantMsg, env.Error.Message)
		}
	}

	// 200 OK with strong ETag & private max-age=45 (fallback when HasMaxAge is false) and no Age header.
	wOK := httptest.NewRecorder()
	reqOK := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
	reqOK.Header.Set("Authorization", "Bearer gateway-token-16b")
	r.ServeHTTP(wOK, reqOK)
	if wOK.Code != http.StatusOK || wOK.Header().Get("ETag") != etag || wOK.Header().Get("Cache-Control") != "private, max-age=45" || wOK.Header().Get("Age") != "" {
		t.Fatalf("unexpected 200 response: code=%d etag=%q cc=%q age=%q", wOK.Code, wOK.Header().Get("ETag"), wOK.Header().Get("Cache-Control"), wOK.Header().Get("Age"))
	}

	// 304 Not Modified for weak/strong/list If-None-Match.
	w304 := httptest.NewRecorder()
	req304 := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
	req304.Header.Set("Authorization", "Bearer gateway-token-16b")
	req304.Header.Set("If-None-Match", `"other", W/`+etag)
	r.ServeHTTP(w304, req304)
	if w304.Code != http.StatusNotModified || w304.Body.Len() != 0 || w304.Header().Get("ETag") != etag {
		t.Fatalf("unexpected 304 response: code=%d len=%d etag=%q", w304.Code, w304.Body.Len(), w304.Header().Get("ETag"))
	}

	// Trailing slash must NOT redirect (301) prior to auth; return 404.
	wSlash := httptest.NewRecorder()
	r.ServeHTTP(wSlash, httptest.NewRequest(http.MethodGet, "/v1/entries/?source=/a/b", nil))
	if wSlash.Code != http.StatusNotFound {
		t.Fatalf("trailing slash must return 404 without redirect, got %d", wSlash.Code)
	}

	// Non-cacheable request gets must-revalidate.
	wNC := httptest.NewRecorder()
	reqNC := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b&offset=10", nil)
	reqNC.Header.Set("Authorization", "Bearer gateway-token-16b")
	r.ServeHTTP(wNC, reqNC)
	if wNC.Code != http.StatusOK || wNC.Header().Get("Cache-Control") != "private, max-age=0, must-revalidate" {
		t.Fatalf("unexpected non-cacheable Cache-Control: %q", wNC.Header().Get("Cache-Control"))
	}
}

func TestRouterUsesRemainingMaxAgeWithoutAgeHeader(t *testing.T) {
	payload := []byte(`{"source":"https://rss.greypan.com/a/b","feed":{"id":1,"title":"T"},"entries":[],"total":0,"limit":50,"offset":0}`)
	etag := `"0123456789abcdef0123456789abcdef"`

	cases := []struct {
		name      string
		maxAge    time.Duration
		hasMaxAge bool
		wantCC    string
	}{
		{"remaining_17s", 17*time.Second + 900*time.Millisecond, true, "private, max-age=17"},
		{"negative_clamped_to_zero", -3 * time.Second, true, "private, max-age=0"},
		{"unset_falls_back_to_cache_ttl", 0, false, "private, max-age=45"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newTestRouter(t, &stubEntries{
				fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
					return service.EntriesResult{
						Payload:   payload,
						ETag:      etag,
						Cacheable: true,
						MaxAge:    tc.maxAge,
						HasMaxAge: tc.hasMaxAge,
					}, nil
				},
			}, nil)
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
			req.Header.Set("Authorization", "Bearer gateway-token-16b")
			r.ServeHTTP(w, req)
			if w.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d", w.Code)
			}
			if got := w.Header().Get("Cache-Control"); got != tc.wantCC {
				t.Fatalf("Cache-Control = %q, want %q", got, tc.wantCC)
			}
			if age := w.Header().Get("Age"); age != "" {
				t.Fatalf("Age header must not be emitted, got %q", age)
			}
		})
	}
}

func TestRouterHealthReadyAndResponseMemoryBudget(t *testing.T) {
	var draining atomic.Bool
	var readyErr error
	r := newTestRouter(t, &stubEntries{
		fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
			return service.EntriesResult{Payload: make([]byte, 2048), ETag: `"big"`}, nil
		},
	}, func(ro *RouterOptions) {
		ro.Draining = &draining
		ro.ResponseMemoryBudget = 1024
		ro.ReadyCheck = func(ctx context.Context) error { return readyErr }
	})

	// Live is always 200.
	wLive := httptest.NewRecorder()
	r.ServeHTTP(wLive, httptest.NewRequest(http.MethodGet, "/health/live", nil))
	if wLive.Code != http.StatusOK {
		t.Fatalf("expected 200 live, got %d", wLive.Code)
	}

	// Ready 200 -> upstream err 503 -> draining 503.
	wReady := httptest.NewRecorder()
	r.ServeHTTP(wReady, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if wReady.Code != http.StatusOK {
		t.Fatalf("expected 200 ready, got %d", wReady.Code)
	}
	readyErr = errors.New("down")
	wReadyFail := httptest.NewRecorder()
	r.ServeHTTP(wReadyFail, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if wReadyFail.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 ready when upstream fails, got %d", wReadyFail.Code)
	}
	readyErr = nil
	draining.Store(true)
	wDrain := httptest.NewRecorder()
	r.ServeHTTP(wDrain, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if wDrain.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 ready when draining, got %d", wDrain.Code)
	}

	// Payload exceeding ResponseMemoryBudget returns 503.
	wBudget := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
	req.Header.Set("Authorization", "Bearer gateway-token-16b")
	r.ServeHTTP(wBudget, req)
	if wBudget.Code != http.StatusServiceUnavailable || wBudget.Header().Get("Retry-After") != "5" {
		t.Fatalf("expected 503 on memory budget saturation, got %d", wBudget.Code)
	}

	// Health endpoints must stay 200 even when /v1 RequestBudget is completely saturated.
	entered := make(chan struct{})
	release := make(chan struct{})
	rSat := newTestRouter(t, &stubEntries{
		fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
			close(entered)
			<-release
			return service.EntriesResult{Payload: []byte(`{}`), ETag: `"ok"`}, nil
		},
	}, func(ro *RouterOptions) {
		ro.MaxConcurrentRequests = 1
	})
	done := make(chan struct{})
	go func() {
		defer close(done)
		wBusy := httptest.NewRecorder()
		reqBusy := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
		reqBusy.Header.Set("Authorization", "Bearer gateway-token-16b")
		rSat.ServeHTTP(wBusy, reqBusy)
	}()
	select {
	case <-entered:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for slow /v1 handler")
	}
	wLiveSat := httptest.NewRecorder()
	rSat.ServeHTTP(wLiveSat, httptest.NewRequest(http.MethodGet, "/health/live", nil))
	if wLiveSat.Code != http.StatusOK {
		t.Fatalf("/health/live must stay 200 when /v1 budget is full, got %d", wLiveSat.Code)
	}
	close(release)
	<-done
}

func TestRouterServiceErrorMapping(t *testing.T) {
	cases := []struct {
		err  error
		want int
		code string
	}{
		{service.ErrSourceDisabled, http.StatusConflict, "source_disabled"},
		{service.ErrSourceMigrationRequired, http.StatusConflict, "source_migration_required"},
		{service.ErrUpstreamUnavailable, http.StatusServiceUnavailable, "upstream_unavailable"},
		{service.ErrServiceBusy, http.StatusServiceUnavailable, "service_unavailable"},
		{service.ErrShuttingDown, http.StatusServiceUnavailable, "service_unavailable"},
		{service.ErrUpstreamError, http.StatusBadGateway, "upstream_error"},
	}

	for _, tc := range cases {
		r := newTestRouter(t, &stubEntries{
			fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
				return service.EntriesResult{}, tc.err
			},
		}, nil)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b", nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		r.ServeHTTP(w, req)
		if w.Code != tc.want {
			t.Fatalf("%v: got %d, want %d", tc.err, w.Code, tc.want)
		}
		var env httpx.ErrorEnvelope
		_ = json.Unmarshal(w.Body.Bytes(), &env)
		if env.Error.Code != tc.code {
			t.Fatalf("%v: got code %q, want %q", tc.err, env.Error.Code, tc.code)
		}
	}
}

func TestRuntimeGracefulShutdown(t *testing.T) {
	var draining atomic.Bool
	var beginCalled atomic.Bool
	var cancelCalled atomic.Bool
	var waitCalled atomic.Bool
	var closeCalled atomic.Bool

	rt, err := NewRuntime(RuntimeOptions{
		PublicAddr:       "127.0.0.1:0",
		PublicHandler:    http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) }),
		FeedProxyAddr:    "127.0.0.1:0",
		FeedProxyHandler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) }),
		ShutdownTimeout:  2 * time.Second,
		Draining:         &draining,
		BeginShutdown:    func() { beginCalled.Store(true) },
		CancelInFlight:   func() { cancelCalled.Store(true) },
		WaitShutdown:     func(ctx context.Context) bool { waitCalled.Store(true); return true },
		CloseL2:          func() error { closeCalled.Store(true); return nil },
	})
	if err != nil {
		t.Fatalf("NewRuntime: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Add(1)
	errCh := make(chan error, 1)
	go func() {
		defer wg.Done()
		errCh <- rt.Run(ctx)
	}()

	time.Sleep(50 * time.Millisecond)
	cancel()
	wg.Wait()

	if err := <-errCh; err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if !draining.Load() || !beginCalled.Load() || !cancelCalled.Load() || !waitCalled.Load() || !closeCalled.Load() {
		t.Fatalf("expected all shutdown hooks invoked")
	}
}

func TestRouterIncrementalSyncAndIncludeContentParams(t *testing.T) {
	var gotReq service.EntriesRequest
	r := newTestRouter(t, &stubEntries{
		fn: func(ctx context.Context, req service.EntriesRequest) (service.EntriesResult, error) {
			gotReq = req
			return service.EntriesResult{
				Payload:   []byte(`{"entries":[],"has_more":false,"max_entry_id":0}`),
				ETag:      `"cursor-etag"`,
				Cacheable: false,
			}, nil
		},
	}, nil)

	// Valid cursor + include_content=false + ETag/304 + non-cacheable Cache-Control.
	req := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b&after_id=100&changed_after=1700000000&include_content=false", nil)
	req.Header.Set("Authorization", "Bearer gateway-token-16b")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	if !gotReq.HasAfterID || gotReq.AfterID != 100 || !gotReq.HasChangedAfter || gotReq.ChangedAfter != 1700000000 || !gotReq.OmitContent {
		t.Fatalf("unexpected parsed EntriesRequest: %+v", gotReq)
	}
	if cc := w.Header().Get("Cache-Control"); cc != "private, max-age=0, must-revalidate" {
		t.Fatalf("unexpected Cache-Control for cursor query: %q", cc)
	}

	// If-None-Match on cursor query returns 304.
	req304 := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b&after_id=100", nil)
	req304.Header.Set("Authorization", "Bearer gateway-token-16b")
	req304.Header.Set("If-None-Match", `"cursor-etag"`)
	w304 := httptest.NewRecorder()
	r.ServeHTTP(w304, req304)
	if w304.Code != http.StatusNotModified {
		t.Fatalf("expected 304, got %d", w304.Code)
	}

	// Explicit after_id=0 and changed_after=0 set Has* flags; pure changed_after allows offset > 0.
	reqZero := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/a/b&changed_after=0&offset=10&include_content=true", nil)
	reqZero.Header.Set("Authorization", "Bearer gateway-token-16b")
	wZero := httptest.NewRecorder()
	r.ServeHTTP(wZero, reqZero)
	if wZero.Code != http.StatusOK || !gotReq.HasChangedAfter || gotReq.ChangedAfter != 0 || gotReq.Offset != 10 || gotReq.OmitContent {
		t.Fatalf("unexpected changed_after=0+offset=10 result: code=%d req=%+v", wZero.Code, gotReq)
	}

	// Invalid cases: strict validation & mutual exclusion.
	badCases := []struct {
		query string
		code  string
	}{
		{"source=/a/b&after_id=", "invalid_after_id"},
		{"source=/a/b&after_id=-1", "invalid_after_id"},
		{"source=/a/b&after_id=+5", "invalid_after_id"},
		{"source=/a/b&after_id=%2B5", "invalid_after_id"},
		{"source=/a/b&after_id=abc", "invalid_after_id"},
		{"source=/a/b&after_id=99999999999999999999999", "invalid_after_id"},
		{"source=/a/b&changed_after=", "invalid_changed_after"},
		{"source=/a/b&changed_after=-1", "invalid_changed_after"},
		{"source=/a/b&changed_after=253402300800", "invalid_changed_after"},
		{"source=/a/b&include_content=", "invalid_include_content"},
		{"source=/a/b&include_content=1", "invalid_include_content"},
		{"source=/a/b&include_content=TRUE", "invalid_include_content"},
		{"source=/a/b&include_content=%20false", "invalid_include_content"},
		{"source=/a/b&after_id=0&offset=1", "invalid_request"},
		{"source=/a/b&after_id=10&offset=5", "invalid_request"},
		{"source=/a/b&after_id=1&after_id=2", "invalid_request"},
	}
	for _, tc := range badCases {
		reqBad := httptest.NewRequest(http.MethodGet, "/v1/entries?"+tc.query, nil)
		reqBad.Header.Set("Authorization", "Bearer gateway-token-16b")
		wBad := httptest.NewRecorder()
		r.ServeHTTP(wBad, reqBad)
		if wBad.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d", tc.query, wBad.Code)
		}
		var env httpx.ErrorEnvelope
		_ = json.Unmarshal(wBad.Body.Bytes(), &env)
		if env.Error.Code != tc.code {
			t.Fatalf("%s: expected code %q, got %q", tc.query, tc.code, env.Error.Code)
		}
	}
}
