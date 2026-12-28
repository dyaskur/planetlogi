package training

import (
	"context"
	"sync"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

type issue119RecordingLedger struct {
	mu      sync.Mutex
	scrolls int64
}

func (l *issue119RecordingLedger) Apply(_ context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	return l.apply(req), nil
}

func (l *issue119RecordingLedger) ApplyBatch(_ context.Context, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	out := make([]economy.MutationResult, 0, len(reqs))
	for _, req := range reqs {
		out = append(out, l.apply(req))
	}
	return out, nil
}

func (l *issue119RecordingLedger) apply(req economy.MutationRequest) economy.MutationResult {
	l.mu.Lock()
	defer l.mu.Unlock()
	if req.Currency == economy.CurrencyScroll {
		l.scrolls += req.Delta
	}
	return economy.MutationResult{BalanceAfter: req.Delta, Delta: req.Delta}
}

func (l *issue119RecordingLedger) scrollCount() int64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.scrolls
}

func issue119Skill(t *testing.T, svc *Service, studentID, skillCode, locale string) SkillView {
	t.Helper()
	skills, err := svc.ListSkills(studentID, "ALL", 0, locale)
	if err != nil {
		t.Fatalf("ListSkills: %v", err)
	}
	for _, skill := range skills {
		if skill.Code == skillCode {
			return skill
		}
	}
	t.Fatalf("skill %q not found in Training catalog", skillCode)
	return SkillView{}
}

func issue119WrongAnswers(prob mathengine.GeneratedProblem) map[string]string {
	out := make(map[string]string, len(prob.Solution.CorrectAnswers))
	for key := range prob.Solution.CorrectAnswers {
		out[key] = "-999"
	}
	if len(out) == 0 {
		out["answer"] = "-999"
	}
	return out
}

