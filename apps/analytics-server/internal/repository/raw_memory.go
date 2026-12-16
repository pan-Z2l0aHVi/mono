package repository

import (
	"bytes"
	"context"
	"sync"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
)

// MemoryRawStore is a bounded, concurrency-safe ring buffer used as the Phase 1 starter sink.
type MemoryRawStore struct {
	mu          sync.RWMutex
	buf         []domain.RawEvent
	capacity    int
	head        int
	count       int
	overwritten uint64
	closed      bool
}

func NewMemoryRawStore(capacity int) *MemoryRawStore {
	if capacity <= 0 {
		panic("repository.NewMemoryRawStore: capacity must be positive")
	}
	return &MemoryRawStore{
		buf:      make([]domain.RawEvent, capacity),
		capacity: capacity,
	}
}

func (s *MemoryRawStore) AppendBatch(ctx context.Context, events []domain.RawEvent) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return domain.ErrStoreClosed
	}
	if len(events) == 0 {
		return nil
	}

	toWrite := events
	if len(toWrite) > s.capacity {
		skipped := len(toWrite) - s.capacity
		if skipped > 0 {
			s.overwritten += uint64(skipped)
		}
		toWrite = toWrite[skipped:]
	}

	for _, event := range toWrite {
		copied := event
		copied.Payload = bytes.Clone(event.Payload)
		if s.count < s.capacity {
			idx := (s.head + s.count) % s.capacity
			s.buf[idx] = copied
			s.count++
		} else {
			s.buf[s.head] = copied
			s.head = (s.head + 1) % s.capacity
			s.overwritten++
		}
	}
	return nil
}

func (s *MemoryRawStore) Ping(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed {
		return domain.ErrStoreClosed
	}
	return nil
}

func (s *MemoryRawStore) Close(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	return ctx.Err()
}

// Snapshot returns a deep copy of buffered events in insertion order and total overwritten count.
func (s *MemoryRawStore) Snapshot() ([]domain.RawEvent, uint64) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	out := make([]domain.RawEvent, s.count)
	for i := range s.count {
		event := s.buf[(s.head+i)%s.capacity]
		event.Payload = bytes.Clone(event.Payload)
		out[i] = event
	}
	return out, s.overwritten
}
