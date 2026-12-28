package training

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func adaptiveTestCandidates() []AdaptiveCandidate {
	return []AdaptiveCandidate{
		{
			SkillCode:    "adaptive-skill",
			Grade:        2,
			Curricula:    []string{"SINGAPORE_MOE"},
			TemplateCode: "tpl-easy",
			Difficulty:   1,
			LessonCode:   "lesson-adaptive",
		},
		{
			SkillCode:    "adaptive-skill",
			Grade:        2,
			Curricula:    []string{"SINGAPORE_MOE"},
			TemplateCode: "tpl-normal",
			Difficulty:   2,
			LessonCode:   "lesson-adaptive",
		},
		{
			SkillCode:    "adaptive-skill",
			Grade:        2,
			Curricula:    []string{"SINGAPORE_MOE"},
			TemplateCode: "tpl-hard",
			Difficulty:   3,
			LessonCode:   "lesson-adaptive",
		},
	}
}

func adaptiveTestRequest(evidence []bool) AdaptiveSelectionRequest {
	return AdaptiveSelectionRequest{
		SkillCode:        "adaptive-skill",
		Grade:            2,
		Curriculum:       "SINGAPORE_MOE",
		NormalDifficulty: 2,
		RecentEvidence:   evidence,
	}
}

func TestSelectAdaptiveCandidateFixtures(t *testing.T) {
	t.Run("unseen uses normal grade-level representation", func(t *testing.T) {
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(nil), adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-normal" || rec.Difficulty != 2 {
			t.Fatalf("got template=%s difficulty=%d, want tpl-normal/2", rec.Candidate.TemplateCode, rec.Difficulty)
		}
		if rec.Reason != AdaptiveReasonNewLearner || rec.Adjusted || rec.TutorialHint {
			t.Fatalf("unexpected recommendation metadata: %+v", rec)
		}
	})

	t.Run("struggling moves to closest easier representation", func(t *testing.T) {
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest([]bool{true, true, false, false}), adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-easy" || rec.Difficulty != 1 {
			t.Fatalf("got template=%s difficulty=%d, want tpl-easy/1", rec.Candidate.TemplateCode, rec.Difficulty)
		}
		if rec.Reason != AdaptiveReasonStrugglingEasier || !rec.Adjusted {
			t.Fatalf("unexpected recommendation metadata: %+v", rec)
		}
	})

	t.Run("struggling without an easier level stays on skill with tutorial hint", func(t *testing.T) {
		candidates := []AdaptiveCandidate{
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-normal", Difficulty: 2, LessonCode: "lesson-adaptive"},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-hard", Difficulty: 3, LessonCode: "lesson-adaptive"},
		}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest([]bool{false, false}), candidates)
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-normal" || rec.Reason != AdaptiveReasonStrugglingHelp {
			t.Fatalf("unexpected recommendation: %+v", rec)
		}
		if !rec.TutorialHint || rec.TutorialLessonCode != "lesson-adaptive" {
			t.Fatalf("expected tutorial hint, got %+v", rec)
		}
	})

	t.Run("sustained mastery moves to closest harder representation", func(t *testing.T) {
		evidence := []bool{true, true, true, true, true, true, true, true, true, true}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(evidence), adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-hard" || rec.Difficulty != 3 {
			t.Fatalf("got template=%s difficulty=%d, want tpl-hard/3", rec.Candidate.TemplateCode, rec.Difficulty)
		}
		if rec.Reason != AdaptiveReasonMasteredHarder || !rec.Adjusted {
			t.Fatalf("unexpected recommendation metadata: %+v", rec)
		}
	})

	t.Run("nine perfect attempts are not sustained mastery yet", func(t *testing.T) {
		evidence := []bool{true, true, true, true, true, true, true, true, true}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(evidence), adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-normal" || rec.Reason != AdaptiveReasonNormalLevel {
			t.Fatalf("expected normal level before 10 attempts, got %+v", rec)
		}
	})

	t.Run("mastery at highest level stays on skill", func(t *testing.T) {
		req := adaptiveTestRequest([]bool{true, true, true, true, true, true, true, true, true, true})
		req.NormalDifficulty = 3
		rec, err := SelectAdaptiveCandidate(req, adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-hard" || rec.Reason != AdaptiveReasonMasteredStay || rec.Adjusted {
			t.Fatalf("expected mastered stay on hardest, got %+v", rec)
		}
	})

	t.Run("recent errors override old mastery evidence", func(t *testing.T) {
		evidence := []bool{
			true, true, true, true, true, true, false, true, true, true,
			true, true, true, true, true, true, true, true, false, false,
		}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(evidence), adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-easy" || rec.Reason != AdaptiveReasonStrugglingEasier {
			t.Fatalf("expected recent errors to win over mastery, got %+v", rec)
		}
	})

	t.Run("explicit difficulty filter wins over adaptive evidence", func(t *testing.T) {
		evidence := []bool{true, true, true, true, true, true, true, true, true, true}
		req := adaptiveTestRequest(evidence)
		req.DifficultyFilter = DifficultyEasy
		rec, err := SelectAdaptiveCandidate(req, adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-normal" || rec.Difficulty != 2 || rec.Reason != AdaptiveReasonExplicitFilter {
			t.Fatalf("expected explicit easy filter to keep closest-to-normal level and skip harder mastery level, got %+v", rec)
		}

		req = adaptiveTestRequest([]bool{false, false})
		req.DifficultyFilter = DifficultyMedium
		rec, err = SelectAdaptiveCandidate(req, adaptiveTestCandidates())
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-hard" || rec.Reason != AdaptiveReasonExplicitFilter {
			t.Fatalf("expected explicit medium filter (tier difficulty 3) despite errors, got %+v", rec)
		}
	})

	t.Run("explicit filter conflict errors instead of substituting", func(t *testing.T) {
		req := adaptiveTestRequest(nil)
		req.DifficultyFilter = DifficultyChallenge
		if _, err := SelectAdaptiveCandidate(req, adaptiveTestCandidates()); !errors.Is(err, ErrNoEligibleCandidate) {
			t.Fatalf("expected ErrNoEligibleCandidate, got %v", err)
		}
	})

	t.Run("single difficulty pool stays on skill and offers tutorial hint", func(t *testing.T) {
		candidates := []AdaptiveCandidate{{
			SkillCode:    "adaptive-skill",
			Grade:        2,
			Curricula:    []string{"SINGAPORE_MOE"},
			TemplateCode: "tpl-only",
			Difficulty:   2,
			LessonCode:   "lesson-single",
		}}
		for _, tc := range []struct {
			name     string
			evidence []bool
		}{
			{name: "unseen", evidence: nil},
			{name: "struggling", evidence: []bool{false, false, false}},
			{name: "mastered", evidence: []bool{true, true, true, true, true, true, true, true, true, true}},
		} {
			t.Run(tc.name, func(t *testing.T) {
				rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(tc.evidence), candidates)
				if err != nil {
					t.Fatalf("SelectAdaptiveCandidate: %v", err)
				}
				if rec.Candidate.TemplateCode != "tpl-only" || rec.Candidate.SkillCode != "adaptive-skill" {
					t.Fatalf("must stay on skill, got %+v", rec)
				}
				if rec.Reason != AdaptiveReasonSingleLevel || !rec.TutorialHint || rec.TutorialLessonCode != "lesson-single" {
					t.Fatalf("expected single-level tutorial hint, got %+v", rec)
				}
			})
		}
	})

	t.Run("never substitutes across skill grade or track", func(t *testing.T) {
		candidates := []AdaptiveCandidate{
			{SkillCode: "other-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-other-skill", Difficulty: 1},
			{SkillCode: "adaptive-skill", Grade: 3, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-other-grade", Difficulty: 1},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"CAMBRIDGE_0096"}, TemplateCode: "tpl-other-track", Difficulty: 1},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-valid", Difficulty: 2},
		}
		evidence := []bool{true, true, true, true, true, true, true, true, true, true}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(evidence), candidates)
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-valid" || rec.Candidate.Difficulty != 2 {
			t.Fatalf("selected ineligible candidate: %+v", rec)
		}

		onlyForeign := candidates[:3]
		if _, err := SelectAdaptiveCandidate(adaptiveTestRequest(nil), onlyForeign); !errors.Is(err, ErrNoEligibleCandidate) {
			t.Fatalf("expected ErrNoEligibleCandidate without eligible candidates, got %v", err)
		}
	})

	t.Run("tie-breaking is deterministic", func(t *testing.T) {
		candidates := []AdaptiveCandidate{
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-z", Difficulty: 2},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-a", Difficulty: 2},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-low", Difficulty: 1},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-high", Difficulty: 3},
		}
		rec, err := SelectAdaptiveCandidate(adaptiveTestRequest(nil), candidates)
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		// Normal 2 matches exactly, and equal-difficulty ties choose tpl-a.
		if rec.Candidate.TemplateCode != "tpl-a" {
			t.Fatalf("expected lexicographic tie-break tpl-a, got %s", rec.Candidate.TemplateCode)
		}

		req := adaptiveTestRequest(nil)
		req.NormalDifficulty = 2
		// If normal is absent, equal distances prefer the lower difficulty.
		rec, err = SelectAdaptiveCandidate(req, []AdaptiveCandidate{
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-1", Difficulty: 1},
			{SkillCode: "adaptive-skill", Grade: 2, Curricula: []string{"SINGAPORE_MOE"}, TemplateCode: "tpl-3", Difficulty: 3},
		})
		if err != nil {
			t.Fatalf("SelectAdaptiveCandidate: %v", err)
		}
		if rec.Candidate.TemplateCode != "tpl-1" {
			t.Fatalf("expected lower-difficulty tie-break tpl-1, got %s", rec.Candidate.TemplateCode)
		}
	})

	t.Run("invalid difficulty filter is rejected", func(t *testing.T) {
		req := adaptiveTestRequest(nil)
		req.DifficultyFilter = "impossible"
		if _, err := SelectAdaptiveCandidate(req, adaptiveTestCandidates()); !errors.Is(err, ErrInvalidDifficulty) {
			t.Fatalf("expected ErrInvalidDifficulty, got %v", err)
		}
	})
}

