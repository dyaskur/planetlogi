package streak

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const reconcileTZ = "Asia/Jakarta"

// reconcileStart is what a student has before a scenario begins.
type reconcileStart struct {
	tz            string // Jakarta when empty
	streak        int
	shields       int
	lastCompleted string
	calendar      map[string]DayStatus
}

type reconcileBackend struct {
	svc *Service
	// add creates a student and returns their id.
	add func(t *testing.T, start reconcileStart) string
}

func (b reconcileBackend) status(t *testing.T, id string) Status {
	t.Helper()
	st, err := b.svc.GetStatus(id, reconcileTZ)
	if err != nil {
		t.Fatal(err)
	}
	return st
}

func (b reconcileBackend) calendar(t *testing.T, id string) map[string]DayStatus {
	t.Helper()
	days, err := b.svc.GetCalendar(id, "")
	if err != nil {
		t.Fatal(err)
	}
	got := make(map[string]DayStatus, len(days))
	for _, d := range days {
		got[d.Date] = d.Status
	}
	return got
}

func (b reconcileBackend) runJob(t *testing.T, now time.Time) {
	t.Helper()
	if _, err := b.svc.ReconcileAllMidnight(context.Background(), now); err != nil {
		t.Fatal(err)
	}
}

func (b reconcileBackend) answer(t *testing.T, id, tz string, now time.Time, correct int) {
	t.Helper()
	if _, err := b.svc.RecordDailyOrbitProgress(id, tz, now, correct); err != nil {
		t.Fatal(err)
	}
}

func (b reconcileBackend) want(t *testing.T, id string, streak, shields int, calendar map[string]DayStatus) {
	t.Helper()
	st := b.status(t, id)
	if st.CurrentStreak != streak || st.CryoShields != shields {
		t.Fatalf("streak %d with %d shields, want %d with %d", st.CurrentStreak, st.CryoShields, streak, shields)
	}
	if got := b.calendar(t, id); !reflect.DeepEqual(got, calendar) {
		t.Fatalf("calendar %v, want %v", got, calendar)
	}
}

// eachReconcileBackend runs the same scenario on in-memory records and, when
// TEST_DATABASE_URL is set, on PostgreSQL in a schema of its own.
func eachReconcileBackend(t *testing.T, scenario func(t *testing.T, b reconcileBackend)) {
	t.Run("memory", func(t *testing.T) { scenario(t, memoryReconcileBackend()) })
	t.Run("postgres", func(t *testing.T) { scenario(t, pgReconcileBackend(t)) })
}

func memoryReconcileBackend() reconcileBackend {
	svc := NewService()
	return reconcileBackend{svc: svc, add: func(_ *testing.T, start reconcileStart) string {
		svc.mu.Lock()
		defer svc.mu.Unlock()
		id := fmt.Sprintf("stu-%d", len(svc.records))
		r := svc.getOrCreateMemoryLocked(id)
		*r = record{
			status: Status{
				CurrentStreak:     start.streak,
				LongestStreak:     start.streak,
				CryoShields:       start.shields,
				NovaPetStage:      NovaPetStageForStreak(start.streak),
				LastCompletedDate: start.lastCompleted,
			},
			calendar: map[string]DayStatus{},
		}
		for date, status := range start.calendar {
			r.calendar[date] = status
		}
		return id
	}}
}

