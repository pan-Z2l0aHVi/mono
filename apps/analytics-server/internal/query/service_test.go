package query

import (
	"context"
	"errors"
	"testing"
	"time"
)

type stubExecutor struct {
	lastRollupFilter RollupFilter
	lastEventFilter  EventFilter
	rollupPage       RollupPage
	eventPage        EventPage
	err              error
}

func (s *stubExecutor) FetchRollups(_ context.Context, filter RollupFilter) (RollupPage, error) {
	s.lastRollupFilter = filter
	if s.err != nil {
		return RollupPage{}, s.err
	}
	return s.rollupPage, nil
}

func (s *stubExecutor) FetchEvents(_ context.Context, filter EventFilter) (EventPage, error) {
	s.lastEventFilter = filter
	if s.err != nil {
		return EventPage{}, s.err
	}
	return s.eventPage, nil
}

func strPtr(v string) *string { return &v }

func TestCursorEncodeDecode(t *testing.T) {
	t.Parallel()

	rc := rollupCursor{
		Bucket: time.Date(2026, 12, 9, 14, 0, 0, 0, time.FixedZone("JST", 9*3600)),
		App:    "web",
		Event:  "page_view",
	}
	enc, err := encodeRollupCursor(rc)
	if err != nil {
		t.Fatalf("encodeRollupCursor: %v", err)
	}
	dec, err := decodeRollupCursor(enc, Granularity1h)
	if err != nil {
		t.Fatalf("decodeRollupCursor(1h): %v", err)
	}
	if !dec.Bucket.Equal(rc.Bucket.UTC()) || dec.App != "web" || dec.Event != "page_view" {
		t.Fatalf("decoded rollup cursor = %+v", dec)
	}
	if _, err := decodeRollupCursor(enc, Granularity1d); !errors.Is(err, errInvalidCursor) {
		t.Fatalf("expected errInvalidCursor for non-midnight 1d cursor, got %v", err)
	}

	ec := eventCursor{ClientTSMs: 1765274758000, CanonicalHash: "v1:abc"}
	encE, err := encodeEventCursor(ec)
	if err != nil {
		t.Fatalf("encodeEventCursor: %v", err)
	}
	decE, err := decodeEventCursor(encE)
	if err != nil {
		t.Fatalf("decodeEventCursor: %v", err)
	}
	if decE.ClientTSMs != ec.ClientTSMs || decE.CanonicalHash != ec.CanonicalHash {
		t.Fatalf("decoded event cursor = %+v", decE)
	}
}

func TestCeilUnixMilliAndScanWindow(t *testing.T) {
	t.Parallel()

	exact := time.Date(2026, 12, 1, 0, 0, 0, 500_000_000, time.UTC)
	if got, want := ceilUnixMilli(exact), exact.UnixMilli(); got != want {
		t.Fatalf("exact ms: got %d, want %d", got, want)
	}

	subLow := time.Date(2026, 12, 1, 0, 0, 0, 500_000_001, time.UTC)
	if got, want := ceilUnixMilli(subLow), exact.UnixMilli()+1; got != want {
		t.Fatalf("sub-ms +1ns: got %d, want %d", got, want)
	}

	subHigh := time.Date(2026, 12, 1, 0, 0, 0, 500_999_999, time.UTC)
	if got, want := ceilUnixMilli(subHigh), exact.UnixMilli()+1; got != want {
		t.Fatalf("sub-ms +999999ns: got %d, want %d", got, want)
	}

	from := time.Date(2026, 12, 8, 22, 0, 0, 0, time.UTC)
	to := time.Date(2026, 12, 9, 1, 0, 0, 0, time.UTC)
	win := computeEventScanWindow(from, to, nil)
	if win.empty {
		t.Fatal("expected non-empty scan window")
	}
	if win.fromDay.Format("2006-01-02") != "2026-12-08" || win.toDay.Format("2006-01-02") != "2026-12-09" {
		t.Fatalf("unexpected scan days: from=%s to=%s", win.fromDay, win.toDay)
	}

	emptyWin := computeEventScanWindow(from, to, &eventCursor{ClientTSMs: from.UnixMilli() - 1, CanonicalHash: "v1:a"})
	if !emptyWin.empty {
		t.Fatalf("expected empty scan window when cursor precedes fromMs: %+v", emptyWin)
	}
}

