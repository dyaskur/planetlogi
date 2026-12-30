package practicebank

import (
	"encoding/json"
	"math"
	"os"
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
	raw, err := os.ReadFile("../../../../content/questions/g1-g6-curated-pack.json")
	if err != nil {
		t.Fatal(err)
	}
	var pack struct {
		Questions []struct {
			Code    string
			Answer  any
			Diagram *mathengine.DiagramSpec
		}
	}
	if err := json.Unmarshal(raw, &pack); err != nil {
		t.Fatal(err)
	}
	checked := map[string]bool{}
	for _, q := range pack.Questions {
		if q.Code != "PL-CUR-G2-073" && q.Code != "PL-CUR-G6-223" {
			continue
		}
		item := Item{Code: q.Code}
		item.Media.Diagram = q.Diagram
		item.Rule.Answer = q.Answer.(string)
		for _, lang := range []string{"en", "id"} {
			p, ok := item.Problem("", 1, 1, lang)
			if !ok || p.Question.Diagram == nil {
				t.Fatal("missing model")
			}
			bars := p.Question.Diagram.Params["bars"].([]map[string]any)
			original := p.Solution.Steps[0].Diagram.Params["bars"].([]any)
			unknown, given, other, want := 1, 0, 2, 89.0
			if q.Code == "PL-CUR-G6-223" {
				unknown, given, other, want = 2, 1, 0, 60
			}
			units := func(i int) float64 { return original[i].(map[string]any)["units"].(float64) }
			width := func(i int) float64 { return bars[i]["relativeWidth"].(float64) }
			if units(unknown) != want || bars[unknown]["units"] != nil || math.Abs(width(unknown)/width(given)*units(given)-want) < 0.5 {
				t.Fatalf("%s exposes answer or changed solution: %v", q.Code, bars)
			}
			if math.Abs(width(given)/width(other)-units(given)/units(other)) > 1e-9 {
				t.Fatal("given proportions changed")
			}
		}
		checked[q.Code] = true
	}
	if len(checked) != 2 {
		t.Fatal("missing curated examples")
	}
}
