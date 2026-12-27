package assignments

import (
	"context"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func assignmentsPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
	t.Helper()
	for seed := int64(1); seed <= 500; seed++ {
		v1, ok1 := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
		v2, ok2 := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
		if !ok1 || !ok2 {
			t.Fatalf("%s: missing generator versions", code)
		}
		a1 := v1.Solution.CorrectAnswers["answer"]
		a2 := v2.Solution.CorrectAnswers["answer"]
		if a1 != a2 {
			return seed, map[string]string{"answer": a1}, map[string]string{"answer": a2}
		}
	}
	t.Fatalf("%s: no seed with distinct v1/v2 answers", code)
	return 0, nil, nil
}

func TestAssignmentsLegacyAndCurrentPlaceValueVersions(t *testing.T) {
	code := "g3_place_value_10000"
	seed, v1, v2 := assignmentsPlaceValueSeed(t, code)
	ctx := context.Background()

	legacy := NewService(nil)
	legacy.records["asgn-legacy-place"] = &assignmentRecord{
		id:             "asgn-legacy-place",
		studentID:      "legacy-student",
		title:          "Legacy place value",
		assignedByRole: AssignedByParent,
		assignedByName: "Parent",
		academicYear:   2026,
		dueDate:        "2030-01-01",
		rewardAC:       5,
		items: []itemSpec{{
			templateCode:     code,
			generatorVersion: 0,
			seed:             seed,
		}},
		submitted:   map[int]map[string]string{},
		submittedAt: map[int]int64{},
		correct:     map[int]bool{},
	}
	detail, err := legacy.GetDetail(ctx, "legacy-student", "asgn-legacy-place", "en")
	if err != nil {
		t.Fatalf("GetDetail legacy: %v", err)
	}
	v1Prob, _ := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
	if detail.Questions[0].Question.Stem != v1Prob.Question.Stem {
		t.Fatalf("legacy assignment rendered %q, want v1 stem %q", detail.Questions[0].Question.Stem, v1Prob.Question.Stem)
	}
	res, _, err := legacy.SubmitQuestion(ctx, "legacy-student", "asgn-legacy-place", 1, v1, "en")
	if err != nil {
		t.Fatalf("SubmitQuestion legacy: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("legacy assignment did not accept v1 answer %v", v1)
	}

	legacyWrong := NewService(nil)
	legacyWrong.records["asgn-legacy-wrong"] = &assignmentRecord{
		id:             "asgn-legacy-wrong",
		studentID:      "legacy-student-2",
		title:          "Legacy place value",
		assignedByRole: AssignedByParent,
		assignedByName: "Parent",
		academicYear:   2026,
		dueDate:        "2030-01-01",
		rewardAC:       5,
		items: []itemSpec{{
			templateCode:     code,
			generatorVersion: 0,
			seed:             seed,
		}},
		submitted:   map[int]map[string]string{},
		submittedAt: map[int]int64{},
		correct:     map[int]bool{},
	}
	if res, _, err := legacyWrong.SubmitQuestion(ctx, "legacy-student-2", "asgn-legacy-wrong", 1, v2, "en"); err != nil {
		t.Fatalf("SubmitQuestion legacy wrong: %v", err)
	} else if res.IsCorrect {
		t.Fatalf("legacy assignment accepted v2 answer %v", v2)
	}

	svc := NewService(nil)
	svc.LinkParentChild("par-1", "stu-1")
	created, err := svc.CreateParentCustomAssignment(ctx, "par-1", "Parent", "stu-1", "Place value drill", "2030-01-01", []string{code}, "req-place-value")
	if err != nil {
		t.Fatalf("CreateParentCustomAssignment: %v", err)
	}
	rec := svc.records[created.ID]
	if rec == nil || len(rec.items) != 1 {
		t.Fatalf("created assignment missing item: %+v", rec)
	}
	if got := rec.items[0].generatorVersion; got != 2 {
		t.Fatalf("new assignment generatorVersion = %d, want 2", got)
	}
	newSeed := rec.items[0].seed
	v2Prob, _ := mathengine.GenerateByCodeVersion(code, 2, newSeed, "en")
	res, _, err = svc.SubmitQuestion(ctx, "stu-1", created.ID, 1, v2Prob.Solution.CorrectAnswers, "en")
	if err != nil {
		t.Fatalf("SubmitQuestion current: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("new assignment did not accept v2 answer %v", v2Prob.Solution.CorrectAnswers)
	}
}
