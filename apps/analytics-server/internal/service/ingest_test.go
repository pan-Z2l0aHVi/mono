package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
)

type spyStore struct {
	appendCalls int
	appendErr   error
	lastCtxErr  error
	events      []domain.RawEvent
}

func (s *spyStore) AppendBatch(ctx context.Context, events []domain.RawEvent) error {
	s.appendCalls++
	s.lastCtxErr = ctx.Err()
	if s.appendErr != nil {
		return s.appendErr
	}
	s.events = append(s.events, events...)
	return nil
}

func (s *spyStore) Ping(context.Context) error  { return nil }
func (s *spyStore) Close(context.Context) error { return nil }

func TestIngestSingleAndBatchPartialAccept(t *testing.T) {
	store := repository.NewMemoryRawStore(100)
	svc := NewIngestService(store, 10, 2*time.Second)

	// Single event with leading/trailing ASCII spaces in event name and literal \\u0000 in payload.
	single := `{"event":" page_view ","timestamp":1765274758000,"payload":{"app":"interweave","msg":"\\u0000"}}`
	res, err := svc.Ingest(context.Background(), []byte(single), "req-1")
	if err != nil {
		t.Fatalf("single Ingest failed: %v", err)
	}
	if res.Accepted != 1 || res.Rejected != 0 {
		t.Fatalf("unexpected single result: %+v", res)
	}

	// Mixed batch: 1 valid + multiple invalid field types and constraints.
	batch := `[
		{"event":"click","timestamp":1765274758001,"payload":{"btn":"save"}},
		123,
		{"event":"bad\nctrl","timestamp":1765274758002,"payload":{}},
		{"event":"bad_ts_float","timestamp":1765274758002.5,"payload":{}},
		{"event":"bad_ts_sci","timestamp":1e12,"payload":{}},
		{"event":"bad_ts_range","timestamp":1700000000,"payload":{}},
		{"event":"bad_payload_null","timestamp":1765274758003,"payload":null},
		{"event":"bad_payload_arr","timestamp":1765274758004,"payload":[1,2]},
		{"event":"bad_nul","timestamp":1765274758005,"payload":{"a":"\u0000"}}
	]`
	res, err = svc.Ingest(context.Background(), []byte(batch), "req-2")
	if err != nil {
		t.Fatalf("batch Ingest failed: %v", err)
	}
	if res.Accepted != 1 || res.Rejected != 8 {
		t.Fatalf("unexpected batch result: %+v", res)
	}
	if res.RejectedReasons[domain.ReasonInvalidJSONItem] != 1 ||
		res.RejectedReasons[domain.ReasonInvalidEvent] != 1 ||
		res.RejectedReasons[domain.ReasonInvalidTimestamp] != 3 ||
		res.RejectedReasons[domain.ReasonInvalidPayload] != 2 ||
		res.RejectedReasons[domain.ReasonNulByteDetected] != 1 {
		t.Fatalf("unexpected rejected reasons: %+v", res.RejectedReasons)
	}

	snap, _ := store.Snapshot()
	if len(snap) != 2 || snap[0].Event != "page_view" || snap[1].Event != "click" {
		t.Fatalf("unexpected stored events: %+v", snap)
	}
}

func TestIngestRejectsStructuralViolationsAndSkipsStore(t *testing.T) {
	store := &spyStore{}
	svc := NewIngestService(store, 2, time.Second)

	deepPayload := strings.Repeat(`{"a":`, 33) + `1` + strings.Repeat(`}`, 33)

	cases := []struct {
		name string
		body []byte
	}{
		{name: "UTF-8 BOM", body: append([]byte{0xEF, 0xBB, 0xBF}, []byte(`{"event":"pv","timestamp":1765274758000,"payload":{}}`)...)},
		{name: "trailing bytes", body: []byte(`{"event":"pv","timestamp":1765274758000,"payload":{}} {"extra":1}`)},
		{name: "empty array", body: []byte(`[]`)},
		{name: "exceeds maxBatchSize", body: []byte(`[
			{"event":"a","timestamp":1765274758000,"payload":{}},
			{"event":"b","timestamp":1765274758001,"payload":{}},
			{"event":"c","timestamp":1765274758002,"payload":{}}
		]`)},
		{name: "payload nesting depth > 32", body: []byte(`{"event":"deep","timestamp":1765274758000,"payload":` + deepPayload + `}`)},
		{name: "invalid UTF-8 in payload", body: []byte("{\"event\":\"u\",\"timestamp\":1765274758000,\"payload\":{\"x\":\"\xff\"}}")},
		{name: "event name > 128 bytes", body: []byte(`{"event":"` + strings.Repeat("a", 129) + `","timestamp":1765274758000,"payload":{}}`)},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := svc.Ingest(context.Background(), tc.body, "req-x"); !errors.Is(err, domain.ErrInvalidPayload) {
				t.Fatalf("expected ErrInvalidPayload for %s, got %v", tc.name, err)
			}
		})
	}

	if store.appendCalls != 0 {
		t.Fatalf("expected 0 store.AppendBatch calls when accepted==0, got %d", store.appendCalls)
	}
}

func TestIngestDetachesFromCanceledClientContext(t *testing.T) {
	store := &spyStore{}
	svc := NewIngestService(store, 10, time.Second)

	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()

	body := []byte(`{"event":"page_unload","timestamp":1765274758000,"payload":{"app":"interweave"}}`)
	res, err := svc.Ingest(canceledCtx, body, "req-unload")
	if err != nil {
		t.Fatalf("Ingest should succeed despite canceled client ctx, got %v", err)
	}
	if res.Accepted != 1 || store.appendCalls != 1 || store.lastCtxErr != nil {
		t.Fatalf("unexpected result/store state: res=%+v calls=%d ctxErr=%v", res, store.appendCalls, store.lastCtxErr)
	}
}

func TestIngestMapsStoreError(t *testing.T) {
	store := &spyStore{appendErr: errors.New("disk full")}
	svc := NewIngestService(store, 10, time.Second)

	body := []byte(`{"event":"pv","timestamp":1765274758000,"payload":{}}`)
	_, err := svc.Ingest(context.Background(), body, "req-err")
	if !errors.Is(err, domain.ErrStoreUnavailable) {
		t.Fatalf("expected ErrStoreUnavailable, got %v", err)
	}
}
