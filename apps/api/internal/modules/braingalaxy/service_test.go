package braingalaxy

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
)

func intPtr(v int) *int    { return &v }
func boolPtr(v bool) *bool { return &v }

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
		if i == 24 && (!errors.Is(hbErr, ErrDailyLimitReached) || !hb.IsLockedByTimer || hb.RemainingSec != 0) {
			t.Fatalf("expected hard lock at 25 min, got err=%v hb=%+v", hbErr, hb)
		}
	}

	// Entering another game after 25 min MUST be rejected
	if _, _, err := svc.EnterGame(ctx, "stu-bg", "Asia/Jakarta", "comet-blitz", "en"); !errors.Is(err, ErrDailyLimitReached) {
		t.Fatalf("expected ErrDailyLimitReached, got %v", err)
	}

	// Verify school operating hours (08:00-18:00): 19:00 local time (12:00 UTC) must be closed
	svc.SetParentLimit("stu-school", ParentLimitConfig{AccountType: "SCHOOL", DailyCapMin: 20})
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC) })
	if _, _, err := svc.EnterGame(ctx, "stu-school", "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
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

func TestHeartbeatRetainsSubsecondElapsedTimeAndMicroSessions(t *testing.T) {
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

	// Four 400ms enter/exit micro-sessions add 1.6s -> total 3.6s -> usedSec=3
	ctx := context.Background()
	for i := 0; i < 4; i++ {
		enter, err := svc.EnterGameWithSession(ctx, "stu", "Asia/Jakarta", "orbit-pairs", "en")
		if err != nil {
			t.Fatal(err)
		}
		now = now.Add(400 * time.Millisecond)
		if _, err := svc.ExitSessionContext(ctx, "stu", "Asia/Jakarta", enter.SessionID); err != nil {
			t.Fatal(err)
		}
	}
	hub, err := svc.GetHubContext(ctx, "stu", "Asia/Jakarta", "en")
	if err != nil || hub.UsedSec != 3 {
		t.Fatalf("expected 3s accumulated across micro-sessions, got %+v err=%v", hub, err)
	}
}

func TestExitAndReentryReconciliation(t *testing.T) {
	ctx := context.Background()
	svc := NewService(economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-exit", AstroCoins: 10}))
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) // 10:00 WIB
	svc.SetClockForTest(func() time.Time { return now })

	s1, err := svc.EnterGameWithSession(ctx, "stu-exit", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(30 * time.Second)
	ex, err := svc.ExitSessionContext(ctx, "stu-exit", "Asia/Jakarta", s1.SessionID)
	if err != nil {
		t.Fatalf("ExitSessionContext failed: %v", err)
	}
	if ex.UsedSec != 30 || !ex.SessionClosed || ex.CloseReason != "EXIT" {
		t.Fatalf("unexpected exit result: %+v", ex)
	}

	// Waiting 5 minutes on the hub MUST NOT advance usedSec
	now = now.Add(5 * time.Minute)
	hub, err := svc.GetHubContext(ctx, "stu-exit", "Asia/Jakarta", "en")
	if err != nil || hub.UsedSec != 30 || hub.ActiveSession != nil {
		t.Fatalf("expected hub to stay at 30s with no active session, got %+v err=%v", hub, err)
	}

	// Re-enter orbit-pairs, play 20s, then directly enter comet-blitz without calling exit
	if _, err := svc.EnterGameWithSession(ctx, "stu-exit", "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatal(err)
	}
	now = now.Add(20 * time.Second)
	s3, err := svc.EnterGameWithSession(ctx, "stu-exit", "Asia/Jakarta", "comet-blitz", "en")
	if err != nil {
		t.Fatal(err)
	}
	if s3.Heartbeat.UsedSec != 50 {
		t.Fatalf("expected prior active session reconciled to 50s on re-entry, got %+v", s3.Heartbeat)
	}
}

func TestIdlePolicyAndHubPollDoesNotExtendLastSeen(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) // 10:00 WIB
	svc.SetClockForTest(func() time.Time { return now })

	s1, err := svc.EnterGameWithSession(ctx, "stu-idle", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	// Hub poll at +90s reconciles 90s WITHOUT extending last_seen_at
	now = now.Add(90 * time.Second)
	hub1, err := svc.GetHubContext(ctx, "stu-idle", "Asia/Jakarta", "en")
	if err != nil || hub1.UsedSec != 90 || hub1.ActiveSession == nil {
		t.Fatalf("expected active session at 90s, got %+v err=%v", hub1, err)
	}
	// Hub poll at +150s (60s later, 150s since start) caps at 120s and closes IDLE_TIMEOUT
	now = now.Add(60 * time.Second)
	hub2, err := svc.GetHubContext(ctx, "stu-idle", "Asia/Jakarta", "en")
	if err != nil || hub2.UsedSec != 120 || hub2.ActiveSession != nil {
		t.Fatalf("expected idle close at 120s, got %+v err=%v", hub2, err)
	}
	// Confirm closeReason via idempotent heartbeat
	hbOld, err := svc.HeartbeatSessionContext(ctx, "stu-idle", "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: s1.SessionID})
	if err != nil || !hbOld.SessionClosed || hbOld.CloseReason != "IDLE_TIMEOUT" {
		t.Fatalf("expected IDLE_TIMEOUT on closed session, got %+v err=%v", hbOld, err)
	}

	// Sleeping 10 minutes between live heartbeats credits at most 120s
	now = now.Add(5 * time.Minute)
	s2, err := svc.EnterGameWithSession(ctx, "stu-idle", "Asia/Jakarta", "rule-switcher", "en")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(10 * time.Minute)
	hb2, err := svc.HeartbeatSessionContext(ctx, "stu-idle", "Asia/Jakarta", "rule-switcher", HeartbeatOptions{SessionID: s2.SessionID})
	if err != nil || hb2.UsedSec != 240 || !hb2.SessionClosed || hb2.CloseReason != "IDLE_TIMEOUT" {
		t.Fatalf("expected 120s idle cap (total 240s) + IDLE_TIMEOUT, got %+v err=%v", hb2, err)
	}
}

func TestWindowCloseAndClosedToOpenRecovery(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	// 2026-11-27 19:59:30 Asia/Jakarta = 12:59:30 UTC (30s before 20:00 close)
	now := time.Date(2026, 11, 27, 12, 59, 30, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	s1, err := svc.EnterGameWithSession(ctx, "stu-win", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	// Cross 20:00 close to 20:00:30
	now = now.Add(60 * time.Second)
	hb, err := svc.HeartbeatSessionContext(ctx, "stu-win", "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: s1.SessionID})
	if !errors.Is(err, ErrBrainGalaxyClosed) {
		t.Fatalf("expected ErrBrainGalaxyClosed for periodic heartbeat after close, got %v", err)
	}
	if hb.UsedSec != 30 || !hb.SessionClosed || hb.CloseReason != "WINDOW_CLOSED" {
		t.Fatalf("expected 30s reconciled up to 20:00 window close, got %+v", hb)
	}

	// Retry final/exit sync at 20:05:00 MUST return 200 idempotently
	now = now.Add(270 * time.Second)
	retry, err := svc.HeartbeatSessionContext(ctx, "stu-win", "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: s1.SessionID, IsFinal: true})
	if err != nil {
		t.Fatalf("expected idempotent final retry after close, got %v", err)
	}
	if retry.UsedSec != 30 || !retry.SessionClosed || retry.CloseReason != "WINDOW_CLOSED" || retry.CurrentIsOpen {
		t.Fatalf("unexpected retry result: %+v", retry)
	}

	// Next morning 08:00 WIB (01:00 UTC) -> open with fresh 1500s
	now = time.Date(2026, 11, 28, 1, 0, 0, 0, time.UTC)
	hub, err := svc.GetHubContext(ctx, "stu-win", "Asia/Jakarta", "en")
	if err != nil || !hub.IsOpen || hub.UsedSec != 0 || hub.RemainingSec != 1500 {
		t.Fatalf("expected reopened next day hub, got %+v err=%v", hub, err)
	}
}

func TestMidnightRolloverLateHeartbeatAndRetry(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	svc.SetEnforceHours(false)

	// Subcase 1: failed final heartbeat retried next day reconciles ONLY yesterday
	now := time.Date(2026, 11, 27, 16, 59, 40, 0, time.UTC) // 23:59:40 WIB
	svc.SetClockForTest(func() time.Time { return now })
	s1, err := svc.EnterGameWithSession(ctx, "stu-mid1", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(50 * time.Second) // 2026-11-28 00:00:30 WIB
	res, err := svc.HeartbeatSessionContext(ctx, "stu-mid1", "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: s1.SessionID, IsFinal: true})
	if err != nil {
		t.Fatalf("expected midnight retry to succeed, got %v", err)
	}
	if res.SessionDate != "2026-11-27" || res.UsedSec != 20 || res.CloseReason != "DAY_ROLLOVER" {
		t.Fatalf("expected 20s reconciled onto 2026-11-27, got %+v", res)
	}
	if res.CurrentLocalDate != "2026-11-28" || res.CurrentUsedSec != 0 || res.CurrentRemainingSec != 1500 {
		t.Fatalf("expected 2026-11-28 untouched, got %+v", res)
	}
	// Repeating retry stays idempotent
	res2, err := svc.ExitSessionContext(ctx, "stu-mid1", "Asia/Jakarta", s1.SessionID)
	if err != nil || res2.UsedSec != 20 || res2.CurrentUsedSec != 0 {
		t.Fatalf("expected idempotent retry, got %+v err=%v", res2, err)
	}

	// Subcase 2: late in-flight periodic heartbeat for yesterday's session after today's starts
	now = time.Date(2026, 11, 27, 16, 59, 40, 0, time.UTC)
	oldSess, err := svc.EnterGameWithSession(ctx, "stu-mid2", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(30 * time.Second) // 2026-11-28 00:00:10 WIB
	newSess, err := svc.EnterGameWithSession(ctx, "stu-mid2", "Asia/Jakarta", "comet-blitz", "en")
	if err != nil {
		t.Fatal(err)
	}
	if newSess.SessionDate != "2026-11-28" || newSess.Heartbeat.UsedSec != 0 {
		t.Fatalf("expected new session on 2026-11-28 with 0s used, got %+v", newSess)
	}
	now = now.Add(15 * time.Second) // 2026-11-28 00:00:25 WIB
	stale, err := svc.HeartbeatSessionContext(ctx, "stu-mid2", "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: oldSess.SessionID})
	if err != nil {
		t.Fatalf("stale heartbeat should return 200 safe no-op, got %v", err)
	}
	if !stale.SessionClosed || stale.CloseReason != "DAY_ROLLOVER" || stale.UsedSec != 20 || stale.CurrentUsedSec != 0 {
		t.Fatalf("expected stale heartbeat to preserve day1=20s day2=0s, got %+v", stale)
	}
	hub2, err := svc.GetHubContext(ctx, "stu-mid2", "Asia/Jakarta", "en")
	if err != nil || hub2.ActiveSession == nil || hub2.ActiveSession.SessionID != newSess.SessionID {
		t.Fatalf("expected new session to remain active, got %+v err=%v", hub2, err)
	}
}

func TestParentWindowIntersectionEmptyWindowAndZeroCap(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)

	// Widening parent window (06:00-22:00) MUST clamp to Individual base (08:00-20:00)
	svc.SetParentLimit("stu-wide", ParentLimitConfig{AccountType: "INDIVIDUAL", DailyCapMin: 25, StartHour: 6, EndHour: 22, HasWindow: true})
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 0, 30, 0, 0, time.UTC) }) // 07:30 WIB
	if _, err := svc.EnterGameWithSession(ctx, "stu-wide", "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
		t.Fatalf("expected 07:30 clamped closed, got %v", err)
	}
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 13, 0, 0, 0, time.UTC) }) // 20:00 WIB
	if _, err := svc.EnterGameWithSession(ctx, "stu-wide", "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
		t.Fatalf("expected 20:00 clamped closed, got %v", err)
	}

	// Inverted / equal windows -> empty window, closed all day
	svc.SetParentLimit("stu-inv", ParentLimitConfig{AccountType: "INDIVIDUAL", DailyCapMin: 25, StartHour: 18, EndHour: 8, HasWindow: true})
	svc.SetParentLimit("stu-eq", ParentLimitConfig{AccountType: "INDIVIDUAL", DailyCapMin: 25, StartHour: 12, EndHour: 12, HasWindow: true})
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) }) // 10:00 WIB
	for _, sid := range []string{"stu-inv", "stu-eq"} {
		hub, _ := svc.GetHubContext(ctx, sid, "Asia/Jakarta", "en")
		if hub.IsOpen {
			t.Fatalf("expected empty window closed for %s, got %+v", sid, hub)
		}
		if _, err := svc.EnterGameWithSession(ctx, sid, "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
			t.Fatalf("expected closed for %s, got %v", sid, err)
		}
	}

	// 0-minute cap -> locked immediately
	svc.SetParentLimit("stu-zero", ParentLimitConfig{AccountType: "INDIVIDUAL", DailyCapMin: 0})
	hub, _ := svc.GetHubContext(ctx, "stu-zero", "Asia/Jakarta", "en")
	if !hub.IsLockedByTimer || hub.RemainingSec != 0 {
		t.Fatalf("expected locked at 0m cap, got %+v", hub)
	}
	if _, err := svc.EnterGameWithSession(ctx, "stu-zero", "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrDailyLimitReached) {
		t.Fatalf("expected ErrDailyLimitReached for 0m cap, got %v", err)
	}
}

func TestCompensatingRefundOnCommitFailure(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-refund", AstroCoins: 10})
	svc := NewService(ledger)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) })

	svc.mem.SetFailNextCommitForTest(errors.New("simulated commit outage"))
	if _, err := svc.EnterGameWithSession(ctx, "stu-refund", "Asia/Jakarta", "orbit-pairs", "en"); err == nil {
		t.Fatal("expected EnterGameWithSession failure")
	}

	// Verify compensating +1 AC refund restored wallet to 10 AC and game is not unlocked
	probe, _ := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-refund",
		Currency:       economy.CurrencyAC,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "refund-probe-1",
	})
	if probe.Wallet.AstroCoins != 11 {
		t.Fatalf("expected wallet refunded to 10 AC (11 after probe), got %d", probe.Wallet.AstroCoins)
	}
	hub, _ := svc.GetHubContext(ctx, "stu-refund", "Asia/Jakarta", "en")
	for _, z := range hub.Zones {
		if z.GameID == "orbit-pairs" && z.UnlockedToday {
			t.Fatal("game must not be unlocked after failed commit")
		}
	}

	// Retry succeeds and debits exactly 1 AC (11 -> 10)
	if _, err := svc.EnterGameWithSession(ctx, "stu-refund", "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatalf("retry EnterGameWithSession failed: %v", err)
	}
	probe2, _ := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-refund",
		Currency:       economy.CurrencyAC,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "refund-probe-2",
	})
	if probe2.Wallet.AstroCoins != 11 {
		t.Fatalf("expected 1 AC debited on retry (10+1=11), got %d", probe2.Wallet.AstroCoins)
	}
}

