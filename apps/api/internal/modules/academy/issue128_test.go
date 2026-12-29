package academy

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestIssue128Grade4TablesAndLineGraphLessonsCatalogAndExamples(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	lessons := map[string]struct {
		skill       string
		diagramType string
	}{
		"g4-dh-l5": {skill: "data-table-read", diagramType: "data_table"},
		"g4-dh-l6": {skill: "data-table-line-match", diagramType: "line_graph"},
		"g4-dh-l7": {skill: "data-line-graph-change", diagramType: "line_graph"},
		"g4-dh-l8": {skill: "data-line-graph-largest-rise", diagramType: "line_graph"},
	}

	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "issue128-student", 4, locale)
		if err != nil {
			t.Fatal(err)
		}
		foundTopic := false
		foundLessons := map[string]bool{}
		for _, tp := range topics {
			if tp.Code != "g4-data-hots" {
				continue
			}
			foundTopic = true
			if tp.TotalScrolls != 8 {
				t.Fatalf("locale %s: g4-data-hots totalScrolls=%d want 8", locale, tp.TotalScrolls)
			}
			for _, ls := range tp.Lessons {
				if want, ok := lessons[ls.Code]; ok {
					foundLessons[ls.Code] = true
					if ls.SkillCode != want.skill {
						t.Fatalf("locale %s: lesson %s skill=%q want %q", locale, ls.Code, ls.SkillCode, want.skill)
					}
					if ls.Title == "" {
						t.Fatalf("locale %s: lesson %s missing title", locale, ls.Code)
					}
				}
			}
		}
		if !foundTopic {
			t.Fatalf("locale %s: g4-data-hots topic missing", locale)
		}
		for code := range lessons {
			if !foundLessons[code] {
				t.Fatalf("locale %s: lesson %s missing from catalog", locale, code)
			}
		}
	}

	webDir := filepath.Join("..", "..", "..", "..", "..", "apps", "web")
	dataDir := filepath.Join(webDir, "src", "routes", "$locale", "academy", "examples", "data")
	for _, locale := range []string{"en", "id"} {
		raw, err := os.ReadFile(filepath.Join(dataDir, locale, "g4.json"))
		if err != nil {
			t.Fatalf("read %s g4 examples: %v", locale, err)
		}
		var bundle struct {
			Examples map[string]struct {
				LessonCode string `json:"lessonCode"`
				SkillCode  string `json:"skillCode"`
				Stem       string `json:"stem"`
				Answer     string `json:"answer"`
				Diagram    *struct {
					Type string `json:"type"`
				} `json:"diagram"`
			} `json:"examples"`
		}
		if err := json.Unmarshal(raw, &bundle); err != nil {
			t.Fatalf("parse %s g4 examples: %v", locale, err)
		}
		for code, want := range lessons {
			ex, ok := bundle.Examples[code]
			if !ok {
				t.Fatalf("locale %s: missing worked example for %s", locale, code)
			}
			if ex.LessonCode != code || ex.SkillCode != want.skill || ex.Stem == "" || ex.Answer == "" {
				t.Fatalf("locale %s: invalid worked example for %s: %+v", locale, code, ex)
			}
			if ex.Diagram == nil || ex.Diagram.Type != want.diagramType {
				t.Fatalf("locale %s: worked example for %s diagram=%+v want %q", locale, code, ex.Diagram, want.diagramType)
			}
		}
	}
}
