package cleaner

import (
	"strings"
	"testing"
	"time"
)

func TestCleanerValidAndDeterministicHash(t *testing.T) {
	c := New(Config{
		ClockSkewFutureMax: 5 * time.Minute,
		ClockSkewPastMax:   24 * time.Hour,
	})
	now := time.Date(2026, 12, 9, 15, 0, 0, 0, time.UTC)

	ev1, dl1 := c.Clean(RawRow{
		ID:         1,
		Event:      "page_view",
		ClientTSMs: now.UnixMilli(),
		Payload:    []byte(`{"b": 2.0, "app": "  interweave  ", "a": 1}`),
		ReceivedAt: now,
	})
	if dl1 != nil {
		t.Fatalf("unexpected dead letter: %+v", dl1)
	}

	ev2, dl2 := c.Clean(RawRow{
		ID:         2,
		Event:      "page_view",
		ClientTSMs: now.UnixMilli(),
		Payload:    []byte(`{"a":1,"app":"  interweave  ","b":2}`),
		ReceivedAt: now.Add(10 * time.Second),
	})
	if dl2 != nil {
		t.Fatalf("unexpected dead letter: %+v", dl2)
	}

	if ev1.CanonicalHash != ev2.CanonicalHash {
		t.Fatalf("expected identical canonical hashes, got %q vs %q", ev1.CanonicalHash, ev2.CanonicalHash)
	}
	if !strings.HasPrefix(ev1.CanonicalHash, "v1:") || len(ev1.CanonicalHash) != 3+64 {
		t.Fatalf("unexpected hash format: %q", ev1.CanonicalHash)
	}
	if ev1.App != "interweave" {
		t.Fatalf("App = %q, want interweave", ev1.App)
	}
	if ev1.ClockSkewed {
		t.Fatal("expected ClockSkewed=false")
	}
	if ev1.EventDay.Format("2006-01-02") != "2026-12-09" {
		t.Fatalf("EventDay = %s, want 2026-12-09", ev1.EventDay.Format("2006-01-02"))
	}
}

func TestCleanerAppNormalization(t *testing.T) {
	cases := []struct {
		name string
		val  any
		want string
	}{
		{name: "missing", val: nil, want: ""},
		{name: "number", val: float64(123), want: ""},
		{name: "blank", val: "   \t\n ", want: ""},
		{name: "control char inside", val: "web\x01app", want: ""},
		{name: "del char inside", val: "web\x7f-app", want: ""},
		{name: "too long", val: strings.Repeat("a", 129), want: ""},
		{name: "exact 128 bytes", val: strings.Repeat("a", 128), want: strings.Repeat("a", 128)},
		{name: "trimmed valid", val: "  browser-kit  ", want: "browser-kit"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := NormalizeApp(tc.val); got != tc.want {
				t.Fatalf("NormalizeApp(%v) = %q, want %q", tc.val, got, tc.want)
			}
		})
	}
}

func TestCleanerAsymmetricClockSkew(t *testing.T) {
	c := New(Config{
		ClockSkewFutureMax: 5 * time.Minute,
		ClockSkewPastMax:   24 * time.Hour,
	})
	received := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)

	futureOK, _ := c.Clean(RawRow{ID: 1, Event: "e", ClientTSMs: received.Add(5 * time.Minute).UnixMilli(), Payload: []byte(`{}`), ReceivedAt: received})
	if futureOK.ClockSkewed {
		t.Fatal("exact future boundary should not be clock_skewed")
	}
	futureSkew, _ := c.Clean(RawRow{ID: 2, Event: "e", ClientTSMs: received.Add(5*time.Minute + time.Millisecond).UnixMilli(), Payload: []byte(`{}`), ReceivedAt: received})
	if !futureSkew.ClockSkewed {
		t.Fatal("beyond future boundary should be clock_skewed")
	}

	pastOK, _ := c.Clean(RawRow{ID: 3, Event: "e", ClientTSMs: received.Add(-24 * time.Hour).UnixMilli(), Payload: []byte(`{}`), ReceivedAt: received})
	if pastOK.ClockSkewed {
		t.Fatal("exact past boundary should not be clock_skewed")
	}
	pastSkew, _ := c.Clean(RawRow{ID: 4, Event: "e", ClientTSMs: received.Add(-24*time.Hour - time.Millisecond).UnixMilli(), Payload: []byte(`{}`), ReceivedAt: received})
	if !pastSkew.ClockSkewed {
		t.Fatal("beyond past boundary should be clock_skewed")
	}
}

