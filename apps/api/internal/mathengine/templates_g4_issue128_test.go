package mathengine

import (
	"fmt"
	"reflect"
	"regexp"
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

					// Independent mathematical verification from diagram params (not just self-grading).
					verifyIssue128Answer(t, tc.code, locale, seed, prob)

					// Determinism check (compare full CorrectAnswers map, including MCQ "choice").
					again, ok := GenerateByCode(tc.code, seed, locale)
					if !ok || again.Question.Stem != prob.Question.Stem || !reflect.DeepEqual(again.Solution.CorrectAnswers, prob.Solution.CorrectAnswers) {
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

var issue128PointPairRe = regexp.MustCompile(`\b(P[1-4])\b.*?\b(P[1-4])\b`)

func verifyIssue128Answer(t *testing.T, code, locale string, seed int64, prob GeneratedProblem) {
	t.Helper()
	switch code {
	case "g4_table_read":
		if strings.Contains(prob.Solution.Steps[0].Text, "×") {
			t.Fatalf("seed %d %s: table lookup solution must not use multiplication symbol: %q", seed, locale, prob.Solution.Steps[0].Text)
		}
		cols, ok := prob.Question.Diagram.Params["columns"].([]string)
		if !ok || len(cols) < 2 {
			t.Fatalf("seed %d %s: invalid table columns %+v", seed, locale, prob.Question.Diagram.Params["columns"])
		}
		rows, ok := prob.Question.Diagram.Params["rows"].([][]any)
		if !ok || len(rows) == 0 {
			t.Fatalf("seed %d %s: invalid table rows %+v", seed, locale, prob.Question.Diagram.Params["rows"])
		}
		rowIdx, colIdx := -1, -1
		for r, row := range rows {
			if name, ok := row[0].(string); ok && strings.Contains(prob.Question.Stem, name) {
				rowIdx = r
				break
			}
		}
		for c := 1; c < len(cols); c++ {
			if strings.Contains(prob.Question.Stem, cols[c]) {
				colIdx = c
				break
			}
		}
		if rowIdx < 0 || colIdx < 0 {
			t.Fatalf("seed %d %s: could not locate row/col from stem %q", seed, locale, prob.Question.Stem)
		}
		want := fmt.Sprintf("%v", rows[rowIdx][colIdx])
		if got := prob.Solution.CorrectAnswers["answer"]; got != want {
			t.Fatalf("seed %d %s: g4_table_read answer %q != table cell %q", seed, locale, got, want)
		}

	case "g4_table_line_match":
		pts, ok := prob.Question.Diagram.Params["points"].([]map[string]any)
		if !ok || len(pts) != 4 {
			t.Fatalf("seed %d %s: invalid line_graph points %+v", seed, locale, prob.Question.Diagram.Params["points"])
		}
		parts := make([]string, len(pts))
		for i, p := range pts {
			parts[i] = fmt.Sprintf("%v: %v", p["label"], p["value"])
		}
		wantLabel := strings.Join(parts, ", ")
		ansKey := prob.Solution.CorrectAnswers["choice"]
		gotLabel := ""
		for _, opt := range prob.Question.Options {
			if opt.Key == ansKey {
				gotLabel = opt.Label
				break
			}
		}
		if gotLabel != wantLabel {
			t.Fatalf("seed %d %s: g4_table_line_match selected %q != graph series %q", seed, locale, gotLabel, wantLabel)
		}

	case "g4_line_graph_change":
		pts, ok := prob.Question.Diagram.Params["points"].([]map[string]any)
		if !ok || len(pts) != 4 {
			t.Fatalf("seed %d %s: invalid line_graph points %+v", seed, locale, prob.Question.Diagram.Params["points"])
		}
		byLabel := map[string]int{}
		for _, p := range pts {
			byLabel[fmt.Sprintf("%v", p["label"])] = p["value"].(int)
		}
		m := issue128PointPairRe.FindStringSubmatch(prob.Question.Stem)
		if len(m) != 3 {
			t.Fatalf("seed %d %s: could not parse point pair from stem %q", seed, locale, prob.Question.Stem)
		}
		v1, ok1 := byLabel[m[1]]
		v2, ok2 := byLabel[m[2]]
		if !ok1 || !ok2 {
			t.Fatalf("seed %d %s: stem labels %v not in graph", seed, locale, m[1:])
		}
		diff := v2 - v1
		if diff < 0 {
			diff = -diff
		}
		want := fmt.Sprintf("%d", diff)
		if got := prob.Solution.CorrectAnswers["answer"]; got != want {
			t.Fatalf("seed %d %s: g4_line_graph_change answer %q != |%d-%d|=%q", seed, locale, got, v2, v1, want)
		}

	case "g4_line_graph_largest_rise":
		pts, ok := prob.Question.Diagram.Params["points"].([]map[string]any)
		if !ok || len(pts) != 4 {
			t.Fatalf("seed %d %s: invalid line_graph points %+v", seed, locale, prob.Question.Diagram.Params["points"])
		}
		stepText := prob.Solution.Steps[0].Text
		if locale == "id" {
			if strings.Contains(stepText, "P1") || strings.Contains(stepText, "P2") || strings.Contains(stepText, "P3") || strings.Contains(stepText, "P4") {
				t.Fatalf("seed %d id: solution step uses English P labels instead of T labels: %q", seed, stepText)
			}
			for _, lbl := range []string{"T1", "T2", "T3", "T4"} {
				if !strings.Contains(stepText, lbl) {
					t.Fatalf("seed %d id: solution step missing localized label %s: %q", seed, lbl, stepText)
				}
			}
		}
		vals := make([]int, 4)
		for i, p := range pts {
			vals[i] = p["value"].(int)
		}
		bestIdx, bestRise := 0, vals[1]-vals[0]
		for i := 1; i < 3; i++ {
			if r := vals[i+1] - vals[i]; r > bestRise {
				bestRise = r
				bestIdx = i
			}
		}
		wantLabel := fmt.Sprintf("Point %d to Point %d", bestIdx+1, bestIdx+2)
		if locale == "id" {
			wantLabel = fmt.Sprintf("Titik %d ke Titik %d", bestIdx+1, bestIdx+2)
		}
		ansKey := prob.Solution.CorrectAnswers["choice"]
		gotLabel := ""
		for _, opt := range prob.Question.Options {
			if opt.Key == ansKey {
				gotLabel = opt.Label
				break
			}
		}
		if gotLabel != wantLabel {
			t.Fatalf("seed %d %s: g4_line_graph_largest_rise selected %q != %q", seed, locale, gotLabel, wantLabel)
		}
	}
}
