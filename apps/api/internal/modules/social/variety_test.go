package social

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func TestDuelsOfOneStudentUseDifferentSkills(t *testing.T) {
	// The duel IDs are random. With 12 duels, one run in fifty fell short by chance.
	const duels = 24
	for grade := 1; grade <= 6; grade++ {
		svc := NewService(nil)
		now := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
		svc.SetClockForTest(func() time.Time { return now })
		studentID := fmt.Sprintf("duel-variety-%d", grade)
		seen := map[string]bool{}
		var last []string
		for n := 0; n < duels; n++ {
			now = now.AddDate(0, 0, 1)
			duel, _, err := svc.StartDuel(context.Background(), studentID, grade, "UTC", "en", "RANDOM", "")
			if err != nil {
				t.Fatal(err)
			}
			if len(duel.Questions) != DuelQuestionCount {
				t.Fatalf("grade %d: %d questions", grade, len(duel.Questions))
			}
			var codes []string
			for i, q := range duel.Questions {
				if q.TemplateCode != svc.duels[duel.ID].templates[i] {
					t.Fatalf("grade %d: question %d is graded as %s but shown as %s", grade, i, svc.duels[duel.ID].templates[i], q.TemplateCode)
				}
				if slices.Contains(last, q.TemplateCode) || slices.Contains(codes, q.TemplateCode) {
					t.Fatalf("grade %d duel %d repeats %s", grade, n, q.TemplateCode)
				}
				codes = append(codes, q.TemplateCode)
				seen[q.TemplateCode] = true
			}
			last = codes
		}
		if want := len(mathengine.TemplatesForGrade(grade)); len(seen) < want*9/10 {
			t.Errorf("grade %d: %d duels used %d of %d question types", grade, duels, len(seen), want)
		}
	}
}
