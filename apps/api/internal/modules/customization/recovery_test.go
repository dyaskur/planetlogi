package customization

import (
	"errors"
	"testing"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

func TestBadgeRecoveryUsesLocalDateAndRejectsInvalidDatesWithoutDebit(t *testing.T) {
	ctx := t.Context()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "pilot", AstroCoins: 20})
	svc := NewService(ledger)
	// December 1 in Jakarta, November 30 in UTC.
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 30, 18, 0, 0, 0, time.UTC) })
	for _, tc := range []struct {
		date, timezone string
		want           error
	}{
		{"2026-11-31", "Asia/Jakarta", ErrInvalidBadgeDate},
		{"2026-11-5", "Asia/Jakarta", ErrInvalidBadgeDate},
		{"2026-12-02", "Asia/Jakarta", ErrBadgeDateFuture},
		{"2026-12-01", "Asia/Jakarta", ErrBadgeDateNotMissed},
		{"2026-12-01", "UTC", ErrBadgeDateFuture},
		{"2026-11-30", "UTC", ErrBadgeDateNotMissed},
		{"2026-10-31", "Asia/Jakarta", ErrBadgeDateTooOld},
		{"2026-09-30", "UTC", ErrBadgeDateTooOld},
	} {
		if _, err := svc.RecoverMissedBadge(ctx, "pilot", tc.timezone, tc.date, "id"); !errors.Is(err, tc.want) {
			t.Fatalf("RecoverMissedBadge(%s, %s): err=%v; want %v", tc.date, tc.timezone, err, tc.want)
		}
	}
	// Already-earned badges cannot be recovered or charged.
	if _, err := svc.AwardBadge(ctx, "pilot", "Asia/Jakarta", "2026-11-28", BadgeTierGold, "id"); err != nil {
		t.Fatalf("AwardBadge: %v", err)
	}
	if _, err := svc.RecoverMissedBadge(ctx, "pilot", "Asia/Jakarta", "2026-11-28", "id"); !errors.Is(err, ErrBadgeAlreadyEarned) {
		t.Fatalf("earned badge recovery: err=%v; want ErrBadgeAlreadyEarned", err)
	}

	// A wallet with exactly 20 AC can still recover a valid missed card after the rejections.
	card, err := svc.RecoverMissedBadge(ctx, "pilot", "Asia/Jakarta", "2026-11-30", "id")
	if err != nil || card.Date != "2026-11-30" || card.Tier != 1 || card.TierCode != "TIER_1" || card.TierName != "Perunggu" {
		t.Fatalf("valid recovery: card=%+v err=%v", card, err)
	}
	// Idempotent retry does not debit again.
	if retry, err := svc.RecoverMissedBadge(ctx, "pilot", "Asia/Jakarta", "2026-11-30", "id"); err != nil || retry.Tier != 1 {
		t.Fatalf("idempotent retry: card=%+v err=%v", retry, err)
	}
	if _, err := svc.RecoverMissedBadge(ctx, "pilot", "Asia/Jakarta", "2026-11-29", "id"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("second distinct recovery: err=%v; want insufficient funds", err)
	}

	// Year-rollover recovery window: on 2027-01-05, 2026-12-01 is allowed, 2026-11-30 is too old.
	yearLedger := economy.NewMemoryLedger(economy.Wallet{StudentID: "pilot2", AstroCoins: 20})
	yearSvc := NewService(yearLedger)
	yearSvc.SetClockForTest(func() time.Time { return time.Date(2027, 1, 5, 10, 0, 0, 0, time.UTC) })
	if _, err := yearSvc.RecoverMissedBadge(ctx, "pilot2", "UTC", "2026-11-30", "en"); !errors.Is(err, ErrBadgeDateTooOld) {
		t.Fatalf("year rollover 2026-11-30: err=%v; want ErrBadgeDateTooOld", err)
	}
	if c, err := yearSvc.RecoverMissedBadge(ctx, "pilot2", "UTC", "2026-12-01", "en"); err != nil || c.Tier != BadgeTierBronze {
		t.Fatalf("year rollover 2026-12-01: card=%+v err=%v", c, err)
	}
}
