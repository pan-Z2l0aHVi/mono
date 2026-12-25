// cspell:ignore bytea
package worker_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/worker"
)

func openWorkerTestPool(t *testing.T) (*pgxpool.Pool, string, string) {
	t.Helper()

	baseURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if baseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	schemaName := fmt.Sprintf("test_worker_%d", time.Now().UnixNano())

	adminConn, err := pgx.Connect(ctx, baseURL)
	if err != nil {
		t.Fatalf("connect TEST_DATABASE_URL: %v", err)
	}
	if _, err := adminConn.Exec(ctx, fmt.Sprintf(`CREATE SCHEMA %s`, pgx.Identifier{schemaName}.Sanitize())); err != nil {
		_ = adminConn.Close(ctx)
		t.Fatalf("create test schema: %v", err)
	}
	_ = adminConn.Close(ctx)

	t.Cleanup(func() {
		cleanCtx, cleanCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanCancel()
		c, err := pgx.Connect(cleanCtx, baseURL)
		if err == nil {
			_, _ = c.Exec(cleanCtx, fmt.Sprintf(`DROP SCHEMA IF EXISTS %s CASCADE`, pgx.Identifier{schemaName}.Sanitize()))
			_ = c.Close(cleanCtx)
		}
	})

	poolCfg, err := pgxpool.ParseConfig(baseURL)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	if poolCfg.ConnConfig.RuntimeParams == nil {
		poolCfg.ConnConfig.RuntimeParams = make(map[string]string)
	}
	poolCfg.ConnConfig.RuntimeParams["search_path"] = schemaName
	poolCfg.ConnConfig.RuntimeParams["idle_in_transaction_session_timeout"] = "30s"
	poolCfg.MaxConns = 6
	poolCfg.MinConns = 1

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		t.Fatalf("create pgx pool: %v", err)
	}
	t.Cleanup(pool.Close)

	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn for migration: %v", err)
	}
	if err := migrations.RunUpWithConn(ctx, conn.Conn(), time.Now().UTC(), 1, 2, nil); err != nil {
		conn.Release()
		t.Fatalf("RunUpWithConn: %v", err)
	}
	conn.Release()

	return pool, baseURL, schemaName
}

func TestValidateReplayOptions(t *testing.T) {
	if err := worker.ValidateReplayOptions(worker.ReplayOptions{FromID: 0, BatchSize: 100}); err == nil {
		t.Fatal("expected error for FromID=0")
	}
	if err := worker.ValidateReplayOptions(worker.ReplayOptions{FromID: 10, ToID: 5, BatchSize: 100}); err == nil {
		t.Fatal("expected error for ToID < FromID")
	}
	if err := worker.ValidateReplayOptions(worker.ReplayOptions{FromID: 1, BatchSize: 5001}); err == nil {
		t.Fatal("expected error for BatchSize > 5000")
	}
	if err := worker.ValidateReplayOptions(worker.ReplayOptions{FromID: 1, ToID: 10, BatchSize: 100}); err != nil {
		t.Fatalf("unexpected error for valid options: %v", err)
	}
}

func TestValidateRebuildRollupsOptions(t *testing.T) {
	d1 := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	d2 := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC)

	if err := worker.ValidateRebuildRollupsOptions(worker.RebuildRollupsOptions{}); err == nil {
		t.Fatal("expected error for zero dates")
	}
	if err := worker.ValidateRebuildRollupsOptions(worker.RebuildRollupsOptions{From: d1, To: d1}); err == nil {
		t.Fatal("expected error for from == to")
	}
	if err := worker.ValidateRebuildRollupsOptions(worker.RebuildRollupsOptions{From: d2, To: d1}); err == nil {
		t.Fatal("expected error for from > to")
	}
	if err := worker.ValidateRebuildRollupsOptions(worker.RebuildRollupsOptions{From: d1, To: d2}); err != nil {
		t.Fatalf("unexpected error for valid options: %v", err)
	}
}

