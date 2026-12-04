package server

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/handler"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/middleware"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/service"
)

// HTTPOptions provides integration points for service-specific cross-cutting middleware.
type HTTPOptions struct {
	AuthMiddleware gin.HandlerFunc
}

// NewRouter constructs the HTTP engine with the default middleware chain and routes.
func NewRouter(logger *slog.Logger, itemService *service.ItemService, options HTTPOptions) *gin.Engine {
	r := gin.New()
	r.Use(middleware.RequestID(), middleware.Recovery(logger), middleware.AccessLog(logger))
	if options.AuthMiddleware != nil {
		r.Use(options.AuthMiddleware)
	}
	r.NoRoute(httpx.WriteNotFound)
	r.GET("/health/live", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/health/ready", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/hello", handler.Hello)
	items := handler.NewItems(itemService)
	r.GET("/items", items.List)
	r.POST("/items", items.Create)
	r.GET("/items/:id", items.Get)
	r.PUT("/items/:id", items.Update)
	r.DELETE("/items/:id", items.Delete)
	return r
}
