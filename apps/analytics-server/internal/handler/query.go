package handler

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
)

type QueryHandler struct {
	svc    *query.Service
	logger *slog.Logger
}

func NewQueryHandler(svc *query.Service, logger *slog.Logger) *QueryHandler {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	return &QueryHandler{
		svc:    svc,
		logger: logger,
	}
}

func (h *QueryHandler) HandleRollups(c *gin.Context) {
	resp, err := h.svc.QueryRollups(c.Request.Context(), query.RollupRequest{
		Granularity: c.Query("granularity"),
		From:        c.Query("from"),
		To:          c.Query("to"),
		App:         optionalQuery(c, "app"),
		Event:       optionalQuery(c, "event"),
		Limit:       optionalQuery(c, "limit"),
		Cursor:      optionalQuery(c, "cursor"),
	})
	if err != nil {
		h.writeQueryError(c, "query rollups failed", err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

func (h *QueryHandler) HandleEvents(c *gin.Context) {
	resp, err := h.svc.QueryEvents(c.Request.Context(), query.EventRequest{
		From:        c.Query("from"),
		To:          c.Query("to"),
		App:         optionalQuery(c, "app"),
		Event:       optionalQuery(c, "event"),
		ClockSkewed: optionalQuery(c, "clock_skewed"),
		Limit:       optionalQuery(c, "limit"),
		Cursor:      optionalQuery(c, "cursor"),
	})
	if err != nil {
		h.writeQueryError(c, "query events failed", err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

func (h *QueryHandler) writeQueryError(c *gin.Context, logMsg string, err error) {
	var invalidErr *query.InvalidQueryError
	if errors.As(err, &invalidErr) {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", invalidErr.Message)
		return
	}
	h.logger.Error(logMsg, "error", err, "request_id", c.GetString(httpx.RequestIDContextKey))
	httpx.WriteInternal(c)
}

func optionalQuery(c *gin.Context, key string) *string {
	if val, ok := c.GetQuery(key); ok {
		return &val
	}
	return nil
}
