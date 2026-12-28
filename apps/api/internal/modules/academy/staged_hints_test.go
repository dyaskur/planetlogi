package academy

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func marshalNoLeak(t *testing.T, label string, value any, forbidden ...string) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("%s: marshal: %v", label, err)
	}
	body := string(raw)
	for _, needle := range forbidden {
		if strings.Contains(body, needle) {
			t.Fatalf("%s: payload leaked %q: %s", label, needle, body)
		}
	}
	return body
}

func TestAcademyPilotFamiliesHaveThreeStagedHintsInBothLocales(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	lessons := []string{"g1-wn-l1", "g2-bm-l1", "g2-bm-l2", "g2-fr-l1", "g2-fr-l2", "g2-fr-l3", "g2-fr-l4", "g2-fr-l5"}
	for _, lessonCode := range lessons {
		for _, locale := range []string{"en", "id"} {
			detail, err := svc.GetLesson(ctx, "stu-pilot-"+locale, lessonCode, locale)
			if err != nil {
				t.Fatalf("GetLesson(%s, %s): %v", lessonCode, locale, err)
			}
			for _, item := range detail.DoAndLearn {
				if len(item.Question.StagedHints) != 3 {
					t.Fatalf("%s (%s) q%d: staged hints = %d, want 3", lessonCode, locale, item.Index, len(item.Question.StagedHints))
				}
				for _, hint := range item.Question.StagedHints {
					if strings.TrimSpace(hint) == "" {
						t.Fatalf("%s (%s) q%d: empty staged hint", lessonCode, locale, item.Index)
					}
				}
			}
			marshalNoLeak(t, lessonCode+" "+locale+" pre-answer", detail, "correctAnswers", "workedSolution", `"solution"`)
		}
	}
}

