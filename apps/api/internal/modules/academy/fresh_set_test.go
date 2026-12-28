package academy

import (
	"context"
	"errors"
	"net/http"
	"reflect"
	"strconv"
	"sync"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func completeDoLearnSet(t *testing.T, svc *Service, studentID, lessonCode, locale string) LessonDetail {
	t.Helper()
	ctx := context.Background()
	detail, err := svc.GetLesson(ctx, studentID, lessonCode, locale)
	if err != nil {
		t.Fatalf("GetLesson(%s): %v", lessonCode, err)
	}
	for _, q := range detail.DoAndLearn {
		prob, ok := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, locale)
		if !ok {
			t.Fatalf("GenerateByCode(%s) failed", q.Question.TemplateCode)
		}
		_, detail, err = svc.CheckAnswerWithSetID(ctx, studentID, lessonCode, locale, detail.SetID, q.Index, prob.Solution.CorrectAnswers)
		if err != nil {
			t.Fatalf("CheckAnswer(%s q%d): %v", lessonCode, q.Index, err)
		}
	}
	return detail
}

func setQuestionFingerprints(detail LessonDetail) []string {
	out := make([]string, 0, len(detail.DoAndLearn))
	for _, item := range detail.DoAndLearn {
		out = append(out, questionFingerprint(item.Question))
	}
	return out
}

func detailChoiceKeys(detail LessonDetail) []string {
	out := make([]string, 0, len(detail.DoAndLearn))
	for _, item := range detail.DoAndLearn {
		out = append(out, item.Question.TemplateCode+"|"+strconv.FormatInt(item.Question.Seed, 10)+"|"+strconv.Itoa(item.Question.Grade))
	}
	return out
}

func TestLegacyDraftMigratesToOriginalDeterministicSet(t *testing.T) {
	const studentID = "99999999-1111-2222-3333-444444444444"
	ctx := context.Background()
	store := newMemoryStore()
	legacy := academyState{Lessons: map[string]lessonProgressDTO{
		"g1-wn-l1": {
			GeneratorVersion: mathengine.CurrentTemplateVersion("g1_add_within_20"),
			SeedVersion:      0,
			Drafts:           map[int]map[string]string{1: {"answer": "9"}},
			DraftUpdatedAt:   map[int]int64{1: 1000},
			Solved:           map[int]bool{1: true},
			LastWrong:        map[int]bool{},
			SelfChecked:      map[string]bool{},
		},
	}}
	if err := store.Save(ctx, studentID, "academy", legacy); err != nil {
		t.Fatal(err)
	}
	svc := NewServiceWithStore(store, nil)
	detail, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if detail.SetID != "g1-wn-l1:v1" || detail.SetVersion != 1 {
		t.Fatalf("unexpected legacy set identity: id=%q version=%d", detail.SetID, detail.SetVersion)
	}
	for idx, item := range detail.DoAndLearn {
		wantSeed := seedForLessonQuestion("g1-wn-l1", idx+1)
		if item.Question.TemplateCode != "g1_add_within_20" || item.Question.Seed != wantSeed {
			t.Fatalf("legacy q%d changed: template=%q seed=%d want template=g1_add_within_20 seed=%d", idx+1, item.Question.TemplateCode, item.Question.Seed, wantSeed)
		}
	}
	if detail.DoAndLearn[0].DraftAnswer["answer"] != "9" || !detail.DoAndLearn[0].Solved {
		t.Fatalf("legacy draft/solved state not preserved: %+v", detail.DoAndLearn[0])
	}

	if _, err := svc.SaveDraftWithSetID(ctx, studentID, "g1-wn-l1", "en", detail.SetID, 2, map[string]string{"answer": "4"}); err != nil {
		t.Fatal(err)
	}
	var persisted academyState
	if _, err := store.Load(ctx, studentID, "academy", &persisted); err != nil {
		t.Fatal(err)
	}
	dto := persisted.Lessons["g1-wn-l1"]
	if dto.SetID != "g1-wn-l1:v1" || dto.SetVersion != 1 || len(dto.SetQuestions) != 4 {
		t.Fatalf("legacy progress did not persist its original set: %+v", dto)
	}
	for idx, q := range dto.SetQuestions {
		if q.TemplateCode != "g1_add_within_20" || q.Seed != seedForLessonQuestion("g1-wn-l1", idx+1) {
			t.Fatalf("persisted legacy q%d changed: %+v", idx+1, q)
		}
	}
	reloaded, err := NewServiceWithStore(store, nil).GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(detailChoiceKeys(detail), detailChoiceKeys(reloaded)) {
		t.Fatalf("legacy set changed after reload: before=%v after=%v", detailChoiceKeys(detail), detailChoiceKeys(reloaded))
	}
	if reloaded.DoAndLearn[0].DraftAnswer["answer"] != "9" || reloaded.DoAndLearn[1].DraftAnswer["answer"] != "4" {
		t.Fatalf("drafts lost after legacy migration: %+v %+v", reloaded.DoAndLearn[0], reloaded.DoAndLearn[1])
	}
}

