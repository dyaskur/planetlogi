package supernova

import (
	"fmt"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func TestSuperWarpSprintsVary(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		svc := NewService(nil)
		seen, sprints := map[string]bool{}, map[string]bool{}
		for n := 0; n < 20; n++ {
			start, err := svc.StartSuperWarp(t.Context(), "warp-variety", "UTC", "en", grade, true)
			if err != nil {
				t.Fatal(err)
			}
			if len(start.Questions) != 15 {
				t.Fatalf("grade %d: %d questions", grade, len(start.Questions))
			}
			skills := map[string]bool{}
			for _, q := range start.Questions {
				if skills[q.Question.SkillCode] {
					t.Fatalf("grade %d: skill %s comes twice in one sprint", grade, q.Question.SkillCode)
				}
				skills[q.Question.SkillCode] = true
				seen[q.Question.TemplateCode] = true
			}
			sprints[fmt.Sprint(skills)] = true
		}
		if len(sprints) < 15 {
			t.Errorf("grade %d: 20 sprints used only %d different sets", grade, len(sprints))
		}
		if want := len(mathengine.TemplatesForGrade(grade)); len(seen) < want*9/10 {
			t.Errorf("grade %d: 20 sprints used %d of %d question types", grade, len(seen), want)
		}
	}
}
