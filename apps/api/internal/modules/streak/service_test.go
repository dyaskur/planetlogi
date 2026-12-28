package streak

import (
	"context"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func TestOrbitStreakAndCryoShieldTimeTravel(t *testing.T) {
	svc := NewService()
	tz := "Asia/Jakarta"
	loc := timewindow.LoadLocationSafe(tz)

	day1 := time.Date(2026, 11, 26, 10, 0, 0, 0, loc)

	// 4 correct answers does NOT increment a new student's streak yet
	st, err := svc.RecordDailyOrbitProgress("stu-1", tz, day1, 4)
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 0 || st.LongestStreak != 0 {
		t.Fatalf("expected new student streak 0 at 4/5 correct, got %d/%d", st.CurrentStreak, st.LongestStreak)
	}

	// 5th correct answer starts the streak at 1 (idempotent if called again on same day)
	if _, err := svc.RecordDailyOrbitProgress("stu-1", tz, day1, 5); err != nil {
		t.Fatal(err)
	}
	st, err = svc.RecordDailyOrbitProgress("stu-1", tz, day1, 6)
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 1 || st.LongestStreak != 1 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("expected streak 1/1, shields %d, and pet stage 1 after first completed day, got %+v", StartingCryoShields, st)
	}

	// Miss day 2 -> midnight on day 3 consumes the starting Cryo Shield (1 -> 0), preserves streak 1
	day3 := time.Date(2026, 11, 28, 0, 5, 0, 0, loc)
	st = svc.ReconcileMidnight("stu-1", tz, day3)
	if st.CurrentStreak != 1 || st.CryoShields != 0 {
		t.Fatalf("expected Cryo Shield protection (streak 1, shields 0), got %+v", st)
	}

	// Miss day 3 with 0 shields -> midnight on day 4 resets streak to 0, longest stays 1
	day4 := time.Date(2026, 11, 29, 0, 5, 0, 0, loc)
	st = svc.ReconcileMidnight("stu-1", tz, day4)
	if st.CurrentStreak != 0 || st.LongestStreak != 1 {
		t.Fatalf("expected streak reset to 0 with longest 1 and 0 shields, got %+v", st)
	}

	// Max-3 Cryo Shield cap enforced
	st, err = svc.GrantCryoShield("stu-1", 10)
	if err != nil {
		t.Fatal(err)
	}
	if st.CryoShields != MaxCryoShields {
		t.Fatalf("expected Cryo Shield cap %d, got %d", MaxCryoShields, st.CryoShields)
	}

	// ReconcileAllMidnight runs across all active student records
	n, err := svc.ReconcileAllMidnight(context.Background(), day4.AddDate(0, 0, 1))
	if err != nil || n != 1 {
		t.Fatalf("expected ReconcileAllMidnight to process 1 student, got n=%d err=%v", n, err)
	}
}

func TestPeekStatusAndCalendarAreReadOnly(t *testing.T) {
	svc := NewService()
	st, ok := svc.PeekStatus("stu-none", "Asia/Jakarta")
	if ok || st.CurrentStreak != 0 || st.LongestStreak != 0 || st.CryoShields != 0 || st.TodayCorrectCount != 0 {
		t.Fatalf("unrecorded peek invented stats: ok=%v status=%+v", ok, st)
	}
	if st.MaxCryoShields != MaxCryoShields || st.DailyMilestoneTarget != DailyStreakMilestone {
		t.Fatalf("peek should expose static caps, got %+v", st)
	}
	if entries := svc.PeekCalendar("stu-none"); len(entries) != 0 {
		t.Fatalf("unrecorded peek invented calendar entries: %+v", entries)
	}
	if _, ok := svc.PeekStatus("stu-none", "Asia/Jakarta"); ok {
		t.Fatal("peek must not create an in-memory record")
	}
}

func TestPeekStatusReportsStoredTodayLocalDate(t *testing.T) {
	svc := NewService()
	tz := "Asia/Jakarta"
	loc := timewindow.LoadLocationSafe(tz)
	day1 := time.Date(2026, 12, 1, 10, 0, 0, 0, loc)
	if _, err := svc.RecordDailyOrbitProgress("stu-date", tz, day1, 4); err != nil {
		t.Fatal(err)
	}
	st, ok := svc.PeekStatus("stu-date", tz)
	if !ok || st.TodayCorrectCount != 4 || st.TodayLocalDate != "2026-12-01" {
		t.Fatalf("expected stored today count/date, got ok=%v %+v", ok, st)
	}
}

