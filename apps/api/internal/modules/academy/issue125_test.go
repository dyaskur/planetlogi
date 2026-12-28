package academy

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestIssue125PictureGraphLessonsCatalogExamplesAndCuratedParity(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	newLessons := map[string]string{
		"g1-tg-l4": "data-pictograph-compare",
		"g1-tg-l5": "data-pictograph-most-least",
		"g1-tg-l6": "data-pictograph-story",
		"g1-tg-l7": "data-pictograph-tally",
	}
	newSkills := []string{
		"data-pictograph-read",
		"data-pictograph-compare",
		"data-pictograph-most-least",
		"data-pictograph-story",
		"data-pictograph-tally",
	}

	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "issue125-student", 1, locale)
		if err != nil {
			t.Fatal(err)
		}
		foundTopic := false
		foundLessons := map[string]bool{}
		for _, tp := range topics {
			if tp.Code != "g1-time-graphs" {
				continue
			}
			foundTopic = true
			if tp.TotalScrolls != 7 {
				t.Fatalf("locale %s: g1-time-graphs totalScrolls=%d want 7", locale, tp.TotalScrolls)
			}
			for _, ls := range tp.Lessons {
				if wantSkill, ok := newLessons[ls.Code]; ok {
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
			t.Fatalf("locale %s: g1-time-graphs topic missing", locale)
		}
		for code := range newLessons {
			if !foundLessons[code] {
				t.Fatalf("locale %s: lesson %s missing from catalog", locale, code)
			}
		}
	}

	webDir := filepath.Join("..", "..", "..", "..", "..", "apps", "web")
	dataDir := filepath.Join(webDir, "src", "routes", "$locale", "academy", "examples", "data")
	for _, locale := range []string{"en", "id"} {
		raw, err := os.ReadFile(filepath.Join(dataDir, locale, "g1.json"))
		if err != nil {
			t.Fatalf("read %s g1 examples: %v", locale, err)
		}
		var bundle struct {
			Examples map[string]struct {
				LessonCode string `json:"lessonCode"`
				SkillCode  string `json:"skillCode"`
				Stem       string `json:"stem"`
				Answer     string `json:"answer"`
			} `json:"examples"`
		}
		if err := json.Unmarshal(raw, &bundle); err != nil {
			t.Fatalf("parse %s g1 examples: %v", locale, err)
		}
		for code, skill := range newLessons {
			ex, ok := bundle.Examples[code]
			if !ok {
				t.Fatalf("locale %s: missing worked example for %s", locale, code)
			}
			if ex.LessonCode != code || ex.SkillCode != skill || ex.Stem == "" || ex.Answer == "" {
				t.Fatalf("locale %s: invalid worked example for %s: %+v", locale, code, ex)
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
	}
	for _, skill := range newSkills {
		if seenSkills[skill] == 0 {
			t.Fatalf("curated pack missing coverage for %s", skill)
		}
	}
}
