package school

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
)

func TestTeacherRBACAnd500StudentCSVImport(t *testing.T) {
	svc := NewService()

	// Teacher-1 sees only assigned classes (cls-3a, cls-6b), NOT cls-other
	classes := svc.ListClasses("teacher-1", "TEACHER")
	if len(classes) != 2 {
		t.Fatalf("expected 2 classes for teacher-1, got %d", len(classes))
	}
	if _, err := svc.GetClassHeatmap("teacher-1", "TEACHER", "cls-other"); !errors.Is(err, ErrForbiddenClass) {
		t.Fatalf("expected ErrForbiddenClass for unassigned class, got %v", err)
	}

	// Build 500 valid rows + 3 invalid rows
	var sb strings.Builder
	sb.WriteString("display_name,grade,preferred_locale\n")
	for i := 1; i <= 500; i++ {
		fmt.Fprintf(&sb, "Student%d Space,3,id\n", i)
	}
	sb.WriteString("X,3,en\n")      // invalid short name
	sb.WriteString("TooOld,9,en\n") // invalid grade (>6)
	sb.WriteString("BadLoc,3,fr\n") // invalid locale

	rep, err := svc.ImportCSV("teacher-1", "TEACHER", "cls-3a", sb.String())
	if err != nil {
		t.Fatalf("ImportCSV failed: %v", err)
	}
	if rep.ImportedCount != 500 || rep.SkippedCount != 3 || len(rep.Issues) != 3 {
		t.Fatalf("unexpected CSV report: imported=%d skipped=%d issues=%d", rep.ImportedCount, rep.SkippedCount, len(rep.Issues))
	}
	// In-memory mode must never claim synthetic credentials are real provisioned login accounts.
	for _, p := range rep.CreatedPilots {
		if p.AccountProvisioned || p.TempPassword != "" {
			t.Fatalf("in-memory import must not fabricate provisioned credentials: %+v", p)
		}
	}
}

func TestImportCSVReportsPhysicalStartLines(t *testing.T) {
	svc := NewService()
	report, err := svc.ImportCSV("teacher-1", "TEACHER", "cls-3a", "\ndisplay_name,grade\n\n  \"Long\nName\",3\nX,3\nInvalid,9\n")
	if err != nil {
		t.Fatal(err)
	}
	if report.ImportedCount != 1 || len(report.Issues) != 2 || report.Issues[0].Row != 6 || report.Issues[1].Row != 7 {
		t.Fatalf("unexpected physical line numbers: %+v", report)
	}
}

func TestImportCSVReportsNameLengthValidationReasons(t *testing.T) {
	maxName := strings.Repeat("A", 80)
	tooLong := strings.Repeat("A", 81)
	totalRows, rows, issues, err := parseCSVRows("X,3\n"+maxName+",3\n"+tooLong+",3\n", 3)
	if err != nil {
		t.Fatal(err)
	}
	if totalRows != 3 || len(rows) != 1 || len(issues) != 2 {
		t.Fatalf("unexpected name length parse result: total=%d rows=%d issues=%+v", totalRows, len(rows), issues)
	}
	if issues[0].Row != 1 || issues[0].Reason != "display name must be at least 2 characters" {
		t.Fatalf("short name must report the minimum length reason: %+v", issues[0])
	}
	if issues[1].Row != 3 || issues[1].Reason != "display name must be 80 characters or fewer" {
		t.Fatalf("too-long name must report the maximum length reason: %+v", issues[1])
	}
	_, rows, issues, err = parseCSVRows(tooLong+",3\n", 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 0 || len(issues) != 1 || issues[0].Reason != "display name must be 80 characters or fewer" {
		t.Fatalf("too-long name alone must report the maximum length reason: rows=%+v issues=%+v", rows, issues)
	}
}

func TestImportCSVPreservesUnicodeInitials(t *testing.T) {
	svc := NewService()
	report, err := svc.ImportCSV("teacher-1", "TEACHER", "cls-3a", "display_name,grade\nAlya élan,3\nBudi 李,3\nCitra putri,3\n")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"Alya É.", "Budi 李.", "Citra P."}
	if len(report.CreatedPilots) != len(want) {
		t.Fatalf("expected %d pilots, got %d", len(want), len(report.CreatedPilots))
	}
	for i, expected := range want {
		if got := report.CreatedPilots[i].MaskedName; got != expected {
			t.Errorf("pilot %d masked name = %q, want %q", i, got, expected)
		}
	}
}

