package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
)

func init() {
	gin.SetMode(gin.TestMode)
}

type stubQueryExecutor struct {
	lastRollupFilter query.RollupFilter
	lastEventFilter  query.EventFilter
	rollupPage       query.RollupPage
	eventPage        query.EventPage
	err              error
}

func (s *stubQueryExecutor) FetchRollups(_ context.Context, filter query.RollupFilter) (query.RollupPage, error) {
	s.lastRollupFilter = filter
	if s.err != nil {
		return query.RollupPage{}, s.err
	}
	return s.rollupPage, nil
}

func (s *stubQueryExecutor) FetchEvents(_ context.Context, filter query.EventFilter) (query.EventPage, error) {
	s.lastEventFilter = filter
	if s.err != nil {
		return query.EventPage{}, s.err
	}
	return s.eventPage, nil
}

func newTestQueryEngine(exec query.Executor, token string) *gin.Engine {
	r := gin.New()
	h := NewQueryHandler(query.NewService(exec), nil)
	g := r.Group("/v1", middleware.BearerAuth(token))
	g.GET("/rollups", h.HandleRollups)
	g.GET("/events", h.HandleEvents)
	return r
}

func TestBearerAuth(t *testing.T) {
	exec := &stubQueryExecutor{}
	r := newTestQueryEngine(exec, "super-secret")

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

func TestHandleRollupsHTTPBindingAndErrorMapping(t *testing.T) {
	exec := &stubQueryExecutor{}
	r := newTestQueryEngine(exec, "tok")

	// Validation error -> 400 invalid_query.
	reqBad := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=5m&from=2026-12-01&to=2026-12-02", nil)
	reqBad.Header.Set("Authorization", "Bearer tok")
	recBad := httptest.NewRecorder()
	r.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("bad request status=%d body=%s, want 400", recBad.Code, recBad.Body.String())
	}

	// Empty ?app= preserves empty string pointer distinct from omitted.
	reqEmptyApp := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02&app=&limit=10", nil)
	reqEmptyApp.Header.Set("Authorization", "Bearer tok")
	recEmptyApp := httptest.NewRecorder()
	r.ServeHTTP(recEmptyApp, reqEmptyApp)
	if recEmptyApp.Code != http.StatusOK {
		t.Fatalf("valid ?app= status=%d body=%s", recEmptyApp.Code, recEmptyApp.Body.String())
	}
	if exec.lastRollupFilter.App == nil || *exec.lastRollupFilter.App != "" || exec.lastRollupFilter.Limit != 10 {
		t.Fatalf("expected non-nil empty App and limit 10, got app=%v limit=%d", exec.lastRollupFilter.App, exec.lastRollupFilter.Limit)
	}

	// Backend failure -> 500 internal.
	exec.err = errors.New("db down")
	reqErr := httptest.NewRequest(http.MethodGet, "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02", nil)
	reqErr.Header.Set("Authorization", "Bearer tok")
	recErr := httptest.NewRecorder()
	r.ServeHTTP(recErr, reqErr)
	if recErr.Code != http.StatusInternalServerError {
		t.Fatalf("backend error status=%d body=%s, want 500", recErr.Code, recErr.Body.String())
	}
}

