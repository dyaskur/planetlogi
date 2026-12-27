package reports

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

const testJWTSecret = "test-secret-for-reports-1234567890"

func mintTestToken(t *testing.T, id, role, _ string, _ int) string {
	t.Helper()
	claims := auth.TokenClaims{
		Role:      auth.Role(role),
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   id,
			IssuedAt:  jwt.NewNumericDate(time.Now().Add(-time.Minute)),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString([]byte(testJWTSecret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

func newTestServer(t *testing.T) (*httptest.Server, *training.Service, *school.Service) {
	t.Helper()
	cfg := config.Config{
		AppEnv:          "test",
		JWTAccessSecret: testJWTSecret,
		AllowedOrigins:  []string{"http://localhost:5173"},
	}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	trn := training.NewService(nil)
	acad := academy.NewService(nil)
	sch := school.NewService()
	sch.AssignSchoolAdmin("school-demo-1", "admin-demo")
	sch.AssignSchoolAdmin("school-other-2", "admin-other")
	sch.SetClockForTest(func() time.Time { return time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC) })

	h := NewHandler(trn, authSvc)
	h.SetAcademyService(acad)
	h.SetSchoolService(sch)
	h.SetNowFunc(func() time.Time { return time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC) })

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{h.RegisterRoutes},
	})
	ts := httptest.NewServer(app.Router)
	t.Cleanup(ts.Close)
	return ts, trn, sch
}

func doAuthGet(t *testing.T, ts *httptest.Server, path, token string) *http.Response {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, ts.URL+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return resp
}

type failingStateStore struct{}

func (failingStateStore) Load(context.Context, string, string, any) (bool, error) {
	return false, errors.New("state unavailable")
}

func (failingStateStore) Save(context.Context, string, string, any) error {
	return errors.New("state unavailable")
}

func TestCSVFormulaSafetyEscapingBOMAndFilenames(t *testing.T) {
	payloads := []struct {
		in   string
		want string
	}{
		{"=SUM(A1:A2)", "'=SUM(A1:A2)"},
		{"+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"},
		{"-2+3", "'-2+3"},
		{"@HYPERLINK(\"http://evil\")", "'@HYPERLINK(\"http://evil\")"},
		{"\t=1+1", "'\t=1+1"},
		{"\r=1+1", "'\r=1+1"},
		{"\n=1+1", "'\n=1+1"},
		{"   =SUM(1,2)", "'   =SUM(1,2)"},
		{"\u00A0+1", "'\u00A0+1"},
		{"\u200B=1+1", "'\u200B=1+1"},
		{"\u2060=1+1", "'\u2060=1+1"},
		{"\u200E+1", "'\u200E+1"},
		{"\uFEFF+1", "'\uFEFF+1"},
		{"\uFF1DSUM(A1)", "'\uFF1DSUM(A1)"},
		{"＋1+1", "'＋1+1"},
		{"－2+3", "'－2+3"},
		{"＠SUM(A1)", "'＠SUM(A1)"},
		{"−2+3", "'−2+3"},
		{"Raka, \"Pilot\" Pratama", "Raka, \"Pilot\" Pratama"},
		{"Penjumlahan sampai 20", "Penjumlahan sampai 20"},
	}

	rows := make([][]string, 0, len(payloads))
	for _, tc := range payloads {
		rows = append(rows, []string{tc.in, "ok"})
	}
	raw, err := writeCSV([]string{"Value", "Status"}, rows)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(raw, []byte(utf8BOM)) {
		t.Fatalf("expected UTF-8 BOM prefix, got %q", raw[:min(6, len(raw))])
	}
	if !bytes.Contains(raw, []byte("\r\n")) {
		t.Fatal("expected CRLF line endings for spreadsheet compatibility")
	}

	parsed, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(raw, []byte(utf8BOM)))).ReadAll()
	if err != nil {
		t.Fatalf("parse generated CSV: %v", err)
	}
	if len(parsed) != len(payloads)+1 {
		t.Fatalf("expected %d rows, got %d", len(payloads)+1, len(parsed))
	}
	for i, tc := range payloads {
		if tc.in == "\r=1+1" {
			// Go's encoding/csv strips bare \r with UseCRLF=true; verify the formula is still neutralized with "'".
			if parsed[i+1][0] != "'=1+1" && parsed[i+1][0] != "'\r=1+1" {
				t.Fatalf("row %d: got %q, want formula-neutralized value", i, parsed[i+1][0])
			}
			continue
		}
		if parsed[i+1][0] != tc.want {
			t.Fatalf("row %d: got %q, want %q", i, parsed[i+1][0], tc.want)
		}
	}

	fn := safeCSVFilename("class-progress", 3, "id", "2026-12-26")
	if fn != "planetlogi-class-progress-g3-id-2026-12-26.csv" {
		t.Fatalf("unexpected filename: %q", fn)
	}
	evil := safeCSVFilename("raka@evil.local\r\nSet-Cookie:x", 99, "fr", "not-a-date-at-all")
	if strings.ContainsAny(evil, "\r\n\"/\\@ ") || !strings.HasSuffix(evil, ".csv") {
		t.Fatalf("unsafe filename produced: %q", evil)
	}
}

