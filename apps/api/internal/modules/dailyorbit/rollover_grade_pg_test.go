package dailyorbit

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

type rolloverGradeFixture struct {
	schoolID   string
	classID    string
	studentIDs []string
}

func setupRolloverGradeFixture(t *testing.T, pool *pgxpool.Pool, grade, count int) *rolloverGradeFixture {
	t.Helper()
	ctx := context.Background()
	tag := uuid.NewString()[:8]
	var parentID, parentHash string
	if err := pool.QueryRow(ctx, `
		SELECT parent_account_id::text, password_hash
		FROM student_profiles
		WHERE login_id = 'pilot1'
		LIMIT 1
	`).Scan(&parentID, &parentHash); err != nil {
		t.Fatalf("load seeded parent/pilot1: %v", err)
	}

	var schoolID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO schools (name, country_code, academic_rollover_month, academic_rollover_day, timezone)
		VALUES ($1, 'ID', 7, 1, 'Asia/Jakarta')
		RETURNING id::text
	`, "Rollover Race School "+tag).Scan(&schoolID); err != nil {
		t.Fatalf("insert school: %v", err)
	}
	var classID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO classrooms (school_id, name, grade, academic_year)
		VALUES ($1::uuid, $2, $3, 2026)
		RETURNING id::text
	`, schoolID, "Race Class "+tag, grade).Scan(&classID); err != nil {
		t.Fatalf("insert classroom: %v", err)
	}
	f := &rolloverGradeFixture{schoolID: schoolID, classID: classID}
	for i := 0; i < count; i++ {
		var sid string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles (
				parent_account_id, school_id, classroom_id, login_id, password_hash,
				first_name, masked_display_name, grade, crew_code
			)
			VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, left(replace(gen_random_uuid()::text, '-', ''), 9))
			RETURNING id::text
		`, parentID, schoolID, classID, fmt.Sprintf("race-%s-%d", tag, i),
			parentHash, fmt.Sprintf("Race Pilot %d", i), "Race P.", grade).Scan(&sid); err != nil {
			t.Fatalf("insert student %d: %v", i, err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO daily_orbit_prefs (student_id, grade)
			VALUES ($1::uuid, $2)
		`, sid, grade); err != nil {
			t.Fatalf("insert prefs %d: %v", i, err)
		}
		f.studentIDs = append(f.studentIDs, sid)
	}
	t.Cleanup(func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM audit_logs WHERE entity_id = $1`, f.schoolID)
		_, _ = pool.Exec(bg, `DELETE FROM student_profiles WHERE school_id = $1::uuid`, f.schoolID)
		_, _ = pool.Exec(bg, `DELETE FROM schools WHERE id = $1::uuid`, f.schoolID)
	})
	return f
}

func TestRolloverAuthoritativeGradeBeatsStaleDailyOrbitPrincipalPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL rollover/Daily Orbit grade race test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	f := setupRolloverGradeFixture(t, pool, 3, 1)
	studentID := f.studentIDs[0]
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	now := time.Date(2027, 7, 1, 10, 0, 0, 0, loc)

	rollSvc := school.NewServiceWithPG(pool)
	rollSvc.SetClockForTest(func() time.Time { return now })
	rollRes, err := rollSvc.RunSchoolRolloverContext(ctx, "admin-test", string(auth.RoleAdmin), f.schoolID, 2027)
	if err != nil {
		t.Fatalf("rollover: %v", err)
	}
	if rollRes.PromotedCount != 1 || rollRes.AlreadyRan {
		t.Fatalf("unexpected rollover result: %+v", rollRes)
	}
	var grade, prefsGrade int
	var prefsGradeBefore int
	if err := pool.QueryRow(ctx, `SELECT grade::int FROM student_profiles WHERE id = $1::uuid`, studentID).Scan(&grade); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT grade::int FROM daily_orbit_prefs WHERE student_id = $1::uuid`, studentID).Scan(&prefsGradeBefore); err != nil {
		t.Fatal(err)
	}
	if grade != 4 || prefsGradeBefore != 4 {
		t.Fatalf("after rollover expected profile/prefs grade 4, got %d/%d", grade, prefsGradeBefore)
	}

	// A stale request principal still carries grade 3. Daily Orbit must re-read and
	// lock the authoritative profile grade inside its transaction, both for generated
	// slots and for the prefs mutation committed at submission time.
	dailySvc := NewServiceWithPG(pool, economy.NewPGLedger(pool), streak.NewServiceWithPG(pool))
	dailySvc.nowClock = func() time.Time { return now }
	dailySvc.SetAttemptRecorder(training.NewServiceWithPG(pool, economy.NewPGLedger(pool)))
	today := getToday(t, dailySvc, studentID)
	grade4Codes := map[string]bool{}
	for _, tpl := range mathengine.TemplatesForGrade(4) {
		grade4Codes[tpl.Code] = true
	}
	curated := 0
	for _, slot := range today.Slots {
		q := slot.Question
		if strings.HasPrefix(q.TemplateCode, "PL-CUR-") {
			curated++
		} else if !grade4Codes[q.TemplateCode] {
			t.Fatalf("unexpected grade 4 template %q", q.TemplateCode)
		}
		if q.Grade != 4 {
			t.Fatalf("stale grade 3 request generated grade %d", q.Grade)
		}
	}
	if curated == 0 || curated == len(today.Slots) {
		t.Fatalf("expected mixed Daily Orbit, got %d static slots", curated)
	}
	slot := today.Slots[0]
	prob := persistedProblem(t, dailySvc, studentID, today)
	if _, _, err := dailySvc.SubmitAnswer(ctx, studentID, 3, "Asia/Jakarta", "en", slot.Index, prob.Solution.CorrectAnswers, slot.Question.TemplateCode, slot.Question.Seed); err != nil {
		t.Fatalf("submit with stale grade principal: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT grade::int FROM daily_orbit_prefs WHERE student_id = $1::uuid`, studentID).Scan(&prefsGrade); err != nil {
		t.Fatal(err)
	}
	if prefsGrade != 4 {
		t.Fatalf("stale Daily Orbit request reverted daily_orbit_prefs.grade to %d", prefsGrade)
	}
	if err := pool.QueryRow(ctx, `SELECT grade::int FROM student_profiles WHERE id = $1::uuid`, studentID).Scan(&grade); err != nil {
		t.Fatal(err)
	}
	if grade != 4 {
		t.Fatalf("profile grade reverted to %d", grade)
	}
}

