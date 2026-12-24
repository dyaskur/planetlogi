package braingalaxy

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
)

func orbitMovesThroughBoard(boards int) []GameMove {
	moves := make([]GameMove, 0, boards*6)
	for board := 0; board < boards; board++ {
		b := board
		for pair := 0; pair < 6; pair++ {
			moves = append(moves, GameMove{
				Kind:     "memory_pair",
				Board:    &b,
				FirstID:  fmt.Sprintf("p%d-a", pair),
				SecondID: fmt.Sprintf("p%d-b", pair),
			})
		}
	}
	return moves
}

func TestOrbitPairsAllowsValidTranscriptsBeyond100Boards(t *testing.T) {
	moves := orbitMovesThroughBoard(101) // 606 pairs across 101 boards (> old 100-board / 600-pair ceiling)
	if len(moves) != 606 {
		t.Fatalf("expected 606 moves, got %d", len(moves))
	}
	score, err := VerifyGameMoves("orbit-pairs", 7, 600_000, moves)
	if err != nil {
		t.Fatalf("expected 101 valid boards accepted, got error: %v", err)
	}
	if want := 101 * 6 * 25; score != want {
		t.Fatalf("score = %d; want %d", score, want)
	}

	// Duration/rate anti-abuse ceiling remains enforced.
	if _, err := VerifyGameMoves("orbit-pairs", 7, 250_000, moves); !errors.Is(err, ErrInvalidScoreProof) {
		t.Fatalf("expected duration ceiling rejection, got %v", err)
	}
}

type lockObservingStore struct {
	inner bgStore
	mu    sync.Mutex
	inTx  int
}

func (o *lockObservingStore) WithStudentTx(ctx context.Context, studentID string, fn func(tx storeTx) error) error {
	return o.inner.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		o.mu.Lock()
		o.inTx++
		o.mu.Unlock()
		defer func() {
			o.mu.Lock()
			o.inTx--
			o.mu.Unlock()
		}()
		return fn(tx)
	})
}

func (o *lockObservingStore) sampleInsideTx() bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.inTx > 0
}

func TestEntrySamplesClockInsideLockedTransaction(t *testing.T) {
	svc := NewService(nil)
	obs := &lockObservingStore{inner: svc.mem}
	svc.store = obs
	fixed := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	outsideTx := 0
	svc.SetClockForTest(func() time.Time {
		if !obs.sampleInsideTx() {
			outsideTx++
		}
		return fixed
	})

	if _, err := svc.EnterGameWithSession(context.Background(), "stu-clock", "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatalf("EnterGameWithSession: %v", err)
	}
	if outsideTx != 0 {
		t.Fatalf("entry sampled clock %d time(s) before acquiring the student lock", outsideTx)
	}
}

type overlapGateStore struct {
	inner bgStore
	mu    sync.Mutex
	calls int

	firstStarted chan struct{}
	secondDone   chan struct{}

	inTx      int
	outsideTx int
}

func newOverlapGateStore(inner bgStore) *overlapGateStore {
	return &overlapGateStore{
		inner:        inner,
		firstStarted: make(chan struct{}),
		secondDone:   make(chan struct{}),
	}
}

func (g *overlapGateStore) WithStudentTx(ctx context.Context, studentID string, fn func(tx storeTx) error) error {
	g.mu.Lock()
	call := g.calls
	g.calls++
	g.mu.Unlock()

	if call == 0 {
		close(g.firstStarted)
		<-g.secondDone
	}

	g.mu.Lock()
	g.inTx++
	g.mu.Unlock()
	defer func() {
		g.mu.Lock()
		g.inTx--
		g.mu.Unlock()
	}()
	if call == 1 {
		defer close(g.secondDone)
	}
	return g.inner.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		return fn(tx)
	})
}

func (g *overlapGateStore) sampleClock() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.inTx == 0 {
		g.outsideTx++
	}
}