func TestReportEndpointsAuthorizationAndExports(t *testing.T) {
	ts, trn, sch := newTestServer(t)

	// Record real practice data for demo-pilot1 so we verify non-invented real numbers.
	sess, err := trn.StartPracticeSession("demo-pilot1", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	for i, q := range sess.Questions {
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if _, _, err := trn.SubmitPracticeAnswer(context.Background(), "demo-pilot1", sess.SessionID, i+1, "en", prob.Solution.CorrectAnswers); err != nil {
			t.Fatal(err)
		}
	}
	sch.RecordStudentProgressForTest("stu-3a-1", "num-mul-6-7-8-9", 90)
	sch.RecordStudentProgressForTest("stu-3a-2", "num-mul-6-7-8-9", 40)

	studentTok := mintTestToken(t, "demo-pilot1", string(auth.RoleStudent), "Raka Pratama", 1)
	otherStudentTok := mintTestToken(t, "other-student", string(auth.RoleStudent), "Other Kid", 2)
	parentTok := mintTestToken(t, "demo-parent", string(auth.RoleParent), "Budi Parent", 0)
	otherParentTok := mintTestToken(t, "other-parent", string(auth.RoleParent), "Other Parent", 0)
	lonelyParentTok := mintTestToken(t, "lonely-parent", string(auth.RoleParent), "Lonely Parent", 0)
	teacher1Tok := mintTestToken(t, "teacher-1", string(auth.RoleTeacher), "Teacher One", 0)
	teacher2Tok := mintTestToken(t, "teacher-2", string(auth.RoleTeacher), "Teacher Two", 0)
	adminDemoTok := mintTestToken(t, "admin-demo", string(auth.RoleSchoolAdmin), "School Admin A", 0)
	unassignedAdminTok := mintTestToken(t, "admin-none", string(auth.RoleSchoolAdmin), "Unassigned Admin", 0)
	platformAdminTok := mintTestToken(t, "platform-admin", string(auth.RoleAdmin), "Platform Admin", 0)

	// 1. Unauthenticated & invalid token -> 401
	for _, p := range []string{
		"/api/v1/reports/report-card",
		"/api/v1/reports/export/csv",
		"/api/v1/reports/classes/cls-3a/report-card",
		"/api/v1/reports/classes/cls-3a/export/csv",
	} {
		resp := doAuthGet(t, ts, p, "")
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("GET %s without auth: got %d, want 401", p, resp.StatusCode)
		}
		resp = doAuthGet(t, ts, p, "invalid-jwt")
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("GET %s invalid auth: got %d, want 401", p, resp.StatusCode)
		}
	}
	// Scoped childId on proficiency/high-score must not fall back to demo-pilot1 unauthenticated.
	for _, p := range []string{
		"/api/v1/reports/proficiency?childId=child-2",
		"/api/v1/reports/high-score?childId=child-2",
	} {
		resp := doAuthGet(t, ts, p, "")
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("GET %s unauthenticated with childId: got %d, want 401", p, resp.StatusCode)
		}
	}

	// 2. Cross-family / cross-role denials -> 403
	denials := []struct {
		name  string
		path  string
		token string
	}{
		{"student requests other student report", "/api/v1/reports/report-card?childId=demo-pilot1", otherStudentTok},
		{"student requests other student csv", "/api/v1/reports/export/csv?childId=demo-pilot1", otherStudentTok},
		{"student requests other student proficiency", "/api/v1/reports/proficiency?childId=demo-pilot1", otherStudentTok},
		{"other parent requests family A child proficiency", "/api/v1/reports/proficiency?childId=demo-pilot1", otherParentTok},
		{"other parent requests family A child high score", "/api/v1/reports/high-score?childId=demo-pilot1", otherParentTok},
		{"student requests class report", "/api/v1/reports/classes/cls-3a/report-card", studentTok},
		{"student requests class csv", "/api/v1/reports/classes/cls-3a/export/csv", studentTok},
		{"other parent requests family A child report", "/api/v1/reports/report-card?childId=demo-pilot1", otherParentTok},
		{"other parent requests family A child csv", "/api/v1/reports/export/csv?childId=demo-pilot1", otherParentTok},
		{"parent requests class csv", "/api/v1/reports/classes/cls-3a/export/csv", parentTok},
		{"teacher 1 requests colleague/other school class report", "/api/v1/reports/classes/cls-other/report-card", teacher1Tok},
		{"teacher 1 requests colleague/other school class csv", "/api/v1/reports/classes/cls-other/export/csv", teacher1Tok},
		{"teacher 2 requests teacher 1 class csv", "/api/v1/reports/classes/cls-3a/export/csv", teacher2Tok},
		{"teacher requests personal report card", "/api/v1/reports/report-card", teacher1Tok},
		{"admin requests personal report card", "/api/v1/reports/report-card", platformAdminTok},
		{"admin requests personal csv", "/api/v1/reports/export/csv", platformAdminTok},
		{"school admin A requests school B class csv", "/api/v1/reports/classes/cls-other/export/csv", adminDemoTok},
		{"unassigned school admin requests class report", "/api/v1/reports/classes/cls-3a/report-card", unassignedAdminTok},
	}
	for _, tc := range denials {
		resp := doAuthGet(t, ts, tc.path, tc.token)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatalf("%s: got %d, want 403", tc.name, resp.StatusCode)
		}
	}

	// Parent with zero linked children gets a clear 404 on personal report endpoints.
	for _, p := range []string{"/api/v1/reports/report-card", "/api/v1/reports/export/csv"} {
		resp := doAuthGet(t, ts, p, lonelyParentTok)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound {
			t.Fatalf("parent without linked child GET %s: got %d, want 404", p, resp.StatusCode)
		}
	}

	// 3. Authorized student report card (real data + recommendations)
	resp := doAuthGet(t, ts, "/api/v1/reports/report-card?curriculum=SINGAPORE_MOE&grade=1&locale=id", studentTok)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("student report card: got %d, want 200", resp.StatusCode)
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("student report card Cache-Control = %q, want private, no-store", cc)
	}
	if vary := resp.Header.Get("Vary"); vary != "Cookie, Authorization" {
		t.Fatalf("student report card Vary = %q, want Cookie, Authorization", vary)
	}
	var sc StudentReportCard
	if err := json.NewDecoder(resp.Body).Decode(&sc); err != nil {
		t.Fatal(err)
	}
	if sc.MasteryCount != 1 || len(sc.Strengths) != 1 {
		t.Fatalf("expected 1 mastery skill in strengths, got %+v", sc)
	}
	if sc.Locale != "id" || sc.StudentName != "Pilot" {
		t.Fatalf("expected masked Indonesian report, got locale=%s name=%q", sc.Locale, sc.StudentName)
	}
	if len(sc.RecommendedLessons) == 0 {
		t.Fatal("expected recommended Space Academy lessons for non-mastered skills")
	}

	// 4. Authorized parent per-child CSV export (BOM, headers, ID locale, safe filename)
	resp = doAuthGet(t, ts, "/api/v1/reports/export/csv?curriculum=SINGAPORE_MOE&grade=1&locale=id&childId=demo-pilot1", parentTok)
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("parent csv export: got %d, want 200", resp.StatusCode)
	}
	if !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/csv") {
		t.Fatalf("unexpected content-type: %q", resp.Header.Get("Content-Type"))
	}
	if disp := resp.Header.Get("Content-Disposition"); disp != `attachment; filename="planetlogi-student-progress-g1-id-2026-12-26.csv"` {
		t.Fatalf("unexpected content-disposition: %q", disp)
	}
	if resp.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	if !bytes.HasPrefix(body, []byte(utf8BOM)) {
		t.Fatalf("missing UTF-8 BOM in student CSV")
	}
	if !bytes.Contains(body, []byte("Mahir")) || !bytes.Contains(body, []byte("Rekomendasi Pelajaran Academy")) {
		t.Fatalf("expected Indonesian headers & tier labels in CSV")
	}

	// 5. Authorized teacher class CSV export (masked names only; zero username/password/PII leaks)
	resp = doAuthGet(t, ts, "/api/v1/reports/classes/cls-3a/export/csv?locale=en", teacher1Tok)
	classCSV, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("teacher csv export: got %d, want 200", resp.StatusCode)
	}
	if disp := resp.Header.Get("Content-Disposition"); disp != `attachment; filename="planetlogi-class-progress-g3-en-2026-12-26.csv"` {
		t.Fatalf("unexpected class content-disposition: %q", disp)
	}
	if !bytes.HasPrefix(classCSV, []byte(utf8BOM)) {
		t.Fatalf("missing UTF-8 BOM in class CSV")
	}
	csvStr := string(classCSV)
	if !strings.Contains(csvStr, "Raka P.") {
		t.Fatalf("expected masked student name in class CSV, got %s", csvStr)
	}
	for _, forbidden := range []string{"raka3a", "maya3a", "budi3a", "Raka Pratama", "stu-3a-1"} {
		if strings.Contains(csvStr, forbidden) {
			t.Fatalf("PII/identifier leak %q found in class CSV", forbidden)
		}
	}

	// 6. School admin A can fetch own class report card
	resp = doAuthGet(t, ts, "/api/v1/reports/classes/cls-3a/report-card?locale=en", adminDemoTok)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("school admin A class report card: got %d, want 200", resp.StatusCode)
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("class report card Cache-Control = %q, want private, no-store", cc)
	}
	if vary := resp.Header.Get("Vary"); vary != "Cookie, Authorization" {
		t.Fatalf("class report card Vary = %q, want Cookie, Authorization", vary)
	}
	var cc ClassReportCard
	if err := json.NewDecoder(resp.Body).Decode(&cc); err != nil {
		t.Fatal(err)
	}
	if cc.Summary.ActiveStudents != 3 || cc.Summary.AttemptedStudents != 2 || cc.Summary.AvgMasteryPct != 65 {
		t.Fatalf("expected 3 active students, 2 attempted, avg mastery 65%% (90,40), got %+v", cc.Summary)
	}
	if len(cc.FocusTopics) != 1 || cc.FocusTopics[0].SkillCode != "num-mul-6-7-8-9" {
		t.Fatalf("expected focus topic num-mul-6-7-8-9, got %+v", cc.FocusTopics)
	}

	// Platform ADMIN can read class report card & CSV but never personal reports.
	for _, p := range []string{"/api/v1/reports/classes/cls-3a/report-card", "/api/v1/reports/classes/cls-3a/export/csv"} {
		resp := doAuthGet(t, ts, p, platformAdminTok)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("platform admin GET %s: got %d, want 200", p, resp.StatusCode)
		}
	}
}

