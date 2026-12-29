package customization

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func TestAstroBuddyShowcaseAndBadgeRecovery(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-1", AstroCoins: 20, PilotLevel: 1})
	svc := NewService(ledger)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC) })

	// Showcase starts empty with zero hardcoded demo entries
	if empty, err := svc.GetShowcase(ctx, 1); err != nil || len(empty) != 0 {
		t.Fatalf("expected empty showcase initially, err=%v entries=%+v", err, empty)
	}

	// Register student profiles (stu-zero has 0 SP and must stay hidden; stu-g2 is Grade 2)
	svc.SetStudentShowcaseProfile("stu-1", "Raka", "Raka Santoso", 1, 29)
	svc.SetStudentShowcaseProfile("stu-2", "Maya", "Maya K.", 1, 68)
	svc.SetStudentShowcaseProfile("stu-zero", "Zero", "Zero S.", 1, 0)
	svc.SetStudentShowcaseProfile("stu-g2", "Siti", "siti@school.id", 2, 44)

	// Safe 2-part name and allowlist prevent arbitrary free text or invalid colors/shapes
	saved, err := svc.SaveBuddy(ctx, "stu-1", "Raka", AstroBuddyConfig{
		Adjective:    "BadFreeText",
		BodyShape:    "star",
		ColorHex:     "#22d3ee",
		HornsStyle:   "invalid",
		EyesStyle:    "starry",
		MouthStyle:   "smile",
		FullName:     "Hacked Free Text Name",
		AvatarPackID: "bad_pack",
		AvatarItemID: "bad_item",
	})
	if err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}
	if saved.FullName != "Starry Raka" || saved.ColorHex != "#22D3EE" || saved.HornsStyle != "antennae" || saved.AvatarPackID != "space_pets" || saved.AvatarItemID != "astro_fox" {
		t.Fatalf("unexpected sanitized buddy: %+v", saved)
	}
	if _, err := svc.SaveBuddy(ctx, "stu-2", "Maya", AstroBuddyConfig{Adjective: "Cosmic", BodyShape: "round", ColorHex: "#FBBF24", HornsStyle: "halo"}); err != nil {
		t.Fatalf("SaveBuddy stu-2: %v", err)
	}
	if _, err := svc.SaveBuddy(ctx, "stu-zero", "Zero", AstroBuddyConfig{Adjective: "Turbo", BodyShape: "cube", ColorHex: "#10B981"}); err != nil {
		t.Fatalf("SaveBuddy stu-zero: %v", err)
	}
	if _, err := svc.SaveBuddy(ctx, "stu-g2", "Siti", AstroBuddyConfig{Adjective: "Nova", BodyShape: "pear", ColorHex: "#EC4899"}); err != nil {
		t.Fatalf("SaveBuddy stu-g2: %v", err)
	}

	// Grade 1 showcase returns real saved buddies with >=1 SP, sorted descending, masked names only
	entries, err := svc.GetShowcase(ctx, 1)
	if err != nil {
		t.Fatalf("GetShowcase(1): %v", err)
	}
	if len(entries) != 2 {
		t.Fatalf("expected 2 grade-1 showcase entries (>0 SP), got %d: %+v", len(entries), entries)
	}
	if entries[0].Rank != 1 || entries[0].MaskedName != "Maya K." || entries[0].StarPoints != 68 || entries[0].Buddy.FullName != "Cosmic Maya" {
		t.Fatalf("unexpected rank 1 entry: %+v", entries[0])
	}
	if entries[1].Rank != 2 || entries[1].MaskedName != "Raka S." || entries[1].StarPoints != 29 || entries[1].Buddy.FullName != "Starry Raka" {
		t.Fatalf("unexpected rank 2 entry: %+v", entries[1])
	}
	// Grade 2 email masked_display_name is never leaked
	g2, err := svc.GetShowcase(ctx, 2)
	if err != nil || len(g2) != 1 || g2[0].MaskedName != "Siti P." || strings.Contains(g2[0].MaskedName, "@") {
		t.Fatalf("unexpected grade-2 showcase entry: err=%v entries=%+v", err, g2)
	}
	// Out-of-range grade returns empty list cleanly
	if bad, err := svc.GetShowcase(ctx, 99); err != nil || len(bad) != 0 {
		t.Fatalf("expected empty list for grade 99, err=%v entries=%+v", err, bad)
	}

	// Recover missed badge deducts 20 AC idempotently
	if _, err := svc.RecoverMissedBadge(ctx, "stu-1", "Asia/Jakarta", "2026-11-10", "en"); err != nil {
		t.Fatalf("expected recovery to succeed: %v", err)
	}
	if _, err := svc.RecoverMissedBadge(ctx, "stu-1", "Asia/Jakarta", "2026-11-10", "en"); err != nil {
		t.Fatalf("idempotent recovery failed: %v", err)
	}
	if _, err := svc.RecoverMissedBadge(ctx, "stu-1", "Asia/Jakarta", "2026-11-11", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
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
			Category    map[string]string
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
			if strings.TrimSpace(day.Category[locale]) == "" || strings.TrimSpace(day.Title[locale]) == "" || strings.TrimSpace(day.Fact[locale]) == "" {
				t.Errorf("badge day %d is missing %s category or trivia", day.DayOfYear, locale)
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

// TestShowcasePersistAcrossRestartPG verifies Galaxy Showcase reads real
// student Astro Buddy creations and live wallet SP across restarts without
// ever serving legacy static shared_state entries or mutating public.shared_state.
func TestShowcasePersistAcrossRestartPG(t *testing.T) {
	env := newIsolatedPGTestEnv(t)
	before := snapshotPublicShowcase(t, env.adminPool)
	t.Cleanup(func() {
		assertPublicShowcaseUnchanged(t, env.adminPool, before)
	})
	ctx := context.Background()

	svc1 := NewServiceWithPG(env.pool, nil)
	// Legacy shared_state showcase row must be completely ignored.
	legacy := []ShowcaseEntry{{MaskedName: "Fake S.", Grade: 1, StarPoints: 999}}
	if err := svc1.store.SaveShared(ctx, "showcase", "entries", legacy); err != nil {
		t.Fatal(err)
	}
	if got, err := svc1.GetShowcase(ctx, 1); err != nil || len(got) != 0 {
		t.Fatalf("expected empty showcase ignoring legacy shared_state, err=%v got=%+v", err, got)
	}

	studentID := env.createStudentProfile(t, "Raka", "Raka S.", 1, 15, 25)
	if _, err := svc1.SaveBuddy(ctx, studentID, "Raka", AstroBuddyConfig{
		BodyShape:    "star",
		ColorHex:     "#EC4899",
		HornsStyle:   "halo",
		EyesStyle:    "starry",
		MouthStyle:   "grin",
		Adjective:    "Cosmic",
		AvatarPackID: "astro_dinos",
		AvatarItemID: "cosmic_rex",
	}); err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}

	// SaveBuddy writes the sanitized copy to the profile row as well as customization state.
	var profileName, profilePack, profileItem string
	var profileBuddy []byte
	if err := env.pool.QueryRow(ctx, `
		SELECT astro_buddy_name, avatar_pack_id, avatar_item_id, astro_buddy_config
		FROM student_profiles WHERE id = $1::uuid
	`, studentID).Scan(&profileName, &profilePack, &profileItem, &profileBuddy); err != nil {
		t.Fatalf("read saved profile buddy: %v", err)
	}
	var savedProfileCfg AstroBuddyConfig
	if err := json.Unmarshal(profileBuddy, &savedProfileCfg); err != nil {
		t.Fatalf("decode saved profile buddy: %v", err)
	}
	if profileName != "Cosmic Raka" || profilePack != "astro_dinos" || profileItem != "cosmic_rex" ||
		savedProfileCfg.FullName != "Cosmic Raka" || savedProfileCfg.BodyShape != "star" || savedProfileCfg.ColorHex != "#EC4899" {
		t.Fatalf("profile buddy copy mismatch: name=%q pack=%q item=%q cfg=%+v", profileName, profilePack, profileItem, savedProfileCfg)
	}

	// Update live SP in student_wallets and read from a fresh service instance.
	if _, err := env.pool.Exec(ctx, `UPDATE student_wallets SET total_sp = 77 WHERE student_id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	svc2 := NewServiceWithPG(env.pool, nil)
	got, err := svc2.GetShowcase(ctx, 1)
	if err != nil {
		t.Fatalf("GetShowcase across restart: %v", err)
	}
	if len(got) != 1 || got[0].MaskedName != "Raka S." || got[0].StarPoints != 77 || got[0].Buddy.FullName != "Cosmic Raka" || got[0].Buddy.ColorHex != "#EC4899" {
		t.Fatalf("unexpected persisted real showcase entry: %+v", got)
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

func TestShowcaseCapsAndRanksSavedCreations(t *testing.T) {
	svc := NewService(nil)
	ctx := t.Context()
	for i := 0; i < 55; i++ {
		id := fmt.Sprintf("student-%02d", i)
		grade := 1 + i%6
		svc.SetStudentShowcaseProfile(id, "Reader", "Reader S.", grade, int64(100+i))
		if _, err := svc.SaveBuddy(ctx, id, "Reader", AstroBuddyConfig{
			Adjective: "Cosmic", BodyShape: "star", ColorHex: "#22D3EE",
		}); err != nil {
			t.Fatalf("SaveBuddy(%s): %v", id, err)
		}
	}
	all, err := svc.GetShowcase(ctx, 0)
	if err != nil {
		t.Fatalf("GetShowcase(0): %v", err)
	}
	if len(all) != maxShowcaseEntries {
		t.Fatalf("showcase returned %d entries; want cap %d", len(all), maxShowcaseEntries)
	}
	for i, entry := range all {
		if entry.Rank != i+1 {
			t.Fatalf("entry %d rank = %d; want %d", i, entry.Rank, i+1)
		}
		if i > 0 && all[i-1].StarPoints < entry.StarPoints {
			t.Fatalf("showcase not sorted descending at %d: %+v", i, all)
		}
	}
	gradeOne, err := svc.GetShowcase(ctx, 1)
	if err != nil {
		t.Fatalf("GetShowcase(1): %v", err)
	}
	if len(gradeOne) != 10 {
		t.Fatalf("grade-1 showcase returned %d entries; want 10", len(gradeOne))
	}
	for _, entry := range gradeOne {
		if entry.Grade != 1 {
			t.Fatalf("grade-1 filter leaked grade %d: %+v", entry.Grade, entry)
		}
	}
}

func TestShowcaseNeverPublishesPrivateProfileOrFreeText(t *testing.T) {
	svc := NewService(nil)
	svc.SetStudentShowcaseProfile("private-id", "Private", "Ayu Lestari", 1, 5)
	svc.SetStudentShowcaseProfile("other-id", "Tel08123456789", "person@example.org", 1, 4)
	for _, id := range []string{"private-id", "other-id"} {
		_, err := svc.SaveBuddy(t.Context(), id, "Private", AstroBuddyConfig{
			Adjective: "private@example.org", FullName: "Private Lestari", EyesStyle: "08123456789",
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	entries, err := svc.GetShowcase(t.Context(), 1)
	if err != nil || len(entries) != 2 {
		t.Fatalf("showcase = %+v, err = %v", entries, err)
	}
	if entries[0].MaskedName != "Ayu L." || entries[0].Buddy.FullName != "Starry Ayu" || entries[1].MaskedName != "Pilot P." {
		t.Fatalf("unsafe public names: %+v", entries)
	}
	raw, err := json.Marshal(entries)
	if err != nil {
		t.Fatal(err)
	}
	for _, private := range []string{"private-id", "other-id", "Private", "Lestari", "@", "08123456789"} {
		if bytes.Contains(raw, []byte(private)) {
			t.Errorf("showcase exposed %q", private)
		}
	}
}

func TestHasSavedBuddy(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	saved, err := svc.HasSavedBuddy(ctx, "student")
	if err != nil || saved {
		t.Fatalf("default Buddy must not count as saved: saved=%v err=%v", saved, err)
	}
	if _, err := svc.SaveBuddy(ctx, "student", "Raka", AstroBuddyConfig{}); err != nil {
		t.Fatal(err)
	}
	saved, err = svc.HasSavedBuddy(ctx, "student")
	if err != nil || !saved {
		t.Fatalf("saved Buddy must count as saved: saved=%v err=%v", saved, err)
	}
	other, err := svc.HasSavedBuddy(ctx, "other")
	if err != nil || other {
		t.Fatalf("saved state must be student-scoped: saved=%v err=%v", other, err)
	}
}
