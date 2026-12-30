package reports

import (
	"context"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
)

type answers struct {
	skill          string
	correct, total int
}

func cardFor(t *testing.T, locale string, practiced ...answers) StudentReportCard {
	t.Helper()
	trn := training.NewService(nil)
	for _, a := range practiced {
		recordOtherModuleAnswers(t, trn, "stu-304", a.skill, a.correct, a.total)
	}
	card, err := NewHandler(trn, nil).BuildStudentReportCard(context.Background(),
		auth.Principal{ID: "stu-304", Role: auth.RoleStudent, Grade: 1}, "stu-304", "ALL", 1, locale)
	if err != nil {
		t.Fatal(err)
	}
	return card
}

func TestOverallCountsAnswersNotSkills(t *testing.T) {
	practiced := []answers{
		{"num-add-within-20", 7, 14},
		{"num-sub-within-20", 7, 14},
		{"num-ordinal-position", 1, 2},
		{"measure-money-coins", 1, 2},
		{"num-place-value-100", 1, 1}, // the average of the skills is 60%
	}
	card := cardFor(t, "en", practiced...)
	if !card.HasOverall || card.AnsweredQuestions != 33 || card.CorrectAnswers != 17 || card.OverallProficiencyPct != 52 {
		t.Fatalf("overall = %v %d/%d %d%%, want 17/33 = 52%%", card.HasOverall, card.CorrectAnswers, card.AnsweredQuestions, card.OverallProficiencyPct)
	}
	withNewSkill := cardFor(t, "en", append(practiced, answers{firstUntouched(card), 0, 1})...)
	if got := withNewSkill.OverallProficiencyPct; got != 50 {
		t.Errorf("one wrong answer in a new skill gives %d%%, want 50%%", got)
	}
}

func firstUntouched(c StudentReportCard) string {
	for _, sk := range c.Skills {
		if sk.AttemptsCount == 0 {
			return sk.Code
		}
	}
	return ""
}

func TestNoOverallBelowTheMinimum(t *testing.T) {
	card := cardFor(t, "en", answers{"num-add-within-20", 7, 14}, answers{"num-place-value-100", 1, 1})
	if card.HasOverall || card.OverallProficiencyPct != 0 {
		t.Errorf("overall = %v %d%%, want none", card.HasOverall, card.OverallProficiencyPct)
	}
	if card.SkillsUntilOverall != 3 || card.AnswersUntilOverall != 15 {
		t.Errorf("still needed = %d skills, %d answers; want 3 and 15", card.SkillsUntilOverall, card.AnswersUntilOverall)
	}
}

func TestEarlyDataIsNoStrengthOrFocusArea(t *testing.T) {
	card := cardFor(t, "id",
		answers{"num-place-value-100", 4, 4},
		answers{"measure-money-coins", 0, 4},
		answers{"num-ordinal-position", 1, 5})
	if len(card.Strengths) != 0 {
		t.Errorf("strengths = %v, want none", skillCodes(card.Strengths))
	}
	if got := skillCodes(card.FocusAreas); len(got) != 1 || got[0] != "num-ordinal-position" {
		t.Errorf("focus areas = %v, want only num-ordinal-position", got)
	}
	raw, err := RenderStudentProgressCSV(card)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(raw), "\n") {
		switch {
		case strings.Contains(line, "measure-money-coins"):
			if !strings.Contains(line, "Data awal,0,4,0") {
				t.Errorf("early data row = %q", line)
			}
		case strings.Contains(line, firstUntouched(card)):
			if !strings.Contains(line, "Belum dilatih,–,0,0") {
				t.Errorf("untouched row = %q", line)
			}
		}
	}
}