func getProficiency(t *testing.T, ts *httptest.Server, path, token string) ProficiencySummary {
	t.Helper()
	resp := doAuthGet(t, ts, path, token)
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET %s: got %d, want 200", path, resp.StatusCode)
	}
	var out ProficiencySummary
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestParentReportPageFollowsLinkedChild(t *testing.T) {
	ts, trn, _ := newTestServer(t)
	sess, err := trn.StartPracticeSession("demo-pilot1", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	for i, q := range sess.Questions {
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if _, _, err := trn.SubmitPracticeAnswer(context.Background(), "demo-pilot1", sess.SessionID, i+1, "en", prob.Solution.CorrectAnswers); err != nil {
			t.Fatal(err)
		}
	}
	parentTok := mintTestToken(t, "demo-parent", string(auth.RoleParent), "", 0)
	for _, path := range []string{"/api/v1/reports/proficiency", "/api/v1/reports/proficiency?childId=demo-pilot1"} {
		if got := getProficiency(t, ts, path, parentTok).MasteryCount; got != 1 {
			t.Errorf("GET %s as parent: masteryCount %d, want the child's 1", path, got)
		}
	}
	// A parent without a linked child keeps an empty report instead of an error.
	if got := getProficiency(t, ts, "/api/v1/reports/proficiency", mintTestToken(t, "other-parent", string(auth.RoleParent), "", 0)); got.MasteryCount != 0 {
		t.Errorf("unlinked parent: masteryCount %d, want 0", got.MasteryCount)
	}
	resp := doAuthGet(t, ts, "/api/v1/reports/proficiency", "invalid-jwt")
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("invalid token: got %d, want 401", resp.StatusCode)
	}
}

