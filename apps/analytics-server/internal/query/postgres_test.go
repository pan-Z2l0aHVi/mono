package query_test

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
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/query"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

func openQueryTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()

	baseURL := strings.TrimSpace(os.Getenv("TEST_DATABASE_URL"))
	if baseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	schemaName := fmt.Sprintf("test_query_%d", time.Now().UnixNano())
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
	poolCfg.MaxConns = 4
	poolCfg.MinConns = 1

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		t.Fatalf("create pgx pool: %v", err)
	}
	t.Cleanup(pool.Close)

	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire conn: %v", err)
	}
	if err := migrations.RunUpWithConn(ctx, conn.Conn(), time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC), 1, 2, nil); err != nil {
		conn.Release()
		t.Fatalf("RunUpWithConn: %v", err)
	}
	conn.Release()

	return pool
}

func ptr(v string) *string { return &v }

func TestPgServiceRollupsAndEventsPagination(t *testing.T) {
	pool := openQueryTestPool(t)
	ctx := context.Background()
	svc := query.NewPgService(pool)

	h1 := time.Date(2026, 12, 8, 22, 0, 0, 0, time.UTC)
	h2 := time.Date(2026, 12, 9, 1, 0, 0, 0, time.UTC)
	d1 := time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC)
	d2 := time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC)

	_, err := pool.Exec(ctx, `
		INSERT INTO rollups_hourly (bucket_utc, app, event, event_count) VALUES
			($1, '', 'pv', 3),
			($1, 'web', 'click', 2),
			($2, 'web', 'pv', 5)
	`, h1, h2)
	if err != nil {
		t.Fatalf("seed rollups_hourly: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO rollups_daily (bucket_date, app, event, event_count) VALUES
			($1, '', 'pv', 3),
			($1, 'web', 'click', 2),
			($2, 'web', 'pv', 5)
	`, d1, d2)
	if err != nil {
		t.Fatalf("seed rollups_daily: %v", err)
	}

	// Paginate 1h rollups with limit=2 using opaque NextCursor.
	page1, err := svc.QueryRollups(ctx, query.RollupRequest{
		Granularity: string(query.Granularity1h),
		From:        h1.Format(time.RFC3339),
		To:          h2.Add(time.Hour).Format(time.RFC3339),
		Limit:       ptr("2"),
	})
	if err != nil {
		t.Fatalf("QueryRollups(1h) page1: %v", err)
	}
	if len(page1.Items) != 2 || page1.NextCursor == "" {
		t.Fatalf("unexpected page1: %+v", page1)
	}
	page2, err := svc.QueryRollups(ctx, query.RollupRequest{
		Granularity: string(query.Granularity1h),
		From:        h1.Format(time.RFC3339),
		To:          h2.Add(time.Hour).Format(time.RFC3339),
		Limit:       ptr("2"),
		Cursor:      ptr(page1.NextCursor),
	})
	if err != nil {
		t.Fatalf("QueryRollups(1h) page2: %v", err)
	}
	if len(page2.Items) != 1 || page2.NextCursor != "" || page2.Items[0].Event != "pv" || page2.Items[0].App != "web" {
		t.Fatalf("unexpected page2: %+v", page2)
	}

	// Filter 1d rollups by explicit empty app="".
	dailyEmptyApp, err := svc.QueryRollups(ctx, query.RollupRequest{
		Granularity: string(query.Granularity1d),
		From:        d1.Format("2006-01-02"),
		To:          d2.AddDate(0, 0, 1).Format("2006-01-02"),
		App:         ptr(""),
		Limit:       ptr("10"),
	})
	if err != nil {
		t.Fatalf("QueryRollups(1d, app=''): %v", err)
	}
	if len(dailyEmptyApp.Items) != 1 || dailyEmptyApp.Items[0].App != "" || dailyEmptyApp.Items[0].EventCount != 3 {
		t.Fatalf("unexpected dailyEmptyApp: %+v", dailyEmptyApp)
	}

	// Seed cleaned_events across 2026-12-08 and 2026-12-09.
	t1 := time.Date(2026, 12, 8, 22, 10, 0, 0, time.UTC)
	t2 := time.Date(2026, 12, 9, 1, 15, 0, 0, time.UTC)
	_, err = pool.Exec(ctx, `
		INSERT INTO cleaned_events (event_day, canonical_hash, raw_id, event, app, client_ts_ms, received_at, clock_skewed, payload) VALUES
			($1, 'v1:aaa', 1, 'pv', '', $2, $3, false, '{"k":1}'::jsonb),
			($4, 'v1:bbb', 2, 'pv', 'web', $5, $6, true, '{"app":"web"}'::jsonb),
			($4, 'v1:ccc', 3, 'click', 'web', $5, $6, false, '{"app":"web"}'::jsonb)
	`, d1, t1.UnixMilli(), t1, d2, t2.UnixMilli(), t2)
	if err != nil {
		t.Fatalf("seed cleaned_events: %v", err)
	}

	evPage1, err := svc.QueryEvents(ctx, query.EventRequest{
		From:  t1.Format(time.RFC3339),
		To:    t2.Add(time.Minute).Format(time.RFC3339),
		Limit: ptr("2"),
	})
	if err != nil {
		t.Fatalf("QueryEvents page1: %v", err)
	}
	if len(evPage1.Items) != 2 || evPage1.NextCursor == "" {
		t.Fatalf("unexpected evPage1: %+v", evPage1)
	}
	// Ordered DESC by (client_ts_ms, canonical_hash): v1:ccc, then v1:bbb.
	if evPage1.Items[0].CanonicalHash != "v1:ccc" || evPage1.Items[1].CanonicalHash != "v1:bbb" {
		t.Fatalf("unexpected evPage1 order: %+v", evPage1.Items)
	}

	evPage2, err := svc.QueryEvents(ctx, query.EventRequest{
		From:   t1.Format(time.RFC3339),
		To:     t2.Add(time.Minute).Format(time.RFC3339),
		Limit:  ptr("2"),
		Cursor: ptr(evPage1.NextCursor),
	})
	if err != nil {
		t.Fatalf("QueryEvents page2: %v", err)
	}
	if len(evPage2.Items) != 1 || evPage2.NextCursor != "" || evPage2.Items[0].CanonicalHash != "v1:aaa" {
		t.Fatalf("unexpected evPage2: %+v", evPage2)
	}
	var payloadMap map[string]any
	if err := json.Unmarshal(evPage2.Items[0].Payload, &payloadMap); err != nil || payloadMap["k"] != float64(1) {
		t.Fatalf("unexpected payload in evPage2: %s", string(evPage2.Items[0].Payload))
	}

	skewedOnly, err := svc.QueryEvents(ctx, query.EventRequest{
		From:        t1.Format(time.RFC3339),
		To:          t2.Add(time.Minute).Format(time.RFC3339),
		ClockSkewed: ptr("true"),
		Limit:       ptr("10"),
	})
	if err != nil {
		t.Fatalf("QueryEvents skewed: %v", err)
	}
	if len(skewedOnly.Items) != 1 || skewedOnly.Items[0].CanonicalHash != "v1:bbb" {
		t.Fatalf("unexpected skewedOnly: %+v", skewedOnly)
	}
}