func TestOverlappingEntriesDoNotDoubleCountSeconds(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	t0 := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return t0 })
	if _, err := svc.EnterGameWithSession(ctx, "stu-overlap", "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatalf("seed active session: %v", err)
	}

	gate := newOverlapGateStore(svc.mem)
	svc.store = gate

	var clockMu sync.Mutex
	clockCalls := 0
	svc.SetClockForTest(func() time.Time {
		gate.sampleClock()
		clockMu.Lock()
		clockCalls++
		call := clockCalls
		clockMu.Unlock()
		if call == 1 {
			return t0.Add(25 * time.Second)
		}
		return t0.Add(10 * time.Second)
	})

	errs := make(chan error, 2)
	go func() {
		_, err := svc.EnterGameWithSession(ctx, "stu-overlap", "Asia/Jakarta", "rule-switcher", "en")
		errs <- err
	}()
	<-gate.firstStarted
	go func() {
		_, err := svc.EnterGameWithSession(ctx, "stu-overlap", "Asia/Jakarta", "comet-blitz", "en")
		errs <- err
	}()

	for i := 0; i < 2; i++ {
		if err := <-errs; err != nil {
			t.Fatalf("overlapping entry error: %v", err)
		}
	}

	if gate.outsideTx != 0 {
		t.Fatalf("overlapping entries sampled clock outside transaction %d time(s)", gate.outsideTx)
	}
	hub, err := svc.GetHubContext(ctx, "stu-overlap", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetHubContext: %v", err)
	}
	if hub.UsedSec != 25 {
		t.Fatalf("overlapping entries double-counted seconds: usedSec=%d; want 25", hub.UsedSec)
	}
}

func TestClosedSessionRetainsVerifiedScoreWhenFinalizingEmptyTranscript(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	enter, err := svc.EnterGameWithSession(ctx, "stu-final", "Asia/Jakarta", "rule-switcher", "en")
	if err != nil {
		t.Fatal(err)
	}
	round := generateFlexRound(0, enter.Seed)
	first, err := svc.SubmitScoreWithProof(ctx, "stu-final", "Asia/Jakarta", "rule-switcher", enter.SessionID,
		[]GameMove{{Kind: "flex_answer", Round: intPtr(0), Accept: boolPtr(round.ExpectedAccept)}})
	if err != nil || first.Score != 15 || first.AlreadyFinalized {
		t.Fatalf("first active score failed: %+v err=%v", first, err)
	}

	now = now.Add(5 * time.Second)
	if _, err := svc.ExitSessionContext(ctx, "stu-final", "Asia/Jakarta", enter.SessionID); err != nil {
		t.Fatal(err)
	}

	emptyFinalize, err := svc.SubmitScoreWithProof(ctx, "stu-final", "Asia/Jakarta", "rule-switcher", enter.SessionID, nil)
	if err != nil {
		t.Fatalf("finalizing empty transcript failed: %v", err)
	}
	if emptyFinalize.Score != 15 {
		t.Fatalf("first finalize returned score %d; want retained 15", emptyFinalize.Score)
	}
	if emptyFinalize.AlreadyFinalized {
		t.Fatalf("first finalize must report alreadyFinalized=false: %+v", emptyFinalize)
	}

	retry, err := svc.SubmitScoreWithProof(ctx, "stu-final", "Asia/Jakarta", "rule-switcher", enter.SessionID, nil)
	if err != nil {
		t.Fatalf("finalized retry failed: %v", err)
	}
	if retry.Score != 15 || !retry.AlreadyFinalized {
		t.Fatalf("retry must return frozen 15 with alreadyFinalized=true: %+v", retry)
	}
}

type testLedger struct {
	mu            sync.Mutex
	balance       map[string]int64
	seen          map[string]bool
	calls         int
	failRemaining int
	failAll       bool
	lastRequest   economy.MutationRequest
}

func newTestLedger(studentID string, coins int64) *testLedger {
	return &testLedger{
		balance: map[string]int64{studentID: coins},
		seen:    make(map[string]bool),
	}
}

func (l *testLedger) Apply(ctx context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.calls++
	l.lastRequest = req
	if err := ctx.Err(); err != nil {
		return economy.MutationResult{}, err
	}
	if l.failAll || l.failRemaining > 0 {
		if l.failRemaining > 0 {
			l.failRemaining--
		}
		return economy.MutationResult{}, errors.New("simulated ledger failure")
	}
	if l.seen[req.IdempotencyKey] {
		return economy.MutationResult{WasDuplicate: true, BalanceAfter: l.balance[req.StudentID]}, nil
	}
	l.seen[req.IdempotencyKey] = true
	l.balance[req.StudentID] += req.Delta
	return economy.MutationResult{BalanceAfter: l.balance[req.StudentID], Delta: req.Delta}, nil
}

