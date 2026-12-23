package customization

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
	"github.com/danielgtaylor/huma/v2/humatest"
)

func TestAstroBuddyShowcaseAndBadgeRecovery(t *testing.T) {
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-1", AstroCoins: 20, PilotLevel: 1})
	svc := NewService(ledger)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC) })

	// Showcase filters out 0-SP entries and sorts descending
	entries := svc.GetShowcase(context.Background(), 1)
	if len(entries) != 3 {
		t.Fatalf("expected 3 grade-1 showcase entries (>0 SP), got %d: %+v", len(entries), entries)
	}
	for i, e := range entries {
		if e.StarPoints < 1 {
			t.Fatalf("showcase must hide students with 0 SP: %+v", e)
		}
		if i > 0 && entries[i-1].StarPoints < e.StarPoints {
			t.Fatalf("showcase not sorted descending: %+v", entries)
		}
	}

	// Safe 2-part name prevents arbitrary free text
	saved, err := svc.SaveBuddy(context.Background(), "stu-1", "Raka", AstroBuddyConfig{Adjective: "BadFreeText", BodyShape: "star", ColorHex: "#22D3EE"})
	if err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}
	if saved.FullName != "Starry Raka" {
		t.Fatalf("expected fallback safe name 'Starry Raka', got %q", saved.FullName)
	}

	// Recover missed badge deducts 20 AC idempotently
	if _, err := svc.RecoverMissedBadge(context.Background(), "stu-1", "Asia/Jakarta", "2026-11-10", "en"); err != nil {
		t.Fatalf("expected recovery to succeed: %v", err)
	}
	if _, err := svc.RecoverMissedBadge(context.Background(), "stu-1", "Asia/Jakarta", "2026-11-10", "en"); err != nil {
		t.Fatalf("idempotent recovery failed: %v", err)
	}
	if _, err := svc.RecoverMissedBadge(context.Background(), "stu-1", "Asia/Jakarta", "2026-11-11", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("expected ErrInsufficientFunds on 2nd recovery, got %v", err)
	}

	// Validate 365-day bilingual badge trivia seed
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "..", "content", "badges", "daily-star-badges-365.json"))
	if err != nil {
		t.Fatalf("missing daily-star-badges-365.json: %v", err)
	}

	if !bytes.Equal(raw, embeddedBadgeCatalog) || len(parseBadgeCatalog(embeddedBadgeCatalog)) != 365 {
		t.Fatal("regenerate embedded badge catalog")
	}
	var doc struct {
		Days []struct {
			DayOfYear   int `json:"dayOfYear"`
			Title, Fact map[string]string
		} `json:"days"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil || len(doc.Days) != 365 {
		t.Fatalf("expected 365 daily trivia cards, err=%v len=%d", err, len(doc.Days))
	}
	seen := make(map[int]bool)
	for _, day := range doc.Days {
		if day.DayOfYear < 1 || day.DayOfYear > 365 || seen[day.DayOfYear] {
			t.Errorf("invalid or duplicate badge day %d", day.DayOfYear)
		}
		seen[day.DayOfYear] = true
		for _, locale := range []string{"en", "id"} {
			if strings.TrimSpace(day.Title[locale]) == "" || strings.TrimSpace(day.Fact[locale]) == "" {
				t.Errorf("badge day %d is missing %s trivia", day.DayOfYear, locale)
			}
		}
	}
}

func TestMonthlyBadgeCalendarAndTierEvaluation(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC) })

	// No simulated earned entries for a new student
	cards, err := svc.GetMonthlyBadges(ctx, "fresh-stu", "Asia/Jakarta", "2026-11", "en")
	if err != nil {
		t.Fatalf("GetMonthlyBadges: %v", err)
	}
	if len(cards) != 30 {
		t.Fatalf("expected 30 days for 2026-11, got %d", len(cards))
	}
	for _, c := range cards {
		if c.Tier != BadgeTierLocked || c.TierName != "Locked" {
			t.Fatalf("expected no simulated badge on %s, got %+v", c.Date, c)
		}
	}

	// Exact month lengths including leap year and invalid month rejection
	for _, tc := range []struct {
		month    string
		wantDays int
	}{
		{"2026-01", 31},
		{"2026-02", 28},
		{"2024-02", 29},
		{"2026-11", 30},
		{"", 30}, // defaults to 2026-11 via clock
	} {
		got, err := svc.GetMonthlyBadges(ctx, "fresh-stu", "Asia/Jakarta", tc.month, "id")
		if err != nil || len(got) != tc.wantDays {
			t.Fatalf("month %q: len=%d err=%v; want %d", tc.month, len(got), err, tc.wantDays)
		}
	}
	for _, bad := range []string{"0000-01", "2026-13", "2026-1", "invalid"} {
		if _, err := svc.GetMonthlyBadges(ctx, "fresh-stu", "Asia/Jakarta", bad, "en"); !errors.Is(err, ErrInvalidBadgeMonth) {
			t.Fatalf("month %q: err=%v; want ErrInvalidBadgeMonth", bad, err)
		}
	}

	// 365-day bilingual trivia catalog entries differ across days and locales
	enCards, _ := svc.GetMonthlyBadges(ctx, "fresh-stu", "Asia/Jakarta", "2026-01", "en")
	idCards, _ := svc.GetMonthlyBadges(ctx, "fresh-stu", "Asia/Jakarta", "2026-01", "id")
	if enCards[0].TriviaFact == enCards[1].TriviaFact {
		t.Fatalf("expected distinct trivia across days, got %q", enCards[0].TriviaFact)
	}
	if enCards[0].TriviaFact == idCards[0].TriviaFact {
		t.Fatalf("expected bilingual trivia difference between en and id, got %q", enCards[0].TriviaFact)
	}
	if !strings.Contains(enCards[0].TriviaTitle, "Star Fact #1") || !strings.Contains(idCards[0].TriviaTitle, "Fakta Bintang #1") {
		t.Fatalf("expected 365-day catalog titles, got en=%q id=%q", enCards[0].TriviaTitle, idCards[0].TriviaTitle)
	}

	// EvaluateDailyBadgeTier matrix
	tierCases := []struct {
		name string
		act  DailyActivity
		want int
	}{
		{"nothing", DailyActivity{}, BadgeTierLocked},
		{"below_base", DailyActivity{DailyOrbitCorrectCount: 4, DailyOrbitCompletedQuestions: 9}, BadgeTierLocked},
		{"base_5_correct", DailyActivity{DailyOrbitCorrectCount: 5}, BadgeTierBronze},
		{"base_completed", DailyActivity{DailyOrbitCompleted: true, DailyOrbitCorrectCount: 2}, BadgeTierBronze},
		{"silver_8_correct", DailyActivity{DailyOrbitCorrectCount: 8}, BadgeTierSilver},
		{"gold_10_correct", DailyActivity{DailyOrbitCorrectCount: 10}, BadgeTierGold},
		{"gold_supernova", DailyActivity{DailyOrbitCompleted: true, CompletedSuperNova: true}, BadgeTierGold},
		{"gold_astroquiz", DailyActivity{DailyOrbitCompletedQuestions: 10, CompletedAstroQuiz: true}, BadgeTierGold},
		{"holographic", DailyActivity{DailyOrbitCorrectCount: 5, CompletedSuperNova: true, CompletedStarDuel: true}, BadgeTierHolographic},
		{"no_base_blocks_higher", DailyActivity{CompletedSuperNova: true, CompletedStarDuel: true}, BadgeTierLocked},
	}
	for _, tc := range tierCases {
		if got := EvaluateDailyBadgeTier(tc.act); got != tc.want {
			t.Errorf("%s: got tier %d, want %d", tc.name, got, tc.want)
		}
	}

	// Monotonic AwardBadge / AwardBadgeFromActivity and rejections
	if _, err := svc.AwardBadge(ctx, "stu-a", "Asia/Jakarta", "2026-11-05", 5, "en"); !errors.Is(err, ErrInvalidBadgeTier) {
		t.Fatalf("expected ErrInvalidBadgeTier, got %v", err)
	}
	if _, err := svc.AwardBadge(ctx, "stu-a", "Asia/Jakarta", "2026-11-21", BadgeTierBronze, "en"); !errors.Is(err, ErrBadgeDateFuture) {
		t.Fatalf("expected ErrBadgeDateFuture, got %v", err)
	}
	if c, err := svc.AwardBadgeFromActivity(ctx, "stu-a", "Asia/Jakarta", "2026-11-05", DailyActivity{DailyOrbitCorrectCount: 2}, "en"); err != nil || c.Tier != BadgeTierLocked {
		t.Fatalf("below-base activity must stay locked: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadgeFromActivity(ctx, "stu-a", "Asia/Jakarta", "2026-11-05", DailyActivity{DailyOrbitCorrectCount: 8}, "en"); err != nil || c.Tier != BadgeTierSilver {
		t.Fatalf("silver award failed: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadge(ctx, "stu-a", "Asia/Jakarta", "2026-11-05", BadgeTierBronze, "en"); err != nil || c.Tier != BadgeTierSilver {
		t.Fatalf("lower-tier award must not downgrade silver: card=%+v err=%v", c, err)
	}
	if c, err := svc.AwardBadgeFromActivity(ctx, "stu-a", "Asia/Jakarta", "2026-11-20", DailyActivity{DailyOrbitCorrectCount: 5, CompletedSuperNova: true, CompletedStarDuel: true}, "en"); err != nil || c.Tier != BadgeTierHolographic {
		t.Fatalf("today holographic award failed: card=%+v err=%v", c, err)
	}
}

// TestShowcasePersistAcrossRestartPG verifies the Galaxy Showcase entry list
// is served from the durable shared store inside a fully isolated schema
// without ever reading or mutating public.shared_state.
func TestShowcasePersistAcrossRestartPG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	before := snapshotPublicShowcase(t, env.adminPool)
	t.Cleanup(func() {
		assertPublicShowcaseUnchanged(t, env.adminPool, before)
	})
	ctx := context.Background()

	svc1 := NewServiceWithPG(env.pool, nil)
	first := svc1.GetShowcase(ctx, 1)
	if len(first) == 0 {
		t.Fatalf("expected seeded showcase entries, got none")
	}
	var seeded []ShowcaseEntry
	found, err := svc1.store.LoadShared(ctx, showcaseScope, showcaseKey, &seeded)
	if err != nil || !found || !reflect.DeepEqual(seeded, svc1.showcase) {
		t.Fatalf("showcase seed not persisted: found=%t err=%v entries=%+v", found, err, seeded)
	}
	fixture := []ShowcaseEntry{{MaskedName: "Fixture P.", Grade: 1, StarPoints: 987}}
	if err := svc1.store.SaveShared(ctx, showcaseScope, showcaseKey, fixture); err != nil {
		t.Fatal(err)
	}
	// A fresh "process" must see the modified durable entry rather than seed.
	svc2 := NewServiceWithPG(env.pool, nil)
	second := svc2.GetShowcase(ctx, 1)
	if len(second) != 1 || second[0].MaskedName != "Fixture P." || second[0].StarPoints != 987 {
		t.Fatalf("durable showcase fixture lost: %+v", second)
	}
	if err := svc1.store.SaveShared(ctx, showcaseScope, showcaseKey, []ShowcaseEntry{}); err != nil {
		t.Fatal(err)
	}
	if got := svc2.GetShowcase(ctx, 1); len(got) != 0 {
		t.Fatalf("persisted empty showcase was replaced: %+v", got)
	}
}

func TestCalendarUsesStudentMonth(t *testing.T) {
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2027, 1, 31, 18, 0, 0, 0, time.UTC) })
	fx := reqguardtest.New(t, auth.Principal{ID: "stu-local", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	hdr := fx.BearerHeader(t, "stu-local")
	resp := api.Get("/api/v1/badges/calendar", hdr)
	if resp.Code != 200 || !strings.Contains(resp.Body.String(), "2027-02-01") {
		t.Fatalf("calendar: %d %.200s", resp.Code, resp.Body.String())
	}
	if bad := api.Get("/api/v1/badges/calendar?month=0000-01", hdr); bad.Code != 400 {
		t.Fatalf("year zero: %d", bad.Code)
	}
}
