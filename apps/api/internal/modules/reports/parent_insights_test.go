package reports

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func recordSkillAttempts(t *testing.T, trn *training.Service, studentID, skillCode string, correctCount, totalCount int) {
	t.Helper()
	if totalCount < 1 || totalCount > 10 {
		t.Fatalf("recordSkillAttempts supports 1..10 attempts per session, got %d", totalCount)
	}
	sess, err := trn.StartPracticeSession(studentID, skillCode, "en")
	if err != nil {
		t.Fatalf("StartPracticeSession(%s): %v", skillCode, err)
	}
	for i := 0; i < totalCount; i++ {
		q := sess.Questions[i]
		prob, ok := mathengine.GenerateByCodeVersion(q.TemplateCode, mathengine.CurrentTemplateVersion(q.TemplateCode), q.Seed, "en")
		var ans map[string]string
		if i < correctCount {
			if !ok {
				t.Fatalf("recordSkillAttempts(%s, q%d): cannot build correct answer for non-procedural question %q", skillCode, i+1, q.TemplateCode)
			}
			ans = prob.Solution.CorrectAnswers
		} else if ok {
			ans = make(map[string]string, len(prob.Solution.CorrectAnswers))
			for key := range prob.Solution.CorrectAnswers {
				ans[key] = "__wrong__"
			}
		} else if len(q.Parts) > 0 {
			ans = make(map[string]string, len(q.Parts))
			for _, part := range q.Parts {
				ans[part.Key] = "__wrong__"
			}
		} else {
			ans = map[string]string{"answer": "__wrong__"}
		}
		if _, _, err := trn.SubmitPracticeAnswer(context.Background(), studentID, sess.SessionID, i+1, "en", ans); err != nil {
			t.Fatalf("SubmitPracticeAnswer(%s, q%d): %v", skillCode, i+1, err)
		}
	}
}

func assertPrivacyHeaders(t *testing.T, resp *http.Response, label string) {
	t.Helper()
	if cc := resp.Header.Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("%s: expected Cache-Control %q, got %q", label, "private, no-store", cc)
	}
	if vary := resp.Header.Get("Vary"); vary != "Cookie, Authorization" {
		t.Fatalf("%s: expected Vary %q, got %q", label, "Cookie, Authorization", vary)
	}
}

func getParentInsightsRaw(t *testing.T, resp *http.Response) (ParentSkillInsights, []byte) {
	t.Helper()
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	assertPrivacyHeaders(t, resp, "200 OK")
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read parent insights body: %v", err)
	}
	var out ParentSkillInsights
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("decode parent insights: %v", err)
	}
	return out, raw
}

func getParentInsights(t *testing.T, resp *http.Response) ParentSkillInsights {
	t.Helper()
	out, _ := getParentInsightsRaw(t, resp)
	return out
}

func TestClassifyActivityKindCoversCoreFamilies(t *testing.T) {
	cases := []struct {
		skill string
		topic string
		want  ActivityKind
	}{
		{"data-pictograph-read", "g1-mul-div-graphs", ActivityPictureGraph},
		{"data-pictograph-scaled", "g2-shapes-graphs", ActivityPictureGraph},
		{"data-bar-chart-read", "g3-angles-graphs", ActivityDataChart},
		{"data-average", "g5-average-hots", ActivityAverage},
		{"measure-length-m-cm", "g2-measurement-time-money", ActivityLength},
		{"measure-mass-kg-g", "g3-measurement-time", ActivityMassVolume},
		{"measure-volume-litres", "g2-measurement-time-money", ActivityMassVolume},
		{"measure-clock-5min", "g2-measurement-time-money", ActivityTime},
		{"measure-money-change", "g2-measurement-time-money", ActivityMoney},
		{"geo-area-perimeter-rect", "g3-area-perimeter", ActivityAreaPerimeter},
		{"num-place-value-100", "g1-numbers-20-100", ActivityNumberSense},
		{"num-add-within-20", "g1-add-sub", ActivityArithmetic},
		{"frac-intro-compare", "g2-fractions", ActivityFractions},
		{"dec-add-sub", "g4-decimals", ActivityDecimalsPct},
		{"hots-work-backwards", "g4-data-hots", ActivityGeneric},
		{"unknown-custom-skill", "misc-topic", ActivityGeneric},
	}
	for _, tc := range cases {
		if got := classifyActivityKind(tc.skill, tc.topic); got != tc.want {
			t.Errorf("classifyActivityKind(%q, %q) = %q, want %q", tc.skill, tc.topic, got, tc.want)
		}
	}
}

