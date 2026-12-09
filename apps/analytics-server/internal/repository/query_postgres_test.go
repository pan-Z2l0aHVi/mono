package repository_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/repository/migrations"
)

func TestCursorEncodeDecode(t *testing.T) {
	rc := repository.RollupCursor{
		Bucket: time.Date(2026, 12, 9, 14, 0, 0, 0, time.FixedZone("JST", 9*3600)),
		App:    "web",
		Event:  "page_view",
	}
	enc, err := repository.EncodeRollupCursor(rc)
	if err != nil {
		t.Fatalf("EncodeRollupCursor: %v", err)
	}
	dec, err := repository.DecodeRollupCursor(enc, repository.Granularity1h)
	if err != nil {
		t.Fatalf("DecodeRollupCursor(1h): %v", err)
	}
	if !dec.Bucket.Equal(rc.Bucket.UTC()) || dec.App != "web" || dec.Event != "page_view" {
		t.Fatalf("decoded rollup cursor = %+v", dec)
	}
	if _, err := repository.DecodeRollupCursor(enc, repository.Granularity1d); !errors.Is(err, repository.ErrInvalidCursor) {
		t.Fatalf("expected ErrInvalidCursor for non-midnight 1d cursor, got %v", err)
	}

	ec := repository.EventCursor{ClientTSMs: 1765274758000, CanonicalHash: "v1:abc"}
	encE, err := repository.EncodeEventCursor(ec)
	if err != nil {
		t.Fatalf("EncodeEventCursor: %v", err)
	}
	decE, err := repository.DecodeEventCursor(encE)
	if err != nil {
		t.Fatalf("DecodeEventCursor: %v", err)
	}
	if decE.ClientTSMs != ec.ClientTSMs || decE.CanonicalHash != ec.CanonicalHash {
		t.Fatalf("decoded event cursor = %+v", decE)
	}
}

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

func TestPgQueryStoreRollupsAndEventsPagination(t *testing.T) {
	pool := openQueryTestPool(t)
	ctx := context.Background()
	store := repository.NewPgQueryStore(pool)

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

	// Paginate 1h rollups with limit=2.
	page1, err := store.QueryRollups(ctx, repository.RollupFilter{
		Granularity: repository.Granularity1h,
		From:        h1,
		To:          h2.Add(time.Hour),
		Limit:       2,
	})
	if err != nil {
		t.Fatalf("QueryRollups(1h) page1: %v", err)
	}
	if len(page1.Items) != 2 || page1.NextCursor == "" {
		t.Fatalf("unexpected page1: %+v", page1)
	}
	cur1, err := repository.DecodeRollupCursor(page1.NextCursor, repository.Granularity1h)
	if err != nil {
		t.Fatalf("decode page1 cursor: %v", err)
	}
	page2, err := store.QueryRollups(ctx, repository.RollupFilter{
		Granularity: repository.Granularity1h,
		From:        h1,
		To:          h2.Add(time.Hour),
		Limit:       2,
		Cursor:      cur1,
	})
	if err != nil {
		t.Fatalf("QueryRollups(1h) page2: %v", err)
	}
	if len(page2.Items) != 1 || page2.NextCursor != "" || page2.Items[0].Event != "pv" || page2.Items[0].App != "web" {
		t.Fatalf("unexpected page2: %+v", page2)
	}

	// Filter 1d rollups by explicit empty app="".
	emptyApp := ""
	dailyEmptyApp, err := store.QueryRollups(ctx, repository.RollupFilter{
		Granularity: repository.Granularity1d,
		From:        d1,
		To:          d2.AddDate(0, 0, 1),
		App:         &emptyApp,
		Limit:       10,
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
	t3 := time.Date(2026, 12, 9, 1, 15, 0, 0, time.UTC) // same ts, different hash
	_, err = pool.Exec(ctx, `
		INSERT INTO cleaned_events (event_day, canonical_hash, raw_id, event, app, client_ts_ms, received_at, clock_skewed, payload) VALUES
			($1, 'v1:aaa', 1, 'pv', '', $2, $3, false, '{"k":1}'::jsonb),
			($4, 'v1:bbb', 2, 'pv', 'web', $5, $6, true, '{"app":"web"}'::jsonb),
			($4, 'v1:ccc', 3, 'click', 'web', $5, $6, false, '{"app":"web"}'::jsonb)
	`, d1, t1.UnixMilli(), t1, d2, t2.UnixMilli(), t2)
	if err != nil {
		t.Fatalf("seed cleaned_events: %v", err)
	}
	_ = t3

	evPage1, err := store.QueryEvents(ctx, repository.EventFilter{
		From:  t1,
		To:    t2.Add(time.Minute),
		Limit: 2,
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

	evCur, err := repository.DecodeEventCursor(evPage1.NextCursor)
	if err != nil {
		t.Fatalf("decode evPage1 cursor: %v", err)
	}
	evPage2, err := store.QueryEvents(ctx, repository.EventFilter{
		From:   t1,
		To:     t2.Add(time.Minute),
		Limit:  2,
		Cursor: evCur,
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

	skewTrue := true
	skewedOnly, err := store.QueryEvents(ctx, repository.EventFilter{
		From:        t1,
		To:          t2.Add(time.Minute),
		ClockSkewed: &skewTrue,
		Limit:       10,
	})
	if err != nil {
		t.Fatalf("QueryEvents skewed: %v", err)
	}
	if len(skewedOnly.Items) != 1 || skewedOnly.Items[0].CanonicalHash != "v1:bbb" {
		t.Fatalf("unexpected skewedOnly: %+v", skewedOnly)
	}
}

func TestCeilUnixMilli(t *testing.T) {
	t.Parallel()

	exact := time.Date(2026, 12, 1, 0, 0, 0, 500_000_000, time.UTC)
	if got, want := repository.CeilUnixMilli(exact), exact.UnixMilli(); got != want {
		t.Fatalf("exact ms: got %d, want %d", got, want)
	}

	subLow := time.Date(2026, 12, 1, 0, 0, 0, 500_000_001, time.UTC)
	if got, want := repository.CeilUnixMilli(subLow), exact.UnixMilli()+1; got != want {
		t.Fatalf("sub-ms +1ns: got %d, want %d", got, want)
	}

	subHigh := time.Date(2026, 12, 1, 0, 0, 0, 500_999_999, time.UTC)
	if got, want := repository.CeilUnixMilli(subHigh), exact.UnixMilli()+1; got != want {
		t.Fatalf("sub-ms +999999ns: got %d, want %d", got, want)
	}
}
