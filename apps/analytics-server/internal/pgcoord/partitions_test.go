// cspell:ignore pgcoord
package pgcoord

import (
	"testing"
	"time"
)

func TestPartitionMonthsAndBoundLiterals(t *testing.T) {
	now := time.Date(2026, 12, 15, 13, 45, 0, 0, time.UTC)
	months := partitionMonths(now, 1, 2)
	if len(months) != 4 {
		t.Fatalf("len(months) = %d, want 4", len(months))
	}

	want := []string{"2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"}
	for i, m := range months {
		if got := m.Format("2006-01-02"); got != want[i] {
			t.Fatalf("month[%d] = %s, want %s", i, got, want[i])
		}
	}

	dateStart, dateEnd := formatBoundLiterals(true, months[1], months[2])
	if dateStart != "'2026-12-01'" || dateEnd != "'2027-01-01'" {
		t.Fatalf("date bounds = (%s, %s)", dateStart, dateEnd)
	}

	tsStart, tsEnd := formatBoundLiterals(false, months[1], months[2])
	if tsStart != "'2026-12-01T00:00:00Z'" || tsEnd != "'2027-01-01T00:00:00Z'" {
		t.Fatalf("timestamp bounds = (%s, %s)", tsStart, tsEnd)
	}
}
