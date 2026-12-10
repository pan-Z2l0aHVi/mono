package handler

import (
	"testing"
	"time"
)

func TestLogRateLimiterBurstWindowAndCategories(t *testing.T) {
	limiter := newLogRateLimiter(2, time.Second)
	base := time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)

	// Burst of 2 allowed within first window.
	if ok, suppressed := limiter.Allow("ingest_invalid", base); !ok || suppressed != 0 {
		t.Fatalf("call 1 = (%v, %d), want (true, 0)", ok, suppressed)
	}
	if ok, suppressed := limiter.Allow("ingest_invalid", base.Add(100*time.Millisecond)); !ok || suppressed != 0 {
		t.Fatalf("call 2 = (%v, %d), want (true, 0)", ok, suppressed)
	}

	// Next 3 calls in the same window are suppressed.
	for i := 0; i < 3; i++ {
		if ok, suppressed := limiter.Allow("ingest_invalid", base.Add(200*time.Millisecond)); ok || suppressed != 0 {
			t.Fatalf("suppressed call %d = (%v, %d), want (false, 0)", i+1, ok, suppressed)
		}
	}

	// Different category has an independent budget.
	if ok, suppressed := limiter.Allow("ingest_store_error", base.Add(250*time.Millisecond)); !ok || suppressed != 0 {
		t.Fatalf("other category = (%v, %d), want (true, 0)", ok, suppressed)
	}

	// After the window elapses, the next call is allowed and reports suppressed count.
	if ok, suppressed := limiter.Allow("ingest_invalid", base.Add(time.Second)); !ok || suppressed != 3 {
		t.Fatalf("post-window call = (%v, %d), want (true, 3)", ok, suppressed)
	}

	// Subsequent call in the new window reports 0 suppressed.
	if ok, suppressed := limiter.Allow("ingest_invalid", base.Add(1100*time.Millisecond)); !ok || suppressed != 0 {
		t.Fatalf("second post-window call = (%v, %d), want (true, 0)", ok, suppressed)
	}
}
