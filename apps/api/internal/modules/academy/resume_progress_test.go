package academy

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func completeLessonForTest(t *testing.T, svc *Service, studentID, code string) {
	t.Helper()
	ctx := context.Background()
	detail, err := svc.GetLesson(ctx, studentID, code, "en")
	if err != nil {
		t.Fatalf("GetLesson(%s): %v", code, err)
	}
	for _, q := range detail.DoAndLearn {
		prob, ok := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, "en")
		if !ok {
			t.Fatalf("GenerateByCode(%s) failed", q.Question.TemplateCode)
		}
		if _, _, err := svc.CheckAnswer(ctx, studentID, code, "en", q.Index, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("CheckAnswer(%s q%d): %v", code, q.Index, err)
		}
	}
	for _, item := range detail.SelfCheck {
		if _, err := svc.ToggleSelfCheck(ctx, studentID, code, item.Key, true, "en"); err != nil {
			t.Fatalf("ToggleSelfCheck(%s %s): %v", code, item.Key, err)
		}
	}
}

func loadAcademyState(t *testing.T, store *memoryStore, studentID string) academyState {
	t.Helper()
	var st academyState
	if _, err := store.Load(context.Background(), studentID, "academy", &st); err != nil {
		t.Fatalf("load academy state: %v", err)
	}
	return st
}

func lessonSummaryByCode(t *testing.T, hub AcademyHub, code string) LessonSummary {
	t.Helper()
	for _, topic := range hub.Topics {
		for _, lesson := range topic.Lessons {
			if lesson.Code == code {
				return lesson
			}
		}
	}
	t.Fatalf("lesson %s not found in hub", code)
	return LessonSummary{}
}

func skillProgressByCode(hub AcademyHub, skillCode string) *AcademySkillProgress {
	for i := range hub.SkillProgress {
		if hub.SkillProgress[i].SkillCode == skillCode {
			return &hub.SkillProgress[i]
		}
	}
	return nil
}

