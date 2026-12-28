package streak

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func newStreakTestPool(t *testing.T) (*pgxpool.Pool, context.Context) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL streak test")
	}
	ctx := context.Background()
	adminPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminPool.Close)

	schema := fmt.Sprintf("streak_test_%d", time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quoted); err != nil {
		t.Fatalf("create isolated schema %s: %v", schema, err)
	}
	t.Cleanup(func() {
		if _, err := adminPool.Exec(context.Background(), `DROP SCHEMA IF EXISTS `+quoted+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema %s: %v", schema, err)
		}
	})

	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	migrateDB, err := sql.Open("pgx", u.String())
	if err != nil {
		t.Fatal(err)
	}
	migErr := dbmigrations.Up(ctx, migrateDB)
	_ = migrateDB.Close()
	if migErr != nil {
		t.Fatalf("apply migrations in schema %s: %v", schema, migErr)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool, ctx
}

func newStreakTestStudent(t *testing.T, ctx context.Context, pool *pgxpool.Pool, loginID string) (string, string) {
	t.Helper()
	var parentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash)
		VALUES ('PARENT', $1, 'Test Parent', '!locked')
		RETURNING id::text
	`, loginID+"@example.com").Scan(&parentID); err != nil {
		t.Fatalf("create test parent: %v", err)
	}
	var subjectID string
	err := pool.QueryRow(ctx, `
		INSERT INTO subjects (code, translations, is_active)
		VALUES ('math', '{"en":"Mathematics","id":"Matematika"}'::jsonb, TRUE)
		ON CONFLICT (code) DO UPDATE SET is_active = EXCLUDED.is_active
		RETURNING id::text
	`).Scan(&subjectID)
	if err != nil {
		t.Fatalf("create test math subject: %v", err)
	}
	var studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		VALUES ($1::uuid, $2, '!locked', 'Test Pilot', 'Test P.', 1, left(replace(gen_random_uuid()::text, '-', ''), 9))
		RETURNING id::text
	`, parentID, loginID).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}
	return studentID, subjectID
}

