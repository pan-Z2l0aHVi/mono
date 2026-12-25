package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/repository/memory"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

func newTestCore(t *testing.T) (*memory.Store, *service.Core) {
	t.Helper()
	store := memory.NewStore()
	core, err := service.NewCore(store, service.CoreConfig{
		JWTSecret:                "0123456789abcdef0123456789abcdef",
		JWTIssuer:                "user-server",
		AccessTokenTTL:           15 * time.Minute,
		RefreshTokenTTL:          7 * 24 * time.Hour,
		SessionMaxLifetime:       30 * 24 * time.Hour,
		MaxActiveSessionsPerUser: 10,
		Argon2MaxConcurrency:     4,
		Argon2QueueTimeout:       time.Second,
		PasswordParams: &service.PasswordParams{
			MemoryKiB:   1024,
			Iterations:  1,
			Parallelism: 1,
			SaltLength:  16,
			KeyLength:   32,
		},
	}, nil)
	if err != nil {
		t.Fatalf("NewCore failed: %v", err)
	}
	return store, core
}

func setupHTTPTest(t *testing.T) (*gin.Engine, *memory.Store, *atomic.Bool, *atomic.Bool) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	store, core := newTestCore(t)

	draining := &atomic.Bool{}
	dbDown := &atomic.Bool{}
	router, err := NewRouter(RouterOptions{
		Core:     core,
		Draining: draining,
		ReadyCheck: func(ctx context.Context) error {
			if dbDown.Load() {
				return errors.New("db unavailable")
			}
			return nil
		},
	})
	if err != nil {
		t.Fatalf("NewRouter failed: %v", err)
	}
	return router, store, draining, dbDown
}

func doJSON(t *testing.T, router *gin.Engine, method, path, bearer string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var reader *bytes.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(raw)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reader)
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestHealthLiveAndReadyAndDraining(t *testing.T) {
	router, _, draining, dbDown := setupHTTPTest(t)

	if rec := doJSON(t, router, http.MethodGet, "/health/live", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 live, got %d", rec.Code)
	}
	if rec := doJSON(t, router, http.MethodGet, "/health/ready", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 ready, got %d", rec.Code)
	}

	dbDown.Store(true)
	if rec := doJSON(t, router, http.MethodGet, "/health/ready", "", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when db down, got %d", rec.Code)
	}
	dbDown.Store(false)

	draining.Store(true)
	if rec := doJSON(t, router, http.MethodGet, "/health/ready", "", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when draining, got %d", rec.Code)
	}
}

