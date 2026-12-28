package httpx

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

const (
	RequestIDContextKey = "request_id"
	ErrorCodeContextKey = "error_code"
)

type ErrorEnvelope struct {
	Error ErrorBody `json:"error"`
}

type ErrorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func WriteError(c *gin.Context, status int, code, message string) {
	c.Set(ErrorCodeContextKey, code)
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.JSON(status, ErrorEnvelope{Error: ErrorBody{Code: code, Message: message}})
}

func WriteErrorWithRetryAfter(c *gin.Context, status int, code, message, retryAfter string) {
	if retryAfter != "" {
		c.Header("Retry-After", retryAfter)
	}
	WriteError(c, status, code, message)
}

func WriteNotFound(c *gin.Context) {
	WriteError(c, http.StatusNotFound, "not_found", "route not found")
}

func WriteInternal(c *gin.Context) {
	WriteError(c, http.StatusInternalServerError, "internal", "internal server error")
}
