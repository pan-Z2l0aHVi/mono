// cspell:ignore timestamptz
package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type PgQueryStore struct {
	pool *pgxpool.Pool
}

func NewPgQueryStore(pool *pgxpool.Pool) *PgQueryStore {
	return &PgQueryStore{pool: pool}
}

func (s *PgQueryStore) QueryRollups(ctx context.Context, filter RollupFilter) (RollupPage, error) {
	var (
		table     string
		bucketCol string
		cast      string
		formatFn  func(time.Time) string
	)

	switch filter.Granularity {
	case Granularity1h:
		table = "rollups_hourly"
		bucketCol = "bucket_utc"
		cast = "timestamptz"
		formatFn = func(t time.Time) string { return t.UTC().Format(time.RFC3339) }
	case Granularity1d:
		table = "rollups_daily"
		bucketCol = "bucket_date"
		cast = "date"
		formatFn = func(t time.Time) string { return t.UTC().Format("2006-01-02") }
	default:
		return RollupPage{}, fmt.Errorf("unsupported rollup granularity %q", filter.Granularity)
	}

	args := []any{filter.From.UTC(), filter.To.UTC()}
	var where strings.Builder
	fmt.Fprintf(&where, "%s >= $1::%s AND %s < $2::%s", bucketCol, cast, bucketCol, cast)

	if filter.App != nil {
		args = append(args, *filter.App)
		fmt.Fprintf(&where, " AND app = $%d", len(args))
	}
	if filter.Event != nil {
		args = append(args, *filter.Event)
		fmt.Fprintf(&where, " AND event = $%d", len(args))
	}
	if filter.Cursor != nil {
		args = append(args, filter.Cursor.Bucket.UTC(), filter.Cursor.App, filter.Cursor.Event)
		idx := len(args) - 2
		fmt.Fprintf(&where, " AND (%s, app, event) > ($%d::%s, $%d, $%d)", bucketCol, idx, cast, idx+1, idx+2)
	}

	limit := filter.Limit
	if limit <= 0 {
		limit = 500
	}
	args = append(args, limit+1)
	limitIdx := len(args)

	query := fmt.Sprintf(`
		SELECT %s, app, event, event_count
		FROM %s
		WHERE %s
		ORDER BY %s ASC, app ASC, event ASC
		LIMIT $%d
	`, bucketCol, table, where.String(), bucketCol, limitIdx)

	pgRows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return RollupPage{}, fmt.Errorf("query %s: %w", table, err)
	}
	defer pgRows.Close()

	type rawRollupRow struct {
		bucket time.Time
		item   RollupItem
	}
	rows := make([]rawRollupRow, 0, limit+1)
	for pgRows.Next() {
		var bucket time.Time
		var item RollupItem
		if err := pgRows.Scan(&bucket, &item.App, &item.Event, &item.EventCount); err != nil {
			return RollupPage{}, fmt.Errorf("scan %s row: %w", table, err)
		}
		item.Bucket = formatFn(bucket)
		rows = append(rows, rawRollupRow{bucket: bucket.UTC(), item: item})
	}
	if err := pgRows.Err(); err != nil {
		return RollupPage{}, fmt.Errorf("iterate %s rows: %w", table, err)
	}

	var nextCursor string
	if len(rows) > limit {
		last := rows[limit-1]
		encoded, err := EncodeRollupCursor(RollupCursor{
			Bucket: last.bucket,
			App:    last.item.App,
			Event:  last.item.Event,
		})
		if err != nil {
			return RollupPage{}, err
		}
		nextCursor = encoded
		rows = rows[:limit]
	}

	items := make([]RollupItem, len(rows))
	for i, r := range rows {
		items[i] = r.item
	}
	return RollupPage{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (s *PgQueryStore) QueryEvents(ctx context.Context, filter EventFilter) (EventPage, error) {
	fromMs := CeilUnixMilli(filter.From.UTC())
	toMs := CeilUnixMilli(filter.To.UTC())

	upperBoundMs := toMs - 1
	if filter.Cursor != nil && filter.Cursor.ClientTSMs < upperBoundMs {
		upperBoundMs = filter.Cursor.ClientTSMs
	}
	if upperBoundMs < fromMs {
		return EventPage{Items: []EventItem{}}, nil
	}

	fromTime := time.UnixMilli(fromMs).UTC()
	fromDay := time.Date(fromTime.Year(), fromTime.Month(), fromTime.Day(), 0, 0, 0, 0, time.UTC)
	upperTime := time.UnixMilli(upperBoundMs).UTC()
	toDay := time.Date(upperTime.Year(), upperTime.Month(), upperTime.Day(), 0, 0, 0, 0, time.UTC)

	args := []any{fromDay, toDay, fromMs, toMs}
	var where strings.Builder
	where.WriteString("event_day >= $1::date AND event_day <= $2::date AND client_ts_ms >= $3 AND client_ts_ms < $4")

	if filter.App != nil {
		args = append(args, *filter.App)
		fmt.Fprintf(&where, " AND app = $%d", len(args))
	}
	if filter.Event != nil {
		args = append(args, *filter.Event)
		fmt.Fprintf(&where, " AND event = $%d", len(args))
	}
	if filter.ClockSkewed != nil {
		args = append(args, *filter.ClockSkewed)
		fmt.Fprintf(&where, " AND clock_skewed = $%d", len(args))
	}
	if filter.Cursor != nil {
		args = append(args, filter.Cursor.ClientTSMs, filter.Cursor.CanonicalHash)
		idx := len(args) - 1
		fmt.Fprintf(&where, " AND (client_ts_ms, canonical_hash) < ($%d, $%d)", idx, idx+1)
	}

	limit := filter.Limit
	if limit <= 0 {
		limit = 50
	}
	args = append(args, limit+1)
	limitIdx := len(args)

	query := fmt.Sprintf(`
		SELECT event_day, canonical_hash, raw_id, event, app,
		       client_ts_ms, received_at, clock_skewed, payload, cleaned_at
		FROM cleaned_events
		WHERE %s
		ORDER BY client_ts_ms DESC, canonical_hash DESC
		LIMIT $%d
	`, where.String(), limitIdx)

	pgRows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return EventPage{}, fmt.Errorf("query cleaned_events: %w", err)
	}
	defer pgRows.Close()

	items := make([]EventItem, 0, limit+1)
	for pgRows.Next() {
		var (
			eventDay   time.Time
			item       EventItem
			payloadRaw []byte
			receivedAt time.Time
			cleanedAt  time.Time
		)
		if err := pgRows.Scan(
			&eventDay,
			&item.CanonicalHash,
			&item.RawID,
			&item.Event,
			&item.App,
			&item.ClientTSMs,
			&receivedAt,
			&item.ClockSkewed,
			&payloadRaw,
			&cleanedAt,
		); err != nil {
			return EventPage{}, fmt.Errorf("scan cleaned_events row: %w", err)
		}
		item.EventDay = eventDay.UTC().Format("2006-01-02")
		item.ReceivedAt = receivedAt.UTC()
		item.CleanedAt = cleanedAt.UTC()
		item.Payload = json.RawMessage(payloadRaw)
		items = append(items, item)
	}
	if err := pgRows.Err(); err != nil {
		return EventPage{}, fmt.Errorf("iterate cleaned_events rows: %w", err)
	}

	var nextCursor string
	if len(items) > limit {
		last := items[limit-1]
		encoded, err := EncodeEventCursor(EventCursor{
			ClientTSMs:    last.ClientTSMs,
			CanonicalHash: last.CanonicalHash,
		})
		if err != nil {
			return EventPage{}, err
		}
		nextCursor = encoded
		items = items[:limit]
	}

	return EventPage{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func CeilUnixMilli(t time.Time) int64 {
	ms := t.UnixMilli()
	if t.Nanosecond()%int(time.Millisecond) > 0 {
		return ms + 1
	}
	return ms
}
