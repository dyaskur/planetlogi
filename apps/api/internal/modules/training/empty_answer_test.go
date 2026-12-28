package training

import (
	"context"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func blankExpectedAnswers(problem mathengine.GeneratedProblem) map[string]string {
	answers := make(map[string]string, len(problem.Solution.CorrectAnswers))
	for key := range problem.Solution.CorrectAnswers {
		answers[key] = "   "
	}
	return answers
}

func TestBlankTrainingPracticeAnswerIsRejectedWithoutAttempt(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-trn", PilotLevel: 1})
	svc := NewService(ledger)
	fx := reqguardtest.New(t, auth.Principal{
		ID: "stu-trn", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta",
	})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	header := fx.BearerHeader(t, "stu-trn")

	sess, err := svc.StartPracticeSession("stu-trn", "num-add-within-20", "en")
	if err != nil {
		t.Fatal(err)
	}
	q1 := sess.Questions[0]
	active := svc.sessions[sess.SessionID]
	prob, ok := mathengine.GenerateByCodeVersion(q1.TemplateCode, active.generatorVersion, q1.Seed, "en")
	if !ok {
		t.Fatalf("generate practice question %q: template not found", q1.TemplateCode)
	}

	resp := api.Post("/api/v1/training/sessions/submit", header, map[string]any{
		"sessionId":     sess.SessionID,
		"questionIndex": 1,
		"answers":       blankExpectedAnswers(prob),
	})
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("blank practice answer: expected 400, got %d: %s", resp.Code, resp.Body.String())
	}

	review, err := svc.GetPracticeReview(ctx, "stu-trn", sess.SessionID, "en")
	if err != nil {
		t.Fatal(err)
	}
	if review.Answered != 0 || review.Items[0].Answered || len(review.Items[0].SubmittedAnswer) != 0 || review.Items[0].IsCorrect != nil || review.Items[0].WorkedSolution != nil {
		t.Fatalf("blank practice answer recorded progress: %+v", review)
	}

	// The question stays answerable after the rejected blank submission.
	okResp := api.Post("/api/v1/training/sessions/submit", header, map[string]any{
		"sessionId":     sess.SessionID,
		"questionIndex": 1,
		"answers":       prob.Solution.CorrectAnswers,
	})
	if okResp.Code != http.StatusOK {
		t.Fatalf("valid practice answer after blank: expected 200, got %d: %s", okResp.Code, okResp.Body.String())
	}
}

func TestBlankSpeedDrillAnswerIsRejectedWithoutAttempt(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-drill", PilotLevel: 1})
	svc := NewService(ledger)
	fx := reqguardtest.New(t, auth.Principal{
		ID: "stu-drill", Role: auth.RoleStudent, Grade: 2, Timezone: "Asia/Jakarta",
	})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	header := fx.BearerHeader(t, "stu-drill")

	drill, err := svc.StartSpeedDrill(ctx, "stu-drill", StartSpeedDrillInput{
		Grade:            2,
		Curriculum:       "SINGAPORE_MOE",
		DifficultyFilter: "easy",
		DurationSec:      SpeedDrill2MinSec,
		Locale:           "en",
	})
	if err != nil {
		t.Fatal(err)
	}
	item := svc.speedDrills[drill.DrillID].items[0]
	prob, ok := mathengine.GenerateByCodeVersion(item.TemplateCode, item.GeneratorVersion, item.Seed, "en")
	if !ok {
		t.Fatalf("generate speed drill question %q: template not found", item.TemplateCode)
	}

	path := "/api/v1/training/speed-drills/" + drill.DrillID + "/answer"
	resp := api.Post(path, header, map[string]any{
		"questionIndex": 1,
		"answers":       blankExpectedAnswers(prob),
	})
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("blank speed drill answer: expected 400, got %d: %s", resp.Code, resp.Body.String())
	}

	view, err := svc.GetSpeedDrill(ctx, "stu-drill", drill.DrillID, "en")
	if err != nil {
		t.Fatal(err)
	}
	if view.TotalAnswered != 0 || view.CorrectCount != 0 || len(view.AnsweredIndexes) != 0 || len(view.CorrectIndexes) != 0 || view.Status != SpeedDrillStatusActive {
		t.Fatalf("blank speed drill answer recorded progress: %+v", view)
	}

	// The question stays answerable after the rejected blank submission.
	okResp := api.Post(path, header, map[string]any{
		"questionIndex": 1,
		"answers":       prob.Solution.CorrectAnswers,
	})
	if okResp.Code != http.StatusOK {
		t.Fatalf("valid speed drill answer after blank: expected 200, got %d: %s", okResp.Code, okResp.Body.String())
	}
}