func recordAdaptiveAttempts(t *testing.T, svc *Service, studentID, skillCode string, results ...bool) {
	t.Helper()
	for i, ok := range results {
		attemptID := fmt.Sprintf("%s-%s-%d-%t", studentID, skillCode, i, ok)
		if err := svc.RecordSkillAttempt(context.Background(), studentID, attemptID, skillCode, ok); err != nil {
			t.Fatalf("RecordSkillAttempt(%s, %s, %v): %v", studentID, skillCode, ok, err)
		}
	}
}

func assertAdaptiveSessionInvariants(t *testing.T, sess PracticeSession, wantSkill string, wantGrade int, wantTemplate string, wantReason AdaptiveReason) {
	t.Helper()
	if len(sess.Questions) != practiceSessionQuestionCount {
		t.Fatalf("expected %d questions, got %d", practiceSessionQuestionCount, len(sess.Questions))
	}
	if sess.Recommendation == nil {
		t.Fatal("expected recommendation metadata")
	}
	if sess.Recommendation.Reason != wantReason {
		t.Fatalf("recommendation reason=%q, want %q", sess.Recommendation.Reason, wantReason)
	}
	seen := make(map[string]bool, len(sess.Questions))
	for i, q := range sess.Questions {
		if q.SkillCode != wantSkill || q.Grade != wantGrade {
			t.Fatalf("question %d substituted skill/grade: skill=%q grade=%d", i+1, q.SkillCode, q.Grade)
		}
		if q.TemplateCode != wantTemplate {
			t.Fatalf("question %d template=%q, want %q", i+1, q.TemplateCode, wantTemplate)
		}
		fp := questionFingerprint(q)
		if seen[fp] {
			t.Fatalf("question %d duplicated fingerprint in session", i+1)
		}
		seen[fp] = true
	}
}

