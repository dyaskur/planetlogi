package profile

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

// TestDigestAndSelfServeSchoolGradePG verifies weekly digest idempotency, unsubscribe tokens,
// opt-out compliance, and self-serve school/grade updates + school-managed lock against PostgreSQL.
func TestDigestAndSelfServeSchoolGradePG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL digest/self-serve test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var parentID, childID string
	var origGrade int
	var origSchoolID, origClassroomID, origSelfSchool *string
	err = pool.QueryRow(ctx, `
		SELECT sp.parent_account_id::text, sp.id::text, sp.grade,
		       sp.school_id::text, sp.classroom_id::text, sp.self_reported_school_name
		FROM student_profiles sp
		ORDER BY sp.created_at, sp.id
		LIMIT 1
	`).Scan(&parentID, &childID, &origGrade, &origSchoolID, &origClassroomID, &origSelfSchool)
	if err != nil {
		t.Skipf("no seeded student profile: %v", err)
	}

	var origDigestEnabled bool
	var origDigestLocale string
	var origDigestDow, origDigestHour int
	_ = pool.QueryRow(ctx, `
		SELECT weekly_digest_enabled, weekly_digest_locale, weekly_digest_day_of_week, weekly_digest_hour_local
		FROM user_accounts WHERE id = $1::uuid
	`, parentID).Scan(&origDigestEnabled, &origDigestLocale, &origDigestDow, &origDigestHour)

	t.Cleanup(func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM weekly_digest_deliveries WHERE parent_id = $1::uuid`, parentID)
		_, _ = pool.Exec(bg, `
			UPDATE user_accounts
			SET weekly_digest_enabled = $2, weekly_digest_locale = $3,
			    weekly_digest_day_of_week = $4, weekly_digest_hour_local = $5, otp_enabled = FALSE
			WHERE id = $1::uuid
		`, parentID, origDigestEnabled, origDigestLocale, origDigestDow, origDigestHour)
		_, _ = pool.Exec(bg, `
			UPDATE student_profiles
			SET grade = $2, self_reported_school_name = $3,
			    school_id = $4::uuid, classroom_id = $5::uuid
			WHERE id = $1::uuid
		`, childID, origGrade, origSelfSchool, origSchoolID, origClassroomID)
		_, _ = pool.Exec(bg, `UPDATE daily_orbit_prefs SET grade = $2 WHERE student_id = $1::uuid`, childID, origGrade)
		_, _ = pool.Exec(bg, `DELETE FROM audit_logs WHERE entity_id = $1 AND action = 'PARENT_UPDATE_CHILD_SCHOOL_GRADE'`, childID)
	})

	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := NewServiceWithPG(pool, nil, nil, authSvc, false)
	spy := &spyDigestSender{}
	svc.SetDigestSender(spy)
	svc.SetDigestConfig("development", "https://app.planetlogi.com")

	parent := auth.Principal{ID: parentID, Role: auth.RoleParent, Timezone: "Asia/Jakarta"}

	// Opt in and run digest on Sunday 10:00 Asia/Jakarta.
	enabled := true
	dow, hour := 0, 9
	if _, err := svc.UpdateDigestPreferences(ctx, parent, UpdateWeeklyDigestPreferencesInput{
		Enabled: &enabled, Channel: DigestChannelEmail, Locale: "id", DayOfWeek: &dow, HourLocal: &hour,
	}); err != nil {
		t.Fatal(err)
	}
	// Give the child one practiced skill, so the digest has a skill name to show.
	const skillCode = "digest-test-skill"
	dropSkill := func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM training_skill_stats WHERE skill_code = $1`, skillCode)
		_, _ = pool.Exec(bg, `DELETE FROM skills WHERE canonical_code = $1`, skillCode)
	}
	dropSkill()
	t.Cleanup(dropSkill)
	if _, err := pool.Exec(ctx, `
		INSERT INTO skills (canonical_code, topic_id, difficulty, translations)
		SELECT $1, id, 1, '{"en": "Digest Test Skill", "id": "Keterampilan Uji Ringkasan"}'::jsonb FROM topics LIMIT 1
	`, skillCode); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO training_skill_stats (student_id, skill_code, recent_window_count, recent_correct_count, proficiency_pct)
		VALUES ($1::uuid, $2, 10, 10, 100)
	`, childID, skillCode); err != nil {
		t.Fatal(err)
	}

	sunday10 := time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)
	rep, err := svc.RunWeeklyDigests(ctx, sunday10)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Sent < 1 {
		t.Fatalf("expected at least 1 digest sent, got %+v", rep)
	}
	beforeCount := len(spy.reqs)

	// Retry same week -> no duplicate send for this parent.
	rep2, err := svc.RunWeeklyDigests(ctx, sunday10.Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if len(spy.reqs) != beforeCount || rep2.SkippedAlreadySent < 1 {
		t.Fatalf("expected idempotent retry skip: rep=%+v before=%d after=%d", rep2, beforeCount, len(spy.reqs))
	}

	// Unsubscribe via raw token from outbound email body.
	var unsubBody string
	for _, r := range spy.reqs {
		if r.ParentID == parentID {
			unsubBody = r.TextBody
			break
		}
	}
	if !strings.Contains(unsubBody, "Keterampilan Uji Ringkasan") || strings.Contains(unsubBody, skillCode) {
		t.Errorf("digest must show the Indonesian skill name, not its code:\n%s", unsubBody)
	}
	idx := strings.Index(unsubBody, "token=")
	if idx < 0 {
		t.Fatalf("missing unsubscribe token in PG digest body")
	}
	rawToken := strings.TrimSpace(strings.Split(unsubBody[idx+len("token="):], "\n")[0])
	res, err := svc.UnsubscribeByToken(ctx, rawToken)
	if err != nil || !res.OK {
		t.Fatalf("unsubscribe failed: res=%+v err=%v", res, err)
	}
	prefs, err := svc.GetDigestPreferences(ctx, parent)
	if err != nil || prefs.Enabled {
		t.Fatalf("expected parent opted out after unsubscribe: %+v err=%v", prefs, err)
	}

	// Ensure student is parent-managed (no school/classroom) then test self-serve update + audit log.
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET school_id = NULL, classroom_id = NULL WHERE id = $1::uuid`, childID); err != nil {
		t.Fatal(err)
	}
	newSchool := "SD Nusantara Test"
	newGrade := 5
	if origGrade == 5 {
		newGrade = 4
	}
	updated, err := svc.UpdateChildSchoolGrade(ctx, parent, childID, UpdateChildSchoolGradeInput{
		SchoolName: &newSchool,
		Grade:      &newGrade,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.SelfReportedSchoolName != newSchool || updated.Grade != newGrade {
		t.Fatalf("unexpected updated child: %+v", updated)
	}
	var auditCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE entity_id = $1 AND action = 'PARENT_UPDATE_CHILD_SCHOOL_GRADE'`, childID).Scan(&auditCount); err != nil {
		t.Fatal(err)
	}
	if auditCount < 1 {
		t.Fatalf("expected audit_logs entry for parent school/grade update")
	}

	// When a school_id is attached, self-serve updates must be blocked with ErrSchoolManaged.
	var schoolID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM schools LIMIT 1`).Scan(&schoolID); err == nil {
		_, _ = pool.Exec(ctx, `UPDATE student_profiles SET school_id = $2::uuid WHERE id = $1::uuid`, childID, schoolID)
		if _, err := svc.UpdateChildSchoolGrade(ctx, parent, childID, UpdateChildSchoolGradeInput{Grade: &newGrade}); !errors.Is(err, ErrSchoolManaged) {
			t.Fatalf("expected ErrSchoolManaged when school_id is set, got %v", err)
		}
	}
}