func TestParentInsightsAuthorizationAndEdgeStates(t *testing.T) {
	ts, trn, _ := newTestServer(t)

	// Demo non-PG linkage rule: demo-parent -> demo-pilot1 only.
	parentTok := mintTestToken(t, "demo-parent", "PARENT", "Demo Parent", 0)
	unlinkedParentTok := mintTestToken(t, "other-parent", "PARENT", "Other Parent", 0)
	studentTok := mintTestToken(t, "demo-pilot1", "STUDENT", "Pilot", 1)
	teacherTok := mintTestToken(t, "teacher-1", "TEACHER", "Teacher", 0)

	// Unauthenticated -> 401 with privacy headers.
	resp401 := doAuthGet(t, ts, "/api/v1/reports/parent-insights", "")
	assertPrivacyHeaders(t, resp401, "401 unauthenticated")
	resp401.Body.Close()
	if resp401.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauthenticated, got %d", resp401.StatusCode)
	}
	// Non-parent roles -> 403 with privacy headers.
	for _, tc := range []struct {
		name string
		tok  string
	}{
		{"student", studentTok},
		{"teacher", teacherTok},
	} {
		resp := doAuthGet(t, ts, "/api/v1/reports/parent-insights", tc.tok)
		assertPrivacyHeaders(t, resp, "403 "+tc.name)
		resp.Body.Close()
		if resp.StatusCode != http.StatusForbidden {
			t.Fatalf("expected 403 for %s, got %d", tc.name, resp.StatusCode)
		}
	}
	// Unlinked parent requesting another parent's child -> 403 with privacy headers.
	respUnlinked := doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1", unlinkedParentTok)
	assertPrivacyHeaders(t, respUnlinked, "403 unlinked parent")
	respUnlinked.Body.Close()
	if respUnlinked.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for unlinked parent, got %d", respUnlinked.StatusCode)
	}
	// Parent with no linked child -> 404 with privacy headers.
	resp404 := doAuthGet(t, ts, "/api/v1/reports/parent-insights", unlinkedParentTok)
	assertPrivacyHeaders(t, resp404, "404 no linked child")
	resp404.Body.Close()
	if resp404.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for parent without linked child, got %d", resp404.StatusCode)
	}
	// Linked parent requesting an unknown/other child -> 403 with privacy headers.
	respCross := doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=other-child", parentTok)
	assertPrivacyHeaders(t, respCross, "403 cross-child")
	respCross.Body.Close()
	if respCross.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-child request, got %d", respCross.StatusCode)
	}
	// Invalid query param -> 422 with privacy headers.
	resp422 := doAuthGet(t, ts, "/api/v1/reports/parent-insights?grade=notanumber", parentTok)
	assertPrivacyHeaders(t, resp422, "422 invalid query")
	resp422.Body.Close()
	if resp422.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for invalid grade, got %d", resp422.StatusCode)
	}

	// 1) Empty history: NO_HISTORY, empty PrioritySkills, NeverAttempted encodes explicit "proficiencyPct":null.
	emptyResp := doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=en", parentTok)
	empty, emptyRaw := getParentInsightsRaw(t, emptyResp)
	if empty.Status != InsightsStatusNoHistory {
		t.Fatalf("expected NO_HISTORY, got %q", empty.Status)
	}
	if empty.AttemptedSkillsCount != 0 || len(empty.PrioritySkills) != 0 {
		t.Fatalf("expected zero attempts and empty prioritySkills, got %+v", empty)
	}
	if len(empty.NeverAttempted) == 0 || empty.UnattemptedCount == 0 {
		t.Fatalf("expected separated neverAttempted previews, got %+v", empty)
	}
	// Confirm raw HTTP JSON explicitly includes "proficiencyPct": null (never omitted, never 0).
	var rawDoc struct {
		NeverAttempted []map[string]json.RawMessage `json:"neverAttempted"`
	}
	if err := json.Unmarshal(emptyRaw, &rawDoc); err != nil {
		t.Fatalf("unmarshal raw empty payload: %v", err)
	}
	if len(rawDoc.NeverAttempted) == 0 {
		t.Fatalf("expected non-empty raw neverAttempted")
	}
	rawPct, ok := rawDoc.NeverAttempted[0]["proficiencyPct"]
	if !ok || strings.TrimSpace(string(rawPct)) != "null" {
		t.Fatalf("expected neverAttempted[0].proficiencyPct to be explicit JSON null, present=%v value=%q raw=%s", ok, string(rawPct), string(emptyRaw))
	}

	// 2) Mastered-only child: ALL_MASTERED, mastered skill never appears in PrioritySkills.
	recordSkillAttempts(t, trn, "demo-pilot1", "num-add-within-20", 9, 10)
	mastered := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=en", parentTok))
	if mastered.Status != InsightsStatusAllMastered {
		t.Fatalf("expected ALL_MASTERED, got %q", mastered.Status)
	}
	if mastered.MasteredSkillsCount != 1 || len(mastered.PrioritySkills) != 0 {
		t.Fatalf("expected 1 mastered skill and 0 priority skills, got %+v", mastered)
	}

	// 3) Sparse evidence (only 3 attempts on a skill): never labeled WEAK_BEGINNING.
	recordSkillAttempts(t, trn, "demo-pilot1", "measure-length-compare", 1, 3)
	sparse := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=en", parentTok))
	if sparse.Status != InsightsStatusSparseEvidence {
		t.Fatalf("expected SPARSE_EVIDENCE, got %q", sparse.Status)
	}
	if sparse.SparseSkillsCount != 1 || sparse.WeakSkillsCount != 0 || len(sparse.PrioritySkills) != 1 {
		t.Fatalf("expected 1 sparse skill and 0 weak skills, got %+v", sparse)
	}
	sp := sparse.PrioritySkills[0]
	if sp.SkillCode != "measure-length-compare" || sp.PriorityReason != ReasonSparseEvidence {
		t.Fatalf("unexpected sparse item: %+v", sp)
	}
	if sp.AttemptsCount != 3 || sp.SampleTarget != 10 || sp.ActivityKind != ActivityLength {
		t.Fatalf("expected 3/10 LENGTH activity, got %+v", sp)
	}
	if strings.Contains(strings.ToLower(sp.Explanation), "weakness") && !strings.Contains(strings.ToLower(sp.Explanation), "not a weakness") {
		t.Fatalf("sparse explanation must not diagnose a weakness: %q", sp.Explanation)
	}

	// 4) Weak picture-graph skill (10 attempts, 4/10 = 40%): ranked #1 with concrete counting/comparison activity & localized lesson title.
	recordSkillAttempts(t, trn, "demo-pilot1", "data-pictograph-read", 4, 10)
	enInsights := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=en", parentTok))
	if enInsights.Status != InsightsStatusNeedsSupport || len(enInsights.PrioritySkills) < 2 {
		t.Fatalf("expected NEEDS_SUPPORT with >=2 priorities, got %+v", enInsights)
	}
	top := enInsights.PrioritySkills[0]
	if top.SkillCode != "data-pictograph-read" || top.PriorityReason != ReasonWeakBeginning {
		t.Fatalf("expected weak pictograph first, got %+v", top)
	}
	if top.ProficiencyPct == nil || *top.ProficiencyPct != 40 || top.AttemptsCount != 10 || top.CorrectCount != 4 {
		t.Fatalf("unexpected pictograph stats: %+v", top)
	}
	if top.ActivityKind != ActivityPictureGraph {
		t.Fatalf("expected PICTURE_GRAPH activity kind, got %q", top.ActivityKind)
	}
	if !strings.Contains(strings.ToLower(top.HomeActivity), "count") || !strings.Contains(strings.ToLower(top.HomeActivity), "compare") {
		t.Fatalf("expected concrete counting/comparison activity in EN, got %q", top.HomeActivity)
	}
	expectedLesson := academy.LessonCodeForSkill("data-pictograph-read")
	if expectedLesson != "" && (top.LessonCode != expectedLesson || top.LessonTitle == "" || top.LessonTitle == expectedLesson) {
		t.Fatalf("expected localized Space Academy lesson title for %s, got code=%q title=%q", expectedLesson, top.LessonCode, top.LessonTitle)
	}

	// Indonesian parity check.
	idInsights := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=id", parentTok))
	idTop := idInsights.PrioritySkills[0]
	if idInsights.Locale != "id" {
		t.Fatalf("expected id locale, got %q", idInsights.Locale)
	}
	if idTop.HomeActivity == top.HomeActivity || idTop.Explanation == top.Explanation {
		t.Fatalf("expected Indonesian copy to differ from English")
	}
	if !strings.Contains(strings.ToLower(idTop.HomeActivity), "hitung") || !strings.Contains(strings.ToLower(idTop.HomeActivity), "bandingkan") {
		t.Fatalf("expected concrete counting/comparison activity in ID, got %q", idTop.HomeActivity)
	}

	// 5) Priority list caps strictly at 3 even when >3 non-mastered skills exist.
	recordSkillAttempts(t, trn, "demo-pilot1", "num-sub-within-20", 3, 10)
	recordSkillAttempts(t, trn, "demo-pilot1", "num-place-value-100", 5, 10)
	recordSkillAttempts(t, trn, "demo-pilot1", "measure-clock-oclock-half", 2, 10)
	capped := getParentInsights(t, doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=demo-pilot1&grade=1&locale=en", parentTok))
	if len(capped.PrioritySkills) != 3 {
		t.Fatalf("expected exactly 3 priority skills cap, got %d", len(capped.PrioritySkills))
	}
	if capped.WeakSkillsCount != 4 {
		t.Fatalf("expected weakSkillsCount=4, got %d", capped.WeakSkillsCount)
	}
	// Weakest scores first: 20%, 30%, 40%.
	if capped.PrioritySkills[0].SkillCode != "measure-clock-oclock-half" ||
		capped.PrioritySkills[1].SkillCode != "num-sub-within-20" ||
		capped.PrioritySkills[2].SkillCode != "data-pictograph-read" {
		t.Fatalf("unexpected priority ordering: %+v", capped.PrioritySkills)
	}
	// Confirm never-attempted list never includes any practiced skill.
	for _, un := range capped.NeverAttempted {
		if un.SkillCode == "data-pictograph-read" || un.SkillCode == "num-add-within-20" {
			t.Fatalf("attempted skill %q leaked into neverAttempted", un.SkillCode)
		}
	}
}

func TestParentInsightsBuildErrorSetsPrivacyHeaders(t *testing.T) {
	cfg := config.Config{
		AppEnv:          "test",
		JWTAccessSecret: testJWTSecret,
		AllowedOrigins:  []string{"http://localhost:5173"},
	}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	trn := training.NewService(nil)
	h := NewHandler(trn, authSvc)
	// Lazy pool closed immediately produces a deterministic DB/internal error with zero network I/O.
	pool, err := pgxpool.New(context.Background(), "postgres://test:test@127.0.0.1:1/planetlogi")
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	pool.Close()
	h.SetPool(pool)
	h.SetNowFunc(func() time.Time { return time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC) })
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{h.RegisterRoutes},
	})
	ts := httptest.NewServer(app.Router)
	t.Cleanup(ts.Close)

	parentTok := mintTestToken(t, "11111111-1111-4111-8111-111111111111", "PARENT", "Demo Parent", 0)
	resp := doAuthGet(t, ts, "/api/v1/reports/parent-insights?childId=22222222-2222-4222-8222-222222222222&grade=1&locale=en", parentTok)
	assertPrivacyHeaders(t, resp, "503 internal error")
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on closed pool, got %d", resp.StatusCode)
	}
}
