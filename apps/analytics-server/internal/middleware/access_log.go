package middleware

import (
	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
)

func routePath(c *gin.Context) string {
	if path := c.FullPath(); path != "" {
		return path
	}
	return c.Request.URL.Path
}

// AccessLog records per-request transport metadata at Debug level so error/warn volume
// stays governed by handler-level rate-limited summary logging and Recovery.
func AccessLog(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	return func(c *gin.Context) {
		started := time.Now()
		c.Next()

		attrs := []any{
			"request_id", c.GetString(httpx.RequestIDContextKey),
			"method", c.Request.Method,
			"path", routePath(c),
			"status", c.Writer.Status(),
			"duration", time.Since(started),
		}
		if code := c.GetString(httpx.ErrorCodeContextKey); code != "" {
			attrs = append(attrs, "error_code", code)
		}
		logger.Debug("HTTP request", attrs...)
	}
}
