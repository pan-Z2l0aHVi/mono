package server

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

func TestRouterHealthAndRequestID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := NewRouter(slog.New(slog.NewTextHandler(io.Discard, nil)), service.NewItemService(repository.NewItemMemory()), HTTPOptions{})

	for _, path := range []string{"/health/live", "/health/ready"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: expected status %d, got %d", path, http.StatusOK, rec.Code)
		}
	}

	req := httptest.NewRequest(http.MethodGet, "/hello", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != "hello" {
		t.Fatalf("unexpected hello response: status=%d body=%q", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("X-Request-ID") == "" {
		t.Fatal("expected generated request ID response header")
	}

	notFound := httptest.NewRecorder()
	router.ServeHTTP(notFound, httptest.NewRequest(http.MethodGet, "/missing", nil))
	if notFound.Code != http.StatusNotFound || !strings.Contains(notFound.Body.String(), `"code":"not_found"`) {
		t.Fatalf("unexpected not-found response: status=%d body=%q", notFound.Code, notFound.Body.String())
	}

	create := httptest.NewRequest(http.MethodPost, "/items", strings.NewReader(`{"id":"one","name":"first"}`))
	create.Header.Set("Content-Type", "application/json")
	createRec := httptest.NewRecorder()
	router.ServeHTTP(createRec, create)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("expected item create status %d, got %d", http.StatusCreated, createRec.Code)
	}
	get := httptest.NewRequest(http.MethodGet, "/items/one", nil)
	getRec := httptest.NewRecorder()
	router.ServeHTTP(getRec, get)
	if getRec.Code != http.StatusOK || !strings.Contains(getRec.Body.String(), `"name":"first"`) {
		t.Fatalf("unexpected item response: status=%d body=%q", getRec.Code, getRec.Body.String())
	}

	list := httptest.NewRecorder()
	router.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/items", nil))
	if list.Code != http.StatusOK || !strings.Contains(list.Body.String(), `"id":"one"`) {
		t.Fatalf("unexpected item list response: status=%d body=%q", list.Code, list.Body.String())
	}

	update := httptest.NewRequest(http.MethodPut, "/items/one", strings.NewReader(`{"name":" updated "}`))
	update.Header.Set("Content-Type", "application/json")
	updateRec := httptest.NewRecorder()
	router.ServeHTTP(updateRec, update)
	if updateRec.Code != http.StatusOK || !strings.Contains(updateRec.Body.String(), `"name":"updated"`) {
		t.Fatalf("unexpected item update response: status=%d body=%q", updateRec.Code, updateRec.Body.String())
	}

	deleteRec := httptest.NewRecorder()
	router.ServeHTTP(deleteRec, httptest.NewRequest(http.MethodDelete, "/items/one", nil))
	if deleteRec.Code != http.StatusNoContent {
		t.Fatalf("expected item delete status %d, got %d", http.StatusNoContent, deleteRec.Code)
	}
}

func TestRouterAcceptsAuthMiddlewareHook(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := NewRouter(
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		service.NewItemService(repository.NewItemMemory()),
		HTTPOptions{AuthMiddleware: func(c *gin.Context) {
			c.AbortWithStatus(http.StatusUnauthorized)
		}},
	)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/hello", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected auth middleware status %d, got %d", http.StatusUnauthorized, response.Code)
	}
}