func TestFreshSetSurvivesRestartAndLocaleSwitch(t *testing.T) {
	const studentID = "88888888-1111-2222-3333-444444444444"
	ctx := context.Background()
	store := newMemoryStore()
	svc := NewServiceWithStore(store, &recordingLedger{})

	v1 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	if _, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID); err != nil {
		t.Fatal(err)
	}
	v2, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if v2.SetVersion != 2 || v2.DoAndLearn[0].Solved {
		t.Fatalf("fresh set did not start clean: version=%d q1=%+v", v2.SetVersion, v2.DoAndLearn[0])
	}
	firstProb, _ := mathengine.GenerateByCode(v2.DoAndLearn[0].Question.TemplateCode, v2.DoAndLearn[0].Question.Seed, "en")
	if _, v2, err = svc.CheckAnswerWithSetID(ctx, studentID, "g1-wn-l1", "en", v2.SetID, 1, firstProb.Solution.CorrectAnswers); err != nil {
		t.Fatal(err)
	}

	idDetail, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "id")
	if err != nil {
		t.Fatal(err)
	}
	if idDetail.SetID != v2.SetID || idDetail.SetVersion != v2.SetVersion {
		t.Fatalf("locale switch rerolled set: en=%q/%d id=%q/%d", v2.SetID, v2.SetVersion, idDetail.SetID, idDetail.SetVersion)
	}
	if !reflect.DeepEqual(detailChoiceKeys(v2), detailChoiceKeys(idDetail)) {
		t.Fatalf("locale switch rerolled questions: en=%v id=%v", detailChoiceKeys(v2), detailChoiceKeys(idDetail))
	}

	reloaded := NewServiceWithStore(store, nil)
	afterRestart, err := reloaded.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if afterRestart.SetID != v2.SetID || afterRestart.SetVersion != v2.SetVersion {
		t.Fatalf("restart rerolled set: before=%q/%d after=%q/%d", v2.SetID, v2.SetVersion, afterRestart.SetID, afterRestart.SetVersion)
	}
	if !reflect.DeepEqual(detailChoiceKeys(afterRestart), detailChoiceKeys(v2)) {
		t.Fatalf("restart changed questions: before=%v after=%v", detailChoiceKeys(v2), detailChoiceKeys(afterRestart))
	}
	if !afterRestart.DoAndLearn[0].Solved || afterRestart.DoAndLearn[0].DraftAnswer == nil {
		t.Fatalf("mid-set progress lost after restart: %+v", afterRestart.DoAndLearn[0])
	}
	q2 := afterRestart.DoAndLearn[1].Question
	prob, _ := mathengine.GenerateByCode(q2.TemplateCode, q2.Seed, "en")
	if res, _, err := reloaded.CheckAnswerWithSetID(ctx, studentID, "g1-wn-l1", "en", afterRestart.SetID, 2, prob.Solution.CorrectAnswers); err != nil || !res.IsCorrect {
		t.Fatalf("restarted service could not grade displayed set: correct=%v err=%v", res.IsCorrect, err)
	}
}

