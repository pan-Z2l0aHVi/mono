package query

import (
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/analytics-server/internal/cleaner"
)

const (
	maxRollup1hSpan = 31 * 24 * time.Hour
	maxRollup1dSpan = 366 * 24 * time.Hour
	maxEventSpan    = 7 * 24 * time.Hour
)

type rollupWindow struct {
	from    time.Time
	to      time.Time
	fromOut string
	toOut   string
}

func parseRollupWindow(granularity RollupGranularity, fromRaw, toRaw string) (rollupWindow, error) {
	if fromRaw == "" || toRaw == "" {
		return rollupWindow{}, invalidQuery("from and to are required")
	}

	switch granularity {
	case Granularity1h:
		from, err := time.Parse(time.RFC3339Nano, fromRaw)
		if err != nil {
			return rollupWindow{}, invalidQuery("from must be RFC3339 timestamp for 1h granularity")
		}
		to, err := time.Parse(time.RFC3339Nano, toRaw)
		if err != nil {
			return rollupWindow{}, invalidQuery("to must be RFC3339 timestamp for 1h granularity")
		}
		from = from.UTC()
		to = to.UTC()
		if from.Minute() != 0 || from.Second() != 0 || from.Nanosecond() != 0 {
			return rollupWindow{}, invalidQuery("from must align to an exact UTC hour for 1h granularity")
		}
		if to.Minute() != 0 || to.Second() != 0 || to.Nanosecond() != 0 {
			return rollupWindow{}, invalidQuery("to must align to an exact UTC hour for 1h granularity")
		}
		if !from.Before(to) {
			return rollupWindow{}, invalidQuery("from must be strictly before to")
		}
		if to.Sub(from) > maxRollup1hSpan {
			return rollupWindow{}, invalidQuery("time range for 1h granularity must not exceed 31 days")
		}
		return rollupWindow{
			from:    from,
			to:      to,
			fromOut: from.Format(time.RFC3339),
			toOut:   to.Format(time.RFC3339),
		}, nil

	case Granularity1d:
		from, err := time.Parse("2006-01-02", fromRaw)
		if err != nil {
			return rollupWindow{}, invalidQuery("from must be YYYY-MM-DD for 1d granularity")
		}
		to, err := time.Parse("2006-01-02", toRaw)
		if err != nil {
			return rollupWindow{}, invalidQuery("to must be YYYY-MM-DD for 1d granularity")
		}
		from = from.UTC()
		to = to.UTC()
		if !from.Before(to) {
			return rollupWindow{}, invalidQuery("from must be strictly before to")
		}
		if to.Sub(from) > maxRollup1dSpan {
			return rollupWindow{}, invalidQuery("time range for 1d granularity must not exceed 366 days")
		}
		return rollupWindow{
			from:    from,
			to:      to,
			fromOut: from.Format("2006-01-02"),
			toOut:   to.Format("2006-01-02"),
		}, nil

	default:
		return rollupWindow{}, invalidQuery("granularity must be 1h or 1d")
	}
}

func parseEventWindow(fromRaw, toRaw string) (time.Time, time.Time, error) {
	if fromRaw == "" || toRaw == "" {
		return time.Time{}, time.Time{}, invalidQuery("from and to are required")
	}
	from, err := time.Parse(time.RFC3339Nano, fromRaw)
	if err != nil {
		return time.Time{}, time.Time{}, invalidQuery("from must be RFC3339 timestamp")
	}
	to, err := time.Parse(time.RFC3339Nano, toRaw)
	if err != nil {
		return time.Time{}, time.Time{}, invalidQuery("to must be RFC3339 timestamp")
	}
	from = from.UTC()
	to = to.UTC()
	if !from.Before(to) {
		return time.Time{}, time.Time{}, invalidQuery("from must be strictly before to")
	}
	if to.Sub(from) > maxEventSpan {
		return time.Time{}, time.Time{}, invalidQuery("time range for events must not exceed 7 days")
	}
	return from, to, nil
}

type eventScanWindow struct {
	fromDay time.Time
	toDay   time.Time
	fromMs  int64
	toMs    int64
	empty   bool
}

func computeEventScanWindow(from, to time.Time, cursor *eventCursor) eventScanWindow {
	fromMs := ceilUnixMilli(from.UTC())
	toMs := ceilUnixMilli(to.UTC())

	upperBoundMs := toMs - 1
	if cursor != nil && cursor.ClientTSMs < upperBoundMs {
		upperBoundMs = cursor.ClientTSMs
	}
	if upperBoundMs < fromMs {
		return eventScanWindow{empty: true}
	}

	return eventScanWindow{
		fromDay: cleaner.UTCDay(fromMs),
		toDay:   cleaner.UTCDay(upperBoundMs),
		fromMs:  fromMs,
		toMs:    toMs,
	}
}

func ceilUnixMilli(t time.Time) int64 {
	ms := t.UnixMilli()
	if t.Nanosecond()%int(time.Millisecond) > 0 {
		return ms + 1
	}
	return ms
}