func (l *testLedger) ApplyBatch(ctx context.Context, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	out := make([]economy.MutationResult, 0, len(reqs))
	for _, req := range reqs {
		res, err := l.Apply(ctx, req)
		if err != nil {
			return nil, err
		}
		out = append(out, res)
	}
	return out, nil
}

func (l *testLedger) coins(studentID string) int64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.balance[studentID]
}

func (l *testLedger) callCount() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.calls
}

func TestCompensateDebitRetriesWithDetachedContext(t *testing.T) {
	debitReq := economy.MutationRequest{
		StudentID:      "stu-refund-retry",
		Currency:       economy.CurrencyAC,
		Delta:          -1,
		SourceType:     "BRAIN_GALAXY_ENTRY",
		SourceID:       "orbit-pairs",
		IdempotencyKey: "brain-galaxy:entry:stu-refund-retry:2026-11-27:orbit-pairs:session",
	}
	ledger := newTestLedger(debitReq.StudentID, 9)
	ledger.failRemaining = 2
	canceled, cancel := context.WithCancel(context.Background())
	cancel()

	if err := compensateDebit(canceled, ledger, debitReq, "session-1"); err != nil {
		t.Fatalf("expected refund retry to succeed with detached context, got %v", err)
	}
	if ledger.callCount() != 3 {
		t.Fatalf("expected 3 refund attempts, got %d", ledger.callCount())
	}
	if ledger.coins(debitReq.StudentID) != 10 {
		t.Fatalf("expected wallet restored to 10 AC, got %d", ledger.coins(debitReq.StudentID))
	}
	if ledger.lastRequest.Delta != 1 || ledger.lastRequest.SourceType != "BRAIN_GALAXY_ENTRY_REFUND" ||
		ledger.lastRequest.IdempotencyKey != "brain-galaxy:entry-refund:stu-refund-retry:orbit-pairs:session-1" {
		t.Fatalf("unexpected refund request: %+v", ledger.lastRequest)
	}

	failing := newTestLedger(debitReq.StudentID, 9)
	failing.failAll = true
	if err := compensateDebit(context.Background(), failing, debitReq, "session-2"); err == nil {
		t.Fatal("expected refund failure error to propagate")
	}
	if failing.callCount() != 3 {
		t.Fatalf("expected bounded 3 refund attempts, got %d", failing.callCount())
	}
}

func TestNonPGLedgerCompensationSurvivesSavepointUntilOuterTxSettlesPG(t *testing.T) {
	pool := testPoolOrSkip(t)
	ctx := context.Background()

	studentID := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 10, false)
	ledger := newTestLedger(studentID, 10)
	store := newPGStore(pool)

	req := economy.MutationRequest{
		StudentID:      studentID,
		Currency:       economy.CurrencyAC,
		Delta:          -GameEntryCostAC,
		SourceType:     "BRAIN_GALAXY_ENTRY",
		SourceID:       "orbit-pairs",
		IdempotencyKey: fmt.Sprintf("brain-galaxy:entry:%s:2026-11-27:orbit-pairs", studentID),
	}
	now := time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC)
	makeSess := func(id string) gameSessionRow {
		return gameSessionRow{
			ID:              id,
			StudentID:       studentID,
			GameID:          "orbit-pairs",
			LocalDate:       "2026-11-27",
			Timezone:        "Asia/Jakarta",
			Seed:            42,
			Status:          "ACTIVE",
			WindowEndAt:     now.Add(time.Hour),
			StartedAt:       now,
			LastSeenAt:      now,
			LastAccountedAt: now,
		}
	}

	outerErr := errors.New("outer transaction must roll back")
	firstSessionID, err := newUUID()
	if err != nil {
		t.Fatal(err)
	}
	err = store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		if err := tx.DebitAndUnlock(ctx, ledger, req, true, "2026-11-27", "orbit-pairs", makeSess(firstSessionID)); err != nil {
			return err
		}
		// Savepoint committed, but the outer transaction has not settled yet: no refund.
		if got := ledger.coins(studentID); got != 9 {
			t.Fatalf("expected debit visible inside outer tx, got %d AC", got)
		}
		return outerErr
	})
	if !errors.Is(err, outerErr) {
		t.Fatalf("expected outer callback error, got %v", err)
	}
	if got := ledger.coins(studentID); got != 10 {
		t.Fatalf("expected compensating refund after outer rollback, got %d AC", got)
	}
	if ledger.callCount() != 2 {
		t.Fatalf("expected debit + refund calls, got %d", ledger.callCount())
	}
	var unlockCount, sessionCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM brain_galaxy_daily_unlocks WHERE student_id = $1::uuid`, studentID).Scan(&unlockCount); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM brain_galaxy_game_sessions WHERE student_id = $1::uuid AND id = $2::uuid`, studentID, firstSessionID).Scan(&sessionCount); err != nil {
		t.Fatal(err)
	}
	if unlockCount != 0 || sessionCount != 0 {
		t.Fatalf("outer rollback must remove unlock/session rows, got unlocks=%d sessions=%d", unlockCount, sessionCount)
	}

	// A committed outer transaction keeps the debit and never compensates.
	secondSessionID, err := newUUID()
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		return tx.DebitAndUnlock(ctx, ledger, req, true, "2026-11-27", "orbit-pairs", makeSess(secondSessionID))
	}); err != nil {
		t.Fatalf("successful outer transaction failed: %v", err)
	}
	if got := ledger.coins(studentID); got != 9 {
		t.Fatalf("expected successful outer commit to keep debit (9 AC), got %d AC", got)
	}
	if ledger.callCount() != 3 {
		t.Fatalf("expected no refund after successful outer commit, got %d calls", ledger.callCount())
	}
}

