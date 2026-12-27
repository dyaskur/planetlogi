package academy

import (
	"context"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func academyPlaceValueCase(t *testing.T) (lessonCode string, templateCode string, questionIndex int, v1, v2 map[string]string) {
	t.Helper()
	lessonCode = "g3-n10k-l4"
	templateCode = "g3_place_value_10000"
	if got := mathengine.CurrentTemplateVersion(templateCode); got != 2 {
		t.Fatalf("CurrentTemplateVersion(%s) = %d, want 2", templateCode, got)
	}
	for idx := 1; idx <= 4; idx++ {
		seed := seedForLessonQuestion(lessonCode, idx)
		p1, ok1 := mathengine.GenerateByCodeVersion(templateCode, 0, seed, "en")
		p2, ok2 := mathengine.GenerateByCodeVersion(templateCode, 2, seed, "en")
		if !ok1 || !ok2 {
			t.Fatalf("%s: missing generator versions", templateCode)
		}
		a1 := p1.Solution.CorrectAnswers
		a2 := p2.Solution.CorrectAnswers
		if a1["answer"] != a2["answer"] {
			return lessonCode, templateCode, idx, a1, a2
		}
	}
	t.Fatal("no lesson question with distinct v1/v2 answers")
	return "", "", 0, nil, nil
}

func legacyAcademyProgress() *lessonProgress {
	return &lessonProgress{
		generatorVersion:   0,
		drafts:             map[int]map[string]string{},
		draftUpdatedAt:     map[int]int64{},
		solved:             map[int]bool{},
		lastWrong:          map[int]bool{},
		selfChecked:        map[string]bool{},
		selfCheckUpdatedAt: map[string]int64{},
	}
}

func TestAcademyLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	lessonCode, templateCode, qIdx, v1, v2 := academyPlaceValueCase(t)
	ctx := context.Background()
	seed := seedForLessonQuestion(lessonCode, qIdx)
	v1Prob, _ := mathengine.GenerateByCodeVersion(templateCode, 0, seed, "en")
	v2Prob, _ := mathengine.GenerateByCodeVersion(templateCode, 2, seed, "en")

	legacy := NewService(nil)
	legacy.progress["legacy-student"] = map[string]*lessonProgress{
		lessonCode: legacyAcademyProgress(),
	}
	detail, err := legacy.GetLesson(ctx, "legacy-student", lessonCode, "en")
	if err != nil {
		t.Fatalf("GetLesson legacy: %v", err)
	}
	if got := detail.DoAndLearn[qIdx-1].Question.Stem; got != v1Prob.Question.Stem {
		t.Fatalf("legacy lesson rendered %q, want v1 stem %q", got, v1Prob.Question.Stem)
	}
	res, _, err := legacy.CheckAnswer(ctx, "legacy-student", lessonCode, "en", qIdx, v1)
	if err != nil {
		t.Fatalf("CheckAnswer legacy: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("legacy progress version 0 did not accept v1 answer %v", v1)
	}
	if got := legacy.progress["legacy-student"][lessonCode].generatorVersion; got != 0 {
		t.Fatalf("legacy progress generatorVersion changed to %d, want 0", got)
	}

	legacyWrong := NewService(nil)
	legacyWrong.progress["legacy-student-2"] = map[string]*lessonProgress{
		lessonCode: legacyAcademyProgress(),
	}
	if res, _, err := legacyWrong.CheckAnswer(ctx, "legacy-student-2", lessonCode, "en", qIdx, v2); err != nil {
		t.Fatalf("CheckAnswer legacy wrong: %v", err)
	} else if res.IsCorrect {
		t.Fatalf("legacy progress accepted v2 answer %v", v2)
	}

	current := NewService(nil)
	detail, err = current.GetLesson(ctx, "new-student", lessonCode, "en")
	if err != nil {
		t.Fatalf("GetLesson current: %v", err)
	}
	newProgress := current.progress["new-student"][lessonCode]
	if newProgress == nil || newProgress.generatorVersion != 2 {
		t.Fatalf("brand-new lesson progress generatorVersion = %+v, want 2", newProgress)
	}
	if got := detail.DoAndLearn[qIdx-1].Question.Stem; got != v2Prob.Question.Stem {
		t.Fatalf("new lesson rendered %q, want v2 stem %q", got, v2Prob.Question.Stem)
	}
	res, _, err = current.CheckAnswer(ctx, "new-student", lessonCode, "en", qIdx, v2)
	if err != nil {
		t.Fatalf("CheckAnswer current: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("new lesson progress did not accept v2 answer %v", v2)
	}

	// Legacy JSONB without generatorVersion decodes to 0 and round-trips as omitted.
	var legacyDTO lessonProgressDTO
	legacyDTO.Drafts = map[int]map[string]string{}
	legacyDTO.Solved = map[int]bool{}
	legacyDTO.LastWrong = map[int]bool{}
	legacyDTO.SelfChecked = map[string]bool{}
	restored := legacyDTO.toProgress()
	if restored.generatorVersion != 0 {
		t.Fatalf("legacy DTO toProgress generatorVersion = %d, want 0", restored.generatorVersion)
	}
	merged := mergeLessonProgress(legacyDTO, legacyDTO)
	if merged.GeneratorVersion != 0 {
		t.Fatalf("legacy merge generatorVersion = %d, want 0", merged.GeneratorVersion)
	}
}
