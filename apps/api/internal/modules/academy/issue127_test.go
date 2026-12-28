package academy

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestIssue127Grade3BarGraphLessonsCatalogExamplesAndCuratedParity(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	allLessons := map[string]string{
		"g3-ag-l2": "data-bar-chart-read",
		"g3-ag-l4": "data-bar-chart-horizontal",
		"g3-ag-l5": "data-bar-chart-compare",
		"g3-ag-l6": "data-bar-chart-story",
	}
	newSkills := []string{
		"data-bar-chart-horizontal",
		"data-bar-chart-compare",
		"data-bar-chart-story",
	}
	newSkillSet := make(map[string]bool, len(newSkills))
	for _, skill := range newSkills {
		newSkillSet[skill] = true
	}

	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "issue127-student", 3, locale)
		if err != nil {
			t.Fatal(err)
		}
		foundTopic := false
		foundLessons := map[string]bool{}
		for _, tp := range topics {
			if tp.Code != "g3-angles-graphs" {
				continue
			}
			foundTopic = true
			if tp.TotalScrolls != 6 {
				t.Fatalf("locale %s: g3-angles-graphs totalScrolls=%d want 6", locale, tp.TotalScrolls)
			}
			for _, ls := range tp.Lessons {
				if wantSkill, ok := allLessons[ls.Code]; ok {
					foundLessons[ls.Code] = true
					if ls.SkillCode != wantSkill {
						t.Fatalf("locale %s: lesson %s skill=%q want %q", locale, ls.Code, ls.SkillCode, wantSkill)
					}
					if ls.Title == "" {
						t.Fatalf("locale %s: lesson %s missing title", locale, ls.Code)
					}
				}
			}
		}
		if !foundTopic {
			t.Fatalf("locale %s: g3-angles-graphs topic missing", locale)
		}
		for code := range allLessons {
			if !foundLessons[code] {
				t.Fatalf("locale %s: lesson %s missing from catalog", locale, code)
			}
		}
	}

	webDir := filepath.Join("..", "..", "..", "..", "..", "apps", "web")
	dataDir := filepath.Join(webDir, "src", "routes", "$locale", "academy", "examples", "data")
	for _, locale := range []string{"en", "id"} {
		raw, err := os.ReadFile(filepath.Join(dataDir, locale, "g3.json"))
		if err != nil {
			t.Fatalf("read %s g3 examples: %v", locale, err)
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
			t.Fatalf("parse %s g3 examples: %v", locale, err)
		}
		for code, skill := range allLessons {
			ex, ok := bundle.Examples[code]
			if !ok {
				t.Fatalf("locale %s: missing worked example for %s", locale, code)
			}
			if ex.LessonCode != code || ex.SkillCode != skill || ex.Stem == "" || ex.Answer == "" {
				t.Fatalf("locale %s: invalid worked example for %s: %+v", locale, code, ex)
			}
			if ex.Diagram == nil || ex.Diagram.Type != "bar_chart" {
				t.Fatalf("locale %s: worked example for %s missing bar_chart diagram", locale, code)
			}
		}
	}

	rawPack, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "..", "content", "questions", "g1-g6-curated-pack.json"))
	if err != nil {
		t.Fatalf("read curated pack: %v", err)
	}
	var pack struct {
		Questions []struct {
			Code      string `json:"code"`
			SkillCode string `json:"skillCode"`
			Stem      struct {
				EN string `json:"en"`
				ID string `json:"id"`
			} `json:"stem"`
			Diagram *struct {
				Type   string         `json:"type"`
				Params map[string]any `json:"params"`
			} `json:"diagram"`
		} `json:"questions"`
	}
	if err := json.Unmarshal(rawPack, &pack); err != nil {
		t.Fatalf("parse curated pack: %v", err)
	}
	seenSkills := map[string]int{}
	diagramAssertions := 0
	for _, q := range pack.Questions {
		if q.Stem.EN == "" || q.Stem.ID == "" {
			t.Fatalf("curated question %s has empty bilingual stem", q.Code)
		}
		seenSkills[q.SkillCode]++
		if !newSkillSet[q.SkillCode] {
			continue
		}
		diagramAssertions++
		if q.Diagram == nil || q.Diagram.Type != "bar_chart" {
			t.Fatalf("curated question %s (%s) missing bar_chart diagram", q.Code, q.SkillCode)
		}
		if q.Diagram.Params["tickStep"] == nil || q.Diagram.Params["orientation"] == nil {
			t.Fatalf("curated question %s (%s) missing scaled axis params", q.Code, q.SkillCode)
		}
	}
	if diagramAssertions != 15 {
		t.Fatalf("asserted diagrams on %d curated questions, want 15", diagramAssertions)
	}
	for _, skill := range newSkills {
		if seenSkills[skill] < 5 {
			t.Fatalf("curated pack has %d questions for %s, want at least 5", seenSkills[skill], skill)
		}
	}
}
