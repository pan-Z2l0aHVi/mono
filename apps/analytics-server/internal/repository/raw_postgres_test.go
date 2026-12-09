package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/domain"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

func openTestSchemaPool(t *testing.T) (*pgxpool.Pool, string) {
	t.Helper()

	baseURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if baseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	schemaName := fmt.Sprintf("test_analytics_%d", time.Now().UnixNano())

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
	poolCfg.MaxConns = 4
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

	return pool, schemaName
}

func TestPgRawStoreContract(t *testing.T) {
	runRawEventStoreContract(t, func(t *testing.T) RawEventStore {
		t.Helper()
		pool, _ := openTestSchemaPool(t)
		return NewPgRawStore(pool)
	})
}

func TestPgRawStorePreservesExactPayloadBytesAndMetadata(t *testing.T) {
	pool, _ := openTestSchemaPool(t)
	store := NewPgRawStore(pool)
	defer func() { _ = store.Close(context.Background()) }()

	rawJSON := `{"z":1, "num": 1.0000000000000001, "a":"hello"}`
	now := time.Now().UTC().Truncate(time.Millisecond)

	err := store.AppendBatch(context.Background(), []domain.RawEvent{
		{
			Event:      "precision_test",
			Timestamp:  now.UnixMilli(),
			Payload:    json.RawMessage(rawJSON),
			ReceivedAt: now,
			RequestID:  "req-bytes-1",
		},
	})
	if err != nil {
		t.Fatalf("AppendBatch failed: %v", err)
	}

	var gotEvent, gotReqID string
	var gotTS int64
	var gotPayload []byte
	var gotReceivedAt time.Time
	err = pool.QueryRow(context.Background(), `
		SELECT event, client_ts_ms, payload, received_at, request_id
		FROM raw_events
		WHERE request_id = $1
	`, "req-bytes-1").Scan(&gotEvent, &gotTS, &gotPayload, &gotReceivedAt, &gotReqID)
	if err != nil {
		t.Fatalf("query raw_events failed: %v", err)
	}

	if gotEvent != "precision_test" || gotTS != now.UnixMilli() || gotReqID != "req-bytes-1" {
		t.Fatalf("unexpected row fields: event=%q ts=%d req=%q", gotEvent, gotTS, gotReqID)
	}
	if string(gotPayload) != rawJSON {
		t.Fatalf("payload bytes altered: got %q, want %q", string(gotPayload), rawJSON)
	}
	if !gotReceivedAt.UTC().Equal(now) {
		t.Fatalf("received_at = %v, want %v", gotReceivedAt.UTC(), now)
	}
}
