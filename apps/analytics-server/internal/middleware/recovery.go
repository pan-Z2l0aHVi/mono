package middleware

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
)

func Recovery(logger *slog.Logger) gin.HandlerFunc {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	return gin.CustomRecovery(func(c *gin.Context, recovered any) {
		logger.Error("HTTP panic recovered", "request_id", c.GetString("request_id"), "panic", recovered)
		httpx.WriteError(c, http.StatusInternalServerError, "internal", "internal server error")
	})
}