func TestRevealHintRecordsAssistancePersistsAndNeverSkipsOrAwards(t *testing.T) {
	const studentID = "77777777-1111-2222-3333-444444444444"
	const lessonCode = "g2-bm-l1"
	ctx := context.Background()
	ledger := &recordingLedger{}
	store := newMemoryStore()
	svc := NewServiceWithStore(store, ledger)

	detail, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	marshalNoLeak(t, "pre-answer lesson", detail, "correctAnswers", "workedSolution")

	detail, err = svc.SaveDraftWithSetID(ctx, studentID, lessonCode, "en", detail.SetID, 1, map[string]string{"answer": "123"})
	if err != nil {
		t.Fatal(err)
	}
	q1 := detail.DoAndLearn[0]
	if len(q1.Question.StagedHints) != 3 {
		t.Fatalf("q1 staged hints = %d, want 3", len(q1.Question.StagedHints))
	}
	if q1.Assisted || q1.HintStage != 0 {
		t.Fatalf("fresh q1 should not be assisted: assisted=%v stage=%d", q1.Assisted, q1.HintStage)
	}

	first, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if first.HintStage != 1 || !first.Assisted || first.TotalStages != 3 || first.Hint != q1.Question.StagedHints[0] {
		t.Fatalf("first reveal = %+v, want stage 1 hint %q", first, q1.Question.StagedHints[0])
	}
	marshalNoLeak(t, "hint response", first, "correctAnswers", "workedSolution", `"solution"`)
	if strings.Contains(first.Hint, "=") {
		t.Fatalf("hint response contains result equation: %q", first.Hint)
	}

	// Rapid duplicate activation with the same expected stage must not advance.
	duplicate, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if duplicate.HintStage != 1 || duplicate.Hint != first.Hint {
		t.Fatalf("duplicate reveal skipped a stage: %+v", duplicate)
	}

	// Out-of-order activation trying to skip from stage 1 to stage 3 must not advance.
	skip, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 2)
	if err != nil {
		t.Fatal(err)
	}
	if skip.HintStage != 1 || skip.Hint != first.Hint {
		t.Fatalf("out-of-order reveal skipped a stage: %+v", skip)
	}

	second, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 1)
	if err != nil {
		t.Fatal(err)
	}
	if second.HintStage != 2 || second.Hint != q1.Question.StagedHints[1] {
		t.Fatalf("second reveal = %+v", second)
	}
	third, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 2)
	if err != nil {
		t.Fatal(err)
	}
	if third.HintStage != 3 || third.Hint != q1.Question.StagedHints[2] {
		t.Fatalf("third reveal = %+v", third)
	}

	// Hint reveals never solve a question, award a scroll, or clear the draft.
	after, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	aq := after.DoAndLearn[0]
	if aq.DraftAnswer["answer"] != "123" {
		t.Fatalf("hint reveal changed draft: %v", aq.DraftAnswer)
	}
	if aq.Solved || aq.WorkedSolution != nil || after.ScrollEarned {
		t.Fatalf("hint reveal awarded progress: solved=%v scroll=%v solution=%v", aq.Solved, after.ScrollEarned, aq.WorkedSolution)
	}
	if len(ledger.applied) != 0 {
		t.Fatalf("hint reveal touched the economy ledger: %+v", ledger.applied)
	}
	if !aq.Assisted || aq.HintStage != 3 {
		t.Fatalf("assistance not recorded on progress: assisted=%v stage=%d", aq.Assisted, aq.HintStage)
	}
	marshalNoLeak(t, "unsolved lesson after hints", after, "correctAnswers", "workedSolution")

	// Refresh (new service instance over the same store) restores assistance status.
	reloaded := NewServiceWithStore(store, nil)
	refreshed, err := reloaded.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	rq := refreshed.DoAndLearn[0]
	if !rq.Assisted || rq.HintStage != 3 || rq.DraftAnswer["answer"] != "123" {
		t.Fatalf("refresh lost assistance/draft: assisted=%v stage=%d draft=%v", rq.Assisted, rq.HintStage, rq.DraftAnswer)
	}
	if refreshed.DoAndLearn[1].Assisted || refreshed.DoAndLearn[1].HintStage != 0 {
		t.Fatalf("next question hint state should reset: %+v", refreshed.DoAndLearn[1])
	}

	// Rapid concurrent double activation on another question advances only once.
	q2Hints := refreshed.DoAndLearn[1].Question.StagedHints
	var wg sync.WaitGroup
	results := make([]HintRevealResult, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results[i], errs[i] = svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 2, 0)
		}(i)
	}
	wg.Wait()
	for i := 0; i < 2; i++ {
		if errs[i] != nil {
			t.Fatalf("concurrent reveal %d: %v", i, errs[i])
		}
		if results[i].HintStage != 1 || results[i].Hint != q2Hints[0] {
			t.Fatalf("concurrent reveal %d skipped a stage: %+v", i, results[i])
		}
	}
}

func TestHintRevealUnsupportedQuestionFailsSafelyAndFreshSetResetsAssistance(t *testing.T) {
	const studentID = "66666666-1111-2222-3333-444444444444"
	const lessonCode = "g1-wn-l1"
	ctx := context.Background()
	svc := NewService(&recordingLedger{})
	detail, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0); err != nil {
		t.Fatalf("supported q1 reveal: %v", err)
	}
	// Complete the set, then a fresh practice set must reset hint/assistance state.
	completed := completeDoLearnSet(t, svc, studentID, lessonCode, "en")
	refreshed, err := svc.FreshSet(ctx, studentID, lessonCode, "en", completed.SetID)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range refreshed.DoAndLearn {
		if item.Assisted || item.HintStage != 0 {
			t.Fatalf("fresh set did not reset assistance for q%d: assisted=%v stage=%d", item.Index, item.Assisted, item.HintStage)
		}
	}

	// A lesson whose template is outside the pilot families has no extra hint action.
	unsupported, err := svc.GetLesson(ctx, studentID, "g1-wn-l2", "en")
	if err != nil {
		t.Fatal(err)
	}
	unsupportedQ := unsupported.DoAndLearn[0]
	if len(unsupportedQ.Question.StagedHints) != 0 {
		t.Fatalf("unsupported template invented staged hints: %v", unsupportedQ.Question.StagedHints)
	}
	if _, err := svc.RevealHint(ctx, studentID, "g1-wn-l2", "en", unsupported.SetID, 1, 0); err == nil {
		t.Fatal("expected unsupported hint reveal to be rejected")
	}
}

