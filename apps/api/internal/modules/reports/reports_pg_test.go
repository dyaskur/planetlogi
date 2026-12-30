package reports

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestReportsAuthorizationAndRealStatsPG(t *testing.T) {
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

	hashBytes, err := bcrypt.GenerateFromPassword([]byte("pass-123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hash := string(hashBytes)
	tag := uuid.NewString()[:8]
	fixedNow := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC) // 2026-12-26 17:00 WIB

	mustInsertUser := func(role, email, name string) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO user_accounts (role, email, display_name, password_hash, preferred_locale, timezone)
			VALUES ($1, $2, $3, $4, 'en', 'Asia/Jakarta')
			RETURNING id::text
		`, role, email, name, hash).Scan(&id); err != nil {
			t.Fatalf("insert user %s: %v", role, err)
		}
		return id
	}
	mustInsertSchool := func(name string) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO schools (name, country_code, academic_rollover_month, academic_rollover_day, timezone)
			VALUES ($1, 'ID', 7, 1, 'Asia/Jakarta')
			RETURNING id::text
		`, name).Scan(&id); err != nil {
			t.Fatalf("insert school: %v", err)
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
	mustInsertClass := func(schoolID, teacherID, name string, grade int) string {
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO classrooms (school_id, teacher_id, name, grade, academic_year)
			VALUES ($1::uuid, $2::uuid, $3, $4, 2026)
			RETURNING id::text
		`, schoolID, teacherID, name, grade).Scan(&id); err != nil {
			t.Fatalf("insert classroom: %v", err)
		}
		return id
	}
	mustInsertStudent := func(parentID, schoolID, classID, loginID, firstName, masked string, grade int) string {
		crewCode := strings.ReplaceAll(uuid.NewString(), "-", "")[:9]
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles (
				parent_account_id, school_id, classroom_id, login_id, password_hash,
				first_name, masked_display_name, grade, preferred_locale, timezone, crew_code
			) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, 'en', 'Asia/Jakarta', $9)
			RETURNING id::text
		`, parentID, schoolID, classID, loginID, hash, firstName, masked, grade, crewCode).Scan(&id); err != nil {
			t.Fatalf("insert student %s: %v", loginID, err)
		}
		return id
	}

	parentA := mustInsertUser("PARENT", "parent-a-"+tag+"@example.com", "Parent A")
	parentB := mustInsertUser("PARENT", "parent-b-"+tag+"@example.com", "Parent B")
	teacherA1 := mustInsertUser("TEACHER", "teacher-a1-"+tag+"@example.com", "Teacher A1")
	teacherB1 := mustInsertUser("TEACHER", "teacher-b1-"+tag+"@example.com", "Teacher B1")
	adminA := mustInsertUser("SCHOOL_ADMIN", "admin-a-"+tag+"@example.com", "Admin A")
	unassigned := mustInsertUser("SCHOOL_ADMIN", "admin-u-"+tag+"@example.com", "Unassigned")

	schoolA := mustInsertSchool("School A " + tag)
	schoolB := mustInsertSchool("School B " + tag)
	mustLinkMember(schoolA, teacherA1, "TEACHER")
	mustLinkMember(schoolA, adminA, "SCHOOL_ADMIN")
	mustLinkMember(schoolB, teacherB1, "TEACHER")

	classA := mustInsertClass(schoolA, teacherA1, "3-Alpha", 3)
	classB := mustInsertClass(schoolB, teacherB1, "3-Beta", 3)

	// Child A1 has real streak, wallet, calendar days, and formula-like masked name to verify CSV safety.
	childA1 := mustInsertStudent(parentA, schoolA, classA, "secret-login-a1-"+tag, "Raka SecretSurname", "=SUM(A1)", 3)
	// Child A2 has NO streak row and NO attempts — verifies zero invented stats!
	childA2 := mustInsertStudent(parentA, schoolA, classA, "secret-login-a2-"+tag, "Dina", "Dina M.", 3)
	childB := mustInsertStudent(parentB, schoolB, classB, "secret-login-b-"+tag, "Bima", "Bima K.", 3)

	var mathSubjectID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM subjects WHERE code = 'math' LIMIT 1`).Scan(&mathSubjectID); err != nil {
		t.Fatalf("select math subject: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO student_wallets (student_id, total_sp) VALUES ($1::uuid, 42)`, childA1); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage, today_correct_count, today_local_date)
		VALUES ($1::uuid, $2::uuid, 4, 7, 1, 2, 5, '2026-12-26'::date)
	`, childA1, mathSubjectID); err != nil {
		t.Fatal(err)
	}
	// Child B has a stale today snapshot (yesterday): TodayCorrectCount must project as 0.
	if _, err := pool.Exec(ctx, `
		INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage, today_correct_count, today_local_date)
		VALUES ($1::uuid, $2::uuid, 2, 3, 0, 1, 4, '2026-12-25'::date)
	`, childB, mathSubjectID); err != nil {
		t.Fatal(err)
	}
	for _, dt := range []string{"2026-12-24", "2026-12-25", "2026-12-26"} {
		if _, err := pool.Exec(ctx, `
			INSERT INTO streak_calendar_days (student_id, subject_id, local_date, status)
			VALUES ($1::uuid, $2::uuid, $3::date, 'COMPLETED')
		`, childA1, mathSubjectID, dt); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO daily_orbit_sessions (student_id, subject_id, local_date, tier, questions_json, correct_count, total_sp_earned, completed_at)
		VALUES ($1::uuid, $2::uuid, '2026-12-26'::date, 'ELEMENTARY', '[]'::jsonb, 8, 12, NOW())
	`, childA1, mathSubjectID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO training_skill_stats (student_id, skill_code, recent_results, recent_window_count, recent_correct_count, proficiency_pct, proficiency_tier, best_session_score, best_stars)
		VALUES
			($1::uuid, 'num-mul-6-7-8-9', '[true,true,true,true,true,true,true,true,true,false]'::jsonb, 10, 9, 90, 'MASTERY', 9, 3),
			($1::uuid, 'num-div-remainder', '[false,false,false,false,true,true,false,false,true,true]'::jsonb, 10, 4, 40, 'BEGINNING', 4, 1)
	`, childA1); err != nil {
		t.Fatal(err)
	}

	cfg := config.Config{AppEnv: "test", JWTAccessSecret: testJWTSecret, AllowedOrigins: []string{"http://localhost:5173"}}
	ledger := economy.NewPGLedger(pool)
	authSvc := auth.NewService(cfg, auth.NewPGStore(pool), nil, nil)
	trnSvc := training.NewServiceWithPG(pool, ledger)
	acadSvc := academy.NewServiceWithStore(state.NewPGStore(pool), ledger)
	stkSvc := streak.NewServiceWithPG(pool)
	schSvc := school.NewServiceWithPG(pool)
	schSvc.SetClockForTest(func() time.Time { return fixedNow })

	h := NewHandler(trnSvc, authSvc)
	h.SetPool(pool)
	h.SetAcademyService(acadSvc)
	h.SetStreakService(stkSvc)
	h.SetSchoolService(schSvc)
	h.SetNowFunc(func() time.Time { return fixedNow })

	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{h.RegisterRoutes}})
	ts := httptest.NewServer(app.Router)
	t.Cleanup(ts.Close)

	parentATok := mintTestToken(t, parentA, "PARENT", "Parent A", 0)
	parentBTok := mintTestToken(t, parentB, "PARENT", "Parent B", 0)
	stuA1Tok := mintTestToken(t, childA1, "STUDENT", "Raka", 3)
	teacherA1Tok := mintTestToken(t, teacherA1, "TEACHER", "Teacher A1", 0)
	adminATok := mintTestToken(t, adminA, "SCHOOL_ADMIN", "Admin A", 0)
	unassignedTok := mintTestToken(t, unassigned, "SCHOOL_ADMIN", "Unassigned", 0)

	// The on-screen report follows the selected child, same as the exports.
	if got := getProficiency(t, ts, "/api/v1/reports/proficiency?childId="+childA1, parentATok); got.MasteryCount != 1 || got.BeginningCount != 1 {
		t.Fatalf("parent A reading child A1: got %d mastery / %d beginning, want 1 / 1", got.MasteryCount, got.BeginningCount)
	}
	if got := getProficiency(t, ts, "/api/v1/reports/proficiency?childId="+childA2, parentATok); got.MasteryCount != 0 {
		t.Fatalf("parent A reading child A2: got %d mastery, want 0", got.MasteryCount)
	}

	// Parent insights (#122): strict parent-child linkage, sibling isolation, and real lastPracticedAt.
	t.Run("parent_insights_linkage_siblings_and_last_practiced", func(t *testing.T) {
		for _, tc := range []struct {
			name, path, tok string
		}{
			{"parent A cannot view family B insights", "/api/v1/reports/parent-insights?childId=" + childB, parentATok},
			{"parent B cannot view family A1 insights", "/api/v1/reports/parent-insights?childId=" + childA1, parentBTok},
			{"student cannot read parent insights", "/api/v1/reports/parent-insights?childId=" + childA1, stuA1Tok},
			{"teacher cannot read parent insights", "/api/v1/reports/parent-insights?childId=" + childA1, teacherA1Tok},
		} {
			resp := doAuthGet(t, ts, tc.path, tc.tok)
			resp.Body.Close()
			if resp.StatusCode != http.StatusForbidden {
				t.Fatalf("%s: expected 403, got %d", tc.name, resp.StatusCode)
			}
		}

		// Sibling A1 has weak num-div-remainder (4/10) with real DB updated_at.
		a1 := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId="+childA1+"&locale=en", parentATok))
		if a1.StudentID != childA1 || a1.Status != InsightsStatusNeedsSupport || len(a1.PrioritySkills) != 1 {
			t.Fatalf("unexpected child A1 insights: %+v", a1)
		}
		if a1.PrioritySkills[0].SkillCode != "num-div-remainder" || a1.PrioritySkills[0].LastPracticedAt == "" {
			t.Fatalf("expected num-div-remainder with real lastPracticedAt, got %+v", a1.PrioritySkills[0])
		}
		if a1.MasteredSkillsCount != 1 {
			t.Fatalf("expected 1 mastered skill for A1, got %d", a1.MasteredSkillsCount)
		}

		// Sibling A2 has zero history — never leaks A1's stats or lastPracticedAt.
		a2 := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId="+childA2+"&locale=en", parentATok))
		if a2.StudentID != childA2 || a2.Status != InsightsStatusNoHistory || len(a2.PrioritySkills) != 0 || a2.AttemptedSkillsCount != 0 {
			t.Fatalf("expected empty history for sibling A2, got %+v", a2)
		}
	})

	// Cross-family & cross-class isolation
	for _, tc := range []struct {
		name, path, tok string
	}{
		{"parent A cannot view family B child", "/api/v1/reports/report-card?childId=" + childB, parentATok},
		{"parent A cannot export family B csv", "/api/v1/reports/export/csv?childId=" + childB, parentATok},
		{"parent B cannot view family A child", "/api/v1/reports/report-card?childId=" + childA1, parentBTok},
		{"parent A cannot read family B proficiency", "/api/v1/reports/proficiency?childId=" + childB, parentATok},
		{"parent B cannot read family A high scores", "/api/v1/reports/high-score?childId=" + childA1, parentBTok},
		{"student A1 cannot read sibling A2 proficiency", "/api/v1/reports/proficiency?childId=" + childA2, stuA1Tok},
		{"student A1 cannot view sibling A2", "/api/v1/reports/report-card?childId=" + childA2, stuA1Tok},
		{"teacher A1 cannot export school B class", "/api/v1/reports/classes/" + classB + "/export/csv", teacherA1Tok},
		{"admin A cannot export school B class", "/api/v1/reports/classes/" + classB + "/export/csv", adminATok},
		{"unassigned admin cannot export school A class", "/api/v1/reports/classes/" + classA + "/export/csv", unassignedTok},
	} {
		resp := doAuthGet(t, ts, tc.path, tc.tok)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatalf("%s: got %d, want 403", tc.name, resp.StatusCode)
		}
	}

	// Child A1 real stats
	resp := doAuthGet(t, ts, "/api/v1/reports/report-card?curriculum=ALL&grade=3&locale=en&childId="+childA1, parentATok)
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		t.Fatalf("child A1 card: got %d (%s)", resp.StatusCode, string(b))
	}
	var cardA1 StudentReportCard
	if err := json.NewDecoder(resp.Body).Decode(&cardA1); err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if !cardA1.Streak.HasRecord || cardA1.Streak.CurrentStreak != 4 || cardA1.Streak.CryoShields != 1 || cardA1.Streak.TodayCorrectCount != 5 {
		t.Fatalf("unexpected real streak for A1: %+v", cardA1.Streak)
	}
	if !cardA1.WeeklyConsistency.HasRecordedHistory || cardA1.WeeklyConsistency.ActiveDays != 3 || cardA1.WeeklyConsistency.OrbitCompletedDays != 1 {
		t.Fatalf("unexpected weekly consistency for A1: %+v", cardA1.WeeklyConsistency)
	}
	if cardA1.MasteryCount != 1 || cardA1.BeginningCount != 1 || cardA1.AttemptedSkills != 2 {
		t.Fatalf("unexpected mastery breakdown for A1: %+v", cardA1)
	}

	// Child A2 has NO streak row & NO attempts — must NOT invent defaults or insert into student_streaks!
	resp = doAuthGet(t, ts, "/api/v1/reports/report-card?curriculum=ALL&grade=3&locale=en&childId="+childA2, parentATok)
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close()
		t.Fatalf("child A2 card: got %d", resp.StatusCode)
	}
	var cardA2 StudentReportCard
	if err := json.NewDecoder(resp.Body).Decode(&cardA2); err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if cardA2.Streak.HasRecord || cardA2.Streak.CurrentStreak != 0 || cardA2.Streak.CryoShields != 0 {
		t.Fatalf("child A2 invented streak stats: %+v", cardA2.Streak)
	}
	if cardA2.WeeklyConsistency.HasRecordedHistory || cardA2.WeeklyConsistency.ActiveDays != 0 {
		t.Fatalf("child A2 invented weekly stats: %+v", cardA2.WeeklyConsistency)
	}
	var streakRowCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM student_streaks WHERE student_id = $1::uuid`, childA2).Scan(&streakRowCount); err != nil {
		t.Fatal(err)
	}
	if streakRowCount != 0 {
		t.Fatalf("read-only report card mutated student_streaks (count=%d)", streakRowCount)
	}

	// Child B has a streak row from yesterday: TodayCorrectCount must be projected as 0.
	respB := doAuthGet(t, ts, "/api/v1/reports/report-card?curriculum=ALL&grade=3&locale=en&childId="+childB, parentBTok)
	if respB.StatusCode != http.StatusOK {
		_ = respB.Body.Close()
		t.Fatalf("child B card: got %d", respB.StatusCode)
	}
	var cardB StudentReportCard
	if err := json.NewDecoder(respB.Body).Decode(&cardB); err != nil {
		t.Fatal(err)
	}
	_ = respB.Body.Close()
	if !cardB.Streak.HasRecord || cardB.Streak.CurrentStreak != 2 || cardB.Streak.TodayCorrectCount != 0 {
		t.Fatalf("stale PG today correct count leaked for B: %+v", cardB.Streak)
	}

	// 18 of 20 and 4 of 10 answers are 73% together; the average of the two skills would be 65%.
	if _, err := pool.Exec(ctx, `UPDATE training_skill_stats SET recent_window_count = 20, recent_correct_count = 18
		WHERE student_id = $1::uuid AND skill_code = 'num-mul-6-7-8-9'`, childA1); err != nil {
		t.Fatal(err)
	}
	// Teacher A1 class CSV export: formula neutralization + zero PII leaks + real weekly active days
	resp = doAuthGet(t, ts, "/api/v1/reports/classes/"+classA+"/export/csv?locale=en", teacherA1Tok)
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("teacher A1 class csv: got %d (%s)", resp.StatusCode, string(body))
	}
	csvStr := string(body)
	for _, secret := range []string{"secret-login-a1", "secret-login-a2", "SecretSurname", childA1, childA2, parentA, "parent-a-"} {
		if strings.Contains(csvStr, secret) {
			t.Fatalf("PII leak %q in class CSV", secret)
		}
	}
	rows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(body, []byte(utf8BOM)))).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	weighted := false
	for _, row := range rows {
		weighted = weighted || (strings.Contains(strings.Join(row, ","), "SUM(A1)") && slices.Contains(row, "73"))
	}
	if !weighted {
		t.Errorf("class CSV doesn't weight skills by answers: %v", rows)
	}
	if len(rows) != 3 { // header + 2 students
		t.Fatalf("expected 3 CSV rows, got %d", len(rows))
	}
	foundSafeFormula := false
	for _, r := range rows[1:] {
		if r[5] == "'=SUM(A1)" {
			foundSafeFormula = true
			if r[9] != "4" || r[10] != "3" { // streak=4, weekly=3
				t.Fatalf("expected real streak=4 weekly=3 for A1 row, got %v", r)
			}
		}
	}
	if !foundSafeFormula {
		t.Fatalf("expected formula-neutralized masked name in CSV rows: %v", rows)
	}

	// #203: answers from other modules leave no score, a finished session with 0 right does.
	for i := range 3 {
		if err := trnSvc.RecordSkillAttempt(ctx, childB, fmt.Sprintf("issue203-%s-%d", tag, i), "num-mul-6-7-8-9", true); err != nil {
			t.Fatal(err)
		}
	}
	recordSkillAttempts(t, trnSvc, childB, "num-div-remainder", 0, 10)
	hs, err := h.BuildHighScoresContext(ctx, childB, "ALL", 3, "en")
	if err != nil {
		t.Fatal(err)
	}
	if got := skillCodes(hs.Practiced); !slices.Equal(got, []string{"num-mul-6-7-8-9"}) {
		t.Fatalf("practiced without a session = %v, want num-mul-6-7-8-9", got)
	}
	if got := skillCodes(hs.Tier1To3); !slices.Equal(got, []string{"num-div-remainder"}) {
		t.Fatalf("0-3 group = %v, want num-div-remainder", got)
	}
}
