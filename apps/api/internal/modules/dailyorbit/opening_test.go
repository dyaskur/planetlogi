package dailyorbit

import (
	"context"
	"testing"
	"time"
)

func TestSessionNamesTheNextOpening(t *testing.T) {
	for _, tc := range []struct{ tz, now, date, clock string }{
		{"Asia/Jakarta", "2026-12-31T04:35:00+07:00", "2026-12-31", "06:00"},
		{"Asia/Jakarta", "2026-12-31T12:00:00+07:00", "", ""},
		{"Asia/Jakarta", "2026-12-31T22:30:00+07:00", "2027-01-01", "06:00"},
		{"Asia/Jayapura", "2026-12-31T04:35:00+09:00", "2026-12-31", "06:00"},
	} {
		now, err := time.Parse(time.RFC3339, tc.now)
		if err != nil {
			t.Fatal(err)
		}
		svc := NewService(nil, nil)
		svc.nowClock = func() time.Time { return now }
		view, err := svc.GetToday(context.Background(), "stu-open", 1, tc.tz, "en")
		if err != nil {
			t.Fatal(err)
		}
		if view.IsOpen != (tc.date == "") || view.NextOpenDate != tc.date || view.NextOpenTime != tc.clock {
			t.Errorf("%s %s: open=%v next=%q %q", tc.tz, tc.now, view.IsOpen, view.NextOpenDate, view.NextOpenTime)
		}
	}
}
