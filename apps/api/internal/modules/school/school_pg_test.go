package school_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/assignments"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/school"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/training"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/state"
	"github.com/AICSbench/planetlogi/apps/api/internal/server"
)

type pgFixture struct {
	pool          *pgxpool.Pool
	schoolAID     string
	schoolBID     string
	schoolAdminA  string
	schoolAdminB  string
	unassignedAdm string
	platformAdmin string
	teacherA1     string
	teacherA2     string
	teacherB1     string
	classA3ID     string
	classA6ID     string
	classB4ID     string
	password      string
}

func setupPGFixture(t *testing.T) *pgFixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)

	hashBytes, err := bcrypt.GenerateFromPassword([]byte("secret-pass-123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hash := string(hashBytes)
	tag := uuid.NewString()[:8]

	f := &pgFixture{
		pool:     pool,
		password: "secret-pass-123",
	}

	mustInsertSchool := func(name, tz string, month, day int) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO schools (name, country_code, academic_rollover_month, academic_rollover_day, timezone)
			VALUES ($1, 'ID', $2, $3, $4)
			RETURNING id::text
		`, name, month, day, tz).Scan(&id); err != nil {
			t.Fatalf("insert school %s: %v", name, err)
		}
		return id
	}
	mustInsertUser := func(role, email, name string) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO user_accounts (role, email, display_name, password_hash, preferred_locale, timezone)
			VALUES ($1, $2, $3, $4, 'en', 'Asia/Jakarta')
			RETURNING id::text
		`, role, email, name, hash).Scan(&id); err != nil {
			t.Fatalf("insert user %s: %v", email, err)
		}
		return id
	}
	mustLinkMember := func(schoolID, userID, role string) {
		if _, err := pool.Exec(ctx, `
			INSERT INTO school_memberships (school_id, user_id, role)
			VALUES ($1::uuid, $2::uuid, $3)
		`, schoolID, userID, role); err != nil {
			t.Fatalf("insert membership: %v", err)
		}
	}
	mustInsertClass := func(schoolID, teacherID, name string, grade, year int) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO classrooms (school_id, teacher_id, name, grade, academic_year)
			VALUES ($1::uuid, $2::uuid, $3, $4, $5)
			RETURNING id::text
		`, schoolID, teacherID, name, grade, year).Scan(&id); err != nil {
			t.Fatalf("insert class %s: %v", name, err)
		}
		return id
	}

	f.schoolAID = mustInsertSchool("School Alpha "+tag, "Asia/Jakarta", 7, 1)
	f.schoolBID = mustInsertSchool("School Beta "+tag, "Asia/Jakarta", 7, 1)

	f.schoolAdminA = mustInsertUser("SCHOOL_ADMIN", fmt.Sprintf("sa-a-%s@planetlogi.local", tag), "Principal Alpha")
	f.schoolAdminB = mustInsertUser("SCHOOL_ADMIN", fmt.Sprintf("sa-b-%s@planetlogi.local", tag), "Principal Beta")
	f.unassignedAdm = mustInsertUser("SCHOOL_ADMIN", fmt.Sprintf("sa-none-%s@planetlogi.local", tag), "Unassigned Principal")
	f.platformAdmin = mustInsertUser("ADMIN", fmt.Sprintf("admin-%s@planetlogi.local", tag), "Platform Admin")
	f.teacherA1 = mustInsertUser("TEACHER", fmt.Sprintf("t-a1-%s@planetlogi.local", tag), "Teacher Alpha One")
	f.teacherA2 = mustInsertUser("TEACHER", fmt.Sprintf("t-a2-%s@planetlogi.local", tag), "Teacher Alpha Two")
	f.teacherB1 = mustInsertUser("TEACHER", fmt.Sprintf("t-b1-%s@planetlogi.local", tag), "Teacher Beta One")

	mustLinkMember(f.schoolAID, f.schoolAdminA, "SCHOOL_ADMIN")
	mustLinkMember(f.schoolBID, f.schoolAdminB, "SCHOOL_ADMIN")
	mustLinkMember(f.schoolAID, f.teacherA1, "TEACHER")
	mustLinkMember(f.schoolAID, f.teacherA2, "TEACHER")
	mustLinkMember(f.schoolBID, f.teacherB1, "TEACHER")

	f.classA3ID = mustInsertClass(f.schoolAID, f.teacherA1, "3-Alpha", 3, 2026)
	f.classA6ID = mustInsertClass(f.schoolAID, f.teacherA2, "6-Alpha", 6, 2026)
	f.classB4ID = mustInsertClass(f.schoolBID, f.teacherB1, "4-Beta", 4, 2026)

	t.Cleanup(func() {
		bg := context.Background()
		_, _ = pool.Exec(bg, `DELETE FROM student_profiles WHERE school_id = ANY($1::uuid[])`, []string{f.schoolAID, f.schoolBID})
		_, _ = pool.Exec(bg, `DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, []string{f.schoolAID, f.schoolBID})
		_, _ = pool.Exec(bg, `DELETE FROM schools WHERE id = ANY($1::uuid[])`, []string{f.schoolAID, f.schoolBID})
		_, _ = pool.Exec(bg, `DELETE FROM user_accounts WHERE LOWER(email) = ANY($1::text[])`, []string{
			strings.ToLower(fmt.Sprintf("school-custodian+%s@planetlogi.local", f.schoolAID)),
			strings.ToLower(fmt.Sprintf("school-custodian+%s@planetlogi.local", f.schoolBID)),
		})
		_, _ = pool.Exec(bg, `DELETE FROM user_accounts WHERE id = ANY($1::uuid[])`, []string{
			f.schoolAdminA, f.schoolAdminB, f.unassignedAdm, f.platformAdmin,
			f.teacherA1, f.teacherA2, f.teacherB1,
		})
	})

	return f
}

