package braingalaxy

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
)

func TestBrainGalaxyNoDoubleChargeAnd25MinServerLock(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-bg", AstroCoins: 10})
	svc := NewService(ledger)

	// 10:00 Asia/Jakarta (03:00 UTC) -> open for both school & individual
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	// First entry deducts 1 AC
	_, _, err := svc.EnterGame(ctx, "stu-bg", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatalf("first EnterGame failed: %v", err)
	}
	// Re-entering SAME game same day MUST NOT double-charge 1 AC!
	_, _, err = svc.EnterGame(ctx, "stu-bg", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatalf("second EnterGame failed: %v", err)
	}
	hb, err := svc.Heartbeat("stu-bg", "Asia/Jakarta", "orbit-pairs", 60)
	if err != nil || hb.UsedSec != 0 {
		t.Fatalf("client hint must not advance server time: hb=%+v err=%v", hb, err)
	}
	probe, _ := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-bg",
		Currency:       economy.CurrencyAC,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "bg-probe-1",
	})
	if probe.Wallet.AstroCoins != 10-1+1 {
		t.Fatalf("expected exactly 1 AC deducted for repeat same-day entry, wallet=%d", probe.Wallet.AstroCoins)
	}

	// Simulate 25 minutes passing on the SERVER clock (even if client sends negative/0 hint)
	for i := 0; i < 25; i++ {
		now = now.Add(60 * time.Second)
		hb, hbErr := svc.Heartbeat("stu-bg", "Asia/Jakarta", "orbit-pairs", -999)
		if i < 24 && hbErr != nil {
			t.Fatalf("unexpected lock at minute %d: %v", i+1, hbErr)
		}
		if i == 24 && (hbErr != ErrDailyLimitReached || !hb.IsLockedByTimer || hb.RemainingSec != 0) {
			t.Fatalf("expected hard lock at 25 min, got err=%v hb=%+v", hbErr, hb)
		}
	}

	// Entering another game after 25 min MUST be rejected
	if _, _, err := svc.EnterGame(ctx, "stu-bg", "Asia/Jakarta", "comet-blitz", "en"); err != ErrDailyLimitReached {
		t.Fatalf("expected ErrDailyLimitReached, got %v", err)
	}

	// Verify school operating hours (08:00-18:00): 19:00 local time (12:00 UTC) must be closed
	svc.SetParentLimit("stu-school", ParentLimitConfig{AccountType: "SCHOOL", DailyCapMin: 20})
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC) })
	if _, _, err := svc.EnterGame(ctx, "stu-school", "Asia/Jakarta", "orbit-pairs", "en"); err != ErrBrainGalaxyClosed {
		t.Fatalf("expected ErrBrainGalaxyClosed for school account at 19:00, got %v", err)
	}
}

func TestEntryUsesRequestedLocale(t *testing.T) {
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) })
	en, _, err := svc.EnterGame(context.Background(), "stu", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	id, _, err := svc.EnterGame(context.Background(), "stu", "Asia/Jakarta", "orbit-pairs", "id")
	if err != nil {
		t.Fatal(err)
	}
	if en.Title == id.Title || en.Description == id.Description {
		t.Fatalf("expected localized entry metadata: en=%+v id=%+v", en, id)
	}
}

func TestHeartbeatRetainsSubsecondElapsedTime(t *testing.T) {
	svc := NewService(nil)
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	if _, _, err := svc.EnterGame(context.Background(), "stu", "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 15; i++ {
		now = now.Add(100 * time.Millisecond)
		if _, err := svc.Heartbeat("stu", "Asia/Jakarta", "orbit-pairs", 0); err != nil {
			t.Fatal(err)
		}
	}
	now = now.Add(500 * time.Millisecond)
	hb, err := svc.Heartbeat("stu", "Asia/Jakarta", "orbit-pairs", 0)
	if err != nil || hb.UsedSec != 2 {
		t.Fatalf("expected 2 seconds, got %+v, %v", hb, err)
	}
}

func TestBrainGalaxyPersistsAcrossRestartPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (
			parent_account_id, login_id, password_hash, first_name, masked_display_name,
			grade, crew_code, brain_galaxy_daily_cap_sec, brain_galaxy_window_start, brain_galaxy_window_end
		)
		SELECT parent_account_id, 'bg-test-' || gen_random_uuid(), password_hash, 'BG Pilot', 'BG P.',
			2, left(replace(gen_random_uuid()::text, '-', ''), 9), 600, '09:30', '17:45'
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID)
	})
	if _, err := pool.Exec(ctx, `INSERT INTO student_wallets (student_id, astro_coins) VALUES ($1::uuid, 10) ON CONFLICT (student_id) DO UPDATE SET astro_coins = 10`, studentID); err != nil {
		t.Fatal(err)
	}

	// 09:15 Asia/Jakarta (02:15 UTC) MUST be closed when parent window starts at 09:30
	beforeOpen := time.Date(2026, 11, 27, 2, 15, 0, 0, time.UTC)
	svc1 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc1.SetClockForTest(func() time.Time { return beforeOpen })
	if _, _, err := svc1.EnterGame(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en"); err != ErrBrainGalaxyClosed {
		t.Fatalf("expected closed at 09:15 for 09:30 parent start, got %v", err)
	}

	// 10:00 Asia/Jakarta (03:00 UTC) -> open
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc1.SetClockForTest(func() time.Time { return now })

	hub1, err := svc1.GetHubContext(ctx, studentID, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetHubContext: %v", err)
	}
	if hub1.DailyCapSec != 600 {
		t.Fatalf("expected parent-configured 600s cap from PG, got %d", hub1.DailyCapSec)
	}
	if _, _, err := svc1.EnterGame(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatalf("EnterGame: %v", err)
	}
	now = now.Add(45 * time.Second)
	if _, err := svc1.HeartbeatContext(ctx, studentID, "Asia/Jakarta", "orbit-pairs", 0); err != nil {
		t.Fatalf("HeartbeatContext: %v", err)
	}
	if _, err := svc1.SubmitScoreContext(ctx, studentID, "Asia/Jakarta", "orbit-pairs", 125); err != nil {
		t.Fatalf("SubmitScoreContext: %v", err)
	}

	// Simulate process restart
	svc2 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc2.SetClockForTest(func() time.Time { return now })
	hub2, err := svc2.GetHubContext(ctx, studentID, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetHubContext after restart: %v", err)
	}
	if hub2.UsedSec != 45 || hub2.RemainingSec != 555 {
		t.Fatalf("expected persisted timer 45/555 after restart, got used=%d rem=%d", hub2.UsedSec, hub2.RemainingSec)
	}
	var foundOrbit bool
	for _, z := range hub2.Zones {
		if z.GameID == "orbit-pairs" {
			foundOrbit = true
			if !z.UnlockedToday || z.BestScore != 125 {
				t.Fatalf("expected unlocked=true best=125 after restart, got %+v", z)
			}
		}
	}
	if !foundOrbit {
		t.Fatal("orbit-pairs zone missing")
	}
}