func TestSchoolAdminScopingAndCrossSchoolDenial(t *testing.T) {
	svc := NewService()

	// Unassigned SCHOOL_ADMIN is denied everywhere (fail-closed).
	if _, err := svc.ListClassesContext(context.Background(), "unassigned-admin", string(auth.RoleSchoolAdmin), ""); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool for unassigned SCHOOL_ADMIN, got %v", err)
	}
	if _, err := svc.RunSchoolRolloverContext(context.Background(), "unassigned-admin", string(auth.RoleSchoolAdmin), demoSchoolIDMem, 2027); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on rollover for unassigned SCHOOL_ADMIN, got %v", err)
	}

	// Assign admin strictly to demoSchoolIDMem.
	svc.AssignSchoolAdmin(demoSchoolIDMem, "school-admin-a")
	classes, err := svc.ListClassesContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), "")
	if err != nil {
		t.Fatalf("ListClassesContext: %v", err)
	}
	if len(classes) != 2 {
		t.Fatalf("expected 2 classes in school A, got %d", len(classes))
	}
	// Cross-school list filter, heatmap, CSV, bulk assignment, class create, and rollover denied.
	if _, err := svc.ListClassesContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), otherSchoolIDMem); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on cross-school list filter, got %v", err)
	}
	if _, err := svc.GetClassHeatmap("school-admin-a", string(auth.RoleSchoolAdmin), "cls-other"); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on cross-school heatmap, got %v", err)
	}
	if _, err := svc.ImportCSV("school-admin-a", string(auth.RoleSchoolAdmin), "cls-other", "Alya Putri,4"); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on cross-school CSV import, got %v", err)
	}
	if _, err := svc.CreateBulkAssignment("school-admin-a", string(auth.RoleSchoolAdmin), "cls-other", "Cross School", "2027-07-10", []string{"dec-add-sub"}, 5); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on cross-school assignment, got %v", err)
	}
	if _, err := svc.CreateClassContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), CreateClassInput{
		SchoolID:  demoSchoolIDMem,
		Name:      "3-Cross",
		Grade:     3,
		TeacherID: "teacher-2", // belongs to other school!
	}); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool binding cross-school teacher, got %v", err)
	}
	if _, err := svc.RunSchoolRolloverContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), otherSchoolIDMem, 2027); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool on cross-school rollover, got %v", err)
	}
	// Teacher cannot run rollover.
	if _, err := svc.RunSchoolRolloverContext(context.Background(), "teacher-1", string(auth.RoleTeacher), demoSchoolIDMem, 2027); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected ErrForbiddenSchool for teacher rollover, got %v", err)
	}
}

func TestAnnualPromotionCalendarPolicyAndPerSchoolIsolation(t *testing.T) {
	svc := NewService()
	svc.AssignSchoolAdmin(demoSchoolIDMem, "school-admin-a")

	// Before July 1, 2027 WIB (2027-06-30 23:59:59 WIB = 16:59:59 UTC): must reject 2027 rollover.
	svc.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 16, 59, 59, 0, time.UTC) })
	if _, err := svc.RunSchoolRolloverContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), demoSchoolIDMem, 2027); !errors.Is(err, ErrRolloverNotDue) {
		t.Fatalf("expected ErrRolloverNotDue before WIB midnight boundary, got %v", err)
	}

	// Exact boundary: 2027-07-01 00:00:00 WIB = 2027-06-30 17:00:00 UTC.
	svc.SetClockForTest(func() time.Time { return time.Date(2027, 6, 30, 17, 0, 0, 0, time.UTC) })
	// Past year rejected.
	if _, err := svc.RunSchoolRolloverContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), demoSchoolIDMem, 2026); !errors.Is(err, ErrRolloverYearInvalid) {
		t.Fatalf("expected ErrRolloverYearInvalid for past year 2026, got %v", err)
	}

	r1, err := svc.RunSchoolRolloverContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), demoSchoolIDMem, 2027)
	if err != nil {
		t.Fatalf("rollover failed: %v", err)
	}
	if r1.AlreadyRan || r1.PromotedCount != 3 || r1.AlumniCount != 2 || r1.ClassesUpdated != 2 {
		t.Fatalf("unexpected first rollover result: %+v", r1)
	}

	// Re-running same school & year MUST be idempotent.
	r2, err := svc.RunSchoolRolloverContext(context.Background(), "school-admin-a", string(auth.RoleSchoolAdmin), demoSchoolIDMem, 2027)
	if err != nil {
		t.Fatalf("second rollover failed: %v", err)
	}
	if !r2.AlreadyRan || r2.PromotedCount != 3 || r2.AlumniCount != 2 {
		t.Fatalf("expected second rollover for 2027 to report AlreadyRan=true, got %+v", r2)
	}

	// School B must remain completely untouched at academic year 2026.
	otherClasses := svc.ListClasses("teacher-2", string(auth.RoleTeacher))
	if len(otherClasses) != 1 || otherClasses[0].AcademicYear != 2026 || otherClasses[0].Grade != 4 {
		t.Fatalf("other school was unexpectedly mutated by school A rollover: %+v", otherClasses)
	}
}

