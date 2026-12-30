package cache

import (
	"bytes"
	"context"
	"errors"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
)

func TestL1TTLAndLRUEviction(t *testing.T) {
	now := time.Now()
	c := NewL1(10*time.Second, 2, 10)
	c.now = func() time.Time { return now }

	// Oversized single item skipped.
	c.Set("big", Item{Payload: []byte("01234567890"), ETag: `"b"`})
	if entries, _ := c.Stats(); entries != 0 {
		t.Fatalf("oversized item should be skipped, got %d entries", entries)
	}

	c.Set("a", Item{Payload: []byte("1234"), ETag: `"a"`})
	c.Set("b", Item{Payload: []byte("5678"), ETag: `"b"`})
	// Advance 3s and touch "a" so "b" becomes LRU and remaining TTL decays accurately.
	now = now.Add(3 * time.Second)
	if item, rem, ok := c.Get("a"); !ok || string(item.Payload) != "1234" || rem != 7*time.Second {
		t.Fatalf("expected hit for a with 7s remaining, got ok=%v payload=%q rem=%v", ok, string(item.Payload), rem)
	}
	// Adding "c" evicts "b" due to maxEntries=2 and maxBytes=10.
	c.Set("c", Item{Payload: []byte("9012"), ETag: `"c"`})
	if _, _, ok := c.Get("b"); ok {
		t.Fatalf("expected b evicted")
	}
	if _, rem, ok := c.Get("a"); !ok || rem != 7*time.Second {
		t.Fatalf("expected a retained with 7s remaining, got ok=%v rem=%v", ok, rem)
	}

	// Exact TTL boundary expires.
	now = now.Add(7 * time.Second)
	if _, rem, ok := c.Get("a"); ok || rem != 0 {
		t.Fatalf("expected a expired at boundary, got ok=%v rem=%v", ok, rem)
	}
}

