package school_test

import (
	"context"
	"encoding/json"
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
		_, _ = pool.Exec(bg, `
			DELETE FROM audit_logs
			WHERE entity_id IN (
				SELECT id::text FROM student_profiles WHERE school_id = ANY($1::uuid[])
			)
		`, []string{f.schoolAID, f.schoolBID})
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

	// Uppercase school UUID input must work for create and rollover without broadening scope.
	upperSchoolA := strings.ToUpper(f.schoolAID)
	createdUpper, err := svc.CreateClassContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), school.CreateClassInput{
		SchoolID:  upperSchoolA,
		Name:      "4-Upper Case",
		Grade:     4,
		TeacherID: f.teacherA2,
	})
	if err != nil {
		t.Fatalf("uppercase schoolId create class failed: %v", err)
	}
	if createdUpper.SchoolID != f.schoolAID {
		t.Fatalf("expected canonical schoolId %s, got %s", f.schoolAID, createdUpper.SchoolID)
	}
	rolloverSvc := school.NewServiceWithPG(f.pool)
	rolloverSvc.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 17, 0, 0, 0, time.UTC) })
	if _, err := rolloverSvc.RunSchoolRolloverContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), upperSchoolA, 2027); err != nil {
		t.Fatalf("uppercase schoolId rollover failed: %v", err)
	}
	rolloverRetry, err := rolloverSvc.RunSchoolRolloverContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), upperSchoolA, 2027)
	if err != nil || !rolloverRetry.AlreadyRan || rolloverRetry.SchoolID != f.schoolAID {
		t.Fatalf("expected uppercase rollover idempotent retry for canonical school, got %+v err=%v", rolloverRetry, err)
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
		{"teacher reissue colleague class", "POST", "/api/v1/teacher/classes/" + f.classA6ID + "/students/" + uuid.NewString() + "/reissue-credentials", "", mint(f.teacherA1, auth.RoleTeacher), 403},
		{"school admin cross-school reissue", "POST", "/api/v1/teacher/classes/" + f.classB4ID + "/students/" + uuid.NewString() + "/reissue-credentials", "", mint(f.schoolAdminA, auth.RoleSchoolAdmin), 403},
		{"teacher reissue missing student", "POST", "/api/v1/teacher/classes/" + f.classA3ID + "/students/" + uuid.NewString() + "/reissue-credentials", "", mint(f.teacherA1, auth.RoleTeacher), 404},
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

func TestCSVCancellationAndLockedDefaultGradeRevalidationPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	svc := school.NewServiceWithPG(f.pool)
	svc.SetBcryptCostForTest(bcrypt.MinCost)

	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := svc.ImportCSVContext(canceled, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, "Canceled Student,3"); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled for canceled import, got %v", err)
	}
	var canceledCount int
	if err := f.pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_profiles WHERE classroom_id = $1::uuid`, f.classA3ID).Scan(&canceledCount); err != nil {
		t.Fatal(err)
	}
	if canceledCount != 0 {
		t.Fatalf("cancelled CSV import persisted %d students", canceledCount)
	}

	lockTx, err := f.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lockTx.Rollback(ctx) }()
	var lockedOne int
	if err := lockTx.QueryRow(ctx, `SELECT 1 FROM classrooms WHERE id = $1::uuid FOR UPDATE`, f.classA3ID).Scan(&lockedOne); err != nil {
		t.Fatalf("lock classroom: %v", err)
	}
	type importResult struct {
		rep school.CSVImportReport
		err error
	}
	resultCh := make(chan importResult, 1)
	go func() {
		rep, importErr := svc.ImportCSVContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID,
			"display_name,grade\nAlya Default,\nBudi Explicit,3")
		resultCh <- importResult{rep: rep, err: importErr}
	}()
	deadline := time.Now().Add(10 * time.Second)
	waiting := 0
	for {
		if err := f.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM pg_stat_activity
			WHERE datname = current_database()
			  AND wait_event_type = 'Lock'
			  AND query LIKE '%FOR UPDATE OF c%'
		`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting > 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("CSV import never waited on classroom row lock")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if _, err := lockTx.Exec(ctx, `UPDATE classrooms SET grade = 4 WHERE id = $1::uuid`, f.classA3ID); err != nil {
		t.Fatalf("update classroom grade while locked: %v", err)
	}
	if err := lockTx.Commit(ctx); err != nil {
		t.Fatalf("commit locked classroom grade: %v", err)
	}
	var res importResult
	select {
	case res = <-resultCh:
	case <-time.After(10 * time.Second):
		t.Fatal("CSV import did not resume after classroom lock released")
	}
	if res.err != nil {
		t.Fatalf("import after lock revalidation failed: %v", res.err)
	}
	if res.rep.ImportedCount != 2 {
		t.Fatalf("expected 2 imported students, got %+v", res.rep)
	}
	rows, err := f.pool.Query(ctx, `
		SELECT first_name, grade::int
		FROM student_profiles
		WHERE classroom_id = $1::uuid AND school_id = $2::uuid
		ORDER BY first_name ASC
	`, f.classA3ID, f.schoolAID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	grades := map[string]int{}
	for rows.Next() {
		var name string
		var grade int
		if err := rows.Scan(&name, &grade); err != nil {
			t.Fatal(err)
		}
		grades[name] = grade
	}
	if grades["Alya Default"] != 4 || grades["Budi Explicit"] != 3 {
		t.Fatalf("expected default grade revalidated to 4 and explicit grade preserved at 3, got %+v", grades)
	}
}

