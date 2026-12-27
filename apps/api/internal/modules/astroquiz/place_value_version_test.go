package astroquiz

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func astroquizPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
	t.Helper()
	for seed := int64(1); seed <= 500; seed++ {
		v1, ok1 := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
		v2, ok2 := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
		if !ok1 || !ok2 {
			t.Fatalf("%s: missing generator versions", code)
		}
		a1 := v1.Solution.CorrectAnswers["answer"]
		a2 := v2.Solution.CorrectAnswers["answer"]
		if a1 != a2 {
			return seed, map[string]string{"answer": a1}, map[string]string{"answer": a2}
		}
	}
	t.Fatalf("%s: no seed with distinct v1/v2 answers", code)
	return 0, nil, nil
}

func astroquizPlaceQuestion(p paperDef, code string) int {
	for i, tpl := range p.templates {
		if tpl == code {
			return i
		}
	}
	return -1
}

func TestAstroQuizLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	code := "g3_place_value_10000"
	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("CurrentTemplateVersion(%s) = %d, want 2", code, got)
	}
	svcForPaper := NewService(nil)
	p, ok := svcForPaper.findPaper("G3-ESS-02")
	if !ok {
		t.Fatal("G3-ESS-02 paper not found")
	}
	pos := astroquizPlaceQuestion(p, code)
	if pos < 0 {
		t.Fatalf("G3-ESS-02 does not contain %s", code)
	}
	qIdx := pos + 1
	seed := seedForPaperQ(p.code, qIdx)
	v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
	v2Prob, _ := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
	v1 := v1Prob.Solution.CorrectAnswers
	v2 := v2Prob.Solution.CorrectAnswers
	if v1["answer"] == v2["answer"] {
		t.Fatalf("seed %d produced same answer for v1/v2", seed)
	}
	ctx := context.Background()

	legacy := NewService(nil)
	legacy.attempts["legacy-student"] = map[string]*attemptState{
		p.code: {
			status:           "IN_PROGRESS",
			templateVersions: nil,
			drafts:           map[int]map[string]string{},
			draftUpdatedAt:   map[int]int64{},
		},
	}
	view, err := legacy.SubmitPaper(ctx, "legacy-student", p.code, "en", 0, map[int]map[string]string{qIdx: v1})
	if err != nil {
		t.Fatalf("SubmitPaper legacy: %v", err)
	}
	if view.Questions[pos].IsCorrect == nil || !*view.Questions[pos].IsCorrect {
		t.Fatalf("legacy attempt did not mark v1 answer correct: %+v", view.Questions[pos])
	}
	legacyState := legacy.attempts["legacy-student"][p.code]
	if legacyState.templateVersions != nil {
		t.Fatalf("legacy attempt unexpectedly gained templateVersions %v", legacyState.templateVersions)
	}

	legacyWrong := NewService(nil)
	legacyWrong.attempts["legacy-student-2"] = map[string]*attemptState{
		p.code: {
			status:           "IN_PROGRESS",
			templateVersions: nil,
			drafts:           map[int]map[string]string{},
			draftUpdatedAt:   map[int]int64{},
		},
	}
	view, err = legacyWrong.SubmitPaper(ctx, "legacy-student-2", p.code, "en", 0, map[int]map[string]string{qIdx: v2})
	if err != nil {
		t.Fatalf("SubmitPaper legacy wrong: %v", err)
	}
	if view.Questions[pos].IsCorrect != nil && *view.Questions[pos].IsCorrect {
		t.Fatalf("legacy attempt accepted v2 answer %v", v2)
	}

	current := NewService(nil)
	if _, err := current.OpenPaper(ctx, "new-student", p.code, "en"); err != nil {
		t.Fatalf("OpenPaper current: %v", err)
	}
	currentState := current.attempts["new-student"][p.code]
	if len(currentState.templateVersions) != len(p.templates) {
		t.Fatalf("current attempt templateVersions len %d, want %d", len(currentState.templateVersions), len(p.templates))
	}
	for i, tpl := range p.templates {
		if got, want := currentState.templateVersions[i], mathengine.CurrentTemplateVersion(tpl); got != want {
			t.Fatalf("template %d (%s): attempt version %d, want %d", i, tpl, got, want)
		}
	}
	if currentState.templateVersions[pos] != 2 {
		t.Fatalf("place-value attempt version = %d, want 2", currentState.templateVersions[pos])
	}
	view, err = current.SubmitPaper(ctx, "new-student", p.code, "en", 0, map[int]map[string]string{qIdx: v2})
	if err != nil {
		t.Fatalf("SubmitPaper current: %v", err)
	}
	if view.Questions[pos].IsCorrect == nil || !*view.Questions[pos].IsCorrect {
		t.Fatalf("current attempt did not mark v2 answer correct: %+v", view.Questions[pos])
	}

	// Store merge path: a brand-new DTO receives current versions; a legacy DTO keeps nil.
	brandNew := mergeSubmissionAttempt(attemptStateDTO{}, p, map[int]map[string]string{qIdx: v2}, "en", "2026-W52", time.Now())
	if len(brandNew.TemplateVersions) != len(p.templates) || brandNew.TemplateVersions[pos] != 2 {
		t.Fatalf("brand-new merged attempt versions = %v, want current versions with 2 at place question", brandNew.TemplateVersions)
	}
	legacyMerged := mergeSubmissionAttempt(attemptStateDTO{
		Status:         "IN_PROGRESS",
		Drafts:         map[int]map[string]string{},
		DraftUpdatedAt: map[int]int64{},
	}, p, map[int]map[string]string{qIdx: v1}, "en", "2026-W52", time.Now())
	if legacyMerged.TemplateVersions != nil {
		t.Fatalf("legacy merged attempt gained templateVersions %v", legacyMerged.TemplateVersions)
	}
	if legacyMerged.Score < 1 {
		t.Fatalf("legacy merged attempt did not grade v1 answer (score %d)", legacyMerged.Score)
	}
}