func TestRedisL2EnvelopeIntegritySizeGateAndCircuitBreaker(t *testing.T) {
	mr := miniredis.RunT(t)
	now := time.Now()

	l2, err := NewRedisL2(RedisOptions{
		URL:              "redis://" + mr.Addr(),
		KeyPrefix:        "gw:",
		Timeout:          500 * time.Millisecond,
		MaxPayloadBytes:  64,
		MaxConcurrency:   1,
		FailureThreshold: 2,
		Cooldown:         30 * time.Second,
		Now:              func() time.Time { return now },
	})
	if err != nil {
		t.Fatalf("NewRedisL2: %v", err)
	}
	defer func() { _ = l2.Close() }()

	ctx := context.Background()
	if err := l2.Ping(ctx); err != nil {
		t.Fatalf("Ping failed: %v", err)
	}

	// Miss.
	if _, ok, err := l2.Get(ctx, "k1"); err != nil || ok {
		t.Fatalf("expected miss, got ok=%v err=%v", ok, err)
	}

	// Round-trip.
	payload := []byte(`{"hello":"world"}`)
	if err := l2.Set(ctx, "k1", payload, 45*time.Second); err != nil {
		t.Fatalf("Set failed: %v", err)
	}
	got, ok, err := l2.Get(ctx, "k1")
	if err != nil || !ok || !bytes.Equal(got, payload) {
		t.Fatalf("Get mismatch: ok=%v err=%v got=%q", ok, err, got)
	}

	// Corrupt envelope -> miss + deleted.
	fullKey := l2.keyFor("k1")
	_ = mr.Set(fullKey, "BADMAGIC"+string(make([]byte, 40)))
	if _, ok, err := l2.Get(ctx, "k1"); err != nil || ok {
		t.Fatalf("corrupt envelope must miss, got ok=%v err=%v", ok, err)
	}
	if mr.Exists(fullKey) {
		t.Fatalf("corrupt envelope must be deleted")
	}

	// Oversized value blocked by Lua length gate -> miss + deleted.
	_ = mr.Set(fullKey, string(encodeEnvelope(bytes.Repeat([]byte("x"), 128))))
	if _, ok, err := l2.Get(ctx, "k1"); err != nil || ok {
		t.Fatalf("oversized L2 value must miss, got ok=%v err=%v", ok, err)
	}
	if mr.Exists(fullKey) {
		t.Fatalf("oversized L2 value must be deleted")
	}

	// Circuit breaker opens after threshold failures, half-opens after cooldown, closes on success.
	mr.Close()
	if _, _, err := l2.Get(ctx, "k1"); err == nil {
		t.Fatal("expected error against closed redis")
	}
	if _, _, err := l2.Get(ctx, "k1"); err == nil {
		t.Fatal("expected second error against closed redis")
	}
	if _, _, err := l2.Get(ctx, "k1"); !errors.Is(err, ErrCircuitOpen) {
		t.Fatalf("expected ErrCircuitOpen, got %v", err)
	}

	// Advance past cooldown -> half-open probe fails -> re-opens.
	now = now.Add(31 * time.Second)
	if _, _, err := l2.Get(ctx, "k1"); errors.Is(err, ErrCircuitOpen) || err == nil {
		t.Fatalf("expected real probe attempt error, got %v", err)
	}
	if _, _, err := l2.Get(ctx, "k1"); !errors.Is(err, ErrCircuitOpen) {
		t.Fatalf("expected breaker re-opened after failed probe, got %v", err)
	}

	// Half-open + ErrL2Busy must NOT deadlock the breaker permanently.
	mr2 := miniredis.RunT(t)
	now2 := time.Now()
	l2b, err := NewRedisL2(RedisOptions{
		URL:              "redis://" + mr2.Addr(),
		KeyPrefix:        "gw:",
		Timeout:          500 * time.Millisecond,
		MaxPayloadBytes:  64,
		MaxConcurrency:   1,
		FailureThreshold: 1,
		Cooldown:         10 * time.Second,
		Now:              func() time.Time { return now2 },
	})
	if err != nil {
		t.Fatalf("NewRedisL2 second: %v", err)
	}
	defer func() { _ = l2b.Close() }()

	// Caller-canceled context must NOT open the circuit breaker.
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	_, _, _ = l2b.Get(canceledCtx, "k2")
	if err := l2b.Set(ctx, "k2", payload, 30*time.Second); err != nil {
		t.Fatalf("canceled caller context must not open breaker: %v", err)
	}

	// Force breaker open via a real failure.
	addr2 := mr2.Addr()
	mr2.Close()
	if _, _, err := l2b.Get(ctx, "k2"); err == nil {
		t.Fatal("expected failure on closed redis")
	}
	if _, _, err := l2b.Get(ctx, "k2"); !errors.Is(err, ErrCircuitOpen) {
		t.Fatalf("expected breaker open, got %v", err)
	}

	// Advance past cooldown while holding the single semaphore slot -> ErrL2Busy must NOT consume probe.
	now2 = now2.Add(11 * time.Second)
	l2b.sem <- struct{}{}
	if _, _, err := l2b.Get(ctx, "k2"); !errors.Is(err, ErrL2Busy) {
		t.Fatalf("expected ErrL2Busy, got %v", err)
	}
	<-l2b.sem

	// Restart miniredis on same port (or verify next attempt is still allowed to probe).
	if err := mr2.Restart(); err != nil {
		t.Fatalf("restart miniredis failed (addr=%s): %v", addr2, err)
	}
	if got, ok, err := l2b.Get(ctx, "k2"); err != nil || !ok || !bytes.Equal(got, payload) {
		t.Fatalf("half-open probe after ErrL2Busy should execute and close breaker, got ok=%v err=%v got=%q", ok, err, got)
	}
	// Subsequent call must succeed normally (breaker is closed).
	if err := l2b.Set(ctx, "k2", payload, 30*time.Second); err != nil {
		t.Fatalf("breaker should remain closed after successful probe: %v", err)
	}
}
