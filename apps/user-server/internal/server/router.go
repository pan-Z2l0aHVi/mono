package server

import (
	"context"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

const (
	MaxHTTPBodyBytes  = 64 * 1024
	ReadyCheckTimeout = 2 * time.Second
	authSessionCtxKey = "auth_session_with_user"
)

type RouterOptions struct {
	AuthService    *service.AuthService
	UserService    *service.UserService
	TrustedProxies []string
	Draining       *atomic.Bool
	ReadyCheck     func(ctx context.Context) error
	Logger         *slog.Logger
}

func NewRouter(opts RouterOptions) (*gin.Engine, error) {
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}

	engine := gin.New()
	if err := engine.SetTrustedProxies(opts.TrustedProxies); err != nil {
		return nil, err
	}

	engine.Use(
		middleware.RequestID(),
		middleware.AccessLog(opts.Logger),
		middleware.Recovery(opts.Logger),
		middleware.MaxBodyBytes(MaxHTTPBodyBytes),
	)

	h := &httpHandlers{
		auth:       opts.AuthService,
		users:      opts.UserService,
		draining:   opts.Draining,
		readyCheck: opts.ReadyCheck,
		logger:     opts.Logger,
	}

	engine.GET("/health/live", h.healthLive)
	engine.GET("/health/ready", h.healthReady)

	v1 := engine.Group("/v1")
	{
		authGroup := v1.Group("/auth")
		authGroup.POST("/register", h.register)
		authGroup.POST("/login", h.login)
		authGroup.POST("/refresh", h.refresh)

		authProtected := authGroup.Group("")
		authProtected.Use(h.requireAuth())
		authProtected.POST("/logout", h.logout)
		authProtected.POST("/logout-all", h.logoutAll)
		authProtected.POST("/change-password", h.changePassword)

		usersMe := v1.Group("/users/me")
		usersMe.Use(h.requireAuth())
		usersMe.GET("", h.getMe)
		usersMe.PATCH("", h.patchMe)
		usersMe.GET("/sessions", h.listSessions)
		usersMe.DELETE("/sessions/:id", h.revokeSession)
	}

	engine.NoRoute(func(c *gin.Context) {
		httpx.WriteNotFound(c)
	})

	return engine, nil
}
