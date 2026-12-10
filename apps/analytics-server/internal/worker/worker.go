// cspell:ignore pgcoord
package worker

import (
	"context"
	"fmt"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/pgcoord"
)

const (
	ConsumerName = "clean_worker"

	RoleStandby = "standby"
	RoleLeader  = "leader"

	defaultPartitionEnsureInterval = time.Hour
	initialBackoff                 = 200 * time.Millisecond
	maxBackoff                     = 5 * time.Second
	receivedAtLookbackWindow       = 24 * time.Hour
)

type Config struct {
	PollInterval             time.Duration
	BatchSize                int
	PartitionLookbackMonths  int
	PartitionLookaheadMonths int
	PartitionEnsureInterval  time.Duration
}

type CleanWorker struct {
	pool     *pgxpool.Pool
	pipeline *batchPipeline
	cfg      Config
	logger   *slog.Logger
	now      func() time.Time

	role    atomic.Value // string: RoleStandby | RoleLeader
	healthy atomic.Bool
}

func NewCleanWorker(pool *pgxpool.Pool, cln *cleaner.Cleaner, cfg Config, logger *slog.Logger) *CleanWorker {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 500 * time.Millisecond
	}
	if cfg.BatchSize <= 0 {
		cfg.BatchSize = 1000
	}
	if cfg.PartitionEnsureInterval <= 0 {
		cfg.PartitionEnsureInterval = defaultPartitionEnsureInterval
	}
	w := &CleanWorker{
		pool:     pool,
		pipeline: newBatchPipeline(cln),
		cfg:      cfg,
		logger:   logger,
		now:      time.Now,
	}
	w.role.Store(RoleStandby)
	return w
}

func (w *CleanWorker) Role() string {
	if r, ok := w.role.Load().(string); ok {
		return r
	}
	return RoleStandby
}

func (w *CleanWorker) Healthy() bool {
	return w.healthy.Load()
}

// Run executes the leader election and batch cleaning loop until ctx is canceled.
// The leader holds a pgcoord.LeaderLease on a single persistent session and runs
// all batch transactions and periodic EnsurePartitions directly on that lease.
func (w *CleanWorker) Run(ctx context.Context) error {
	defer func() {
		w.role.Store(RoleStandby)
		w.healthy.Store(false)
	}()

	backoff := initialBackoff
	for ctx.Err() == nil {
		lease, acquired, err := pgcoord.TryAcquireLeader(ctx, w.pool, w.logger)
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			w.healthy.Store(false)
			w.logger.Warn("worker failed to acquire leader lease", "error", err)
			if !sleepCtx(ctx, backoff) {
				return nil
			}
			backoff = nextBackoff(backoff)
			continue
		}

		backoff = initialBackoff
		w.healthy.Store(true)

		if !acquired {
			w.role.Store(RoleStandby)
			if !sleepCtx(ctx, w.cfg.PollInterval) {
				return nil
			}
			continue
		}

		w.role.Store(RoleLeader)
		w.logger.Info("clean worker acquired leader lock")
		w.runLeaderLoop(ctx, lease)
		w.role.Store(RoleStandby)
		lease.Release()
	}

	return nil
}

func (w *CleanWorker) runLeaderLoop(ctx context.Context, lease *pgcoord.LeaderLease) {
	var lastPartitionEnsure time.Time
	backoff := initialBackoff

	for ctx.Err() == nil {
		now := w.now().UTC()
		if lastPartitionEnsure.IsZero() || now.Sub(lastPartitionEnsure) >= w.cfg.PartitionEnsureInterval {
			if err := lease.EnsurePartitions(
				ctx,
				now,
				w.cfg.PartitionLookbackMonths,
				w.cfg.PartitionLookaheadMonths,
			); err != nil {
				if ctx.Err() != nil {
					return
				}
				w.logger.Warn("leader periodic EnsurePartitions failed", "error", err)
				if lease.Conn().IsClosed() {
					return
				}
			} else {
				lastPartitionEnsure = now
			}
		}

		processed, err := w.processOneBatch(ctx, lease.Conn())
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			w.logger.Error("clean worker batch failed", "error", err)
			if lease.Conn().IsClosed() {
				w.healthy.Store(false)
				return
			}
			pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			pingErr := lease.Conn().Ping(pingCtx)
			cancel()
			if pingErr != nil {
				w.healthy.Store(false)
				return
			}
			if !sleepCtx(ctx, backoff) {
				return
			}
			backoff = nextBackoff(backoff)
			continue
		}

		backoff = initialBackoff
		if processed < w.cfg.BatchSize {
			if !sleepCtx(ctx, w.cfg.PollInterval) {
				return
			}
		}
	}
}

