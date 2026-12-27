package dailyorbit

import (
	"context"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func placeValueSeedWithDistinctVersions(t *testing.T, code string) (int64, map[string]string, map[string]string) {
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

func newTestDailyOrbitSession(localDate, code string, seed int64, version int) *internalSession {
	slots := make([]*internalSlot, 10)
	for i := 0; i < 10; i++ {
		slots[i] = &internalSlot{
			index:            i + 1,
			stageName:        "Launchpad Warmup",
			nodeShape:        "circle",
			rewardSP:         1,
			templateCode:     "g1_add_within_20",
			generatorVersion: mathengine.CurrentTemplateVersion("g1_add_within_20"),
			seed:             int64(100 + i),
			status:           SlotPending,
		}
	}
	slots[0].templateCode = code
	slots[0].generatorVersion = version
	slots[0].seed = seed
	return &internalSession{localDate: localDate, tier: TierElementary, slots: slots}
}

func TestLegacyPlaceValueSlotGradesLegacyAnswer(t *testing.T) {
	code := "g3_place_value_10000"
	seed, v1, v2 := placeValueSeedWithDistinctVersions(t, code)
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	localDate := timewindow.LocalDateString(now, "UTC")

	run := func(studentID string, answer map[string]string) SlotView {
		t.Helper()
		svc := NewService(nil, nil)
		svc.nowClock = func() time.Time { return now }
		svc.sessions[studentID+":"+localDate] = newTestDailyOrbitSession(localDate, code, seed, 0)
		view, _, err := svc.SubmitAnswer(context.Background(), studentID, 3, "UTC", "en", 1, answer, code, seed)
		if err != nil {
			t.Fatalf("SubmitAnswer(%s): %v", studentID, err)
		}
		return view
	}

	if got := run("legacy-correct", v1); got.Status != SlotCorrect {
		t.Fatalf("legacy v1 answer on pre-deploy slot: status %q, want %q", got.Status, SlotCorrect)
	}
	if got := run("legacy-wrong", v2); got.Status == SlotCorrect {
		t.Fatalf("legacy v1 slot accepted v2 answer %v", v2)
	}
}

func TestNewDailyOrbitSessionsStampCurrentVersion(t *testing.T) {
	code := "g3_place_value_10000"
	seed, _, v2 := placeValueSeedWithDistinctVersions(t, code)
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	localDate := timewindow.LocalDateString(now, "UTC")

	svc := NewService(nil, nil)
	for grade := 1; grade <= 6; grade++ {
		for _, tier := range []Tier{TierElementary, TierIntermediate, TierAdvanced, TierMaster} {
			for _, curr := range []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096", "HOTS_WHEEL"} {
				sess := svc.newSessionLocked("stamp", &studentPrefs{
					grade:           grade,
					tier:            tier,
					activeCurricula: []string{curr},
					totalSP:         100,
				}, localDate)
				for _, sl := range sess.slots {
					if got, want := sl.generatorVersion, mathengine.CurrentTemplateVersion(sl.templateCode); got != want {
						t.Fatalf("grade %d tier %s curr %s template %s: generatorVersion %d, want %d", grade, tier, curr, sl.templateCode, got, want)
					}
				}
			}
		}
	}

	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("%s CurrentTemplateVersion = %d, want 2", code, got)
	}
	svc.nowClock = func() time.Time { return now }
	studentID := "new-current"
	svc.sessions[studentID+":"+localDate] = newTestDailyOrbitSession(localDate, code, seed, mathengine.CurrentTemplateVersion(code))
	view, _, err := svc.SubmitAnswer(context.Background(), studentID, 3, "UTC", "en", 1, v2, code, seed)
	if err != nil {
		t.Fatalf("SubmitAnswer(new): %v", err)
	}
	if view.Status != SlotCorrect {
		t.Fatalf("new v2 slot accepted v2 answer status %q, want %q", view.Status, SlotCorrect)
	}
}

