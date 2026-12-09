package handler

import (
	"crypto/subtle"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/httpx"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
)

const (
	defaultRollupLimit = 500
	maxRollupLimit     = 2000
	maxRollup1hSpan    = 31 * 24 * time.Hour
	maxRollup1dSpan    = 366 * 24 * time.Hour

	defaultEventLimit = 50
	maxEventLimit     = 200
	maxEventSpan      = 7 * 24 * time.Hour
)

type QueryHandler struct {
	store  repository.QueryStore
	logger *slog.Logger
}

func NewQueryHandler(store repository.QueryStore, logger *slog.Logger) *QueryHandler {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	return &QueryHandler{
		store:  store,
		logger: logger,
	}
}

func BearerAuth(expectedToken string) gin.HandlerFunc {
	expectedBytes := []byte(expectedToken)
	return func(c *gin.Context) {
		auth := c.GetHeader("Authorization")
		token, ok := strings.CutPrefix(auth, "Bearer ")
		if !ok || token == "" || subtle.ConstantTimeCompare([]byte(token), expectedBytes) != 1 {
			httpx.WriteError(c, http.StatusUnauthorized, "unauthorized", "invalid or missing bearer token")
			c.Abort()
			return
		}
		c.Next()
	}
}

type rollupsResponse struct {
	Granularity repository.RollupGranularity `json:"granularity"`
	From        string                       `json:"from"`
	To          string                       `json:"to"`
	Items       []repository.RollupItem      `json:"items"`
	NextCursor  string                       `json:"next_cursor,omitempty"`
}

type eventsResponse struct {
	Items      []repository.EventItem `json:"items"`
	NextCursor string                 `json:"next_cursor,omitempty"`
}

func (h *QueryHandler) HandleRollups(c *gin.Context) {
	granularityRaw, hasGran := c.GetQuery("granularity")
	if !hasGran || (granularityRaw != string(repository.Granularity1h) && granularityRaw != string(repository.Granularity1d)) {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "granularity must be 1h or 1d")
		return
	}
	granularity := repository.RollupGranularity(granularityRaw)

	fromRaw, hasFrom := c.GetQuery("from")
	toRaw, hasTo := c.GetQuery("to")
	if !hasFrom || fromRaw == "" || !hasTo || toRaw == "" {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from and to are required")
		return
	}

	var (
		from, to       time.Time
		fromOut, toOut string
		err            error
	)

	switch granularity {
	case repository.Granularity1h:
		from, err = time.Parse(time.RFC3339Nano, fromRaw)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be RFC3339 timestamp for 1h granularity")
			return
		}
		to, err = time.Parse(time.RFC3339Nano, toRaw)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "to must be RFC3339 timestamp for 1h granularity")
			return
		}
		from = from.UTC()
		to = to.UTC()
		if from.Minute() != 0 || from.Second() != 0 || from.Nanosecond() != 0 {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must align to an exact UTC hour for 1h granularity")
			return
		}
		if to.Minute() != 0 || to.Second() != 0 || to.Nanosecond() != 0 {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "to must align to an exact UTC hour for 1h granularity")
			return
		}
		if !from.Before(to) {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be strictly before to")
			return
		}
		if to.Sub(from) > maxRollup1hSpan {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "time range for 1h granularity must not exceed 31 days")
			return
		}
		fromOut = from.Format(time.RFC3339)
		toOut = to.Format(time.RFC3339)
	case repository.Granularity1d:
		from, err = time.Parse("2006-01-02", fromRaw)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be YYYY-MM-DD for 1d granularity")
			return
		}
		to, err = time.Parse("2006-01-02", toRaw)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "to must be YYYY-MM-DD for 1d granularity")
			return
		}
		from = from.UTC()
		to = to.UTC()
		if !from.Before(to) {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be strictly before to")
			return
		}
		if to.Sub(from) > maxRollup1dSpan {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "time range for 1d granularity must not exceed 366 days")
			return
		}
		fromOut = from.Format("2006-01-02")
		toOut = to.Format("2006-01-02")
	}

	limit := defaultRollupLimit
	if limitRaw, ok := c.GetQuery("limit"); ok {
		parsedLimit, err := strconv.Atoi(limitRaw)
		if err != nil || parsedLimit < 1 || parsedLimit > maxRollupLimit {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "limit must be between 1 and 2000")
			return
		}
		limit = parsedLimit
	}

	var cursor *repository.RollupCursor
	if cursorRaw, ok := c.GetQuery("cursor"); ok {
		if cursorRaw == "" {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "cursor must not be empty")
			return
		}
		cursor, err = repository.DecodeRollupCursor(cursorRaw, granularity)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "invalid rollup cursor")
			return
		}
	}

	filter := repository.RollupFilter{
		Granularity: granularity,
		From:        from,
		To:          to,
		Limit:       limit,
		Cursor:      cursor,
	}
	if appVal, ok := c.GetQuery("app"); ok {
		filter.App = &appVal
	}
	if eventVal, ok := c.GetQuery("event"); ok {
		filter.Event = &eventVal
	}

	page, err := h.store.QueryRollups(c.Request.Context(), filter)
	if err != nil {
		h.logger.Error("query rollups failed", "error", err, "request_id", c.GetString("request_id"))
		httpx.WriteInternal(c)
		return
	}

	c.JSON(http.StatusOK, rollupsResponse{
		Granularity: granularity,
		From:        fromOut,
		To:          toOut,
		Items:       page.Items,
		NextCursor:  page.NextCursor,
	})
}

