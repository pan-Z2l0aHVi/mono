package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func testHTTPConfig() HTTPConfig {
	return HTTPConfig{
		CORSAllowAll:        true,
		MaxBodyBytes:        1024,
		MaxInflightRequests: 4,
	}
}

func TestIngestContentTypesAndRequestID(t *testing.T) {
	httpCfg := testHTTPConfig()
	store := repository.NewMemoryRawStore(100)
	svc := service.NewIngestService(store, 100, 5*time.Second)
	var ready atomic.Bool
	ready.Store(true)

	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, StorePing: store.Ping, Ingest: svc, Ready: &ready})
	validBody := `{"event":"pv","timestamp":1765274758000,"payload":{"app":"demo"}}`

	for _, ct := range []string{"text/plain", "text/plain; charset=utf-8", "application/json", "APPLICATION/JSON; charset=utf-8", ""} {
		req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(validBody))
		if ct != "" {
			req.Header.Set("Content-Type", ct)
		}
		req.Header.Set("X-Request-ID", "valid-id_123")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		if rec.Code != http.StatusAccepted {
			t.Fatalf("ct=%q: status=%d body=%s, want 202", ct, rec.Code, rec.Body.String())
		}
		if rec.Header().Get("X-Request-ID") != "valid-id_123" {
			t.Fatalf("expected echoed X-Request-ID, got %q", rec.Header().Get("X-Request-ID"))
		}
	}

	// Unsupported Content-Type returns 415 with CORS header intact.
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(validBody))
	req.Header.Set("Content-Type", "application/xml")
	req.Header.Set("X-Request-ID", "bad\nid")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("status=%d, want 415", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("expected CORS header on 415, got %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec.Header().Get("X-Request-ID") == "bad\nid" || rec.Header().Get("X-Request-ID") == "" {
		t.Fatalf("expected regenerated X-Request-ID, got %q", rec.Header().Get("X-Request-ID"))
	}
}