func pgReconcileBackend(t *testing.T) reconcileBackend {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL streak test")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	schema := fmt.Sprintf("streak_reconcile_%d", time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(ctx, `CREATE SCHEMA `+quoted); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, `DROP SCHEMA `+quoted+` CASCADE`); err != nil {
			t.Error(err)
		}
	})

	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	migrations, err := sql.Open("pgx", u.String())
	if err != nil {
		t.Fatal(err)
	}
	err = dbmigrations.Up(ctx, migrations)
	_ = migrations.Close()
	if err != nil {
		t.Fatal(err)
	}
	pool, err := pgxpool.New(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var parentID, subjectID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash)
		VALUES ('PARENT', 'reconcile@example.com', 'Test Parent', '!locked')
		RETURNING id::text
	`).Scan(&parentID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO subjects (code, translations, is_active)
		VALUES ('math', '{"en":"Mathematics","id":"Matematika"}'::jsonb, TRUE)
		ON CONFLICT (code) DO UPDATE SET is_active = TRUE
		RETURNING id::text
	`).Scan(&subjectID); err != nil {
		t.Fatal(err)
	}

	students := 0
	return reconcileBackend{svc: NewServiceWithPG(pool), add: func(t *testing.T, start reconcileStart) string {
		t.Helper()
		students++
		tz := start.tz
		if tz == "" {
			tz = reconcileTZ
		}
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles
				(parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code, timezone)
			VALUES ($1::uuid, $2, '!locked', 'Test', 'Test P.', 1, $3, $4)
			RETURNING id::text
		`, parentID, fmt.Sprintf("reconcile-%d", students), fmt.Sprintf("RC%07d", students), tz).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO student_streaks
				(student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage, last_completed_local_date)
			VALUES ($1::uuid, $2::uuid, $3, $3, $4, $5, NULLIF($6, '')::date)
		`, id, subjectID, start.streak, start.shields, NovaPetStageForStreak(start.streak), start.lastCompleted); err != nil {
			t.Fatal(err)
		}
		for date, status := range start.calendar {
			if _, err := pool.Exec(ctx, `
				INSERT INTO streak_calendar_days (student_id, subject_id, local_date, status)
				VALUES ($1::uuid, $2::uuid, $3::date, $4)
			`, id, subjectID, date, string(status)); err != nil {
				t.Fatal(err)
			}
		}
		return id
	}}
}

func jakarta(day, hour, minute int) time.Time {
	return time.Date(2026, 12, day, hour, minute, 0, 0, timewindow.LoadLocationSafe(reconcileTZ))
}

func TestStreakStartedTodaySurvivesHourlyJob(t *testing.T) {
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		for _, shields := range []int{0, 2} {
			// The streak ended on 25 December. 26 December has no entry, as the
			// job left it before this fix.
			stale := b.add(t, reconcileStart{shields: shields, lastCompleted: "2026-12-24",
				calendar: map[string]DayStatus{"2026-12-24": DayCompleted, "2026-12-25": DayMissed}})
			fresh := b.add(t, reconcileStart{shields: shields})

			for _, id := range []string{stale, fresh} {
				b.answer(t, id, reconcileTZ, jakarta(27, 8, 30), DailyStreakMilestone)
			}
			for hour := 9; hour < 24; hour++ {
				b.runJob(t, jakarta(27, hour, 0))
			}
			b.want(t, stale, 1, shields, map[string]DayStatus{
				"2026-12-24": DayCompleted, "2026-12-25": DayMissed, "2026-12-26": DayMissed, "2026-12-27": DayCompleted})
			b.want(t, fresh, 1, shields, map[string]DayStatus{"2026-12-27": DayCompleted})
			if got := b.status(t, stale).TodayCorrectCount; got != DailyStreakMilestone {
				t.Fatalf("the job cleared today's answers: %d", got)
			}
		}
	})
}

// A record completed before this fix was deployed can still have an empty
// yesterday. It must not be charged for it.
func TestCompletedTodayWithEmptyYesterdayIsLeftAlone(t *testing.T) {
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		calendar := map[string]DayStatus{"2026-12-27": DayCompleted}
		id := b.add(t, reconcileStart{streak: 1, shields: 2, lastCompleted: "2026-12-27", calendar: calendar})
		b.runJob(t, jakarta(27, 9, 0))
		b.want(t, id, 1, 2, calendar)
	})
}

