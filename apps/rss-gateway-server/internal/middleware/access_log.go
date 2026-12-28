package middleware

import (
	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

// AccessLog logs request metadata strictly without query strings, Authorization, source, or tokens.
func AccessLog(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.Default()
	}
	return func(c *gin.Context) {
		started := time.Now()
		c.Next()

		path := c.Request.URL.Path
		bytesWritten := c.Writer.Size()
		if bytesWritten < 0 {
			bytesWritten = 0
		}

		attrs := []any{
			"request_id", c.GetString(httpx.RequestIDContextKey),
			"method", c.Request.Method,
			"path", path,
			"status", c.Writer.Status(),
			"bytes", bytesWritten,
			"duration_ms", time.Since(started).Milliseconds(),
			"client_ip", c.ClientIP(),
		}
		if code := c.GetString(httpx.ErrorCodeContextKey); code != "" {
			attrs = append(attrs, "error_code", code)
		}
		logger.Info("http_request", attrs...)
	}
}