func TestSetTierAndSetCurriculaPreserveLegacyVersionWhenTemplateStays(t *testing.T) {
	code := "g3_place_value_10000"
	seed, v1, _ := placeValueSeedWithDistinctVersions(t, code)
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	localDate := timewindow.LocalDateString(now, "UTC")
	curricula := []string{"CAMBRIDGE_0096"}

	filtered := filterTemplatesByTierAndCurricula(mathengine.TemplatesForGrade(3), TierElementary, curricula)
	targetIdx := -1
	for i, tmpl := range filtered {
		if tmpl.Code == code && i < 10 {
			targetIdx = i
			break
		}
	}
	if targetIdx < 0 {
		t.Fatal("g3_place_value_10000 is not selectable in the first 10 grade-3 slots")
	}
	changedIdx := (targetIdx + 1) % 10
	nextCode := filtered[changedIdx%len(filtered)].Code
	if nextCode == code {
		changedIdx = (changedIdx + 1) % 10
		nextCode = filtered[changedIdx%len(filtered)].Code
	}

	run := func(name string, mutate func(svc *Service, studentID string) (SessionView, error)) {
		t.Helper()
		svc := NewService(nil, nil)
		svc.nowClock = func() time.Time { return now }
		studentID := "legacy-" + name
		svc.prefs[studentID] = &studentPrefs{
			grade:           3,
			tier:            TierElementary,
			activeCurricula: []string{"CAMBRIDGE_0096"},
			totalSP:         1000,
		}
		sess := newTestDailyOrbitSession(localDate, code, seed, 0)
		sess.slots[targetIdx].templateCode = code
		sess.slots[targetIdx].generatorVersion = 0
		sess.slots[targetIdx].seed = seed
		sess.slots[changedIdx].templateCode = "g1_add_within_20"
		sess.slots[changedIdx].generatorVersion = 0
		sess.slots[changedIdx].seed = 4242
		svc.sessions[studentID+":"+localDate] = sess

		view, err := mutate(svc, studentID)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		updated := svc.sessions[studentID+":"+localDate]
		kept := updated.slots[targetIdx]
		if kept.templateCode != code || kept.generatorVersion != 0 {
			t.Fatalf("%s: unchanged legacy place slot became template=%q version=%d, want %q version=0", name, kept.templateCode, kept.generatorVersion, code)
		}
		v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
		if got := view.Slots[targetIdx].Question.Stem; got != v1Prob.Question.Stem {
			t.Fatalf("%s: slot rendered %q, want v1 stem %q", name, got, v1Prob.Question.Stem)
		}
		changed := updated.slots[changedIdx]
		if changed.templateCode != nextCode || changed.generatorVersion != mathengine.CurrentTemplateVersion(nextCode) {
			t.Fatalf("%s: reassigned slot template=%q version=%d, want template=%q version=%d", name, changed.templateCode, changed.generatorVersion, nextCode, mathengine.CurrentTemplateVersion(nextCode))
		}
		answer, _, err := svc.SubmitAnswer(context.Background(), studentID, 3, "UTC", "en", targetIdx+1, v1, code, seed)
		if err != nil {
			t.Fatalf("%s SubmitAnswer: %v", name, err)
		}
		if answer.Status != SlotCorrect {
			t.Fatalf("%s: v1 answer on preserved legacy slot got status %q, want %q", name, answer.Status, SlotCorrect)
		}
	}

	run("set-tier", func(svc *Service, studentID string) (SessionView, error) {
		return svc.SetTier(context.Background(), studentID, 3, "UTC", "en", TierElementary)
	})
	run("set-curricula", func(svc *Service, studentID string) (SessionView, error) {
		return svc.SetCurricula(context.Background(), studentID, 3, "UTC", "en", curricula)
	})
}

func mcqSeedWithDistinctVersions(t *testing.T, code string) (int64, map[string]string, map[string]string) {
	t.Helper()
	for seed := int64(1); seed <= 500; seed++ {
		v1, ok1 := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
		v2, ok2 := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
		if !ok1 || !ok2 {
			t.Fatalf("%s: missing generator versions", code)
		}
		k1 := v1.Solution.CorrectAnswers["choice"]
		k2 := v2.Solution.CorrectAnswers["choice"]
		if k1 != "" && k2 != "" && k1 != k2 {
			return seed, map[string]string{"choice": k1}, map[string]string{"choice": k2}
		}
	}
	t.Fatalf("%s: no seed with distinct v1/v2 MCQ choice keys", code)
	return 0, nil, nil
}

func TestLegacyAndCurrentMCQSlotsGradeVersionedChoice(t *testing.T) {
	code := "g3_compare_unlike_frac_mcq"
	seed, v1, v2 := mcqSeedWithDistinctVersions(t, code)
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	localDate := timewindow.LocalDateString(now, "UTC")

	if got := mathengine.CurrentTemplateVersion(code); got != 3 {
		t.Fatalf("%s CurrentTemplateVersion = %d, want 3", code, got)
	}
	v3Prob, ok := mathengine.GenerateByCodeVersion(code, 3, seed, "en")
	if !ok {
		t.Fatalf("%s: missing v3 generator", code)
	}
	v3Key := v3Prob.Solution.CorrectAnswers["choice"]
	v3WrongKey := ""
	for _, opt := range v3Prob.Question.Options {
		if opt.Key != v3Key {
			v3WrongKey = opt.Key
			break
		}
	}

	run := func(studentID string, version int, answer map[string]string, want SlotStatus) {
		t.Helper()
		svc := NewService(nil, nil)
		svc.nowClock = func() time.Time { return now }
		svc.sessions[studentID+":"+localDate] = newTestDailyOrbitSession(localDate, code, seed, version)
		view, _, err := svc.SubmitAnswer(context.Background(), studentID, 3, "UTC", "en", 1, answer, code, seed)
		if err != nil {
			t.Fatalf("SubmitAnswer(%s): %v", studentID, err)
		}
		if view.Status != want {
			t.Fatalf("%s: status %q, want %q (submitted=%v)", studentID, view.Status, want, answer)
		}
	}

	run("mcq-legacy-v1-correct", 0, v1, SlotCorrect)
	run("mcq-legacy-v2-rejected", 0, v2, SlotWrong)
	run("mcq-v2-correct", 2, v2, SlotCorrect)
	run("mcq-v2-v1-rejected", 2, v1, SlotWrong)
	run("mcq-new-v3-correct", mathengine.CurrentTemplateVersion(code), map[string]string{"choice": v3Key}, SlotCorrect)
	run("mcq-new-v3-wrong", mathengine.CurrentTemplateVersion(code), map[string]string{"choice": v3WrongKey}, SlotWrong)
}
