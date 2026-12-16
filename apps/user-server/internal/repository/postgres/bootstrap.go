package postgres

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/user-server/internal/db/migrations"
)

const (
	cleanupRetention  = 7 * 24 * time.Hour
	cleanupBatchSize  = 1000
	cleanupMaxBatches = 50
)

// OpenConfig configures PostgreSQL pool initialization and startup migrations.
type OpenConfig struct {
	DatabaseURL      string
	MaxConns         int32
	MinConns         int32
	MaxConnLifetime  time.Duration
	MaxConnIdleTime  time.Duration
	HealthCheckEvery time.Duration
	ConnectTimeout   time.Duration
	MigrateTimeout   time.Duration
	LockTimeout      time.Duration
	QueryTimeout     time.Duration
}

// Open connects to PostgreSQL with exponential backoff, applies embedded SQL
// migrations, and returns a ready-to-use Store.
func Open(ctx context.Context, cfg OpenConfig, logger *slog.Logger) (*Store, error) {
	if logger == nil {
		logger = slog.Default()
	}

	pool, err := connectPoolWithBackoff(ctx, cfg, logger)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}

	if err := ctx.Err(); err != nil {
		pool.Close()
		return nil, fmt.Errorf("startup canceled before migrations: %w", err)
	}

	migrateTimeout := cfg.MigrateTimeout
	if migrateTimeout <= 0 {
		migrateTimeout = 30 * time.Second
	}
	// Detach migrations from outer shutdown signal context so an in-flight migration
	// is not interrupted mid-DDL; enforce a bounded timeout independently (capped by
	// MigrateTimeout, default 30s; ensure container stop_grace_period exceeds this).
	migrateCtx, migrateCancel := context.WithTimeout(context.Background(), migrateTimeout)
	stopWarn := context.AfterFunc(ctx, func() {
		logger.Warn("shutdown signal received while migrations are in flight; deferring shutdown until migrations finish or time out", "migrate_timeout", migrateTimeout)
	})
	err = migrations.RunUp(migrateCtx, cfg.DatabaseURL, cfg.ConnectTimeout)
	stopWarn()
	migrateCancel()
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("run startup migrations: %w", err)
	}
	if err := ctx.Err(); err != nil {
		pool.Close()
		return nil, fmt.Errorf("startup canceled after migrations completed: %w", err)
	}
	logger.Info("database migrations up to date")
	return NewStore(pool, cfg.QueryTimeout), nil
}

// Ping verifies database connectivity using the underlying pool.
func (s *Store) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

// Close releases all connections held by the underlying pool.
func (s *Store) Close() {
	if s.pool != nil {
		s.pool.Close()
	}
}

// RunCleanupLoop periodically cleans expired refresh_tokens and user_sessions
// until ctx is canceled.
func (s *Store) RunCleanupLoop(ctx context.Context, interval time.Duration, logger *slog.Logger) {
	if interval <= 0 {
		return
	}
	if logger == nil {
		logger = slog.Default()
	}

	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			started := time.Now()
			stats, err := s.CleanupExpired(ctx, cleanupRetention, cleanupBatchSize, cleanupMaxBatches)
			if err != nil {
				if ctx.Err() != nil {
					return
				}
				logger.Warn("expired token/session cleanup failed", "err", err, "latency_ms", time.Since(started).Milliseconds())
				continue
			}
			if !stats.AcquiredLock {
				continue
			}
			if stats.DeletedRefreshTokens > 0 || stats.DeletedUserSessions > 0 || stats.HitBatchLimitPerTable {
				logger.Info("expired token/session cleanup completed",
					"deleted_refresh_tokens", stats.DeletedRefreshTokens,
					"deleted_user_sessions", stats.DeletedUserSessions,
					"batches", stats.BatchesExecuted,
					"hit_batch_limit", stats.HitBatchLimitPerTable,
					"latency_ms", time.Since(started).Milliseconds(),
				)
			}
		}
	}
}

func connectPoolWithBackoff(ctx context.Context, cfg OpenConfig, logger *slog.Logger) (*pgxpool.Pool, error) {
	poolCfg, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	poolCfg.MaxConns = cfg.MaxConns
	poolCfg.MinConns = cfg.MinConns
	poolCfg.MaxConnLifetime = cfg.MaxConnLifetime
	poolCfg.MaxConnIdleTime = cfg.MaxConnIdleTime
	poolCfg.HealthCheckPeriod = cfg.HealthCheckEvery
	poolCfg.ConnConfig.ConnectTimeout = cfg.ConnectTimeout
	if poolCfg.ConnConfig.RuntimeParams == nil {
		poolCfg.ConnConfig.RuntimeParams = make(map[string]string)
	}
	if cfg.LockTimeout > 0 {
		poolCfg.ConnConfig.RuntimeParams["lock_timeout"] = strconv.FormatInt(cfg.LockTimeout.Milliseconds(), 10)
	}
	if cfg.QueryTimeout > 0 {
		poolCfg.ConnConfig.RuntimeParams["statement_timeout"] = strconv.FormatInt(cfg.QueryTimeout.Milliseconds(), 10)
	}

	connectTimeout := cfg.ConnectTimeout
	if connectTimeout <= 0 {
		connectTimeout = 5 * time.Second
	}
	connectCtx, cancel := context.WithTimeout(ctx, connectTimeout)
	defer cancel()

	pool, err := pgxpool.NewWithConfig(connectCtx, poolCfg)
	if err != nil {
		return nil, err
	}

	backoff := 100 * time.Millisecond
	for {
		pingErr := pool.Ping(connectCtx)
		if pingErr == nil {
			return pool, nil
		}
		if connectCtx.Err() != nil {
			pool.Close()
			return nil, fmt.Errorf("ping database within %s: %w", connectTimeout, pingErr)
		}
		logger.Warn("database ping failed during startup, retrying", "backoff", backoff, "err", pingErr)
		timer := time.NewTimer(backoff)
		select {
		case <-connectCtx.Done():
			timer.Stop()
			pool.Close()
			return nil, fmt.Errorf("ping database canceled: %w", pingErr)
		case <-timer.C:
		}
		backoff *= 2
		if backoff > time.Second {
			backoff = time.Second
		}
	}
}
