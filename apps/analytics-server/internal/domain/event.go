package domain

import (
	"encoding/json"
	"errors"
	"time"
)

type RejectReason string

const (
	ReasonNone             RejectReason = ""
	ReasonInvalidJSONItem  RejectReason = "invalid_json_item"
	ReasonInvalidEvent     RejectReason = "invalid_event"
	ReasonInvalidTimestamp RejectReason = "invalid_timestamp"
	ReasonInvalidPayload   RejectReason = "invalid_payload"
	ReasonPayloadTooDeep   RejectReason = "payload_too_deep"
	ReasonNulByteDetected  RejectReason = "nul_byte_detected"
)

var (
	ErrInvalidPayload   = errors.New("invalid ingest payload")
	ErrStoreUnavailable = errors.New("raw event store unavailable")
	ErrStoreClosed      = errors.New("raw event store closed")
)

type RawEvent struct {
	Event      string
	Timestamp  int64
	Payload    json.RawMessage
	ReceivedAt time.Time
	RequestID  string
}

type IngestResult struct {
	Accepted        int                  `json:"accepted"`
	Rejected        int                  `json:"rejected"`
	RejectedReasons map[RejectReason]int `json:"-"`
}