func TestFullHTTPAuthAndUserLifecycle(t *testing.T) {
	router, _, _, _ := setupHTTPTest(t)

	// 1. Register
	regRec := doJSON(t, router, http.MethodPost, "/v1/auth/register", "", map[string]any{
		"email":        "Alice@Example.com",
		"password":     "StrongPass123!",
		"display_name": "Alice",
	})
	if regRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d: %s", regRec.Code, regRec.Body.String())
	}
	if regRec.Header().Get("Cache-Control") != "no-store" || regRec.Header().Get("Pragma") != "no-cache" {
		t.Fatalf("missing no-store headers on register response")
	}

	var regResp authTokensResponse
	if err := json.Unmarshal(regRec.Body.Bytes(), &regResp); err != nil {
		t.Fatalf("unmarshal register response: %v", err)
	}
	if regResp.User.Email != "alice@example.com" || regResp.AccessToken == "" || regResp.RefreshToken == "" {
		t.Fatalf("unexpected register response: %+v", regResp)
	}

	// Duplicate register -> 409 email_taken
	dupRec := doJSON(t, router, http.MethodPost, "/v1/auth/register", "", map[string]any{
		"email":    "alice@example.com",
		"password": "StrongPass123!",
	})
	if dupRec.Code != http.StatusConflict || !strings.Contains(dupRec.Body.String(), `"email_taken"`) {
		t.Fatalf("expected 409 email_taken, got %d: %s", dupRec.Code, dupRec.Body.String())
	}

	// 2. GET /v1/users/me
	meRec := doJSON(t, router, http.MethodGet, "/v1/users/me", regResp.AccessToken, nil)
	if meRec.Code != http.StatusOK || strings.Contains(meRec.Body.String(), "email_verified_at") {
		t.Fatalf("unexpected /v1/users/me response: %d %s", meRec.Code, meRec.Body.String())
	}

	// 3. PATCH /v1/users/me: empty {} -> 400; valid update -> 200
	emptyPatch := doJSON(t, router, http.MethodPatch, "/v1/users/me", regResp.AccessToken, map[string]any{})
	if emptyPatch.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty patch, got %d", emptyPatch.Code)
	}
	patchRec := doJSON(t, router, http.MethodPatch, "/v1/users/me", regResp.AccessToken, map[string]any{
		"display_name": "Alice Cooper",
		"avatar_url":   "https://cdn.example.com/alice.png",
	})
	if patchRec.Code != http.StatusOK || !strings.Contains(patchRec.Body.String(), "Alice Cooper") {
		t.Fatalf("unexpected patch response: %d %s", patchRec.Code, patchRec.Body.String())
	}

	// 4. Refresh rotation & replay detection
	refRec := doJSON(t, router, http.MethodPost, "/v1/auth/refresh", "", map[string]any{
		"refresh_token": regResp.RefreshToken,
	})
	if refRec.Code != http.StatusOK {
		t.Fatalf("expected 200 refresh, got %d: %s", refRec.Code, refRec.Body.String())
	}
	var refResp authTokensResponse
	if err := json.Unmarshal(refRec.Body.Bytes(), &refResp); err != nil {
		t.Fatalf("unmarshal refresh response: %v", err)
	}

	replayRec := doJSON(t, router, http.MethodPost, "/v1/auth/refresh", "", map[string]any{
		"refresh_token": regResp.RefreshToken,
	})
	if replayRec.Code != http.StatusUnauthorized || !strings.Contains(replayRec.Body.String(), `"token_reused"`) {
		t.Fatalf("expected 401 token_reused on replay, got %d: %s", replayRec.Code, replayRec.Body.String())
	}

	// Access token from revoked session must now fail with 401
	if rec := doJSON(t, router, http.MethodGet, "/v1/users/me", refResp.AccessToken, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after replay revocation, got %d", rec.Code)
	}

	// 5. Login twice, list sessions, revoke other session, change password, logout
	l1Rec := doJSON(t, router, http.MethodPost, "/v1/auth/login", "", map[string]any{
		"email":    "alice@example.com",
		"password": "StrongPass123!",
	})
	if l1Rec.Code != http.StatusOK {
		t.Fatalf("expected 200 login 1, got %d: %s", l1Rec.Code, l1Rec.Body.String())
	}
	l2Rec := doJSON(t, router, http.MethodPost, "/v1/auth/login", "", map[string]any{
		"email":    "alice@example.com",
		"password": "StrongPass123!",
	})
	if l2Rec.Code != http.StatusOK {
		t.Fatalf("expected 200 login 2, got %d: %s", l2Rec.Code, l2Rec.Body.String())
	}
	var l1, l2 authTokensResponse
	if err := json.Unmarshal(l1Rec.Body.Bytes(), &l1); err != nil {
		t.Fatalf("unmarshal login 1 response: %v", err)
	}
	if err := json.Unmarshal(l2Rec.Body.Bytes(), &l2); err != nil {
		t.Fatalf("unmarshal login 2 response: %v", err)
	}

	sessionsRec := doJSON(t, router, http.MethodGet, "/v1/users/me/sessions", l1.AccessToken, nil)
	if sessionsRec.Code != http.StatusOK {
		t.Fatalf("expected 200 sessions, got %d", sessionsRec.Code)
	}
	var sessionsBody struct {
		Sessions []sessionResponse `json:"sessions"`
	}
	if err := json.Unmarshal(sessionsRec.Body.Bytes(), &sessionsBody); err != nil {
		t.Fatalf("unmarshal sessions response: %v", err)
	}
	if len(sessionsBody.Sessions) != 2 {
		t.Fatalf("expected 2 active sessions, got %d", len(sessionsBody.Sessions))
	}

	var otherID string
	for _, s := range sessionsBody.Sessions {
		if !s.IsCurrent {
			otherID = s.ID
		}
	}
	if otherID == "" {
		t.Fatal("expected one non-current session")
	}
	if rec := doJSON(t, router, http.MethodDelete, "/v1/users/me/sessions/"+otherID, l1.AccessToken, nil); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 revoke session, got %d", rec.Code)
	}
	// Idempotent second revoke -> 204
	if rec := doJSON(t, router, http.MethodDelete, "/v1/users/me/sessions/"+otherID, l1.AccessToken, nil); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 idempotent revoke, got %d", rec.Code)
	}
	// Non-existent session -> 404
	if rec := doJSON(t, router, http.MethodDelete, "/v1/users/me/sessions/"+uuid.NewString(), l1.AccessToken, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown session, got %d", rec.Code)
	}

	// Change password
	cpRec := doJSON(t, router, http.MethodPost, "/v1/auth/change-password", l1.AccessToken, map[string]any{
		"old_password": "StrongPass123!",
		"new_password": "NewStrongPass456!",
	})
	if cpRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 change-password, got %d: %s", cpRec.Code, cpRec.Body.String())
	}

	// Logout
	if rec := doJSON(t, router, http.MethodPost, "/v1/auth/logout", l1.AccessToken, nil); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 logout, got %d", rec.Code)
	}
	// Second logout with revoked token -> 401
	if rec := doJSON(t, router, http.MethodPost, "/v1/auth/logout", l1.AccessToken, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on already logged-out token, got %d", rec.Code)
	}
}