func TestCleanerDeadLetters(t *testing.T) {
	c := New(Config{ClockSkewFutureMax: 5 * time.Minute, ClockSkewPastMax: 24 * time.Hour})
	now := time.Now().UTC()

	_, dlNeg := c.Clean(RawRow{ID: 10, Event: "e", ClientTSMs: -1, Payload: []byte(`{}`), ReceivedAt: now})
	if dlNeg == nil || dlNeg.ErrorCode != ErrCodeInvalidTimestampRange {
		t.Fatalf("negative ts dead letter = %+v, want %s", dlNeg, ErrCodeInvalidTimestampRange)
	}

	_, dlHigh := c.Clean(RawRow{ID: 11, Event: "e", ClientTSMs: MaxSafeClientTSMs + 1, Payload: []byte(`{}`), ReceivedAt: now})
	if dlHigh == nil || dlHigh.ErrorCode != ErrCodeInvalidTimestampRange {
		t.Fatalf("high ts dead letter = %+v, want %s", dlHigh, ErrCodeInvalidTimestampRange)
	}

	_, dlBadJSON := c.Clean(RawRow{ID: 12, Event: "e", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"a":1e309}`), ReceivedAt: now})
	if dlBadJSON == nil || dlBadJSON.ErrorCode != ErrCodeInvalidJCSPayload {
		t.Fatalf("overflow json dead letter = %+v, want %s", dlBadJSON, ErrCodeInvalidJCSPayload)
	}

	_, dlNul := c.Clean(RawRow{ID: 13, Event: "e", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"a":"\u0000"}`), ReceivedAt: now})
	if dlNul == nil || dlNul.ErrorCode != ErrCodeInvalidJCSPayload {
		t.Fatalf("NUL json dead letter = %+v, want %s", dlNul, ErrCodeInvalidJCSPayload)
	}

	_, dlNulKey := c.Clean(RawRow{ID: 14, Event: "e", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"a\u0000b":1}`), ReceivedAt: now})
	if dlNulKey == nil || dlNulKey.ErrorCode != ErrCodeInvalidJCSPayload {
		t.Fatalf("NUL key dead letter = %+v, want %s", dlNulKey, ErrCodeInvalidJCSPayload)
	}

	// Literal text `\u0000` (escaped backslash) must NOT be falsely rejected as a NUL byte.
	okEv, dlLiteral := c.Clean(RawRow{ID: 15, Event: "e", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"msg":"literal \\u0000 text"}`), ReceivedAt: now})
	if dlLiteral != nil {
		t.Fatalf("literal escaped \\u0000 should not be dead-lettered: %+v", dlLiteral)
	}
	if string(okEv.Payload) != `{"msg":"literal \\u0000 text"}` {
		t.Fatalf("unexpected payload: %s", string(okEv.Payload))
	}
}

func TestUTCBucketHelpers(t *testing.T) {
	ts := time.Date(2026, 12, 10, 15, 42, 59, 999_000_000, time.UTC).UnixMilli()
	wantDay := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)
	wantHour := time.Date(2026, 12, 10, 15, 0, 0, 0, time.UTC)
	if got := UTCDay(ts); !got.Equal(wantDay) {
		t.Fatalf("UTCDay = %v, want %v", got, wantDay)
	}
	if got := UTCHour(ts); !got.Equal(wantHour) {
		t.Fatalf("UTCHour = %v, want %v", got, wantHour)
	}
}