func TestAstroQuizMergeLegacyInProgressWithStaleV2Snapshot(t *testing.T) {
	code := "g3_place_value_10000"
	p, ok := NewService(nil).findPaper("G3-ESS-02")
	if !ok {
		t.Fatal("G3-ESS-02 paper not found")
	}
	pos := astroquizPlaceQuestion(p, code)
	if pos < 0 {
		t.Fatalf("G3-ESS-02 does not contain %s", code)
	}
	qIdx := pos + 1
	seed := seedForPaperQ(p.code, qIdx)
	v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
	v1 := v1Prob.Solution.CorrectAnswers

	legacyDTO := attemptStateDTO{
		Status:           "IN_PROGRESS",
		TemplateVersions: nil,
		Drafts:           map[int]map[string]string{},
		DraftUpdatedAt:   map[int]int64{},
	}
	raw, err := json.Marshal(quizState{
		Attempts: map[string]attemptStateDTO{p.code: legacyDTO},
		Weekly:   map[string]bool{},
	})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := quizState{
		Attempts: map[string]attemptStateDTO{
			p.code: {
				Status:           "IN_PROGRESS",
				TemplateVersions: templateVersionsFor(p.templates),
				Drafts:           map[int]map[string]string{},
				DraftUpdatedAt:   map[int]int64{},
			},
		},
		Weekly: map[string]bool{},
	}
	mergedAny, err := mergeQuizState(raw, snapshot)
	if err != nil {
		t.Fatalf("mergeQuizState: %v", err)
	}
	merged := mergedAny.(quizState)
	got := merged.Attempts[p.code]
	if got.TemplateVersions != nil {
		t.Fatalf("stale snapshot upgraded legacy in-progress attempt to versions %v", got.TemplateVersions)
	}

	svc := NewService(nil)
	svc.attempts["stale-student"] = map[string]*attemptState{p.code: got.toState()}
	view, err := svc.OpenPaper(context.Background(), "stale-student", p.code, "en")
	if err != nil {
		t.Fatalf("OpenPaper merged legacy attempt: %v", err)
	}
	if view.Questions[pos].Question.Stem != v1Prob.Question.Stem {
		t.Fatalf("merged legacy attempt rendered %q, want v1 stem %q", view.Questions[pos].Question.Stem, v1Prob.Question.Stem)
	}
	view, err = svc.SubmitPaper(context.Background(), "stale-student", p.code, "en", 0, map[int]map[string]string{qIdx: v1})
	if err != nil {
		t.Fatalf("SubmitPaper merged legacy attempt: %v", err)
	}
	if view.Questions[pos].IsCorrect == nil || !*view.Questions[pos].IsCorrect {
		t.Fatalf("merged legacy attempt did not grade v1 answer correct: %+v", view.Questions[pos])
	}
}

