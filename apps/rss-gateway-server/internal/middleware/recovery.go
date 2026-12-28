package middleware

import (
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

// Recovery recovers from handler panics without ever dumping HTTP headers, bodies, or raw panic values.
func Recovery(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.Default()
	}
	return func(c *gin.Context) {
		defer func() {
			if recovered := recover(); recovered != nil {
				logger.Error("http_panic_recovered",
					"request_id", c.GetString(httpx.RequestIDContextKey),
					"method", c.Request.Method,
					"path", c.Request.URL.Path,
					"panic_type", fmt.Sprintf("%T", recovered),
					"stack", string(debug.Stack()),
				)
				if !c.Writer.Written() {
					httpx.WriteError(c, http.StatusInternalServerError, "internal", "internal server error")
				}
				c.Abort()
			}
		}()
		c.Next()
	}
}
