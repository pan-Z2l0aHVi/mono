package server

import (
	"context"
	"log/slog"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/handler"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

const readyCheckTimeout = 2 * time.Second

type WorkerStatus interface {
	Role() string
	Healthy() bool
}

type HTTPConfig struct {
	CORSAllowAll        bool
	CORSAllowedOrigins  []string
	MaxBodyBytes        int64
	MaxInflightRequests int
}

type QueryCapability struct {
	Service *query.Service
	Token   string
}

type RouterDeps struct {
	Logger    *slog.Logger
	HTTP      HTTPConfig
	StorePing func(context.Context) error
	Ingest    *service.IngestService
	Query     *QueryCapability
	Ready     *atomic.Bool
	Worker    WorkerStatus
}

func NewRouter(deps RouterDeps) *gin.Engine {
	logger := deps.Logger
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}

	r := gin.New()
	_ = r.SetTrustedProxies(nil)
	r.Use(
		middleware.RequestID(),
		middleware.AccessLog(logger),
		middleware.Recovery(logger),
		middleware.CORS(middleware.CORSConfig{
			AllowAll:       deps.HTTP.CORSAllowAll,
			AllowedOrigins: deps.HTTP.CORSAllowedOrigins,
		}),
	)
	r.NoRoute(httpx.WriteNotFound)

	r.GET("/health/live", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})
	r.GET("/health/ready", func(c *gin.Context) {
		if deps.Ready != nil && !deps.Ready.Load() {
			httpx.WriteError(c, http.StatusServiceUnavailable, "not_ready", "server is shutting down")
			return
		}
		if deps.StorePing != nil {
			pingCtx, cancel := context.WithTimeout(c.Request.Context(), readyCheckTimeout)
			err := deps.StorePing(pingCtx)
			cancel()
			if err != nil {
				httpx.WriteError(c, http.StatusServiceUnavailable, "not_ready", "analytics store not ready")
				return
			}
		}
		if deps.Worker != nil {
			if !deps.Worker.Healthy() {
				httpx.WriteError(c, http.StatusServiceUnavailable, "not_ready", "clean worker not ready")
				return
			}
			c.JSON(http.StatusOK, gin.H{"role": deps.Worker.Role()})
			return
		}
		c.Status(http.StatusOK)
	})

	if deps.Ingest != nil {
		ingestHandler := handler.NewIngestHandler(deps.Ingest, logger, deps.HTTP.MaxBodyBytes)
		r.OPTIONS("/v1/ingest", func(c *gin.Context) {
			c.Header("Access-Control-Allow-Methods", "POST, OPTIONS")
			c.Header("Access-Control-Allow-Headers", "Content-Type")
			c.Header("Access-Control-Max-Age", "86400")
			c.Status(http.StatusNoContent)
		})
		r.POST("/v1/ingest", middleware.InflightLimit(deps.HTTP.MaxInflightRequests), ingestHandler.Handle)
	}

	if deps.Query != nil && deps.Query.Service != nil && deps.Query.Token != "" {
		queryHandler := handler.NewQueryHandler(deps.Query.Service, logger)
		queryGroup := r.Group("/v1", middleware.BearerAuth(deps.Query.Token))
		queryGroup.GET("/rollups", queryHandler.HandleRollups)
		queryGroup.GET("/events", queryHandler.HandleEvents)
	}

	return r
}
