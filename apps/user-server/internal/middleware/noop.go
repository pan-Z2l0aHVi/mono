package middleware

import "github.com/gin-gonic/gin"

// Noop is a placeholder middleware reserved for cross-cutting concerns.
func Noop() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Next()
	}
}
