package leaderboards

import (
	"context"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func leaderboardsPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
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

func submitMeteorCase(t *testing.T, code string, seed int64, versions []int, answer map[string]string) int {
	t.Helper()
	svc := NewService(nil)
	sid := "meteor-stu-2026-12-27"
	svc.meteorSess[sid] = &meteorSession{
		id:               sid,
		studentID:        "stu",
		templates:        []string{code},
		templateVersions: versions,
		seeds:            []int64{seed},
	}
	result, err := svc.SubmitSundayMeteor(context.Background(), "stu", sid, "UTC", "en", map[int]map[string]string{0: answer})
	if err != nil {
		t.Fatalf("SubmitSundayMeteor: %v", err)
	}
	return result.Correct
}

func TestLeaderboardsLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	code := "g3_place_value_10000"
	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("CurrentTemplateVersion(%s) = %d, want 2", code, got)
	}
	seed, v1, v2 := leaderboardsPlaceValueSeed(t, code)
	if got := submitMeteorCase(t, code, seed, nil, v1); got != 1 {
		t.Fatalf("legacy sunday meteor doc with omitted templateVersions scored v1 answer %d, want 1", got)
	}
	if got := submitMeteorCase(t, code, seed, nil, v2); got != 0 {
		t.Fatalf("legacy sunday meteor doc accepted v2 answer (correct %d)", got)
	}
	if got := submitMeteorCase(t, code, seed, []int{2}, v2); got != 1 {
		t.Fatalf("current sunday meteor session scored v2 answer %d, want 1", got)
	}
	if got := submitMeteorCase(t, code, seed, []int{2}, v1); got != 0 {
		t.Fatalf("current sunday meteor session accepted v1 answer (correct %d)", got)
	}

	tpls, versions, _, _ := buildMeteorQuestions("meteor-stu-2026-12-27", 3, "en", nil)
	for i, tpl := range tpls {
		if got, want := versions[i], mathengine.CurrentTemplateVersion(tpl); got != want {
			t.Fatalf("buildMeteorQuestions template %d (%s): version %d, want %d", i, tpl, got, want)
		}
	}
	if got := versionAt(nil, 0); got != 0 {
		t.Fatalf("versionAt(nil, 0) = %d, want 0", got)
	}
}