func TestRunningStreakPaysOnceForAMissedDay(t *testing.T) {
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		start := reconcileStart{streak: 5, lastCompleted: "2026-12-25", calendar: map[string]DayStatus{"2026-12-25": DayCompleted}}
		start.shields = 2
		shielded := b.add(t, start)
		start.shields = 0
		unshielded := b.add(t, start)

		for hour := 0; hour < 24; hour++ {
			b.runJob(t, jakarta(27, hour, 0))
			b.want(t, shielded, 5, 1, map[string]DayStatus{"2026-12-25": DayCompleted, "2026-12-26": DayFrozen})
			b.want(t, unshielded, 0, 0, map[string]DayStatus{"2026-12-25": DayCompleted, "2026-12-26": DayMissed})
		}
		if st := b.status(t, unshielded); st.LongestStreak != 5 || st.NovaPetStage != 1 {
			t.Fatalf("after a reset: %+v", st)
		}
	})
}

func TestWithoutAStreakOnlyYesterdayIsMarked(t *testing.T) {
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		lapsed := b.add(t, reconcileStart{shields: 1, lastCompleted: "2026-12-10",
			calendar: map[string]DayStatus{"2026-12-10": DayCompleted}})
		neverStarted := b.add(t, reconcileStart{shields: 1})
		b.runJob(t, jakarta(27, 0, 0))
		b.runJob(t, jakarta(27, 1, 0))
		b.want(t, lapsed, 0, 1, map[string]DayStatus{"2026-12-10": DayCompleted, "2026-12-26": DayMissed})
		b.want(t, neverStarted, 0, 1, map[string]DayStatus{})
	})
}

func TestCompletionSettlesDaysTheWorkerSkipped(t *testing.T) {
	cases := []struct {
		name          string
		shields       int
		lastCompleted string
		wantStreak    int
		wantShields   int
		wantSkipped   map[string]DayStatus
	}{
		{"one day without a shield", 0, "2026-12-25", 1, 0, map[string]DayStatus{"2026-12-26": DayMissed}},
		{"one day with a shield", 1, "2026-12-25", 6, 0, map[string]DayStatus{"2026-12-26": DayFrozen}},
		{"three days with one shield", 1, "2026-12-23", 1, 0,
			map[string]DayStatus{"2026-12-24": DayFrozen, "2026-12-25": DayMissed, "2026-12-26": DayMissed}},
		{"no day skipped", 1, "2026-12-26", 6, 1, map[string]DayStatus{}},
	}
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				id := b.add(t, reconcileStart{streak: 5, shields: tc.shields, lastCompleted: tc.lastCompleted,
					calendar: map[string]DayStatus{tc.lastCompleted: DayCompleted}})
				want := map[string]DayStatus{tc.lastCompleted: DayCompleted, "2026-12-27": DayCompleted}
				for date, status := range tc.wantSkipped {
					want[date] = status
				}
				for correct := 1; correct <= DailyStreakMilestone; correct++ {
					b.answer(t, id, reconcileTZ, jakarta(27, 6, 30), correct)
				}
				b.want(t, id, tc.wantStreak, tc.wantShields, want)
				b.runJob(t, jakarta(27, 7, 0))
				b.want(t, id, tc.wantStreak, tc.wantShields, want)
			})
		}
	})
}

func TestJobClearsYesterdaysAnswersWithoutAStreak(t *testing.T) {
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		id := b.add(t, reconcileStart{shields: 1})
		b.answer(t, id, reconcileTZ, jakarta(26, 8, 0), 3)
		b.runJob(t, jakarta(26, 9, 0))
		if got := b.status(t, id).TodayCorrectCount; got != 3 {
			t.Fatalf("answers of today = %d, want 3", got)
		}
		b.runJob(t, jakarta(27, 0, 0))
		if got := b.status(t, id).TodayCorrectCount; got != 0 {
			t.Fatalf("answers after midnight = %d, want 0", got)
		}
	})
}

