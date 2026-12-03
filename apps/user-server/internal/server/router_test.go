package server

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestHelloRoute(t *testing.T) {
	gin.SetMode(gin.TestMode)

	router := NewRouter()

	var handlerNames []string
	hasNoop := false
	for _, h := range router.Handlers {
		name := runtime.FuncForPC(reflect.ValueOf(h).Pointer()).Name()
		handlerNames = append(handlerNames, name)
		if strings.Contains(name, ".Noop") {
			hasNoop = true
		}
	}
	if !hasNoop {
		t.Fatalf("expected NewRouter to mount middleware.Noop, got handlers: %v", handlerNames)
	}

	req := httptest.NewRequest(http.MethodGet, "/hello", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
		t.Fatalf("expected text/plain Content-Type, got %q", ct)
	}
	if got := rec.Body.String(); got != "hello" {
		t.Fatalf("expected body %q, got %q", "hello", got)
	}
}
