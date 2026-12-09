package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
)

func init() {
	gin.SetMode(gin.TestMode)
}

type stubQueryStore struct {
	lastRollupFilter repository.RollupFilter
	lastEventFilter  repository.EventFilter
	rollupPage       repository.RollupPage
	eventPage        repository.EventPage
}

func (s *stubQueryStore) QueryRollups(_ context.Context, filter repository.RollupFilter) (repository.RollupPage, error) {
	s.lastRollupFilter = filter
	if s.rollupPage.Items == nil {
		return repository.RollupPage{Items: []repository.RollupItem{}}, nil
	}
	return s.rollupPage, nil
}

func (s *stubQueryStore) QueryEvents(_ context.Context, filter repository.EventFilter) (repository.EventPage, error) {
	s.lastEventFilter = filter
	if s.eventPage.Items == nil {
		return repository.EventPage{Items: []repository.EventItem{}}, nil
	}
	return s.eventPage, nil
}

func newTestQueryEngine(store repository.QueryStore, token string) *gin.Engine {
	r := gin.New()
	h := NewQueryHandler(store, nil)
	g := r.Group("/v1", BearerAuth(token))
	g.GET("/rollups", h.HandleRollups)
	g.GET("/events", h.HandleEvents)
	return r
}

func TestBearerAuth(t *testing.T) {
	store := &stubQueryStore{}
	r := newTestQueryEngine(store, "super-secret")

	cases := []struct {
		name       string
		authHeader string
		wantCode   int
	}{
		{name: "missing header", authHeader: "", wantCode: http.StatusUnauthorized},
		{name: "wrong scheme", authHeader: "Basic secret", wantCode: http.StatusUnauthorized},
		{name: "empty bearer", authHeader: "Bearer ", wantCode: http.StatusUnauthorized},
		{name: "wrong token", authHeader: "Bearer wrong", wantCode: http.StatusUnauthorized},
		{name: "valid token", authHeader: "Bearer super-secret", wantCode: http.StatusOK},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02", nil)
			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != tc.wantCode {
				t.Fatalf("status=%d body=%s, want %d", rec.Code, rec.Body.String(), tc.wantCode)
			}
		})
	}
}

func TestHandleRollupsValidationAndAppFilter(t *testing.T) {
	store := &stubQueryStore{}
	r := newTestQueryEngine(store, "tok")

	badRequests := []string{
		"/v1/rollups",
		"/v1/rollups?granularity=5m&from=2026-12-01&to=2026-12-02",
		"/v1/rollups?granularity=1d&from=2026-12-02&to=2026-12-02",
		"/v1/rollups?granularity=1d&from=2026-12-03&to=2026-12-02",
		"/v1/rollups?granularity=1d&from=2025-01-01&to=2026-01-03",                     // > 366d
		"/v1/rollups?granularity=1h&from=2026-12-01T00:30:00Z&to=2026-12-01T02:00:00Z", // non-hour
		"/v1/rollups?granularity=1h&from=2026-11-01T00:00:00Z&to=2026-12-03T00:00:00Z", // > 31d
		"/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&limit=0",
		"/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&limit=2001",
		"/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&cursor=",
		"/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&cursor=not-valid-b64",
	}

	for _, path := range badRequests {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer tok")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("GET %s status=%d body=%s, want 400", path, rec.Code, rec.Body.String())
		}
	}

	// Mismatched 1h cursor on 1d endpoint must be rejected.
	c1h, _ := repository.EncodeRollupCursor(repository.RollupCursor{
		Bucket: time.Date(2026, 12, 1, 5, 0, 0, 0, time.UTC),
		App:    "web",
		Event:  "pv",
	})
	reqMismatch := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&cursor="+c1h, nil)
	reqMismatch.Header.Set("Authorization", "Bearer tok")
	recMismatch := httptest.NewRecorder()
	r.ServeHTTP(recMismatch, reqMismatch)
	if recMismatch.Code != http.StatusBadRequest {
		t.Fatalf("mismatched cursor status=%d, want 400", recMismatch.Code)
	}

	// Omitted app -> nil; ?app= -> empty string pointer; ?app=web -> "web" pointer.
	reqOmitted := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1h&from=2026-12-01T00:00:00Z&to=2026-12-01T02:00:00Z", nil)
	reqOmitted.Header.Set("Authorization", "Bearer tok")
	recOmitted := httptest.NewRecorder()
	r.ServeHTTP(recOmitted, reqOmitted)
	if recOmitted.Code != http.StatusOK {
		t.Fatalf("valid 1h status=%d body=%s", recOmitted.Code, recOmitted.Body.String())
	}
	if store.lastRollupFilter.App != nil || store.lastRollupFilter.Limit != 500 {
		t.Fatalf("expected nil App and default limit 500, got app=%v limit=%d", store.lastRollupFilter.App, store.lastRollupFilter.Limit)
	}

	reqEmptyApp := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&app=&limit=10", nil)
	reqEmptyApp.Header.Set("Authorization", "Bearer tok")
	recEmptyApp := httptest.NewRecorder()
	r.ServeHTTP(recEmptyApp, reqEmptyApp)
	if recEmptyApp.Code != http.StatusOK {
		t.Fatalf("valid ?app= status=%d", recEmptyApp.Code)
	}
	if store.lastRollupFilter.App == nil || *store.lastRollupFilter.App != "" || store.lastRollupFilter.Limit != 10 {
		t.Fatalf("expected non-nil empty App and limit 10, got app=%v limit=%d", store.lastRollupFilter.App, store.lastRollupFilter.Limit)
	}
}

func TestHandleEventsValidation(t *testing.T) {
	store := &stubQueryStore{}
	r := newTestQueryEngine(store, "tok")

	badRequests := []string{
		"/v1/events",
		"/v1/events?from=2026-12-01T00:00:00Z",
		"/v1/events?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z",
		"/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-09T00:00:00Z", // > 7d
		"/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&clock_skewed=yes",
		"/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&limit=201",
		"/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&cursor=invalid",
	}

	for _, path := range badRequests {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer tok")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("GET %s status=%d body=%s, want 400", path, rec.Code, rec.Body.String())
		}
	}

	reqOK := httptest.NewRequest(http.MethodGet, "/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&app=&clock_skewed=true", nil)
	reqOK.Header.Set("Authorization", "Bearer tok")
	recOK := httptest.NewRecorder()
	r.ServeHTTP(recOK, reqOK)
	if recOK.Code != http.StatusOK {
		t.Fatalf("GET /v1/events status=%d body=%s", recOK.Code, recOK.Body.String())
	}
	if store.lastEventFilter.App == nil || *store.lastEventFilter.App != "" {
		t.Fatalf("expected empty App pointer, got %v", store.lastEventFilter.App)
	}
	if store.lastEventFilter.ClockSkewed == nil || !*store.lastEventFilter.ClockSkewed {
		t.Fatalf("expected ClockSkewed=true, got %v", store.lastEventFilter.ClockSkewed)
	}
	if store.lastEventFilter.Limit != 50 {
		t.Fatalf("expected default limit 50, got %d", store.lastEventFilter.Limit)
	}

	var body eventsResponse
	if err := json.Unmarshal(recOK.Body.Bytes(), &body); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if body.Items == nil {
		t.Fatal("expected non-nil empty items slice in JSON")
	}
}