func TestStagedHintHTTPPayloadsAndGuard(t *testing.T) {
	fx := reqguardtest.New(t,
		auth.Principal{ID: "stu-hint", Role: auth.RoleStudent},
		auth.Principal{ID: "par-hint", Role: auth.RoleParent},
	)
	svc := NewService(&recordingLedger{})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	studentHeader := fx.BearerHeader(t, "stu-hint")
	parentHeader := fx.BearerHeader(t, "par-hint")

	lessonResp := api.Get("/api/v1/academy/lessons/g2-bm-l1?locale=id", studentHeader)
	if lessonResp.Code != http.StatusOK {
		t.Fatalf("lesson GET = %d: %s", lessonResp.Code, lessonResp.Body.String())
	}
	for _, forbidden := range []string{"correctAnswers", "workedSolution"} {
		if strings.Contains(lessonResp.Body.String(), forbidden) {
			t.Fatalf("pre-answer HTTP payload leaked %s: %s", forbidden, lessonResp.Body.String())
		}
	}
	var detail LessonDetail
	if err := json.Unmarshal(lessonResp.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if len(detail.DoAndLearn[0].Question.StagedHints) != 3 {
		t.Fatalf("lesson pre-answer staged hints = %d, want 3", len(detail.DoAndLearn[0].Question.StagedHints))
	}

	body := map[string]any{
		"lessonCode":    "g2-bm-l1",
		"questionIndex": 1,
		"setId":         detail.SetID,
		"expectedStage": 0,
	}
	if resp := api.Post("/api/v1/academy/do-learn/hint?locale=id", parentHeader, body); resp.Code != http.StatusForbidden {
		t.Fatalf("parent hint reveal = %d, want 403", resp.Code)
	}
	firstResp := api.Post("/api/v1/academy/do-learn/hint?locale=id", studentHeader, body)
	if firstResp.Code != http.StatusOK {
		t.Fatalf("student hint reveal = %d: %s", firstResp.Code, firstResp.Body.String())
	}
	for _, forbidden := range []string{"correctAnswers", "workedSolution", `"solution"`, `"steps"`} {
		if strings.Contains(firstResp.Body.String(), forbidden) {
			t.Fatalf("hint HTTP payload leaked %s: %s", forbidden, firstResp.Body.String())
		}
	}
	var first HintRevealResult
	if err := json.Unmarshal(firstResp.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.HintStage != 1 || !first.Assisted || first.Hint == "" {
		t.Fatalf("unexpected hint response: %+v", first)
	}

	dupResp := api.Post("/api/v1/academy/do-learn/hint?locale=id", studentHeader, body)
	if dupResp.Code != http.StatusOK {
		t.Fatalf("duplicate hint reveal = %d", dupResp.Code)
	}
	var dup HintRevealResult
	if err := json.Unmarshal(dupResp.Body.Bytes(), &dup); err != nil {
		t.Fatal(err)
	}
	if dup.HintStage != 1 || dup.Hint != first.Hint {
		t.Fatalf("duplicate HTTP hint skipped a stage: %+v", dup)
	}

	refreshResp := api.Get("/api/v1/academy/lessons/g2-bm-l1?locale=id", studentHeader)
	if refreshResp.Code != http.StatusOK {
		t.Fatalf("refresh GET = %d", refreshResp.Code)
	}
	if !strings.Contains(refreshResp.Body.String(), `"assisted":true`) || !strings.Contains(refreshResp.Body.String(), `"hintStage":1`) {
		t.Fatalf("refresh did not restore assistance: %s", refreshResp.Body.String())
	}
	for _, forbidden := range []string{"correctAnswers", "workedSolution"} {
		if strings.Contains(refreshResp.Body.String(), forbidden) {
			t.Fatalf("refresh payload leaked %s: %s", forbidden, refreshResp.Body.String())
		}
	}

	// Bounds validation: attempts to skip out of range are rejected.
	bad := api.Post("/api/v1/academy/do-learn/hint?locale=id", studentHeader, map[string]any{
		"lessonCode":    "g2-bm-l1",
		"questionIndex": 1,
		"expectedStage": 9,
	})
	if bad.Code != http.StatusBadRequest && bad.Code != http.StatusUnprocessableEntity {
		t.Fatalf("out-of-range stage = %d, want 400/422: %s", bad.Code, bad.Body.String())
	}
}

func TestStagedHintStateIsPerQuestionAndResetOnlyWhenMovingOn(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	studentID := "stu-question-reset"
	detail, err := svc.GetLesson(ctx, studentID, "g2-bm-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RevealHint(ctx, studentID, "g2-bm-l1", "en", detail.SetID, 1, 0); err != nil {
		t.Fatal(err)
	}
	// Saving a draft on the same question must not reset its hint state.
	detail, err = svc.SaveDraftWithSetID(ctx, studentID, "g2-bm-l1", "en", detail.SetID, 1, map[string]string{"answer": "42"})
	if err != nil {
		t.Fatal(err)
	}
	if !detail.DoAndLearn[0].Assisted || detail.DoAndLearn[0].HintStage != 1 {
		t.Fatalf("same-question save reset hint state: %+v", detail.DoAndLearn[0])
	}
	// The next question starts with a clean hint state.
	if detail.DoAndLearn[1].Assisted || detail.DoAndLearn[1].HintStage != 0 {
		t.Fatalf("next question inherited hint state: %+v", detail.DoAndLearn[1])
	}
	// Revealing hints on the next question leaves the first question's state intact.
	if _, err := svc.RevealHint(ctx, studentID, "g2-bm-l1", "en", detail.SetID, 2, 0); err != nil {
		t.Fatal(err)
	}
	after, err := svc.GetLesson(ctx, studentID, "g2-bm-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual([]bool{after.DoAndLearn[0].Assisted, after.DoAndLearn[1].Assisted}, []bool{true, true}) {
		t.Fatalf("assistance not tracked independently: %+v", after.DoAndLearn[:2])
	}
	if after.DoAndLearn[0].HintStage != 1 || after.DoAndLearn[1].HintStage != 1 {
		t.Fatalf("hint stages not tracked independently: %d %d", after.DoAndLearn[0].HintStage, after.DoAndLearn[1].HintStage)
	}
}

func TestPilotTemplatesExposeAnswerSafeHintsWithoutSolutionInProgress(t *testing.T) {
	// Guard that the staged hint strings themselves never contain worked-solution text
	// or answer-key phrasing across representative seeds/locales in Academy contexts.
	for _, code := range []string{
		"g1_add_within_20", "g1_number_bonds_10", "g2_bar_model_compare",
		"g2_bar_model_part_whole", "g2_fraction_shaded", "g2_add_like_fractions",
		"g2_unit_fraction_mcq", "g3_equiv_fraction",
	} {
		for _, locale := range []string{"en", "id"} {
			for seed := int64(1); seed <= 20; seed++ {
				prob, ok := mathengine.GenerateByCode(code, seed, locale)
				if !ok {
					t.Fatalf("missing template %s", code)
				}
				if len(prob.Question.StagedHints) != 3 {
					t.Fatalf("%s (%s seed %d): staged hints = %d", code, locale, seed, len(prob.Question.StagedHints))
				}
				raw := marshalNoLeak(t, code, prob.Question, "correctAnswers", "workedSolution")
				for _, hint := range prob.Question.StagedHints {
					if strings.Contains(raw, hint) == false {
						t.Fatalf("sanitized payload missing hint: %s", raw)
					}
					for _, step := range prob.Solution.Steps {
						if step.Text != "" && strings.Contains(hint, step.Text) {
							t.Fatalf("%s (%s seed %d): hint leaks step %q", code, locale, seed, step.Text)
						}
					}
				}
			}
		}
	}
}

func TestRevealHintOnSolvedQuestionIsReadOnly(t *testing.T) {
	const studentID = "44444444-1111-2222-3333-444444444444"
	const lessonCode = "g2-bm-l1"
	ctx := context.Background()
	store := newMemoryStore()
	svc := NewServiceWithStore(store, &recordingLedger{})

	detail, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	q1 := detail.DoAndLearn[0]
	if len(q1.Question.StagedHints) != 3 {
		t.Fatalf("q1 staged hints = %d, want 3", len(q1.Question.StagedHints))
	}
	if _, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0); err != nil {
		t.Fatal(err)
	}
	q2 := detail.DoAndLearn[1]
	prob2, ok := mathengine.GenerateByCode(q2.Question.TemplateCode, q2.Question.Seed, "en")
	if !ok {
		t.Fatalf("generate q2 %s failed", q2.Question.TemplateCode)
	}
	if _, solved, err := svc.CheckAnswerWithSetID(ctx, studentID, lessonCode, "en", detail.SetID, 2, prob2.Solution.CorrectAnswers); err != nil {
		t.Fatalf("solve q2: %v", err)
	} else if !solved.DoAndLearn[1].Solved {
		t.Fatal("q2 should be solved")
	}
	prob1, ok := mathengine.GenerateByCode(q1.Question.TemplateCode, q1.Question.Seed, "en")
	if !ok {
		t.Fatalf("generate q1 %s failed", q1.Question.TemplateCode)
	}
	if _, solved, err := svc.CheckAnswerWithSetID(ctx, studentID, lessonCode, "en", detail.SetID, 1, prob1.Solution.CorrectAnswers); err != nil {
		t.Fatalf("solve q1: %v", err)
	} else if !solved.DoAndLearn[0].Solved {
		t.Fatal("q1 should be solved")
	}

	store.resetCounts()
	blocked1, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 1)
	if err != nil {
		t.Fatal(err)
	}
	if blocked1.HintStage != 1 || !blocked1.Assisted || blocked1.Hint != q1.Question.StagedHints[0] {
		t.Fatalf("solved q1 hint state changed: %+v", blocked1)
	}
	blocked2, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 2, 0)
	if err != nil {
		t.Fatal(err)
	}
	if blocked2.HintStage != 0 || blocked2.Assisted || blocked2.Hint != "" {
		t.Fatalf("solved q2 was marked assisted: %+v", blocked2)
	}
	if _, saves := store.counts(); saves != 0 {
		t.Fatalf("solved hint reveal persisted %d dirty saves, want 0", saves)
	}

	after, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	if after.DoAndLearn[0].HintStage != 1 || !after.DoAndLearn[0].Assisted {
		t.Fatalf("solved q1 hint state lost: stage=%d assisted=%v", after.DoAndLearn[0].HintStage, after.DoAndLearn[0].Assisted)
	}
	if after.DoAndLearn[1].HintStage != 0 || after.DoAndLearn[1].Assisted {
		t.Fatalf("solved q2 should remain unassisted: stage=%d assisted=%v", after.DoAndLearn[1].HintStage, after.DoAndLearn[1].Assisted)
	}
}