func TestReportCardNonPGStreakIsReadOnlyAndParentFallbackIsMasked(t *testing.T) {
	h := NewHandler(training.NewService(nil), nil)
	h.SetAcademyService(academy.NewService(nil))
	streakSvc := streak.NewService()
	h.SetStreakService(streakSvc)

	card, err := h.BuildStudentReportCard(
		context.Background(),
		auth.Principal{ID: "stu-unrecorded", Role: auth.RoleStudent, DisplayName: "Raka Pratama"},
		"stu-unrecorded", "ALL", 3, "en",
	)
	if err != nil {
		t.Fatal(err)
	}
	if card.Streak.HasRecord || card.Streak.CurrentStreak != 0 || card.Streak.LongestStreak != 0 ||
		card.Streak.CryoShields != 0 || card.Streak.TodayCorrectCount != 0 {
		t.Fatalf("unrecorded non-PG student invented streak stats: %+v", card.Streak)
	}
	if card.WeeklyConsistency.HasRecordedHistory || card.WeeklyConsistency.ActiveDays != 0 {
		t.Fatalf("unrecorded non-PG student invented weekly stats: %+v", card.WeeklyConsistency)
	}
	if _, ok := streakSvc.PeekStatus("stu-unrecorded", "Asia/Jakarta"); ok {
		t.Fatal("report card created an in-memory streak record for an unrecorded student")
	}
	if len(streakSvc.PeekCalendar("stu-unrecorded")) != 0 {
		t.Fatal("report card created in-memory streak calendar entries for an unrecorded student")
	}

	parentCard, err := h.BuildStudentReportCard(
		context.Background(),
		auth.Principal{ID: "parent-x", Role: auth.RoleParent, DisplayName: "Budi Parent"},
		"child-x", "ALL", 3, "en",
	)
	if err != nil {
		t.Fatal(err)
	}
	if parentCard.StudentName != "Pilot P." {
		t.Fatalf("parent display name leaked into non-PG child fallback: got %q, want %q", parentCard.StudentName, "Pilot P.")
	}

	// A non-PG streak record from yesterday must not report today's correct count.
	tz := "Asia/Jakarta"
	yesterday := time.Date(2026, 12, 25, 10, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	if _, err := streakSvc.RecordDailyOrbitProgress("stu-stale", tz, yesterday, 4); err != nil {
		t.Fatal(err)
	}
	h.SetNowFunc(func() time.Time { return time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC) })
	staleCard, err := h.BuildStudentReportCard(
		context.Background(),
		auth.Principal{ID: "stu-stale", Role: auth.RoleStudent, DisplayName: "Stale Student", Grade: 3},
		"stu-stale", "ALL", 3, "en",
	)
	if err != nil {
		t.Fatal(err)
	}
	if !staleCard.Streak.HasRecord || staleCard.Streak.TodayCorrectCount != 0 {
		t.Fatalf("stale non-PG today correct count leaked: %+v", staleCard.Streak)
	}
}