func TestSchoolAdminCrossSchoolAndTeacherBindingPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	svc := school.NewServiceWithPG(f.pool)
	svc.SetBcryptCostForTest(bcrypt.MinCost)

	// Unassigned SCHOOL_ADMIN fails closed on every endpoint.
	if _, err := svc.ListClassesContext(ctx, f.unassignedAdm, string(auth.RoleSchoolAdmin), ""); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected unassigned SCHOOL_ADMIN to be denied, got %v", err)
	}
	if _, err := svc.RunSchoolRolloverContext(ctx, f.unassignedAdm, string(auth.RoleSchoolAdmin), f.schoolAID, 2027); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected unassigned SCHOOL_ADMIN rollover denied, got %v", err)
	}

	// Teacher A1 sees only classA3ID (not classA6ID in same school, not classB4ID in school B).
	tClasses, err := svc.ListClassesContext(ctx, f.teacherA1, string(auth.RoleTeacher), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(tClasses) != 1 || tClasses[0].ID != f.classA3ID {
		t.Fatalf("expected only classA3ID for teacherA1, got %+v", tClasses)
	}
	if _, err := svc.GetClassHeatmapLocalizedContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA6ID, "en"); !errors.Is(err, school.ErrForbiddenClass) {
		t.Fatalf("expected teacherA1 forbidden on colleague classA6ID, got %v", err)
	}
	if _, err := svc.GetClassHeatmapLocalizedContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classB4ID, "en"); !errors.Is(err, school.ErrForbiddenClass) {
		t.Fatalf("expected teacherA1 forbidden on other school classB4ID, got %v", err)
	}

	// School Admin A sees both classes in School A, zero classes from School B.
	aClasses, err := svc.ListClassesContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), strings.ToUpper(f.schoolAID))
	if err != nil {
		t.Fatal(err)
	}
	if len(aClasses) != 2 {
		t.Fatalf("expected 2 classes for schoolAdminA, got %d", len(aClasses))
	}
	for _, c := range aClasses {
		if c.SchoolID != f.schoolAID {
			t.Fatalf("schoolAdminA saw class from another school: %+v", c)
		}
	}

	// Cross-school operations denied.
	if _, err := svc.ListClassesContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.schoolBID); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school filter denied, got %v", err)
	}
	if _, err := svc.ImportCSVContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classB4ID, "Alya Putri,4"); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school CSV denied, got %v", err)
	}
	if _, err := svc.GetClassHeatmapLocalizedContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classB4ID, "en"); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school heatmap denied, got %v", err)
	}
	if _, err := svc.CreateBulkAssignmentContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classB4ID, "Cross", "2027-07-10", []string{"dec-add-sub"}, 5, ""); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school assignment denied, got %v", err)
	}
	if _, err := svc.CreateClassContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), school.CreateClassInput{
		SchoolID:  f.schoolAID,
		Name:      "Cross Teacher Class",
		Grade:     4,
		TeacherID: f.teacherB1,
	}); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school teacher binding denied, got %v", err)
	}
	if _, err := svc.RunSchoolRolloverContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.schoolBID, 2027); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school rollover denied, got %v", err)
	}

	// Platform ADMIN must pass explicit schoolId for rollover in PG mode (never global!).
	if _, err := svc.RunSchoolRolloverContext(ctx, f.platformAdmin, string(auth.RoleAdmin), "", 2027); !errors.Is(err, school.ErrInvalidInput) {
		t.Fatalf("expected ADMIN rollover without schoolId to return ErrInvalidInput, got %v", err)
	}
}