func TestFreshSetConcurrentRequestsAreIdempotentAndRejectStaleSubmissions(t *testing.T) {
	const studentID = "77777777-1111-2222-3333-444444444444"
	ctx := context.Background()
	svc := NewService(&recordingLedger{})
	v1 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")

	const workers = 8
	results := make([]LessonDetail, workers)
	errs := make([]error, workers)
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID)
		}(i)
	}
	wg.Wait()
	var firstID string
	for i := 0; i < workers; i++ {
		if errs[i] != nil {
			t.Fatalf("worker %d fresh set failed: %v", i, errs[i])
		}
		if results[i].SetVersion != 2 {
			t.Fatalf("worker %d version = %d, want 2", i, results[i].SetVersion)
		}
		if firstID == "" {
			firstID = results[i].SetID
		} else if results[i].SetID != firstID {
			t.Fatalf("simultaneous fresh-set requests created multiple sets: %q vs %q", firstID, results[i].SetID)
		}
	}
	retry, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID)
	if err != nil {
		t.Fatalf("retried fresh-set request failed: %v", err)
	}
	if retry.SetID != firstID || retry.SetVersion != 2 {
		t.Fatalf("retried fresh-set request rerolled: %q/%d want %q/2", retry.SetID, retry.SetVersion, firstID)
	}

	oldQ := v1.DoAndLearn[0].Question
	oldProb, _ := mathengine.GenerateByCode(oldQ.TemplateCode, oldQ.Seed, "en")
	if _, _, err := svc.CheckAnswerWithSetID(ctx, studentID, "g1-wn-l1", "en", v1.SetID, 1, oldProb.Solution.CorrectAnswers); !errors.Is(err, ErrStaleSubmission) {
		t.Fatalf("stale check answer error = %v, want ErrStaleSubmission", err)
	}
	if _, err := svc.SaveDraftWithSetID(ctx, studentID, "g1-wn-l1", "en", v1.SetID, 1, map[string]string{"answer": "1"}); !errors.Is(err, ErrStaleSubmission) {
		t.Fatalf("stale save draft error = %v, want ErrStaleSubmission", err)
	}
	current, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if current.SetID != firstID || current.DoAndLearn[0].Solved || current.DoAndLearn[0].LastWrong || len(current.DoAndLearn[0].DraftAnswer) != 0 {
		t.Fatalf("stale submission mutated fresh set: %+v", current.DoAndLearn[0])
	}

	// HTTP stale submissions surface as 409 Conflict.
	httpSvc := NewService(&recordingLedger{})
	httpV1 := completeDoLearnSet(t, httpSvc, "demo-pilot1", "g1-wn-l1", "en")
	httpFresh, err := httpSvc.FreshSet(ctx, "demo-pilot1", "g1-wn-l1", "en", httpV1.SetID)
	if err != nil {
		t.Fatal(err)
	}
	_, api := humatest.New(t)
	NewHandler(httpSvc, nil).RegisterRoutes(nil, api)
	oldHTTPProb, _ := mathengine.GenerateByCode(httpV1.DoAndLearn[0].Question.TemplateCode, httpV1.DoAndLearn[0].Question.Seed, "en")
	resp := api.Post("/api/v1/academy/do-learn/check", map[string]any{
		"lessonCode":    "g1-wn-l1",
		"questionIndex": 1,
		"answers":       oldHTTPProb.Solution.CorrectAnswers,
		"setId":         httpV1.SetID,
	})
	if resp.Code != http.StatusConflict {
		t.Fatalf("stale HTTP check status = %d, want 409: %s", resp.Code, resp.Body.String())
	}
	if httpFresh.SetID == httpV1.SetID || httpFresh.SetVersion != 2 {
		t.Fatalf("unexpected HTTP fresh set: %+v", httpFresh)
	}
}

func TestFreshSetLargePoolChangesQuestionsWithoutDuplicates(t *testing.T) {
	const studentID = "66666666-1111-2222-3333-444444444444"
	ctx := context.Background()
	svc := NewService(&recordingLedger{})
	v1 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	v1FPs := setQuestionFingerprints(v1)

	v2, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID)
	if err != nil {
		t.Fatal(err)
	}
	if v2.SetID == v1.SetID || v2.SetVersion != 2 {
		t.Fatalf("fresh set did not advance: %q/%d", v2.SetID, v2.SetVersion)
	}
	v2FPs := setQuestionFingerprints(v2)
	seen := make(map[string]bool, len(v1FPs))
	for _, fp := range v1FPs {
		seen[fp] = true
	}
	templates := make(map[string]bool)
	hasSecondRepresentation := false
	for i, q := range v2.DoAndLearn {
		fp := v2FPs[i]
		if seen[fp] {
			t.Fatalf("large pool fresh set repeated an old question: %s", fp)
		}
		seen[fp] = true
		if q.Question.TemplateCode == "" {
			t.Fatalf("invalid template on q%d", i+1)
		}
		templates[q.Question.TemplateCode] = true
		if q.Question.TemplateCode == "g1_number_bonds_10" || q.Question.TemplateCode == "g1_doubles_within_20" {
			hasSecondRepresentation = true
		}
		if q.Question.Grade != 1 || q.Question.SkillCode != "num-add-within-20" {
			t.Fatalf("pool template broke grade/skill membership: %+v", q.Question)
		}
	}
	if len(templates) < 2 || !hasSecondRepresentation {
		t.Fatalf("pool fresh set did not pilot a second representation: templates=%v", templates)
	}

	v2 = completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	v3, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v2.SetID)
	if err != nil {
		t.Fatal(err)
	}
	if v3.SetVersion != 3 {
		t.Fatalf("third set version = %d, want 3", v3.SetVersion)
	}
	used := make(map[string]bool, len(seen)+4)
	for fp := range seen {
		used[fp] = true
	}
	for i, fp := range setQuestionFingerprints(v3) {
		if used[fp] {
			t.Fatalf("v3 q%d repeated a previously seen question: %s", i+1, fp)
		}
		used[fp] = true
	}
}

