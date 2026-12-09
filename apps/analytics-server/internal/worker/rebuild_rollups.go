package worker

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

type RebuildRollupsOptions struct {
	From time.Time
	To   time.Time
}

type RebuildRollupsResult struct {
	DaysProcessed int
	DailyRows     int64
	HourlyRows    int64
}

func ValidateRebuildRollupsOptions(opts RebuildRollupsOptions) error {
	if opts.From.IsZero() {
		return fmt.Errorf("--from must be set in YYYY-MM-DD format")
	}
	if opts.To.IsZero() {
		return fmt.Errorf("--to must be set in YYYY-MM-DD format")
	}
	from := truncateUTCDay(opts.From)
	to := truncateUTCDay(opts.To)
	if !from.Before(to) {
		return fmt.Errorf("--from (%s) must be strictly before --to (%s)", from.Format("2006-01-02"), to.Format("2006-01-02"))
	}
	return nil
}

// RebuildRollupsWithURL connects to PostgreSQL, acquires the non-blocking WorkerLeaderLockID,
// and recomputes rollups_daily and rollups_hourly one UTC day per transaction across [From, To).
func RebuildRollupsWithURL(ctx context.Context, databaseURL string, connectTimeout time.Duration, opts RebuildRollupsOptions, logger *slog.Logger) (RebuildRollupsResult, error) {
	if err := ValidateRebuildRollupsOptions(opts); err != nil {
		return RebuildRollupsResult{}, err
	}
	connCfg, err := pgx.ParseConfig(databaseURL)
	if err != nil {
		return RebuildRollupsResult{}, fmt.Errorf("parse rebuild-rollups database url: %w", err)
	}
	if connectTimeout > 0 {
		connCfg.ConnectTimeout = connectTimeout
	}
	conn, err := pgx.ConnectConfig(ctx, connCfg)
	if err != nil {
		return RebuildRollupsResult{}, fmt.Errorf("connect rebuild-rollups database: %w", err)
	}
	defer conn.Close(context.Background())

	return RebuildRollupsWithConn(ctx, conn, opts, logger)
}

// RebuildRollupsWithConn recomputes rollups_daily and rollups_hourly across [From, To)
// on an existing PostgreSQL connection under non-blocking WorkerLeaderLockID.
func RebuildRollupsWithConn(ctx context.Context, conn *pgx.Conn, opts RebuildRollupsOptions, logger *slog.Logger) (RebuildRollupsResult, error) {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	if err := ValidateRebuildRollupsOptions(opts); err != nil {
		return RebuildRollupsResult{}, err
	}

	var acquired bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock($1)`, migrations.WorkerLeaderLockID).Scan(&acquired); err != nil {
		return RebuildRollupsResult{}, fmt.Errorf("try worker leader lock for rebuild-rollups: %w", err)
	}
	if !acquired {
		return RebuildRollupsResult{}, ErrWorkerLeaderActive
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, migrations.WorkerLeaderLockID)
	}()

	fromDay := truncateUTCDay(opts.From)
	toDay := truncateUTCDay(opts.To)

	var res RebuildRollupsResult
	for day := fromDay; day.Before(toDay); day = day.AddDate(0, 0, 1) {
		if ctx.Err() != nil {
			return res, ctx.Err()
		}

		dailyRows, hourlyRows, err := rebuildOneDay(ctx, conn, day)
		if err != nil {
			return res, err
		}
		res.DaysProcessed++
		res.DailyRows += dailyRows
		res.HourlyRows += hourlyRows
	}

	logger.Info(
		"rebuild-rollups completed",
		"from", fromDay.Format("2006-01-02"),
		"to", toDay.Format("2006-01-02"),
		"days_processed", res.DaysProcessed,
		"daily_rows", res.DailyRows,
		"hourly_rows", res.HourlyRows,
	)
	return res, nil
}

func rebuildOneDay(ctx context.Context, conn *pgx.Conn, day time.Time) (int64, int64, error) {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return 0, 0, fmt.Errorf("begin rebuild-rollups tx for %s: %w", day.Format("2006-01-02"), err)
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	dayStart := day
	dayEnd := day.AddDate(0, 0, 1)

	if _, err := tx.Exec(ctx, `DELETE FROM rollups_daily WHERE bucket_date = $1`, day); err != nil {
		return 0, 0, fmt.Errorf("delete rollups_daily for %s: %w", day.Format("2006-01-02"), err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM rollups_hourly WHERE bucket_utc >= $1 AND bucket_utc < $2`, dayStart, dayEnd); err != nil {
		return 0, 0, fmt.Errorf("delete rollups_hourly for %s: %w", day.Format("2006-01-02"), err)
	}

	dailyTag, err := tx.Exec(ctx, `
		INSERT INTO rollups_daily (bucket_date, app, event, event_count)
		SELECT $1::date, app, event, COUNT(*)::bigint
		FROM cleaned_events
		WHERE event_day = $1::date
		GROUP BY app, event
	`, day)
	if err != nil {
		return 0, 0, fmt.Errorf("insert rollups_daily for %s: %w", day.Format("2006-01-02"), err)
	}

	hourlyTag, err := tx.Exec(ctx, `
		INSERT INTO rollups_hourly (bucket_utc, app, event, event_count)
		SELECT to_timestamp(((client_ts_ms / 3600000) * 3600)::double precision),
		       app,
		       event,
		       COUNT(*)::bigint
		FROM cleaned_events
		WHERE event_day = $1::date
		GROUP BY 1, app, event
	`, day)
	if err != nil {
		return 0, 0, fmt.Errorf("insert rollups_hourly for %s: %w", day.Format("2006-01-02"), err)
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, 0, fmt.Errorf("commit rebuild-rollups tx for %s: %w", day.Format("2006-01-02"), err)
	}

	return dailyTag.RowsAffected(), hourlyTag.RowsAffected(), nil
}

func truncateUTCDay(t time.Time) time.Time {
	u := t.UTC()
	return time.Date(u.Year(), u.Month(), u.Day(), 0, 0, 0, 0, time.UTC)
}
