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
	for _, tc := range []struct {
		name    string
		parts   []mathengine.InputPart
		answers map[string]string
	}{
		{"duplicate keys", []mathengine.InputPart{{Key: "less"}, {Key: "less"}}, i.Rule.Answers},
		{"part/answer count mismatch", i.Rule.Parts, map[string]string{"less": "3.5", "more": "5.5", "other": "7"}},
		{"missing answer key", []mathengine.InputPart{{Key: "less"}, {Key: "unknown"}}, i.Rule.Answers},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bad := i
			bad.Rule.Parts = tc.parts
			bad.Rule.Answers = tc.answers
			if bad.valid() {
				t.Fatal("accepted invalid parts")
			}
		})
	}
}

func TestCuratedBarWidthsDoNotDiscloseAnswer(t *testing.T) {
	var item Item
	if err := json.Unmarshal([]byte(`{"media":{"diagram":{"type":"bar_model","params":{"bars":[{"label":"Alya","units":96,"value":"96"},{"label":"Budi","units":89,"value":"?"},{"label":"Total","units":185,"value":"185"}]}}},"rule":{"answer":"89"}}`), &item); err != nil {
		t.Fatal(err)
	}
	for _, lang := range []string{"en", "id"} {
		p, ok := item.Problem("", 1, 1, lang)
		if !ok || p.Question.Diagram == nil {
			t.Fatal("missing model")
		}
		bars := p.Question.Diagram.Params["bars"].([]map[string]any)
		if bars[1]["units"] != nil || bars[1]["relativeWidth"] != 89.0/185 || bars[0]["value"] != "96" {
			t.Fatal(bars)
		}
		original := p.Solution.Steps[0].Diagram.Params["bars"].([]any)
		if original[1].(map[string]any)["units"] != float64(89) {
			t.Fatal("lost original solution")
		}
	}
}
