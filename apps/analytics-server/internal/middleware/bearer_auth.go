package middleware

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
)

// BearerAuth validates the Authorization header using fixed-size SHA-256 digests
// with constant-time comparison so token length is never leaked via timing.
func BearerAuth(expectedToken string) gin.HandlerFunc {
	expectedSum := sha256.Sum256([]byte(expectedToken))
	return func(c *gin.Context) {
		auth := c.GetHeader("Authorization")
		token, ok := strings.CutPrefix(auth, "Bearer ")
		if !ok || token == "" || expectedToken == "" {
			httpx.WriteError(c, http.StatusUnauthorized, "unauthorized", "invalid or missing bearer token")
			c.Abort()
			return
		}
		gotSum := sha256.Sum256([]byte(token))
		if subtle.ConstantTimeCompare(gotSum[:], expectedSum[:]) != 1 {
			httpx.WriteError(c, http.StatusUnauthorized, "unauthorized", "invalid or missing bearer token")
			c.Abort()
			return
		}
		c.Next()
	}
}