func TestHTTPMaxBodyBytesLimit(t *testing.T) {
	router, _, _, _ := setupHTTPTest(t)
	huge := `{"email":"a@b.com","password":"` + strings.Repeat("a", MaxHTTPBodyBytes+1024) + `"}`
	req := httptest.NewRequest(http.MethodPost, "/v1/auth/login", strings.NewReader(huge))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized body, got %d", rec.Code)
	}
}

func TestDisabledUserHTTPStatus(t *testing.T) {
	router, store, _, _ := setupHTTPTest(t)
	regRec := doJSON(t, router, http.MethodPost, "/v1/auth/register", "", map[string]any{
		"email":    "dis@example.com",
		"password": "StrongPass123!",
	})
	if regRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d: %s", regRec.Code, regRec.Body.String())
	}
	var regResp authTokensResponse
	if err := json.Unmarshal(regRec.Body.Bytes(), &regResp); err != nil {
		t.Fatalf("unmarshal register response: %v", err)
	}
	uid, err := uuid.Parse(regResp.User.ID)
	if err != nil {
		t.Fatalf("parse user id %q: %v", regResp.User.ID, err)
	}
	if err := store.SetUserStatus(uid, domain.UserStatusDisabled); err != nil {
		t.Fatalf("set user status disabled: %v", err)
	}

	if rec := doJSON(t, router, http.MethodGet, "/v1/users/me", regResp.AccessToken, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disabled user, got %d", rec.Code)
	}
}

func TestNoStoreHeadersOnAuthErrors(t *testing.T) {
	router, _, _, _ := setupHTTPTest(t)

	for _, tc := range []struct {
		path string
		body map[string]any
	}{
		{"/v1/auth/register", map[string]any{"email": "bad", "password": "short"}},
		{"/v1/auth/login", map[string]any{"email": "nobody@example.com", "password": "StrongPass123!"}},
		{"/v1/auth/refresh", map[string]any{"refresh_token": "invalid-token"}},
	} {
		rec := doJSON(t, router, http.MethodPost, tc.path, "", tc.body)
		if rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("Pragma") != "no-cache" {
			t.Fatalf("expected no-store headers on error response for %s (status=%d)", tc.path, rec.Code)
		}
	}
}

func TestLogoutAllEndpoint(t *testing.T) {
	router, _, _, _ := setupHTTPTest(t)

	rec := doJSON(t, router, http.MethodPost, "/v1/auth/register", "", map[string]any{
		"email":        "logoutall@example.com",
		"password":     "Password123!",
		"display_name": "LogoutAll",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d", rec.Code)
	}
	var first authTokensResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &first); err != nil {
		t.Fatalf("unmarshal first auth response: %v", err)
	}

	rec = doJSON(t, router, http.MethodPost, "/v1/auth/login", "", map[string]any{
		"email":    "logoutall@example.com",
		"password": "Password123!",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 login, got %d", rec.Code)
	}
	var second authTokensResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &second); err != nil {
		t.Fatalf("unmarshal second auth response: %v", err)
	}

	if rec := doJSON(t, router, http.MethodGet, "/v1/users/me", first.AccessToken, nil); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on first session before logout-all, got %d body=%s", rec.Code, rec.Body.String())
	}

	if rec := doJSON(t, router, http.MethodPost, "/v1/auth/logout-all", first.AccessToken, nil); rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 logout-all, got %d body=%s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, router, http.MethodGet, "/v1/users/me", first.AccessToken, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on first session after logout-all, got %d", rec.Code)
	}
	if rec := doJSON(t, router, http.MethodGet, "/v1/users/me", second.AccessToken, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on second session after logout-all, got %d", rec.Code)
	}
}
