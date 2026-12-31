package reports

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"slices"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
)

// recordOtherModuleAnswers stores answers the way Daily Orbit and Space Academy do,
// without a Galaxy Training session.
func recordOtherModuleAnswers(t *testing.T, trn *training.Service, studentID, skillCode string, correct, total int) {
	t.Helper()
	for i := range total {
		if err := trn.RecordSkillAttempt(context.Background(), studentID, fmt.Sprintf("%s:%d", skillCode, i), skillCode, i < correct); err != nil {
			t.Fatal(err)
		}
	}
}

func skillCodes(skills []training.SkillView) []string {
	codes := make([]string, len(skills))
	for i, sk := range skills {
		codes[i] = sk.Code
	}
	return codes
}

func lessonSkillCodes(lessons []RecommendedLesson) []string {
	codes := make([]string, len(lessons))
	for i, l := range lessons {
		codes[i] = l.SkillCode
	}
	return codes
}

func TestHighScoresKeepPracticedSkillsOutOfUnplayed(t *testing.T) {
	trn := training.NewService(nil)
	h := NewHandler(trn, nil)
	recordOtherModuleAnswers(t, trn, "stu-203", "num-add-within-20", 12, 14)
	recordSkillAttempts(t, trn, "stu-203", "num-sub-within-20", 0, 10) // a real 0 of 10
	recordSkillAttempts(t, trn, "stu-203", "num-place-value-100", 3, 3)

	hs, err := h.BuildHighScores("stu-203", "ALL", 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	practiced := skillCodes(hs.Practiced)
	slices.Sort(practiced)
	if want := []string{"num-add-within-20", "num-place-value-100"}; !slices.Equal(practiced, want) {
		t.Errorf("practiced = %v, want %v", practiced, want)
	}
	if got := skillCodes(hs.Tier1To3); !slices.Equal(got, []string{"num-sub-within-20"}) {
		t.Errorf("0-3 group = %v, want the finished session with 0 right", got)
	}
	if len(hs.Unplayed) == 0 {
		t.Error("expected the untouched skills to stay listed")
	}
	for _, sk := range hs.Unplayed {
		if sk.AttemptsCount > 0 {
			t.Errorf("%s has %d answers but is listed as not done", sk.Code, sk.AttemptsCount)
		}
	}
}

func TestReportCardAdvisesWeakSkillsFirstThenCurriculumOrder(t *testing.T) {
	trn := training.NewService(nil)
	h := NewHandler(trn, nil)
	h.SetAcademyService(academy.NewService(nil))
	recordOtherModuleAnswers(t, trn, "stu-203", "num-add-within-20", 12, 14)
	recordOtherModuleAnswers(t, trn, "stu-203", "num-ordinal-position", 2, 5)
	recordOtherModuleAnswers(t, trn, "stu-203", "measure-money-coins", 0, 5)

	card, err := h.BuildStudentReportCard(context.Background(), auth.Principal{ID: "stu-203", Role: auth.RoleStudent, Grade: 1}, "stu-203", "ALL", 1, "id")
	if err != nil {
		t.Fatal(err)
	}
	weak := []string{"measure-money-coins", "num-ordinal-position"}
	want := slices.Clone(weak)
	for _, sk := range card.Skills {
		if len(want) == 5 {
			break
		}
		if sk.AttemptsCount == 0 && academy.LessonCodeForSkill(sk.Code) != "" {
			want = append(want, sk.Code)
		}
	}
	if got := lessonSkillCodes(card.RecommendedLessons); !slices.Equal(got, want) {
		t.Errorf("recommended lessons = %v, want %v", got, want)
	}
	if got := skillCodes(card.FocusAreas); !slices.Equal(got, weak) {
		t.Errorf("focus areas = %v, want %v", got, weak)
	}
}

func TestSortByAdvice(t *testing.T) {
	skill := func(code string, tier training.ProficiencyTier, pct, attempts int) training.SkillView {
		return training.SkillView{Code: code, ProficiencyTier: tier, ProficiencyPct: pct, AttemptsCount: attempts}
	}
	skills := []training.SkillView{
		skill("z-untouched", training.TierIncomplete, 0, 0),
		skill("one-wrong-answer", training.TierIncomplete, 0, 1),
		skill("a-untouched", training.TierIncomplete, 0, 0),
		skill("competent", training.TierCompetent, 65, 12),
		skill("early-60", training.TierIncomplete, 60, 5),
		skill("early-50", training.TierIncomplete, 50, 4),
		skill("early-0", training.TierIncomplete, 0, 2),
		skill("beginning-55", training.TierBeginning, 55, 20),
		skill("beginning-20", training.TierBeginning, 20, 10),
	}
	sortByAdvice(skills)
	want := []string{"beginning-20", "beginning-55", "early-0", "early-50", "competent", "z-untouched", "one-wrong-answer", "a-untouched", "early-60"}
	if got := skillCodes(skills); !slices.Equal(got, want) {
		t.Errorf("order = %v, want %v", got, want)
	}
}

func TestStudentCSVShowsDashWithoutFinishedSession(t *testing.T) {
	trn := training.NewService(nil)
	h := NewHandler(trn, nil)
	recordOtherModuleAnswers(t, trn, "stu-203", "num-add-within-20", 12, 14)
	recordSkillAttempts(t, trn, "stu-203", "num-sub-within-20", 0, 10)

	card, err := h.BuildStudentReportCard(context.Background(), auth.Principal{ID: "stu-203", Role: auth.RoleStudent, Grade: 1}, "stu-203", "ALL", 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := RenderStudentProgressCSV(card)
	if err != nil {
		t.Fatal(err)
	}
	rows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(raw, []byte(utf8BOM)))).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	code, score, stars := slices.Index(rows[0], "Skill Code"), slices.Index(rows[0], "Best Score (/10)"), slices.Index(rows[0], "Best Stars")
	want := map[string][2]string{"num-add-within-20": {"–", "–"}, "num-sub-within-20": {"0", "0"}}
	for _, row := range rows[1:] {
		if w, ok := want[row[code]]; ok {
			if got := [2]string{row[score], row[stars]}; got != w {
				t.Errorf("%s best score and stars = %v, want %v", row[code], got, w)
			}
			delete(want, row[code])
		}
	}
	if len(want) > 0 {
		t.Errorf("skills missing from the CSV: %v", want)
	}
}
