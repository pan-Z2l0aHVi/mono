package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// Hello responds with a minimal plain-text greeting.
func Hello(c *gin.Context) {
	c.String(http.StatusOK, "hello")
}
