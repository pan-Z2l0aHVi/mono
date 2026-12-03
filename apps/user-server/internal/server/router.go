package server

import (
	"github.com/gin-gonic/gin"

	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/handler"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/middleware"
)

// NewRouter constructs the HTTP engine with the default middleware chain and routes.
func NewRouter() *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery(), middleware.Noop())
	r.GET("/hello", handler.Hello)
	return r
}