func TestIssue119AcademyCompletionIsSeparateFromIndependentMastery(t *testing.T) {
	ctx := context.Background()
	const (
		studentID  = "issue119-student"
		lessonCode = "g2-bm-l1"
		locale     = "en"
	)
	ledger := &issue119RecordingLedger{}
	academySvc := academy.NewService(ledger)
	trainingSvc := NewService(ledger)

	detail, err := academySvc.GetLesson(ctx, studentID, lessonCode, locale)
	if err != nil {
		t.Fatal(err)
	}
	skillCode := detail.SkillCode
	if skillCode == "" {
		t.Fatal("lesson has no mapped skill code")
	}

	// Revealing a hint marks the guided question as assisted.
	hint, err := academySvc.RevealHint(ctx, studentID, lessonCode, locale, detail.SetID, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if !hint.Assisted || hint.HintStage != 1 {
		t.Fatalf("expected assisted hint stage 1, got %+v", hint)
	}

	// Solve all four guided questions (first one assisted) -> exactly one Star Scroll.
	for _, item := range detail.DoAndLearn {
		prob, ok := mathengine.GenerateByCode(item.Question.TemplateCode, item.Question.Seed, locale)
		if !ok {
			t.Fatalf("generate academy question %s", item.Question.TemplateCode)
		}
		_, detail, err = academySvc.CheckAnswerWithSetID(
			ctx, studentID, lessonCode, locale, detail.SetID, item.Index, prob.Solution.CorrectAnswers,
		)
		if err != nil {
			t.Fatalf("CheckAnswer q%d: %v", item.Index, err)
		}
	}
	if !detail.ScrollEarned {
		t.Fatal("expected the Star Scroll after solving four guided questions")
	}
	if got := ledger.scrollCount(); got != 1 {
		t.Fatalf("expected one Star Scroll credit, got %d", got)
	}
	if !detail.DoAndLearn[0].Assisted {
		t.Fatal("expected assisted flag to remain set on guided q1")
	}

	// Mission Self-Check alone must never create Training mastery evidence.
	for _, item := range detail.SelfCheck {
		detail, err = academySvc.ToggleSelfCheck(ctx, studentID, lessonCode, item.Key, true, locale)
		if err != nil {
			t.Fatalf("ToggleSelfCheck(%s): %v", item.Key, err)
		}
	}
	if detail.CompletionPct != 100 {
		t.Fatalf("expected 100%% Academy completion after self-checks, got %d%%", detail.CompletionPct)
	}
	skill := issue119Skill(t, trainingSvc, studentID, skillCode, locale)
	if skill.AttemptsCount != 0 || skill.CorrectCount != 0 || skill.BestStars != 0 || skill.ProficiencyTier != TierIncomplete {
		t.Fatalf("guided practice/self-checks must not increase Training proficiency: %+v", skill)
	}

	// Repeated guided submissions are idempotent and never issue a second award.
	q4 := detail.DoAndLearn[3]
	q4Prob, _ := mathengine.GenerateByCode(q4.Question.TemplateCode, q4.Question.Seed, locale)
	_, detail, err = academySvc.CheckAnswerWithSetID(
		ctx, studentID, lessonCode, locale, detail.SetID, q4.Index, q4Prob.Solution.CorrectAnswers,
	)
	if err != nil {
		t.Fatalf("repeated CheckAnswer: %v", err)
	}
	if !detail.ScrollEarned || ledger.scrollCount() != 1 {
		t.Fatalf("repeated guided submission changed rewards: earned=%v scrolls=%d", detail.ScrollEarned, ledger.scrollCount())
	}

	// A failed independent 10-question check records graded evidence but does not revoke
	// the earned Academy scroll or completion.
	session, err := trainingSvc.StartPracticeSessionContext(ctx, studentID, skillCode, locale)
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	if len(session.Questions) != 10 {
		t.Fatalf("expected 10-question independent check, got %d", len(session.Questions))
	}
	for i := range session.Questions {
		active := trainingSvc.sessions[session.SessionID]
		prob, ok := mathengine.GenerateByCodeVersion(
			active.templateCode, active.generatorVersion, active.seeds[i], locale,
		)
		if !ok {
			t.Fatalf("generate training question %d", i+1)
		}
		if _, _, err := trainingSvc.SubmitPracticeAnswer(
			ctx, studentID, session.SessionID, i+1, locale, issue119WrongAnswers(prob),
		); err != nil {
			t.Fatalf("submit failed independent answer %d: %v", i+1, err)
		}
	}
	skill = issue119Skill(t, trainingSvc, studentID, skillCode, locale)
	if skill.AttemptsCount != 10 || skill.CorrectCount != 0 || skill.ProficiencyPct != 0 || skill.ProficiencyTier != TierBeginning {
		t.Fatalf("expected 10 graded independent failures in BEGINNING tier, got %+v", skill)
	}
	detail, err = academySvc.GetLesson(ctx, studentID, lessonCode, locale)
	if err != nil {
		t.Fatal(err)
	}
	if !detail.ScrollEarned || detail.CompletionPct != 100 {
		t.Fatalf("failed independent check revoked Academy completion/scroll: %+v", detail)
	}
	if got := ledger.scrollCount(); got != 1 {
		t.Fatalf("failed independent check changed Star Scroll credits: %d", got)
	}

	// Repeated submission for the same Training question is idempotent.
	active := trainingSvc.sessions[session.SessionID]
	q1Prob, _ := mathengine.GenerateByCodeVersion(active.templateCode, active.generatorVersion, active.seeds[0], locale)
	if _, _, err := trainingSvc.SubmitPracticeAnswer(
		ctx, studentID, session.SessionID, 1, locale, q1Prob.Solution.CorrectAnswers,
	); err != nil {
		t.Fatalf("repeated training answer: %v", err)
	}
	skill = issue119Skill(t, trainingSvc, studentID, skillCode, locale)
	if skill.AttemptsCount != 10 || skill.CorrectCount != 0 {
		t.Fatalf("repeated Training submission was recorded twice: %+v", skill)
	}

	// External attempt IDs are also idempotent and cannot inflate proficiency.
	if err := trainingSvc.RecordSkillAttempt(ctx, studentID, "issue119-attempt-1", skillCode, true); err != nil {
		t.Fatal(err)
	}
	if err := trainingSvc.RecordSkillAttempt(ctx, studentID, "issue119-attempt-1", skillCode, true); err != nil {
		t.Fatal(err)
	}
	skill = issue119Skill(t, trainingSvc, studentID, skillCode, locale)
	if skill.AttemptsCount != 11 || skill.CorrectCount != 1 {
		t.Fatalf("repeated attempt ID was counted more than once: %+v", skill)
	}

	if ledger.scrollCount() != 1 {
		t.Fatalf("expected exactly one lifetime Star Scroll credit, got %d", ledger.scrollCount())
	}
}
