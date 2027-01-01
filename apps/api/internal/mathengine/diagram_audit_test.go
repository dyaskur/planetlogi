package mathengine

import (
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func TestRegistryQuestionDiagrams(t *testing.T) {
	forbidden := regexp.MustCompile(`(?i)"(answer|answers|correct|correctAnswers|isCorrect|solution|workedSolution|winner|answerKey)"\s*:`)
	disclosure := regexp.MustCompile(`(?i)(the (correct )?answer is|jawaban(nya)? (yang benar )?adalah)\s*[:=]?\s*[A-D0-9]`)
	for _, m := range Registry() {
		for _, lang := range []string{"en", "id"} {
			count := 0
			for seed := int64(1); seed <= 20; seed++ {
				p, ok := GenerateByCode(m.Code, seed, lang)
				if !ok {
					t.Fatal(m.Code)
				}
				q := p.Question
				b, err := json.Marshal(q)
				if err != nil || forbidden.Match(b) || disclosure.Match(b) {
					t.Fatalf("%s %s %d unsafe question %s: %v", m.Code, lang, seed, b, err)
				}
				if len(p.Solution.Steps) == 0 {
					t.Fatalf("%s missing steps", m.Code)
				}
				for _, step := range p.Solution.Steps {
					if step.Diagram != nil && (step.Diagram.Type == "" || len(step.Diagram.Params) == 0) {
						t.Fatalf("%s empty solution diagram", m.Code)
					}
				}
				for _, hint := range append(q.Hints, q.StagedHints...) {
					for _, a := range p.Solution.CorrectAnswers {
						if a != "" && strings.TrimSpace(hint) == a {
							t.Fatalf("%s %s %d hint gives answer", m.Code, lang, seed)
						}
					}
				}
				switch m.Code {
				case "g1_count_objects_10", "g1_equal_groups_mul":
					if q.Diagram == nil || q.Diagram.Params["count"] != nil {
						t.Fatalf("%s must not supply a count", m.Code)
					}
					if m.Code == "g1_count_objects_10" {
						objects, ok := q.Diagram.Params["objects"].([]string)
						if !ok || strconv.Itoa(len(objects)) != p.Solution.CorrectAnswers["answer"] {
							t.Fatal("incorrect object collection")
						}
					}
				case "g1_place_value_tens_ones":
					if q.Diagram != nil || p.Solution.Steps[0].Diagram == nil || p.Solution.Steps[0].Diagram.Type != "place_value_blocks" {
						t.Fatal("place values belong only in the solution")
					}
				case "g3_money_add_sub", "g3_two_step_mul_div":
					if q.Diagram == nil || p.Solution.Steps[0].Diagram == nil {
						t.Fatalf("%s missing question or solution model", m.Code)
					}
				}
				if m.Code == "g3_money_add_sub" {
					question := q.Diagram.Params["bars"].([]map[string]any)[2]
					solved := p.Solution.Steps[0].Diagram.Params["bars"].([]map[string]any)[2]
					if question["value"] != "?" || solved["value"] != p.Solution.CorrectAnswers["answer"] {
						t.Fatal("money total must appear only after grading")
					}
				}
				if q.Diagram == nil {
					continue
				}
				count++
				if q.Diagram.Type == "bar_model" {
					for _, bar := range q.Diagram.Params["bars"].([]map[string]any) {
						if bar["value"] == "?" && bar["units"] != nil {
							t.Fatalf("%s hidden bar exposes length", m.Code)
						}
					}
				}
				if q.Diagram.Type == "number_line" && q.Diagram.Params["end"] != "?" {
					t.Fatalf("%s unexpected endpoint: %v", m.Code, q.Diagram)
				}
			}
			if m.Grade == 3 {
				t.Logf("%s %s %s %d", m.SkillCode, m.Code, lang, count)
			}
		}
	}
	t.Logf("templates: %d", len(Registry()))
}