func TestRolloverAndDailyOrbitConcurrentGradeStabilityPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL rollover/Daily Orbit concurrency test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	const studentCount = 4
	f := setupRolloverGradeFixture(t, pool, 3, studentCount)
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	now := time.Date(2027, 7, 1, 10, 0, 0, 0, loc)

	type pendingSubmit struct {
		slot  SlotView
		prob  mathengine.GeneratedProblem
		seed  int64
		code  string
		index int
	}
	submissions := make([]pendingSubmit, studentCount)
	for i, sid := range f.studentIDs {
		svc := NewServiceWithPG(pool, economy.NewPGLedger(pool), streak.NewServiceWithPG(pool))
		svc.nowClock = func() time.Time { return now }
		today, err := svc.GetToday(ctx, sid, 3, "Asia/Jakarta", "en")
		if err != nil {
			t.Fatalf("seed today %d: %v", i, err)
		}
		slot := today.Slots[0]
		prob := persistedProblem(t, svc, sid, today)
		submissions[i] = pendingSubmit{
			slot:  slot,
			prob:  prob,
			seed:  slot.Question.Seed,
			code:  slot.Question.TemplateCode,
			index: slot.Index,
		}
	}

	start := make(chan struct{})
	var wg sync.WaitGroup
	errs := make([]error, studentCount)
	rollErr := make(chan error, 1)
	rollDone := make(chan school.RolloverResult, 1)
	wg.Add(studentCount + 1)
	for i := 0; i < studentCount; i++ {
		i := i
		go func() {
			defer wg.Done()
			svc := NewServiceWithPG(pool, economy.NewPGLedger(pool), streak.NewServiceWithPG(pool))
			svc.nowClock = func() time.Time { return now }
			<-start
			sub := submissions[i]
			_, _, errs[i] = svc.SubmitAnswer(ctx, f.studentIDs[i], 3, "Asia/Jakarta", "en",
				sub.index, sub.prob.Solution.CorrectAnswers, sub.code, sub.seed)
		}()
	}
	go func() {
		defer wg.Done()
		svc := school.NewServiceWithPG(pool)
		svc.SetClockForTest(func() time.Time { return now })
		<-start
		// Give Daily Orbit requests time to enter their transactions and read stale
		// prefs before rollover commits, exercising the original race window.
		time.Sleep(3 * time.Millisecond)
		res, err := svc.RunSchoolRolloverContext(ctx, "admin-test", string(auth.RoleAdmin), f.schoolID, 2027)
		rollErr <- err
		rollDone <- res
	}()
	close(start)
	wg.Wait()
	close(rollErr)
	close(rollDone)

	if err := <-rollErr; err != nil {
		t.Fatalf("concurrent rollover failed: %v", err)
	}
	res := <-rollDone
	if res.PromotedCount != studentCount {
		t.Fatalf("expected %d promoted, got %+v", studentCount, res)
	}
	for i, err := range errs {
		if err != nil {
			t.Fatalf("daily orbit submit %d failed: %v", i, err)
		}
	}
	for _, sid := range f.studentIDs {
		var profileGrade, prefGrade int
		if err := pool.QueryRow(ctx, `SELECT grade::int FROM student_profiles WHERE id = $1::uuid`, sid).Scan(&profileGrade); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `SELECT grade::int FROM daily_orbit_prefs WHERE student_id = $1::uuid`, sid).Scan(&prefGrade); err != nil {
			t.Fatal(err)
		}
		if profileGrade != 4 || prefGrade != 4 {
			t.Fatalf("student %s grade drifted after concurrent rollover: profile=%d prefs=%d", sid, profileGrade, prefGrade)
		}
	}
}

func persistedProblem(t *testing.T, svc *Service, student string, view SessionView) mathengine.GeneratedProblem {
	t.Helper()
	sess, err := svc.loadSessionPG(context.Background(), student, view.LocalDate)
	if err != nil || sess == nil {
		t.Fatalf("load persisted session: %v", err)
	}
	slot := sess.slots[0]
	prob, ok := slot.curated.Problem(slot.templateCode, slot.generatorVersion, slot.seed, "en")
	if !ok || prob.Question.TemplateCode != view.Slots[0].Question.TemplateCode {
		t.Fatal("persisted question changed")
	}
	return prob
}
