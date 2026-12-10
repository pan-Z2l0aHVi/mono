package query

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"
)

const (
	defaultRollupLimit = 500
	maxRollupLimit     = 2000

	defaultEventLimit = 50
	maxEventLimit     = 200
)

// ErrInvalidQuery is wrapped by InvalidQueryError for caller validation mapping.
var ErrInvalidQuery = errors.New("invalid query")

// InvalidQueryError reports a client-correctable query validation failure.
type InvalidQueryError struct {
	Message string
}

func (e *InvalidQueryError) Error() string { return e.Message }
func (e *InvalidQueryError) Unwrap() error { return ErrInvalidQuery }

func invalidQuery(msg string) error {
	return &InvalidQueryError{Message: msg}
}

type RollupGranularity string

const (
	Granularity1h RollupGranularity = "1h"
	Granularity1d RollupGranularity = "1d"
)

type RollupRequest struct {
	Granularity string
	From        string
	To          string
	App         *string
	Event       *string
	Limit       *string
	Cursor      *string
}

type RollupItem struct {
	Bucket     string `json:"bucket"`
	App        string `json:"app"`
	Event      string `json:"event"`
	EventCount int64  `json:"event_count"`
}

type RollupResponse struct {
	Granularity RollupGranularity `json:"granularity"`
	From        string            `json:"from"`
	To          string            `json:"to"`
	Items       []RollupItem      `json:"items"`
	NextCursor  string            `json:"next_cursor,omitempty"`
}

type EventRequest struct {
	From        string
	To          string
	App         *string
	Event       *string
	ClockSkewed *string
	Limit       *string
	Cursor      *string
}

type EventItem struct {
	EventDay      string          `json:"event_day"`
	CanonicalHash string          `json:"canonical_hash"`
	RawID         int64           `json:"raw_id"`
	Event         string          `json:"event"`
	App           string          `json:"app"`
	ClientTSMs    int64           `json:"client_ts_ms"`
	ReceivedAt    time.Time       `json:"received_at"`
	ClockSkewed   bool            `json:"clock_skewed"`
	Payload       json.RawMessage `json:"payload"`
	CleanedAt     time.Time       `json:"cleaned_at"`
}

type EventResponse struct {
	Items      []EventItem `json:"items"`
	NextCursor string      `json:"next_cursor,omitempty"`
}

type RollupFilter struct {
	Granularity RollupGranularity
	From        time.Time
	To          time.Time
	App         *string
	Event       *string
	Limit       int
	cursor      *rollupCursor
}

type RollupPage struct {
	Items      []RollupItem
	NextCursor string
}

type EventFilter struct {
	From        time.Time
	To          time.Time
	App         *string
	Event       *string
	ClockSkewed *bool
	Limit       int
	cursor      *eventCursor
}

type EventPage struct {
	Items      []EventItem
	NextCursor string
}

// Executor executes validated rollup and event queries against a storage backend.
type Executor interface {
	FetchRollups(ctx context.Context, filter RollupFilter) (RollupPage, error)
	FetchEvents(ctx context.Context, filter EventFilter) (EventPage, error)
}

// Service validates query parameters, decodes cursors, and executes analytics queries.
type Service struct {
	exec Executor
}

func NewService(exec Executor) *Service {
	return &Service{exec: exec}
}

func (s *Service) QueryRollups(ctx context.Context, req RollupRequest) (RollupResponse, error) {
	if req.Granularity != string(Granularity1h) && req.Granularity != string(Granularity1d) {
		return RollupResponse{}, invalidQuery("granularity must be 1h or 1d")
	}
	granularity := RollupGranularity(req.Granularity)

	win, err := parseRollupWindow(granularity, req.From, req.To)
	if err != nil {
		return RollupResponse{}, err
	}

	limit := defaultRollupLimit
	if req.Limit != nil {
		parsedLimit, err := strconv.Atoi(*req.Limit)
		if err != nil || parsedLimit < 1 || parsedLimit > maxRollupLimit {
			return RollupResponse{}, invalidQuery("limit must be between 1 and 2000")
		}
		limit = parsedLimit
	}

	var cursor *rollupCursor
	if req.Cursor != nil {
		if *req.Cursor == "" {
			return RollupResponse{}, invalidQuery("cursor must not be empty")
		}
		cursor, err = decodeRollupCursor(*req.Cursor, granularity)
		if err != nil {
			return RollupResponse{}, invalidQuery("invalid rollup cursor")
		}
	}

	page, err := s.exec.FetchRollups(ctx, RollupFilter{
		Granularity: granularity,
		From:        win.from,
		To:          win.to,
		App:         req.App,
		Event:       req.Event,
		Limit:       limit,
		cursor:      cursor,
	})
	if err != nil {
		return RollupResponse{}, err
	}
	if page.Items == nil {
		page.Items = []RollupItem{}
	}

	return RollupResponse{
		Granularity: granularity,
		From:        win.fromOut,
		To:          win.toOut,
		Items:       page.Items,
		NextCursor:  page.NextCursor,
	}, nil
}

func (s *Service) QueryEvents(ctx context.Context, req EventRequest) (EventResponse, error) {
	from, to, err := parseEventWindow(req.From, req.To)
	if err != nil {
		return EventResponse{}, err
	}

	var clockSkewed *bool
	if req.ClockSkewed != nil {
		switch *req.ClockSkewed {
		case "true":
			v := true
			clockSkewed = &v
		case "false":
			v := false
			clockSkewed = &v
		default:
			return EventResponse{}, invalidQuery("clock_skewed must be true or false")
		}
	}

	limit := defaultEventLimit
	if req.Limit != nil {
		parsedLimit, err := strconv.Atoi(*req.Limit)
		if err != nil || parsedLimit < 1 || parsedLimit > maxEventLimit {
			return EventResponse{}, invalidQuery("limit must be between 1 and 200")
		}
		limit = parsedLimit
	}

	var cursor *eventCursor
	if req.Cursor != nil {
		if *req.Cursor == "" {
			return EventResponse{}, invalidQuery("cursor must not be empty")
		}
		cursor, err = decodeEventCursor(*req.Cursor)
		if err != nil {
			return EventResponse{}, invalidQuery("invalid event cursor")
		}
	}

	page, err := s.exec.FetchEvents(ctx, EventFilter{
		From:        from,
		To:          to,
		App:         req.App,
		Event:       req.Event,
		ClockSkewed: clockSkewed,
		Limit:       limit,
		cursor:      cursor,
	})
	if err != nil {
		return EventResponse{}, err
	}
	if page.Items == nil {
		page.Items = []EventItem{}
	}

	return EventResponse{
		Items:      page.Items,
		NextCursor: page.NextCursor,
	}, nil
}
