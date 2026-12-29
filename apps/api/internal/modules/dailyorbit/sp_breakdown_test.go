package dailyorbit

import (
	"context"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func TestDailyOrbitSPOverviewAfterWonDuel(t *testing.T) {
	ctx := context.Background()
	loc := timewindow.LoadLocationSafe("Asia/Jakarta")
	now := time.Now().In(loc)

	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-duel", AstroCoins: 0, PilotLevel: 1})
	svc := NewService(ledger, streak.NewService())
	svc.enforceOpen = false
	svc.nowClock = func() time.Time { return now }

	// Award a Star Duel win (+6 SP) and Sunday Meteor reward (+4 SP) today.
	if _, err := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-duel",
		Currency:       economy.CurrencySP,
		Delta:          6,
		SourceType:     "STAR_DUEL_WIN",
		SourceID:       "duel-1",
		IdempotencyKey: "duel-1:sp",
	}); err != nil {
		t.Fatalf("apply duel win: %v", err)
	}
	if _, err := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-duel",
		Currency:       economy.CurrencySP,
		Delta:          4,
		SourceType:     "SUNDAY_METEOR",
		SourceID:       "meteor-1",
		IdempotencyKey: "meteor-1:sp",
	}); err != nil {
		t.Fatalf("apply sunday meteor: %v", err)
	}

	today, err := svc.GetToday(ctx, "stu-duel", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetToday failed: %v", err)
	}
	if today.TodaySPBreakdown.StarDuels != 6 {
		t.Fatalf("expected StarDuels=6, got %d", today.TodaySPBreakdown.StarDuels)
	}
	if today.TodaySPBreakdown.SundayMeteor != 4 {
		t.Fatalf("expected SundayMeteor=4, got %d", today.TodaySPBreakdown.SundayMeteor)
	}
	if today.TodaySPBreakdown.DailyOrbit != 0 {
		t.Fatalf("expected DailyOrbit=0, got %d", today.TodaySPBreakdown.DailyOrbit)
	}
	if today.TodaySPBreakdown.TotalToday != 10 {
		t.Fatalf("expected TotalToday=10, got %d", today.TodaySPBreakdown.TotalToday)
	}

	// Answer slot 1 correctly and verify Daily Orbit SP combines with duel & meteor SP.
	slot := today.Slots[0]
	prob, _ := mathengine.GenerateByCode(slot.Question.TemplateCode, slot.Question.Seed, "en")
	_, updated, err := svc.SubmitAnswer(ctx, "stu-duel", 1, "Asia/Jakarta", "en", slot.Index, prob.Solution.CorrectAnswers, slot.Question.TemplateCode, slot.Question.Seed)
	if err != nil {
		t.Fatalf("SubmitAnswer failed: %v", err)
	}
	wantTotal := updated.TotalSPEarned + 6 + 4
	if updated.TodaySPBreakdown.DailyOrbit != updated.TotalSPEarned {
		t.Fatalf("expected DailyOrbit=%d, got %d", updated.TotalSPEarned, updated.TodaySPBreakdown.DailyOrbit)
	}
	if updated.TodaySPBreakdown.StarDuels != 6 || updated.TodaySPBreakdown.SundayMeteor != 4 {
		t.Fatalf("unexpected non-orbit breakdown: %+v", updated.TodaySPBreakdown)
	}
	if updated.TodaySPBreakdown.TotalToday != wantTotal {
		t.Fatalf("expected TotalToday=%d, got %d", wantTotal, updated.TodaySPBreakdown.TotalToday)
	}
}