func testPoolOrSkip(t *testing.T) *pgxpool.Pool {
	t.Helper()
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
	return pool
}

func TestBrainGalaxyLegacyBackfillPreservesQuotaUnlocksAndUnverifiedScoresPG(t *testing.T) {
	pool := testPoolOrSkip(t)
	ctx := context.Background()

	studentID := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 10, false)
	payload := `{
		"dailyTrack": {"2026-11-27": {"usedSec": 1500, "lastBeatAt": "2026-11-27T03:00:00Z", "activeGameId": "orbit-pairs"}},
		"enteredGames": {"2026-11-27:orbit-pairs": true, "2026-11-27:comet-blitz": true},
		"highScores": {"orbit-pairs": 75, "rule-switcher": 15}
	}`
	if _, err := pool.Exec(ctx, `
		INSERT INTO phase2_state (student_id, module, payload)
		VALUES ($1::uuid, 'brain_galaxy_v1', $2::jsonb)
		ON CONFLICT (student_id, module) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
	`, studentID, payload); err != nil {
		t.Fatalf("seed legacy phase2_state: %v", err)
	}

	svc := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 3, 0, 0, 0, time.UTC) })
	hub, err := svc.GetHubContext(ctx, studentID, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetHubContext: %v", err)
	}
	if hub.UsedSec != 1500 || hub.RemainingSec != 0 || !hub.IsLockedByTimer {
		t.Fatalf("legacy exhausted quota was not preserved: %+v", hub)
	}
	zones := make(map[string]MiniGameZone, len(hub.Zones))
	for _, z := range hub.Zones {
		zones[z.GameID] = z
	}
	if !zones["orbit-pairs"].UnlockedToday || !zones["comet-blitz"].UnlockedToday {
		t.Fatalf("legacy paid unlocks not preserved: %+v", zones)
	}
	if zones["orbit-pairs"].BestScore != 0 || zones["orbit-pairs"].LegacyBestScore != 75 {
		t.Fatalf("legacy orbit-pairs score must be unverified provenance, got %+v", zones["orbit-pairs"])
	}
	if zones["rule-switcher"].BestScore != 0 || zones["rule-switcher"].LegacyBestScore != 15 {
		t.Fatalf("legacy rule-switcher score must be unverified provenance, got %+v", zones["rule-switcher"])
	}
	if _, err := svc.EnterGameWithSession(ctx, studentID, "Asia/Jakarta", "orbit-pairs", "en"); !errors.Is(err, ErrDailyLimitReached) {
		t.Fatalf("exhausted legacy quota must reject entry, got %v", err)
	}
	var coins int64
	if err := pool.QueryRow(ctx, `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&coins); err != nil || coins != 10 {
		t.Fatalf("rejected entry must not charge AC, got %d err=%v", coins, err)
	}

	// A student with partial usage and a paid unlock keeps the unlock and does not get recharged.
	partialID := createTestStudentPG(t, ctx, pool, 1500, "08:00", "20:00", 10, false)
	partialPayload := `{
		"dailyTrack": {"2026-11-27": {"usedSec": 120}},
		"enteredGames": {"2026-11-27:orbit-pairs": true},
		"highScores": {}
	}`
	if _, err := pool.Exec(ctx, `
		INSERT INTO phase2_state (student_id, module, payload)
		VALUES ($1::uuid, 'brain_galaxy_v1', $2::jsonb)
	`, partialID, partialPayload); err != nil {
		t.Fatal(err)
	}
	partialHub, err := svc.GetHubContext(ctx, partialID, "Asia/Jakarta", "en")
	if err != nil || partialHub.UsedSec != 120 {
		t.Fatalf("partial legacy usage not preserved: %+v err=%v", partialHub, err)
	}
	foundUnlocked := false
	for _, z := range partialHub.Zones {
		if z.GameID == "orbit-pairs" {
			foundUnlocked = z.UnlockedToday
		}
	}
	if !foundUnlocked {
		t.Fatalf("partial student orbit-pairs should remain unlocked: %+v", partialHub.Zones)
	}
	if _, err := svc.EnterGameWithSession(ctx, partialID, "Asia/Jakarta", "orbit-pairs", "en"); err != nil {
		t.Fatalf("already-paid legacy unlock entry failed: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT astro_coins FROM student_wallets WHERE student_id = $1::uuid`, partialID).Scan(&coins); err != nil || coins != 10 {
		t.Fatalf("already-paid legacy unlock must not charge again, got %d err=%v", coins, err)
	}

	// Running backfill twice (explicit + bulk, even after clearing markers so the
	// upserts actually re-apply) is idempotent: no double-count or duplicate rows.
	if err := BackfillLegacyForStudent(ctx, pool, studentID); err != nil {
		t.Fatalf("explicit backfill: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM brain_galaxy_legacy_backfills WHERE student_id IN ($1::uuid, $2::uuid)`, studentID, partialID); err != nil {
		t.Fatalf("clear backfill markers: %v", err)
	}
	if err := BackfillLegacyForStudent(ctx, pool, studentID); err != nil {
		t.Fatalf("re-applied explicit backfill: %v", err)
	}
	if err := BackfillLegacyAll(ctx, pool); err != nil {
		t.Fatalf("bulk backfill: %v", err)
	}
	var usedMs int64
	var unlockCount, legacyScoreCount, verifiedScoreCount int
	var legacyOrbitScore int
	if err := pool.QueryRow(ctx, `SELECT used_ms FROM brain_galaxy_daily_trackers WHERE student_id = $1::uuid AND local_date = '2026-11-27'::date`, studentID).Scan(&usedMs); err != nil {
		t.Fatal(err)
	}
	if usedMs != 1_500_000 {
		t.Fatalf("used_ms double-counted after repeated backfill: %d", usedMs)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM brain_galaxy_daily_unlocks WHERE student_id = $1::uuid`, studentID).Scan(&unlockCount); err != nil {
		t.Fatal(err)
	}
	if unlockCount != 2 {
		t.Fatalf("unlock count = %d; want 2", unlockCount)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*), COALESCE(MAX(best_score) FILTER (WHERE game_id = 'orbit-pairs'), 0) FROM brain_galaxy_legacy_high_scores WHERE student_id = $1::uuid`, studentID).Scan(&legacyScoreCount, &legacyOrbitScore); err != nil {
		t.Fatal(err)
	}
	if legacyScoreCount != 2 || legacyOrbitScore != 75 {
		t.Fatalf("legacy high scores duplicated/changed: count=%d orbit=%d", legacyScoreCount, legacyOrbitScore)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM brain_galaxy_high_scores WHERE student_id = $1::uuid`, studentID).Scan(&verifiedScoreCount); err != nil {
		t.Fatal(err)
	}
	if verifiedScoreCount != 0 {
		t.Fatalf("legacy unverified high scores must not enter verified table, got %d rows", verifiedScoreCount)
	}
}
