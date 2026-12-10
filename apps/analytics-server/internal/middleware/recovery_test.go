package middleware

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestRecoveryDoesNotLeakAuthorizationHeaderAndLogsErrorCode(t *testing.T) {
	gin.SetMode(gin.TestMode)

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))

	engine := gin.New()
	engine.Use(RequestID(), AccessLog(logger), Recovery(logger))
	engine.GET("/boom", func(c *gin.Context) {
		panic("boom")
	})

	req := httptest.NewRequest(http.MethodGet, "/boom", nil)
	req.Header.Set("Authorization", "Bearer super-secret-query-token")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", rec.Code)
	}
	if rec.Header().Get("X-Request-ID") == "" {
		t.Fatal("expected non-empty X-Request-ID header in recovery response")
	}

	var body struct {
		Error struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("expected JSON error envelope, got %q: %v", rec.Body.String(), err)
	}
	if body.Error.Code != "internal" {
		t.Fatalf("expected error.code=internal, got %q (body=%s)", body.Error.Code, rec.Body.String())
	}
	if body.Error.Message != "internal server error" {
		t.Fatalf("expected sanitized error.message, got %q", body.Error.Message)
	}

	logged := logBuf.String()
	if strings.Contains(logged, "super-secret-query-token") || strings.Contains(logged, "Bearer ") {
		t.Fatalf("recovery log leaked bearer token: %s", logged)
	}
	if !strings.Contains(logged, `"error_code":"internal"`) {
		t.Fatalf("expected access log to include error_code=internal, got: %s", logged)
	}
}