func TestFreshSetTinyPoolTerminatesPredictably(t *testing.T) {
	const studentID = "55555555-1111-2222-3333-444444444444"
	ctx := context.Background()
	svc := NewService(nil)
	tiny := lessonDef{}
	for i := range svc.lessons {
		if svc.lessons[i].code == "g1-wn-l1" {
			svc.lessons[i].templatePool = []string{"g1_add_within_20"}
			tiny = svc.lessons[i]
		}
	}
	if tiny.code == "" {
		t.Fatal("g1-wn-l1 not found")
	}
	selectionA := selectFreshSetQuestions(tiny, 2, map[string]bool{})
	selectionB := selectFreshSetQuestions(tiny, 2, map[string]bool{})
	if selectionA != selectionB {
		t.Fatalf("tiny pool selection is not deterministic: %+v vs %+v", selectionA, selectionB)
	}

	detail := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	for i := 0; i < 6; i++ {
		next, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", detail.SetID)
		if err != nil {
			t.Fatalf("fresh set %d failed: %v", i+1, err)
		}
		if next.SetVersion != detail.SetVersion+1 {
			t.Fatalf("fresh set %d version = %d, want %d", i+1, next.SetVersion, detail.SetVersion+1)
		}
		fps := make(map[string]bool, 4)
		for _, q := range next.DoAndLearn {
			if q.Question.TemplateCode != "g1_add_within_20" {
				t.Fatalf("tiny pool used unexpected template %q", q.Question.TemplateCode)
			}
			fp := questionFingerprint(q.Question)
			if fps[fp] {
				t.Fatalf("tiny pool set repeated a question internally: %s", fp)
			}
			fps[fp] = true
		}
		detail = completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	}
}

func TestCompletingTwoFreshSetsAwardsSingleScroll(t *testing.T) {
	const studentID = "44444444-1111-2222-3333-444444444444"
	ctx := context.Background()
	ledger := &recordingLedger{}
	svc := NewService(ledger)
	v1 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	if !v1.ScrollEarned || ledger.scrolls() != 1 {
		t.Fatalf("first completion reward wrong: earned=%v scrolls=%d", v1.ScrollEarned, ledger.scrolls())
	}
	fresh, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID)
	if err != nil {
		t.Fatal(err)
	}
	if !fresh.ScrollEarned {
		t.Fatal("fresh set cleared earned Star Scroll")
	}
	for _, q := range fresh.DoAndLearn {
		if q.Solved || q.LastWrong || q.DraftAnswer != nil {
			t.Fatalf("fresh set did not clear current answers: %+v", q)
		}
	}
	v2 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	if !v2.ScrollEarned {
		t.Fatal("second set should keep the earned Star Scroll")
	}
	if got := ledger.scrolls(); got != 1 {
		t.Fatalf("completing two sets awarded %d Star Scrolls, want 1", got)
	}
}

