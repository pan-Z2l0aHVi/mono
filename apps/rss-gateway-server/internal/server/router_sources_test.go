package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/catalog"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/service"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/source"
)

type stubCatalogProvider struct {
	fn func(ctx context.Context, req catalog.SearchRequest) (catalog.SearchResult, error)
}

func (s *stubCatalogProvider) SearchSources(ctx context.Context, req catalog.SearchRequest) (catalog.SearchResult, error) {
	return s.fn(ctx, req)
}

type noopEntriesProvider struct{}

func (noopEntriesProvider) GetEntries(context.Context, service.EntriesRequest) (service.EntriesResult, error) {
	return service.EntriesResult{}, nil
}

func routerTestNormalizer(t *testing.T) *source.Normalizer {
	t.Helper()
	n, err := source.NewNormalizer(source.Options{
		PublicBaseURL:         "https://rss.greypan.com",
		RSSHubBaseURL:         "http://rsshub:1200",
		FeedProxyBaseURL:      "http://gateway:8087",
		MinifluxBaseURL:       "http://miniflux:8080",
		MinifluxPublicBaseURL: "https://read.greypan.com",
		BlockedPrefixes:       []string{"/transform"},
	})
	if err != nil {
		t.Fatalf("NewNormalizer: %v", err)
	}
	return n
}

