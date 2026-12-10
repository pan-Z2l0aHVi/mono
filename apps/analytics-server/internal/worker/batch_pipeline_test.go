package worker

import (
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
)

func TestCleanAndPreDedupeKeepsLowestRawIDAndSeparatesDeadLetters(t *testing.T) {
	cln := cleaner.New(cleaner.Config{
		ClockSkewFutureMax: 5 * time.Minute,
		ClockSkewPastMax:   30 * 24 * time.Hour,
	})
	now := time.Date(2026, 12, 10, 10, 30, 0, 0, time.UTC)

	rows := []cleaner.RawRow{
		{ID: 30, Event: "pv", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"b":2,"a":1,"app":"web"}`), ReceivedAt: now},
		{ID: 10, Event: "pv", ClientTSMs: now.UnixMilli(), Payload: []byte(`{"a":1,"b":2,"app":"web"}`), ReceivedAt: now},
		{ID: 20, Event: "bad", ClientTSMs: -1, Payload: []byte(`{}`), ReceivedAt: now},
	}

	cleaned, deadLetters := cleanAndPreDedupe(cln, rows)
	if len(cleaned) != 1 {
		t.Fatalf("len(cleaned) = %d, want 1", len(cleaned))
	}
	if cleaned[0].RawID != 10 {
		t.Fatalf("cleaned[0].RawID = %d, want 10 (lowest raw_id)", cleaned[0].RawID)
	}
	if len(deadLetters) != 1 || deadLetters[0].RawID != 20 {
		t.Fatalf("unexpected deadLetters: %+v", deadLetters)
	}

	succeeded := collectSucceededRawIDs(rows, deadLetters)
	if len(succeeded) != 2 || succeeded[0] != 30 || succeeded[1] != 10 {
		t.Fatalf("collectSucceededRawIDs = %v, want [30 10]", succeeded)
	}
}

func TestAggregateRollupsSortsDeterministicallyByPrimaryKey(t *testing.T) {
	t1 := time.Date(2026, 12, 10, 14, 15, 0, 0, time.UTC).UnixMilli()
	t2 := time.Date(2026, 12, 10, 14, 45, 0, 0, time.UTC).UnixMilli()
	t3 := time.Date(2026, 12, 10, 13, 5, 0, 0, time.UTC).UnixMilli()

	hourly, daily := aggregateRollups([]rollupInput{
		{ClientTSMs: t1, App: "web", Event: "pv"},
		{ClientTSMs: t2, App: "web", Event: "pv"},
		{ClientTSMs: t3, App: "app", Event: "click"},
	})

	if len(hourly) != 2 {
		t.Fatalf("len(hourly) = %d, want 2", len(hourly))
	}
	if hourly[0].App != "app" || hourly[0].Count != 1 || !hourly[0].Bucket.Equal(cleaner.UTCHour(t3)) {
		t.Fatalf("unexpected hourly[0]: %+v", hourly[0])
	}
	if hourly[1].App != "web" || hourly[1].Count != 2 || !hourly[1].Bucket.Equal(cleaner.UTCHour(t1)) {
		t.Fatalf("unexpected hourly[1]: %+v", hourly[1])
	}

	if len(daily) != 2 {
		t.Fatalf("len(daily) = %d, want 2", len(daily))
	}
	if daily[0].App != "app" || daily[0].Count != 1 || daily[1].App != "web" || daily[1].Count != 2 {
		t.Fatalf("unexpected daily: %+v", daily)
	}
}
