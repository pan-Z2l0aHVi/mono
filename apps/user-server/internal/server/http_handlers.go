package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

type httpHandlers struct {
	auth       *service.AuthService
	users      *service.UserService
	draining   *atomic.Bool
	readyCheck func(ctx context.Context) error
	logger     *slog.Logger
}

type userResponse struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"display_name"`
	AvatarURL   string `json:"avatar_url"`
	Status      string `json:"status"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

type authTokensResponse struct {
	User         userResponse `json:"user"`
	AccessToken  string       `json:"access_token"`
	RefreshToken string       `json:"refresh_token"`
	ExpiresIn    int64        `json:"expires_in"`
}

type sessionResponse struct {
	ID         string `json:"id"`
	UserAgent  string `json:"user_agent"`
	IPAddress  string `json:"ip_address"`
	LastUsedAt string `json:"last_used_at"`
	ExpiresAt  string `json:"expires_at"`
	CreatedAt  string `json:"created_at"`
	IsCurrent  bool   `json:"is_current"`
}

func toUserResponse(u domain.User) userResponse {
	return userResponse{
		ID:          u.ID.String(),
		Email:       u.Email,
		DisplayName: u.DisplayName,
		AvatarURL:   u.AvatarURL,
		Status:      string(u.Status),
		CreatedAt:   u.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt:   u.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

func toAuthTokensResponse(t service.AuthTokens) authTokensResponse {
	return authTokensResponse{
		User:         toUserResponse(t.User),
		AccessToken:  t.AccessToken,
		RefreshToken: t.RefreshToken,
		ExpiresIn:    t.ExpiresIn,
	}
}

func clientMeta(c *gin.Context) domain.ClientMeta {
	return domain.ClientMeta{
		UserAgent: c.Request.UserAgent(),
		IPAddress: c.ClientIP(),
	}
}

func setNoStoreHeaders(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Pragma", "no-cache")
}

func decodeStrictJSON(c *gin.Context, dst any) bool {
	dec := json.NewDecoder(c.Request.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			httpx.WriteError(c, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds size limit")
			return false
		}
		httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "invalid JSON request body")
		return false
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "request body must contain a single JSON object")
		return false
	}
	return true
}

func (h *httpHandlers) writeDomainError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, domain.ErrValidation):
		httpx.WriteError(c, http.StatusBadRequest, "invalid_request", err.Error())
	case errors.Is(err, domain.ErrInvalidCredentials):
		httpx.WriteError(c, http.StatusUnauthorized, "invalid_credentials", "invalid email or password")
	case errors.Is(err, domain.ErrUnauthenticated):
		httpx.WriteError(c, http.StatusUnauthorized, "unauthenticated", "authentication required")
	case errors.Is(err, domain.ErrTokenReused):
		httpx.WriteError(c, http.StatusUnauthorized, "token_reused", "refresh token reuse detected")
	case errors.Is(err, domain.ErrInvalidRefreshToken):
		httpx.WriteError(c, http.StatusUnauthorized, "invalid_refresh_token", "invalid or expired refresh token")
	case errors.Is(err, domain.ErrUserDisabled):
		httpx.WriteError(c, http.StatusForbidden, "user_disabled", "user account is disabled")
	case errors.Is(err, domain.ErrSessionNotFound):
		httpx.WriteError(c, http.StatusNotFound, "session_not_found", "session not found")
	case errors.Is(err, domain.ErrUserNotFound):
		httpx.WriteError(c, http.StatusNotFound, "user_not_found", "user not found")
	case errors.Is(err, domain.ErrEmailTaken):
		httpx.WriteError(c, http.StatusConflict, "email_taken", "email is already registered")
	case errors.Is(err, domain.ErrRateLimited):
		c.Header("Retry-After", "1")
		httpx.WriteError(c, http.StatusTooManyRequests, "rate_limited", "too many concurrent authentication requests")
	default:
		h.logger.Error("unhandled HTTP error", "request_id", c.GetString(httpx.RequestIDContextKey), "err", err)
		httpx.WriteInternal(c)
	}
}

func (h *httpHandlers) requireAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		rawHeader := c.GetHeader("Authorization")
		if !strings.HasPrefix(rawHeader, "Bearer ") {
			httpx.WriteError(c, http.StatusUnauthorized, "unauthenticated", "missing bearer token")
			c.Abort()
			return
		}
		rawToken := strings.TrimPrefix(rawHeader, "Bearer ")
		authCtx, err := h.auth.VerifyAccessToken(c.Request.Context(), rawToken)
		if err != nil {
			h.writeDomainError(c, err)
			c.Abort()
			return
		}
		c.Set(authSessionCtxKey, authCtx)
		c.Next()
	}
}

func mustAuthContext(c *gin.Context) domain.SessionWithUser {
	val, _ := c.Get(authSessionCtxKey)
	authCtx, _ := val.(domain.SessionWithUser)
	return authCtx
}

