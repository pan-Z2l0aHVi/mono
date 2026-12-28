package middleware

import (
	"errors"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

// MaxBody rejects requests whose body exceeds maxBytes (both Content-Length and chunked).
// GET requests with no body pass through with zero allocation.
func MaxBody(maxBytes int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.ContentLength > maxBytes {
			httpx.WriteError(c, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds limit")
			c.Abort()
			return
		}
		if c.Request.Body != nil && c.Request.Body != http.NoBody {
			limited := http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
			_, err := io.Copy(io.Discard, limited)
			_ = limited.Close()
			if err != nil {
				var maxErr *http.MaxBytesError
				if errors.As(err, &maxErr) {
					httpx.WriteError(c, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds limit")
					c.Abort()
					return
				}
				httpx.WriteError(c, http.StatusBadRequest, "invalid_request", "failed to read request body")
				c.Abort()
				return
			}
		}
		c.Next()
	}
}
