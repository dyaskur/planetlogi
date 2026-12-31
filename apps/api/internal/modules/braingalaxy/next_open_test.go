package braingalaxy

import (
	"testing"
	"time"
)

func TestHubSaysWhenItOpensAgain(t *testing.T) {
	svc := NewService(nil)
	svc.SetParentLimit("stu-school", ParentLimitConfig{AccountType: "SCHOOL", DailyCapMin: 25, StartHour: 8, EndHour: 20, HasWindow: true})
	svc.SetParentLimit("stu-never", ParentLimitConfig{AccountType: "SCHOOL", DailyCapMin: 25, StartHour: 19, EndHour: 20, HasWindow: true})
	jakarta := time.FixedZone("WIB", 7*3600)

	for _, tc := range []struct {
		name, student string
		now           time.Time
		open          bool
		nextDate      string
	}{
		{"before opening", "stu-school", time.Date(2026, 12, 31, 4, 36, 0, 0, jakarta), false, "2026-12-31"},
		{"open", "stu-school", time.Date(2026, 12, 31, 9, 0, 0, 0, jakarta), true, ""},
		{"after the school hours", "stu-school", time.Date(2026, 12, 31, 18, 30, 0, 0, jakarta), false, "2027-01-01"},
		{"no hours left", "stu-never", time.Date(2026, 12, 31, 9, 0, 0, 0, jakarta), false, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc.SetClockForTest(func() time.Time { return tc.now })
			hub, err := svc.GetHubContext(t.Context(), tc.student, "Asia/Jakarta", "id")
			if err != nil {
				t.Fatal(err)
			}
			if hub.IsOpen != tc.open || hub.NextOpenDate != tc.nextDate || (hub.NextOpenAt != nil) != (tc.nextDate != "") {
				t.Fatalf("open=%v next=%v %q", hub.IsOpen, hub.NextOpenAt, hub.NextOpenDate)
			}
			if hub.NextOpenAt != nil && hub.NextOpenAt.In(jakarta).Format("2006-01-02 15:04") != tc.nextDate+" 08:00" {
				t.Errorf("next opening = %v, want 08:00 on %s", hub.NextOpenAt, tc.nextDate)
			}
		})
	}
}