// Three days with a run every hour, compared with one run just after midnight.
// Day one completes, day two is missed, day three completes.
func TestSeventyTwoHourlyRunsMatchOneRunPerDay(t *testing.T) {
	// In-memory records always use Jakarta in the job, so the other zones call
	// ReconcileMidnight. The New York span crosses the end of daylight saving.
	zones := []struct {
		tz    string
		start [3]int
	}{
		{"Asia/Jakarta", [3]int{2026, 12, 25}},
		{"America/New_York", [3]int{2026, 10, 31}},
		{"Pacific/Kiritimati", [3]int{2026, 12, 25}},
	}
	eachReconcileBackend(t, func(t *testing.T, b reconcileBackend) {
		for _, z := range zones {
			for _, shields := range []int{0, 2} {
				t.Run(fmt.Sprintf("%s with %d shields", z.tz, shields), func(t *testing.T) {
					loc := timewindow.LoadLocationSafe(z.tz)
					day := func(n int) string {
						return time.Date(z.start[0], time.Month(z.start[1]), z.start[2]+n, 12, 0, 0, 0, loc).Format(dateLayout)
					}
					begin := reconcileStart{tz: z.tz, shields: shields, lastCompleted: day(-5),
						calendar: map[string]DayStatus{day(-5): DayCompleted, day(-4): DayMissed}}
					hourly, daily := b.add(t, begin), b.add(t, begin)

					midnight := time.Date(z.start[0], time.Month(z.start[1]), z.start[2], 0, 0, 0, 0, loc)
					settledOn := ""
					for h := 0; h < 72; h++ {
						now := midnight.Add(time.Duration(h) * time.Hour)
						local := now.In(loc)
						b.svc.ReconcileMidnight(hourly, z.tz, now)
						if date := local.Format(dateLayout); date != settledOn {
							b.svc.ReconcileMidnight(daily, z.tz, now)
							settledOn = date
						}
						if date := local.Format(dateLayout); local.Hour() == 8 && date != day(1) {
							for _, id := range []string{hourly, daily} {
								b.answer(t, id, z.tz, now.Add(30*time.Minute), DailyStreakMilestone)
							}
						}
					}

					want := map[string]DayStatus{day(-5): DayCompleted, day(-4): DayMissed, day(-1): DayMissed,
						day(0): DayCompleted, day(1): DayMissed, day(2): DayCompleted}
					wantStreak, wantShields := 1, 0
					if shields > 0 {
						want[day(1)] = DayFrozen
						wantStreak, wantShields = 2, shields-1
					}
					b.want(t, hourly, wantStreak, wantShields, want)
					b.want(t, daily, wantStreak, wantShields, want)
				})
			}
		}
	})
}

// The job and the first completion after a missed day can arrive together.
func TestJobAndCompletionTogetherKeepBothPG(t *testing.T) {
	b := pgReconcileBackend(t)
	for i := 0; i < 25; i++ {
		id := b.add(t, reconcileStart{streak: 5, shields: 2, lastCompleted: "2026-12-25",
			calendar: map[string]DayStatus{"2026-12-25": DayCompleted}})
		var wg sync.WaitGroup
		errs := make([]error, 4)
		for j := range errs {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if j == 0 {
					_, errs[j] = b.svc.RecordDailyOrbitProgress(id, reconcileTZ, jakarta(27, 9, 0), DailyStreakMilestone)
					return
				}
				_, errs[j] = b.svc.reconcileMidnightErr(context.Background(), id, reconcileTZ, jakarta(27, 9, 0))
			}()
		}
		wg.Wait()
		for _, err := range errs {
			if err != nil {
				t.Fatal(err)
			}
		}
		b.want(t, id, 6, 1, map[string]DayStatus{
			"2026-12-25": DayCompleted, "2026-12-26": DayFrozen, "2026-12-27": DayCompleted})
	}
}