func TestQueryRollupsValidationAndFilters(t *testing.T) {
	t.Parallel()

	exec := &stubExecutor{}
	svc := NewService(exec)
	ctx := context.Background()

	c1h, err := encodeRollupCursor(rollupCursor{
		Bucket: time.Date(2026, 12, 1, 5, 0, 0, 0, time.UTC),
		App:    "web",
		Event:  "pv",
	})
	if err != nil {
		t.Fatalf("encodeRollupCursor: %v", err)
	}

	badCases := []struct {
		name string
		req  RollupRequest
	}{
		{name: "missing granularity", req: RollupRequest{}},
		{name: "bad granularity", req: RollupRequest{Granularity: "5m", From: "2026-12-01", To: "2026-12-02"}},
		{name: "from equals to", req: RollupRequest{Granularity: "1d", From: "2026-12-02", To: "2026-12-02"}},
		{name: "from after to", req: RollupRequest{Granularity: "1d", From: "2026-12-03", To: "2026-12-02"}},
		{name: "1d span > 366d", req: RollupRequest{Granularity: "1d", From: "2025-01-01", To: "2026-01-03"}},
		{name: "1h non-hour", req: RollupRequest{Granularity: "1h", From: "2026-12-01T00:30:00Z", To: "2026-12-01T02:00:00Z"}},
		{name: "1h span > 31d", req: RollupRequest{Granularity: "1h", From: "2026-11-01T00:00:00Z", To: "2026-12-03T00:00:00Z"}},
		{name: "limit zero", req: RollupRequest{Granularity: "1d", From: "2026-12-01", To: "2026-12-02", Limit: strPtr("0")}},
		{name: "limit > 2000", req: RollupRequest{Granularity: "1d", From: "2026-12-01", To: "2026-12-02", Limit: strPtr("2001")}},
		{name: "empty cursor", req: RollupRequest{Granularity: "1d", From: "2026-12-01", To: "2026-12-02", Cursor: strPtr("")}},
		{name: "invalid base64 cursor", req: RollupRequest{Granularity: "1d", From: "2026-12-01", To: "2026-12-02", Cursor: strPtr("not-valid-b64")}},
		{name: "mismatched 1h cursor on 1d", req: RollupRequest{Granularity: "1d", From: "2026-12-01", To: "2026-12-02", Cursor: strPtr(c1h)}},
	}

	for _, tc := range badCases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.QueryRollups(ctx, tc.req)
			if !errors.Is(err, ErrInvalidQuery) {
				t.Fatalf("expected ErrInvalidQuery, got %v", err)
			}
		})
	}

	resp, err := svc.QueryRollups(ctx, RollupRequest{
		Granularity: "1h",
		From:        "2026-12-01T00:00:00Z",
		To:          "2026-12-01T02:00:00Z",
	})
	if err != nil {
		t.Fatalf("QueryRollups valid 1h: %v", err)
	}
	if resp.Items == nil || resp.From != "2026-12-01T00:00:00Z" || resp.To != "2026-12-01T02:00:00Z" {
		t.Fatalf("unexpected resp: %+v", resp)
	}
	if exec.lastRollupFilter.App != nil || exec.lastRollupFilter.Limit != defaultRollupLimit {
		t.Fatalf("expected nil App and default limit, got app=%v limit=%d", exec.lastRollupFilter.App, exec.lastRollupFilter.Limit)
	}

	_, err = svc.QueryRollups(ctx, RollupRequest{
		Granularity: "1d",
		From:        "2026-12-01",
		To:          "2026-12-02",
		App:         strPtr(""),
		Limit:       strPtr("10"),
	})
	if err != nil {
		t.Fatalf("QueryRollups valid 1d empty app: %v", err)
	}
	if exec.lastRollupFilter.App == nil || *exec.lastRollupFilter.App != "" || exec.lastRollupFilter.Limit != 10 {
		t.Fatalf("expected empty App pointer and limit 10, got app=%v limit=%d", exec.lastRollupFilter.App, exec.lastRollupFilter.Limit)
	}
}

func TestQueryEventsValidationAndFilters(t *testing.T) {
	t.Parallel()

	exec := &stubExecutor{}
	svc := NewService(exec)
	ctx := context.Background()

	badCases := []struct {
		name string
		req  EventRequest
	}{
		{name: "missing bounds", req: EventRequest{}},
		{name: "missing to", req: EventRequest{From: "2026-12-01T00:00:00Z"}},
		{name: "from after to", req: EventRequest{From: "2026-12-02T00:00:00Z", To: "2026-12-01T00:00:00Z"}},
		{name: "span > 7d", req: EventRequest{From: "2026-12-01T00:00:00Z", To: "2026-12-09T00:00:00Z"}},
		{name: "invalid clock_skewed", req: EventRequest{From: "2026-12-01T00:00:00Z", To: "2026-12-02T00:00:00Z", ClockSkewed: strPtr("yes")}},
		{name: "limit > 200", req: EventRequest{From: "2026-12-01T00:00:00Z", To: "2026-12-02T00:00:00Z", Limit: strPtr("201")}},
		{name: "empty cursor", req: EventRequest{From: "2026-12-01T00:00:00Z", To: "2026-12-02T00:00:00Z", Cursor: strPtr("")}},
		{name: "invalid cursor", req: EventRequest{From: "2026-12-01T00:00:00Z", To: "2026-12-02T00:00:00Z", Cursor: strPtr("invalid")}},
	}

	for _, tc := range badCases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.QueryEvents(ctx, tc.req)
			if !errors.Is(err, ErrInvalidQuery) {
				t.Fatalf("expected ErrInvalidQuery, got %v", err)
			}
		})
	}

	resp, err := svc.QueryEvents(ctx, EventRequest{
		From:        "2026-12-01T00:00:00Z",
		To:          "2026-12-02T00:00:00Z",
		App:         strPtr(""),
		ClockSkewed: strPtr("true"),
	})
	if err != nil {
		t.Fatalf("QueryEvents valid: %v", err)
	}
	if resp.Items == nil {
		t.Fatal("expected non-nil empty Items slice")
	}
	if exec.lastEventFilter.App == nil || *exec.lastEventFilter.App != "" {
		t.Fatalf("expected empty App pointer, got %v", exec.lastEventFilter.App)
	}
	if exec.lastEventFilter.ClockSkewed == nil || !*exec.lastEventFilter.ClockSkewed {
		t.Fatalf("expected ClockSkewed=true, got %v", exec.lastEventFilter.ClockSkewed)
	}
	if exec.lastEventFilter.Limit != defaultEventLimit {
		t.Fatalf("expected default limit %d, got %d", defaultEventLimit, exec.lastEventFilter.Limit)
	}
}
