// cspell:ignore bytea jsonb timestamptz
package worker

import (
	"context"
	"fmt"
	"log/slog"
	"sort"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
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
	pool    *pgxpool.Pool
	cleaner *cleaner.Cleaner
	cfg     Config
	logger  *slog.Logger
	now     func() time.Time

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
		pool:    pool,
		cleaner: cln,
		cfg:     cfg,
		logger:  logger,
		now:     time.Now,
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
// The leader holds WorkerLeaderLockID on a single persistent *pgxpool.Conn and runs
// all batch transactions and periodic EnsurePartitions directly on that same connection.
func (w *CleanWorker) Run(ctx context.Context) error {
	defer func() {
		w.role.Store(RoleStandby)
		w.healthy.Store(false)
	}()

	backoff := initialBackoff
	for ctx.Err() == nil {
		conn, err := w.pool.Acquire(ctx)
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			w.healthy.Store(false)
			w.logger.Warn("worker failed to acquire db connection", "error", err)
			if !sleepCtx(ctx, backoff) {
				return nil
			}
			backoff = nextBackoff(backoff)
			continue
		}

		var acquired bool
		err = conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, migrations.WorkerLeaderLockID).Scan(&acquired)
		if err != nil {
			destroyConn(conn)
			if ctx.Err() != nil {
				return nil
			}
			w.healthy.Store(false)
			w.logger.Warn("worker failed to try advisory lock", "error", err)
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
			conn.Release()
			if !sleepCtx(ctx, w.cfg.PollInterval) {
				return nil
			}
			continue
		}

		w.role.Store(RoleLeader)
		w.logger.Info("clean worker acquired leader lock")
		w.runLeaderLoop(ctx, conn)
		w.role.Store(RoleStandby)
		releaseLeaderConn(conn, w.logger)
	}

	return nil
}

