package middleware

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestRequestIDPassthroughAndGeneration(t *testing.T) {
	r := gin.New()
	r.Use(RequestID())
	r.GET("/test", func(c *gin.Context) {
		c.String(http.StatusOK, c.GetString(httpx.RequestIDContextKey))
	})

	// Valid 32-hex ID passes through.
	validID := "0123456789abcdef0123456789abcdef"
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set(RequestIDHeader, validID)
	r.ServeHTTP(w, req)
	if w.Header().Get(RequestIDHeader) != validID {
		t.Fatalf("expected valid ID passthrough, got %q", w.Header().Get(RequestIDHeader))
	}
	if w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}

	// Invalid ID gets replaced with a generated 32-hex ID.
	w2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodGet, "/test", nil)
	req2.Header.Set(RequestIDHeader, "not-hex-id")
	r.ServeHTTP(w2, req2)
	got := w2.Header().Get(RequestIDHeader)
	if !isValidHex32(got) || got == "not-hex-id" {
		t.Fatalf("expected generated 32-hex ID, got %q", got)
	}
}

func TestAccessLogAndRecoveryDoNotLeakQueryOrHeaders(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))

	r := gin.New()
	r.Use(RequestID(), AccessLog(logger), Recovery(logger))
	r.GET("/v1/entries", func(c *gin.Context) {
		panic("boom")
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/v1/entries?source=/secret/route&token=super-secret-query-token", nil)
	req.Header.Set("Authorization", "Bearer super-secret-bearer")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", w.Code)
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected no-store on error")
	}
	var env httpx.ErrorEnvelope
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("invalid error envelope: %v", err)
	}
	if env.Error.Code != "internal" {
		t.Fatalf("unexpected error code: %q", env.Error.Code)
	}

	logOutput := buf.String()
	for _, forbidden := range []string{"super-secret-query-token", "super-secret-bearer", "/secret/route", "Authorization"} {
		if strings.Contains(logOutput, forbidden) {
			t.Fatalf("log leaked %q: %s", forbidden, logOutput)
		}
	}
}

func TestMaxBodyRejectsContentLengthAndChunked(t *testing.T) {
	r := gin.New()
	r.Use(MaxBody(1024))
	r.GET("/v1/entries", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	// GET without body passes.
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/v1/entries", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	// Known Content-Length > 1024 rejected.
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/v1/entries", bytes.NewReader(make([]byte, 1025))))
	if w2.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for Content-Length > 1024, got %d", w2.Code)
	}

	// Unknown Content-Length (chunked) > 1024 rejected.
	pr, pw := io.Pipe()
	go func() {
		_, _ = pw.Write(make([]byte, 1025))
		_ = pw.Close()
	}()
	req := httptest.NewRequest(http.MethodGet, "/v1/entries", pr)
	req.ContentLength = -1
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, req)
	if w3.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for chunked > 1024, got %d", w3.Code)
	}
}

func TestRequestBudgetRejectsWhenSaturated(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	r := gin.New()
	r.Use(RequestBudget(1))
	r.GET("/slow", func(c *gin.Context) {
		close(entered)
		<-release
		c.Status(http.StatusOK)
	})

	var wg sync.WaitGroup
	wg.Add(1)
	w1 := httptest.NewRecorder()
	go func() {
		defer wg.Done()
		r.ServeHTTP(w1, httptest.NewRequest(http.MethodGet, "/slow", nil))
	}()

	<-entered

	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/slow", nil))
	if w2.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when saturated, got %d", w2.Code)
	}
	if w2.Header().Get("Retry-After") != "5" {
		t.Fatalf("expected Retry-After: 5, got %q", w2.Header().Get("Retry-After"))
	}

	close(release)
	wg.Wait()
	if w1.Code != http.StatusOK {
		t.Fatalf("expected first request 200, got %d", w1.Code)
	}
}
