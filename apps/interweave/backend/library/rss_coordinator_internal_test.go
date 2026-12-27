package library

import (
	"testing"
	"time"
)

func TestIsFeedDue_RespectsShortBackoffOverPollInterval(t *testing.T) {
	coord := &RSSCoordinator{
		removing:  make(map[string]bool),
		inFlight:  make(map[string]*rssFeedRun),
		nextRetry: make(map[string]time.Time),
	}
	now := time.Now()
	retryAt := now.Add(5 * time.Minute)
	coord.nextRetry["feed-1"] = retryAt

	recentLastPolled := now.UnixMilli()
	if coord.isFeedDue("feed-1", &recentLastPolled, 1800, retryAt.Add(-time.Second)) {
		t.Fatal("feed should not be due before nextRetry")
	}
	if !coord.isFeedDue("feed-1", &recentLastPolled, 1800, retryAt) {
		t.Fatal("feed must be due at nextRetry even when poll_interval_sec (1800s) exceeds backoff (300s)")
	}
}