func (w *CleanWorker) processOneBatch(ctx context.Context, conn *pgx.Conn) (int, error) {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin clean batch tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var lastTxID string
	var lastRawID int64
	var lastReceivedAt time.Time
	err = tx.QueryRow(ctx, `
		SELECT last_txid::text, last_raw_id, last_received_at
		FROM worker_checkpoints
		WHERE consumer_name = $1
		FOR UPDATE
	`, ConsumerName).Scan(&lastTxID, &lastRawID, &lastReceivedAt)
	if err != nil {
		return 0, fmt.Errorf("load worker checkpoint: %w", err)
	}

	windowStart := lastReceivedAt.UTC().Add(-receivedAtLookbackWindow)
	rows, err := fetchRawBatch(ctx, tx, windowStart, lastTxID, lastRawID, w.cfg.BatchSize)
	if err != nil {
		return 0, fmt.Errorf("fetch raw_events batch: %w", err)
	}
	if len(rows) == 0 {
		if err := tx.Commit(ctx); err != nil {
			return 0, fmt.Errorf("commit empty clean batch tx: %w", err)
		}
		return 0, nil
	}

	stats, err := w.pipeline.processTx(ctx, tx, rows, false)
	if err != nil {
		return 0, err
	}

	lastRow := rows[len(rows)-1]
	maxReceivedAt := rows[0].ReceivedAt.UTC()
	for _, r := range rows[1:] {
		if r.ReceivedAt.UTC().After(maxReceivedAt) {
			maxReceivedAt = r.ReceivedAt.UTC()
		}
	}

	if _, err := tx.Exec(ctx, `
		UPDATE worker_checkpoints
		SET last_txid = $1::xid8,
		    last_raw_id = $2,
		    last_received_at = GREATEST(last_received_at, $3),
		    updated_at = now()
		WHERE consumer_name = $4
	`, lastRow.TxID, lastRow.ID, maxReceivedAt, ConsumerName); err != nil {
		return 0, fmt.Errorf("update worker checkpoint: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit clean batch tx: %w", err)
	}

	w.logger.Debug(
		"processed clean worker batch",
		"raw_count", stats.Scanned,
		"cleaned_candidates", stats.CandidateCleaned,
		"cleaned_inserted", stats.InsertedCleaned,
		"dead_letters", stats.DeadLetters,
		"last_raw_id", lastRow.ID,
	)
	return len(rows), nil
}

func fetchRawBatch(ctx context.Context, tx pgx.Tx, windowStart time.Time, lastTxID string, lastRawID int64, limit int) ([]cleaner.RawRow, error) {
	pgRows, err := tx.Query(ctx, `
		SELECT id, txid::text, event, client_ts_ms, payload, received_at, request_id
		FROM raw_events
		WHERE received_at >= $1
		  AND (txid, id) > ($2::xid8, $3)
		  AND txid < pg_snapshot_xmin(pg_current_snapshot())
		ORDER BY txid ASC, id ASC
		LIMIT $4
	`, windowStart, lastTxID, lastRawID, limit)
	if err != nil {
		return nil, err
	}
	defer pgRows.Close()

	var result []cleaner.RawRow
	for pgRows.Next() {
		var r cleaner.RawRow
		if err := pgRows.Scan(&r.ID, &r.TxID, &r.Event, &r.ClientTSMs, &r.Payload, &r.ReceivedAt, &r.RequestID); err != nil {
			return nil, err
		}
		result = append(result, r)
	}
	if err := pgRows.Err(); err != nil {
		return nil, err
	}
	return result, nil
}

func nextBackoff(current time.Duration) time.Duration {
	next := current * 2
	if next > maxBackoff {
		return maxBackoff
	}
	return next
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