func TestMissingStreakRecordReadDefaultsWithoutInsertPG(t *testing.T) {
	pool, ctx := newStreakTestPool(t)
	studentID, subjectID := newStreakTestStudent(t, ctx, pool, "missing-streak")
	svc := NewServiceWithPG(pool)

	st, err := svc.GetStatus(studentID, "Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 0 || st.LongestStreak != 0 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("missing record status = %+v, want streak 0/0, %d shield, pet stage 1", st, StartingCryoShields)
	}
	if st.MaxCryoShields != MaxCryoShields || st.DailyMilestoneTarget != DailyStreakMilestone || st.ReminderTimeLocal != "19:00" {
		t.Fatalf("missing record static defaults = %+v", st)
	}
	days, err := svc.GetCalendar(studentID, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(days) != 0 {
		t.Fatalf("missing record calendar = %+v, want empty", days)
	}
	var rowCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_streaks WHERE student_id = $1::uuid`, studentID).Scan(&rowCount); err != nil {
		t.Fatal(err)
	}
	if rowCount != 0 {
		t.Fatalf("reading status/calendar inserted %d student_streaks rows", rowCount)
	}

	if _, err := pool.Exec(ctx, `
		INSERT INTO student_streaks (student_id, subject_id)
		VALUES ($1::uuid, $2::uuid)
	`, studentID, subjectID); err != nil {
		t.Fatal(err)
	}
	tableDefaults, err := svc.GetStatus(studentID, "Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	if tableDefaults != st {
		t.Fatalf("table defaults %+v differ from missing-record fallback %+v", tableDefaults, st)
	}
}

func TestFirstCompletedDayStartsStreakAtOnePG(t *testing.T) {
	pool, ctx := newStreakTestPool(t)
	studentID, _ := newStreakTestStudent(t, ctx, pool, "first-day")
	svc := NewServiceWithPG(pool)
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	day1 := time.Date(2026, 12, 27, 10, 0, 0, 0, loc)

	st, err := svc.RecordDailyOrbitProgress(studentID, "Asia/Jakarta", day1, DailyStreakMilestone-1)
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 0 || st.LongestStreak != 0 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("4/5 progress = %+v, want new defaults with streak 0/0", st)
	}

	st, err = svc.RecordDailyOrbitProgress(studentID, "Asia/Jakarta", day1, DailyStreakMilestone)
	if err != nil {
		t.Fatal(err)
	}
	if st.CurrentStreak != 1 || st.LongestStreak != 1 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("first completed day = %+v, want streak 1/1, %d shield, pet stage 1", st, StartingCryoShields)
	}

	var current, longest, shields, stage int
	var lastCompleted string
	var calendarStatus string
	if err := pool.QueryRow(ctx, `
		SELECT current_streak, longest_streak, cryo_shields, nova_pet_stage, last_completed_local_date::text
		FROM student_streaks
		WHERE student_id = $1::uuid
	`, studentID).Scan(&current, &longest, &shields, &stage, &lastCompleted); err != nil {
		t.Fatal(err)
	}
	if current != 1 || longest != 1 || shields != StartingCryoShields || stage != 1 || lastCompleted != "2026-12-27" {
		t.Fatalf("persisted streak row = current %d longest %d shields %d stage %d lastCompleted %q", current, longest, shields, stage, lastCompleted)
	}
	if err := pool.QueryRow(ctx, `
		SELECT status
		FROM streak_calendar_days
		WHERE student_id = $1::uuid AND local_date = '2026-12-27'::date
	`, studentID).Scan(&calendarStatus); err != nil {
		t.Fatal(err)
	}
	if calendarStatus != string(DayCompleted) {
		t.Fatalf("first completed calendar day status = %q, want %q", calendarStatus, DayCompleted)
	}
}

func TestHourlyJobLeavesNeverCompletedStudentUntouchedPG(t *testing.T) {
	pool, ctx := newStreakTestPool(t)
	svc := NewServiceWithPG(pool)
	noRowStudent, _ := newStreakTestStudent(t, ctx, pool, "no-row")
	zeroRowStudent, subjectID := newStreakTestStudent(t, ctx, pool, "zero-row")
	if _, err := pool.Exec(ctx, `
		INSERT INTO student_streaks (student_id, subject_id)
		VALUES ($1::uuid, $2::uuid)
	`, zeroRowStudent, subjectID); err != nil {
		t.Fatal(err)
	}

	var updatedBefore time.Time
	if err := pool.QueryRow(ctx, `
		SELECT updated_at FROM student_streaks WHERE student_id = $1::uuid
	`, zeroRowStudent).Scan(&updatedBefore); err != nil {
		t.Fatal(err)
	}

	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	now := time.Date(2026, 12, 28, 9, 0, 0, 0, loc)
	n, err := svc.ReconcileAllMidnight(ctx, now)
	if err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("expected ReconcileAllMidnight to scan 2 students, got %d", n)
	}

	var noRowCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_streaks WHERE student_id = $1::uuid`, noRowStudent).Scan(&noRowCount); err != nil {
		t.Fatal(err)
	}
	if noRowCount != 0 {
		t.Fatalf("hourly job created %d streak rows for a student who never completed a day", noRowCount)
	}

	var current, longest, shields, stage int
	var updatedAfter time.Time
	if err := pool.QueryRow(ctx, `
		SELECT current_streak, longest_streak, cryo_shields, nova_pet_stage, updated_at
		FROM student_streaks WHERE student_id = $1::uuid
	`, zeroRowStudent).Scan(&current, &longest, &shields, &stage, &updatedAfter); err != nil {
		t.Fatal(err)
	}
	if current != 0 || longest != 0 || shields != StartingCryoShields || stage != 1 {
		t.Fatalf("hourly job mutated zero-streak row: current %d longest %d shields %d stage %d", current, longest, shields, stage)
	}
	if !updatedAfter.Equal(updatedBefore) {
		t.Fatalf("hourly job touched zero-streak row updated_at: before %v after %v", updatedBefore, updatedAfter)
	}
	var calendarCount int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM streak_calendar_days WHERE student_id = $1::uuid
	`, zeroRowStudent).Scan(&calendarCount); err != nil {
		t.Fatal(err)
	}
	if calendarCount != 0 {
		t.Fatalf("hourly job wrote %d calendar days for a zero-streak student", calendarCount)
	}

	st := svc.ReconcileMidnight(noRowStudent, "Asia/Jakarta", now)
	if st.CurrentStreak != 0 || st.LongestStreak != 0 || st.CryoShields != StartingCryoShields || st.NovaPetStage != 1 {
		t.Fatalf("direct reconcile for missing record = %+v, want zero defaults", st)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_streaks WHERE student_id = $1::uuid`, noRowStudent).Scan(&noRowCount); err != nil {
		t.Fatal(err)
	}
	if noRowCount != 0 {
		t.Fatalf("direct reconcile created %d streak rows for missing record", noRowCount)
	}
}

func TestReconcileResetsPartialYesterdayForZeroStreakPG(t *testing.T) {
	pool, ctx := newStreakTestPool(t)
	studentID, _ := newStreakTestStudent(t, ctx, pool, "partial-yesterday")
	svc := NewServiceWithPG(pool)
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	day1 := time.Date(2026, 12, 27, 10, 0, 0, 0, loc)
	day2 := time.Date(2026, 12, 28, 0, 5, 0, 0, loc)

	// 3 correct is below the milestone: no calendar entry, streak stays 0.
	if _, err := svc.RecordDailyOrbitProgress(studentID, "Asia/Jakarta", day1, 3); err != nil {
		t.Fatal(err)
	}
	st := svc.ReconcileMidnight(studentID, "Asia/Jakarta", day2)
	if st.TodayCorrectCount != 0 || st.CurrentStreak != 0 || st.CryoShields != StartingCryoShields {
		t.Fatalf("partial yesterday must reset for zero streak, got %+v", st)
	}

	var todayCount, current, shields int
	var todayDate string
	if err := pool.QueryRow(ctx, `
		SELECT today_correct_count, today_local_date::text, current_streak, cryo_shields
		FROM student_streaks
		WHERE student_id = $1::uuid
	`, studentID).Scan(&todayCount, &todayDate, &current, &shields); err != nil {
		t.Fatal(err)
	}
	if todayCount != 0 || todayDate != "2026-12-28" || current != 0 || shields != StartingCryoShields {
		t.Fatalf("persisted reset = count %d date %q streak %d shields %d", todayCount, todayDate, current, shields)
	}
	var calendarCount int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM streak_calendar_days WHERE student_id = $1::uuid
	`, studentID).Scan(&calendarCount); err != nil {
		t.Fatal(err)
	}
	if calendarCount != 0 {
		t.Fatalf("zero-streak reconcile wrote %d calendar days", calendarCount)
	}
}
