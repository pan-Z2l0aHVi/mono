package server

import (
	"log/slog"
	"net/http"
	"sync/atomic"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/config"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/handler"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/service"
)

type WorkerStatus interface {
	Role() string
	Healthy() bool
}

type RouterDeps struct {
	Logger     *slog.Logger
	Config     config.Config
	Store      repository.RawEventStore
	QueryStore repository.QueryStore
	Service    service.IngestService
	Ready      *atomic.Bool
	Worker     WorkerStatus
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
		middleware.Recovery(logger),
		middleware.AccessLog(logger),
		middleware.CORS(middleware.CORSConfig{
			AllowAll:       deps.Config.CORSAllowAll,
			AllowedOrigins: deps.Config.CORSAllowedOrigins,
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
		if deps.Store != nil {
			if err := deps.Store.Ping(c.Request.Context()); err != nil {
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

	if deps.Config.RunMode != config.RunModeWorker && deps.Service != nil {
		ingestHandler := handler.NewIngestHandler(deps.Service, logger, deps.Config.MaxBodyBytes)
		r.OPTIONS("/v1/ingest", func(c *gin.Context) {
			c.Header("Access-Control-Allow-Methods", "POST, OPTIONS")
			c.Header("Access-Control-Allow-Headers", "Content-Type")
			c.Header("Access-Control-Max-Age", "86400")
			c.Status(http.StatusNoContent)
		})
		r.POST("/v1/ingest", middleware.InflightLimit(deps.Config.MaxInflightRequests), ingestHandler.Handle)
	}

	if deps.Config.RunMode != config.RunModeWorker &&
		deps.Config.StorageDriver == config.StorageDriverPostgres &&
		deps.Config.QueryAPIToken != "" &&
		deps.QueryStore != nil {
		queryHandler := handler.NewQueryHandler(deps.QueryStore, logger)
		queryGroup := r.Group("/v1", handler.BearerAuth(deps.Config.QueryAPIToken))
		queryGroup.GET("/rollups", queryHandler.HandleRollups)
		queryGroup.GET("/events", queryHandler.HandleEvents)
	}

	return r
}
