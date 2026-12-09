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
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func testConfig() config.Config {
	return config.Config{
		HTTPAddr:            ":8081",
		LogFormat:           "json",
		LogLevel:            slog.LevelInfo,
		ShutdownTimeout:     20 * time.Second,
		StoreWriteTimeout:   5 * time.Second,
		MaxBodyBytes:        1024,
		MaxBatchSize:        100,
		MaxInflightRequests: 4,
		CORSAllowAll:        true,
		MemorySinkCapacity:  100,
	}
}

func TestIngestContentTypesAndRequestID(t *testing.T) {
	cfg := testConfig()
	store := repository.NewMemoryRawStore(cfg.MemorySinkCapacity)
	svc := service.NewIngestService(store, cfg.MaxBatchSize, cfg.StoreWriteTimeout)
	var ready atomic.Bool
	ready.Store(true)

	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Store: store, Service: svc, Ready: &ready})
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
	cfg := testConfig()
	cfg.CORSAllowAll = false
	cfg.CORSAllowedOrigins = []string{"https://a.example.com", "https://b.example.com"}

	store := repository.NewMemoryRawStore(cfg.MemorySinkCapacity)
	svc := service.NewIngestService(store, cfg.MaxBatchSize, cfg.StoreWriteTimeout)
	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Store: store, Service: svc})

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
	cfg := testConfig()
	cfg.MaxBodyBytes = 64
	store := repository.NewMemoryRawStore(cfg.MemorySinkCapacity)
	svc := service.NewIngestService(store, cfg.MaxBatchSize, cfg.StoreWriteTimeout)
	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Store: store, Service: svc})

	large := `{"event":"pv","timestamp":1765274758000,"payload":{"data":"` + strings.Repeat("x", 128) + `"}}`
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(large))
	req.Header.Set("Content-Type", "text/plain")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status=%d body=%s, want 413", rec.Code, rec.Body.String())
	}
}

type blockingService struct {
	started chan struct{}
	release chan struct{}
	err     error
}

func (b *blockingService) Ingest(context.Context, []byte, string) (domain.IngestResult, error) {
	if b.started != nil {
		b.started <- struct{}{}
		<-b.release
	}
	if b.err != nil {
		return domain.IngestResult{}, b.err
	}
	return domain.IngestResult{Accepted: 1}, nil
}

func TestInflightLimitIsolatesHealthProbes(t *testing.T) {
	cfg := testConfig()
	cfg.MaxInflightRequests = 1
	store := repository.NewMemoryRawStore(cfg.MemorySinkCapacity)
	svc := &blockingService{started: make(chan struct{}, 1), release: make(chan struct{})}
	var ready atomic.Bool
	ready.Store(true)

	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Store: store, Service: svc, Ready: &ready})

	done := make(chan int, 1)
	go func() {
		req := httptest.NewRequest(http.MethodPost, "/v1/ingest", bytes.NewBufferString(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		done <- rec.Code
	}()

	<-svc.started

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

	close(svc.release)
	if code := <-done; code != http.StatusAccepted {
		t.Fatalf("first ingest status=%d, want 202", code)
	}
}

func TestStoreUnavailableReturns503AndReadyFlag(t *testing.T) {
	cfg := testConfig()
	store := repository.NewMemoryRawStore(cfg.MemorySinkCapacity)
	svc := &blockingService{err: domain.ErrStoreUnavailable}
	var ready atomic.Bool
	ready.Store(false)

	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Store: store, Service: svc, Ready: &ready})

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
	_ = store.Close(context.Background())
	hRec2 := httptest.NewRecorder()
	router.ServeHTTP(hRec2, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	if hRec2.Code != http.StatusServiceUnavailable {
		t.Fatalf("/health/ready status=%d when store closed, want 503", hRec2.Code)
	}
}

type panicService struct{}

func (panicService) Ingest(context.Context, []byte, string) (domain.IngestResult, error) {
	panic(errors.New("boom"))
}

func TestRecoveryReturns500Envelope(t *testing.T) {
	cfg := testConfig()
	router := NewRouter(RouterDeps{Logger: testLogger(), Config: cfg, Service: panicService{}})

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{}`)))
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
	gin.SetMode(gin.TestMode)
	cfg := testConfig()
	cfg.RunMode = config.RunModeWorker

	store := repository.NewMemoryRawStore(16)
	r := NewRouter(RouterDeps{
		Config: cfg,
		Store:  store,
		Worker: stubWorkerStatus{role: "standby", healthy: true},
	})

	// /v1/ingest must return 404 in worker mode.
	req := httptest.NewRequest(http.MethodPost, "/v1/ingest", strings.NewReader(`{"event":"pv","timestamp":1765274758000,"payload":{}}`))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("POST /v1/ingest in worker mode status=%d, want 404", w.Code)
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
		Config: cfg,
		Store:  store,
		Worker: stubWorkerStatus{role: "standby", healthy: false},
	})
	req3 := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
	w3 := httptest.NewRecorder()
	rUnhealthy.ServeHTTP(w3, req3)
	if w3.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET /health/ready unhealthy status=%d, want 503", w3.Code)
	}
}

type stubRouterQueryStore struct{}

func (stubRouterQueryStore) QueryRollups(context.Context, repository.RollupFilter) (repository.RollupPage, error) {
	return repository.RollupPage{Items: []repository.RollupItem{}}, nil
}

func (stubRouterQueryStore) QueryEvents(context.Context, repository.EventFilter) (repository.EventPage, error) {
	return repository.EventPage{Items: []repository.EventItem{}}, nil
}

func TestQueryRoutesMountingAndAuth(t *testing.T) {
	cases := []struct {
		name      string
		driver    string
		runMode   string
		token     string
		wantMount bool
	}{
		{name: "memory hides query routes even with token", driver: config.StorageDriverMemory, runMode: config.RunModeAll, token: "sec", wantMount: false},
		{name: "postgres empty token hides query routes", driver: config.StorageDriverPostgres, runMode: config.RunModeAll, token: "", wantMount: false},
		{name: "worker mode hides query routes", driver: config.StorageDriverPostgres, runMode: config.RunModeWorker, token: "sec", wantMount: false},
		{name: "postgres all mode with token mounts query routes", driver: config.StorageDriverPostgres, runMode: config.RunModeAll, token: "sec", wantMount: true},
		{name: "postgres ingest mode with token mounts query routes", driver: config.StorageDriverPostgres, runMode: config.RunModeIngest, token: "sec", wantMount: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := testConfig()
			cfg.StorageDriver = tc.driver
			cfg.RunMode = tc.runMode
			cfg.QueryAPIToken = tc.token

			r := NewRouter(RouterDeps{
				Logger:     testLogger(),
				Config:     cfg,
				QueryStore: stubRouterQueryStore{},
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