func TestRealHeatmapProgressAndGradeSkillValidation(t *testing.T) {
	svc := NewService()

	// Without recorded attempts, heatmap must honestly report 0% and AttemptedCount=0 (no synthetic presets).
	cellsEmpty, err := svc.GetClassHeatmapLocalized("teacher-1", "TEACHER", "cls-3a", "id")
	if err != nil {
		t.Fatalf("GetClassHeatmapLocalized: %v", err)
	}
	if len(cellsEmpty) == 0 {
		t.Fatal("expected non-empty curriculum skill cells for Grade 3")
	}
	validG3 := make(map[string]bool)
	for _, tpl := range mathengine.TemplatesForGrade(3) {
		validG3[tpl.SkillCode] = true
	}
	for _, c := range cellsEmpty {
		if !validG3[c.SkillCode] {
			t.Errorf("heatmap skill code %q is not a real Grade 3 mathengine skill", c.SkillCode)
		}
		if c.AttemptedCount != 0 || c.AvgMasteryPct != 0 || c.WeakCount != 0 || c.StrongCount != 0 {
			t.Errorf("expected honest zero metrics without attempts, got %+v", c)
		}
		if c.StudentCount != 3 {
			t.Errorf("expected StudentCount=3, got %d", c.StudentCount)
		}
	}

	// Record real student progress and verify exact averages/weak/strong counts.
	svc.RecordStudentProgressForTest("stu-3a-1", "num-mul-6-7-8-9", 90)
	svc.RecordStudentProgressForTest("stu-3a-2", "num-mul-6-7-8-9", 50)
	cellsAfter, err := svc.GetClassHeatmapLocalized("teacher-1", "TEACHER", "cls-3a", "en")
	if err != nil {
		t.Fatal(err)
	}
	foundMul := false
	for _, c := range cellsAfter {
		if c.SkillCode == "num-mul-6-7-8-9" {
			foundMul = true
			if c.AttemptedCount != 2 || c.AvgMasteryPct != 70 || c.StrongCount != 1 || c.WeakCount != 1 {
				t.Fatalf("unexpected real heatmap aggregation: %+v", c)
			}
		}
	}
	if !foundMul {
		t.Fatal("missing num-mul-6-7-8-9 in Grade 3 heatmap")
	}

	// Reject empty input, synthetic skill codes, and wrong-grade skill codes.
	if _, err := svc.CreateBulkAssignment("teacher-1", "TEACHER", "cls-3a", "", "2027-07-10", []string{"num-mul-6-7-8-9"}, 10); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for empty title, got %v", err)
	}
	if _, err := svc.CreateBulkAssignment("teacher-1", "TEACHER", "cls-3a", "Title", "", []string{"num-mul-6-7-8-9"}, 10); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for empty dueDate, got %v", err)
	}
	for _, bad := range [][]string{
		{},
		{"g3_fractions"},
		{"g3_fractions_add"},
		{"alg-linear-eq"}, // Grade 6 skill on Grade 3 class!
	} {
		if _, err := svc.CreateBulkAssignment("teacher-1", "TEACHER", "cls-3a", "Bad Skills", "2027-07-10", bad, 10); !errors.Is(err, ErrInvalidSkillForGrade) {
			t.Fatalf("expected ErrInvalidSkillForGrade for %v, got %v", bad, err)
		}
	}

	// Valid Grade 3 skills succeed.
	rec, err := svc.CreateBulkAssignment("teacher-1", "TEACHER", "cls-3a", "Multiplication & Area", "2027-07-10", []string{"num-mul-6-7-8-9", "geo-area-perimeter-rect"}, 6)
	if err != nil {
		t.Fatalf("expected valid bulk assignment to succeed, got %v", err)
	}
	if rec.AssignedCount != 3 || rec.QuestionCount != 6 {
		t.Fatalf("unexpected bulk assignment record: %+v", rec)
	}
}

