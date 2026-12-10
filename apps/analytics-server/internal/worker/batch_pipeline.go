// cspell:ignore bytea jsonb timestamptz
package worker

import (
	"context"
	"fmt"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
)

type batchStats struct {
	Scanned          int64
	CandidateCleaned int64
	InsertedCleaned  int64
	DeadLetters      int64
	ClearedDLQ       int64
}

type batchPipeline struct {
	cleaner *cleaner.Cleaner
}

func newBatchPipeline(cln *cleaner.Cleaner) *batchPipeline {
	return &batchPipeline{cleaner: cln}
}

// processTx executes the unified Raw Event -> Cleaned Event -> Rollup / Dead Letter
// transactional pipeline on rows within an open pgx.Tx. When clearStaleDLQ is true
// (replay mode), raw rows that succeeded cleaning also clear any stale dead-letter entries.
func (p *batchPipeline) processTx(ctx context.Context, tx pgx.Tx, rows []cleaner.RawRow, clearStaleDLQ bool) (batchStats, error) {
	if len(rows) == 0 {
		return batchStats{}, nil
	}

	cleaned, deadLetters := cleanAndPreDedupe(p.cleaner, rows)
	insertedCount, err := insertCleanedAndRollupsBatch(ctx, tx, cleaned)
	if err != nil {
		return batchStats{}, fmt.Errorf("insert cleaned_events and rollups: %w", err)
	}

	var clearedDLQ int64
	if clearStaleDLQ {
		succeededIDs := collectSucceededRawIDs(rows, deadLetters)
		if len(succeededIDs) > 0 {
			tag, err := tx.Exec(ctx, `DELETE FROM raw_event_dead_letters WHERE raw_id = ANY($1::bigint[])`, succeededIDs)
			if err != nil {
				return batchStats{}, fmt.Errorf("clear stale dead letters: %w", err)
			}
			clearedDLQ = tag.RowsAffected()
		}
	}

	if err := upsertDeadLettersBatch(ctx, tx, deadLetters); err != nil {
		return batchStats{}, fmt.Errorf("upsert dead letters: %w", err)
	}

	return batchStats{
		Scanned:          int64(len(rows)),
		CandidateCleaned: int64(len(cleaned)),
		InsertedCleaned:  insertedCount,
		DeadLetters:      int64(len(deadLetters)),
		ClearedDLQ:       clearedDLQ,
	}, nil
}

func collectSucceededRawIDs(rows []cleaner.RawRow, deadLetters []cleaner.DeadLetter) []int64 {
	deadIDSet := make(map[int64]struct{}, len(deadLetters))
	for _, dl := range deadLetters {
		deadIDSet[dl.RawID] = struct{}{}
	}
	succeeded := make([]int64, 0, len(rows)-len(deadLetters))
	for _, r := range rows {
		if _, isDead := deadIDSet[r.ID]; !isDead {
			succeeded = append(succeeded, r.ID)
		}
	}
	return succeeded
}

type dedupeKey struct {
	eventDay      string
	canonicalHash string
}

// cleanAndPreDedupe cleans each raw row and deduplicates identical (event_day, canonical_hash)
// entries in memory, deterministically keeping the lowest raw_id.
func cleanAndPreDedupe(cln *cleaner.Cleaner, rows []cleaner.RawRow) ([]cleaner.CleanedEvent, []cleaner.DeadLetter) {
	sorted := make([]cleaner.RawRow, len(rows))
	copy(sorted, rows)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].ID < sorted[j].ID })

	cleaned := make([]cleaner.CleanedEvent, 0, len(sorted))
	deadLetters := make([]cleaner.DeadLetter, 0)
	seen := make(map[dedupeKey]struct{}, len(sorted))

	for _, row := range sorted {
		ev, dl := cln.Clean(row)
		if dl != nil {
			deadLetters = append(deadLetters, *dl)
			continue
		}
		key := dedupeKey{
			eventDay:      ev.EventDay.Format("2006-01-02"),
			canonicalHash: ev.CanonicalHash,
		}
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		cleaned = append(cleaned, ev)
	}
	return cleaned, deadLetters
}