func (h *httpHandlers) healthLive(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (h *httpHandlers) healthReady(c *gin.Context) {
	if h.draining != nil && h.draining.Load() {
		c.Header("Retry-After", "5")
		httpx.WriteError(c, http.StatusServiceUnavailable, "service_unavailable", "server is shutting down")
		return
	}
	if h.readyCheck != nil {
		ctx, cancel := context.WithTimeout(c.Request.Context(), ReadyCheckTimeout)
		defer cancel()
		if err := h.readyCheck(ctx); err != nil {
			c.Header("Retry-After", "5")
			httpx.WriteError(c, http.StatusServiceUnavailable, "service_unavailable", "database is not ready")
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (h *httpHandlers) register(c *gin.Context) {
	setNoStoreHeaders(c)
	var req struct {
		Email       string `json:"email"`
		Password    string `json:"password"`
		DisplayName string `json:"display_name"`
	}
	if !decodeStrictJSON(c, &req) {
		return
	}

	res, err := h.auth.Register(c.Request.Context(), service.RegisterInput{
		Email:       req.Email,
		Password:    req.Password,
		DisplayName: req.DisplayName,
		Client:      clientMeta(c),
	})
	if err != nil {
		h.writeDomainError(c, err)
		return
	}

	c.JSON(http.StatusCreated, toAuthTokensResponse(res))
}

func (h *httpHandlers) login(c *gin.Context) {
	setNoStoreHeaders(c)
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeStrictJSON(c, &req) {
		return
	}

	res, err := h.auth.Login(c.Request.Context(), service.LoginInput{
		Email:    req.Email,
		Password: req.Password,
		Client:   clientMeta(c),
	})
	if err != nil {
		h.writeDomainError(c, err)
		return
	}

	c.JSON(http.StatusOK, toAuthTokensResponse(res))
}

func (h *httpHandlers) refresh(c *gin.Context) {
	setNoStoreHeaders(c)
	var req struct {
		RefreshToken string `json:"refresh_token"`
	}
	if !decodeStrictJSON(c, &req) {
		return
	}

	res, err := h.auth.Refresh(c.Request.Context(), service.RefreshInput{
		RefreshToken: req.RefreshToken,
		Client:       clientMeta(c),
	})
	if err != nil {
		h.writeDomainError(c, err)
		return
	}

	c.JSON(http.StatusOK, toAuthTokensResponse(res))
}

func (h *httpHandlers) logout(c *gin.Context) {
	authCtx := mustAuthContext(c)
	if err := h.auth.Logout(c.Request.Context(), authCtx.Session.ID, authCtx.User.ID); err != nil {
		h.writeDomainError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *httpHandlers) logoutAll(c *gin.Context) {
	authCtx := mustAuthContext(c)
	if err := h.auth.LogoutAll(c.Request.Context(), authCtx.User.ID); err != nil {
		h.writeDomainError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *httpHandlers) changePassword(c *gin.Context) {
	authCtx := mustAuthContext(c)
	var req struct {
		OldPassword string `json:"old_password"`
		NewPassword string `json:"new_password"`
	}
	if !decodeStrictJSON(c, &req) {
		return
	}

	if err := h.auth.ChangePassword(c.Request.Context(), service.ChangePasswordInput{
		UserID:           authCtx.User.ID,
		CurrentSessionID: authCtx.Session.ID,
		OldPassword:      req.OldPassword,
		NewPassword:      req.NewPassword,
	}); err != nil {
		h.writeDomainError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *httpHandlers) getMe(c *gin.Context) {
	authCtx := mustAuthContext(c)
	c.JSON(http.StatusOK, gin.H{"user": toUserResponse(authCtx.User)})
}

func (h *httpHandlers) patchMe(c *gin.Context) {
	authCtx := mustAuthContext(c)
	var req struct {
		DisplayName *string `json:"display_name"`
		AvatarURL   *string `json:"avatar_url"`
	}
	if !decodeStrictJSON(c, &req) {
		return
	}

	updated, err := h.users.UpdateProfile(c.Request.Context(), service.UpdateProfileInput{
		UserID:      authCtx.User.ID,
		DisplayName: req.DisplayName,
		AvatarURL:   req.AvatarURL,
	})
	if err != nil {
		h.writeDomainError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": toUserResponse(updated)})
}

func (h *httpHandlers) listSessions(c *gin.Context) {
	authCtx := mustAuthContext(c)
	sessions, err := h.users.ListActiveSessions(c.Request.Context(), authCtx.User.ID)
	if err != nil {
		h.writeDomainError(c, err)
		return
	}
	out := make([]sessionResponse, 0, len(sessions))
	for _, s := range sessions {
		out = append(out, sessionResponse{
			ID:         s.ID.String(),
			UserAgent:  s.UserAgent,
			IPAddress:  s.IPAddress,
			LastUsedAt: s.LastUsedAt.UTC().Format(time.RFC3339),
			ExpiresAt:  s.ExpiresAt.UTC().Format(time.RFC3339),
			CreatedAt:  s.CreatedAt.UTC().Format(time.RFC3339),
			IsCurrent:  s.ID == authCtx.Session.ID,
		})
	}
	c.JSON(http.StatusOK, gin.H{"sessions": out})
}

func (h *httpHandlers) revokeSession(c *gin.Context) {
	authCtx := mustAuthContext(c)
	targetID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "invalid session id")
		return
	}
	if err := h.users.RevokeSession(c.Request.Context(), targetID, authCtx.User.ID); err != nil {
		h.writeDomainError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