func TestRevealHintRollsBackTransientPersistFailureForRetry(t *testing.T) {
	const studentID = "33333333-1111-2222-3333-444444444444"
	const lessonCode = "g2-bm-l1"
	ctx := context.Background()
	store := &failingMergeStore{memoryStore: newMemoryStore()}
	svc := NewServiceWithStore(store, &recordingLedger{})

	detail, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	store.failNext = true
	if _, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0); err == nil {
		t.Fatal("expected transient persist failure to surface")
	}
	afterFail, err := svc.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	if afterFail.DoAndLearn[0].HintStage != 0 || afterFail.DoAndLearn[0].Assisted {
		t.Fatalf("failed persist left dirty hint state: stage=%d assisted=%v", afterFail.DoAndLearn[0].HintStage, afterFail.DoAndLearn[0].Assisted)
	}

	retry, err := svc.RevealHint(ctx, studentID, lessonCode, "en", detail.SetID, 1, 0)
	if err != nil {
		t.Fatalf("retry after rollback: %v", err)
	}
	if retry.HintStage != 1 || !retry.Assisted || retry.Hint != detail.DoAndLearn[0].Question.StagedHints[0] {
		t.Fatalf("retry reveal = %+v", retry)
	}
	reloaded := NewServiceWithStore(store, nil)
	refreshed, err := reloaded.GetLesson(ctx, studentID, lessonCode, "en")
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.DoAndLearn[0].HintStage != 1 || !refreshed.DoAndLearn[0].Assisted {
		t.Fatalf("retry was not persisted: stage=%d assisted=%v", refreshed.DoAndLearn[0].HintStage, refreshed.DoAndLearn[0].Assisted)
	}
}
