package mathengine

import (
	"maps"
	"slices"
	"strings"
	"testing"
)

// Every screen builds its answer from the options or the boxes a question
// brings, so those have to be exactly the keys the grader looks for.
func TestEveryTemplateIsAnswerableThroughItsOwnInputs(t *testing.T) {
	for _, meta := range Registry() {
		for seed := int64(1); seed <= 10; seed++ {
			problem, ok := GenerateByCodeVersion(meta.Code, CurrentTemplateVersion(meta.Code), seed, "id")
			if !ok {
				t.Fatalf("%s: not generated", meta.Code)
			}
			var inputs []string
			if problem.Question.InputType == InputMCQ {
				inputs = []string{"choice"}
				if !slices.ContainsFunc(problem.Question.Options, func(o MCQOption) bool {
					return o.Key == problem.Solution.CorrectAnswers["choice"]
				}) {
					t.Errorf("%s seed %d: the right option is not offered", meta.Code, seed)
				}
			} else {
				for _, part := range problem.Question.Parts {
					inputs = append(inputs, part.Key)
				}
			}
			slices.Sort(inputs)
			if keys := slices.Sorted(maps.Keys(problem.Solution.CorrectAnswers)); !slices.Equal(inputs, keys) {
				t.Errorf("%s seed %d: inputs %v but graded on %v", meta.Code, seed, inputs, keys)
			}
		}
	}
}

// A stem that points at a picture is unsolvable without one.
func TestStemsThatPointAtAPictureBringOne(t *testing.T) {
	cues := map[string][]string{
		"en": {"shown below", "this clock", "station clock", "the pie chart", "bar graph", "picture graph", "the bar is shaded", "coordinate grid", "the diagram shows"},
		"id": {"di bawah ini", "diagram lingkaran", "diagram batang", "grafik gambar", "bidang koordinat"},
	}
	found := 0
	for _, meta := range Registry() {
		for locale, words := range cues {
			problem, _ := GenerateByCodeVersion(meta.Code, CurrentTemplateVersion(meta.Code), 1, locale)
			stem := strings.ToLower(problem.Question.Stem)
			for _, word := range words {
				if strings.Contains(stem, word) {
					found++
					if problem.Question.Diagram == nil {
						t.Errorf("%s (%s) says %q but has no diagram: %s", meta.Code, locale, word, problem.Question.Stem)
					}
				}
			}
		}
	}
	if found < 10 {
		t.Fatalf("only %d stems point at a picture; the cue list no longer matches the texts", found)
	}
}
