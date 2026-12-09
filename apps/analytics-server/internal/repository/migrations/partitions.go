// cspell:ignore inhparent inhrelid
package migrations

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	pgCheckViolationCode = "23514"
	pgLockNotAvailCode   = "55P03"
	pgDeadlockCode       = "40P01"
)

type partitionedTable struct {
	parent       string
	defaultTable string
	keyColumn    string
	isDateKey    bool
	identityCol  bool
}

var managedTables = []partitionedTable{
	{
		parent:       "raw_events",
		defaultTable: "raw_events_default",
		keyColumn:    "received_at",
		isDateKey:    false,
		identityCol:  true,
	},
	{
		parent:       "cleaned_events",
		defaultTable: "cleaned_events_default",
		keyColumn:    "event_day",
		isDateKey:    true,
		identityCol:  false,
	},
}

// EnsurePartitions creates and attaches monthly partitions for [nowUTC - lookback, nowUTC + lookahead].
// Global lock order is strictly WorkerLeaderLockID -> PartitionLockID.
// When isWorkerLeader is true, conn must already hold WorkerLeaderLockID.
func EnsurePartitions(ctx context.Context, conn *pgx.Conn, nowUTC time.Time, lookbackMonths, lookaheadMonths int, isWorkerLeader bool, logger *slog.Logger) error {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}

	baseMonth := time.Date(nowUTC.UTC().Year(), nowUTC.UTC().Month(), 1, 0, 0, 0, 0, time.UTC)
	for offset := -lookbackMonths; offset <= lookaheadMonths; offset++ {
		monthStart := baseMonth.AddDate(0, offset, 0)
		monthEnd := monthStart.AddDate(0, 1, 0)

		for _, tbl := range managedTables {
			if err := ensureMonthPartition(ctx, conn, tbl, monthStart, monthEnd, isWorkerLeader, logger); err != nil {
				return err
			}
		}
	}
	return nil
}

func ensureMonthPartition(ctx context.Context, conn *pgx.Conn, tbl partitionedTable, monthStart, monthEnd time.Time, isWorkerLeader bool, logger *slog.Logger) error {
	partName := fmt.Sprintf("%s_%s", tbl.parent, monthStart.Format("2006_01"))

	attached, err := isPartitionAttached(ctx, conn, tbl.parent, partName)
	if err != nil {
		return fmt.Errorf("check partition %s: %w", partName, err)
	}
	if attached {
		return nil
	}

	if err := acquireLock(ctx, conn, PartitionLockID); err != nil {
		return fmt.Errorf("acquire partition lock for %s: %w", partName, err)
	}

	err = tryAttachDirect(ctx, conn, tbl, partName, monthStart, monthEnd)
	if unlockErr := releaseLock(conn, PartitionLockID); unlockErr != nil && err == nil {
		err = unlockErr
	}

	if err == nil {
		logger.Info("ensured monthly partition", "parent", tbl.parent, "partition", partName)
		return nil
	}
	if isSQLState(err, pgLockNotAvailCode) || isSQLState(err, pgDeadlockCode) {
		logger.Warn("partition creation skipped due to lock contention", "parent", tbl.parent, "partition", partName, "sqlstate", sqlState(err), "error", err)
		return nil
	}
	if !isSQLState(err, pgCheckViolationCode) {
		return fmt.Errorf("attach partition %s: %w", partName, err)
	}

	// DEFAULT partition contains rows for this month; must acquire WorkerLeaderLockID BEFORE PartitionLockID.
	if !isWorkerLeader {
		var acquired bool
		if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, WorkerLeaderLockID).Scan(&acquired); err != nil {
			return fmt.Errorf("try worker leader lock for %s migration: %w", partName, err)
		}
		if !acquired {
			logger.Info("skipping default partition migration while worker leader is active", "parent", tbl.parent, "partition", partName)
			return nil
		}
		defer func() {
			_ = releaseLock(conn, WorkerLeaderLockID)
		}()
	}

	if err := acquireLock(ctx, conn, PartitionLockID); err != nil {
		return fmt.Errorf("acquire partition lock for %s migration: %w", partName, err)
	}
	defer func() {
		_ = releaseLock(conn, PartitionLockID)
	}()

	// Re-check after reacquiring locks in case the leader already migrated it.
	attached, err = isPartitionAttached(ctx, conn, tbl.parent, partName)
	if err != nil {
		return fmt.Errorf("recheck partition %s: %w", partName, err)
	}
	if attached {
		return nil
	}

	if err := migrateDefaultAndAttach(ctx, conn, tbl, partName, monthStart, monthEnd); err != nil {
		if isSQLState(err, pgLockNotAvailCode) || isSQLState(err, pgDeadlockCode) {
			logger.Warn("default partition migration skipped due to lock contention", "parent", tbl.parent, "partition", partName, "sqlstate", sqlState(err), "error", err)
			return nil
		}
		return fmt.Errorf("migrate default partition into %s: %w", partName, err)
	}

	logger.Info("migrated default rows and attached monthly partition", "parent", tbl.parent, "partition", partName)
	return nil
}

