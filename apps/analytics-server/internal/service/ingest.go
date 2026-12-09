package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
)

const (
	minTimestampMs  int64 = 946684800000  // 2000-01-01T00:00:00Z
	maxTimestampMs  int64 = 4102444800000 // 2100-01-01T00:00:00Z
	maxEventBytes   int   = 128
	maxPayloadDepth int   = 32
)

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

type IngestService interface {
	Ingest(ctx context.Context, rawBody []byte, requestID string) (domain.IngestResult, error)
}

type DefaultIngestService struct {
	store        repository.RawEventStore
	maxBatchSize int
	writeTimeout time.Duration
	now          func() time.Time
}

func NewIngestService(store repository.RawEventStore, maxBatchSize int, writeTimeout time.Duration) *DefaultIngestService {
	return &DefaultIngestService{
		store:        store,
		maxBatchSize: maxBatchSize,
		writeTimeout: writeTimeout,
		now:          time.Now,
	}
}

func (s *DefaultIngestService) Ingest(ctx context.Context, rawBody []byte, requestID string) (domain.IngestResult, error) {
	items, err := splitBatch(rawBody, s.maxBatchSize)
	if err != nil {
		return domain.IngestResult{}, domain.ErrInvalidPayload
	}

	receivedAt := s.now().UTC().Truncate(time.Millisecond)
	valid := make([]domain.RawEvent, 0, len(items))
	reasons := make(map[domain.RejectReason]int)
	rejected := 0

	for _, item := range items {
		event, reason := validateItem(item, receivedAt, requestID)
		if reason != domain.ReasonNone {
			rejected++
			reasons[reason]++
			continue
		}
		valid = append(valid, event)
	}

	result := domain.IngestResult{
		Accepted:        len(valid),
		Rejected:        rejected,
		RejectedReasons: reasons,
	}

	if len(valid) == 0 {
		return result, domain.ErrInvalidPayload
	}

	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), s.writeTimeout)
	defer cancel()
	if err := s.store.AppendBatch(writeCtx, valid); err != nil {
		return result, fmt.Errorf("%w: %w", domain.ErrStoreUnavailable, err)
	}

	return result, nil
}

// splitBatch implements Stage 1: rejects UTF-8 BOM and trailing bytes, and streams top-level arrays
// with an immediate maxBatchSize cutoff to prevent slice allocation amplification.
func splitBatch(rawBody []byte, maxBatchSize int) ([]json.RawMessage, error) {
	if bytes.HasPrefix(rawBody, utf8BOM) {
		return nil, domain.ErrInvalidPayload
	}
	trimmed := bytes.TrimSpace(rawBody)
	if len(trimmed) == 0 {
		return nil, domain.ErrInvalidPayload
	}

	dec := json.NewDecoder(bytes.NewReader(trimmed))

	switch trimmed[0] {
	case '{':
		var single json.RawMessage
		if err := dec.Decode(&single); err != nil {
			return nil, domain.ErrInvalidPayload
		}
		if err := ensureEOF(dec); err != nil {
			return nil, domain.ErrInvalidPayload
		}
		return []json.RawMessage{single}, nil

	case '[':
		tok, err := dec.Token()
		if err != nil {
			return nil, domain.ErrInvalidPayload
		}
		delim, ok := tok.(json.Delim)
		if !ok || delim != '[' {
			return nil, domain.ErrInvalidPayload
		}

		items := make([]json.RawMessage, 0, min(maxBatchSize, 64))
		for dec.More() {
			if len(items) >= maxBatchSize {
				return nil, domain.ErrInvalidPayload
			}
			var elem json.RawMessage
			if err := dec.Decode(&elem); err != nil {
				return nil, domain.ErrInvalidPayload
			}
			items = append(items, elem)
		}

		tok, err = dec.Token()
		if err != nil {
			return nil, domain.ErrInvalidPayload
		}
		delim, ok = tok.(json.Delim)
		if !ok || delim != ']' {
			return nil, domain.ErrInvalidPayload
		}
		if err := ensureEOF(dec); err != nil {
			return nil, domain.ErrInvalidPayload
		}
		if len(items) == 0 {
			return nil, domain.ErrInvalidPayload
		}
		return items, nil

	default:
		return nil, domain.ErrInvalidPayload
	}
}

func ensureEOF(dec *json.Decoder) error {
	if _, err := dec.Token(); err != io.EOF {
		return domain.ErrInvalidPayload
	}
	return nil
}

func validateItem(raw json.RawMessage, receivedAt time.Time, requestID string) (domain.RawEvent, domain.RejectReason) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return domain.RawEvent{}, domain.ReasonInvalidJSONItem
	}

	var fields map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &fields); err != nil {
		return domain.RawEvent{}, domain.ReasonInvalidJSONItem
	}

	eventName, ok := parseEventName(fields["event"])
	if !ok {
		return domain.RawEvent{}, domain.ReasonInvalidEvent
	}

	ts, ok := parseTimestamp(fields["timestamp"])
	if !ok {
		return domain.RawEvent{}, domain.ReasonInvalidTimestamp
	}

	payload, reason := validatePayload(fields["payload"])
	if reason != domain.ReasonNone {
		return domain.RawEvent{}, reason
	}

	return domain.RawEvent{
		Event:      eventName,
		Timestamp:  ts,
		Payload:    payload,
		ReceivedAt: receivedAt,
		RequestID:  requestID,
	}, domain.ReasonNone
}

func parseEventName(raw json.RawMessage) (string, bool) {
	if len(raw) == 0 || !utf8.Valid(raw) {
		return "", false
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		return "", false
	}
	for _, r := range s {
		if r < 0x20 || r == 0x7F {
			return "", false
		}
	}
	cleaned := strings.Trim(s, " ")
	if len(cleaned) == 0 || len(cleaned) > maxEventBytes {
		return "", false
	}
	return cleaned, true
}

func parseTimestamp(raw json.RawMessage) (int64, bool) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return 0, false
	}
	for _, b := range trimmed {
		if b < '0' || b > '9' {
			return 0, false
		}
	}
	ts, err := strconv.ParseInt(string(trimmed), 10, 64)
	if err != nil {
		return 0, false
	}
	if ts < minTimestampMs || ts > maxTimestampMs {
		return 0, false
	}
	return ts, true
}

func validatePayload(raw json.RawMessage) (json.RawMessage, domain.RejectReason) {
	if len(raw) == 0 || !utf8.Valid(raw) {
		return nil, domain.ReasonInvalidPayload
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return nil, domain.ReasonInvalidPayload
	}

	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.UseNumber()

	depth := 0
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, domain.ReasonInvalidPayload
		}
		switch v := tok.(type) {
		case json.Delim:
			switch v {
			case '{', '[':
				depth++
				if depth > maxPayloadDepth {
					return nil, domain.ReasonPayloadTooDeep
				}
			case '}', ']':
				depth--
			}
		case string:
			if strings.IndexByte(v, 0) >= 0 {
				return nil, domain.ReasonNulByteDetected
			}
		}
	}
	if depth != 0 {
		return nil, domain.ReasonInvalidPayload
	}

	return bytes.Clone(trimmed), domain.ReasonNone
}
