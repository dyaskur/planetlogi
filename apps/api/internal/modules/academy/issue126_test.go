package academy

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestIssue126ScaledPictographLessonsCatalogExamplesAndCuratedParity(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	allLessons := map[string]string{
		"g2-mg-l1": "data-pictograph-scaled",
		"g2-mg-l5": "data-pictograph-scaled-key",
		"g2-mg-l6": "data-pictograph-scaled-compare",
		"g2-mg-l7": "data-pictograph-scaled-missing",
	}
	newSkills := []string{
		"data-pictograph-scaled",
		"data-pictograph-scaled-key",
		"data-pictograph-scaled-compare",
		"data-pictograph-scaled-missing",
	}

	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "issue126-student", 2, locale)
		if err != nil {
			t.Fatal(err)
		}
		foundTopic := false
		foundLessons := map[string]bool{}
		for _, tp := range topics {
			if tp.Code != "g2-money-graphs" {
				continue
			}
			foundTopic = true
			if tp.TotalScrolls != 7 {
				t.Fatalf("locale %s: g2-money-graphs totalScrolls=%d want 7", locale, tp.TotalScrolls)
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
			t.Fatalf("locale %s: g2-money-graphs topic missing", locale)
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
		raw, err := os.ReadFile(filepath.Join(dataDir, locale, "g2.json"))
		if err != nil {
			t.Fatalf("read %s g2 examples: %v", locale, err)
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
			t.Fatalf("parse %s g2 examples: %v", locale, err)
		}
		for code, skill := range allLessons {
			ex, ok := bundle.Examples[code]
			if !ok {
				t.Fatalf("locale %s: missing worked example for %s", locale, code)
			}
			if ex.LessonCode != code || ex.SkillCode != skill || ex.Stem == "" || ex.Answer == "" {
				t.Fatalf("locale %s: invalid worked example for %s: %+v", locale, code, ex)
			}
			if ex.Diagram == nil || ex.Diagram.Type != "pictograph" {
				t.Fatalf("locale %s: worked example for %s missing pictograph diagram", locale, code)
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
	for _, q := range pack.Questions {
		if q.Stem.EN == "" || q.Stem.ID == "" {
			t.Fatalf("curated question %s has empty bilingual stem", q.Code)
		}
		seenSkills[q.SkillCode]++
		if _, ok := allLessons[q.SkillCode]; !ok {
			continue
		}
		if q.Diagram == nil || q.Diagram.Type != "pictograph" {
			t.Fatalf("curated question %s (%s) missing pictograph diagram", q.Code, q.SkillCode)
		}
	}
	for _, skill := range newSkills {
		if seenSkills[skill] == 0 {
			t.Fatalf("curated pack missing coverage for %s", skill)
		}
	}
}