type rollupInput struct {
	ClientTSMs int64
	App        string
	Event      string
}

type rollupKey struct {
	Bucket time.Time
	App    string
	Event  string
}

type rollupRow struct {
	Bucket time.Time
	App    string
	Event  string
	Count  int64
}

func aggregateRollups(inserted []rollupInput) (hourly []rollupRow, daily []rollupRow) {
	hourlyMap := make(map[rollupKey]int64, len(inserted))
	dailyMap := make(map[rollupKey]int64, len(inserted))

	for _, r := range inserted {
		hourBucket := cleaner.UTCHour(r.ClientTSMs)
		dayBucket := cleaner.UTCDay(r.ClientTSMs)
		hourlyMap[rollupKey{Bucket: hourBucket, App: r.App, Event: r.Event}]++
		dailyMap[rollupKey{Bucket: dayBucket, App: r.App, Event: r.Event}]++
	}

	return sortedRollupRows(hourlyMap), sortedRollupRows(dailyMap)
}

func insertCleanedAndRollupsBatch(ctx context.Context, tx pgx.Tx, events []cleaner.CleanedEvent) (int64, error) {
	if len(events) == 0 {
		return 0, nil
	}

	eventDays := make([]time.Time, len(events))
	hashes := make([]string, len(events))
	rawIDs := make([]int64, len(events))
	evNames := make([]string, len(events))
	apps := make([]string, len(events))
	clientTS := make([]int64, len(events))
	receivedAt := make([]time.Time, len(events))
	clockSkewed := make([]bool, len(events))
	payloads := make([][]byte, len(events))

	for i, ev := range events {
		eventDays[i] = ev.EventDay
		hashes[i] = ev.CanonicalHash
		rawIDs[i] = ev.RawID
		evNames[i] = ev.Event
		apps[i] = ev.App
		clientTS[i] = ev.ClientTSMs
		receivedAt[i] = ev.ReceivedAt
		clockSkewed[i] = ev.ClockSkewed
		payloads[i] = ev.Payload
	}

	pgRows, err := tx.Query(ctx, `
		INSERT INTO cleaned_events (
			event_day, canonical_hash, raw_id, event, app,
			client_ts_ms, received_at, clock_skewed, payload
		)
		SELECT *
		FROM UNNEST(
			$1::date[], $2::text[], $3::bigint[], $4::text[], $5::text[],
			$6::bigint[], $7::timestamptz[], $8::boolean[], $9::jsonb[]
		)
		ON CONFLICT (event_day, canonical_hash) DO NOTHING
		RETURNING client_ts_ms, app, event
	`, eventDays, hashes, rawIDs, evNames, apps, clientTS, receivedAt, clockSkewed, payloads)
	if err != nil {
		return 0, err
	}

	inserted := make([]rollupInput, 0, len(events))
	for pgRows.Next() {
		var r rollupInput
		if err := pgRows.Scan(&r.ClientTSMs, &r.App, &r.Event); err != nil {
			pgRows.Close()
			return 0, err
		}
		inserted = append(inserted, r)
	}
	if err := pgRows.Err(); err != nil {
		pgRows.Close()
		return 0, err
	}
	pgRows.Close()

	if err := upsertRollupsBatch(ctx, tx, inserted); err != nil {
		return 0, err
	}
	return int64(len(inserted)), nil
}

