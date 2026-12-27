package social

import (
	"encoding/json"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func socialPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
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

func TestSocialLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	code := "g3_place_value_10000"
	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("CurrentTemplateVersion(%s) = %d, want 2", code, got)
	}
	seed, v1, v2 := socialPlaceValueSeed(t, code)
	templates := []string{code}
	seeds := []int64{seed}
	answers := func(a map[string]string) map[int]map[string]string {
		return map[int]map[string]string{0: a}
	}

	if score, _, _ := gradeDuel(templates, nil, seeds, 0, "en", answers(v1)); score != 1 {
		t.Fatalf("legacy duel with omitted templateVersions scored v1 answer %d, want 1", score)
	}
	if score, _, _ := gradeDuel(templates, nil, seeds, 0, "en", answers(v2)); score != 0 {
		t.Fatalf("legacy duel with omitted templateVersions accepted v2 answer (score %d)", score)
	}

	versions := templateVersionsFor(templates)
	if len(versions) != 1 || versions[0] != 2 {
		t.Fatalf("templateVersionsFor(%v) = %v, want [2]", templates, versions)
	}
	if versionAt(nil, 0) != 0 || versionAt(versions, 5) != 0 {
		t.Fatalf("versionAt out-of-range must return 0")
	}
	if score, _, _ := gradeDuel(templates, versions, seeds, 0, "en", answers(v2)); score != 1 {
		t.Fatalf("new duel with templateVersions v2 scored v2 answer %d, want 1", score)
	}
	if score, _, _ := gradeDuel(templates, versions, seeds, 0, "en", answers(v1)); score != 0 {
		t.Fatalf("new duel with templateVersions v2 accepted v1 answer (score %d)", score)
	}

	legacy := persistedDuel{ID: "legacy", Templates: templates, Seeds: seeds}
	legacyQs := duelQuestions(legacy, "en")
	v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
	if len(legacyQs) != 1 || legacyQs[0].Stem != v1Prob.Question.Stem {
		t.Fatalf("legacy duelQuestions did not render v1 stem; got %+v", legacyQs)
	}
	current := persistedDuel{ID: "current", Templates: templates, TemplateVersions: versions, Seeds: seeds}
	currentQs := duelQuestions(current, "en")
	v2Prob, _ := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
	if len(currentQs) != 1 || currentQs[0].Stem != v2Prob.Question.Stem {
		t.Fatalf("current duelQuestions did not render v2 stem; got %+v", currentQs)
	}

	// Pre-deploy JSONB rows omit templateVersions entirely and load as nil.
	var loaded persistedDuel
	if err := json.Unmarshal([]byte(`{"id":"pre-deploy","templates":["g3_place_value_10000"],"seeds":[3]}`), &loaded); err != nil {
		t.Fatal(err)
	}
	if loaded.TemplateVersions != nil {
		t.Fatalf("omitted templateVersions should load nil, got %v", loaded.TemplateVersions)
	}
}