func TestAcademyResumeIgnoresReadsAndAdvancesAfterCompletion(t *testing.T) {
	const studentID = "11111111-2222-3333-4444-555555555555"
	ctx := context.Background()
	store := newMemoryStore()
	svc := NewServiceWithStore(store, nil)

	// Start an older candidate first, then save the draft on lesson A so A is latest.
	if _, err := svc.SaveDraft(ctx, studentID, "g1-wn-l3", "en", 1, map[string]string{"answer": "4"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveDraft(ctx, studentID, "g1-wn-l1", "en", 1, map[string]string{"answer": "9"}); err != nil {
		t.Fatal(err)
	}
	before := loadAcademyState(t, store, studentID)
	beforeRaw, err := json.Marshal(before)
	if err != nil {
		t.Fatal(err)
	}

	// Opening another lesson without editing must not become the resume target.
	if _, err := svc.GetLesson(ctx, studentID, "g1-wn-l2", "en"); err != nil {
		t.Fatal(err)
	}
	// Reads (lesson, topics, hub) must not mutate persisted activity timestamps.
	for i := 0; i < 2; i++ {
		if _, err := svc.GetLesson(ctx, studentID, "g1-wn-l2", "en"); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.ListTopics(ctx, studentID, 1, "en"); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.ListHub(ctx, studentID, 1, "", "en"); err != nil {
			t.Fatal(err)
		}
	}
	after := loadAcademyState(t, store, studentID)
	afterRaw, err := json.Marshal(after)
	if err != nil {
		t.Fatal(err)
	}
	if string(beforeRaw) != string(afterRaw) {
		t.Fatalf("GET requests mutated saved activity:\nbefore=%s\nafter=%s", beforeRaw, afterRaw)
	}

	hub, err := svc.ListHub(ctx, studentID, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("expected resume to remain g1-wn-l1, got %+v", hub.Resume)
	}
	if hub.Resume.NextStep != AcademyNextStepDoLearn || hub.Resume.NextQuestionIndex != 1 {
		t.Fatalf("expected resume at first unsolved question, got %+v", hub.Resume)
	}
	if hub.Resume.UpdatedAt == "" {
		t.Fatal("expected a server activity timestamp on resume metadata")
	}
	if b := lessonSummaryByCode(t, hub, "g1-wn-l2"); b.Started || b.Completed {
		t.Fatalf("reading lesson B must not count as progress: %+v", b)
	}

	// A fresh instance (for example after signing in again) loads the same resume target.
	reloaded := NewServiceWithStore(store, nil)
	reloadedHub, err := reloaded.ListHub(ctx, studentID, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if reloadedHub.Resume == nil || reloadedHub.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("expected persisted resume g1-wn-l1 after reload, got %+v", reloadedHub.Resume)
	} else if reloadedHub.Resume.UpdatedAt != hub.Resume.UpdatedAt {
		t.Fatalf(
			"expected persisted activity timestamp %q, got %q",
			hub.Resume.UpdatedAt,
			reloadedHub.Resume.UpdatedAt,
		)
	}

	completeLessonForTest(t, svc, studentID, "g1-wn-l1")
	hub, err = svc.ListHub(ctx, studentID, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l3" {
		t.Fatalf("expected next unfinished candidate g1-wn-l3 after completing A, got %+v", hub.Resume)
	}
	if hub.Progress.LessonsCompleted != 1 || hub.Progress.ScrollsEarned != 1 {
		t.Fatalf("expected A counted as one completed lesson and one scroll, got %+v", hub.Progress)
	}
	if hub.Progress.CompletionPct == nil {
		t.Fatal("expected completion percentage with real evidence")
	}
	completed := lessonSummaryByCode(t, hub, "g1-wn-l1")
	if !completed.Started || !completed.Completed || completed.NextStep != AcademyNextStepComplete {
		t.Fatalf("expected completed lesson summary, got %+v", completed)
	}
	skill := skillProgressByCode(hub, completed.SkillCode)
	if skill == nil || !skill.HasEvidence || skill.LessonsCompleted != 1 || skill.ScrollsEarned != 1 {
		t.Fatalf("expected completed skill progress, got %+v", skill)
	}
	if skill.CompletionPct == nil || *skill.CompletionPct != 100 {
		t.Fatalf("expected 100%% skill completion with evidence, got %+v", skill.CompletionPct)
	}
}

func TestAcademyResumeFirstUncheckedSelfCheckStep(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	const studentID = "stu-self-check"

	detail, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range detail.DoAndLearn {
		prob, _ := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, "en")
		if _, _, err := svc.CheckAnswer(ctx, studentID, "g1-wn-l1", "en", q.Index, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("CheckAnswer q%d: %v", q.Index, err)
		}
	}

	hub, err := svc.ListHub(ctx, studentID, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l1" || hub.Resume.NextStep != AcademyNextStepSelfCheck {
		t.Fatalf("expected resume at self-check stage, got %+v", hub.Resume)
	}
	summary := lessonSummaryByCode(t, hub, "g1-wn-l1")
	if summary.NextStep != AcademyNextStepSelfCheck || summary.Completed {
		t.Fatalf("expected incomplete lesson summary at self-check, got %+v", summary)
	}
}

func TestAcademyResumeTieBreaksByLessonIDAndUsesLegacyTimestamps(t *testing.T) {
	const studentID = "22222222-2222-2222-2222-222222222222"
	ctx := context.Background()
	store := newMemoryStore()
	legacy := academyState{Lessons: map[string]lessonProgressDTO{
		"g1-wn-l2": {
			Drafts:         map[int]map[string]string{1: {"answer": "2"}},
			DraftUpdatedAt: map[int]int64{1: 1000},
			Solved:         map[int]bool{},
			LastWrong:      map[int]bool{},
			SelfChecked:    map[string]bool{},
		},
		"g1-wn-l1": {
			Drafts:         map[int]map[string]string{1: {"answer": "9"}},
			DraftUpdatedAt: map[int]int64{1: 1000},
			Solved:         map[int]bool{},
			LastWrong:      map[int]bool{},
			SelfChecked:    map[string]bool{},
		},
	}}
	if err := store.Save(ctx, studentID, "academy", legacy); err != nil {
		t.Fatal(err)
	}
	svc := NewServiceWithStore(store, nil)

	hub, err := svc.ListHub(ctx, studentID, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("expected stable tie-break to g1-wn-l1, got %+v", hub.Resume)
	}
	if hub.Progress.LessonsStarted != 2 {
		t.Fatalf("expected legacy saved drafts counted as started, got %+v", hub.Progress)
	}
}

func TestAcademyResumeIsScopedPerStudent(t *testing.T) {
	const studentA = "33333333-3333-3333-3333-333333333333"
	const studentB = "44444444-4444-4444-4444-444444444444"
	ctx := context.Background()
	store := newMemoryStore()
	svc := NewServiceWithStore(store, nil)

	if _, err := svc.SaveDraft(ctx, studentA, "g1-wn-l1", "en", 1, map[string]string{"answer": "9"}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveDraft(ctx, studentB, "g1-wn-l2", "en", 1, map[string]string{"answer": "2"}); err != nil {
		t.Fatal(err)
	}

	hubA, err := svc.ListHub(ctx, studentA, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	hubB, err := svc.ListHub(ctx, studentB, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hubA.Resume == nil || hubA.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("student A resume leaked or changed: %+v", hubA.Resume)
	}
	if hubB.Resume == nil || hubB.Resume.LessonCode != "g1-wn-l2" {
		t.Fatalf("student B resume leaked or changed: %+v", hubB.Resume)
	}

	// Completing B must not affect A's saved resume or expose B's draft to A.
	completeLessonForTest(t, svc, studentB, "g1-wn-l2")
	hubB, err = svc.ListHub(ctx, studentB, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hubB.Resume != nil {
		t.Fatalf("student B has no remaining unfinished lesson, got %+v", hubB.Resume)
	}
	hubA, err = svc.ListHub(ctx, studentA, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hubA.Resume == nil || hubA.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("student A resume changed after student B completion: %+v", hubA.Resume)
	}
	detailA, err := svc.GetLesson(ctx, studentA, "g1-wn-l2", "en")
	if err != nil {
		t.Fatal(err)
	}
	if detailA.DoAndLearn[0].DraftAnswer != nil || detailA.CompletionPct != 0 {
		t.Fatalf("student A saw student B lesson progress: %+v", detailA)
	}
	stateA := loadAcademyState(t, store, studentA)
	stateB := loadAcademyState(t, store, studentB)
	if stateA.Lessons["g1-wn-l2"].ScrollEarned == true || !stateB.Lessons["g1-wn-l2"].ScrollEarned {
		t.Fatal("persisted progress was shared across students")
	}
}

func TestAcademyResumeRecoversFromDeletedLessonAndTrackChange(t *testing.T) {
	const studentID = "55555555-5555-5555-5555-555555555555"
	ctx := context.Background()
	store := newMemoryStore()
	seed := academyState{Lessons: map[string]lessonProgressDTO{
		"g1-deleted-l1": {
			Drafts:         map[int]map[string]string{1: {"answer": "oops"}},
			DraftUpdatedAt: map[int]int64{1: 9_000_000_000},
			Solved:         map[int]bool{},
			LastWrong:      map[int]bool{},
			SelfChecked:    map[string]bool{},
		},
		"g1-wn-l2": {
			Drafts:         map[int]map[string]string{1: {"answer": "2"}},
			DraftUpdatedAt: map[int]int64{1: 1000},
			Solved:         map[int]bool{},
			LastWrong:      map[int]bool{},
			SelfChecked:    map[string]bool{},
		},
	}}
	if err := store.Save(ctx, studentID, "academy", seed); err != nil {
		t.Fatal(err)
	}
	svc := NewServiceWithStore(store, nil)

	for _, track := range []string{"", "KURIKULUM_MERDEKA", "SINGAPORE_MOE", "NO_SUCH_TRACK"} {
		hub, err := svc.ListHub(ctx, studentID, 1, track, "en")
		if err != nil {
			t.Fatalf("track %q: %v", track, err)
		}
		if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l2" {
			t.Fatalf("track %q: expected fallback resume g1-wn-l2, got %+v", track, hub.Resume)
		}
		if _, err := svc.GetLesson(ctx, studentID, hub.Resume.LessonCode, "en"); err != nil {
			t.Fatalf("track %q: resume lesson is not openable: %v", track, err)
		}
		if hub.SkillProgress == nil {
			t.Fatalf("track %q: skillProgress must be a non-nil array", track)
		}
		if track == "NO_SUCH_TRACK" {
			if len(hub.Topics) != 0 || hub.Progress.LessonsTotal != 0 {
				t.Fatalf("no-match track should have no visible topics, got topics=%d total=%d", len(hub.Topics), hub.Progress.LessonsTotal)
			}
			if hub.Progress.HasEvidence || hub.Progress.CompletionPct != nil {
				t.Fatalf("no-match track must not report evidence: %+v", hub.Progress)
			}
			if len(hub.SkillProgress) != 0 {
				t.Fatalf("no-match track must not invent skills: %+v", hub.SkillProgress)
			}
		}
	}

	// Progress that only references deleted lessons must fall back to no resume.
	onlyDeleted := academyState{Lessons: map[string]lessonProgressDTO{
		"g1-deleted-l1": {
			Drafts:         map[int]map[string]string{1: {"answer": "oops"}},
			DraftUpdatedAt: map[int]int64{1: 100},
			Solved:         map[int]bool{},
			LastWrong:      map[int]bool{},
			SelfChecked:    map[string]bool{},
		},
	}}
	const studentOnlyDeleted = "66666666-6666-6666-6666-666666666666"
	if err := store.Save(ctx, studentOnlyDeleted, "academy", onlyDeleted); err != nil {
		t.Fatal(err)
	}
	hub, err := svc.ListHub(ctx, studentOnlyDeleted, 1, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if hub.Resume != nil {
		t.Fatalf("deleted-only progress must not produce a resume target: %+v", hub.Resume)
	}
}

func TestAcademyHubUsesSingleLoadAndReadsDoNotWrite(t *testing.T) {
	const studentID = "77777777-1111-1111-1111-111111111111"
	ctx := context.Background()
	store := newMemoryStore()
	writer := NewServiceWithStore(store, nil)
	if _, err := writer.SaveDraft(ctx, studentID, "g1-wn-l1", "en", 1, map[string]string{"answer": "9"}); err != nil {
		t.Fatal(err)
	}

	// A fresh instance serves the entire hub from one store load, regardless
	// of how many topic/lesson cards are rendered.
	reader := NewServiceWithStore(store, nil)
	store.resetCounts()
	for i := 0; i < 3; i++ {
		hub, err := reader.ListHub(ctx, studentID, 0, "", "en")
		if err != nil {
			t.Fatal(err)
		}
		if hub.Resume == nil || hub.Resume.LessonCode != "g1-wn-l1" {
			t.Fatalf("expected resume in batch hub, got %+v", hub.Resume)
		}
		if len(hub.Topics) < 30 || len(hub.SkillProgress) < 30 {
			t.Fatalf("expected full batched hub, topics=%d skills=%d", len(hub.Topics), len(hub.SkillProgress))
		}
	}
	if _, err := reader.GetLesson(ctx, studentID, "g1-wn-l2", "en"); err != nil {
		t.Fatal(err)
	}
	loads, saves := store.counts()
	if loads != 1 {
		t.Fatalf("expected exactly one store load for repeated hub GETs, got %d", loads)
	}
	if saves != 0 {
		t.Fatalf("GET hub/lesson requests must not write activity, got %d saves", saves)
	}
}

func TestAcademyTopicsSchemaMarksResumeNullable(t *testing.T) {
	svc := NewService(nil)
	_, api := humatest.New(t)
	NewHandler(svc, nil).RegisterRoutes(nil, api)
	schema := api.OpenAPI().Components.Schemas.SchemaFromRef("#/components/schemas/AcademyHub")
	if schema == nil {
		t.Fatal("expected AcademyHub schema")
	}
	resume := schema.Properties["resume"]
	if resume == nil || len(resume.AnyOf) != 2 {
		t.Fatalf("expected resume anyOf schema, got %+v", resume)
	}
	var hasRef, hasNull bool
	for _, sub := range resume.AnyOf {
		if sub.Ref == "#/components/schemas/AcademyResume" {
			hasRef = true
		}
		if sub.Type == huma.TypeNull {
			hasNull = true
		}
	}
	if !hasRef || !hasNull {
		t.Fatalf("expected resume anyOf [AcademyResume, null], got %+v", resume.AnyOf)
	}
}

func TestHTTPAcademyTopicsIncludesBatchResumeAndSkillProgress(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	if _, err := svc.SaveDraft(ctx, "demo-pilot1", "g1-wn-l1", "en", 1, map[string]string{"answer": "9"}); err != nil {
		t.Fatal(err)
	}
	_, api := humatest.New(t)
	NewHandler(svc, nil).RegisterRoutes(nil, api)
	rec := api.Get("/api/v1/academy/topics?grade=1&locale=en")
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Topics        []TopicSummary         `json:"topics"`
		Resume        *AcademyResume         `json:"resume"`
		Progress      AcademyProgressSummary `json:"progress"`
		SkillProgress []AcademySkillProgress `json:"skillProgress"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Topics) == 0 {
		t.Fatal("expected topics")
	}
	if resp.Resume == nil || resp.Resume.LessonCode != "g1-wn-l1" {
		t.Fatalf("expected resume metadata, got %+v", resp.Resume)
	}
	if !resp.Progress.HasEvidence || resp.Progress.LessonsStarted != 1 {
		t.Fatalf("expected batch progress evidence, got %+v", resp.Progress)
	}
	if len(resp.SkillProgress) == 0 {
		t.Fatal("expected skill progress batch")
	}
	first := resp.SkillProgress[0]
	if !first.HasEvidence {
		t.Fatalf("expected started lesson skill evidence, got %+v", first)
	}
	raw := rec.Body.String()
	for _, key := range []string{`"resume"`, `"progress"`, `"skillProgress"`} {
		if !strings.Contains(raw, key) {
			t.Fatalf("expected response key %s in %s", key, raw)
		}
	}
}
