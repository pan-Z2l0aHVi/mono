// cspell:ignore bytea
package worker_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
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

func TestCleanWorkerDedupeDeadLetterAndLeaderFailover(t *testing.T) {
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

	ctx1, cancel1 := context.WithCancel(ctx)
	done1 := make(chan error, 1)
	go func() { done1 <- w1.Run(ctx1) }()

	// Wait for w1 to become leader and process rows.
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var cleanCount, dlqCount int
		_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM cleaned_events`).Scan(&cleanCount)
		_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM raw_event_dead_letters`).Scan(&dlqCount)
		if w1.Role() == worker.RoleLeader && cleanCount == 2 && dlqCount == 1 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	if w1.Role() != worker.RoleLeader || !w1.Healthy() {
		cancel1()
		<-done1
		t.Fatalf("w1 state: role=%q healthy=%v, want leader/true", w1.Role(), w1.Healthy())
	}

	// Start w2 while w1 is leader -> w2 must stay standby and healthy.
	ctx2, cancel2 := context.WithCancel(ctx)
	done2 := make(chan error, 1)
	go func() { done2 <- w2.Run(ctx2) }()

	time.Sleep(150 * time.Millisecond)
	if w2.Role() != worker.RoleStandby || !w2.Healthy() {
		cancel1()
		cancel2()
		<-done1
		<-done2
		t.Fatalf("w2 state while w1 active: role=%q healthy=%v, want standby/true", w2.Role(), w2.Healthy())
	}

	// Verify replay fails fast while leader holds lock.
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn for replay check: %v", err)
	}
	_, replayErr := worker.ReplayWithConn(ctx, conn.Conn(), cln, worker.ReplayOptions{FromID: 1, BatchSize: 100}, nil)
	conn.Release()
	if !errors.Is(replayErr, worker.ErrWorkerLeaderActive) {
		cancel1()
		cancel2()
		<-done1
		<-done2
		t.Fatalf("replay while worker active err = %v, want ErrWorkerLeaderActive", replayErr)
	}

	// Stop w1 -> w2 must take over as leader.
	cancel1()
	<-done1

	failoverDeadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(failoverDeadline) {
		if w2.Role() == worker.RoleLeader {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if w2.Role() != worker.RoleLeader {
		cancel2()
		<-done2
		t.Fatalf("w2 failed to take over leadership, role=%q", w2.Role())
	}

	cancel2()
	<-done2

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

	// Verify checkpoint advanced.
	var lastRawID int64
	if err := pool.QueryRow(ctx, `SELECT last_raw_id FROM worker_checkpoints WHERE consumer_name = $1`, worker.ConsumerName).Scan(&lastRawID); err != nil {
		t.Fatalf("query checkpoint: %v", err)
	}
	if lastRawID < 4 {
		t.Fatalf("checkpoint last_raw_id = %d, want >= 4", lastRawID)
	}

	// Test ReplayWithConn when no leader is active:
	// Delete cleaned_events, seed a stale DLQ entry for a valid raw_id=1, run replay -> must restore cleaned_events,
	// clear stale DLQ for raw_id=1, keep DLQ for bad raw_id=3, and NOT alter worker_checkpoints.
	if _, err := pool.Exec(ctx, `DELETE FROM cleaned_events`); err != nil {
		t.Fatalf("clear cleaned_events: %v", err)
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
	if res.ScannedRows != 4 || res.CleanedRows != 2 || res.DeadLetterRows != 1 || res.ClearedDLQRows != 1 {
		t.Fatalf("unexpected replay result: %+v", res)
	}

	var afterRawID int64
	if err := pool.QueryRow(ctx, `SELECT last_raw_id FROM worker_checkpoints WHERE consumer_name = $1`, worker.ConsumerName).Scan(&afterRawID); err != nil {
		t.Fatalf("query checkpoint after replay: %v", err)
	}
	if afterRawID != lastRawID {
		t.Fatalf("replay modified checkpoint: got %d, want %d", afterRawID, lastRawID)
	}
}