func TestSourcesEndpointAuthMethodValidationAndAllowlist(t *testing.T) {
	gin.SetMode(gin.TestMode)
	n := routerTestNormalizer(t)

	realCat, err := catalog.New(catalog.Options{
		Normalizer: n,
		Secrets:    []string{"gateway-token-16b"},
	})
	if err != nil {
		t.Fatalf("catalog.New: %v", err)
	}

	router, err := NewRouter(RouterOptions{
		Normalizer:   n,
		Service:      noopEntriesProvider{},
		Catalog:      realCat,
		GatewayToken: "gateway-token-16b",
		CacheTTL:     45 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewRouter: %v", err)
	}

	// 401 without Bearer token
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/v1/sources", nil)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}

	// 405 + Allow: GET on POST /v1/sources
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/v1/sources", nil)
	req.Header.Set("Authorization", "Bearer gateway-token-16b")
	router.ServeHTTP(w, req)
	if w.Code != http.StatusMethodNotAllowed || w.Header().Get("Allow") != "GET" {
		t.Fatalf("expected 405 + Allow: GET, got %d Allow=%q", w.Code, w.Header().Get("Allow"))
	}

	// Strict query validation
	badQueries := []struct {
		url      string
		wantCode string
	}{
		{"/v1/sources?token=abc", "invalid_request"},
		{"/v1/sources?Key=abc", "invalid_request"},
		{"/v1/sources?foo=bar", "invalid_request"},
		{"/v1/sources?q=a&q=b", "invalid_request"},
		{"/v1/sources?q=bad%00ctrl", "invalid_q"},
		{"/v1/sources?limit=0", "invalid_limit"},
		{"/v1/sources?limit=101", "invalid_limit"},
		{"/v1/sources?offset=-1", "invalid_offset"},
	}
	for _, tc := range badQueries {
		w = httptest.NewRecorder()
		req = httptest.NewRequest(http.MethodGet, tc.url, nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d", tc.url, w.Code)
		}
		var errBody struct {
			Error struct {
				Code string `json:"code"`
			} `json:"error"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &errBody); err != nil {
			t.Fatalf("%s: unmarshal error body: %v", tc.url, err)
		}
		if errBody.Error.Code != tc.wantCode {
			t.Fatalf("%s: expected error.code=%q, got %q", tc.url, tc.wantCode, errBody.Error.Code)
		}
	}

	// 200 OK + strict card allowlist (no origin/archived/feed_url/feed_id)
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/v1/sources?q=trump&limit=5", nil)
	req.Header.Set("Authorization", "Bearer gateway-token-16b")
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	if w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("CORS header must not be present")
	}
	if w.Header().Get("Cache-Control") != "private, max-age=45" {
		t.Fatalf("unexpected Cache-Control: %q", w.Header().Get("Cache-Control"))
	}
	etag := w.Header().Get("ETag")
	if etag == "" {
		t.Fatal("expected ETag header")
	}

	var resp struct {
		Sources []map[string]any `json:"sources"`
		Total   int              `json:"total"`
		Limit   int              `json:"limit"`
		Offset  int              `json:"offset"`
		HasMore bool             `json:"has_more"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal 200 body: %v", err)
	}
	if len(resp.Sources) == 0 {
		t.Fatal("expected at least 1 matching source for trump")
	}
	allowedFields := map[string]bool{
		"source": true, "title": true, "description": true, "platform": true, "site_url": true,
	}
	for _, card := range resp.Sources {
		for k := range card {
			if !allowedFields[k] {
				t.Fatalf("disallowed card field %q exposed in /v1/sources response", k)
			}
		}
	}
}

func TestSourcesEndpoint304BeforeBudgetAndErrors(t *testing.T) {
	gin.SetMode(gin.TestMode)
	n := routerTestNormalizer(t)

	payload := []byte(`{"sources":[],"total":0,"limit":20,"offset":0,"has_more":false}`)
	etag := `"abc123"`

	t.Run("304 bypasses ResponseMemoryBudget and keeps ETag + Cache-Control", func(t *testing.T) {
		router, err := NewRouter(RouterOptions{
			Normalizer: n,
			Service:    noopEntriesProvider{},
			Catalog: &stubCatalogProvider{fn: func(context.Context, catalog.SearchRequest) (catalog.SearchResult, error) {
				return catalog.SearchResult{Payload: payload, ETag: etag}, nil
			}},
			GatewayToken:         "gateway-token-16b",
			CacheTTL:             30 * time.Second,
			ResponseMemoryBudget: 1, // smaller than payload
		})
		if err != nil {
			t.Fatalf("NewRouter: %v", err)
		}

		// Conditional request succeeds with 304 despite tiny budget.
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/v1/sources", nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		req.Header.Set("If-None-Match", etag)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusNotModified {
			t.Fatalf("expected 304, got %d", w.Code)
		}
		if w.Header().Get("ETag") != etag || w.Header().Get("Cache-Control") != "private, max-age=30" {
			t.Fatalf("missing headers on 304: ETag=%q Cache-Control=%q", w.Header().Get("ETag"), w.Header().Get("Cache-Control"))
		}

		// Unconditional request hits budget saturation -> 503.
		w2 := httptest.NewRecorder()
		req2 := httptest.NewRequest(http.MethodGet, "/v1/sources", nil)
		req2.Header.Set("Authorization", "Bearer gateway-token-16b")
		router.ServeHTTP(w2, req2)
		if w2.Code != http.StatusServiceUnavailable {
			t.Fatalf("expected 503 when budget saturated, got %d", w2.Code)
		}
	})

	t.Run("ErrUpstreamError maps to 502", func(t *testing.T) {
		router, err := NewRouter(RouterOptions{
			Normalizer: n,
			Service:    noopEntriesProvider{},
			Catalog: &stubCatalogProvider{fn: func(context.Context, catalog.SearchRequest) (catalog.SearchResult, error) {
				return catalog.SearchResult{}, catalog.ErrUpstreamError
			}},
			GatewayToken: "gateway-token-16b",
		})
		if err != nil {
			t.Fatalf("NewRouter: %v", err)
		}
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/v1/sources", nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadGateway {
			t.Fatalf("expected 502, got %d", w.Code)
		}
	})

	t.Run("Catalog nil returns 404 on POST /v1/sources", func(t *testing.T) {
		router, err := NewRouter(RouterOptions{
			Normalizer:   n,
			Service:      noopEntriesProvider{},
			GatewayToken: "gateway-token-16b",
		})
		if err != nil {
			t.Fatalf("NewRouter: %v", err)
		}
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/v1/sources", nil)
		req.Header.Set("Authorization", "Bearer gateway-token-16b")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Fatalf("expected 404 when Catalog is nil, got %d", w.Code)
		}
	})
}