func TestStudentCSVRecommendsLessonTitlesNotCodes(t *testing.T) {
	h := NewHandler(training.NewService(nil), nil)
	h.SetAcademyService(academy.NewService(nil))
	for _, locale := range []string{"en", "id"} {
		card, err := h.BuildStudentReportCard(context.Background(), auth.Principal{ID: "stu-new", Role: auth.RoleStudent, Grade: 3}, "stu-new", "ALL", 3, locale)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := RenderStudentProgressCSV(card)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(raw, []byte(utf8BOM)))).ReadAll()
		if err != nil {
			t.Fatal(err)
		}
		filled := 0
		for i, row := range rows[1:] {
			title := row[len(row)-1]
			if title == "" {
				continue
			}
			filled++
			if title == academy.LessonCodeForSkill(card.Skills[i].Code) {
				t.Errorf("%s %s: CSV shows the lesson code %q instead of its title", locale, card.Skills[i].Code, title)
			}
		}
		if filled != len(card.Skills) {
			t.Errorf("%s: %d of %d unmastered skills have a lesson title", locale, filled, len(card.Skills))
		}
	}
}

func TestWeeklyConsistencyCountsOrbitAndCalendarUnion(t *testing.T) {
	days := make([]WeeklyDayEntry, 7)
	for i := range days {
		days[i] = WeeklyDayEntry{Date: time.Date(2026, 12, 20+i, 0, 0, 0, 0, time.UTC).Format("2006-01-02"), Status: "UNRECORDED"}
	}
	weekly := WeeklyConsistency{WindowDays: 7, Days: days}
	summarizeWeeklyDays(
		&weekly,
		map[string]string{
			"2026-12-20": "FROZEN",
			"2026-12-21": "MISSED",
			"2026-12-23": "COMPLETED",
		},
		map[string]bool{
			"2026-12-20": true,
			"2026-12-22": true,
			"2026-12-23": true,
		},
	)
	if weekly.Days[0].Status != "FROZEN" || !weekly.Days[0].OrbitCompleted {
		t.Fatalf("FROZEN calendar status must stay intact while orbit completed: %+v", weekly.Days[0])
	}
	if weekly.Days[1].Status != "MISSED" {
		t.Fatalf("MISSED calendar status must stay intact: %+v", weekly.Days[1])
	}
	if weekly.Days[2].Status != "COMPLETED" || !weekly.Days[2].OrbitCompleted {
		t.Fatalf("orbit-only day should be COMPLETED: %+v", weekly.Days[2])
	}
	if weekly.OrbitCompletedDays != 3 {
		t.Fatalf("OrbitCompletedDays = %d, want 3", weekly.OrbitCompletedDays)
	}
	if weekly.ActiveDays != 3 {
		t.Fatalf("ActiveDays = %d, want 3 (union, no double count)", weekly.ActiveDays)
	}
	if weekly.FrozenDays != 1 {
		t.Fatalf("FrozenDays = %d, want 1", weekly.FrozenDays)
	}
	if !weekly.HasRecordedHistory {
		t.Fatal("expected HasRecordedHistory to be true")
	}
}

