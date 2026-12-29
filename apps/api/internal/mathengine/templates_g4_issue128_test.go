package mathengine

import (
	"fmt"
	"strings"
	"testing"
)

func TestIssue128Grade4TablesAndLineGraphs(t *testing.T) {
	templates := []struct {
		code        string
		skill       string
		diagramType string
		isMCQ       bool
	}{
		{code: "g4_table_read", skill: "data-table-read", diagramType: "data_table", isMCQ: false},
		{code: "g4_table_line_match", skill: "data-table-line-match", diagramType: "line_graph", isMCQ: true},
		{code: "g4_line_graph_change", skill: "data-line-graph-change", diagramType: "line_graph", isMCQ: false},
		{code: "g4_line_graph_largest_rise", skill: "data-line-graph-largest-rise", diagramType: "line_graph", isMCQ: true},
	}

	for _, tc := range templates {
		t.Run(tc.code, func(t *testing.T) {
			for _, locale := range []string{"en", "id"} {
				for seed := int64(1); seed <= 25; seed++ {
					prob, ok := GenerateByCode(tc.code, seed, locale)
					if !ok {
						t.Fatalf("GenerateByCode(%s, %d, %s) failed", tc.code, seed, locale)
					}
					if prob.Question.Grade != 4 || prob.Question.SkillCode != tc.skill {
						t.Fatalf("seed %d %s: got grade=%d skill=%q", seed, locale, prob.Question.Grade, prob.Question.SkillCode)
					}
					if prob.Question.Diagram == nil || prob.Question.Diagram.Type != tc.diagramType {
						t.Fatalf("seed %d %s: expected diagram type %q, got %+v", seed, locale, tc.diagramType, prob.Question.Diagram)
					}
					if prob.Question.Stem == "" || len(prob.Question.Hints) == 0 || len(prob.Solution.Steps) == 0 {
						t.Fatalf("seed %d %s: missing stem/hints/solution steps", seed, locale)
					}
					if !Grade(prob, prob.Solution.CorrectAnswers).IsCorrect {
						t.Fatalf("seed %d %s: generated answer %+v failed self-grading", seed, locale, prob.Solution.CorrectAnswers)
					}
					if tc.diagramType == "line_graph" {
						if showVal, exists := prob.Question.Diagram.Params["showValues"]; exists && showVal == true {
							t.Fatalf("seed %d %s: pre-answer line_graph must not set showValues=true", seed, locale)
						}
						if prob.Question.Diagram.Params["tickStep"] == nil || prob.Question.Diagram.Params["points"] == nil {
							t.Fatalf("seed %d %s: line_graph missing tickStep or points", seed, locale)
						}
					}
					if tc.isMCQ {
						if len(prob.Question.Options) != 4 {
							t.Fatalf("seed %d %s: expected 4 options, got %d", seed, locale, len(prob.Question.Options))
						}
						seenLabels := map[string]bool{}
						ansKey := prob.Solution.CorrectAnswers["choice"]
						foundWrong := false
						for _, opt := range prob.Question.Options {
							if seenLabels[opt.Label] {
								t.Fatalf("seed %d %s: duplicate option label %q", seed, locale, opt.Label)
							}
							seenLabels[opt.Label] = true
							if opt.Key != ansKey {
								if Grade(prob, map[string]string{"choice": opt.Key}).IsCorrect {
									t.Fatalf("seed %d %s: wrong option %s graded as correct", seed, locale, opt.Key)
								}
								foundWrong = true
							}
						}
						if !foundWrong {
							t.Fatalf("seed %d %s: no wrong distractor option found", seed, locale)
						}
					} else {
						ans := prob.Solution.CorrectAnswers["answer"]
						wrong := fmt.Sprintf("%s9", ans)
						if Grade(prob, map[string]string{"answer": wrong}).IsCorrect {
							t.Fatalf("seed %d %s: wrong answer %q graded as correct for %q", seed, locale, wrong, ans)
						}
					}

					// Determinism check
					again, ok := GenerateByCode(tc.code, seed, locale)
					if !ok || again.Question.Stem != prob.Question.Stem || again.Solution.CorrectAnswers["answer"] != prob.Solution.CorrectAnswers["answer"] {
						t.Fatalf("seed %d %s: non-deterministic generation", seed, locale)
					}
				}
			}
		})
	}
}

func TestIssue128LargestRiseUniqueAndIncludes8_12_10_16(t *testing.T) {
	foundCanonical := false
	for seed := int64(1); seed <= 200; seed++ {
		prob, ok := GenerateByCode("g4_line_graph_largest_rise", seed, "en")
		if !ok {
			t.Fatalf("seed %d failed", seed)
		}
		rawPts, ok := prob.Question.Diagram.Params["points"].([]map[string]any)
		if !ok || len(rawPts) != 4 {
			t.Fatalf("seed %d: expected 4 points, got %+v", seed, prob.Question.Diagram.Params["points"])
		}
		vals := make([]int, 4)
		for i, p := range rawPts {
			v, ok := p["value"].(int)
			if !ok {
				t.Fatalf("seed %d: point %d value not int: %+v", seed, i, p["value"])
			}
			vals[i] = v
		}
		// Compute rises and assert strictly unique positive maximum.
		bestIdx := -1
		bestRise := -1
		ties := 0
		for i := 0; i < 3; i++ {
			rise := vals[i+1] - vals[i]
			if rise > bestRise {
				bestRise = rise
				bestIdx = i
				ties = 1
			} else if rise == bestRise {
				ties++
			}
		}
		if bestRise <= 0 || ties != 1 {
			t.Fatalf("seed %d (%v): expected unique positive largest rise, got bestRise=%d ties=%d", seed, vals, bestRise, ties)
		}
		wantLabel := fmt.Sprintf("Point %d to Point %d", bestIdx+1, bestIdx+2)
		ansKey := prob.Solution.CorrectAnswers["choice"]
		gotLabel := ""
		for _, opt := range prob.Question.Options {
			if opt.Key == ansKey {
				gotLabel = opt.Label
				break
			}
		}
		if gotLabel != wantLabel {
			t.Fatalf("seed %d (%v): got %q want %q", seed, vals, gotLabel, wantLabel)
		}
		if vals[0] == 8 && vals[1] == 12 && vals[2] == 10 && vals[3] == 16 {
			foundCanonical = true
			if bestRise != 6 || !strings.Contains(gotLabel, "Point 3 to Point 4") {
				t.Fatalf("canonical 8,12,10,16 case wrong: bestRise=%d gotLabel=%q", bestRise, gotLabel)
			}
		}
	}
	if !foundCanonical {
		t.Fatalf("did not encounter canonical 8, 12, 10, 16 dataset in first 200 seeds")
	}
}