func upsertRollupsBatch(ctx context.Context, tx pgx.Tx, inserted []rollupInput) error {
	if len(inserted) == 0 {
		return nil
	}

	hourlyRows, dailyRows := aggregateRollups(inserted)

	hourlyBuckets := make([]time.Time, len(hourlyRows))
	hourlyApps := make([]string, len(hourlyRows))
	hourlyEvents := make([]string, len(hourlyRows))
	hourlyCounts := make([]int64, len(hourlyRows))
	for i, row := range hourlyRows {
		hourlyBuckets[i] = row.Bucket
		hourlyApps[i] = row.App
		hourlyEvents[i] = row.Event
		hourlyCounts[i] = row.Count
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rollups_hourly (bucket_utc, app, event, event_count)
		SELECT *
		FROM UNNEST($1::timestamptz[], $2::text[], $3::text[], $4::bigint[])
		ON CONFLICT (bucket_utc, app, event) DO UPDATE SET
			event_count = rollups_hourly.event_count + EXCLUDED.event_count,
			updated_at  = now()
	`, hourlyBuckets, hourlyApps, hourlyEvents, hourlyCounts); err != nil {
		return fmt.Errorf("upsert rollups_hourly: %w", err)
	}

	dailyBuckets := make([]time.Time, len(dailyRows))
	dailyApps := make([]string, len(dailyRows))
	dailyEvents := make([]string, len(dailyRows))
	dailyCounts := make([]int64, len(dailyRows))
	for i, row := range dailyRows {
		dailyBuckets[i] = row.Bucket
		dailyApps[i] = row.App
		dailyEvents[i] = row.Event
		dailyCounts[i] = row.Count
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO rollups_daily (bucket_date, app, event, event_count)
		SELECT *
		FROM UNNEST($1::date[], $2::text[], $3::text[], $4::bigint[])
		ON CONFLICT (bucket_date, app, event) DO UPDATE SET
			event_count = rollups_daily.event_count + EXCLUDED.event_count,
			updated_at  = now()
	`, dailyBuckets, dailyApps, dailyEvents, dailyCounts); err != nil {
		return fmt.Errorf("upsert rollups_daily: %w", err)
	}

	return nil
}

func sortedRollupRows(m map[rollupKey]int64) []rollupRow {
	rows := make([]rollupRow, 0, len(m))
	for k, count := range m {
		rows = append(rows, rollupRow{
			Bucket: k.Bucket,
			App:    k.App,
			Event:  k.Event,
			Count:  count,
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		if !rows[i].Bucket.Equal(rows[j].Bucket) {
			return rows[i].Bucket.Before(rows[j].Bucket)
		}
		if rows[i].App != rows[j].App {
			return rows[i].App < rows[j].App
		}
		return rows[i].Event < rows[j].Event
	})
	return rows
}

func upsertDeadLettersBatch(ctx context.Context, tx pgx.Tx, deadLetters []cleaner.DeadLetter) error {
	if len(deadLetters) == 0 {
		return nil
	}

	rawIDs := make([]int64, len(deadLetters))
	receivedAt := make([]time.Time, len(deadLetters))
	codes := make([]string, len(deadLetters))
	details := make([]string, len(deadLetters))
	rawEvents := make([]string, len(deadLetters))
	clientTS := make([]int64, len(deadLetters))
	rawPayloads := make([][]byte, len(deadLetters))

	for i, dl := range deadLetters {
		rawIDs[i] = dl.RawID
		receivedAt[i] = dl.ReceivedAt
		codes[i] = dl.ErrorCode
		details[i] = dl.ErrorDetail
		rawEvents[i] = dl.RawEvent
		clientTS[i] = dl.ClientTSMs
		rawPayloads[i] = dl.RawPayload
	}

	_, err := tx.Exec(ctx, `
		INSERT INTO raw_event_dead_letters (
			raw_id, received_at, error_code, error_detail, raw_event, client_ts_ms, raw_payload
		)
		SELECT *
		FROM UNNEST(
			$1::bigint[], $2::timestamptz[], $3::text[], $4::text[], $5::text[], $6::bigint[], $7::bytea[]
		)
		ON CONFLICT (raw_id) DO UPDATE SET
			received_at  = EXCLUDED.received_at,
			error_code   = EXCLUDED.error_code,
			error_detail = EXCLUDED.error_detail,
			raw_event    = EXCLUDED.raw_event,
			client_ts_ms = EXCLUDED.client_ts_ms,
			raw_payload  = EXCLUDED.raw_payload,
			failed_at    = now()
	`, rawIDs, receivedAt, codes, details, rawEvents, clientTS, rawPayloads)
	return err
}
