package repository

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"
)

var ErrInvalidCursor = errors.New("invalid pagination cursor")

type RollupGranularity string

const (
	Granularity1h RollupGranularity = "1h"
	Granularity1d RollupGranularity = "1d"
)

type RollupCursor struct {
	Bucket time.Time `json:"b"`
	App    string    `json:"a"`
	Event  string    `json:"e"`
}

type RollupFilter struct {
	Granularity RollupGranularity
	From        time.Time
	To          time.Time
	App         *string
	Event       *string
	Limit       int
	Cursor      *RollupCursor
}

type RollupItem struct {
	Bucket     string `json:"bucket"`
	App        string `json:"app"`
	Event      string `json:"event"`
	EventCount int64  `json:"event_count"`
}

type RollupPage struct {
	Items      []RollupItem
	NextCursor string
}

type EventCursor struct {
	ClientTSMs    int64  `json:"t"`
	CanonicalHash string `json:"h"`
}

type EventFilter struct {
	From        time.Time
	To          time.Time
	App         *string
	Event       *string
	ClockSkewed *bool
	Limit       int
	Cursor      *EventCursor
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

type EventPage struct {
	Items      []EventItem
	NextCursor string
}

type QueryStore interface {
	QueryRollups(ctx context.Context, filter RollupFilter) (RollupPage, error)
	QueryEvents(ctx context.Context, filter EventFilter) (EventPage, error)
}

func EncodeRollupCursor(c RollupCursor) (string, error) {
	c.Bucket = c.Bucket.UTC()
	raw, err := json.Marshal(c)
	if err != nil {
		return "", fmt.Errorf("encode rollup cursor: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func DecodeRollupCursor(encoded string, granularity RollupGranularity) (*RollupCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, ErrInvalidCursor
	}
	var c RollupCursor
	if err := decodeStrictJSON(raw, &c); err != nil {
		return nil, ErrInvalidCursor
	}
	if c.Bucket.IsZero() {
		return nil, ErrInvalidCursor
	}
	c.Bucket = c.Bucket.UTC()
	switch granularity {
	case Granularity1h:
		if c.Bucket.Minute() != 0 || c.Bucket.Second() != 0 || c.Bucket.Nanosecond() != 0 {
			return nil, ErrInvalidCursor
		}
	case Granularity1d:
		if c.Bucket.Hour() != 0 || c.Bucket.Minute() != 0 || c.Bucket.Second() != 0 || c.Bucket.Nanosecond() != 0 {
			return nil, ErrInvalidCursor
		}
	default:
		return nil, ErrInvalidCursor
	}
	return &c, nil
}

func EncodeEventCursor(c EventCursor) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", fmt.Errorf("encode event cursor: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func DecodeEventCursor(encoded string) (*EventCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, ErrInvalidCursor
	}
	var c EventCursor
	if err := decodeStrictJSON(raw, &c); err != nil {
		return nil, ErrInvalidCursor
	}
	if c.ClientTSMs < 0 || c.CanonicalHash == "" {
		return nil, ErrInvalidCursor
	}
	return &c, nil
}

func decodeStrictJSON(raw []byte, dst any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return ErrInvalidCursor
	}
	return nil
}
