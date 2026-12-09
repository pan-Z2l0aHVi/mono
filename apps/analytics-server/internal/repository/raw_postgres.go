// cspell:ignore bytea timestamptz
package repository

import (
	"context"
	"fmt"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
)

const insertRawEventsBatchSQL = `
INSERT INTO raw_events (event, client_ts_ms, payload, received_at, request_id)
SELECT *
FROM UNNEST($1::text[], $2::bigint[], $3::bytea[], $4::timestamptz[], $5::text[])
`

type PgRawStore struct {
	pool   *pgxpool.Pool
	closed atomic.Bool
}

func NewPgRawStore(pool *pgxpool.Pool) *PgRawStore {
	return &PgRawStore{pool: pool}
}

func (s *PgRawStore) AppendBatch(ctx context.Context, events []domain.RawEvent) error {
	if s.closed.Load() {
		return domain.ErrStoreClosed
	}
	if len(events) == 0 {
		return nil
	}

	evNames := make([]string, len(events))
	clientTS := make([]int64, len(events))
	payloads := make([][]byte, len(events))
	receivedAt := make([]time.Time, len(events))
	requestIDs := make([]string, len(events))

	for i, ev := range events {
		evNames[i] = ev.Event
		clientTS[i] = ev.Timestamp
		payloads[i] = []byte(ev.Payload)
		receivedAt[i] = ev.ReceivedAt.UTC()
		requestIDs[i] = ev.RequestID
	}

	if _, err := s.pool.Exec(ctx, insertRawEventsBatchSQL, evNames, clientTS, payloads, receivedAt, requestIDs); err != nil {
		return fmt.Errorf("%w: %w", domain.ErrStoreUnavailable, err)
	}
	return nil
}

func (s *PgRawStore) Ping(ctx context.Context) error {
	if s.closed.Load() {
		return domain.ErrStoreClosed
	}
	if err := s.pool.Ping(ctx); err != nil {
		return fmt.Errorf("%w: %w", domain.ErrStoreUnavailable, err)
	}
	return nil
}

func (s *PgRawStore) Close(_ context.Context) error {
	if s.closed.Swap(true) {
		return nil
	}
	s.pool.Close()
	return nil
}