func TestMergeLessonProgressIgnoresSupersededSetAnswers(t *testing.T) {
	setQuestions := func(seed int64) []practiceQuestionDTO {
		return []practiceQuestionDTO{
			{TemplateCode: "g1_add_within_20", Seed: seed},
			{TemplateCode: "g1_add_within_20", Seed: seed + 1},
			{TemplateCode: "g1_add_within_20", Seed: seed + 2},
			{TemplateCode: "g1_add_within_20", Seed: seed + 3},
		}
	}
	current := lessonProgressDTO{
		SetID:            "g1-wn-l1:v2",
		SetVersion:       2,
		SetQuestions:     setQuestions(200),
		Drafts:           map[int]map[string]string{},
		DraftUpdatedAt:   map[int]int64{},
		Solved:           map[int]bool{},
		LastWrong:        map[int]bool{},
		SelfChecked:      map[string]bool{},
		SeenFingerprints: []string{"new-fp"},
	}
	stale := lessonProgressDTO{
		SetID:            "g1-wn-l1:v1",
		SetVersion:       1,
		SetQuestions:     setQuestions(100),
		Drafts:           map[int]map[string]string{1: {"answer": "old"}},
		DraftUpdatedAt:   map[int]int64{1: 999},
		Solved:           map[int]bool{1: true},
		LastWrong:        map[int]bool{1: true},
		SelfChecked:      map[string]bool{},
		SeenFingerprints: []string{"old-fp"},
	}
	merged := mergeLessonProgress(current, stale)
	if merged.SetID != "g1-wn-l1:v2" || merged.SetVersion != 2 {
		t.Fatalf("stale snapshot changed active set: %+v", merged)
	}
	if len(merged.Solved) != 0 || len(merged.Drafts) != 0 || len(merged.LastWrong) != 0 {
		t.Fatalf("stale snapshot resurrected old answers: solved=%v drafts=%v wrong=%v", merged.Solved, merged.Drafts, merged.LastWrong)
	}
	if !reflect.DeepEqual(merged.SeenFingerprints, []string{"new-fp", "old-fp"}) {
		t.Fatalf("seen fingerprints were not unioned: %v", merged.SeenFingerprints)
	}

	upgraded := mergeLessonProgress(stale, current)
	if upgraded.SetID != "g1-wn-l1:v2" || len(upgraded.Solved) != 0 || len(upgraded.Drafts) != 0 {
		t.Fatalf("newer snapshot did not replace old set answers: %+v", upgraded)
	}
}

func TestTemplatePoolValidatesGradeAndSkillMembership(t *testing.T) {
	lesson := lessonDef{
		code:         "pool-validation",
		grade:        1,
		skillCode:    "num-add-within-20",
		templateCode: "g1_add_within_20",
		templatePool: []string{
			"g1_sub_within_20",
			"g2_add_within_1000",
			"g1_number_bonds_10",
			"g1_doubles_within_20",
			"g1_number_bonds_10",
		},
	}
	got := effectiveTemplatePool(lesson)
	want := []string{"g1_number_bonds_10", "g1_doubles_within_20"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("effectiveTemplatePool = %v, want %v", got, want)
	}
	lesson.templatePool = []string{"g1_sub_within_20", "g2_add_within_1000"}
	if got := effectiveTemplatePool(lesson); !reflect.DeepEqual(got, []string{"g1_add_within_20"}) {
		t.Fatalf("invalid pool did not fall back to templateCode: %v", got)
	}
}

func TestServerGradingUsesDisplayedFreshSet(t *testing.T) {
	const studentID = "33333333-1111-2222-3333-444444444444"
	ctx := context.Background()
	svc := NewService(&recordingLedger{})
	v1 := completeDoLearnSet(t, svc, studentID, "g1-wn-l1", "en")
	v2, err := svc.FreshSet(ctx, studentID, "g1-wn-l1", "en", v1.SetID)
	if err != nil {
		t.Fatal(err)
	}
	chosen := -1
	var oldAnswer, newAnswer map[string]string
	for idx := 0; idx < 4; idx++ {
		oldQ := v1.DoAndLearn[idx].Question
		newQ := v2.DoAndLearn[idx].Question
		oldProb, _ := mathengine.GenerateByCode(oldQ.TemplateCode, oldQ.Seed, "en")
		newProb, _ := mathengine.GenerateByCode(newQ.TemplateCode, newQ.Seed, "en")
		if !reflect.DeepEqual(oldProb.Solution.CorrectAnswers, newProb.Solution.CorrectAnswers) {
			chosen = idx
			oldAnswer = oldProb.Solution.CorrectAnswers
			newAnswer = newProb.Solution.CorrectAnswers
			break
		}
	}
	if chosen < 0 {
		t.Fatal("fresh set did not change any question answer")
	}
	res, afterOld, err := svc.CheckAnswerWithSetID(ctx, studentID, "g1-wn-l1", "en", v2.SetID, chosen+1, oldAnswer)
	if err != nil {
		t.Fatalf("old answer submission failed unexpectedly: %v", err)
	}
	if res.IsCorrect || afterOld.DoAndLearn[chosen].Solved {
		t.Fatalf("server graded a superseded question answer as correct: %+v", res)
	}
	res, afterNew, err := svc.CheckAnswerWithSetID(ctx, studentID, "g1-wn-l1", "en", v2.SetID, chosen+1, newAnswer)
	if err != nil {
		t.Fatalf("displayed answer submission failed: %v", err)
	}
	if !res.IsCorrect || !afterNew.DoAndLearn[chosen].Solved {
		t.Fatalf("server rejected the displayed set answer: correct=%v solved=%v", res.IsCorrect, afterNew.DoAndLearn[chosen].Solved)
	}
}
