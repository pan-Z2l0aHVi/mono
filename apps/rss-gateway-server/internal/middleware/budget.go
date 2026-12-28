package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

// RequestBudget enforces a non-blocking upper bound on concurrent in-flight HTTP requests.
func RequestBudget(maxConcurrent int) gin.HandlerFunc {
	sem := make(chan struct{}, maxConcurrent)
	return func(c *gin.Context) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			c.Next()
		default:
			httpx.WriteErrorWithRetryAfter(c, http.StatusServiceUnavailable, "service_unavailable", "server is busy", "5")
			c.Abort()
		}
	}
}
