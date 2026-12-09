package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
)

// InflightLimit bounds concurrent in-flight requests for the routes it wraps using a non-blocking semaphore.
func InflightLimit(maxInflight int) gin.HandlerFunc {
	sem := make(chan struct{}, maxInflight)
	return func(c *gin.Context) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			c.Next()
		default:
			httpx.WriteError(c, http.StatusTooManyRequests, "too_many_requests", "too many in-flight requests")
			c.Abort()
		}
	}
}
