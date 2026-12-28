package leaderboards

import (
	"slices"
	"testing"
)

func TestSundayMeteorVariesAndIsRepeatable(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		first, _, seeds, qs := buildMeteorQuestions("meteor-stu-2026-12-06", grade, "en", nil)
		again, _, seedsAgain, _ := buildMeteorQuestions("meteor-stu-2026-12-06", grade, "id", nil)
		if len(qs) != SundayMeteorCount || !slices.Equal(first, again) || !slices.Equal(seeds, seedsAgain) {
			t.Fatalf("grade %d: the same event gave other questions: %v %v", grade, first, again)
		}
		// Few question types of a grade have a single answer, so a week may
		// share some with the week before, but never most of them.
		next, _, _, _ := buildMeteorQuestions("meteor-stu-2026-12-13", grade, "en", first)
		shared := 0
		for i, code := range next {
			if slices.Contains(next[:i], code) {
				t.Fatalf("grade %d: %s comes twice", grade, code)
			}
			if slices.Contains(first, code) {
				shared++
			}
		}
		if shared > 3 {
			t.Errorf("grade %d: %d of 10 questions repeat the week before", grade, shared)
		}
	}
}