func TestStudentReportCardGradeZeroPreservesAllGradesScope(t *testing.T) {
	h := NewHandler(training.NewService(nil), nil)
	h.SetAcademyService(academy.NewService(nil))
	fixedNow := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	h.SetNowFunc(func() time.Time { return fixedNow })
	actor := auth.Principal{ID: "stu-grade3", Role: auth.RoleStudent, DisplayName: "Raka Pratama", Grade: 3}
	allGrades, err := h.BuildStudentReportCard(context.Background(), actor, "stu-grade3", "ALL", 0, "en")
	if err != nil {
		t.Fatal(err)
	}
	if allGrades.Grade != 0 {
		t.Fatalf("grade=0 report card Grade = %d, want 0 (all grades)", allGrades.Grade)
	}
	if fn := safeCSVFilename("student-progress", allGrades.Grade, allGrades.Locale, allGrades.LocalDate); fn != "planetlogi-student-progress-all-en-2026-12-26.csv" {
		t.Fatalf("all-grades CSV filename = %q", fn)
	}
	grade3, err := h.BuildStudentReportCard(context.Background(), actor, "stu-grade3", "ALL", 3, "en")
	if err != nil {
		t.Fatal(err)
	}
	if grade3.Grade != 3 {
		t.Fatalf("grade=3 report card Grade = %d, want 3", grade3.Grade)
	}
	if fn := safeCSVFilename("student-progress", grade3.Grade, grade3.Locale, grade3.LocalDate); fn != "planetlogi-student-progress-g3-en-2026-12-26.csv" {
		t.Fatalf("grade-3 CSV filename = %q", fn)
	}
}

