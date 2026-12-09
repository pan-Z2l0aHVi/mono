package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
)

func TestMemoryRawStoreBoundedOverwriteAndDeepCopy(t *testing.T) {
	store := NewMemoryRawStore(3)
	now := time.Now().UTC().Truncate(time.Millisecond)

	batch := make([]domain.RawEvent, 5)
	for i := range 5 {
		batch[i] = domain.RawEvent{
			Event:      fmt.Sprintf("ev_%d", i),
			Timestamp:  1765274758000 + int64(i),
			Payload:    json.RawMessage(fmt.Sprintf(`{"i":%d}`, i)),
			ReceivedAt: now,
			RequestID:  "req-1",
		}
	}

	if err := store.AppendBatch(context.Background(), batch); err != nil {
		t.Fatalf("AppendBatch failed: %v", err)
	}

	// Mutate original payload slice to verify isolation.
	batch[4].Payload[0] = 'X'

	snap, overwritten := store.Snapshot()
	if overwritten != 2 {
		t.Fatalf("overwritten = %d, want 2", overwritten)
	}
	if len(snap) != 3 {
		t.Fatalf("len(snap) = %d, want 3", len(snap))
	}
	if snap[0].Event != "ev_2" || snap[1].Event != "ev_3" || snap[2].Event != "ev_4" {
		t.Fatalf("unexpected events order: %+v", snap)
	}
	if string(snap[2].Payload) != `{"i":4}` {
		t.Fatalf("payload mutated through input slice: %s", snap[2].Payload)
	}

	// Mutate snapshot and verify internal buffer is unaffected.
	snap[0].Payload[0] = 'Z'
	snap2, _ := store.Snapshot()
	if string(snap2[0].Payload) != `{"i":2}` {
		t.Fatalf("payload mutated through snapshot: %s", snap2[0].Payload)
	}
}

func TestMemoryRawStoreConcurrentRace(t *testing.T) {
	store := NewMemoryRawStore(64)
	var wg sync.WaitGroup
	for g := range 8 {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for i := range 50 {
				_ = store.AppendBatch(context.Background(), []domain.RawEvent{{
					Event:      "click",
					Timestamp:  1765274758000,
					Payload:    json.RawMessage(fmt.Sprintf(`{"g":%d,"i":%d}`, id, i)),
					ReceivedAt: time.Now().UTC(),
				}})
				_, _ = store.Snapshot()
			}
		}(g)
	}
	wg.Wait()

	snap, overwritten := store.Snapshot()
	if len(snap) != 64 || overwritten != uint64(8*50-64) {
		t.Fatalf("len=%d overwritten=%d, want 64 / %d", len(snap), overwritten, 8*50-64)
	}
}

func TestMemoryRawStoreRejectsAfterClose(t *testing.T) {
	store := NewMemoryRawStore(10)
	if err := store.Ping(context.Background()); err != nil {
		t.Fatalf("Ping before Close failed: %v", err)
	}
	if err := store.Close(context.Background()); err != nil {
		t.Fatalf("Close failed: %v", err)
	}
	if err := store.Ping(context.Background()); !errors.Is(err, domain.ErrStoreClosed) {
		t.Fatalf("Ping after Close = %v, want ErrStoreClosed", err)
	}
	err := store.AppendBatch(context.Background(), []domain.RawEvent{{Event: "pv", Timestamp: 1765274758000, Payload: json.RawMessage(`{}`)}})
	if !errors.Is(err, domain.ErrStoreClosed) {
		t.Fatalf("AppendBatch after Close = %v, want ErrStoreClosed", err)
	}
	if err := store.AppendBatch(context.Background(), nil); !errors.Is(err, domain.ErrStoreClosed) {
		t.Fatalf("empty AppendBatch after Close = %v, want ErrStoreClosed", err)
	}
}
