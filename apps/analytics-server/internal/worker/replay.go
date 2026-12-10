// cspell:ignore pgcoord
package worker

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/pgcoord"
)

var ErrWorkerLeaderActive = pgcoord.ErrWorkerLeaderActive

type ReplayOptions struct {
	FromID    int64
	ToID      int64 // 0 means unbounded upper limit
	BatchSize int
}

type ReplayResult struct {
	ScannedRows    int64
	CleanedRows    int64
	InsertedRows   int64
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

// ReplayWithURL connects to PostgreSQL, acquires an exclusive leader lease,
// and replays raw_events in [FromID, ToID] in short transactions without modifying worker_checkpoints.
func ReplayWithURL(ctx context.Context, databaseURL string, connectTimeout time.Duration, cln *cleaner.Cleaner, opts ReplayOptions, logger *slog.Logger) (ReplayResult, error) {
	if err := ValidateReplayOptions(opts); err != nil {
		return ReplayResult{}, err
	}
	var res ReplayResult
	err := pgcoord.WithExclusiveLeader(ctx, databaseURL, connectTimeout, logger, func(lease *pgcoord.LeaderLease) error {
		var runErr error
		res, runErr = replayWithLease(ctx, lease.Conn(), cln, opts, logger)
		return runErr
	})
	return res, err
}

// ReplayWithConn runs replay on an existing PostgreSQL connection under an exclusive leader lease.
func ReplayWithConn(ctx context.Context, conn *pgx.Conn, cln *cleaner.Cleaner, opts ReplayOptions, logger *slog.Logger) (ReplayResult, error) {
	if err := ValidateReplayOptions(opts); err != nil {
		return ReplayResult{}, err
	}
	var res ReplayResult
	err := pgcoord.WithExclusiveLeaderConn(ctx, conn, logger, func(lease *pgcoord.LeaderLease) error {
		var runErr error
		res, runErr = replayWithLease(ctx, lease.Conn(), cln, opts, logger)
		return runErr
	})
	return res, err
}

func replayWithLease(ctx context.Context, conn *pgx.Conn, cln *cleaner.Cleaner, opts ReplayOptions, logger *slog.Logger) (ReplayResult, error) {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	pipeline := newBatchPipeline(cln)

	var res ReplayResult
	cursorID := opts.FromID

	for {
		if ctx.Err() != nil {
			return res, ctx.Err()
		}

		batchRes, nextID, count, err := replayOneBatch(ctx, conn, pipeline, cursorID, opts.ToID, opts.BatchSize)
		if err != nil {
			return res, err
		}
		res.ScannedRows += batchRes.ScannedRows
		res.CleanedRows += batchRes.CleanedRows
		res.InsertedRows += batchRes.InsertedRows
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
		"inserted", res.InsertedRows,
		"dead_letters", res.DeadLetterRows,
		"cleared_dlq", res.ClearedDLQRows,
	)
	return res, nil
}

func replayOneBatch(ctx context.Context, conn *pgx.Conn, pipeline *batchPipeline, cursorID, toID int64, limit int) (ReplayResult, int64, int, error) {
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

	stats, err := pipeline.processTx(ctx, tx, rows, true)
	if err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("replay batch: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return ReplayResult{}, 0, 0, fmt.Errorf("commit replay batch tx: %w", err)
	}

	nextID := rows[len(rows)-1].ID + 1
	return ReplayResult{
		ScannedRows:    stats.Scanned,
		CleanedRows:    stats.CandidateCleaned,
		InsertedRows:   stats.InsertedCleaned,
		DeadLetterRows: stats.DeadLetters,
		ClearedDLQRows: stats.ClearedDLQ,
	}, nextID, len(rows), nil
}
