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