func TestCSVProvisioningRealLoginBulkAssignmentDeliveryAndHeatmapPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	svc1 := school.NewServiceWithPG(f.pool)
	svc1.SetBcryptCostForTest(bcrypt.MinCost)

	// 1. CSV import provisions REAL loginable PostgreSQL accounts + wallet + streak.
	rep, err := svc1.ImportCSVContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, strings.Join([]string{
		"display_name,grade,preferred_locale",
		"Alya Putri,3,id",
		"Rizky Pratama,3,en",
		"X,3,en",
		"InvalidGrade,9,en",
		"BadLocale,3,fr",
	}, "\n"))
	if err != nil {
		t.Fatalf("ImportCSVContext: %v", err)
	}
	if rep.ImportedCount != 2 || rep.SkippedCount != 3 || len(rep.Issues) != 3 {
		t.Fatalf("unexpected CSV report: %+v", rep)
	}
	if rep.Issues[0].Row != 4 || rep.Issues[1].Row != 5 || rep.Issues[2].Row != 6 {
		t.Fatalf("unexpected physical line numbers: %+v", rep.Issues)
	}

	alya := rep.CreatedPilots[0]
	rizky := rep.CreatedPilots[1]
	if !alya.AccountProvisioned || alya.TempPassword == "" || !strings.HasPrefix(alya.TempPassword, "star-") {
		t.Fatalf("expected real provisioned one-time credentials for Alya, got %+v", alya)
	}

	// Verify real login via auth.Service!
	authCfg := config.Config{
		JWTAccessSecret:  "test-access-secret-123456",
		JWTRefreshSecret: "test-refresh-secret-123456",
		JWTAccessTTL:     time.Hour,
		JWTRefreshTTL:    24 * time.Hour,
	}
	authSvc := auth.NewService(authCfg, auth.NewPGStore(f.pool), nil, nil)
	principal, _, err := authSvc.Login(ctx, alya.Username, alya.TempPassword)
	if err != nil {
		t.Fatalf("provisioned student failed real auth.Service.Login: %v", err)
	}
	if principal.ID != alya.StudentID || principal.Role != auth.RoleStudent || principal.Grade != 3 {
		t.Fatalf("unexpected authenticated student principal: %+v", principal)
	}

	// Restart simulation: fresh service reads persisted roster WITHOUT exposing tempPassword.
	svc2 := school.NewServiceWithPG(f.pool)
	classesAfterRestart, err := svc2.ListClassesContext(ctx, f.teacherA1, string(auth.RoleTeacher), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(classesAfterRestart) != 1 || len(classesAfterRestart[0].Students) != 2 {
		t.Fatalf("expected persisted 2 students after restart, got %+v", classesAfterRestart)
	}
	for _, st := range classesAfterRestart[0].Students {
		if st.TempPassword != "" {
			t.Fatalf("plaintext temp password MUST NOT be returned after initial import: %+v", st)
		}
		if !st.AccountProvisioned {
			t.Fatalf("expected AccountProvisioned=true from PG, got %+v", st)
		}
	}

	// 2. Reject synthetic and wrong-grade skill codes.
	for _, bad := range [][]string{{"g3_fractions"}, {"g3_fractions_add"}, {"alg-linear-eq"}} {
		if _, err := svc2.CreateBulkAssignmentContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, "Invalid", "2027-07-10", bad, 4, ""); !errors.Is(err, school.ErrInvalidSkillForGrade) {
			t.Fatalf("expected ErrInvalidSkillForGrade for %v, got %v", bad, err)
		}
	}

	// 3. Deliver real bulk assignment (and verify idempotency on same requestId).
	bulk, err := svc2.CreateBulkAssignmentContext(
		ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID,
		"Grade 3 Multiplication Check", "2027-07-10",
		[]string{"num-mul-6-7-8-9", "geo-area-perimeter-rect"}, 4, "req-bulk-1",
	)
	if err != nil {
		t.Fatalf("CreateBulkAssignmentContext: %v", err)
	}
	if bulk.AssignedCount != 2 {
		t.Fatalf("expected AssignedCount=2, got %+v", bulk)
	}
	// A retry must recover the accepted request even after a grade change.
	if _, err := f.pool.Exec(ctx, "UPDATE classrooms SET grade=4 WHERE id=$1", f.classA3ID); err != nil {
		t.Fatal(err)
	}
	bulkDup, err := svc2.CreateBulkAssignmentContext(
		ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID,
		"Grade 3 Multiplication Check", "2027-07-10",
		[]string{"num-mul-6-7-8-9", "geo-area-perimeter-rect"}, 4, "req-bulk-1",
	)
	if err != nil || bulkDup.ID != bulk.ID {
		t.Fatalf("expected idempotent bulk assignment return, got id=%s err=%v", bulkDup.ID, err)
	}

	if _, err := f.pool.Exec(ctx, "UPDATE classrooms SET grade=3 WHERE id=$1", f.classA3ID); err != nil {
		t.Fatal(err)
	}
	// Student sees real TEACHER assignment and completes it to earn 5 AC.
	ledger := economy.NewPGLedger(f.pool)
	assignSvc := assignments.NewServiceWithDeps(f.pool, state.NewPGStore(f.pool), ledger)
	studentList, err := assignSvc.ListForStudent(ctx, alya.StudentID, "ALL", "TEACHER", 0)
	if err != nil {
		t.Fatalf("ListForStudent: %v", err)
	}
	if len(studentList) != 1 || studentList[0].Title != "Grade 3 Multiplication Check" || studentList[0].AssignedByRole != assignments.AssignedByTeacher {
		t.Fatalf("expected delivered TEACHER assignment for student, got %+v", studentList)
	}
	detail, err := assignSvc.GetDetail(ctx, alya.StudentID, studentList[0].ID, "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(detail.Questions) != 4 {
		t.Fatalf("expected 4 questions in delivered assignment, got %d", len(detail.Questions))
	}
	for _, q := range detail.Questions {
		prob, ok := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, "en")
		if !ok {
			t.Fatalf("template %s unavailable", q.Question.TemplateCode)
		}
		if _, _, err := assignSvc.SubmitQuestion(ctx, alya.StudentID, studentList[0].ID, q.Index, prob.Solution.CorrectAnswers, "en"); err != nil {
			t.Fatalf("SubmitQuestion q%d: %v", q.Index, err)
		}
	}

	// Teacher now sees real CompletedCount=1 / AssignedCount=2.
	listedAssigns, err := svc2.ListBulkAssignmentsContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(listedAssigns) != 1 || listedAssigns[0].CompletedCount != 1 || listedAssigns[0].AssignedCount != 2 {
		t.Fatalf("expected real completion progress 1/2, got %+v", listedAssigns)
	}

	// 4. Real progress-driven heatmap from training.Service (training_skill_stats).
	emptyCells, err := svc2.GetClassHeatmapLocalizedContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, "en")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range emptyCells {
		if c.AttemptedCount != 0 || c.AvgMasteryPct != 0 {
			t.Fatalf("expected zero heatmap before attempts, got %+v", c)
		}
	}

	trnSvc := training.NewServiceWithPG(f.pool, ledger)
	for i := 0; i < 10; i++ {
		if err := trnSvc.RecordSkillAttempt(ctx, alya.StudentID, fmt.Sprintf("a-mul-%d", i), "num-mul-6-7-8-9", true); err != nil {
			t.Fatal(err)
		}
		if err := trnSvc.RecordSkillAttempt(ctx, rizky.StudentID, fmt.Sprintf("r-mul-%d", i), "num-mul-6-7-8-9", i < 4); err != nil {
			t.Fatal(err)
		}
	}

	cells, err := svc2.GetClassHeatmapLocalizedContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, "en")
	if err != nil {
		t.Fatal(err)
	}
	var mulCell *school.TopicHeatmapCell
	for i := range cells {
		if cells[i].SkillCode == "num-mul-6-7-8-9" {
			mulCell = &cells[i]
			break
		}
	}
	if mulCell == nil {
		t.Fatal("missing num-mul-6-7-8-9 cell in PG heatmap")
	}
	if mulCell.StudentCount != 2 || mulCell.AttemptedCount != 2 || mulCell.AvgMasteryPct != 70 || mulCell.StrongCount != 1 || mulCell.WeakCount != 1 {
		t.Fatalf("unexpected real PG heatmap cell: %+v", *mulCell)
	}
}