func TestCORSAllowlistAndVaryOrigin(t *testing.T) {
	httpCfg := testHTTPConfig()
	httpCfg.CORSAllowAll = false
	httpCfg.CORSAllowedOrigins = []string{"https://a.example.com", "https://b.example.com"}

	store := repository.NewMemoryRawStore(100)
	svc := service.NewIngestService(store, 100, 5*time.Second)
	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, StorePing: store.Ping, Ingest: svc})

	// Preflight from allowed origin.
	req := httptest.NewRequest(http.MethodOptions, "/v1/ingest", nil)
	req.Header.Set("Origin", "https://a.example.com")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("OPTIONS status=%d, want 204", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://a.example.com" {
		t.Fatalf("Access-Control-Allow-Origin=%q, want https://a.example.com", rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec.Header().Get("Vary") != "Origin" {
		t.Fatalf("Vary=%q, want Origin", rec.Header().Get("Vary"))
	}
	if rec.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Fatal("Access-Control-Allow-Credentials must not be set")
	}

	// Request from disallowed origin still includes Vary: Origin and omits Access-Control-Allow-Origin.
	req2 := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{}`))
	req2.Header.Set("Origin", "https://evil.example.com")
	req2.Header.Set("Content-Type", "application/json")
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("status=%d, want 400", rec2.Code)
	}
	if rec2.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("unexpected Access-Control-Allow-Origin for disallowed origin: %q", rec2.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec2.Header().Get("Vary") != "Origin" {
		t.Fatalf("Vary=%q, want Origin", rec2.Header().Get("Vary"))
	}

	// OPTIONS on unregistered route returns 404 rather than 204.
	req3 := httptest.NewRequest(http.MethodOptions, "/unknown", nil)
	rec3 := httptest.NewRecorder()
	router.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusNotFound {
		t.Fatalf("OPTIONS /unknown status=%d, want 404", rec3.Code)
	}
}

func TestMaxBodyBytesReturns413(t *testing.T) {
	httpCfg := testHTTPConfig()
	httpCfg.MaxBodyBytes = 64
	store := repository.NewMemoryRawStore(100)
	svc := service.NewIngestService(store, 100, 5*time.Second)
	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, StorePing: store.Ping, Ingest: svc})

	large := `{"event":"pv","timestamp":1765274758000,"payload":{"data":"` + strings.Repeat("x", 128) + `"}}`
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(large))
	req.Header.Set("Content-Type", "text/plain")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status=%d body=%s, want 413", rec.Code, rec.Body.String())
	}
}

type blockingRawStore struct {
	started chan struct{}
	release chan struct{}
	err     error
}

func (b *blockingRawStore) AppendBatch(_ context.Context, _ []domain.RawEvent) error {
	if b.started != nil {
		b.started <- struct{}{}
		<-b.release
	}
	return b.err
}

func (b *blockingRawStore) Ping(context.Context) error  { return nil }
func (b *blockingRawStore) Close(context.Context) error { return nil }

func TestInflightLimitIsolatesHealthProbes(t *testing.T) {
	httpCfg := testHTTPConfig()
	httpCfg.MaxInflightRequests = 1
	store := &blockingRawStore{started: make(chan struct{}, 1), release: make(chan struct{})}
	svc := service.NewIngestService(store, 100, 5*time.Second)
	var ready atomic.Bool
	ready.Store(true)

	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, StorePing: store.Ping, Ingest: svc, Ready: &ready})

	done := make(chan int, 1)
	var releaseOnce sync.Once
	release := func() {
		releaseOnce.Do(func() { close(store.release) })
	}
	var drained atomic.Bool
	go func() {
		req := httptest.NewRequest(http.MethodPost, "/v1/ingest", bytes.NewBufferString(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		done <- rec.Code
	}()
	t.Cleanup(func() {
		release()
		if !drained.Load() {
			<-done
		}
	})

	<-store.started

	// Second ingest hits 429.
	req2 := httptest.NewRequest(http.MethodPost, "/v1/ingest", bytes.NewBufferString(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusTooManyRequests {
		t.Fatalf("second ingest status=%d, want 429", rec2.Code)
	}

	// Health probes remain 200 while ingest is saturated.
	for _, path := range []string{"/health/live", "/health/ready"} {
		hReq := httptest.NewRequest(http.MethodGet, path, nil)
		hRec := httptest.NewRecorder()
		router.ServeHTTP(hRec, hReq)
		if hRec.Code != http.StatusOK {
			t.Fatalf("%s status=%d while saturated, want 200", path, hRec.Code)
		}
	}

	release()
	code := <-done
	drained.Store(true)
	if code != http.StatusAccepted {
		t.Fatalf("first ingest status=%d, want 202", code)
	}
}

func TestStoreUnavailableReturns503AndReadyFlag(t *testing.T) {
	httpCfg := testHTTPConfig()
	memStore := repository.NewMemoryRawStore(100)
	failingStore := &blockingRawStore{err: errors.New("disk full")}
	svc := service.NewIngestService(failingStore, 100, 5*time.Second)
	var ready atomic.Bool
	ready.Store(false)

	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, StorePing: memStore.Ping, Ingest: svc, Ready: &ready})

	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status=%d, want 503", rec.Code)
	}

	var body map[string]map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body["error"]["code"] != "ingest_unavailable" {
		t.Fatalf("unexpected 503 body: %s", rec.Body.String())
	}

	// /health/ready returns 503 when ready=false.
	hRec := httptest.NewRecorder()
	router.ServeHTTP(hRec, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if hRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("/health/ready status=%d when ready=false, want 503", hRec.Code)
	}

	// Ready=true but closed store also returns 503.
	ready.Store(true)
	_ = memStore.Close(context.Background())
	hRec2 := httptest.NewRecorder()
	router.ServeHTTP(hRec2, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if hRec2.Code != http.StatusServiceUnavailable {
		t.Fatalf("/health/ready status=%d when store closed, want 503", hRec2.Code)
	}
}

type panicRawStore struct{}

func (panicRawStore) AppendBatch(context.Context, []domain.RawEvent) error {
	panic(errors.New("boom"))
}
func (panicRawStore) Ping(context.Context) error  { return nil }
func (panicRawStore) Close(context.Context) error { return nil }

func TestRecoveryReturns500Envelope(t *testing.T) {
	httpCfg := testHTTPConfig()
	svc := service.NewIngestService(panicRawStore{}, 100, 5*time.Second)
	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: httpCfg, Ingest: svc})

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{"event":"pv","timestamp":1765274758000,"payload":{}}`)))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status=%d, want 500", rec.Code)
	}
}

type stubWorkerStatus struct {
	role    string
	healthy bool
}

func (s stubWorkerStatus) Role() string  { return s.role }
func (s stubWorkerStatus) Healthy() bool { return s.healthy }