func (h *QueryHandler) HandleEvents(c *gin.Context) {
	fromRaw, hasFrom := c.GetQuery("from")
	toRaw, hasTo := c.GetQuery("to")
	if !hasFrom || fromRaw == "" || !hasTo || toRaw == "" {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from and to are required")
		return
	}

	from, err := time.Parse(time.RFC3339Nano, fromRaw)
	if err != nil {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be RFC3339 timestamp")
		return
	}
	to, err := time.Parse(time.RFC3339Nano, toRaw)
	if err != nil {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "to must be RFC3339 timestamp")
		return
	}
	from = from.UTC()
	to = to.UTC()
	if !from.Before(to) {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "from must be strictly before to")
		return
	}
	if to.Sub(from) > maxEventSpan {
		httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "time range for events must not exceed 7 days")
		return
	}

	var clockSkewed *bool
	if skewRaw, ok := c.GetQuery("clock_skewed"); ok {
		switch skewRaw {
		case "true":
			v := true
			clockSkewed = &v
		case "false":
			v := false
			clockSkewed = &v
		default:
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "clock_skewed must be true or false")
			return
		}
	}

	limit := defaultEventLimit
	if limitRaw, ok := c.GetQuery("limit"); ok {
		parsedLimit, err := strconv.Atoi(limitRaw)
		if err != nil || parsedLimit < 1 || parsedLimit > maxEventLimit {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "limit must be between 1 and 200")
			return
		}
		limit = parsedLimit
	}

	var cursor *repository.EventCursor
	if cursorRaw, ok := c.GetQuery("cursor"); ok {
		if cursorRaw == "" {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "cursor must not be empty")
			return
		}
		cursor, err = repository.DecodeEventCursor(cursorRaw)
		if err != nil {
			httpx.WriteError(c, http.StatusBadRequest, "invalid_query", "invalid event cursor")
			return
		}
	}

	filter := repository.EventFilter{
		From:        from,
		To:          to,
		ClockSkewed: clockSkewed,
		Limit:       limit,
		Cursor:      cursor,
	}
	if appVal, ok := c.GetQuery("app"); ok {
		filter.App = &appVal
	}
	if eventVal, ok := c.GetQuery("event"); ok {
		filter.Event = &eventVal
	}

	page, err := h.store.QueryEvents(c.Request.Context(), filter)
	if err != nil {
		h.logger.Error("query events failed", "error", err, "request_id", c.GetString("request_id"))
		httpx.WriteInternal(c)
		return
	}

	c.JSON(http.StatusOK, eventsResponse{
		Items:      page.Items,
		NextCursor: page.NextCursor,
	})
}