func TestAdaptiveStartPracticeSessionIntegration(t *testing.T) {
	svc := NewService(nil)

	// Unseen learner receives normal grade-level practice.
	unseen, err := svc.StartPracticeSession("stu-unseen", "num-place-value-100", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession unseen: %v", err)
	}
	assertAdaptiveSessionInvariants(t, unseen, "num-place-value-100", 1, "g1_place_value_tens_ones", AdaptiveReasonNewLearner)

	// Repeated errors pick an easier representation of the same skill.
	recordAdaptiveAttempts(t, svc, "stu-struggling", "num-place-value-100", false, false)
	struggling, err := svc.StartPracticeSession("stu-struggling", "num-place-value-100", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession struggling: %v", err)
	}
	assertAdaptiveSessionInvariants(t, struggling, "num-place-value-100", 1, "g1_compare_numbers_mcq", AdaptiveReasonStrugglingEasier)
	if struggling.Recommendation.Difficulty != 1 || !struggling.Recommendation.Adjusted {
		t.Fatalf("unexpected struggling recommendation: %+v", struggling.Recommendation)
	}

	// Sustained mastery picks a harder representation of the same skill.
	recordAdaptiveAttempts(t, svc, "stu-mastered", "num-add-within-20",
		true, true, true, true, true, true, true, true, true, true)
	mastered, err := svc.StartPracticeSession("stu-mastered", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession mastered: %v", err)
	}
	assertAdaptiveSessionInvariants(t, mastered, "num-add-within-20", 1, "g1_doubles_within_20", AdaptiveReasonMasteredHarder)
	if mastered.Recommendation.Difficulty != 2 || !mastered.Recommendation.Adjusted {
		t.Fatalf("unexpected mastered recommendation: %+v", mastered.Recommendation)
	}

	// Single-level skill stays on skill and offers a tutorial hint.
	recordAdaptiveAttempts(t, svc, "stu-single", "num-add-1000", false, false, false)
	single, err := svc.StartPracticeSession("stu-single", "num-add-1000", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession single-level: %v", err)
	}
	assertAdaptiveSessionInvariants(t, single, "num-add-1000", 2, "g2_add_within_1000", AdaptiveReasonSingleLevel)
	if !single.Recommendation.TutorialHint {
		t.Fatalf("expected tutorial hint on single-level pool: %+v", single.Recommendation)
	}
}