func TestWorkerModeRouterHidesIngestAndReportsRole(t *testing.T) {
	httpCfg := testHTTPConfig()
	store := repository.NewMemoryRawStore(16)
	r := NewRouter(RouterDeps{
		HTTP:      httpCfg,
		StorePing: store.Ping,
		Worker:    stubWorkerStatus{role: "standby", healthy: true},
	})

	// /v1/ingest must return 404 when Ingest capability is omitted.
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("POST /v1/ingest without Ingest status=%d, want 404", w.Code)
	}

	// /health/ready returns 200 with role JSON.
	req2 := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK || !strings.Contains(w2.Body.String(), `"role":"standby"`) {
		t.Fatalf("GET /health/ready status=%d body=%s", w2.Code, w2.Body.String())
	}

	// Unhealthy worker returns 503.
	rUnhealthy := NewRouter(RouterDeps{
		HTTP:      httpCfg,
		StorePing: store.Ping,
		Worker:    stubWorkerStatus{role: "standby", healthy: false},
	})
	req3 := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
	w3 := httptest.NewRecorder()
	rUnhealthy.ServeHTTP(w3, req3)
	if w3.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET /health/ready unhealthy status=%d, want 503", w3.Code)
	}
}

type stubRouterQueryExecutor struct{}

func (stubRouterQueryExecutor) FetchRollups(context.Context, query.RollupFilter) (query.RollupPage, error) {
	return query.RollupPage{Items: []query.RollupItem{}}, nil
}

func (stubRouterQueryExecutor) FetchEvents(context.Context, query.EventFilter) (query.EventPage, error) {
	return query.EventPage{Items: []query.EventItem{}}, nil
}

func TestQueryRoutesMountingAndAuth(t *testing.T) {
	querySvc := query.NewService(stubRouterQueryExecutor{})
	cases := []struct {
		name      string
		query     *QueryCapability
		wantMount bool
	}{
		{name: "nil query capability hides query routes", query: nil, wantMount: false},
		{name: "empty token hides query routes", query: &QueryCapability{Service: querySvc, Token: ""}, wantMount: false},
		{name: "nil service hides query routes", query: &QueryCapability{Service: nil, Token: "sec"}, wantMount: false},
		{name: "service and token mounts query routes", query: &QueryCapability{Service: querySvc, Token: "sec"}, wantMount: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := NewRouter(RouterDeps{
				Logger: testLogger(),
				HTTP:   testHTTPConfig(),
				Query:  tc.query,
			})

			for _, path := range []string{
				"/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02",
				"/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z",
			} {
				recNoAuth := httptest.NewRecorder()
				r.ServeHTTP(recNoAuth, httptest.NewRequest(http.MethodGet, path, nil))
				if !tc.wantMount {
					if recNoAuth.Code != http.StatusNotFound {
						t.Fatalf("GET %s without auth status=%d, want 404", path, recNoAuth.Code)
					}
					continue
				}
				if recNoAuth.Code != http.StatusUnauthorized {
					t.Fatalf("GET %s without auth status=%d, want 401", path, recNoAuth.Code)
				}

				reqAuth := httptest.NewRequest(http.MethodGet, path, nil)
				reqAuth.Header.Set("Authorization", "Bearer sec")
				recAuth := httptest.NewRecorder()
				r.ServeHTTP(recAuth, reqAuth)
				if recAuth.Code != http.StatusOK {
					t.Fatalf("GET %s with auth status=%d body=%s, want 200", path, recAuth.Code, recAuth.Body.String())
				}
			}
		})
	}
}

func TestReadyEndpointSetsBoundedPingTimeout(t *testing.T) {
	var ready atomic.Bool
	ready.Store(true)

	var observedDeadline time.Duration
	var hasDeadline bool
	ping := func(ctx context.Context) error {
		dl, ok := ctx.Deadline()
		hasDeadline = ok
		if ok {
			observedDeadline = time.Until(dl)
		}
		return context.DeadlineExceeded
	}

	store := repository.NewMemoryRawStore(10)
	svc := service.NewIngestService(store, 10, 5*time.Second)
	router := NewRouter(RouterDeps{Logger: testLogger(), HTTP: testHTTPConfig(), StorePing: ping, Ingest: svc, Ready: &ready})

	req := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status=%d body=%s, want 503", rec.Code, rec.Body.String())
	}
	if !hasDeadline {
		t.Fatal("expected /health/ready to pass a context with deadline to StorePing")
	}
	if observedDeadline <= 0 || observedDeadline > readyCheckTimeout {
		t.Fatalf("unexpected StorePing deadline remaining=%v (want within 0..%v)", observedDeadline, readyCheckTimeout)
	}
}