func (w *CleanWorker) runLeaderLoop(ctx context.Context, conn *pgxpool.Conn) {
	var lastPartitionEnsure time.Time
	backoff := initialBackoff

	for ctx.Err() == nil {
		now := w.now().UTC()
		if lastPartitionEnsure.IsZero() || now.Sub(lastPartitionEnsure) >= w.cfg.PartitionEnsureInterval {
			if err := migrations.EnsurePartitions(
				ctx,
				conn.Conn(),
				now,
				w.cfg.PartitionLookbackMonths,
				w.cfg.PartitionLookaheadMonths,
				true,
				w.logger,
			); err != nil {
				if ctx.Err() != nil {
					return
				}
				w.logger.Warn("leader periodic EnsurePartitions failed", "error", err)
				if conn.Conn().IsClosed() {
					return
				}
			} else {
				lastPartitionEnsure = now
			}
		}

		processed, err := w.processOneBatch(ctx, conn)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			w.logger.Error("clean worker batch failed", "error", err)
			if conn.Conn().IsClosed() {
				w.healthy.Store(false)
				return
			}
			pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			pingErr := conn.Ping(pingCtx)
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

func (w *CleanWorker) processOneBatch(ctx context.Context, conn *pgxpool.Conn) (int, error) {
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

	cleaned, deadLetters := cleanAndPreDedupe(w.cleaner, rows)
	if err := insertCleanedBatch(ctx, tx, cleaned); err != nil {
		return 0, fmt.Errorf("insert cleaned_events: %w", err)
	}
	if err := upsertDeadLettersBatch(ctx, tx, deadLetters); err != nil {
		return 0, fmt.Errorf("upsert dead letters: %w", err)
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
		"raw_count", len(rows),
		"cleaned_candidates", len(cleaned),
		"dead_letters", len(deadLetters),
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

type dedupeKey struct {
	eventDay      string
	canonicalHash string
}

// cleanAndPreDedupe cleans each raw row and deduplicates identical (event_day, canonical_hash)
// entries in memory, deterministically keeping the lowest raw_id.
func cleanAndPreDedupe(cln *cleaner.Cleaner, rows []cleaner.RawRow) ([]cleaner.CleanedEvent, []cleaner.DeadLetter) {
	sorted := make([]cleaner.RawRow, len(rows))
	copy(sorted, rows)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].ID < sorted[j].ID })

	cleaned := make([]cleaner.CleanedEvent, 0, len(sorted))
	deadLetters := make([]cleaner.DeadLetter, 0)
	seen := make(map[dedupeKey]struct{}, len(sorted))

	for _, row := range sorted {
		ev, dl := cln.Clean(row)
		if dl != nil {
			deadLetters = append(deadLetters, *dl)
			continue
		}
		key := dedupeKey{
			eventDay:      ev.EventDay.Format("2006-01-02"),
			canonicalHash: ev.CanonicalHash,
		}
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		cleaned = append(cleaned, ev)
	}
	return cleaned, deadLetters
}

type rollupInput struct {
	ClientTSMs int64
	App        string
	Event      string
}

type rollupKey struct {
	Bucket time.Time
	App    string
	Event  string
}

type rollupRow struct {
	Bucket time.Time
	App    string
	Event  string
	Count  int64
}

func insertCleanedBatch(ctx context.Context, tx pgx.Tx, events []cleaner.CleanedEvent) error {
	if len(events) == 0 {
		return nil
	}

	eventDays := make([]time.Time, len(events))
	hashes := make([]string, len(events))
	rawIDs := make([]int64, len(events))
	evNames := make([]string, len(events))
	apps := make([]string, len(events))
	clientTS := make([]int64, len(events))
	receivedAt := make([]time.Time, len(events))
	clockSkewed := make([]bool, len(events))
	payloads := make([][]byte, len(events))

	for i, ev := range events {
		eventDays[i] = ev.EventDay
		hashes[i] = ev.CanonicalHash
		rawIDs[i] = ev.RawID
		evNames[i] = ev.Event
		apps[i] = ev.App
		clientTS[i] = ev.ClientTSMs
		receivedAt[i] = ev.ReceivedAt
		clockSkewed[i] = ev.ClockSkewed
		payloads[i] = ev.Payload
	}

	pgRows, err := tx.Query(ctx, `
		INSERT INTO cleaned_events (
			event_day, canonical_hash, raw_id, event, app,
			client_ts_ms, received_at, clock_skewed, payload
		)
		SELECT *
		FROM UNNEST(
			$1::date[], $2::text[], $3::bigint[], $4::text[], $5::text[],
			$6::bigint[], $7::timestamptz[], $8::boolean[], $9::jsonb[]
		)
		ON CONFLICT (event_day, canonical_hash) DO NOTHING
		RETURNING client_ts_ms, app, event
	`, eventDays, hashes, rawIDs, evNames, apps, clientTS, receivedAt, clockSkewed, payloads)
	if err != nil {
		return err
	}

	inserted := make([]rollupInput, 0, len(events))
	for pgRows.Next() {
		var r rollupInput
		if err := pgRows.Scan(&r.ClientTSMs, &r.App, &r.Event); err != nil {
			pgRows.Close()
			return err
		}
		inserted = append(inserted, r)
	}
	if err := pgRows.Err(); err != nil {
		pgRows.Close()
		return err
	}
	pgRows.Close()

	return upsertRollupsBatch(ctx, tx, inserted)
}

func upsertRollupsBatch(ctx context.Context, tx pgx.Tx, inserted []rollupInput) error {
	if len(inserted) == 0 {
		return nil
	}

	hourlyMap := make(map[rollupKey]int64, len(inserted))
	dailyMap := make(map[rollupKey]int64, len(inserted))

	for _, r := range inserted {
		ts := time.UnixMilli(r.ClientTSMs).UTC()
		hourBucket := ts.Truncate(time.Hour)
		dayBucket := time.Date(ts.Year(), ts.Month(), ts.Day(), 0, 0, 0, 0, time.UTC)

		hourlyMap[rollupKey{Bucket: hourBucket, App: r.App, Event: r.Event}]++
		dailyMap[rollupKey{Bucket: dayBucket, App: r.App, Event: r.Event}]++
	}

	hourlyRows := sortedRollupRows(hourlyMap)
	hourlyBuckets := make([]time.Time, len(hourlyRows))
	hourlyApps := make([]string, len(hourlyRows))
	hourlyEvents := make([]string, len(hourlyRows))
	hourlyCounts := make([]int64, len(hourlyRows))
	for i, row := range hourlyRows {
		hourlyBuckets[i] = row.Bucket
		hourlyApps[i] = row.App
		hourlyEvents[i] = row.Event
		hourlyCounts[i] = row.Count
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rollups_hourly (bucket_utc, app, event, event_count)
		SELECT *
		FROM UNNEST($1::timestamptz[], $2::text[], $3::text[], $4::bigint[])
		ON CONFLICT (bucket_utc, app, event) DO UPDATE SET
			event_count = rollups_hourly.event_count + EXCLUDED.event_count,
			updated_at  = now()
	`, hourlyBuckets, hourlyApps, hourlyEvents, hourlyCounts); err != nil {
		return fmt.Errorf("upsert rollups_hourly: %w", err)
	}

	dailyRows := sortedRollupRows(dailyMap)
	dailyBuckets := make([]time.Time, len(dailyRows))
	dailyApps := make([]string, len(dailyRows))
	dailyEvents := make([]string, len(dailyRows))
	dailyCounts := make([]int64, len(dailyRows))
	for i, row := range dailyRows {
		dailyBuckets[i] = row.Bucket
		dailyApps[i] = row.App
		dailyEvents[i] = row.Event
		dailyCounts[i] = row.Count
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rollups_daily (bucket_date, app, event, event_count)
		SELECT *
		FROM UNNEST($1::date[], $2::text[], $3::text[], $4::bigint[])
		ON CONFLICT (bucket_date, app, event) DO UPDATE SET
			event_count = rollups_daily.event_count + EXCLUDED.event_count,
			updated_at  = now()
	`, dailyBuckets, dailyApps, dailyEvents, dailyCounts); err != nil {
		return fmt.Errorf("upsert rollups_daily: %w", err)
	}

	return nil
}

func sortedRollupRows(m map[rollupKey]int64) []rollupRow {
	rows := make([]rollupRow, 0, len(m))
	for k, count := range m {
		rows = append(rows, rollupRow{
			Bucket: k.Bucket,
			App:    k.App,
			Event:  k.Event,
			Count:  count,
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		if !rows[i].Bucket.Equal(rows[j].Bucket) {
			return rows[i].Bucket.Before(rows[j].Bucket)
		}
		if rows[i].App != rows[j].App {
			return rows[i].App < rows[j].App
		}
		return rows[i].Event < rows[j].Event
	})
	return rows
}

func upsertDeadLettersBatch(ctx context.Context, tx pgx.Tx, deadLetters []cleaner.DeadLetter) error {
	if len(deadLetters) == 0 {
		return nil
	}

	rawIDs := make([]int64, len(deadLetters))
	receivedAt := make([]time.Time, len(deadLetters))
	codes := make([]string, len(deadLetters))
	details := make([]string, len(deadLetters))
	rawEvents := make([]string, len(deadLetters))
	clientTS := make([]int64, len(deadLetters))
	rawPayloads := make([][]byte, len(deadLetters))

	for i, dl := range deadLetters {
		rawIDs[i] = dl.RawID
		receivedAt[i] = dl.ReceivedAt
		codes[i] = dl.ErrorCode
		details[i] = dl.ErrorDetail
		rawEvents[i] = dl.RawEvent
		clientTS[i] = dl.ClientTSMs
		rawPayloads[i] = dl.RawPayload
	}

	_, err := tx.Exec(ctx, `
		INSERT INTO raw_event_dead_letters (
			raw_id, received_at, error_code, error_detail, raw_event, client_ts_ms, raw_payload
		)
		SELECT *
		FROM UNNEST(
			$1::bigint[], $2::timestamptz[], $3::text[], $4::text[], $5::text[], $6::bigint[], $7::bytea[]
		)
		ON CONFLICT (raw_id) DO UPDATE SET
			received_at  = EXCLUDED.received_at,
			error_code   = EXCLUDED.error_code,
			error_detail = EXCLUDED.error_detail,
			raw_event    = EXCLUDED.raw_event,
			client_ts_ms = EXCLUDED.client_ts_ms,
			raw_payload  = EXCLUDED.raw_payload,
			failed_at    = now()
	`, rawIDs, receivedAt, codes, details, rawEvents, clientTS, rawPayloads)
	return err
}

func releaseLeaderConn(conn *pgxpool.Conn, logger *slog.Logger) {
	if conn.Conn().IsClosed() {
		conn.Release()
		return
	}
	unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, migrations.WorkerLeaderLockID); err != nil {
		logger.Warn("failed to unlock worker leader advisory lock; closing connection", "error", err)
		destroyConn(conn)
		return
	}
	conn.Release()
}

func destroyConn(conn *pgxpool.Conn) {
	closeCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = conn.Conn().Close(closeCtx)
	conn.Release()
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
