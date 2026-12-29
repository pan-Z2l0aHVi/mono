package httpx

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestWriteErrorHelpers(t *testing.T) {
	t.Run("WriteError", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)

		WriteError(c, http.StatusBadRequest, "invalid_request", "bad input")

		if w.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", w.Code)
		}
		if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatalf("unexpected security headers: %v", w.Header())
		}
		if got, _ := c.Get(ErrorCodeContextKey); got != "invalid_request" {
			t.Fatalf("context error_code = %v, want invalid_request", got)
		}
		var env ErrorEnvelope
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("unmarshal envelope: %v", err)
		}
		if env.Error.Code != "invalid_request" || env.Error.Message != "bad input" {
			t.Fatalf("unexpected envelope: %+v", env)
		}
	})

	t.Run("WriteErrorWithRetryAfter", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "busy", "5")
		if w.Code != http.StatusServiceUnavailable || w.Header().Get("Retry-After") != "5" {
			t.Fatalf("expected 503 with Retry-After=5, got code=%d retry=%q", w.Code, w.Header().Get("Retry-After"))
		}

		wEmpty := httptest.NewRecorder()
		cEmpty, _ := gin.CreateTestContext(wEmpty)
		WriteErrorWithRetryAfter(cEmpty, http.StatusServiceUnavailable, "service_unavailable", "busy", "")
		if wEmpty.Header().Get("Retry-After") != "" {
			t.Fatalf("expected empty Retry-After when omitted, got %q", wEmpty.Header().Get("Retry-After"))
		}
	})

	t.Run("WriteNotFound", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		WriteNotFound(c)
		if w.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", w.Code)
		}
		var env ErrorEnvelope
		_ = json.Unmarshal(w.Body.Bytes(), &env)
		if env.Error.Code != "not_found" || env.Error.Message != "route not found" {
			t.Fatalf("unexpected 404 envelope: %+v", env)
		}
	})

	t.Run("WriteInternal", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		WriteInternal(c)
		if w.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want 500", w.Code)
		}
		var env ErrorEnvelope
		_ = json.Unmarshal(w.Body.Bytes(), &env)
		if env.Error.Code != "internal" || env.Error.Message != "internal server error" {
			t.Fatalf("unexpected 500 envelope: %+v", env)
		}
	})
}
