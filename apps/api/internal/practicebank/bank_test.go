package practicebank

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func TestOrderedBlanks(t *testing.T) {
	i := Item{Code: "test", Grade: 1, Skill: "num-one-more-less", Difficulty: 1, Input: mathengine.InputMultiNumeric}
	i.Text.Stem = mathengine.LocaleText{EN: "Fill ___ and ___", ID: "Isi ___ dan ___"}
	i.Rule.Parts = []mathengine.InputPart{{Key: "less"}, {Key: "more"}}
	i.Rule.Answers = map[string]string{"less": "3.5", "more": "5.5"}
	if !i.valid() {
		t.Fatal("valid parts rejected")
	}
	for _, locale := range []string{"en", "id"} {
		p, _ := i.Problem("g1_one_more_less", 1, 42, locale)
		raw, err := json.Marshal(p.Question)
		if err != nil || strings.Contains(string(raw), "3.5") || p.Question.Stem != i.Text.Stem.For(locale) || p.Question.Parts[0].Key != "less" {
			t.Fatal(string(raw), err)
		}
		if !mathengine.Grade(p, map[string]string{"less": "3,5", "more": "5.5"}).IsCorrect || mathengine.Grade(p, map[string]string{"more": "3.5", "less": "5.5"}).IsCorrect || mathengine.ValidateSubmission(p, map[string]string{"less": "3.5"}) == nil {
			t.Fatal("incorrect multi-part grading")
		}
	}
	i.Rule.Parts[1].Key = "less"
	if i.valid() {
		t.Fatal("accepted duplicate keys")
	}
}
