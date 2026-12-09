// cspell:ignore TIMESTAMPTZ
package migrations

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	MigrationLockID    int64 = 0x616e616c79740001 // analytics migration lock
	PartitionLockID    int64 = 0x616e616c79740002 // analytics partition lock
	WorkerLeaderLockID int64 = 0x616e616c79740003 // analytics worker leader lock
)

//go:embed *.sql
var Files embed.FS

// RunUp applies all embedded SQL migrations under a PostgreSQL session advisory
// lock and ensures hot monthly partitions exist around nowUTC.
func RunUp(ctx context.Context, databaseURL string, connectTimeout time.Duration, lookbackMonths, lookaheadMonths int, logger *slog.Logger) error {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}

	connCfg, err := pgx.ParseConfig(databaseURL)
	if err != nil {
		return fmt.Errorf("parse migration database url: %w", err)
	}
	if connectTimeout > 0 {
		connCfg.ConnectTimeout = connectTimeout
	}

	conn, err := pgx.ConnectConfig(ctx, connCfg)
	if err != nil {
		return fmt.Errorf("connect migration database: %w", err)
	}
	defer conn.Close(context.Background())

	return RunUpWithConn(ctx, conn, time.Now().UTC(), lookbackMonths, lookaheadMonths, logger)
}

// RunUpWithConn applies all embedded SQL migrations on an existing connection
// and ensures hot monthly partitions around nowUTC.
func RunUpWithConn(ctx context.Context, conn *pgx.Conn, nowUTC time.Time, lookbackMonths, lookaheadMonths int, logger *slog.Logger) error {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}

	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, MigrationLockID); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, MigrationLockID)
	}()

	if _, err := conn.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)
	`); err != nil {
		return fmt.Errorf("create schema_migrations table: %w", err)
	}

	names, err := listSQLFiles(Files)
	if err != nil {
		return err
	}

	for _, name := range names {
		var alreadyApplied bool
		if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1)`, name).Scan(&alreadyApplied); err != nil {
			return fmt.Errorf("check migration %s: %w", name, err)
		}
		if alreadyApplied {
			continue
		}

		sqlBytes, err := fs.ReadFile(Files, name)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}

		tx, err := conn.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin migration %s: %w", name, err)
		}

		if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("execute migration %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, name); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("record migration %s: %w", name, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit migration %s: %w", name, err)
		}
		logger.Info("applied database migration", "version", name)
	}

	if err := EnsurePartitions(ctx, conn, nowUTC, lookbackMonths, lookaheadMonths, false, logger); err != nil {
		return fmt.Errorf("ensure partitions: %w", err)
	}
	return nil
}

func listSQLFiles(embedFS fs.FS) ([]string, error) {
	entries, err := fs.ReadDir(embedFS, ".")
	if err != nil {
		return nil, fmt.Errorf("read embedded migrations dir: %w", err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		names = append(names, entry.Name())
	}
	sort.Strings(names)
	return names, nil
}
