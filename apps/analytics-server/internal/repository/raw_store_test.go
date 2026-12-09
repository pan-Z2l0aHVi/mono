package repository

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
)

func runRawEventStoreContract(t *testing.T, newStore func(t *testing.T) RawEventStore) {
	t.Helper()

	t.Run("ping and append batch and close", func(t *testing.T) {
		store := newStore(t)
		ctx := context.Background()

		if err := store.Ping(ctx); err != nil {
			t.Fatalf("Ping() unexpected error: %v", err)
		}

		if err := store.AppendBatch(ctx, nil); err != nil {
			t.Fatalf("empty AppendBatch() unexpected error: %v", err)
		}

		now := time.Now().UTC().Truncate(time.Millisecond)
		batch := []domain.RawEvent{
			{
				Event:      "page_view",
				Timestamp:  now.UnixMilli(),
				Payload:    json.RawMessage(`{"z":1,"a":1.0000000000000001}`),
				ReceivedAt: now,
				RequestID:  "req-contract-1",
			},
			{
				Event:      "click",
				Timestamp:  now.UnixMilli() + 5,
				Payload:    json.RawMessage(`{"app":"web-app","btn":"submit"}`),
				ReceivedAt: now,
				RequestID:  "req-contract-1",
			},
		}
		if err := store.AppendBatch(ctx, batch); err != nil {
			t.Fatalf("AppendBatch() unexpected error: %v", err)
		}

		if err := store.Close(ctx); err != nil {
			t.Fatalf("Close() unexpected error: %v", err)
		}
		if err := store.Close(ctx); err != nil {
			t.Fatalf("second Close() unexpected error: %v", err)
		}
		if err := store.Ping(ctx); !errors.Is(err, domain.ErrStoreClosed) {
			t.Fatalf("Ping() after Close = %v, want ErrStoreClosed", err)
		}
		if err := store.AppendBatch(ctx, batch); !errors.Is(err, domain.ErrStoreClosed) {
			t.Fatalf("AppendBatch() after Close = %v, want ErrStoreClosed", err)
		}
		if err := store.AppendBatch(ctx, nil); !errors.Is(err, domain.ErrStoreClosed) {
			t.Fatalf("empty AppendBatch() after Close = %v, want ErrStoreClosed", err)
		}
	})
}

func TestMemoryRawStoreContract(t *testing.T) {
	runRawEventStoreContract(t, func(t *testing.T) RawEventStore {
		t.Helper()
		return NewMemoryRawStore(16)
	})
}
