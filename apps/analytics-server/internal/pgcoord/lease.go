// cspell:ignore pgcoord
package pgcoord

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LeaderLease represents an active WorkerLeaderLockID held on a single PostgreSQL session.
// Because only a LeaderLease can call EnsurePartitions on the leader path, the global
// WorkerLeaderLockID -> PartitionLockID lock ordering is enforced by the type system.
type LeaderLease struct {
	poolConn *pgxpool.Conn
	conn     *pgx.Conn
	logger   *slog.Logger
	released bool
}

// Conn returns the underlying PostgreSQL connection that owns WorkerLeaderLockID.
func (l *LeaderLease) Conn() *pgx.Conn {
	return l.conn
}

// Release unlocks WorkerLeaderLockID and safely returns or destroys the session connection.
func (l *LeaderLease) Release() {
	if l == nil || l.released {
		return
	}
	l.released = true

	if l.poolConn != nil {
		if l.conn.IsClosed() {
			l.poolConn.Release()
			return
		}
		if err := releaseLock(l.conn, WorkerLeaderLockID); err != nil {
			if l.logger != nil {
				l.logger.Warn("failed to unlock worker leader advisory lock; closing connection", "error", err)
			}
			destroyPoolConn(l.poolConn)
			return
		}
		l.poolConn.Release()
		return
	}

	releaseOrClose(l.conn, WorkerLeaderLockID, l.logger)
}

// TryAcquireLeader acquires a connection from pool and attempts a non-blocking WorkerLeaderLockID.
// When acquired is false and err is nil, the connection has already been returned to the pool.
func TryAcquireLeader(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) (*LeaderLease, bool, error) {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	poolConn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, false, err
	}

	acquired, err := tryAcquireLock(ctx, poolConn.Conn(), WorkerLeaderLockID)
	if err != nil {
		destroyPoolConn(poolConn)
		return nil, false, err
	}
	if !acquired {
		poolConn.Release()
		return nil, false, nil
	}

	return &LeaderLease{
		poolConn: poolConn,
		conn:     poolConn.Conn(),
		logger:   logger,
	}, true, nil
}

// WithExclusiveLeader opens a dedicated connection, acquires WorkerLeaderLockID non-blockingly,
// and invokes fn. Returns ErrWorkerLeaderActive if another leader holds the lock.
func WithExclusiveLeader(ctx context.Context, databaseURL string, connectTimeout time.Duration, logger *slog.Logger, fn func(*LeaderLease) error) error {
	conn, err := connectExclusive(ctx, databaseURL, connectTimeout)
	if err != nil {
		return err
	}
	defer closeConn(conn)

	return WithExclusiveLeaderConn(ctx, conn, logger, fn)
}

// WithExclusiveLeaderConn acquires WorkerLeaderLockID non-blockingly on an existing connection
// and invokes fn. Returns ErrWorkerLeaderActive if another leader holds the lock.
func WithExclusiveLeaderConn(ctx context.Context, conn *pgx.Conn, logger *slog.Logger, fn func(*LeaderLease) error) error {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	acquired, err := tryAcquireLock(ctx, conn, WorkerLeaderLockID)
	if err != nil {
		return fmt.Errorf("try worker leader lock: %w", err)
	}
	if !acquired {
		return ErrWorkerLeaderActive
	}
	lease := &LeaderLease{
		conn:   conn,
		logger: logger,
	}
	defer lease.Release()

	return fn(lease)
}

// WithExclusiveLeaderConnBlocking acquires WorkerLeaderLockID blockingly on an existing
// connection and invokes fn. Intended for tests that run concurrently against a shared
// database and must wait for an active leader lock rather than failing immediately.
func WithExclusiveLeaderConnBlocking(ctx context.Context, conn *pgx.Conn, logger *slog.Logger, fn func(*LeaderLease) error) error {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	if err := acquireLock(ctx, conn, WorkerLeaderLockID); err != nil {
		return fmt.Errorf("acquire worker leader advisory lock: %w", err)
	}
	lease := &LeaderLease{
		conn:   conn,
		logger: logger,
	}
	defer lease.Release()

	return fn(lease)
}

// WithMigrationConn opens a dedicated connection and invokes fn under MigrationLockID.
func WithMigrationConn(ctx context.Context, databaseURL string, connectTimeout time.Duration, logger *slog.Logger, fn func(*pgx.Conn) error) error {
	conn, err := connectExclusive(ctx, databaseURL, connectTimeout)
	if err != nil {
		return err
	}
	defer closeConn(conn)

	return WithMigrationLock(ctx, conn, logger, func() error {
		return fn(conn)
	})
}

// WithMigrationLock executes fn while holding the blocking MigrationLockID on conn.
func WithMigrationLock(ctx context.Context, conn *pgx.Conn, logger *slog.Logger, fn func() error) error {
	if err := acquireLock(ctx, conn, MigrationLockID); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	defer releaseOrClose(conn, MigrationLockID, logger)

	return fn()
}
