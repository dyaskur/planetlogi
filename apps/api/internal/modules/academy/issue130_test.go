package academy

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestIssue130LessonsAndWorkedExamples(t *testing.T) {
	lessons := map[string]string{"g6-dp-l1": "data-pie-chart", "g6-dp-l9": "data-pie-remainder", "g6-dp-l10": "data-pie-compare-totals", "g6-dp-l11": "data-pie-table-synthesis"}
	svc := NewService(nil)
	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(context.Background(), "issue130-student", 6, locale)
		if err != nil {
			t.Fatal(err)
		}
		found := map[string]bool{}
		for _, topic := range topics {
			for _, lesson := range topic.Lessons {
				if skill, ok := lessons[lesson.Code]; ok {
					if lesson.SkillCode != skill || lesson.Title == "" {
						t.Fatalf("%s: bad lesson %+v", locale, lesson)
					}
					found[lesson.Code] = true
				}
			}
		}
		for code := range lessons {
			if !found[code] {
				t.Fatalf("%s: missing %s", locale, code)
			}
		}
		path := filepath.Join("..", "..", "..", "..", "..", "apps", "web", "src", "routes", "$locale", "academy", "examples", "data", locale, "g6.json")
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var bundle struct {
			Examples map[string]struct {
				SkillCode, Stem, Answer string
				Diagram                 *struct{ Type string } `json:"diagram"`
			} `json:"examples"`
		}
		if err = json.Unmarshal(raw, &bundle); err != nil {
			t.Fatal(err)
		}
		for code, skill := range lessons {
			e, ok := bundle.Examples[code]
			wantType := "pie_chart"
			if code == "g6-dp-l11" {
				wantType = "pie_with_table"
			}
			if !ok || e.SkillCode != skill || e.Stem == "" || e.Answer == "" || e.Diagram == nil || e.Diagram.Type != wantType {
				t.Fatalf("%s %s missing example: %+v", locale, code, e)
			}
		}
	}
}
