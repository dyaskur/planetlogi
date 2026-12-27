package training

import (
	"context"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func trainingPlaceValueSeed(t *testing.T, code string) (int64, map[string]string, map[string]string) {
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

func TestTrainingLegacyAndCurrentPlaceValueVersionsGradeCorrectly(t *testing.T) {
	code := "g3_place_value_10000"
	seed, v1, v2 := trainingPlaceValueSeed(t, code)

	legacy := NewService(nil)
	legacy.sessions["legacy-sess"] = &activePractice{
		sessionID:        "legacy-sess",
		studentID:        "legacy-student",
		skillCode:        "num-place-value-10000",
		templateCode:     code,
		generatorVersion: 0,
		seeds:            []int64{seed},
		answered:         map[int]bool{},
	}
	res, _, err := legacy.SubmitPracticeAnswer(context.Background(), "legacy-student", "legacy-sess", 1, "en", v1)
	if err != nil {
		t.Fatalf("SubmitPracticeAnswer legacy: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("legacy version 0 did not accept original v1 answer %v", v1)
	}

	legacyWrong := NewService(nil)
	legacyWrong.sessions["legacy-wrong"] = &activePractice{
		sessionID:        "legacy-wrong",
		studentID:        "legacy-student-2",
		skillCode:        "num-place-value-10000",
		templateCode:     code,
		generatorVersion: 0,
		seeds:            []int64{seed},
		answered:         map[int]bool{},
	}
	if res, _, err := legacyWrong.SubmitPracticeAnswer(context.Background(), "legacy-student-2", "legacy-wrong", 1, "en", v2); err != nil {
		t.Fatalf("SubmitPracticeAnswer legacy wrong: %v", err)
	} else if res.IsCorrect {
		t.Fatalf("legacy version 0 accepted v2 answer %v", v2)
	}

	svc := NewService(nil)
	svc.catalog = append([]skillCatalogEntry{{
		code:         "test-place-value",
		grade:        3,
		topicCode:    "g3-numbers-10000",
		topicName:    mathengine.LocaleText{EN: "Numbers to 10,000", ID: "Bilangan sampai 10.000"},
		curricula:    []string{"SINGAPORE_MOE"},
		category:     "CORE",
		difficulty:   2,
		templateCode: code,
		name:         mathengine.LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"},
	}}, svc.catalog...)
	started, err := svc.StartPracticeSession("new-student", "test-place-value", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	sess := svc.sessions[started.SessionID]
	if sess == nil {
		t.Fatal("new practice session was not stored")
	}
	if sess.generatorVersion != 2 {
		t.Fatalf("new practice session generatorVersion = %d, want 2", sess.generatorVersion)
	}
	newSeed := sess.seeds[0]
	prob, ok := mathengine.GenerateByCodeVersion(code, sess.generatorVersion, newSeed, "en")
	if !ok {
		t.Fatalf("generate v2 problem for seed %d", newSeed)
	}
	res, _, err = svc.SubmitPracticeAnswer(context.Background(), "new-student", started.SessionID, 1, "en", prob.Solution.CorrectAnswers)
	if err != nil {
		t.Fatalf("SubmitPracticeAnswer new: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("new v2 session did not accept v2 answer %v", prob.Solution.CorrectAnswers)
	}
}

func trainingMCQSeedWithDistinctVersions(t *testing.T, code string) (int64, map[string]string, map[string]string) {
	t.Helper()
	for seed := int64(1); seed <= 500; seed++ {
		v1, ok1 := mathengine.GenerateByCodeVersion(code, 0, seed, "en")
		v2, ok2 := mathengine.GenerateByCodeVersion(code, 2, seed, "en")
		if !ok1 || !ok2 {
			t.Fatalf("%s: missing generator versions", code)
		}
		k1 := v1.Solution.CorrectAnswers["choice"]
		k2 := v2.Solution.CorrectAnswers["choice"]
		if k1 != "" && k2 != "" && k1 != k2 {
			return seed, map[string]string{"choice": k1}, map[string]string{"choice": k2}
		}
	}
	t.Fatalf("%s: no seed with distinct v1/v2 MCQ choice keys", code)
	return 0, nil, nil
}

func TestTrainingLegacyAndCurrentMCQSessionsGradeVersionedChoice(t *testing.T) {
	code := "g3_compare_unlike_frac_mcq"
	var meta mathengine.TemplateMeta
	for _, tmpl := range mathengine.Registry() {
		if tmpl.Code == code {
			meta = tmpl
			break
		}
	}
	if meta.Code != code {
		t.Fatalf("missing MCQ template %s", code)
	}
	if got := mathengine.CurrentTemplateVersion(code); got != 2 {
		t.Fatalf("%s CurrentTemplateVersion = %d, want 2", code, got)
	}
	seed, v1, v2 := trainingMCQSeedWithDistinctVersions(t, code)

	sessionWithVersion := func(sessionID, studentID string, version int) *activePractice {
		return &activePractice{
			sessionID:        sessionID,
			studentID:        studentID,
			skillCode:        meta.SkillCode,
			templateCode:     code,
			generatorVersion: version,
			seeds:            []int64{seed},
			answered:         map[int]bool{},
		}
	}

	legacy := NewService(nil)
	legacy.sessions["legacy-mcq"] = sessionWithVersion("legacy-mcq", "legacy-mcq-student", 0)
	res, _, err := legacy.SubmitPracticeAnswer(context.Background(), "legacy-mcq-student", "legacy-mcq", 1, "en", v1)
	if err != nil {
		t.Fatalf("SubmitPracticeAnswer legacy: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("legacy version 0 MCQ session rejected v1 choice %v", v1)
	}

	legacyWrong := NewService(nil)
	legacyWrong.sessions["legacy-mcq-wrong"] = sessionWithVersion("legacy-mcq-wrong", "legacy-mcq-student-2", 0)
	if res, _, err := legacyWrong.SubmitPracticeAnswer(context.Background(), "legacy-mcq-student-2", "legacy-mcq-wrong", 1, "en", v2); err != nil {
		t.Fatalf("SubmitPracticeAnswer legacy wrong: %v", err)
	} else if res.IsCorrect {
		t.Fatalf("legacy version 0 MCQ session accepted shuffled v2 choice %v", v2)
	}

	current := NewService(nil)
	current.sessions["current-mcq"] = sessionWithVersion("current-mcq", "current-mcq-student", mathengine.CurrentTemplateVersion(code))
	res, _, err = current.SubmitPracticeAnswer(context.Background(), "current-mcq-student", "current-mcq", 1, "en", v2)
	if err != nil {
		t.Fatalf("SubmitPracticeAnswer current: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("current v2 MCQ session rejected shuffled v2 choice %v", v2)
	}

	currentWrong := NewService(nil)
	currentWrong.sessions["current-mcq-wrong"] = sessionWithVersion("current-mcq-wrong", "current-mcq-student-2", mathengine.CurrentTemplateVersion(code))
	if res, _, err := currentWrong.SubmitPracticeAnswer(context.Background(), "current-mcq-student-2", "current-mcq-wrong", 1, "en", v1); err != nil {
		t.Fatalf("SubmitPracticeAnswer current wrong: %v", err)
	} else if res.IsCorrect {
		t.Fatalf("current v2 MCQ session accepted legacy v1 choice %v", v1)
	}

	svc := NewService(nil)
	svc.catalog = append([]skillCatalogEntry{{
		code:         "test-mcq-practice",
		grade:        meta.Grade,
		topicCode:    meta.TopicCode,
		topicName:    meta.TopicName,
		curricula:    []string{"CAMBRIDGE_0096"},
		category:     meta.Category,
		difficulty:   meta.Difficulty,
		templateCode: code,
		name:         meta.SkillName,
	}}, svc.catalog...)
	started, err := svc.StartPracticeSession("new-mcq-student", "test-mcq-practice", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	sess := svc.sessions[started.SessionID]
	if sess == nil {
		t.Fatal("new MCQ practice session was not stored")
	}
	if sess.generatorVersion != 2 {
		t.Fatalf("new MCQ practice session generatorVersion = %d, want 2", sess.generatorVersion)
	}
	prob, ok := mathengine.GenerateByCodeVersion(code, sess.generatorVersion, sess.seeds[0], "en")
	if !ok {
		t.Fatalf("generate v2 MCQ problem for seed %d", sess.seeds[0])
	}
	res, _, err = svc.SubmitPracticeAnswer(context.Background(), "new-mcq-student", started.SessionID, 1, "en", prob.Solution.CorrectAnswers)
	if err != nil {
		t.Fatalf("SubmitPracticeAnswer new MCQ: %v", err)
	}
	if !res.IsCorrect {
		t.Fatalf("newly created v2 MCQ session rejected v2 choice %v", prob.Solution.CorrectAnswers)
	}
}
