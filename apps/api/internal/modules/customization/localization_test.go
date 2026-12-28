package customization

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func TestDailyBadgeCardsLocalizedWithoutEnglishTierOrCategory(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC) })

	awards := []struct {
		date     string
		tier     int
		enName   string
		idName   string
		tierCode string
	}{
		{"2026-01-01", BadgeTierBronze, "Bronze", "Perunggu", "TIER_1"},
		{"2026-01-02", BadgeTierSilver, "Silver", "Perak", "TIER_2"},
		{"2026-01-03", BadgeTierGold, "Gold", "Emas", "TIER_3"},
		{"2026-01-04", BadgeTierHolographic, "Holographic", "Hologram", "TIER_4"},
	}
	expectedIDTier := map[string]string{}
	expectedENTier := map[string]string{}
	for day := 1; day <= 31; day++ {
		expectedIDTier[fmt.Sprintf("2026-01-%02d", day)] = "Terkunci"
		expectedENTier[fmt.Sprintf("2026-01-%02d", day)] = "Locked"
	}
	for _, award := range awards {
		if _, err := svc.AwardBadge(ctx, "pilot", "Asia/Jakarta", award.date, award.tier, "id"); err != nil {
			t.Fatalf("AwardBadge(%s, %d): %v", award.date, award.tier, err)
		}
		expectedIDTier[award.date] = award.idName
		expectedENTier[award.date] = award.enName
	}

	enCards, err := svc.GetMonthlyBadges(ctx, "pilot", "Asia/Jakarta", "2026-01", "en")
	if err != nil {
		t.Fatalf("GetMonthlyBadges(en): %v", err)
	}
	idCards, err := svc.GetMonthlyBadges(ctx, "pilot", "Asia/Jakarta", "2026-01", "id")
	if err != nil {
		t.Fatalf("GetMonthlyBadges(id): %v", err)
	}
	if len(enCards) != 31 || len(idCards) != 31 {
		t.Fatalf("expected 31 January cards in both locales, got en=%d id=%d", len(enCards), len(idCards))
	}
	englishTierNames := map[string]bool{
		"Locked": true, "Bronze": true, "Silver": true, "Gold": true, "Holographic": true,
	}
	for i := range idCards {
		enCard, idCard := enCards[i], idCards[i]
		if enCard.TierCode != idCard.TierCode {
			t.Fatalf("tier code mismatch on %s: en=%q id=%q", idCard.Date, enCard.TierCode, idCard.TierCode)
		}
		if want := tierCode(idCard.Tier); idCard.TierCode != want {
			t.Fatalf("card %s tierCode=%q, want %q for tier %d", idCard.Date, idCard.TierCode, want, idCard.Tier)
		}
		if idCard.TierName != expectedIDTier[idCard.Date] || englishTierNames[idCard.TierName] {
			t.Fatalf("card %s id tierName=%q, want Indonesian %q", idCard.Date, idCard.TierName, expectedIDTier[idCard.Date])
		}
		if enCard.TierName != expectedENTier[enCard.Date] {
			t.Fatalf("card %s en tierName=%q, want %q", enCard.Date, enCard.TierName, expectedENTier[enCard.Date])
		}
	}
	for _, award := range awards {
		got, err := svc.AwardBadge(ctx, "pilot", "Asia/Jakarta", award.date, award.tier, "id")
		if err != nil {
			t.Fatalf("re-award %s: %v", award.date, err)
		}
		if got.TierCode != award.tierCode || got.TierName != award.idName {
			t.Fatalf("re-award %s: code=%q name=%q, want %q/%q", award.date, got.TierCode, got.TierName, award.tierCode, award.idName)
		}
	}

	englishCategories := map[string]bool{
		"Space & Numbers": true, "Geometry": true, "Planets": true,
		"Fractions": true, "Patterns": true, "Speed": true,
	}
	indonesianCategories := map[string]bool{
		"Antariksa & Bilangan": true, "Geometri": true, "Planet": true,
		"Pecahan": true, "Pola": true, "Kecepatan": true,
	}
	seenIDCategories := map[string]bool{}
	for month := 1; month <= 12; month++ {
		monthPrefix := fmt.Sprintf("2026-%02d", month)
		enMonth, err := svc.GetMonthlyBadges(ctx, "pilot", "Asia/Jakarta", monthPrefix, "en")
		if err != nil {
			t.Fatalf("GetMonthlyBadges(en, %s): %v", monthPrefix, err)
		}
		idMonth, err := svc.GetMonthlyBadges(ctx, "pilot", "Asia/Jakarta", monthPrefix, "id")
		if err != nil {
			t.Fatalf("GetMonthlyBadges(id, %s): %v", monthPrefix, err)
		}
		if len(enMonth) != len(idMonth) {
			t.Fatalf("month %s length mismatch en=%d id=%d", monthPrefix, len(enMonth), len(idMonth))
		}
		for i := range idMonth {
			idCard, enCard := idMonth[i], enMonth[i]
			if idCard.Category == "" || englishCategories[idCard.Category] || !indonesianCategories[idCard.Category] {
				t.Fatalf("card %s id category=%q is not Indonesian", idCard.Date, idCard.Category)
			}
			if !englishCategories[enCard.Category] {
				t.Fatalf("card %s en category=%q is not English", enCard.Date, enCard.Category)
			}
			if englishTierNames[idMonth[i].TierName] {
				t.Fatalf("card %s id tierName leaked English %q", idCard.Date, idCard.TierName)
			}
			if idCard.TierCode != enCard.TierCode {
				t.Fatalf("card %s tierCode differs by locale: en=%q id=%q", idCard.Date, enCard.TierCode, idCard.TierCode)
			}
			seenIDCategories[idCard.Category] = true
		}
	}
	if len(seenIDCategories) != len(indonesianCategories) {
		t.Fatalf("expected all 6 Indonesian badge categories across 2026, saw %v", seenIDCategories)
	}
}