func TestReconcileResetsOnlyStaleDailyCount(t *testing.T) {
	svc := NewService()
	tz := "Asia/Jakarta"
	loc := timewindow.LoadLocationSafe(tz)
	day1 := time.Date(2026, 12, 1, 10, 0, 0, 0, loc)
	day2 := time.Date(2026, 12, 2, 0, 5, 0, 0, loc)

	if _, err := svc.RecordDailyOrbitProgress("stu-2", tz, day1, 5); err != nil {
		t.Fatal(err)
	}
	st := svc.ReconcileMidnight("stu-2", tz, day2)
	if st.TodayCorrectCount != 0 || st.CurrentStreak != 1 {
		t.Fatalf("expected stale count cleared and streak preserved, got %+v", st)
	}

	if _, err := svc.RecordDailyOrbitProgress("stu-2", tz, day2, 2); err != nil {
		t.Fatal(err)
	}
	st = svc.ReconcileMidnight("stu-2", tz, time.Date(2026, 12, 2, 23, 0, 0, 0, loc))
	if st.TodayCorrectCount != 2 {
		t.Fatalf("same-day reconcile must keep today's answers, got %d", st.TodayCorrectCount)
	}
}

func TestReconcileResetsPartialYesterdayForZeroStreak(t *testing.T) {
	svc := NewService()
	tz := "Asia/Jakarta"
	loc := timewindow.LoadLocationSafe(tz)
	day1 := time.Date(2026, 12, 1, 10, 0, 0, 0, loc)
	day2 := time.Date(2026, 12, 2, 0, 5, 0, 0, loc)
	day3 := time.Date(2026, 12, 3, 0, 5, 0, 0, loc)

	// 3 correct is below the milestone: no calendar entry, streak stays 0.
	if _, err := svc.RecordDailyOrbitProgress("stu-partial", tz, day1, 3); err != nil {
		t.Fatal(err)
	}
	st := svc.ReconcileMidnight("stu-partial", tz, day2)
	if st.TodayCorrectCount != 0 || st.CurrentStreak != 0 || st.CryoShields != StartingCryoShields {
		t.Fatalf("partial yesterday must reset for zero streak, got %+v", st)
	}
	if peeked, ok := svc.PeekStatus("stu-partial", tz); !ok || peeked.TodayLocalDate != "2026-12-02" {
		t.Fatalf("reset must redate the counter to today, got ok=%v %+v", ok, peeked)
	}
	if days, err := svc.GetCalendar("stu-partial", ""); err != nil || len(days) != 0 {
		t.Fatalf("zero-streak reconcile must not write calendar days, got %v err=%v", days, err)
	}

	// The stale count must not resurface on later days either.
	st = svc.ReconcileMidnight("stu-partial", tz, day3)
	if st.TodayCorrectCount != 0 {
		t.Fatalf("stale partial count resurfaced, got %+v", st)
	}

	// Same-day progress after the reset is kept.
	if _, err := svc.RecordDailyOrbitProgress("stu-partial", tz, day3, 2); err != nil {
		t.Fatal(err)
	}
	st = svc.ReconcileMidnight("stu-partial", tz, time.Date(2026, 12, 3, 23, 0, 0, 0, loc))
	if st.TodayCorrectCount != 2 {
		t.Fatalf("same-day reconcile must keep today's answers, got %d", st.TodayCorrectCount)
	}
}

