package mathengine

import (
	"strings"
	"testing"
)

// The web app prints an answer with several parts by following Question.Parts:
// the keys of the answer map reach the browser in alphabetical order and must
// never be shown to a child. That only works when every part has a label and
// the parts and the answer use the same keys.
func TestMultiPartAnswersCanBeShownByLabel(t *testing.T) {
	multiPart := 0
	for _, meta := range Registry() {
		for _, locale := range []string{"en", "id"} {
			prob, ok := GenerateByCode(meta.Code, 7, locale)
			if !ok {
				t.Fatalf("%s: template not found", meta.Code)
			}
			expected := prob.Solution.CorrectAnswers
			if len(prob.Question.Parts) < 2 {
				if len(expected) > 1 {
					t.Errorf("%s (%s): %d answers but %d parts", meta.Code, locale, len(expected), len(prob.Question.Parts))
				}
				continue
			}
			multiPart++
			if len(expected) != len(prob.Question.Parts) {
				t.Errorf("%s (%s): %d answers but %d parts", meta.Code, locale, len(expected), len(prob.Question.Parts))
			}
			seen := make(map[string]bool, len(prob.Question.Parts))
			for _, part := range prob.Question.Parts {
				if seen[part.Key] {
					t.Errorf("%s (%s): part %q appears twice", meta.Code, locale, part.Key)
				}
				seen[part.Key] = true
				if strings.TrimSpace(part.Label) == "" {
					t.Errorf("%s (%s): part %q has no label", meta.Code, locale, part.Key)
				}
				if _, ok := expected[part.Key]; !ok {
					t.Errorf("%s (%s): part %q has no answer", meta.Code, locale, part.Key)
				}
			}
		}
	}
	if multiPart == 0 {
		t.Fatal("no template with several parts found")
	}
}