func TestStudentReportCardAcademyLookupFailureSkipsRecommendations(t *testing.T) {
	h := NewHandler(training.NewService(nil), nil)
	h.SetAcademyService(academy.NewServiceWithStore(failingStateStore{}, nil))
	studentID := "11111111-1111-4111-8111-111111111111"
	card, err := h.BuildStudentReportCard(
		context.Background(),
		auth.Principal{ID: studentID, Role: auth.RoleStudent, DisplayName: "Raka Pratama", Grade: 3},
		studentID, "ALL", 3, "en",
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(card.RecommendedLessons) != 0 {
		t.Fatalf("expected no recommendations on academy lookup failure, got %+v", card.RecommendedLessons)
	}
}

func TestReportProficiencyAndHighScoreIncludeResolvedStudentID(t *testing.T) {
	ts, _, _ := newTestServer(t)
	parentTok := mintTestToken(t, "demo-parent", string(auth.RoleParent), "", 0)
	studentTok := mintTestToken(t, "demo-pilot1", string(auth.RoleStudent), "Raka Pratama", 1)

	if prof := getProficiency(t, ts, "/api/v1/reports/proficiency?childId=demo-pilot1", parentTok); prof.StudentID != "demo-pilot1" {
		t.Fatalf("parent proficiency studentId = %q, want demo-pilot1", prof.StudentID)
	}
	if prof := getProficiency(t, ts, "/api/v1/reports/proficiency", studentTok); prof.StudentID != "demo-pilot1" {
		t.Fatalf("student proficiency studentId = %q, want demo-pilot1", prof.StudentID)
	}
	resp := doAuthGet(t, ts, "/api/v1/reports/high-score?childId=demo-pilot1", parentTok)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("parent high-score: got %d, want 200", resp.StatusCode)
	}
	var hs HighScoreBuckets
	if err := json.NewDecoder(resp.Body).Decode(&hs); err != nil {
		t.Fatal(err)
	}
	if hs.StudentID != "demo-pilot1" {
		t.Fatalf("parent high-score studentId = %q, want demo-pilot1", hs.StudentID)
	}
}