func TestRolloverCalendarBoundaryConcurrencyAndIsolationPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	setupSvc := school.NewServiceWithPG(f.pool)
	setupSvc.SetBcryptCostForTest(bcrypt.MinCost)

	// Seed real students in Grade 3 (School A), Grade 6 (School A), and Grade 4 (School B).
	rA3, err := setupSvc.ImportCSVContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classA3ID, "Siti Nur,3\nBudi Jaya,3")
	if err != nil {
		t.Fatal(err)
	}
	rA6, err := setupSvc.ImportCSVContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classA6ID, "Chloe Lim,6")
	if err != nil {
		t.Fatal(err)
	}
	rB4, err := setupSvc.ImportCSVContext(ctx, f.schoolAdminB, string(auth.RoleSchoolAdmin), f.classB4ID, "Dimas Putra,4")
	if err != nil {
		t.Fatal(err)
	}

	// Insert a daily_orbit_prefs row for Siti to verify grade sync during promotion.
	sitiID := rA3.CreatedPilots[0].StudentID
	if _, err := f.pool.Exec(ctx, `
		INSERT INTO daily_orbit_prefs (student_id, grade) VALUES ($1::uuid, 3)
	`, sitiID); err != nil {
		t.Fatal(err)
	}

	// Premature rollover (1 second before July 1 00:00 WIB) -> ErrRolloverNotDue.
	before := school.NewServiceWithPG(f.pool)
	before.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 16, 59, 59, 0, time.UTC) })
	if _, err := before.RunSchoolRolloverContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.schoolAID, 2027); !errors.Is(err, school.ErrRolloverNotDue) {
		t.Fatalf("expected ErrRolloverNotDue before July 1 WIB, got %v", err)
	}

	// 10 concurrent rollover attempts across 10 separate Service instances at the exact boundary!
	const workers = 10
	results := make([]school.RolloverResult, workers)
	errs := make([]error, workers)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			inst := school.NewServiceWithPG(f.pool)
			inst.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 17, 0, 0, 0, time.UTC) })
			<-start
			results[idx], errs[idx] = inst.RunSchoolRolloverContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.schoolAID, 2027)
		}(i)
	}
	close(start)
	wg.Wait()

	freshRuns := 0
	alreadyRuns := 0
	for i := 0; i < workers; i++ {
		if errs[i] != nil {
			t.Fatalf("worker %d failed: %v", i, errs[i])
		}
		if results[i].AlreadyRan {
			alreadyRuns++
		} else {
			freshRuns++
			if results[i].PromotedCount != 2 || results[i].AlumniCount != 1 || results[i].ClassesUpdated != 2 {
				t.Fatalf("unexpected fresh rollover result: %+v", results[i])
			}
		}
	}
	if freshRuns != 1 || alreadyRuns != workers-1 {
		t.Fatalf("expected 1 fresh run and %d idempotent retries, got fresh=%d already=%d", workers-1, freshRuns, alreadyRuns)
	}

	// Verify DB state: School A Grade 3 -> 4, daily_orbit_prefs -> 4, Grade 6 -> alumni, School B untouched!
	var sitiGrade, sitiPrefsGrade int
	var chloeAlumni bool
	var chloeGradYear int
	var dimasGrade int
	if err := f.pool.QueryRow(ctx, `SELECT grade::int FROM student_profiles WHERE id = $1::uuid`, sitiID).Scan(&sitiGrade); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT grade::int FROM daily_orbit_prefs WHERE student_id = $1::uuid`, sitiID).Scan(&sitiPrefsGrade); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT is_alumni, COALESCE(graduated_academic_year, 0)::int FROM student_profiles WHERE id = $1::uuid`, rA6.CreatedPilots[0].StudentID).Scan(&chloeAlumni, &chloeGradYear); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT grade::int FROM student_profiles WHERE id = $1::uuid`, rB4.CreatedPilots[0].StudentID).Scan(&dimasGrade); err != nil {
		t.Fatal(err)
	}
	if sitiGrade != 4 || sitiPrefsGrade != 4 || !chloeAlumni || chloeGradYear != 2027 || dimasGrade != 4 {
		t.Fatalf("unexpected post-rollover state: siti=%d prefs=%d chloeAlumni=%v(%d) dimas=%d", sitiGrade, sitiPrefsGrade, chloeAlumni, chloeGradYear, dimasGrade)
	}

	// Audit log recorded once.
	var auditCount int
	if err := f.pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE action = 'SCHOOL_ACADEMIC_ROLLOVER' AND entity_id = $1`, f.schoolAID).Scan(&auditCount); err != nil {
		t.Fatal(err)
	}
	if auditCount != 1 {
		t.Fatalf("expected exactly 1 audit log row, got %d", auditCount)
	}
}