// A single connection keeps the temporary fixtures isolated from other PG tests.
func TestDigestPeriodAndClaimPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(query string) {
		t.Helper()
		if _, err := pool.Exec(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	exec(`
		CREATE TEMP TABLE weekly_digest_deliveries (LIKE weekly_digest_deliveries INCLUDING ALL);
		CREATE TEMP TABLE user_accounts AS SELECT gen_random_uuid() id, 'PARENT' role, 'Asia/Jakarta' timezone,
			'' email, '' phone, true weekly_digest_enabled, 'email' weekly_digest_channel,
			'en' weekly_digest_locale, 0 weekly_digest_day_of_week, 9 weekly_digest_hour_local;
		CREATE TEMP TABLE student_profiles AS SELECT gen_random_uuid() id, id parent_account_id,
			'PrivateName' first_name, 3 grade, now() created_at FROM user_accounts;
		CREATE TEMP TABLE question_attempts AS SELECT id student_id, true is_correct, ts created_at
			FROM student_profiles CROSS JOIN unnest(ARRAY[
				'2026-12-14 00:00+07'::timestamptz, '2026-12-20 23:59:59.999999+07',
				'2026-12-21 00:00+07','2026-12-28 00:00+07']) ts;
		CREATE TEMP TABLE daily_orbit_sessions AS SELECT student_id, created_at completed_at,
			(created_at AT TIME ZONE 'Asia/Jakarta')::date local_date FROM question_attempts;
		INSERT INTO weekly_digest_deliveries (parent_id,week_key,channel,locale,status,unsubscribe_token_hash)
			SELECT id,'2026-W51','email','en','PENDING','old' FROM user_accounts;
	`)
	svc := NewServiceWithPG(pool, nil, nil, nil, false)
	spy := &spyDigestSender{}
	svc.SetDigestSender(spy)
	sunday := time.Date(2026, 12, 27, 2, 0, 0, 0, time.UTC)
	monday := sunday.AddDate(0, 0, 1)
	run := func(now time.Time) DigestRunReport {
		t.Helper()
		rep, err := svc.RunWeeklyDigests(ctx, now)
		if err != nil {
			t.Fatal(err)
		}
		return rep
	}
	if run(sunday).SkippedAlreadySent != 1 || len(spy.reqs) != 0 {
		t.Fatal("active claim reused")
	}
	exec("UPDATE weekly_digest_deliveries SET updated_at = now() - interval '16 minutes'")
	if run(sunday).Sent != 1 || spy.reqs[0].WeekKey != "2026-W51" {
		t.Fatal("stale claim not recovered")
	}
	checkSummary := func(key string, count int) {
		t.Helper()
		var matches bool
		err := pool.QueryRow(ctx, `SELECT summary_json = jsonb_build_object('childCount',1,
			'locale','en','weekKey',$1::text,'totalQuestions',$2::int,'daysCompleted',$2::int)
			FROM weekly_digest_deliveries WHERE week_key=$1 AND status='SENT'`, key, count).Scan(&matches)
		if err != nil || !matches {
			t.Fatalf("unexpected aggregate for %s: %v", key, err)
		}
	}
	checkSummary("2026-W51", 2)
	exec("UPDATE user_accounts SET weekly_digest_day_of_week=1")
	svc.SetDigestSender(NewLogOnlyDigestSender("production", nil))
	if run(monday).Failed != 1 || run(monday.Add(time.Hour)).Processed != 0 {
		t.Fatal("unexpected production stub retry")
	}
	svc.SetDigestSender(spy)
	if run(monday).Sent != 1 || spy.reqs[1].WeekKey != "2026-W52" {
		t.Fatal("configured provider could not retry")
	}
	checkSummary("2026-W52", 1)
	exec("ALTER TABLE weekly_digest_deliveries ADD CHECK (week_key <> '2026-W53' OR status <> 'SENT')")
	rep, err := svc.RunWeeklyDigests(ctx, monday.AddDate(0, 0, 7))
	if err == nil || rep.Sent != 0 || rep.Failed != 1 {
		t.Fatalf("status write failure: %+v %v", rep, err)
	}
	exec("ALTER TABLE question_attempts DROP COLUMN is_correct")
	rep, err = svc.RunWeeklyDigests(ctx, monday.AddDate(0, 0, 14))
	if err == nil || rep.Failed != 1 || len(spy.reqs) != 3 {
		t.Fatalf("summary query failure: %+v %v", rep, err)
	}
}
