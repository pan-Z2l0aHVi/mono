package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

var ErrWorkerLeaderActive = errors.New("active worker leader holds lock; stop or scale down worker before running replay")

type ReplayOptions struct {
	FromID    int64
	ToID      int64 // 0 means unbounded upper limit
	BatchSize int
}

type ReplayResult struct {
	ScannedRows    int64
	CleanedRows    int64
	DeadLetterRows int64
	ClearedDLQRows int64
}

func ValidateReplayOptions(opts ReplayOptions) error {
	if opts.FromID <= 0 {
		return fmt.Errorf("--from-id must be a positive integer")
	}
	if opts.ToID < 0 {
		return fmt.Errorf("--to-id must be a non-negative integer")
	}
	if opts.ToID > 0 && opts.ToID < opts.FromID {
		return fmt.Errorf("--to-id (%d) must be >= --from-id (%d)", opts.ToID, opts.FromID)
	}
	if opts.BatchSize <= 0 || opts.BatchSize > 5000 {
		return fmt.Errorf("--batch-size must be between 1 and 5000")
	}
	return nil
}

// ReplayWithURL connects to PostgreSQL, acquires the non-blocking WorkerLeaderLockID,
// and replays raw_events in [FromID, ToID] in short transactions without modifying worker_checkpoints.
func ReplayWithURL(ctx context.Context, databaseURL string, connectTimeout time.Duration, cln *cleaner.Cleaner, opts ReplayOptions, logger *slog.Logger) (ReplayResult, error) {
	if err := ValidateReplayOptions(opts); err != nil {
		return ReplayResult{}, err
	}
	connCfg, err := pgx.ParseConfig(databaseURL)
	if err != nil {
		return ReplayResult{}, fmt.Errorf("parse replay database url: %w", err)
	}
	if connectTimeout > 0 {
		connCfg.ConnectTimeout = connectTimeout
	}
	conn, err := pgx.ConnectConfig(ctx, connCfg)
	if err != nil {
		return ReplayResult{}, fmt.Errorf("connect replay database: %w", err)
	}
	defer conn.Close(context.Background())

	return ReplayWithConn(ctx, conn, cln, opts, logger)
}

// ReplayWithConn runs replay on an existing PostgreSQL connection under non-blocking WorkerLeaderLockID.
func ReplayWithConn(ctx context.Context, conn *pgx.Conn, cln *cleaner.Cleaner, opts ReplayOptions, logger *slog.Logger) (ReplayResult, error) {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	if err := ValidateReplayOptions(opts); err != nil {
		return ReplayResult{}, err
	}

	var acquired bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, migrations.WorkerLeaderLockID).Scan(&acquired); err != nil {
		return ReplayResult{}, fmt.Errorf("try worker leader lock for replay: %w", err)
	}
	if !acquired {
		return ReplayResult{}, ErrWorkerLeaderActive
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, migrations.WorkerLeaderLockID)
	}()

	var res ReplayResult
	cursorID := opts.FromID

	for {
		if ctx.Err() != nil {
			return res, ctx.Err()
		}

		batchRes, nextID, count, err := replayOneBatch(ctx, conn, cln, cursorID, opts.ToID, opts.BatchSize)
		if err != nil {
			return res, err
		}
		res.ScannedRows += batchRes.ScannedRows
		res.CleanedRows += batchRes.CleanedRows
		res.DeadLetterRows += batchRes.DeadLetterRows
		res.ClearedDLQRows += batchRes.ClearedDLQRows

		if count < opts.BatchSize {
			break
		}
		cursorID = nextID
		if opts.ToID > 0 && cursorID > opts.ToID {
			break
		}
	}

	logger.Info(
		"replay completed",
		"from_id", opts.FromID,
		"to_id", opts.ToID,
		"scanned", res.ScannedRows,
		"cleaned", res.CleanedRows,
		"dead_letters", res.DeadLetterRows,
		"cleared_dlq", res.ClearedDLQRows,
	)
	return res, nil
}

func replayOneBatch(ctx context.Context, conn *pgx.Conn, cln *cleaner.Cleaner, cursorID, toID int64, limit int) (ReplayResult, int64, int, error) {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("begin replay batch tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	pgRows, err := tx.Query(ctx, `
		SELECT id, txid::text, event, client_ts_ms, payload, received_at, request_id
		FROM raw_events
		WHERE id >= $1
		  AND ($2::bigint = 0 OR id <= $2)
		ORDER BY id ASC
		LIMIT $3
	`, cursorID, toID, limit)
	if err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("query raw_events for replay: %w", err)
	}

	var rows []cleaner.RawRow
	for pgRows.Next() {
		var r cleaner.RawRow
		if err := pgRows.Scan(&r.ID, &r.TxID, &r.Event, &r.ClientTSMs, &r.Payload, &r.ReceivedAt, &r.RequestID); err != nil {
			pgRows.Close()
			return ReplayResult{}, 0, 0, fmt.Errorf("scan replay row: %w", err)
		}
		rows = append(rows, r)
	}
	if err := pgRows.Err(); err != nil {
		pgRows.Close()
		return ReplayResult{}, 0, 0, fmt.Errorf("iterate replay rows: %w", err)
	}
	pgRows.Close()

	if len(rows) == 0 {
		if err := tx.Commit(ctx); err != nil {
			return ReplayResult{}, 0, 0, fmt.Errorf("commit empty replay batch tx: %w", err)
		}
		return ReplayResult{}, cursorID, 0, nil
	}

	cleaned, deadLetters := cleanAndPreDedupe(cln, rows)
	if err := insertCleanedBatch(ctx, tx, cleaned); err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("replay insert cleaned_events: %w", err)
	}

	// Collect all raw IDs in this batch that did NOT fail cleaning so any stale DLQ entry is cleared.
	deadIDSet := make(map[int64]struct{}, len(deadLetters))
	for _, dl := range deadLetters {
		deadIDSet[dl.RawID] = struct{}{}
	}
	succeededIDs := make([]int64, 0, len(rows)-len(deadLetters))
	for _, r := range rows {
		if _, isDead := deadIDSet[r.ID]; !isDead {
			succeededIDs = append(succeededIDs, r.ID)
		}
	}

	var clearedDLQ int64
	if len(succeededIDs) > 0 {
		tag, err := tx.Exec(ctx, `DELETE FROM raw_event_dead_letters WHERE raw_id = ANY($1::bigint[])`, succeededIDs)
		if err != nil {
			return ReplayResult{}, 0, 0, fmt.Errorf("replay clear dead letters: %w", err)
		}
		clearedDLQ = tag.RowsAffected()
	}

	if err := upsertDeadLettersBatch(ctx, tx, deadLetters); err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("replay upsert dead letters: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("commit replay batch tx: %w", err)
	}

	nextID := rows[len(rows)-1].ID + 1
	return ReplayResult{
		ScannedRows:    int64(len(rows)),
		CleanedRows:    int64(len(cleaned)),
		DeadLetterRows: int64(len(deadLetters)),
		ClearedDLQRows: clearedDLQ,
	}, nextID, len(rows), nil
}
