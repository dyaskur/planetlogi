package school

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
)

func TestTeacherRBACAnd500StudentCSVImport(t *testing.T) {
	svc := NewService()

	// Teacher-1 sees only assigned classes (cls-3a, cls-6b), NOT cls-other
	classes := svc.ListClasses("teacher-1", "TEACHER")
	if len(classes) != 2 {
		t.Fatalf("expected 2 classes for teacher-1, got %d", len(classes))
	}
	if _, err := svc.GetClassHeatmap("teacher-1", "TEACHER", "cls-other"); err != ErrForbiddenClass {
		t.Fatalf("expected ErrForbiddenClass for unassigned class, got %v", err)
	}

	// Build 500 valid rows + 2 invalid rows
	var sb strings.Builder
	sb.WriteString("display_name,grade\n")
	for i := 1; i <= 500; i++ {
		sb.WriteString(fmt.Sprintf("Student%d Space,3\n", i))
	}
	sb.WriteString("X,3\n")      // invalid short name
	sb.WriteString("TooOld,9\n") // invalid grade (>6)

	rep, err := svc.ImportCSV("teacher-1", "TEACHER", "cls-3a", sb.String())
	if err != nil {
		t.Fatalf("ImportCSV failed: %v", err)
	}
	if rep.ImportedCount != 500 || rep.SkippedCount != 2 || len(rep.Issues) != 2 {
		t.Fatalf("unexpected CSV report: imported=%d skipped=%d issues=%d", rep.ImportedCount, rep.SkippedCount, len(rep.Issues))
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

func TestAnnualPromotionRolloverIsIdempotent(t *testing.T) {
	svc := NewService()

	r1 := svc.RunAnnualPromotion(2027)
	if r1.AlreadyRan || r1.PromotedCount != 3 || r1.AlumniCount != 2 {
		t.Fatalf("unexpected first rollover result: %+v", r1)
	}
	// Re-running same academic year MUST be idempotent
	r2 := svc.RunAnnualPromotion(2027)
	if !r2.AlreadyRan {
		t.Fatalf("expected second rollover for 2027 to report AlreadyRan=true, got %+v", r2)
	}
}

func TestDemoTeacherAccessRealHeatmapSkillsAndValidation(t *testing.T) {
	svc := NewService()

	// Seeded demo teacher UUID sees cls-3a and cls-6b
	classes := svc.ListClasses(DemoTeacherUUID, "TEACHER")
	if len(classes) != 2 {
		t.Fatalf("expected 2 demo classes for DemoTeacherUUID, got %d", len(classes))
	}

	// Heatmap cells map to real mathengine skill codes for Grade 3
	cells, err := svc.GetClassHeatmapLocalized(DemoTeacherUUID, "TEACHER", "cls-3a", "id")
	if err != nil {
		t.Fatalf("GetClassHeatmapLocalized: %v", err)
	}
	if len(cells) == 0 {
		t.Fatal("expected non-empty heatmap cells")
	}
	validG3 := make(map[string]bool)
	for _, tpl := range mathengine.TemplatesForGrade(3) {
		validG3[tpl.SkillCode] = true
	}
	for _, c := range cells {
		if !validG3[c.SkillCode] {
			t.Errorf("heatmap skill code %q is not a real Grade 3 mathengine skill", c.SkillCode)
		}
	}

	// Empty title or dueDate rejected
	if _, err := svc.CreateBulkAssignment(DemoTeacherUUID, "TEACHER", "cls-3a", "", "2027-02-01", nil, 10); err != ErrInvalidInput {
		t.Fatalf("expected ErrInvalidInput for empty title, got %v", err)
	}
	if _, err := svc.CreateBulkAssignment(DemoTeacherUUID, "TEACHER", "cls-3a", "Title", "", nil, 10); err != ErrInvalidInput {
		t.Fatalf("expected ErrInvalidInput for empty dueDate, got %v", err)
	}
}

func TestSchoolPortalPersistsAcrossRestartPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, schoolStateScope, schoolStateKey)
	})
	_, _ = pool.Exec(ctx, `DELETE FROM shared_state WHERE scope = $1 AND key = $2`, schoolStateScope, schoolStateKey)

	svc1 := NewServiceWithPG(pool)
	if _, err := svc1.CreateBulkAssignment(DemoTeacherUUID, "TEACHER", "cls-3a", "Persisted Revision", "2027-03-01", []string{"g3_fractions_add"}, 10); err != nil {
		t.Fatalf("CreateBulkAssignment: %v", err)
	}

	svc2 := NewServiceWithPG(pool)
	list, err := svc2.ListBulkAssignments(DemoTeacherUUID, "TEACHER", "cls-3a")
	if err != nil {
		t.Fatalf("ListBulkAssignments after restart: %v", err)
	}
	if len(list) != 1 || list[0].Title != "Persisted Revision" {
		t.Fatalf("expected persisted bulk assignment after restart, got %+v", list)
	}
}
