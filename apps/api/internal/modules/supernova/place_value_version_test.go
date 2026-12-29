package supernova

import (
	"context"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func supernovaPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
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

func runSuperWarpCase(t *testing.T, code string, seed int64, versions []int, answer map[string]string) int {
	t.Helper()
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return now })
	id := "warp-test"
	svc.warpSess[id] = &warpState{
		id:               id,
		studentID:        "stu",
		isPractice:       true,
		templates:        []string{code},
		templateVersions: versions,
		seeds:            []int64{seed},
		deadline:         now.Add(time.Minute),
	}
	score, _, err := svc.FinishSuperWarp(context.Background(), "stu", id, "en", map[int]map[string]string{1: answer})
	if err != nil {
		t.Fatalf("FinishSuperWarp: %v", err)
	}
	return score
}

func TestSupernovaLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	code := "g3_place_value_10000"
	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("CurrentTemplateVersion(%s) = %d, want 2", code, got)
	}
	seed, v1, v2 := supernovaPlaceValueSeed(t, code)
	if score := runSuperWarpCase(t, code, seed, nil, v1); score != 1 {
		t.Fatalf("legacy warp state with omitted templateVersions scored v1 answer %d, want 1", score)
	}
	if score := runSuperWarpCase(t, code, seed, nil, v2); score != 0 {
		t.Fatalf("legacy warp state accepted v2 answer (score %d)", score)
	}
	if score := runSuperWarpCase(t, code, seed, []int{2}, v2); score != 1 {
		t.Fatalf("current warp state scored v2 answer %d, want 1", score)
	}
	if score := runSuperWarpCase(t, code, seed, []int{2}, v1); score != 0 {
		t.Fatalf("current warp state accepted v1 answer (score %d)", score)
	}

	svc := NewService(nil)
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	started, err := svc.StartSuperWarp(context.Background(), "new-student", "UTC", "en", 3, true)
	if err != nil {
		t.Fatalf("StartSuperWarp: %v", err)
	}
	state := svc.warpSess[started.SessionID]
	if state == nil {
		t.Fatal("StartSuperWarp did not store warp state")
	}
	if len(state.templateVersions) != len(state.templates) {
		t.Fatalf("templateVersions len %d, want %d", len(state.templateVersions), len(state.templates))
	}
	for i, tpl := range state.templates {
		if got, want := state.templateVersions[i], mathengine.CurrentTemplateVersion(tpl); got != want {
			t.Fatalf("template %d (%s): version %d, want %d", i, tpl, got, want)
		}
	}
}