func TestAuthoritativeScoreVerificationAllGamesAndTampering(t *testing.T) {
	// Cross-language golden vectors matching packages/brain-games/src/index.test.ts
	if got := generateFlexRound(0, 42); got.Rule != "CYAN" || got.Number != 16 || got.Color != "amber" || got.ExpectedAccept {
		t.Fatalf("flex golden vector (0, 42) mismatch: %+v", got)
	}
	if got := generateSpeedRound(0, 42); got.LeftVal != 19 || got.RightVal != 21 || got.Winner != "right" {
		t.Fatalf("speed golden vector (0, 42) mismatch: %+v", got)
	}
	if got := generateBalancePuzzle(0, 42); got.TargetWeight != 10 {
		t.Fatalf("balance golden vector (0, 42) mismatch: %+v", got)
	}
	if got := generatePathfinderLevel(0, 42); got.TargetSum != 32 || got.Tiles[0] != 8 || got.Tiles[2] != 11 || got.Tiles[3] != 13 {
		t.Fatalf("pathfinder golden vector (0, 42) mismatch: %+v", got)
	}
	if got := generateFlexRound(1, 731); got.Rule != "EVEN" || got.Number != 19 || got.Color != "amber" || got.ExpectedAccept {
		t.Fatalf("flex golden vector (1, 731) mismatch: %+v", got)
	}
	if got := generateSpeedRound(2, 731); got.LeftVal != 13 || got.RightVal != 19 || got.Winner != "right" {
		t.Fatalf("speed golden vector (2, 731) mismatch: %+v", got)
	}
	if got := generateBalancePuzzle(1, 731); got.TargetWeight != 10 {
		t.Fatalf("balance golden vector (1, 731) mismatch: %+v", got)
	}
	if got := generatePathfinderLevel(2, 731); got.TargetSum != 38 || got.Tiles[0] != 10 || got.Tiles[2] != 13 || got.Tiles[3] != 15 {
		t.Fatalf("pathfinder golden vector (2, 731) mismatch: %+v", got)
	}

	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	// 1. orbit-pairs
	eMem, err := svc.EnterGameWithSession(ctx, "stu-score", "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	memMoves := []GameMove{{Kind: "memory_pair", Board: intPtr(0), FirstID: "p0-a", SecondID: "p0-b"}}
	if res, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "orbit-pairs", eMem.SessionID, memMoves); err != nil || res.Score != 25 {
		t.Fatalf("orbit-pairs score failed: %+v err=%v", res, err)
	}
	// Duplicate pair rejected
	dupMoves := append(memMoves, memMoves[0])
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "orbit-pairs", eMem.SessionID, dupMoves); !errors.Is(err, ErrInvalidScoreProof) {
		t.Fatalf("expected duplicate memory pair rejected, got %v", err)
	}

	// 2. rule-switcher
	eFlex, err := svc.EnterGameWithSession(ctx, "stu-score", "Asia/Jakarta", "rule-switcher", "en")
	if err != nil {
		t.Fatal(err)
	}
	flexRound := generateFlexRound(0, eFlex.Seed)
	flexMoves := []GameMove{{Kind: "flex_answer", Round: intPtr(0), Accept: boolPtr(flexRound.ExpectedAccept)}}
	if res, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "rule-switcher", eFlex.SessionID, flexMoves); err != nil || res.Score != 15 {
		t.Fatalf("rule-switcher score failed: %+v err=%v", res, err)
	}
	// Missing sessionId & wrong gameId & foreign student rejected
	if _, err := svc.SubmitScoreContext(ctx, "stu-score", "Asia/Jakarta", "rule-switcher", 9999); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("expected ErrInvalidSession without sessionId, got %v", err)
	}
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "comet-blitz", eFlex.SessionID, flexMoves); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("expected ErrInvalidSession for mismatched gameId, got %v", err)
	}
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-other", "Asia/Jakarta", "rule-switcher", eFlex.SessionID, flexMoves); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for foreign student, got %v", err)
	}

	// 3. comet-blitz
	eSpd, err := svc.EnterGameWithSession(ctx, "stu-score", "Asia/Jakarta", "comet-blitz", "en")
	if err != nil {
		t.Fatal(err)
	}
	spd := generateSpeedRound(0, eSpd.Seed)
	if res, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "comet-blitz", eSpd.SessionID, []GameMove{{Kind: "speed_pick", Round: intPtr(0), Side: spd.Winner}}); err != nil || res.Score != 20 {
		t.Fatalf("comet-blitz score failed: %+v err=%v", res, err)
	}
	// Excessive move rate rejected
	tooMany := make([]GameMove, 50)
	for i := range tooMany {
		tooMany[i] = GameMove{Kind: "speed_pick", Round: intPtr(i), Side: "left"}
	}
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "comet-blitz", eSpd.SessionID, tooMany); !errors.Is(err, ErrInvalidScoreProof) {
		t.Fatalf("expected excessive move rate rejected, got %v", err)
	}

	// 4. balance-scale
	eBal, err := svc.EnterGameWithSession(ctx, "stu-score", "Asia/Jakarta", "balance-scale", "en")
	if err != nil {
		t.Fatal(err)
	}
	bal := generateBalancePuzzle(0, eBal.Seed)
	weights := make([]int, 0)
	rem := bal.TargetWeight
	for rem >= 10 {
		weights = append(weights, 10)
		rem -= 10
	}
	if rem > 0 {
		weights = append(weights, rem)
	}
	if res, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "balance-scale", eBal.SessionID, []GameMove{{Kind: "balance_solve", Level: intPtr(0), Weights: weights}}); err != nil || res.Score != 30 {
		t.Fatalf("balance-scale score failed: %+v err=%v", res, err)
	}
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "balance-scale", eBal.SessionID, []GameMove{{Kind: "balance_solve", Level: intPtr(0), Weights: []int{99}}}); !errors.Is(err, ErrInvalidScoreProof) {
		t.Fatalf("expected invalid balance weight rejected, got %v", err)
	}

	// 5. star-pathfinder + closed-session score finalization
	ePath, err := svc.EnterGameWithSession(ctx, "stu-score", "Asia/Jakarta", "star-pathfinder", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "star-pathfinder", ePath.SessionID, []GameMove{{Kind: "pathfinder_solve", Level: intPtr(0), TileIndices: []int{0, 0, 2}}}); !errors.Is(err, ErrInvalidScoreProof) {
		t.Fatalf("expected duplicate tile index rejected, got %v", err)
	}
	now = now.Add(5 * time.Second)
	if _, err := svc.ExitSessionContext(ctx, "stu-score", "Asia/Jakarta", ePath.SessionID); err != nil {
		t.Fatal(err)
	}
	validPath := []GameMove{{Kind: "pathfinder_solve", Level: intPtr(0), TileIndices: []int{0, 2, 3}}}
	res1, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "star-pathfinder", ePath.SessionID, validPath)
	if err != nil || res1.Score != 35 || !res1.IsNewRecord {
		t.Fatalf("star-pathfinder closed-session score failed: %+v err=%v", res1, err)
	}
	// Retry after finalization with extra moves MUST return the frozen 35
	extraPath := append(validPath, GameMove{Kind: "pathfinder_solve", Level: intPtr(1), TileIndices: []int{0, 2, 3}})
	res2, err := svc.SubmitScoreWithProof(ctx, "stu-score", "Asia/Jakarta", "star-pathfinder", ePath.SessionID, extraPath)
	if err != nil || res2.Score != 35 || res2.IsNewRecord {
		t.Fatalf("expected finalized score frozen at 35, got %+v err=%v", res2, err)
	}
}