func TestMissingMemoryStreakDefaultsAreReadOnly(t *testing.T) {
	svc := NewService()
	st, err := svc.GetStatus("stu-fresh", "Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 0 || st.LongestStreak != 0 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("missing in-memory record status = %+v, want zero streak, %d shield, pet stage 1", st, StartingCryoShields)
	}
	days, err := svc.GetCalendar("stu-fresh", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(days) != 0 {
		t.Fatalf("missing in-memory record calendar = %+v, want empty", days)
	}
	if _, ok := svc.PeekStatus("stu-fresh", "Asia/Jakarta"); ok {
		t.Fatal("reading missing in-memory status created a stored record")
	}
}

func TestGetCalendarSortedAndFilteredByMonth(t *testing.T) {
	svc := NewService()
	tz := "Asia/Jakarta"
	loc := timewindow.LoadLocationSafe(tz)
	studentID := "stu-calendar-order"

	expected := make([]string, 0, 40)
	for day := 11; day <= 30; day++ {
		expected = append(expected, time.Date(2026, 11, day, 10, 0, 0, 0, loc).Format("2006-01-02"))
		if _, err := svc.RecordDailyOrbitProgress(studentID, tz, time.Date(2026, 11, day, 10, 0, 0, 0, loc), 5); err != nil {
			t.Fatal(err)
		}
	}
	for day := 1; day <= 20; day++ {
		expected = append(expected, time.Date(2026, 12, day, 10, 0, 0, 0, loc).Format("2006-01-02"))
		if _, err := svc.RecordDailyOrbitProgress(studentID, tz, time.Date(2026, 12, day, 10, 0, 0, 0, loc), 5); err != nil {
			t.Fatal(err)
		}
	}

	all, err := svc.GetCalendar(studentID, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 40 {
		t.Fatalf("expected 40 calendar entries, got %d", len(all))
	}
	for i, entry := range all {
		if entry.Date != expected[i] {
			t.Fatalf("entry %d: expected date %s, got %s", i, expected[i], entry.Date)
		}
		if entry.Status != DayCompleted {
			t.Fatalf("entry %s: expected completed status, got %s", entry.Date, entry.Status)
		}
	}

	again, err := svc.GetCalendar(studentID, "")
	if err != nil {
		t.Fatal(err)
	}
	for i := range all {
		if again[i] != all[i] {
			t.Fatalf("calendar order changed between calls at %d: %+v vs %+v", i, all[i], again[i])
		}
	}

	december, err := svc.GetCalendar(studentID, "2026-12")
	if err != nil {
		t.Fatal(err)
	}
	if len(december) != 20 {
		t.Fatalf("expected 20 December entries, got %d", len(december))
	}
	for i, entry := range december {
		want := expected[20+i]
		if entry.Date != want {
			t.Fatalf("December entry %d: expected %s, got %s", i, want, entry.Date)
		}
	}

	november, err := svc.GetCalendar(studentID, "2026-11")
	if err != nil {
		t.Fatal(err)
	}
	if len(november) != 20 {
		t.Fatalf("expected 20 November entries, got %d", len(november))
	}
	for i, entry := range november {
		want := expected[i]
		if entry.Date != want {
			t.Fatalf("November entry %d: expected %s, got %s", i, want, entry.Date)
		}
	}

	peeked := svc.PeekCalendar(studentID)
	if len(peeked) != 40 {
		t.Fatalf("expected 40 peeked entries, got %d", len(peeked))
	}
	for i, entry := range peeked {
		if entry.Date != expected[i] {
			t.Fatalf("peeked entry %d: expected %s, got %s", i, expected[i], entry.Date)
		}
	}
}

func TestCalendarEntriesSortsMapForPGAndPeek(t *testing.T) {
	cal := map[string]DayStatus{
		"2026-12-03": DayMissed,
		"2026-11-30": DayCompleted,
		"2026-12-01": DayFrozen,
		"2026-11-01": DayCompleted,
	}

	all := calendarEntries(cal, "")
	wantAll := []CalendarEntry{
		{Date: "2026-11-01", Status: DayCompleted},
		{Date: "2026-11-30", Status: DayCompleted},
		{Date: "2026-12-01", Status: DayFrozen},
		{Date: "2026-12-03", Status: DayMissed},
	}
	if len(all) != len(wantAll) {
		t.Fatalf("expected %d entries, got %d", len(wantAll), len(all))
	}
	for i := range wantAll {
		if all[i] != wantAll[i] {
			t.Fatalf("entry %d: expected %+v, got %+v", i, wantAll[i], all[i])
		}
	}

	december := calendarEntries(cal, "2026-12")
	if len(december) != 2 || december[0].Date != "2026-12-01" || december[1].Date != "2026-12-03" {
		t.Fatalf("expected sorted December entries, got %+v", december)
	}
}