func TestCSVTracksDefaultGradeSeparatelyFromExplicitGrade(t *testing.T) {
	_, rows, issues, err := parseCSVRows("Alya,,id\nBudi,3,en\nCitra", 3)
	if err != nil || len(issues) != 0 || len(rows) != 3 {
		t.Fatalf("parseCSVRows: rows=%v issues=%v err=%v", rows, issues, err)
	}
	if !rows[0].useClassGrade || rows[1].useClassGrade || !rows[2].useClassGrade {
		t.Fatalf("only blank or absent grades should follow a concurrent rollover: %+v", rows)
	}
}

func TestImportCSVCancellationDoesNotMutateMemoryRoster(t *testing.T) {
	svc := NewService()
	before := svc.ListClasses("teacher-1", "TEACHER")
	beforeCount := 0
	for _, cls := range before {
		if cls.ID == "cls-3a" {
			beforeCount = len(cls.Students)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.ImportCSVContext(ctx, "teacher-1", "TEACHER", "cls-3a", "Alya Putri,3\nRizky Pratama,3"); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	after := svc.ListClasses("teacher-1", "TEACHER")
	for _, cls := range after {
		if cls.ID == "cls-3a" && len(cls.Students) != beforeCount {
			t.Fatalf("cancelled import mutated roster: before=%d after=%d", beforeCount, len(cls.Students))
		}
	}
}

func TestSchoolAdminUppercaseSchoolIdentifierInMemory(t *testing.T) {
	svc := NewService()
	svc.AssignSchoolAdmin(demoSchoolIDMem, "school-admin-a")
	ctx := context.Background()
	upper := strings.ToUpper(demoSchoolIDMem)
	classes, err := svc.ListClassesContext(ctx, "school-admin-a", string(auth.RoleSchoolAdmin), upper)
	if err != nil || len(classes) != 2 {
		t.Fatalf("uppercase list filter failed: classes=%d err=%v", len(classes), err)
	}
	created, err := svc.CreateClassContext(ctx, "school-admin-a", string(auth.RoleSchoolAdmin), CreateClassInput{
		SchoolID:  upper,
		Name:      "3-Upper",
		Grade:     3,
		TeacherID: "teacher-1",
	})
	if err != nil {
		t.Fatalf("uppercase create class failed: %v", err)
	}
	if created.SchoolID != demoSchoolIDMem {
		t.Fatalf("expected canonical school id, got %q", created.SchoolID)
	}
	res, err := svc.RunSchoolRolloverContext(ctx, "school-admin-a", string(auth.RoleSchoolAdmin), upper, 2027)
	if err != nil {
		t.Fatalf("uppercase rollover failed: %v", err)
	}
	if res.SchoolID != demoSchoolIDMem || res.AlreadyRan {
		t.Fatalf("unexpected uppercase rollover result: %+v", res)
	}
}

func TestReissueStudentCredentialInMemoryScoping(t *testing.T) {
	svc := NewService()
	svc.AssignSchoolAdmin(demoSchoolIDMem, "school-admin-a")
	ctx := context.Background()

	res, err := svc.ReissueStudentCredentialContext(ctx, "teacher-1", string(auth.RoleTeacher), "cls-3a", "stu-3a-1")
	if err != nil {
		t.Fatalf("teacher own-class reissue failed: %v", err)
	}
	if res.StudentID != "stu-3a-1" || res.Username != "raka3a" || !strings.HasPrefix(res.TempPassword, "star-") {
		t.Fatalf("unexpected reissue result: %+v", res)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, "teacher-2", string(auth.RoleTeacher), "cls-3a", "stu-3a-1"); !errors.Is(err, ErrForbiddenClass) {
		t.Fatalf("expected colleague teacher denial, got %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, "school-admin-a", string(auth.RoleSchoolAdmin), "cls-other", "stu-other"); !errors.Is(err, ErrForbiddenSchool) && !errors.Is(err, ErrClassNotFound) {
		t.Fatalf("expected cross-school denial, got %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, "unassigned-admin", string(auth.RoleSchoolAdmin), "cls-3a", "stu-3a-1"); !errors.Is(err, ErrForbiddenSchool) {
		t.Fatalf("expected unassigned school admin denial, got %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, "school-admin-a", string(auth.RoleSchoolAdmin), "cls-6b", "stu-6b-1"); err != nil {
		t.Fatalf("school admin same-school reissue failed: %v", err)
	}
	if _, err := svc.ReissueStudentCredentialContext(ctx, "teacher-1", string(auth.RoleTeacher), "cls-3a", "missing-student"); !errors.Is(err, ErrStudentNotFound) {
		t.Fatalf("expected ErrStudentNotFound, got %v", err)
	}
}