func TestCleanWorkerDedupeRollupsDeadLetterAndLeaderFailover(t *testing.T) {
	pool, _, _ := openWorkerTestPool(t)
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)

	// Insert 4 raw rows: 2 identical events (different JSON key order), 1 poison pill (invalid timestamp), 1 clock-skewed valid event.
	_, err := pool.Exec(ctx, `
		INSERT INTO raw_events (event, client_ts_ms, payload, received_at, request_id) VALUES
			('page_view', $1, $2, $3, 'req-1'),
			('page_view', $1, $4, $3, 'req-2'),
			('bad_ts', -5, $5, $3, 'req-3'),
			('skewed_ev', $6, $7, $3, 'req-4')
	`,
		now.UnixMilli(), []byte(`{"b":2,"app":"web","a":1}`), now,
		[]byte(`{"a":1,"app":"web","b":2.0}`),
		[]byte(`{"app":"web"}`),
		now.Add(10*time.Minute).UnixMilli(), []byte(`{"app":"mobile"}`),
	)
	if err != nil {
		t.Fatalf("seed raw_events: %v", err)
	}

	cln := cleaner.New(cleaner.Config{
		ClockSkewFutureMax: 5 * time.Minute,
		ClockSkewPastMax:   24 * time.Hour,
	})
	wCfg := worker.Config{
		PollInterval:             50 * time.Millisecond,
		BatchSize:                100,
		PartitionLookbackMonths:  1,
		PartitionLookaheadMonths: 2,
	}

	w1 := worker.NewCleanWorker(pool, cln, wCfg, nil)
	w2 := worker.NewCleanWorker(pool, cln, wCfg, nil)

	startWorker := func(w *worker.CleanWorker) (done <-chan error, stop func(), markExited func()) {
		wCtx, cancel := context.WithCancel(ctx)
		ch := make(chan error, 1)
		go func() { ch <- w.Run(wCtx) }()
		var once sync.Once
		stop = func() {
			once.Do(func() {
				cancel()
				<-ch
			})
		}
		// Consume the sync.Once when ch was already drained so t.Cleanup won't block.
		markExited = func() {
			once.Do(func() { cancel() })
		}
		t.Cleanup(stop)
		return ch, stop, markExited
	}

	done1, stopW1, markW1Exited := startWorker(w1)

	// Wait for w1 to become leader and process rows.
	start := time.Now()
	deadline := start.Add(5 * time.Second)
	var lastClean, lastDLQ int
	var lastErr error
	for time.Now().Before(deadline) {
		select {
		case err := <-done1:
			markW1Exited()
			t.Fatalf("w1 exited before processing rows (elapsed=%v, role=%q, healthy=%v, err=%v)", time.Since(start), w1.Role(), w1.Healthy(), err)
		default:
		}
		var cleanCount, dlqCount int
		cleanErr := pool.QueryRow(ctx, `SELECT COUNT(*) FROM cleaned_events`).Scan(&cleanCount)
		dlqErr := pool.QueryRow(ctx, `SELECT COUNT(*) FROM raw_event_dead_letters`).Scan(&dlqCount)
		lastClean, lastDLQ = cleanCount, dlqCount
		lastErr = errors.Join(cleanErr, dlqErr)
		if lastErr == nil && w1.Role() == worker.RoleLeader && cleanCount == 2 && dlqCount == 1 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if w1.Role() != worker.RoleLeader || !w1.Healthy() || lastClean != 2 || lastDLQ != 1 || lastErr != nil {
		t.Fatalf("w1 state (elapsed=%v): role=%q healthy=%v clean=%d dlq=%d lastErr=%v, want leader/true clean=2 dlq=1 err=nil", time.Since(start), w1.Role(), w1.Healthy(), lastClean, lastDLQ, lastErr)
	}

	// Start w2 while w1 is leader -> w2 must stay standby and healthy.
	done2, stopW2, markW2Exited := startWorker(w2)

	standbyStart := time.Now()
	standbyDeadline := standbyStart.Add(5 * time.Second)
	for time.Now().Before(standbyDeadline) {
		select {
		case err := <-done2:
			markW2Exited()
			t.Fatalf("w2 exited before reaching healthy standby (elapsed=%v, role=%q, healthy=%v, err=%v)", time.Since(standbyStart), w2.Role(), w2.Healthy(), err)
		default:
		}
		if w2.Healthy() {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if w2.Role() != worker.RoleStandby || !w2.Healthy() {
		t.Fatalf("w2 state while w1 active (elapsed=%v): role=%q healthy=%v, want standby/true", time.Since(standbyStart), w2.Role(), w2.Healthy())
	}

	// Verify replay and rebuild-rollups fail fast while leader holds lock.
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn for lock check: %v", err)
	}
	_, replayErr := worker.ReplayWithConn(ctx, conn.Conn(), cln, worker.ReplayOptions{FromID: 1, BatchSize: 100}, nil)
	_, rebuildErr := worker.RebuildRollupsWithConn(ctx, conn.Conn(), worker.RebuildRollupsOptions{
		From: now.UTC().Truncate(24 * time.Hour),
		To:   now.UTC().Truncate(24*time.Hour).AddDate(0, 0, 1),
	}, nil)
	conn.Release()
	if !errors.Is(replayErr, worker.ErrWorkerLeaderActive) || !errors.Is(rebuildErr, worker.ErrWorkerLeaderActive) {
		t.Fatalf("expected ErrWorkerLeaderActive, got replay=%v rebuild=%v", replayErr, rebuildErr)
	}

	// Stop w1 -> w2 must take over as leader.
	stopW1()

	failoverDeadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(failoverDeadline) {
		if w2.Role() == worker.RoleLeader {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if w2.Role() != worker.RoleLeader {
		t.Fatalf("w2 failed to take over leadership, role=%q", w2.Role())
	}

	stopW2()

	// Verify cleaned_events contents (1 deduplicated page_view + 1 clock_skewed mobile event).
	var cleanCount, skewedCount, dlqCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*), COUNT(*) FILTER (WHERE clock_skewed) FROM cleaned_events`).Scan(&cleanCount, &skewedCount); err != nil {
		t.Fatalf("query cleaned_events: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM raw_event_dead_letters WHERE error_code = $1`, cleaner.ErrCodeInvalidTimestampRange).Scan(&dlqCount); err != nil {
		t.Fatalf("query dead letters: %v", err)
	}
	if cleanCount != 2 || skewedCount != 1 || dlqCount != 1 {
		t.Fatalf("counts: cleaned=%d skewed=%d dlq=%d, want 2/1/1", cleanCount, skewedCount, dlqCount)
	}

	// Verify incremental rollups include deduplicated page_view (=1) and clock-skewed skewed_ev (=1).
	var hourlyTotal, dailyTotal int64
	if err := pool.QueryRow(ctx, `SELECT COALESCE(SUM(event_count), 0) FROM rollups_hourly`).Scan(&hourlyTotal); err != nil {
		t.Fatalf("query rollups_hourly: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT COALESCE(SUM(event_count), 0) FROM rollups_daily`).Scan(&dailyTotal); err != nil {
		t.Fatalf("query rollups_daily: %v", err)
	}
	if hourlyTotal != 2 || dailyTotal != 2 {
		t.Fatalf("rollup totals after worker: hourly=%d daily=%d, want 2/2", hourlyTotal, dailyTotal)
	}

	// Verify checkpoint advanced.
	var lastRawID int64
	if err := pool.QueryRow(ctx, `SELECT last_raw_id FROM worker_checkpoints WHERE consumer_name = $1`, worker.ConsumerName).Scan(&lastRawID); err != nil {
		t.Fatalf("query checkpoint: %v", err)
	}
	if lastRawID < 4 {
		t.Fatalf("checkpoint last_raw_id = %d, want >= 4", lastRawID)
	}

	// Test ReplayWithConn when no leader is active:
	// Clear cleaned_events & rollups, seed stale DLQ, run replay -> restores cleaned_events + rollups.
	// Running replay a second time must NOT double-count rollups.
	if _, err := pool.Exec(ctx, `DELETE FROM cleaned_events`); err != nil {
		t.Fatalf("clear cleaned_events: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM rollups_hourly`); err != nil {
		t.Fatalf("clear rollups_hourly: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM rollups_daily`); err != nil {
		t.Fatalf("clear rollups_daily: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO raw_event_dead_letters (raw_id, received_at, error_code, error_detail, raw_event, client_ts_ms, raw_payload)
		VALUES (1, $1, 'STALE_ERR', 'stale', 'page_view', $2, '{}'::bytea)
		ON CONFLICT (raw_id) DO NOTHING
	`, now, now.UnixMilli()); err != nil {
		t.Fatalf("seed stale dlq: %v", err)
	}

	conn2, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn for replay: %v", err)
	}
	defer conn2.Release()

	res, err := worker.ReplayWithConn(ctx, conn2.Conn(), cln, worker.ReplayOptions{FromID: 1, ToID: 100, BatchSize: 2}, nil)
	if err != nil {
		t.Fatalf("ReplayWithConn failed: %v", err)
	}
	if res.ScannedRows != 4 || res.CleanedRows != 2 || res.InsertedRows != 2 || res.DeadLetterRows != 1 || res.ClearedDLQRows != 1 {
		t.Fatalf("unexpected replay result: %+v", res)
	}

	// Re-run replay immediately -> ON CONFLICT DO NOTHING RETURNING returns 0 rows, so rollups remain 2.
	res2, err := worker.ReplayWithConn(ctx, conn2.Conn(), cln, worker.ReplayOptions{FromID: 1, ToID: 100, BatchSize: 2}, nil)
	if err != nil {
		t.Fatalf("second ReplayWithConn failed: %v", err)
	}
	if res2.CleanedRows != 2 || res2.InsertedRows != 0 {
		t.Fatalf("second idempotent replay CleanedRows=%d InsertedRows=%d, want 2/0", res2.CleanedRows, res2.InsertedRows)
	}
	if err := pool.QueryRow(ctx, `SELECT COALESCE(SUM(event_count), 0) FROM rollups_hourly`).Scan(&hourlyTotal); err != nil {
		t.Fatalf("query rollups_hourly after replay: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT COALESCE(SUM(event_count), 0) FROM rollups_daily`).Scan(&dailyTotal); err != nil {
		t.Fatalf("query rollups_daily after replay: %v", err)
	}
	if hourlyTotal != 2 || dailyTotal != 2 {
		t.Fatalf("rollup totals after idempotent replay: hourly=%d daily=%d, want 2/2", hourlyTotal, dailyTotal)
	}

	var afterRawID int64
	if err := pool.QueryRow(ctx, `SELECT last_raw_id FROM worker_checkpoints WHERE consumer_name = $1`, worker.ConsumerName).Scan(&afterRawID); err != nil {
		t.Fatalf("query checkpoint after replay: %v", err)
	}
	if afterRawID != lastRawID {
		t.Fatalf("replay modified checkpoint: got %d, want %d", afterRawID, lastRawID)
	}
}

func TestRebuildRollupsFromCleanedEvents(t *testing.T) {
	pool, _, _ := openWorkerTestPool(t)
	ctx := context.Background()

	now := time.Now().UTC()
	d1 := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	d2 := d1.AddDate(0, 0, 1)
	d3 := d1.AddDate(0, 0, 2)

	// Ensure partitions exist for d1..d3 (already covered by openWorkerTestPool lookahead=2).
	t1a := d1.Add(2*time.Hour + 15*time.Minute)
	t1b := d1.Add(2*time.Hour + 45*time.Minute)
	t2a := d2.Add(5 * time.Hour)

	_, err := pool.Exec(ctx, `
		INSERT INTO cleaned_events (event_day, canonical_hash, raw_id, event, app, client_ts_ms, received_at, clock_skewed, payload) VALUES
			($1, 'v1:h1', 1, 'pv', '', $2, $3, false, '{}'::jsonb),
			($1, 'v1:h2', 2, 'pv', '', $4, $5, true, '{}'::jsonb),
			($6, 'v1:h3', 3, 'click', 'web', $7, $8, false, '{}'::jsonb)
	`, d1, t1a.UnixMilli(), t1a, t1b.UnixMilli(), t1b, d2, t2a.UnixMilli(), t2a)
	if err != nil {
		t.Fatalf("seed cleaned_events: %v", err)
	}

	// Seed stale wrong rollup rows for d1 and d2.
	_, err = pool.Exec(ctx, `
		INSERT INTO rollups_daily (bucket_date, app, event, event_count) VALUES ($1, 'stale', 'old', 999)
	`, d1)
	if err != nil {
		t.Fatalf("seed stale daily: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO rollups_hourly (bucket_utc, app, event, event_count) VALUES ($1, 'stale', 'old', 999)
	`, d1.Add(3*time.Hour))
	if err != nil {
		t.Fatalf("seed stale hourly: %v", err)
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn: %v", err)
	}
	defer conn.Release()

	res, err := worker.RebuildRollupsWithConn(ctx, conn.Conn(), worker.RebuildRollupsOptions{
		From: d1,
		To:   d3,
	}, nil)
	if err != nil {
		t.Fatalf("RebuildRollupsWithConn: %v", err)
	}
	if res.DaysProcessed != 2 || res.DailyRows != 2 || res.HourlyRows != 2 {
		t.Fatalf("unexpected rebuild result: %+v", res)
	}

	var d1Count, d2Count, staleCount int64
	if err := pool.QueryRow(ctx, `SELECT event_count FROM rollups_daily WHERE bucket_date=$1 AND app='' AND event='pv'`, d1).Scan(&d1Count); err != nil {
		t.Fatalf("query d1 daily: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT event_count FROM rollups_daily WHERE bucket_date=$1 AND app='web' AND event='click'`, d2).Scan(&d2Count); err != nil {
		t.Fatalf("query d2 daily: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM rollups_daily WHERE app='stale'`).Scan(&staleCount); err != nil {
		t.Fatalf("query stale daily: %v", err)
	}
	if d1Count != 2 || d2Count != 1 || staleCount != 0 {
		t.Fatalf("rebuilt daily counts: d1=%d d2=%d stale=%d, want 2/1/0", d1Count, d2Count, staleCount)
	}
}
