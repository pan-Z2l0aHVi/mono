// cspell:ignore pgcoord
package pgcoord

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	MigrationLockID    int64 = 0x616e616c79740001 // analytics migration lock
	PartitionLockID    int64 = 0x616e616c79740002 // analytics partition lock
	WorkerLeaderLockID int64 = 0x616e616c79740003 // analytics worker leader lock

	unlockTimeout = 5 * time.Second
	closeTimeout  = 2 * time.Second
)

var ErrWorkerLeaderActive = errors.New("active worker leader holds lock; stop or scale down worker before running maintenance command")

func connectExclusive(ctx context.Context, databaseURL string, connectTimeout time.Duration) (*pgx.Conn, error) {
	connCfg, err := pgx.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	if connectTimeout > 0 {
		connCfg.ConnectTimeout = connectTimeout
	}
	conn, err := pgx.ConnectConfig(ctx, connCfg)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}
	return conn, nil
}

func acquireLock(ctx context.Context, conn *pgx.Conn, lockID int64) error {
	_, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, lockID)
	return err
}

func tryAcquireLock(ctx context.Context, conn *pgx.Conn, lockID int64) (bool, error) {
	var acquired bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, lockID).Scan(&acquired); err != nil {
		return false, err
	}
	return acquired, nil
}

func releaseLock(conn *pgx.Conn, lockID int64) error {
	if conn.IsClosed() {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), unlockTimeout)
	defer cancel()
	_, err := conn.Exec(ctx, `SELECT pg_advisory_unlock($1)`, lockID)
	return err
}

func closeConn(conn *pgx.Conn) {
	ctx, cancel := context.WithTimeout(context.Background(), closeTimeout)
	defer cancel()
	_ = conn.Close(ctx)
}

func destroyPoolConn(conn *pgxpool.Conn) {
	closeConn(conn.Conn())
	conn.Release()
}

func releaseOrClose(conn *pgx.Conn, lockID int64, logger *slog.Logger) {
	if err := releaseLock(conn, lockID); err != nil {
		if logger != nil {
			logger.Warn("failed to release advisory lock; closing connection", "lock_id", lockID, "error", err)
		}
		closeConn(conn)
	}
}
