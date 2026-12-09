package middleware

import (
	"log/slog"
	"net/http"
	"runtime/debug"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
)

// Recovery catches handler panics without ever dumping HTTP headers or request
// bodies (unlike gin.Recovery / gin.CustomRecovery which call httputil.DumpRequest).
func Recovery(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.Default()
	}
	return func(c *gin.Context) {
		defer func() {
			if recovered := recover(); recovered != nil {
				logger.Error("HTTP panic recovered",
					"request_id", c.GetString(httpx.RequestIDContextKey),
					"method", c.Request.Method,
					"path", routePath(c),
					"panic", recovered,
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