func TestSchoolHTTPAuthorizationPG(t *testing.T) {
	f := setupPGFixture(t)
	cfg := config.Config{JWTAccessSecret: "http-school-secret"}
	authSvc := auth.NewService(cfg, auth.NewPGStore(f.pool), nil, nil)
	schoolSvc := school.NewServiceWithPG(f.pool)
	schoolSvc.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 16, 0, 0, 0, time.UTC) })
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{school.NewHandler(schoolSvc, authSvc).RegisterRoutes},
	})

	mint := func(userID string, role auth.Role) string {
		claims := auth.TokenClaims{
			Role:             role,
			TokenType:        "access",
			RegisteredClaims: jwt.RegisteredClaims{Subject: userID, ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))},
		}
		tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return tok
	}

	cases := []struct {
		name   string
		method string
		path   string
		body   string
		tok    string
		want   int
	}{
		{"unauth list", "GET", "/api/v1/teacher/classes", "", "", 401},
		{"unassigned school admin list", "GET", "/api/v1/teacher/classes", "", mint(f.unassignedAdm, auth.RoleSchoolAdmin), 403},
		{"school admin A list", "GET", "/api/v1/teacher/classes", "", mint(f.schoolAdminA, auth.RoleSchoolAdmin), 200},
		{"school admin A cross-school heatmap", "GET", "/api/v1/teacher/classes/" + f.classB4ID + "/heatmap", "", mint(f.schoolAdminA, auth.RoleSchoolAdmin), 403},
		{"teacher A1 colleague class heatmap", "GET", "/api/v1/teacher/classes/" + f.classA6ID + "/heatmap", "", mint(f.teacherA1, auth.RoleTeacher), 403},
		{"teacher A1 synthetic skill", "POST", "/api/v1/teacher/classes/" + f.classA3ID + "/assignments", `{"title":"T","dueDate":"2027-07-10","skillCodes":["g3_fractions"],"questionCount":4}`, mint(f.teacherA1, auth.RoleTeacher), 400},
		{"teacher rollover forbidden", "POST", "/api/v1/teacher/rollover", `{"schoolId":"` + f.schoolAID + `","academicYear":2027}`, mint(f.teacherA1, auth.RoleTeacher), 403},
		{"school admin A premature rollover", "POST", "/api/v1/teacher/rollover", `{"schoolId":"` + f.schoolAID + `","academicYear":2027}`, mint(f.schoolAdminA, auth.RoleSchoolAdmin), 409},
		{"school admin A cross-school rollover", "POST", "/api/v1/teacher/rollover", `{"schoolId":"` + f.schoolBID + `","academicYear":2027}`, mint(f.schoolAdminA, auth.RoleSchoolAdmin), 403},
		{"admin missing schoolId rollover", "POST", "/api/v1/teacher/rollover", `{"academicYear":2027}`, mint(f.platformAdmin, auth.RoleAdmin), 400},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			if tc.tok != "" {
				req.Header.Set("Authorization", "Bearer "+tc.tok)
			}
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("%s: got %d, want %d: %s", tc.name, rec.Code, tc.want, rec.Body.String())
			}
		})
	}
	_ = http.StatusOK
}
