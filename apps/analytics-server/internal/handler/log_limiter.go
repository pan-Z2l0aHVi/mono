package handler

import (
	"sync"
	"time"
)

type logWindow struct {
	windowStart time.Time
	emitted     int
	suppressed  int
}

type logRateLimiter struct {
	mu      sync.Mutex
	maxRate int
	window  time.Duration
	buckets map[string]*logWindow
}

func newLogRateLimiter(maxRate int, window time.Duration) *logRateLimiter {
	return &logRateLimiter{
		maxRate: maxRate,
		window:  window,
		buckets: make(map[string]*logWindow),
	}
}

func (l *logRateLimiter) Allow(category string, now time.Time) (bool, int) {
	l.mu.Lock()
	defer l.mu.Unlock()

	bucket, ok := l.buckets[category]
	if !ok {
		l.buckets[category] = &logWindow{windowStart: now, emitted: 1}
		return true, 0
	}

	if now.Sub(bucket.windowStart) >= l.window {
		suppressed := bucket.suppressed
		bucket.windowStart = now
		bucket.emitted = 1
		bucket.suppressed = 0
		return true, suppressed
	}

	if bucket.emitted < l.maxRate {
		bucket.emitted++
		return true, 0
	}

	bucket.suppressed++
	return false, 0
}