func TestAstroQuizPrintablePaperUsesAttemptVersions(t *testing.T) {
	code := "g3_place_value_10000"
	p, ok := NewService(nil).findPaper("G3-ESS-02")
	if !ok {
		t.Fatal("G3-ESS-02 paper not found")
	}
	pos := astroquizPlaceQuestion(p, code)
	if pos < 0 {
		t.Fatalf("G3-ESS-02 does not contain %s", code)
	}
	qIdx := pos + 1
	seed := seedForPaperQ(p.code, qIdx)
	v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
	v2Prob, _ := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
	ctx := context.Background()

	legacyAdult := NewService(nil)
	legacyAdult.attempts["legacy-adult"] = map[string]*attemptState{
		p.code: {
			status:           "IN_PROGRESS",
			templateVersions: nil,
			drafts:           map[int]map[string]string{},
			draftUpdatedAt:   map[int]int64{},
		},
	}
	printable, err := legacyAdult.GetPrintablePaper(ctx, "legacy-adult", p.code, "en", true, true)
	if err != nil {
		t.Fatalf("GetPrintablePaper legacy adult: %v", err)
	}
	if printable.Questions[pos].Stem != v1Prob.Question.Stem {
		t.Fatalf("legacy adult printable question = %q, want v1 %q", printable.Questions[pos].Stem, v1Prob.Question.Stem)
	}
	if printable.AnswerKeys[pos]["answer"] != v1Prob.Solution.CorrectAnswers["answer"] {
		t.Fatalf("legacy adult printable key = %v, want v1 %v", printable.AnswerKeys[pos], v1Prob.Solution.CorrectAnswers)
	}

	legacySubmitted := NewService(nil)
	legacySubmitted.attempts["legacy-submitted"] = map[string]*attemptState{
		p.code: {
			status:           "SUBMITTED",
			templateVersions: nil,
			drafts:           map[int]map[string]string{},
			draftUpdatedAt:   map[int]int64{},
		},
	}
	printable, err = legacySubmitted.GetPrintablePaper(ctx, "legacy-submitted", p.code, "en", true, false)
	if err != nil {
		t.Fatalf("GetPrintablePaper legacy submitted: %v", err)
	}
	if printable.Questions[pos].Stem != v1Prob.Question.Stem {
		t.Fatalf("legacy submitted printable question = %q, want v1 %q", printable.Questions[pos].Stem, v1Prob.Question.Stem)
	}
	if printable.AnswerKeys[pos]["answer"] != v1Prob.Solution.CorrectAnswers["answer"] {
		t.Fatalf("legacy submitted printable key = %v, want v1 %v", printable.AnswerKeys[pos], v1Prob.Solution.CorrectAnswers)
	}

	noAttempt := NewService(nil)
	printable, err = noAttempt.GetPrintablePaper(ctx, "no-attempt", p.code, "en", true, true)
	if err != nil {
		t.Fatalf("GetPrintablePaper no attempt: %v", err)
	}
	if printable.Questions[pos].Stem != v2Prob.Question.Stem {
		t.Fatalf("no-attempt printable question = %q, want v2 %q", printable.Questions[pos].Stem, v2Prob.Question.Stem)
	}
	if printable.AnswerKeys[pos]["answer"] != v2Prob.Solution.CorrectAnswers["answer"] {
		t.Fatalf("no-attempt printable key = %v, want v2 %v", printable.AnswerKeys[pos], v2Prob.Solution.CorrectAnswers)
	}
}
