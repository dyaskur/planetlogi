package dailyorbit

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func TestBlankDailyOrbitAnswerIsRejectedWithoutAttempt(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-do", PilotLevel: 1})
	svc := NewService(ledger, streak.NewService())
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	fixedNow := time.Date(2026, 12, 28, 10, 0, 0, 0, loc)
	svc.nowClock = func() time.Time { return fixedNow }
	rec := &mockAttemptRecorder{}
	svc.SetAttemptRecorder(rec)

	fx := reqguardtest.New(t, auth.Principal{
		ID: "stu-do", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta",
	})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	header := fx.BearerHeader(t, "stu-do")

	today, err := svc.GetToday(ctx, "stu-do", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	slot := today.Slots[0]
	prob, ok := mathengine.GenerateByCode(slot.Question.TemplateCode, slot.Question.Seed, "en")
	if !ok {
		t.Fatalf("generate slot question %q: template not found", slot.Question.TemplateCode)
	}
	blank := make(map[string]string, len(prob.Solution.CorrectAnswers))
	for key := range prob.Solution.CorrectAnswers {
		blank[key] = "   "
	}

	for name, answers := range map[string]map[string]string{
		"empty map":  {},
		"whitespace": blank,
	} {
		resp := api.Post("/api/v1/daily-orbit/submit", header, map[string]any{
			"slotIndex":    slot.Index,
			"answers":      answers,
			"templateCode": slot.Question.TemplateCode,
			"seed":         slot.Question.Seed,
		})
		if resp.Code != http.StatusBadRequest {
			t.Fatalf("%s: expected 400, got %d: %s", name, resp.Code, resp.Body.String())
		}
	}

	after, err := svc.GetToday(ctx, "stu-do", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	got := after.Slots[0]
	if got.Status != SlotPending || len(got.SubmittedAnswer) != 0 || got.WorkedSolution != nil {
		t.Fatalf("blank answer locked or graded the slot: %+v", got)
	}
	if after.CompletedCount != 0 || after.TotalSPEarned != 0 || len(rec.calls) != 0 {
		t.Fatalf("blank answer recorded progress: completed=%d sp=%d attempts=%v", after.CompletedCount, after.TotalSPEarned, rec.calls)
	}

	// The slot stays answerable after the rejected blank submission.
	okResp := api.Post("/api/v1/daily-orbit/submit", header, map[string]any{
		"slotIndex":    slot.Index,
		"answers":      prob.Solution.CorrectAnswers,
		"templateCode": slot.Question.TemplateCode,
		"seed":         slot.Question.Seed,
	})
	if okResp.Code != http.StatusOK {
		t.Fatalf("valid submit after blank: expected 200, got %d: %s", okResp.Code, okResp.Body.String())
	}
}
