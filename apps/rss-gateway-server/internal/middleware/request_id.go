package middleware

import (
	"crypto/rand"
	"encoding/hex"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/rss-gateway-server/internal/httpx"
)

const RequestIDHeader = "X-Request-ID"

func RequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.GetHeader(RequestIDHeader)
		if !isValidHex32(id) {
			var buf [16]byte
			if _, err := rand.Read(buf[:]); err != nil {
				httpx.WriteInternal(c)
				c.Abort()
				return
			}
			id = hex.EncodeToString(buf[:])
		}
		c.Set(httpx.RequestIDContextKey, id)
		c.Header(RequestIDHeader, id)
		c.Header("X-Content-Type-Options", "nosniff")
		c.Next()
	}
}

func isValidHex32(s string) bool {
	if len(s) != 32 {
		return false
	}
	for i := 0; i < len(s); i++ {
		ch := s[i]
		isHex := (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')
		if !isHex {
			return false
		}
	}
	return true
}
