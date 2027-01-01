package practicebank

import (
	"encoding/json"
	"math"
	"os"
	"strconv"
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
	// Each hidden row must be schematic even when it represents an
	// intermediate value rather than the final answer.
	cases := map[string]struct {
		anchor       int
		hidden       map[int]float64
		proportional []int
	}{
		"PL-CUR-G2-065": {0, map[int]float64{1: 42}, nil},
		"PL-CUR-G2-070": {2, map[int]float64{0: 24, 1: 16}, nil},
		"PL-CUR-G2-073": {0, nil, []int{1, 2}},
		"PL-CUR-G2-076": {2, nil, []int{0, 1}},
		"PL-CUR-G6-026": {2, map[int]float64{0: 24, 1: 36}, nil},
		"PL-CUR-G6-029": {3, map[int]float64{0: 50, 1: 74, 2: 100}, nil},
		"PL-CUR-G6-078": {1, nil, []int{0, 2}},
		"PL-CUR-G6-223": {1, nil, []int{0, 2}},
		"PL-CUR-G6-228": {1, nil, []int{0, 2}},
		"PL-CUR-G5-151": {0, nil, []int{1, 2}},
		"PL-CUR-G4-127": {0, nil, []int{1, 2, 3}},
	}
	// Ratios are supplied by the question. The total should have no numeric
	// length in the payload, even though students can derive it from the givens.
	ratios := map[string]float64{"PL-CUR-G6-078": 2.0 / 5, "PL-CUR-G6-223": 2.0 / 5, "PL-CUR-G6-228": 3.0 / 7}
	for _, q := range pack.Questions {
		if d := q.Diagram; d != nil && d.Type == "bar_model" {
			answer, _ := q.Answer.(string)
			target, _ := strconv.ParseFloat(answer, 64)
			item := Item{Code: q.Code}
			item.Media.Diagram = d
			item.Rule.Answer = answer
			bars := item.questionDiagram().Params["bars"].([]map[string]any)
			var parts, total float64
			var shares int
			for _, bar := range bars {
				if bar["remainingShare"] == true {
					if bar["units"] != nil || bar["relativeWidth"] != nil || bar["value"] != "?" {
						t.Fatalf("%s exposed remaining width", q.Code)
					}
					shares++
					continue
				}
				w, _ := bar["relativeWidth"].(float64)
				if bar["whole"] == true {
					w = 1
				}
				if bar["label"] == "Total" && (bar["value"] != "?" || bar["whole"] == true) {
					total = w
				} else {
					parts += w
				}
			}
			if total > 0 && ((shares == 0 && math.Abs(parts-total) > 1e-9) || (shares > 0 && parts >= total)) {
				t.Fatalf("%s inconsistent partition: %v", q.Code, bars)
			}
			for i, row := range d.Params["bars"].([]any) {
				b := row.(map[string]any)
				if bars[i]["whole"] == true && b["value"] == "?" {
					if bars[i]["units"] != nil || bars[i]["relativeWidth"] != nil || bars[i]["value"] != "?" {
						t.Fatalf("%s exposed numeric total: %v", q.Code, bars[i])
					}
					continue
				}
				if bars[i]["remainingShare"] == true || b["value"] != "?" || b["units"] != target {
					continue
				}
				for j, ref := range d.Params["bars"].([]any) {
					given := ref.(map[string]any)
					// Only a printed numeric amount provides a known scale.
					label, _ := given["value"].(string)
					amount, err := strconv.ParseFloat(label, 64)
					if err != nil || amount != given["units"] {
						continue
					}
					inferred := bars[i]["relativeWidth"].(float64) / bars[j]["relativeWidth"].(float64) * given["units"].(float64)
					if math.Abs(inferred-target) < 0.05*target {
						t.Errorf("%s hidden bar %d recoverable from row %d", q.Code, i, j)
					}
				}
			}
		}
		tc, ok := cases[q.Code]
		if !ok {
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
			if ratio, ok := ratios[q.Code]; ok {
				if bars[2]["whole"] != true || bars[2]["value"] != "?" || math.Abs(bars[0]["relativeWidth"].(float64)-ratio) > 1e-9 || math.Abs(bars[1]["relativeWidth"].(float64)-(1-ratio)) > 1e-9 {
					t.Errorf("%s %s incorrect hidden total or part proportions: %v", q.Code, lang, bars)
				}
			}
			original := p.Solution.Steps[0].Diagram.Params["bars"].([]any)
			units := func(i int) float64 { return original[i].(map[string]any)["units"].(float64) }
			var used float64
			var shares int
			for _, b := range bars {
				if b["remainingShare"] == true {
					shares++
				}
				if w, ok := b["relativeWidth"].(float64); ok {
					used += w
				}
			}
			width := func(i int) float64 {
				if bars[i]["whole"] == true {
					return 1
				}
				if bars[i]["remainingShare"] == true {
					return (1 - used) / float64(shares)
				}
				return bars[i]["relativeWidth"].(float64)
			}
			fromScale := func(i int) float64 { return width(i) / width(tc.anchor) * units(tc.anchor) }
			for i, want := range tc.hidden {
				if units(i) != want || bars[i]["units"] != nil || math.Abs(fromScale(i)-want) < 0.5 {
					t.Errorf("%s %s row %d exposes quantity or changed solution: %v", q.Code, lang, i, bars)
				}
			}
			for _, i := range tc.proportional {
				if math.Abs(fromScale(i)-units(i)) > 1e-9 {
					t.Errorf("%s given proportions changed", q.Code)
				}
			}
			if q.Code == "PL-CUR-G6-029" && width(2) != 2*width(0) {
				t.Error("class 6C must be twice class 6B")
			}
		}
		delete(cases, q.Code)
	}
	if len(cases) != 0 {
		t.Fatalf("missing curated examples: %v", cases)
	}
}
