package cleaner

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	MinSafeClientTSMs int64 = 0
	MaxSafeClientTSMs int64 = 4102444800000 // 2100-01-01T00:00:00Z
	MaxAppBytes       int   = 128

	ErrCodeInvalidTimestampRange = "INVALID_TIMESTAMP_RANGE"
	ErrCodeInvalidJCSPayload     = "INVALID_JCS_PAYLOAD"
)

type RawRow struct {
	ID         int64
	TxID       string
	Event      string
	ClientTSMs int64
	Payload    []byte
	ReceivedAt time.Time
	RequestID  string
}

type CleanedEvent struct {
	EventDay      time.Time // UTC midnight DATE
	CanonicalHash string
	RawID         int64
	Event         string
	App           string
	ClientTSMs    int64
	ReceivedAt    time.Time
	ClockSkewed   bool
	Payload       []byte // canonical JCS JSON bytes (valid JSONB)
}

type DeadLetter struct {
	RawID       int64
	ReceivedAt  time.Time
	ErrorCode   string
	ErrorDetail string
	RawEvent    string
	ClientTSMs  int64
	RawPayload  []byte
}

type Config struct {
	ClockSkewFutureMax time.Duration
	ClockSkewPastMax   time.Duration
}

type Cleaner struct {
	futureMaxMs int64
	pastMaxMs   int64
}

func New(cfg Config) *Cleaner {
	return &Cleaner{
		futureMaxMs: cfg.ClockSkewFutureMax.Milliseconds(),
		pastMaxMs:   cfg.ClockSkewPastMax.Milliseconds(),
	}
}

// Clean transforms a raw_events row into either a CleanedEvent or a deterministic DeadLetter.
func (c *Cleaner) Clean(row RawRow) (CleanedEvent, *DeadLetter) {
	if row.ClientTSMs < MinSafeClientTSMs || row.ClientTSMs > MaxSafeClientTSMs {
		return CleanedEvent{}, &DeadLetter{
			RawID:       row.ID,
			ReceivedAt:  row.ReceivedAt.UTC(),
			ErrorCode:   ErrCodeInvalidTimestampRange,
			ErrorDetail: fmt.Sprintf("client_ts_ms %d outside [%d, %d]", row.ClientTSMs, MinSafeClientTSMs, MaxSafeClientTSMs),
			RawEvent:    row.Event,
			ClientTSMs:  row.ClientTSMs,
			RawPayload:  bytes.Clone(row.Payload),
		}
	}

	jcsPayload, obj, err := CanonicalizeJSONObject(row.Payload)
	if err != nil {
		return CleanedEvent{}, &DeadLetter{
			RawID:       row.ID,
			ReceivedAt:  row.ReceivedAt.UTC(),
			ErrorCode:   ErrCodeInvalidJCSPayload,
			ErrorDetail: err.Error(),
			RawEvent:    row.Event,
			ClientTSMs:  row.ClientTSMs,
			RawPayload:  bytes.Clone(row.Payload),
		}
	}

	// Reject actual U+0000 characters in parsed keys/strings because PostgreSQL JSONB rejects NUL.
	if containsNUL(obj) {
		return CleanedEvent{}, &DeadLetter{
			RawID:       row.ID,
			ReceivedAt:  row.ReceivedAt.UTC(),
			ErrorCode:   ErrCodeInvalidJCSPayload,
			ErrorDetail: "payload contains NUL character unsupported by JSONB",
			RawEvent:    row.Event,
			ClientTSMs:  row.ClientTSMs,
			RawPayload:  bytes.Clone(row.Payload),
		}
	}

	canonicalHash := ComputeCanonicalHash(row.Event, row.ClientTSMs, jcsPayload)
	app := NormalizeApp(obj["app"])

	receivedAtUTC := row.ReceivedAt.UTC()
	receivedMs := receivedAtUTC.UnixMilli()
	clockSkewed := row.ClientTSMs > receivedMs+c.futureMaxMs || row.ClientTSMs < receivedMs-c.pastMaxMs

	eventDay := UTCDay(row.ClientTSMs)

	return CleanedEvent{
		EventDay:      eventDay,
		CanonicalHash: canonicalHash,
		RawID:         row.ID,
		Event:         row.Event,
		App:           app,
		ClientTSMs:    row.ClientTSMs,
		ReceivedAt:    receivedAtUTC,
		ClockSkewed:   clockSkewed,
		Payload:       jcsPayload,
	}, nil
}

// ComputeCanonicalHash returns "v1:<64-char-lowercase-hex>" over
// "v1:" + event + "\x00" + strconv.FormatInt(clientTSMs, 10) + "\x00" + jcsPayload.
func ComputeCanonicalHash(event string, clientTSMs int64, jcsPayload []byte) string {
	h := sha256.New()
	h.Write([]byte("v1:"))
	h.Write([]byte(event))
	h.Write([]byte{0})
	h.Write([]byte(strconv.FormatInt(clientTSMs, 10)))
	h.Write([]byte{0})
	h.Write(jcsPayload)
	return "v1:" + hex.EncodeToString(h.Sum(nil))
}

// NormalizeApp extracts a valid top-level payload.app string without an allowlist:
// non-strings, empty-after-ASCII-trim, strings with control chars, or >128 UTF-8 bytes map to "".
func NormalizeApp(v any) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	trimmed := strings.Trim(s, " \t\n\r")
	if trimmed == "" || len(trimmed) > MaxAppBytes {
		return ""
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7F {
			return ""
		}
	}
	return trimmed
}

func containsNUL(v any) bool {
	switch val := v.(type) {
	case string:
		return strings.IndexByte(val, 0) >= 0
	case []any:
		for _, elem := range val {
			if containsNUL(elem) {
				return true
			}
		}
	case map[string]any:
		for k, elem := range val {
			if strings.IndexByte(k, 0) >= 0 || containsNUL(elem) {
				return true
			}
		}
	}
	return false
}

// UTCDay returns the UTC midnight DATE bucket for a millisecond client timestamp.
func UTCDay(clientTSMs int64) time.Time {
	t := time.UnixMilli(clientTSMs).UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// UTCHour returns the UTC truncated hour bucket for a millisecond client timestamp.
func UTCHour(clientTSMs int64) time.Time {
	return time.UnixMilli(clientTSMs).UTC().Truncate(time.Hour)
}
