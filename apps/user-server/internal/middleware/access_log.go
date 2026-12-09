package middleware

import (
	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/httpx"
)

func routePath(c *gin.Context) string {
	if path := c.FullPath(); path != "" {
		return path
	}
	return c.Request.URL.Path
}

func AccessLog(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.Default()
	}
	return func(c *gin.Context) {
		started := time.Now()
		c.Next()

		attrs := []any{
			"request_id", c.GetString(httpx.RequestIDContextKey),
			"method", c.Request.Method,
			"path", routePath(c),
			"status", c.Writer.Status(),
			"latency_ms", time.Since(started).Milliseconds(),
		}
		if code := c.GetString(httpx.ErrorCodeContextKey); code != "" {
			attrs = append(attrs, "error_code", code)
		}
		logger.Info("HTTP request", attrs...)
	}
}