func TestCredentialReissueAuthorizationAuditAndRecoveryPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	svc := school.NewServiceWithPG(f.pool)
	svc.SetBcryptCostForTest(bcrypt.MinCost)

	rep, err := svc.ImportCSVContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, "Alya Putri,3\nRizky Pratama,3")
	if err != nil {
		t.Fatalf("import CSV: %v", err)
	}
	alya := rep.CreatedPilots[0]
	rizky := rep.CreatedPilots[1]
	authCfg := config.Config{JWTAccessSecret: "credential-test-secret", JWTRefreshSecret: "credential-test-refresh", JWTAccessTTL: time.Hour, JWTRefreshTTL: 24 * time.Hour}
	authSvc := auth.NewService(authCfg, auth.NewPGStore(f.pool), nil, nil)
	if _, _, err := authSvc.Login(ctx, alya.Username, alya.TempPassword); err != nil {
		t.Fatalf("initial legacy CSV login failed: %v", err)
	}

	reissued, err := svc.ReissueStudentCredentialContext(ctx, f.teacherA1, string(auth.RoleTeacher), f.classA3ID, alya.StudentID)
	if err != nil {
		t.Fatalf("teacher reissue failed: %v", err)
	}
	if reissued.StudentID != alya.StudentID || reissued.Username != alya.Username {
		t.Fatalf("reissue changed student identity: before=%+v after=%+v", alya, reissued)
	}
	if !strings.HasPrefix(reissued.TempPassword, "star-") || reissued.TempPassword == alya.TempPassword {
		t.Fatalf("expected fresh one-time temp password, got %q", reissued.TempPassword)
	}
	if reissued.CredentialVersion != 2 || reissued.CredentialRotatedAt.IsZero() {
		t.Fatalf("expected credential rotation metadata, got %+v", reissued)
	}
	if _, _, err := authSvc.Login(ctx, alya.Username, alya.TempPassword); err == nil {
		t.Fatalf("old temporary password must stop working after reissue")
	}
	principal, _, err := authSvc.Login(ctx, reissued.Username, reissued.TempPassword)
	if err != nil {
		t.Fatalf("new temporary password failed login: %v", err)
	}
	if principal.ID != alya.StudentID || principal.Role != auth.RoleStudent || principal.Grade != 3 {
		t.Fatalf("unexpected principal after reissue: %+v", principal)
	}
	var storedHash, rotatedAtText, rotatedBy string
	var version int
	if err := f.pool.QueryRow(ctx, `
		SELECT password_hash, credential_version, COALESCE(credential_rotated_at::text, ''), COALESCE(credential_rotated_by::text, '')
		FROM student_profiles WHERE id = $1::uuid
	`, alya.StudentID).Scan(&storedHash, &version, &rotatedAtText, &rotatedBy); err != nil {
		t.Fatal(err)
	}
	if storedHash == reissued.TempPassword || strings.HasPrefix(storedHash, "star-") || !strings.HasPrefix(storedHash, "$2") {
		t.Fatalf("password_hash must store only bcrypt hash, got %q", storedHash)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(storedHash), []byte(reissued.TempPassword)); err != nil {
		t.Fatalf("stored hash does not verify new temp password: %v", err)
	}
	if version != 2 || rotatedAtText == "" || rotatedBy != f.teacherA1 {
		t.Fatalf("unexpected credential metadata: version=%d rotatedAt=%q rotatedBy=%q", version, rotatedAtText, rotatedBy)
	}
	classesAfter, err := svc.ListClassesContext(ctx, f.teacherA1, string(auth.RoleTeacher), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(classesAfter) != 1 || len(classesAfter[0].Students) != 2 {
		t.Fatalf("unexpected roster after reissue: %+v", classesAfter)
	}
	for _, st := range classesAfter[0].Students {
		if st.TempPassword != "" {
			t.Fatalf("roster read leaked temp password after reissue: %+v", st)
		}
	}

	// Authorization boundaries: school admin same school succeeds; colleague teacher and
	// cross-school admin are denied; mismatched class returns student not found.
	schoolAdminRes, err := svc.ReissueStudentCredentialContext(ctx, f.schoolAdminA, string(auth.RoleSchoolAdmin), f.classA3ID, rizky.StudentID)
	if err != nil {
		t.Fatalf("same-school admin reissue failed: %v", err)
	}
	if schoolAdminRes.Username != rizky.Username || schoolAdminRes.CredentialVersion != 2 {
		t.Fatalf("unexpected school admin reissue result: %+v", schoolAdminRes)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, f.teacherA2, string(auth.RoleTeacher), f.classA3ID, rizky.StudentID); !errors.Is(err, school.ErrForbiddenClass) {
		t.Fatalf("expected colleague teacher denial, got %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, f.schoolAdminB, string(auth.RoleSchoolAdmin), f.classA3ID, rizky.StudentID); !errors.Is(err, school.ErrForbiddenSchool) {
		t.Fatalf("expected cross-school admin denial, got %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, f.teacherA2, string(auth.RoleTeacher), f.classA6ID, rizky.StudentID); !errors.Is(err, school.ErrStudentNotFound) {
		t.Fatalf("expected student/class mismatch not found, got %v", err)
	}
	platformRes, err := svc.ReissueStudentCredentialContext(ctx, f.platformAdmin, string(auth.RoleAdmin), f.classA3ID, rizky.StudentID)
	if err != nil {
		t.Fatalf("platform admin reissue failed: %v", err)
	}
	if platformRes.CredentialVersion != 3 {
		t.Fatalf("expected credential version 3 after platform reissue, got %+v", platformRes)
	}
	var auditCount int
	if err := f.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE action = 'SCHOOL_STUDENT_CREDENTIAL_REISSUED'
		  AND entity_type = 'STUDENT'
		  AND entity_id IN ($1, $2)
	`, alya.StudentID, rizky.StudentID).Scan(&auditCount); err != nil {
		t.Fatal(err)
	}
	if auditCount != 3 {
		t.Fatalf("expected 3 credential reissue audit rows, got %d", auditCount)
	}
	var leaked int
	if err := f.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE diff_json::text LIKE '%' || $1 || '%'
		   OR diff_json::text LIKE '%' || $2 || '%'
		   OR diff_json::text LIKE '%' || $3 || '%'
	`, reissued.TempPassword, schoolAdminRes.TempPassword, platformRes.TempPassword).Scan(&leaked); err != nil {
		t.Fatal(err)
	}
	if leaked != 0 {
		t.Fatalf("audit log leaked plaintext temp password")
	}
}

func TestLegacySharedStateCutoverSurvivesAndIsUsablePG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	tag := uuid.NewString()[:8]
	legacyClassKey := "legacy-cls-" + tag
	legacySchoolName := "Legacy Cutover School " + tag
	payload := map[string]any{
		"classes": map[string]any{
			legacyClassKey: map[string]any{
				"id":           legacyClassKey,
				"schoolName":   legacySchoolName,
				"name":         "4-Legacy",
				"grade":        4,
				"teacherId":    f.teacherA1,
				"academicYear": 2027,
				"students": []map[string]any{
					{
						"studentId":    "legacy-stu-active-" + tag,
						"username":     "legacyraka" + tag,
						"tempPassword": "star-legacy123",
						"displayName":  "Raka Legacy",
						"maskedName":   "Raka L.",
						"grade":        4,
						"alumni":       false,
						"starPoints":   42,
						"masteryPct":   77,
					},
					{
						"studentId":    "legacy-stu-alumni-" + tag,
						"username":     "legacychloe" + tag,
						"tempPassword": "star-legacy456",
						"displayName":  "Chloe Legacy",
						"maskedName":   "Chloe L.",
						"grade":        6,
						"alumni":       true,
						"starPoints":   90,
						"masteryPct":   95,
					},
				},
			},
		},
		"assignments": map[string]any{
			legacyClassKey: []map[string]any{
				{
					"id":            "legacy-bulk-valid-" + tag,
					"classId":       legacyClassKey,
					"title":         "Legacy Valid Revision",
					"skillCodes":    []string{"dec-add-sub"},
					"questionCount": 4,
					"dueDate":       "2027-07-10",
					"assignedCount": 2,
					"createdAt":     "2027-06-01T08:00:00Z",
				},
				{
					"id":            "legacy-bulk-synth-" + tag,
					"classId":       legacyClassKey,
					"title":         "Legacy Synthetic Assignment",
					"skillCodes":    []string{"g3_fractions"},
					"questionCount": 10,
					"dueDate":       "2027-07-11",
					"assignedCount": 2,
					"createdAt":     "2027-06-01T09:00:00Z",
				},
			},
		},
		"rollovers": map[string]any{
			"2027": map[string]any{
				"targetYear":    2027,
				"alreadyRan":    false,
				"promotedCount": 1,
				"alumniCount":   1,
			},
		},
		"seq": 7,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `
		INSERT INTO shared_state (scope, key, payload)
		VALUES ('school_portal', 'state_v1', $1::jsonb)
		ON CONFLICT (scope, key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
	`, raw); err != nil {
		t.Fatalf("seed legacy shared_state: %v", err)
	}
	t.Cleanup(func() {
		bg := context.Background()
		var schoolIDs []string
		rows, _ := f.pool.Query(bg, `SELECT id::text FROM schools WHERE name = $1`, legacySchoolName)
		if rows != nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					schoolIDs = append(schoolIDs, id)
				}
			}
			rows.Close()
		}
		var studentIDs []string
		if len(schoolIDs) > 0 {
			srows, _ := f.pool.Query(bg, `SELECT id::text FROM student_profiles WHERE school_id = ANY($1::uuid[])`, schoolIDs)
			if srows != nil {
				for srows.Next() {
					var id string
					if srows.Scan(&id) == nil {
						studentIDs = append(studentIDs, id)
					}
				}
				srows.Close()
			}
			_, _ = f.pool.Exec(bg, `DELETE FROM student_profiles WHERE school_id = ANY($1::uuid[])`, schoolIDs)
		}
		_, _ = f.pool.Exec(bg, `DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, append(schoolIDs, studentIDs...))
		if len(schoolIDs) > 0 {
			_, _ = f.pool.Exec(bg, `DELETE FROM schools WHERE id = ANY($1::uuid[])`, schoolIDs)
			emails := make([]string, 0, len(schoolIDs))
			for _, id := range schoolIDs {
				emails = append(emails, strings.ToLower(fmt.Sprintf("school-custodian+%s@planetlogi.local", id)))
			}
			_, _ = f.pool.Exec(bg, `DELETE FROM user_accounts WHERE LOWER(email) = ANY($1::text[])`, emails)
		}
		_, _ = f.pool.Exec(bg, `DELETE FROM shared_state WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = f.pool.Exec(bg, `DELETE FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = f.pool.Exec(bg, `DELETE FROM user_accounts WHERE LOWER(email) = 'legacy-school-system@planetlogi.local'`)
	})

	svc := school.NewServiceWithPG(f.pool)
	svc.SetBcryptCostForTest(bcrypt.MinCost)
	if err := svc.MigrateLegacySchoolState(ctx); err != nil {
		t.Fatalf("MigrateLegacySchoolState: %v", err)
	}
	// Idempotent rerun must not duplicate or mutate imported records.
	if err := svc.MigrateLegacySchoolState(ctx); err != nil {
		t.Fatalf("idempotent MigrateLegacySchoolState: %v", err)
	}
	var preserved bool
	if err := f.pool.QueryRow(ctx, `
		SELECT payload->'classes' ? $1
		FROM shared_state WHERE scope = 'school_portal' AND key = 'state_v1'
	`, legacyClassKey).Scan(&preserved); err != nil || !preserved {
		t.Fatalf("legacy shared_state snapshot was not preserved: preserved=%v err=%v", preserved, err)
	}
	var summaryRaw []byte
	if err := f.pool.QueryRow(ctx, `
		SELECT summary FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'
	`).Scan(&summaryRaw); err != nil {
		t.Fatalf("cutover marker missing: %v", err)
	}
	var summary map[string]any
	if err := json.Unmarshal(summaryRaw, &summary); err != nil {
		t.Fatal(err)
	}
	if summary["students"] != float64(2) || summary["assignments"] != float64(2) || summary["rolloverReceipts"] != float64(1) {
		t.Fatalf("unexpected cutover summary: %+v", summary)
	}

	var schoolID, classID string
	if err := f.pool.QueryRow(ctx, `SELECT id::text FROM schools WHERE name = $1`, legacySchoolName).Scan(&schoolID); err != nil {
		t.Fatalf("legacy school not materialized: %v", err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT id::text FROM classrooms WHERE school_id = $1::uuid AND name = '4-Legacy'`, schoolID).Scan(&classID); err != nil {
		t.Fatalf("legacy classroom not materialized: %v", err)
	}
	var teacherID string
	var classYear int
	if err := f.pool.QueryRow(ctx, `
		SELECT COALESCE(teacher_id::text, ''), academic_year::int FROM classrooms WHERE id = $1::uuid
	`, classID).Scan(&teacherID, &classYear); err != nil {
		t.Fatal(err)
	}
	if teacherID != f.teacherA1 || classYear != 2027 {
		t.Fatalf("legacy classroom ownership/year not preserved: teacher=%q year=%d", teacherID, classYear)
	}

	classes, err := svc.ListClassesContext(ctx, f.platformAdmin, string(auth.RoleAdmin), strings.ToUpper(schoolID))
	if err != nil {
		t.Fatalf("list legacy classes via uppercase school filter: %v", err)
	}
	if len(classes) != 1 || len(classes[0].Students) != 2 {
		t.Fatalf("legacy roster not readable: %+v", classes)
	}
	var activeStudentID, activeUsername string
	foundAlumni := false
	for _, st := range classes[0].Students {
		if st.Username == "legacyraka"+tag {
			if st.Alumni || st.Grade != 4 || st.StarPoints != 42 || !st.AccountProvisioned || st.TempPassword != "" {
				t.Fatalf("legacy active roster entry corrupted: %+v", st)
			}
			activeStudentID = st.StudentID
			activeUsername = st.Username
		}
		if st.Username == "legacychloe"+tag {
			if !st.Alumni || st.Grade != 6 || st.StarPoints != 90 {
				t.Fatalf("legacy alumni roster entry corrupted: %+v", st)
			}
			foundAlumni = true
		}
	}
	if activeStudentID == "" || !foundAlumni {
		t.Fatalf("legacy roster usernames not preserved: %+v", classes[0].Students)
	}
	var legacyHash string
	var legacyVersion int
	if err := f.pool.QueryRow(ctx, `
		SELECT password_hash, credential_version FROM student_profiles WHERE id = $1::uuid
	`, activeStudentID).Scan(&legacyHash, &legacyVersion); err != nil {
		t.Fatal(err)
	}
	if legacyHash == "star-legacy123" || !strings.HasPrefix(legacyHash, "!locked-legacy-student") || legacyVersion != 1 {
		t.Fatalf("legacy plaintext credential must not be persisted; hash=%q version=%d", legacyHash, legacyVersion)
	}

	assignmentsList, err := svc.ListBulkAssignmentsContext(ctx, f.platformAdmin, string(auth.RoleAdmin), classID)
	if err != nil {
		t.Fatalf("list legacy assignments: %v", err)
	}
	if len(assignmentsList) != 2 {
		t.Fatalf("expected 2 legacy assignments preserved, got %+v", assignmentsList)
	}
	var validTemplateCount, synthTemplateCount int
	if err := f.pool.QueryRow(ctx, `
		SELECT
			(SELECT cardinality(template_codes) FROM classroom_bulk_assignments WHERE school_id = $1::uuid AND title = 'Legacy Valid Revision'),
			(SELECT cardinality(template_codes) FROM classroom_bulk_assignments WHERE school_id = $1::uuid AND title = 'Legacy Synthetic Assignment')
	`, schoolID).Scan(&validTemplateCount, &synthTemplateCount); err != nil {
		t.Fatal(err)
	}
	if validTemplateCount != 4 || synthTemplateCount != 0 {
		t.Fatalf("expected valid legacy assignment templates expanded and synthetic preserved without templates, got %d/%d", validTemplateCount, synthTemplateCount)
	}

	// Rollover receipt preserved: retry with uppercase schoolId returns AlreadyRan and exact legacy counts.
	rollRes, err := svc.RunSchoolRolloverContext(ctx, f.platformAdmin, string(auth.RoleAdmin), strings.ToUpper(schoolID), 2027)
	if err != nil {
		t.Fatalf("legacy rollover receipt lookup failed: %v", err)
	}
	if !rollRes.AlreadyRan || rollRes.PromotedCount != 1 || rollRes.AlumniCount != 1 || rollRes.SchoolID != schoolID {
		t.Fatalf("unexpected legacy rollover receipt result: %+v", rollRes)
	}
	var receiptCount int
	if err := f.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM school_academic_rollovers WHERE school_id = $1::uuid AND academic_year = 2027
	`, schoolID).Scan(&receiptCount); err != nil || receiptCount != 1 {
		t.Fatalf("expected single legacy rollover receipt, got %d err=%v", receiptCount, err)
	}

	// Records remain usable by new workflows: assign to active legacy students, deliver
	// to phase2_state, and reissue a fresh login credential for the locked legacy identity.
	postBulk, err := svc.CreateBulkAssignmentContext(
		ctx, f.platformAdmin, string(auth.RoleAdmin), classID,
		"Post-cutover Assignment", "2027-07-10", []string{"dec-add-sub"}, 4, "legacy-cutover-req-"+tag,
	)
	if err != nil {
		t.Fatalf("post-cutover bulk assignment failed: %v", err)
	}
	if postBulk.AssignedCount != 1 {
		t.Fatalf("expected 1 active legacy student assigned, got %+v", postBulk)
	}
	assignSvc := assignments.NewServiceWithDeps(f.pool, state.NewPGStore(f.pool), economy.NewPGLedger(f.pool))
	studentAssignments, err := assignSvc.ListForStudent(ctx, activeStudentID, "ALL", "TEACHER", 0)
	if err != nil {
		t.Fatalf("list assignments for legacy student: %v", err)
	}
	foundPost := false
	for _, a := range studentAssignments {
		if a.Title == "Post-cutover Assignment" {
			foundPost = true
		}
	}
	if !foundPost {
		t.Fatalf("post-cutover assignment was not delivered to legacy student: %+v", studentAssignments)
	}
	cred, err := svc.ReissueStudentCredentialContext(ctx, f.platformAdmin, string(auth.RoleAdmin), classID, activeStudentID)
	if err != nil {
		t.Fatalf("reissue credential for legacy student failed: %v", err)
	}
	authCfg := config.Config{JWTAccessSecret: "legacy-cutover-secret", JWTRefreshSecret: "legacy-cutover-refresh", JWTAccessTTL: time.Hour, JWTRefreshTTL: 24 * time.Hour}
	authSvc := auth.NewService(authCfg, auth.NewPGStore(f.pool), nil, nil)
	principal, _, err := authSvc.Login(ctx, cred.Username, cred.TempPassword)
	if err != nil || principal.ID != activeStudentID || cred.Username != activeUsername {
		t.Fatalf("reissued legacy credential unusable: principal=%+v cred=%+v err=%v", principal, cred, err)
	}
}

func TestLegacyMultiSchoolCutoverDeduplicatesCaseVariantsAndRolloverAttributionPG(t *testing.T) {
	f := setupPGFixture(t)
	ctx := context.Background()
	tag := uuid.NewString()[:8]
	alphaName := "Legacy Multi Alpha " + tag
	betaName := "Legacy Multi Beta " + tag
	alphaVariant := "  " + strings.ToUpper(alphaName) + "  "
	classAlpha1 := "legacy-multi-a1-" + tag
	classAlpha2 := "legacy-multi-a2-" + tag
	classBeta := "legacy-multi-b1-" + tag

	payload := map[string]any{
		"classes": map[string]any{
			classAlpha1: map[string]any{
				"id":           classAlpha1,
				"schoolName":   alphaName,
				"name":         "3-Alpha",
				"grade":        3,
				"teacherId":    f.teacherA1,
				"academicYear": 2027,
				"students":     []map[string]any{},
			},
			classAlpha2: map[string]any{
				"id":           classAlpha2,
				"schoolName":   alphaVariant,
				"name":         "4-Alpha",
				"grade":        4,
				"teacherId":    f.teacherA2,
				"academicYear": 2027,
				"students":     []map[string]any{},
			},
			classBeta: map[string]any{
				"id":           classBeta,
				"schoolName":   betaName,
				"name":         "5-Beta",
				"grade":        5,
				"teacherId":    f.teacherB1,
				"academicYear": 2027,
				"students":     []map[string]any{},
			},
		},
		"assignments": map[string]any{},
		"rollovers": map[string]any{
			"2027": map[string]any{
				"targetYear":    2027,
				"alreadyRan":    false,
				"promotedCount": 5,
				"alumniCount":   2,
			},
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	cleanup := func() {
		bg := context.Background()
		_, _ = f.pool.Exec(bg, `DELETE FROM schools WHERE LOWER(name) IN (LOWER($1), LOWER($2))`, alphaName, betaName)
		_, _ = f.pool.Exec(bg, `DELETE FROM shared_state WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = f.pool.Exec(bg, `DELETE FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'`)
		_, _ = f.pool.Exec(bg, `DELETE FROM user_accounts WHERE LOWER(email) = 'legacy-school-system@planetlogi.local'`)
	}
	cleanup()
	t.Cleanup(cleanup)

	if _, err := f.pool.Exec(ctx, `
		INSERT INTO shared_state (scope, key, payload)
		VALUES ('school_portal', 'state_v1', $1::jsonb)
		ON CONFLICT (scope, key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
	`, raw); err != nil {
		t.Fatalf("seed multi-school shared_state: %v", err)
	}

	svc := school.NewServiceWithPG(f.pool)
	svc.SetBcryptCostForTest(bcrypt.MinCost)
	if err := svc.MigrateLegacySchoolState(ctx); err != nil {
		t.Fatalf("MigrateLegacySchoolState: %v", err)
	}
	if err := svc.MigrateLegacySchoolState(ctx); err != nil {
		t.Fatalf("idempotent MigrateLegacySchoolState: %v", err)
	}

	var summaryRaw []byte
	if err := f.pool.QueryRow(ctx, `
		SELECT summary FROM school_legacy_cutover WHERE scope = 'school_portal' AND key = 'state_v1'
	`).Scan(&summaryRaw); err != nil {
		t.Fatalf("cutover marker missing: %v", err)
	}
	var summary map[string]any
	if err := json.Unmarshal(summaryRaw, &summary); err != nil {
		t.Fatal(err)
	}
	if summary["schools"] != float64(2) || summary["classrooms"] != float64(3) || summary["rolloverReceipts"] != float64(2) {
		t.Fatalf("unexpected multi-school cutover summary: %s", summaryRaw)
	}
	aggregates, ok := summary["rolloverAggregates"].([]any)
	if !ok || len(aggregates) != 1 {
		t.Fatalf("expected one legacy rollover aggregate record, got %s", summaryRaw)
	}
	aggregate, ok := aggregates[0].(map[string]any)
	if !ok {
		t.Fatalf("unexpected rollover aggregate shape: %s", summaryRaw)
	}
	if aggregate["targetYear"] != float64(2027) ||
		aggregate["promotedCount"] != float64(5) ||
		aggregate["alumniCount"] != float64(2) ||
		aggregate["scope"] != "multi_school_aggregate_unattributed" ||
		aggregate["attributedPerSchool"] != false ||
		aggregate["schools"] != float64(2) {
		t.Fatalf("unexpected legacy rollover aggregate evidence: %s", summaryRaw)
	}

	var alphaSchoolID, betaSchoolID string
	if err := f.pool.QueryRow(ctx, `SELECT id::text FROM schools WHERE LOWER(name) = LOWER($1)`, alphaName).Scan(&alphaSchoolID); err != nil {
		t.Fatalf("alpha school not deduplicated/materialized: %v", err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT id::text FROM schools WHERE LOWER(name) = LOWER($1)`, betaName).Scan(&betaSchoolID); err != nil {
		t.Fatalf("beta school not materialized: %v", err)
	}
	var schoolCount int
	if err := f.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM schools WHERE LOWER(name) IN (LOWER($1), LOWER($2))
	`, alphaName, betaName).Scan(&schoolCount); err != nil || schoolCount != 2 {
		t.Fatalf("case-variant school names must map to one canonical row each, got %d err=%v", schoolCount, err)
	}
	var alphaClasses, betaClasses int
	if err := f.pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM classrooms WHERE school_id = $1::uuid),
			(SELECT COUNT(*) FROM classrooms WHERE school_id = $2::uuid)
	`, alphaSchoolID, betaSchoolID).Scan(&alphaClasses, &betaClasses); err != nil {
		t.Fatal(err)
	}
	if alphaClasses != 2 || betaClasses != 1 {
		t.Fatalf("expected case-variant alpha classrooms under one canonical school and beta separate, got alpha=%d beta=%d", alphaClasses, betaClasses)
	}

	var receiptCount, totalPromoted, totalAlumni int
	if err := f.pool.QueryRow(ctx, `
		SELECT COUNT(*)::int,
		       COALESCE(SUM(promoted_count), 0)::int,
		       COALESCE(SUM(alumni_count), 0)::int
		FROM school_academic_rollovers
		WHERE school_id IN ($1::uuid, $2::uuid) AND academic_year = 2027
	`, alphaSchoolID, betaSchoolID).Scan(&receiptCount, &totalPromoted, &totalAlumni); err != nil {
		t.Fatal(err)
	}
	if receiptCount != 2 {
		t.Fatalf("expected exactly one rollover receipt per canonical school/year, got %d", receiptCount)
	}
	if totalPromoted != 0 || totalAlumni != 0 {
		t.Fatalf("multi-school legacy aggregate must not be fabricated or double-counted onto per-school receipts: promoted=%d alumni=%d", totalPromoted, totalAlumni)
	}
	var alphaUpdated, betaUpdated int
	if err := f.pool.QueryRow(ctx, `
		SELECT
			(SELECT classes_updated FROM school_academic_rollovers WHERE school_id = $1::uuid AND academic_year = 2027),
			(SELECT classes_updated FROM school_academic_rollovers WHERE school_id = $2::uuid AND academic_year = 2027)
	`, alphaSchoolID, betaSchoolID).Scan(&alphaUpdated, &betaUpdated); err != nil {
		t.Fatal(err)
	}
	if alphaUpdated != 2 || betaUpdated != 1 {
		t.Fatalf("expected per-school classes_updated evidence alpha=2 beta=1, got alpha=%d beta=%d", alphaUpdated, betaUpdated)
	}
}
