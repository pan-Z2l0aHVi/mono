// cspell:ignore pgcoord
package migrations_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/pgcoord"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

func openMigrationTestConn(t *testing.T) (*pgx.Conn, string, string) {
	t.Helper()

	baseURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if baseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	schemaName := fmt.Sprintf("test_mig_%d", time.Now().UnixNano())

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

	cfg, err := pgx.ParseConfig(baseURL)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	if cfg.RuntimeParams == nil {
		cfg.RuntimeParams = make(map[string]string)
	}
	cfg.RuntimeParams["search_path"] = schemaName

	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("connect test schema: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(context.Background()) })

	return conn, baseURL, schemaName
}

func TestMigrationsIdempotentAndDefaultPartitionMigration(t *testing.T) {
	conn, baseURL, schemaName := openMigrationTestConn(t)
	ctx := context.Background()

	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	if err := migrations.RunUpWithConn(ctx, conn, now, 1, 2, nil); err != nil {
		t.Fatalf("first RunUpWithConn failed: %v", err)
	}
	if err := migrations.RunUpWithConn(ctx, conn, now, 1, 2, nil); err != nil {
		t.Fatalf("second (idempotent) RunUpWithConn failed: %v", err)
	}

	// Insert rows for 2027-06 (outside lookahead window) so they land in DEFAULT partitions.
	futureTS := time.Date(2027, 6, 15, 8, 30, 0, 0, time.UTC)
	var insertedRawID int64
	err := conn.QueryRow(ctx, `
		INSERT INTO raw_events (event, client_ts_ms, payload, received_at, request_id)
		VALUES ('future_ev', $1, $2, $3, 'req-default')
		RETURNING id
	`, futureTS.UnixMilli(), []byte(`{"app":"web"}`), futureTS).Scan(&insertedRawID)
	if err != nil {
		t.Fatalf("insert into raw_events_default failed: %v", err)
	}

	_, err = conn.Exec(ctx, `
		INSERT INTO cleaned_events (event_day, canonical_hash, raw_id, event, app, client_ts_ms, received_at, clock_skewed, payload)
		VALUES ('2027-06-15', 'v1:abc', $1, 'future_ev', 'web', $2, $3, false, '{"app":"web"}'::jsonb)
	`, insertedRawID, futureTS.UnixMilli(), futureTS)
	if err != nil {
		t.Fatalf("insert into cleaned_events_default failed: %v", err)
	}

	// When WorkerLeaderLockID is held by another connection, !isWorkerLeader EnsurePartitions
	// skips DEFAULT migration gracefully without blocking or failing.
	cfg2, err := pgx.ParseConfig(baseURL)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	if cfg2.RuntimeParams == nil {
		cfg2.RuntimeParams = make(map[string]string)
	}
	cfg2.RuntimeParams["search_path"] = schemaName
	leaderConn, err := pgx.ConnectConfig(ctx, cfg2)
	if err != nil {
		t.Fatalf("connect leaderConn: %v", err)
	}
	defer func() { _ = leaderConn.Close(context.Background()) }()

	if err := pgcoord.WithExclusiveLeaderConnBlocking(ctx, leaderConn, nil, func(lease *pgcoord.LeaderLease) error {
		// Should skip without error when leader holds lock.
		if err := pgcoord.EnsurePartitionsBestEffort(ctx, conn, futureTS, 0, 0, nil); err != nil {
			t.Fatalf("EnsurePartitionsBestEffort non-leader skip failed: %v", err)
		}

		// Now leader executes lease.EnsurePartitions -> must losslessly move DEFAULT rows!
		return lease.EnsurePartitions(ctx, futureTS, 0, 0)
	}); err != nil {
		t.Fatalf("leader EnsurePartitions migration failed: %v", err)
	}

	var defaultRawCount, partRawCount int
	if err := leaderConn.QueryRow(ctx, `SELECT COUNT(*) FROM raw_events_default`).Scan(&defaultRawCount); err != nil {
		t.Fatalf("count raw_events_default: %v", err)
	}
	if err := leaderConn.QueryRow(ctx, `SELECT COUNT(*) FROM raw_events_2027_06 WHERE id = $1`, insertedRawID).Scan(&partRawCount); err != nil {
		t.Fatalf("count raw_events_2027_06: %v", err)
	}
	if defaultRawCount != 0 || partRawCount != 1 {
		t.Fatalf("raw_events migration mismatch: default=%d part=%d", defaultRawCount, partRawCount)
	}

	var defaultCleanCount, partCleanCount int
	if err := leaderConn.QueryRow(ctx, `SELECT COUNT(*) FROM cleaned_events_default`).Scan(&defaultCleanCount); err != nil {
		t.Fatalf("count cleaned_events_default: %v", err)
	}
	if err := leaderConn.QueryRow(ctx, `SELECT COUNT(*) FROM cleaned_events_2027_06 WHERE canonical_hash = 'v1:abc'`).Scan(&partCleanCount); err != nil {
		t.Fatalf("count cleaned_events_2027_06: %v", err)
	}
	if defaultCleanCount != 0 || partCleanCount != 1 {
		t.Fatalf("cleaned_events migration mismatch: default=%d part=%d", defaultCleanCount, partCleanCount)
	}
}