func isPartitionAttached(ctx context.Context, conn *pgx.Conn, parent, partName string) (bool, error) {
	var exists bool
	err := conn.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM pg_inherits i
			JOIN pg_class p ON p.oid = i.inhparent
			JOIN pg_class c ON c.oid = i.inhrelid
			JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname = current_schema()
			  AND p.relname = $1
			  AND c.relname = $2
		)
	`, parent, partName).Scan(&exists)
	return exists, err
}

func tryAttachDirect(ctx context.Context, conn *pgx.Conn, tbl partitionedTable, partName string, monthStart, monthEnd time.Time) error {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '2s'`); err != nil {
		return err
	}
	createSQL := fmt.Sprintf(
		`CREATE TABLE IF NOT EXISTS %s (LIKE %s INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
		pgx.Identifier{partName}.Sanitize(),
		pgx.Identifier{tbl.parent}.Sanitize(),
	)
	if _, err := tx.Exec(ctx, createSQL); err != nil {
		return err
	}

	startLit, endLit := formatBoundLiterals(tbl.isDateKey, monthStart, monthEnd)
	attachSQL := fmt.Sprintf(
		`ALTER TABLE %s ATTACH PARTITION %s FOR VALUES FROM (%s) TO (%s)`,
		pgx.Identifier{tbl.parent}.Sanitize(),
		pgx.Identifier{partName}.Sanitize(),
		startLit,
		endLit,
	)
	if _, err := tx.Exec(ctx, attachSQL); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func migrateDefaultAndAttach(ctx context.Context, conn *pgx.Conn, tbl partitionedTable, partName string, monthStart, monthEnd time.Time) error {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '2s'`); err != nil {
		return err
	}
	// Acquire parent lock before default partition lock to match PostgreSQL INSERT lock order (parent -> child) and prevent AB-BA deadlocks.
	parentLockSQL := fmt.Sprintf(`LOCK TABLE %s IN ACCESS EXCLUSIVE MODE`, pgx.Identifier{tbl.parent}.Sanitize())
	if _, err := tx.Exec(ctx, parentLockSQL); err != nil {
		return err
	}
	defaultLockSQL := fmt.Sprintf(`LOCK TABLE %s IN ACCESS EXCLUSIVE MODE`, pgx.Identifier{tbl.defaultTable}.Sanitize())
	if _, err := tx.Exec(ctx, defaultLockSQL); err != nil {
		return err
	}

	createSQL := fmt.Sprintf(
		`CREATE TABLE IF NOT EXISTS %s (LIKE %s INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`,
		pgx.Identifier{partName}.Sanitize(),
		pgx.Identifier{tbl.parent}.Sanitize(),
	)
	if _, err := tx.Exec(ctx, createSQL); err != nil {
		return err
	}

	overriding := ""
	if tbl.identityCol {
		overriding = " OVERRIDING SYSTEM VALUE"
	}
	moveSQL := fmt.Sprintf(
		`WITH moved AS (DELETE FROM %s WHERE %s >= $1 AND %s < $2 RETURNING *) INSERT INTO %s%s SELECT * FROM moved`,
		pgx.Identifier{tbl.defaultTable}.Sanitize(),
		pgx.Identifier{tbl.keyColumn}.Sanitize(),
		pgx.Identifier{tbl.keyColumn}.Sanitize(),
		pgx.Identifier{partName}.Sanitize(),
		overriding,
	)
	if _, err := tx.Exec(ctx, moveSQL, monthStart, monthEnd); err != nil {
		return err
	}

	startLit, endLit := formatBoundLiterals(tbl.isDateKey, monthStart, monthEnd)
	attachSQL := fmt.Sprintf(
		`ALTER TABLE %s ATTACH PARTITION %s FOR VALUES FROM (%s) TO (%s)`,
		pgx.Identifier{tbl.parent}.Sanitize(),
		pgx.Identifier{partName}.Sanitize(),
		startLit,
		endLit,
	)
	if _, err := tx.Exec(ctx, attachSQL); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func formatBoundLiterals(isDateKey bool, monthStart, monthEnd time.Time) (string, string) {
	if isDateKey {
		return fmt.Sprintf("'%s'", monthStart.UTC().Format("2006-01-02")),
			fmt.Sprintf("'%s'", monthEnd.UTC().Format("2006-01-02"))
	}
	return fmt.Sprintf("'%s'", monthStart.UTC().Format(time.RFC3339)),
		fmt.Sprintf("'%s'", monthEnd.UTC().Format(time.RFC3339))
}

func acquireLock(ctx context.Context, conn *pgx.Conn, lockID int64) error {
	_, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, lockID)
	return err
}

func releaseLock(conn *pgx.Conn, lockID int64) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err := conn.Exec(ctx, `SELECT pg_advisory_unlock($1)`, lockID)
	return err
}

func isSQLState(err error, code string) bool {
	return sqlState(err) == code
}

func sqlState(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code
	}
	return ""
}