func TestHandleEventsHTTPBindingAndErrorMapping(t *testing.T) {
	exec := &stubQueryExecutor{}
	r := newTestQueryEngine(exec, "tok")

	reqBad := httptest.NewRequest(http.MethodGet, "/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&clock_skewed=yes", nil)
	reqBad.Header.Set("Authorization", "Bearer tok")
	recBad := httptest.NewRecorder()
	r.ServeHTTP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("bad events request status=%d body=%s, want 400", recBad.Code, recBad.Body.String())
	}

	reqOK := httptest.NewRequest(http.MethodGet, "/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&app=&clock_skewed=true", nil)
	reqOK.Header.Set("Authorization", "Bearer tok")
	recOK := httptest.NewRecorder()
	r.ServeHTTP(recOK, reqOK)
	if recOK.Code != http.StatusOK {
		t.Fatalf("GET /v1/events status=%d body=%s", recOK.Code, recOK.Body.String())
	}
	if exec.lastEventFilter.App == nil || *exec.lastEventFilter.App != "" {
		t.Fatalf("expected empty App pointer, got %v", exec.lastEventFilter.App)
	}
	if exec.lastEventFilter.ClockSkewed == nil || !*exec.lastEventFilter.ClockSkewed {
		t.Fatalf("expected ClockSkewed=true, got %v", exec.lastEventFilter.ClockSkewed)
	}

	var body query.EventResponse
	if err := json.Unmarshal(recOK.Body.Bytes(), &body); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if body.Items == nil {
		t.Fatal("expected non-nil empty items slice in JSON")
	}

	exec.err = errors.New("db down")
	reqErr := httptest.NewRequest(http.MethodGet, "/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z", nil)
	reqErr.Header.Set("Authorization", "Bearer tok")
	recErr := httptest.NewRecorder()
	r.ServeHTTP(recErr, reqErr)
	if recErr.Code != http.StatusInternalServerError {
		t.Fatalf("backend error status=%d body=%s, want 500", recErr.Code, recErr.Body.String())
	}
}

type deadlineCapturingExecutor struct {
	err         error
	hasDeadline bool
	remaining   time.Duration
}

func (e *deadlineCapturingExecutor) FetchRollups(ctx context.Context, _ query.RollupFilter) (query.RollupPage, error) {
	dl, ok := ctx.Deadline()
	e.hasDeadline = ok
	if ok {
		e.remaining = time.Until(dl)
	}
	return query.RollupPage{}, e.err
}

func (e *deadlineCapturingExecutor) FetchEvents(ctx context.Context, _ query.EventFilter) (query.EventPage, error) {
	dl, ok := ctx.Deadline()
	e.hasDeadline = ok
	if ok {
		e.remaining = time.Until(dl)
	}
	return query.EventPage{}, e.err
}

func TestQueryHandlerTimeoutAndCancelMapping(t *testing.T) {
	for _, tc := range []struct {
		name     string
		url      string
		execErr  error
		cancel   bool
		wantCode int
	}{
		{
			name:     "rollups timeout returns 504",
			url:      "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02",
			execErr:  context.DeadlineExceeded,
			wantCode: http.StatusGatewayTimeout,
		},
		{
			name:     "events timeout returns 504",
			url:      "/v1/events?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z",
			execErr:  context.DeadlineExceeded,
			wantCode: http.StatusGatewayTimeout,
		},
		{
			name:     "client canceled request does not return 504",
			url:      "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02",
			execErr:  context.Canceled,
			cancel:   true,
			wantCode: http.StatusInternalServerError,
		},
		{
			name:     "client canceled with executor deadline error does not return 504",
			url:      "/v1/rollups?granularity=1d&from=2026-12-01&to=2026-12-02",
			execErr:  context.DeadlineExceeded,
			cancel:   true,
			wantCode: http.StatusInternalServerError,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			exec := &deadlineCapturingExecutor{err: tc.execErr}
			r := newTestQueryEngine(exec, "tok")

			ctx, cancel := context.WithCancel(context.Background())
			if tc.cancel {
				cancel()
			} else {
				defer cancel()
			}
			req := httptest.NewRequest(http.MethodGet, tc.url, nil).WithContext(ctx)
			req.Header.Set("Authorization", "Bearer tok")
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)

			if rec.Code != tc.wantCode {
				t.Fatalf("status=%d body=%s, want %d", rec.Code, rec.Body.String(), tc.wantCode)
			}
			if !exec.hasDeadline {
				t.Fatal("expected query handler to enforce a context deadline")
			}
			if !tc.cancel && (exec.remaining <= 0 || exec.remaining > defaultQueryTimeout) {
				t.Fatalf("unexpected query deadline remaining=%v (want within 0..%v)", exec.remaining, defaultQueryTimeout)
			}
		})
	}
}