func TestAdaptiveManualDifficultyFilterWins(t *testing.T) {
	svc := NewService(nil)
	recordAdaptiveAttempts(t, svc, "stu-filter-mastered", "pct-discount",
		true, true, true, true, true, true, true, true, true, true)

	unfiltered, err := svc.StartPracticeSession("stu-filter-mastered", "pct-discount", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession unfiltered: %v", err)
	}
	assertAdaptiveSessionInvariants(t, unfiltered, "pct-discount", 5, "g5_percentage_increase", AdaptiveReasonMasteredHarder)

	filtered, err := svc.StartPracticeSessionWithOptions("stu-filter-mastered", "pct-discount", "en", StartPracticeOptions{
		Difficulty: DifficultyMedium,
	})
	if err != nil {
		t.Fatalf("StartPracticeSessionWithOptions medium: %v", err)
	}
	assertAdaptiveSessionInvariants(t, filtered, "pct-discount", 5, "g5_percentage_discount", AdaptiveReasonExplicitFilter)
	if filtered.Recommendation.Adjusted {
		t.Fatalf("explicit filter matching normal difficulty should not be adjusted: %+v", filtered.Recommendation)
	}

	if _, err := svc.StartPracticeSessionWithOptions("stu-filter-mastered", "pct-discount", "en", StartPracticeOptions{
		Difficulty: DifficultyEasy,
	}); !errors.Is(err, ErrNoEligibleCandidate) {
		t.Fatalf("expected ErrNoEligibleCandidate for conflicting filter, got %v", err)
	}
}