type fakeStudentAuthStore struct {
	auth.Store
	principal auth.Principal
	hash      string
}

func (f fakeStudentAuthStore) FindByIdentifier(_ context.Context, _ string) (*auth.CredentialRecord, error) {
	return &auth.CredentialRecord{Principal: f.principal, PasswordHash: f.hash}, nil
}

func (f fakeStudentAuthStore) FindByIDAndRole(_ context.Context, _ string, _ auth.Role) (*auth.Principal, error) {
	p := f.principal
	return &p, nil
}

func TestBrainGalaxyHTTPHandlerStatusCodes(t *testing.T) {
	cfg := config.Config{
		AppEnv:           "test",
		JWTAccessSecret:  "test-access-secret-0123456789abcdef012345",
		JWTRefreshSecret: "test-refresh-secret-0123456789abcdef01234",
		JWTAccessTTL:     15 * time.Minute,
		JWTRefreshTTL:    24 * time.Hour,
	}
	hash, err := bcrypt.GenerateFromPassword([]byte("pw"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	authSvc := auth.NewService(cfg, fakeStudentAuthStore{
		principal: auth.Principal{ID: "stu-http", Role: auth.RoleStudent, DisplayName: "Pilot", Grade: 2, Timezone: "Asia/Jakarta"},
		hash:      string(hash),
	}, nil, nil)
	_, pair, err := authSvc.Login(context.Background(), "pilot", "pw")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewService(economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-http", AstroCoins: 5}))
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	_, api := humatest.New(t)
	NewHandler(svc, authSvc).RegisterRoutes(nil, api)
	hdr := "Authorization: Bearer " + pair.AccessToken

	// Enter
	resp := api.Post("/api/v1/brain-galaxy/games/rule-switcher/enter?locale=en", hdr)
	if resp.Code != http.StatusOK {
		t.Fatalf("enter status=%d body=%s", resp.Code, resp.Body.String())
	}
	var enter EnterGameResponse
	if err := json.Unmarshal(resp.Body.Bytes(), &enter); err != nil {
		t.Fatal(err)
	}
	if enter.SessionID == "" || enter.Seed <= 0 {
		t.Fatalf("expected sessionId and seed, got %+v", enter)
	}

	// Forged score is ignored; server computes 15 from valid move
	flexRound := generateFlexRound(0, enter.Seed)
	scoreResp := api.Post("/api/v1/brain-galaxy/games/rule-switcher/score", hdr, map[string]any{
		"score":     999999,
		"sessionId": enter.SessionID,
		"moves":     []map[string]any{{"kind": "flex_answer", "round": 0, "accept": flexRound.ExpectedAccept}},
	})
	if scoreResp.Code != http.StatusOK {
		t.Fatalf("score status=%d body=%s", scoreResp.Code, scoreResp.Body.String())
	}
	var sr ScoreSubmitResult
	if err := json.Unmarshal(scoreResp.Body.Bytes(), &sr); err != nil || sr.Score != 15 {
		t.Fatalf("expected authoritative score 15 ignoring 999999, got %+v err=%v", sr, err)
	}

	// Exit endpoint
	exitResp := api.Post("/api/v1/brain-galaxy/sessions/"+enter.SessionID+"/exit", hdr)
	if exitResp.Code != http.StatusOK {
		t.Fatalf("exit status=%d body=%s", exitResp.Code, exitResp.Body.String())
	}
	// Missing session -> 404
	if r := api.Post("/api/v1/brain-galaxy/sessions/nonexistent/exit", hdr); r.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown session exit, got %d", r.Code)
	}
	// Missing sessionId on score -> 400
	if r := api.Post("/api/v1/brain-galaxy/games/rule-switcher/score", hdr, map[string]any{"score": 500}); r.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing sessionId score, got %d", r.Code)
	}
}

func createTestStudentPG(t *testing.T, ctx context.Context, pool *pgxpool.Pool, capSec int, winStart, winEnd string, coins int64, withSchool bool) string {
	t.Helper()
	var studentID string
	schoolExpr := "NULL::uuid"
	if withSchool {
		schoolExpr = "school_id"
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (
			parent_account_id, school_id, login_id, password_hash, first_name, masked_display_name,
			grade, crew_code, timezone, brain_galaxy_daily_cap_sec, brain_galaxy_window_start, brain_galaxy_window_end
		)
		SELECT parent_account_id, `+schoolExpr+`, 'bg-test-' || gen_random_uuid(), password_hash, 'BG Pilot', 'BG P.',
			2, left(replace(gen_random_uuid()::text, '-', ''), 9), 'Asia/Jakarta', $1, $2::time, $3::time
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`, capSec, winStart, winEnd).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID)
	})
	if _, err := pool.Exec(ctx, `
		INSERT INTO student_wallets (student_id, astro_coins)
		VALUES ($1::uuid, $2)
		ON CONFLICT (student_id) DO UPDATE SET astro_coins = EXCLUDED.astro_coins
	`, studentID, coins); err != nil {
		t.Fatal(err)
	}
	return studentID
}

func TestBrainGalaxyPersistsAcrossRestartAndPolicyTighteningPG(t *testing.T) {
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

	studentID := createTestStudentPG(t, ctx, pool, 600, "09:30", "17:45", 10, false)
	schoolStuID := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 10, true)

	// School account window clamped to 08:00-18:00 even if profile stores 20:00
	svcSchool := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svcSchool.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC) }) // 19:00 WIB
	if _, err := svcSchool.EnterGameWithSession(ctx, schoolStuID, "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
		t.Fatalf("expected school account closed at 19:00, got %v", err)
	}

	// 09:15 WIB closed for 09:30 parent window
	beforeOpen := time.Date(2026, 11, 27, 2, 15, 0, 0, time.UTC)
	svc1 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc1.SetClockForTest(func() time.Time { return beforeOpen })
	if _, err := svc1.EnterGameWithSession(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrBrainGalaxyClosed) {
		t.Fatalf("expected closed at 09:15 for 09:30 parent start, got %v", err)
	}

	// 10:00 WIB -> open
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc1.SetClockForTest(func() time.Time { return now })

	hub1, err := svc1.GetHubContext(ctx, studentID, "Asia/Jakarta", "en")
	if err != nil || hub1.DailyCapSec != 600 || hub1.WindowStart != "09:30" || hub1.WindowEnd != "17:45" {
		t.Fatalf("expected parent policy 600s 09:30-17:45, got %+v err=%v", hub1, err)
	}
	enter, err := svc1.EnterGameWithSession(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatalf("EnterGameWithSession: %v", err)
	}
	now = now.Add(45 * time.Second)
	if _, err := svc1.HeartbeatSessionContext(ctx, studentID, "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: enter.SessionID}); err != nil {
		t.Fatalf("HeartbeatSessionContext: %v", err)
	}
	memMoves := []GameMove{
		{Kind: "memory_pair", Board: intPtr(0), FirstID: "p0-a", SecondID: "p0-b"},
		{Kind: "memory_pair", Board: intPtr(0), FirstID: "p1-a", SecondID: "p1-b"},
	}
	if sr, err := svc1.SubmitScoreWithProof(ctx, studentID, "Asia/Jakarta", "orbit-pairs", enter.SessionID, memMoves); err != nil || sr.Score != 50 {
		t.Fatalf("SubmitScoreWithProof: %+v err=%v", sr, err)
	}

	// Simulate restart with second instance svc2
	svc2 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc2.SetClockForTest(func() time.Time { return now })
	hub2, err := svc2.GetHubContext(ctx, studentID, "Asia/Jakarta", "en")
	if err != nil || hub2.UsedSec != 45 || hub2.RemainingSec != 555 {
		t.Fatalf("expected persisted timer 45/555 after restart, got %+v err=%v", hub2, err)
	}
	var foundOrbit bool
	for _, z := range hub2.Zones {
		if z.GameID == "orbit-pairs" {
			foundOrbit = true
			if !z.UnlockedToday || z.BestScore != 50 {
				t.Fatalf("expected unlocked=true best=50 after restart, got %+v", z)
			}
		}
	}
	if !foundOrbit {
		t.Fatal("orbit-pairs zone missing")
	}

	// Live parent tightening mid-session: cap lowered to 0m while 45s already recorded
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET brain_galaxy_daily_cap_sec = 0 WHERE id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	hbTight, err := svc2.HeartbeatSessionContext(ctx, studentID, "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: enter.SessionID})
	if !errors.Is(err, ErrDailyLimitReached) || !hbTight.SessionClosed || hbTight.CloseReason != "TIMER_EXPIRED" || hbTight.UsedSec != 45 {
		t.Fatalf("expected immediate TIMER_EXPIRED preserving 45s used_ms, got %+v err=%v", hbTight, err)
	}

	// Idle close & midnight rollover across instances
	if _, err := pool.Exec(ctx, `UPDATE student_profiles SET brain_galaxy_daily_cap_sec = 1500, brain_galaxy_window_start = '08:00', brain_galaxy_window_end = '20:00' WHERE id = $1::uuid`, studentID); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 11, 27, 12, 59, 40, 0, time.UTC) // 19:59:40 WIB
	svc1.SetClockForTest(func() time.Time { return now })
	lateSess, err := svc1.EnterGameWithSession(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	// Next day 08:00 WIB -> retry exit on yesterday's session reconciles 20s onto day1 (45+20=65s), day2=0s
	nextDay := time.Date(2026, 11, 28, 1, 0, 0, 0, time.UTC)
	svc2.SetClockForTest(func() time.Time { return nextDay })
	roll, err := svc2.ExitSessionContext(ctx, studentID, "Asia/Jakarta", lateSess.SessionID)
	if err != nil || roll.SessionDate != "2026-11-27" || roll.UsedSec != 65 || roll.CurrentLocalDate != "2026-11-28" || roll.CurrentUsedSec != 0 || !roll.CurrentIsOpen {
		t.Fatalf("expected day1=65s day2=0s open after rollover, got %+v err=%v", roll, err)
	}
}

func TestBrainGalaxyConcurrencyPG(t *testing.T) {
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

	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc1 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc2 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc1.SetClockForTest(func() time.Time { return now })
	svc2.SetClockForTest(func() time.Time { return now })

	// (a) 10 concurrent entries on same game across two instances -> exactly 1 AC debited
	stuA := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 10, false)
	var wg sync.WaitGroup
	errsA := make(chan error, 10)
	for i := 0; i < 10; i++ {
		wg.Add(1)
		s := svc1
		if i%2 == 1 {
			s = svc2
		}
		go func(svc *Service) {
			defer wg.Done()
			_, err := svc.EnterGameWithSession(ctx, stuA, "Asia/Jakarta", "orbit-pairs", "en")
			errsA <- err
		}(s)
	}
	wg.Wait()
	close(errsA)
	for err := range errsA {
		if err != nil {
			t.Fatalf("concurrent same-game enter error: %v", err)
		}
	}
	var coinsA int64
	if err := pool.QueryRow(ctx, `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, stuA).Scan(&coinsA); err != nil || coinsA != 9 {
		t.Fatalf("expected 9 AC remaining after 10 concurrent entries, got %d err=%v", coinsA, err)
	}

	// (b) 5 concurrent entries on 5 different games with 1 AC wallet -> exactly 1 succeeds, 4 fail ErrInsufficientFunds
	stuB := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 1, false)
	games := []string{"orbit-pairs", "rule-switcher", "comet-blitz", "balance-scale", "star-pathfinder"}
	errsB := make(chan error, len(games))
	for i, gid := range games {
		wg.Add(1)
		s := svc1
		if i%2 == 1 {
			s = svc2
		}
		go func(svc *Service, g string) {
			defer wg.Done()
			_, err := svc.EnterGameWithSession(ctx, stuB, "Asia/Jakarta", g, "en")
			errsB <- err
		}(s, gid)
	}
	wg.Wait()
	close(errsB)
	okCount, insuffCount := 0, 0
	for err := range errsB {
		switch {
		case err == nil:
			okCount++
		case errors.Is(err, economy.ErrInsufficientFunds):
			insuffCount++
		default:
			t.Fatalf("unexpected error in 1-AC storm: %v", err)
		}
	}
	if okCount != 1 || insuffCount != 4 {
		t.Fatalf("expected 1 ok and 4 insufficient funds, got ok=%d insuff=%d", okCount, insuffCount)
	}
	var coinsB int64
	var unlockCountB int
	if err := pool.QueryRow(ctx, `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, stuB).Scan(&coinsB); err != nil || coinsB != 0 {
		t.Fatalf("expected 0 AC left, got %d err=%v", coinsB, err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM brain_galaxy_daily_unlocks WHERE student_id = $1::uuid`, stuB).Scan(&unlockCountB); err != nil || unlockCountB != 1 {
		t.Fatalf("expected exactly 1 unlock row, got %d err=%v", unlockCountB, err)
	}

	// (c) Concurrent heartbeat crossing 60s cap vs EnterGame on a new game -> never unlocks past cap or charges AC
	stuC := createTestStudentPG(t, ctx, pool, 60, "08:00", "20:00", 5, false)
	t0 := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc1.SetClockForTest(func() time.Time { return t0 })
	svc2.SetClockForTest(func() time.Time { return t0 })
	sessC, err := svc1.EnterGameWithSession(ctx, stuC, "Asia/Jakarta", "orbit-pairs", "en")
	if err != nil {
		t.Fatal(err)
	}
	tEnd := t0.Add(60 * time.Second)
	svc1.SetClockForTest(func() time.Time { return tEnd })
	svc2.SetClockForTest(func() time.Time { return tEnd })

	var hbErr, enterErr error
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, hbErr = svc1.HeartbeatSessionContext(ctx, stuC, "Asia/Jakarta", "orbit-pairs", HeartbeatOptions{SessionID: sessC.SessionID})
	}()
	go func() {
		defer wg.Done()
		_, enterErr = svc2.EnterGameWithSession(ctx, stuC, "Asia/Jakarta", "comet-blitz", "en")
	}()
	wg.Wait()
	if !errors.Is(hbErr, ErrDailyLimitReached) && !errors.Is(enterErr, ErrDailyLimitReached) {
		t.Fatalf("expected daily limit reached at 60s boundary, hbErr=%v enterErr=%v", hbErr, enterErr)
	}
	if !errors.Is(enterErr, ErrDailyLimitReached) {
		t.Fatalf("expected EnterGame rejected at 60s cap, got %v", enterErr)
	}
	var coinsC int64
	if err := pool.QueryRow(ctx, `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, stuC).Scan(&coinsC); err != nil || coinsC != 4 {
		t.Fatalf("expected 4 AC left (comet-blitz not charged), got %d err=%v", coinsC, err)
	}
}