func TestAdaptiveLearnerIsolationAndSessionImmutability(t *testing.T) {
	svc := NewService(nil)
	recordAdaptiveAttempts(t, svc, "stu-a", "num-add-within-20",
		true, true, true, true, true, true, true, true, true, true)

	sessA, err := svc.StartPracticeSession("stu-a", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession stu-a: %v", err)
	}
	sessB, err := svc.StartPracticeSession("stu-b", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession stu-b: %v", err)
	}
	if sessA.Recommendation.Reason != AdaptiveReasonMasteredHarder || sessA.Questions[0].TemplateCode != "g1_doubles_within_20" {
		t.Fatalf("stu-a history not applied: %+v", sessA.Recommendation)
	}
	if sessB.Recommendation.Reason != AdaptiveReasonNewLearner || sessB.Questions[0].TemplateCode != "g1_add_within_20" {
		t.Fatalf("stu-b must not inherit stu-a history: %+v", sessB.Recommendation)
	}

	// Changing stu-b's evidence and starting another set must not mutate sessA's active set.
	activeBefore := svc.sessions[sessA.SessionID]
	if activeBefore == nil {
		t.Fatal("expected active session stored")
	}
	origTemplate := activeBefore.templateCode
	origVersion := activeBefore.generatorVersion
	origSeeds := append([]int64(nil), activeBefore.seeds...)
	recordAdaptiveAttempts(t, svc, "stu-b", "num-add-within-20", true, true, true, true, true, true, true, true, true, true)
	sessB2, err := svc.StartPracticeSession("stu-b", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession stu-b after mastery: %v", err)
	}
	if sessB2.Recommendation.Reason != AdaptiveReasonMasteredHarder {
		t.Fatalf("expected stu-b new session to adapt independently, got %+v", sessB2.Recommendation)
	}
	activeAfter := svc.sessions[sessA.SessionID]
	if activeAfter.templateCode != origTemplate || activeAfter.generatorVersion != origVersion {
		t.Fatalf("active set mutated: before template=%s version=%d after template=%s version=%d",
			origTemplate, origVersion, activeAfter.templateCode, activeAfter.generatorVersion)
	}
	if len(activeAfter.seeds) != len(origSeeds) {
		t.Fatalf("active seeds length changed: %d -> %d", len(origSeeds), len(activeAfter.seeds))
	}
	for i := range origSeeds {
		if activeAfter.seeds[i] != origSeeds[i] {
			t.Fatalf("active seed %d changed: %d -> %d", i, origSeeds[i], activeAfter.seeds[i])
		}
	}

	// Reloading review renders the exact stored template/seeds, not a new adaptive choice.
	review, err := svc.GetPracticeReview(context.Background(), "stu-a", sessA.SessionID, "en")
	if err != nil {
		t.Fatalf("GetPracticeReview: %v", err)
	}
	if len(review.Items) != practiceSessionQuestionCount {
		t.Fatalf("expected %d review items, got %d", practiceSessionQuestionCount, len(review.Items))
	}
	for i, item := range review.Items {
		if item.Question.TemplateCode != origTemplate || item.Question.Seed != origSeeds[i] {
			t.Fatalf("review item %d changed active question: template=%s seed=%d want=%s/%d",
				i+1, item.Question.TemplateCode, item.Question.Seed, origTemplate, origSeeds[i])
		}
	}

	// Submitting on the original active session still grades against its stored representation.
	q1 := sessA.Questions[0]
	prob, ok := mathengine.GenerateByCodeVersion(q1.TemplateCode, origVersion, q1.Seed, "en")
	if !ok {
		t.Fatalf("generate stored question failed")
	}
	if _, _, err := svc.SubmitPracticeAnswer(context.Background(), "stu-a", sessA.SessionID, 1, "en", prob.Solution.CorrectAnswers); err != nil {
		t.Fatalf("SubmitPracticeAnswer original active session: %v", err)
	}
	if activeAfter.templateCode != origTemplate || len(activeAfter.seeds) != len(origSeeds) {
		t.Fatal("submission mutated active set template/seeds")
	}
}
