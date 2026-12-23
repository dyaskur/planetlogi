package social

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/timewindow"
)

func TestStarDuelsEnergyLimitAndReset(t *testing.T) {
	ledger := economy.NewMemoryLedger()
	svc := NewService(ledger)
	ctx := context.Background()

	day1 := time.Date(2026, 11, 27, 10, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return day1 })

	for i := 1; i <= DailyEnergyMax; i++ {
		duel, left, err := svc.StartDuel(ctx, "stu-1", 1, "Asia/Jakarta", "en", "RANDOM", "")
		if err != nil {
			t.Fatalf("expected duel %d to start, got err: %v", i, err)
		}
		if left != DailyEnergyMax-i {
			t.Fatalf("expected %d energy left, got %d", DailyEnergyMax-i, left)
		}
		if duel.Opponent.Grade != 1 {
			t.Fatalf("random matchmaking violated grade isolation: got grade %d", duel.Opponent.Grade)
		}
		if strings.Contains(duel.Opponent.MaskedName, "@") || !strings.HasSuffix(duel.Opponent.MaskedName, ".") {
			t.Fatalf("opponent name not masked: %q", duel.Opponent.MaskedName)
		}
	}

	if _, _, err := svc.StartDuel(ctx, "stu-1", 1, "Asia/Jakarta", "en", "RANDOM", ""); err != ErrNoEnergy {
		t.Fatalf("expected ErrNoEnergy on 4th duel, got %v", err)
	}

	day2 := day1.Add(24 * time.Hour)
	svc.SetClockForTest(func() time.Time { return day2 })
	_, left, err := svc.StartDuel(ctx, "stu-1", 1, "Asia/Jakarta", "en", "CLASSMATE", "")
	if err != nil || left != 2 {
		t.Fatalf("expected energy reset on next day, err=%v left=%d", err, left)
	}
}

func TestStarDuelGradingAndIdempotentSP(t *testing.T) {
	ctx := context.Background()
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-2", TotalSP: 10})
	svc := NewService(ledger)

	duel, _, err := svc.StartDuel(ctx, "stu-2", 2, "Asia/Jakarta", "id", "CLASSMATE", "")
	if err != nil {
		t.Fatalf("StartDuel: %v", err)
	}
	res1, err := svc.SubmitDuel(ctx, "stu-2", duel.ID, "id", map[int]map[string]string{})
	if err != nil {
		t.Fatalf("SubmitDuel: %v", err)
	}
	if res1.Status != "COMPLETED" || res1.RewardSP <= 0 {
		t.Fatalf("expected completed duel with participation SP, got %+v", res1)
	}

	// Verify the wallet was actually credited with the participation reward.
	probe1, err := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-2",
		Currency:       economy.CurrencySP,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "probe-1",
	})
	if err != nil {
		t.Fatalf("probe ledger: %v", err)
	}
	if want := int64(10) + res1.RewardSP + 1; probe1.Wallet.TotalSP != want {
		t.Fatalf("expected wallet %d (initial 10 + reward %d + probe 1), got %d", want, res1.RewardSP, probe1.Wallet.TotalSP)
	}

	// Replay submit is idempotent
	_, err = svc.SubmitDuel(ctx, "stu-2", duel.ID, "id", map[int]map[string]string{})
	if err != nil {
		t.Fatalf("replay SubmitDuel: %v", err)
	}
	probe2, err := ledger.Apply(ctx, economy.MutationRequest{
		StudentID:      "stu-2",
		Currency:       economy.CurrencySP,
		Delta:          1,
		SourceType:     "PROBE",
		IdempotencyKey: "probe-2",
	})
	if err != nil {
		t.Fatalf("probe ledger 2: %v", err)
	}
	if probe2.Wallet.TotalSP != probe1.Wallet.TotalSP+1 {
		t.Fatalf("expected idempotent SP award (only +1 from probe), got %d then %d", probe1.Wallet.TotalSP, probe2.Wallet.TotalSP)
	}
}

func TestStarCrewCodeUniquenessAndJoin(t *testing.T) {
	svc := NewService(economy.NewMemoryLedger())
	ctx := context.Background()

	seen := make(map[string]bool)
	for i := 0; i < 20; i++ {
		c := svc.GetOrCreateCrew(ctx, "pilot-"+string(rune('a'+i)), "Raka Pratama", 1)
		if len(c.CrewCode) != 9 {
			t.Fatalf("expected 9-digit crew code, got %q", c.CrewCode)
		}
		if seen[c.CrewCode] {
			t.Fatalf("duplicate crew code generated: %s", c.CrewCode)
		}
		seen[c.CrewCode] = true
	}

	joined, err := svc.JoinCrew(ctx, "stu-join", "Siti Rahma", 1, "482-910-375")
	if err != nil {
		t.Fatalf("JoinCrew failed: %v", err)
	}
	if len(joined.Members) != 3 {
		t.Fatalf("expected 3 crew members after join, got %d", len(joined.Members))
	}
	if joined.WeeklyTotalSP != 68+52+35 {
		t.Fatalf("unexpected weekly crew SP aggregation: %d", joined.WeeklyTotalSP)
	}
	left := svc.LeaveCrew(ctx, "stu-join", "Siti Rahma", 1)
	if left.CrewCode == "482910375" || len(left.Members) != 1 {
		t.Fatalf("expected fresh personal crew after leave, got %+v", left)
	}
}

func TestDuelIDsUniqueAcrossRestarts(t *testing.T) {
	// Simulates two fresh processes: duel IDs must never collide, because the
	// reward ledger idempotency key embeds the duel ID (CR-10 bug class).
	ledger := economy.NewMemoryLedger()
	svc1 := NewService(ledger)
	svc2 := NewService(ledger)
	ctx := context.Background()

	d1, _, err := svc1.StartDuel(ctx, "stu-1", 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("StartDuel svc1: %v", err)
	}
	d2, _, err := svc2.StartDuel(ctx, "stu-1", 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("StartDuel svc2: %v", err)
	}
	if d1.ID == d2.ID {
		t.Fatalf("duel ID reused across restarts: %s", d1.ID)
	}
	suffix := strings.TrimPrefix(d1.ID, "duel-")
	if len(suffix) != 16 {
		t.Fatalf("duel ID should be duel-<16 hex chars>, got %q", d1.ID)
	}

	l1 := svc1.GetLobby(ctx, "stu-9", 1, "Asia/Jakarta", "en")
	l2 := svc2.GetLobby(ctx, "stu-9", 1, "Asia/Jakarta", "en")
	if len(l1.Incoming) != 1 || len(l2.Incoming) != 1 {
		t.Fatalf("expected one incoming duel per lobby, got %d and %d", len(l1.Incoming), len(l2.Incoming))
	}
	if l1.Incoming[0].ID == l2.Incoming[0].ID {
		t.Fatalf("incoming duel ID reused across restarts: %s", l1.Incoming[0].ID)
	}
}

// newSocialTestStudent creates an isolated grade-1 test student (seed pilot1
// must exist in the database first) and removes it when the test ends.
func newSocialTestStudent(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var studentID string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		SELECT parent_account_id, 'social-test-' || gen_random_uuid(), password_hash, 'Test Pilot', 'Test Pilot', 1,
			left(replace(gen_random_uuid()::text, '-', ''), 9)
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`).Scan(&studentID); err != nil {
		t.Fatalf("create isolated test student (seed pilot1 first): %v", err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(context.Background(), `DELETE FROM shared_state WHERE scope=$1 AND (key=$2 OR (key LIKE 'code:%' AND payload->'members' @> $3::jsonb))`, crewScope, memberKeyPrefix+studentID, `[{"studentId":"`+studentID+`"}]`); err != nil {
			t.Error(err)
		}
		if _, err := pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID); err != nil {
			t.Error(err)
		}
	})
	return studentID
}

// TestStarDuelsPersistAcrossRestartPG runs only with TEST_DATABASE_URL set:
// it verifies duel records, completed history, the durable energy counter,
// and the reward ledger behave consistently across a simulated restart.
func TestStarDuelsPersistAcrossRestartPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL duel persistence test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)
	studentID := newSocialTestStudent(t, pool)
	ledger := economy.NewPGLedger(pool)

	// Fresh students have no wallet row until the ledger creates one on the
	// first mutation; start from a known 0-SP balance.
	if _, err := pool.Exec(ctx, `INSERT INTO student_wallets (student_id) VALUES ($1::uuid) ON CONFLICT (student_id) DO NOTHING`, studentID); err != nil {
		t.Fatalf("init wallet row: %v", err)
	}

	var spBefore int64
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&spBefore); err != nil {
		t.Fatalf("read wallet: %v", err)
	}

	svc1 := NewServiceWithPG(pool, ledger)
	fixedNow := time.Date(2026, 11, 28, 10, 0, 0, 0, time.UTC)
	svc1.SetClockForTest(func() time.Time { return fixedNow })
	lobby1 := svc1.GetLobby(ctx, studentID, 1, "Asia/Jakarta", "en")
	if len(lobby1.Incoming) != 1 {
		t.Fatalf("expected 1 incoming duel, got %d", len(lobby1.Incoming))
	}
	incomingID := lobby1.Incoming[0].ID

	outgoing, _, err := svc1.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("StartDuel: %v", err)
	}
	if _, err := svc1.AcceptIncoming(ctx, studentID, incomingID, "Asia/Jakarta", "en"); err != nil {
		t.Fatalf("AcceptIncoming: %v", err)
	}
	res, err := svc1.SubmitDuel(ctx, studentID, incomingID, "en", map[int]map[string]string{})
	if err != nil || res.Status != "COMPLETED" {
		t.Fatalf("SubmitDuel: err=%v status=%s", err, res.Status)
	}

	// Fresh process = simulated restart.
	svc2 := NewServiceWithPG(pool, ledger)
	svc2.SetClockForTest(func() time.Time { return fixedNow })
	lobby2 := svc2.GetLobby(ctx, studentID, 1, "Asia/Jakarta", "en")
	completedFound := false
	for _, h := range lobby2.History {
		if h.ID == incomingID && h.Outcome != "" {
			completedFound = true
		}
	}
	if !completedFound {
		t.Fatalf("completed duel missing from history after restart: %+v", lobby2.History)
	}
	if lobby2.EnergyLeft != DailyEnergyMax-2 {
		t.Fatalf("durable energy counter lost across restart: left=%d want=%d", lobby2.EnergyLeft, DailyEnergyMax-2)
	}

	// The accepted duel that was never submitted can still be graded.
	res2, err := svc2.SubmitDuel(ctx, studentID, outgoing.ID, "en", map[int]map[string]string{})
	if err != nil || res2.Status != "COMPLETED" {
		t.Fatalf("SubmitDuel after restart: err=%v status=%s", err, res2.Status)
	}

	// Replay is idempotent and awards nothing extra.
	if _, err := svc2.SubmitDuel(ctx, studentID, incomingID, "en", map[int]map[string]string{}); err != nil {
		t.Fatalf("replay SubmitDuel: %v", err)
	}
	var spAfter int64
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&spAfter); err != nil {
		t.Fatalf("read wallet: %v", err)
	}
	if want := spBefore + DuelLossSP*2; spAfter != want {
		t.Fatalf("expected exactly two duel rewards (%d), wallet went %d -> %d", want, spBefore, spAfter)
	}
}

func TestDuelPersistenceRetainsActiveBeyondHistoryCapPG(t *testing.T) {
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
	studentID := newSocialTestStudent(t, pool)
	svc := NewServiceWithPG(pool, nil)
	doc := duelsStateDoc{}
	for i := 0; i < duelsStateCap+2; i++ {
		id := fmt.Sprintf("completed-%d", i)
		doc.Duels = append(doc.Duels, persistedDuel{ID: id, Record: DuelRecord{ID: id, Status: "COMPLETED"}})
	}
	for _, status := range []string{"PENDING", "IN_PROGRESS"} {
		id := "active-" + status
		rec := DuelRecord{ID: id, Status: status}
		if status == "PENDING" {
			rec.Direction = "INCOMING"
		}
		doc.Duels = append(doc.Duels, persistedDuel{ID: id, Record: rec})
	}
	if err := svc.store.Save(ctx, studentID, duelsStateModule, doc); err != nil {
		t.Fatal(err)
	}
	// Trigger a durable merge write via StartDuel so pruneDuels runs against PG.
	started, _, err := svc.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatal(err)
	}
	reloaded := NewServiceWithPG(pool, nil)
	snapshot, err := reloaded.refreshDuels(ctx, studentID)
	if err != nil {
		t.Fatal(err)
	}
	// Expect duelsStateCap completed + active-PENDING + active-IN_PROGRESS + started.
	if got := len(snapshot.Duels); got != duelsStateCap+3 {
		t.Fatalf("got %d retained duels, want %d", got, duelsStateCap+3)
	}
	for _, id := range []string{"active-PENDING", "active-IN_PROGRESS", started.ID} {
		if findDuelIndex(snapshot.Duels, id) < 0 {
			t.Fatalf("lost %s duel", id)
		}
	}
}

// TestStarCrewPersistsAcrossRestartPG verifies crew codes, rosters, and
// membership survive a restart.
func TestStarCrewPersistsAcrossRestartPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL crew persistence test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)
	pilotA := newSocialTestStudent(t, pool)
	pilotB := newSocialTestStudent(t, pool)

	svc1 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	crewA := svc1.GetOrCreateCrew(ctx, pilotA, "Test Pilot", 1)
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, `DELETE FROM shared_state WHERE scope=$1 AND key=$2`, crewScope, crewKeyPrefix+crewA.CrewCode); err != nil {
			t.Error(err)
		}
	})

	// A second instance joins via the code — it must find the durable roster.
	svc2 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	joined, err := svc2.JoinCrew(ctx, pilotB, "Test Pilot", 1, crewA.CrewCode)
	if err != nil {
		t.Fatalf("JoinCrew from fresh instance: %v", err)
	}
	if len(joined.Members) != 2 {
		t.Fatalf("expected 2 members after join, got %d", len(joined.Members))
	}

	// Fresh process for pilot A: same crew code, roster intact.
	svc3 := NewServiceWithPG(pool, economy.NewPGLedger(pool))
	crewA2 := svc3.GetOrCreateCrew(ctx, pilotA, "Test Pilot", 1)
	if crewA2.CrewCode != crewA.CrewCode {
		t.Fatalf("crew code lost across restart: %s -> %s", crewA.CrewCode, crewA2.CrewCode)
	}
	if len(crewA2.Members) != 2 {
		t.Fatalf("crew roster lost across restart: %d members", len(crewA2.Members))
	}

	left := svc3.LeaveCrew(ctx, pilotB, "Test Pilot", 1)
	if len(left.Members) != 1 {
		t.Fatalf("expected fresh personal crew after leave, got %d members", len(left.Members))
	}
	crewA3 := svc3.GetOrCreateCrew(ctx, pilotA, "Test Pilot", 1)
	if len(crewA3.Members) != 1 {
		t.Fatalf("expected 1 member after pilot B left, got %d", len(crewA3.Members))
	}
}

func TestMaskDisplayNameUnicode(t *testing.T) {
	cases := map[string]string{
		"Alya élan":    "Alya É.",
		"Budi 李":       "Budi 李.",
		"Raka Pratama": "Raka P.",
		"Solo":         "Solo P.",
	}
	for input, want := range cases {
		if got := maskDisplayName(input); got != want {
			t.Errorf("maskDisplayName(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestExpiredActiveDuelsPrunedOnPersistPG(t *testing.T) {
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
	studentID := newSocialTestStudent(t, pool)
	now := time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC)
	svc := NewServiceWithPG(pool, nil)
	svc.SetClockForTest(func() time.Time { return now })

	initialDoc := duelsStateDoc{
		Duels: []persistedDuel{
			{ID: "fresh-duel", Record: DuelRecord{ID: "fresh-duel", Status: "IN_PROGRESS", CreatedAt: now.Add(-time.Hour)}},
			{ID: "stale-duel", Record: DuelRecord{ID: "stale-duel", Status: "IN_PROGRESS", CreatedAt: now.Add(-activeDuelTTL - time.Hour)}},
		},
	}
	if err := svc.store.Save(ctx, studentID, duelsStateModule, initialDoc); err != nil {
		t.Fatal(err)
	}
	// Trigger a durable merge (GetLobbyE inserts an incoming duel and runs pruneDuels).
	if _, err := svc.GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en"); err != nil {
		t.Fatal(err)
	}

	reloaded := NewServiceWithPG(pool, nil)
	snapshot, err := reloaded.refreshDuels(ctx, studentID)
	if err != nil {
		t.Fatal(err)
	}
	if findDuelIndex(snapshot.Duels, "stale-duel") >= 0 {
		t.Fatal("expected expired active duel to be pruned")
	}
	if findDuelIndex(snapshot.Duels, "fresh-duel") < 0 {
		t.Fatal("expected fresh active duel to be retained")
	}

	// Expired incoming duel MUST be rejected before consuming energy, while a
	// near-expiry incoming duel accepted in time survives restart for submission.
	if err := svc.store.SaveMerged(ctx, studentID, duelsStateModule, func(current []byte) (any, error) {
		doc, err := unmarshalDuelsDoc(current)
		if err != nil {
			return nil, err
		}
		doc.Duels = append(doc.Duels,
			persistedDuel{
				ID:        "expired-incoming",
				Record:    DuelRecord{ID: "expired-incoming", Direction: "INCOMING", Status: "PENDING", CreatedAt: now.Add(-activeDuelTTL - time.Hour)},
				Templates: templatesForGrade(1),
				Seeds:     []int64{1, 2, 3, 4, 5},
			},
			persistedDuel{
				ID:        "near-expiry-incoming",
				Record:    DuelRecord{ID: "near-expiry-incoming", Direction: "INCOMING", Status: "PENDING", CreatedAt: now.Add(-activeDuelTTL + time.Minute)},
				Templates: templatesForGrade(1),
				Seeds:     []int64{1, 2, 3, 4, 5},
			},
		)
		return doc, nil
	}); err != nil {
		t.Fatal(err)
	}

	if _, err := svc.AcceptIncoming(ctx, studentID, "expired-incoming", "Asia/Jakarta", "en"); err != ErrDuelNotFound {
		t.Fatalf("expected ErrDuelNotFound for expired incoming duel, got %v", err)
	}
	if used, err := svc.energyUsedFor(ctx, studentID, timewindow.LocalDateString(now, "Asia/Jakarta")); err != nil || used != 0 {
		t.Fatalf("expected 0 energy used after expired accept rejection, used=%d err=%v", used, err)
	}
	if _, err := svc.AcceptIncoming(ctx, studentID, "near-expiry-incoming", "Asia/Jakarta", "en"); err != nil {
		t.Fatalf("expected near-expiry incoming duel to accept cleanly, got %v", err)
	}

	// Advance clock by 2 minutes (past original CreatedAt+7d) and verify a fresh
	// instance still loads and grades the accepted duel.
	svcAfter := NewServiceWithPG(pool, nil)
	svcAfter.SetClockForTest(func() time.Time { return now.Add(2 * time.Minute) })
	res, err := svcAfter.SubmitDuel(ctx, studentID, "near-expiry-incoming", "en", map[int]map[string]string{})
	if err != nil || res.Status != "COMPLETED" {
		t.Fatalf("expected accepted duel to survive restart and complete, err=%v res=%+v", err, res)
	}
}

// --- Test helpers for unit & PG partial-failure / concurrency tests ---

type fakePgxTx struct {
	pgx.Tx
	onCommit   []func()
	onRollback []func()
}

type fakeDuelStore struct {
	mu               sync.Mutex
	docs             map[string][]byte // studentID + "\x00" + module -> JSON
	supportsTxLedger bool
	loadErr          func(studentID, module string) error
	mergeErr         func(studentID, module string, call int) error
	commitErr        func() error
	mergeCalls       map[string]int
}

func newFakeDuelStore(supportsTxLedger bool) *fakeDuelStore {
	return &fakeDuelStore{
		docs:             make(map[string][]byte),
		supportsTxLedger: supportsTxLedger,
		mergeCalls:       make(map[string]int),
	}
}

func fakeDocKey(studentID, module string) string {
	return studentID + "\x00" + module
}

func cloneDocs(src map[string][]byte) map[string][]byte {
	dst := make(map[string][]byte, len(src))
	for k, v := range src {
		dst[k] = append([]byte(nil), v...)
	}
	return dst
}

func (f *fakeDuelStore) Load(_ context.Context, studentID, module string, dest any) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.loadErr != nil {
		if err := f.loadErr(studentID, module); err != nil {
			return false, err
		}
	}
	raw, ok := f.docs[fakeDocKey(studentID, module)]
	if !ok {
		return false, nil
	}
	return true, json.Unmarshal(raw, dest)
}

func (f *fakeDuelStore) SaveMerged(_ context.Context, studentID, module string, merge func(current []byte) (any, error)) error {
	return f.RunInTx(context.Background(), func(tx duelTx) error {
		return tx.SaveMerged(context.Background(), studentID, module, merge)
	})
}

func (f *fakeDuelStore) RunInTx(_ context.Context, fn func(tx duelTx) error) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	snapshot := cloneDocs(f.docs)
	pgTx := &fakePgxTx{}
	dtx := &fakeDuelTx{store: f, working: snapshot, pgTx: pgTx}
	if err := fn(dtx); err != nil {
		for _, cb := range pgTx.onRollback {
			cb()
		}
		return err
	}
	if f.commitErr != nil {
		if err := f.commitErr(); err != nil {
			for _, cb := range pgTx.onRollback {
				cb()
			}
			return err
		}
	}
	for _, cb := range pgTx.onCommit {
		cb()
	}
	f.docs = snapshot
	return nil
}

func (f *fakeDuelStore) SupportsTxLedger() bool {
	return f.supportsTxLedger
}

type fakeDuelTx struct {
	store   *fakeDuelStore
	working map[string][]byte
	pgTx    *fakePgxTx
}

func (t *fakeDuelTx) SaveMerged(_ context.Context, studentID, module string, merge func(current []byte) (any, error)) error {
	key := fakeDocKey(studentID, module)
	t.store.mergeCalls[key]++
	if t.store.mergeErr != nil {
		if err := t.store.mergeErr(studentID, module, t.store.mergeCalls[key]); err != nil {
			return err
		}
	}
	current := t.working[key]
	if len(current) == 0 {
		current = []byte("{}")
	}
	merged, err := merge(current)
	if err != nil {
		return err
	}
	raw, err := json.Marshal(merged)
	if err != nil {
		return err
	}
	t.working[key] = raw
	return nil
}

func (t *fakeDuelTx) RawTx() pgx.Tx {
	return t.pgTx
}

func newFakeDuelService(store *fakeDuelStore, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.duelStore = store
	return svc
}

type stagingTxLedger struct {
	*economy.MemoryLedger
	mu        sync.Mutex
	failNext  error
	committed int64
}

func (l *stagingTxLedger) ApplyBatchTx(ctx context.Context, tx pgx.Tx, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	l.mu.Lock()
	if l.failNext != nil {
		err := l.failNext
		l.failNext = nil
		l.mu.Unlock()
		return nil, err
	}
	l.mu.Unlock()

	// Stage into an isolated copy first so rollback leaves l.MemoryLedger untouched.
	staged := economy.NewMemoryLedger()
	results, err := staged.ApplyBatch(ctx, reqs)
	if err != nil {
		return nil, err
	}
	var added int64
	for _, r := range results {
		if !r.WasDuplicate {
			added += r.Delta
		}
	}
	if ftx, ok := tx.(*fakePgxTx); ok {
		ftx.onCommit = append(ftx.onCommit, func() {
			if _, err := l.ApplyBatch(context.Background(), reqs); err == nil {
				l.mu.Lock()
				l.committed += added
				l.mu.Unlock()
			}
		})
	}
	return results, nil
}

type flakyMemoryLedger struct {
	*economy.MemoryLedger
	mu       sync.Mutex
	failNext error
}

func (l *flakyMemoryLedger) Apply(ctx context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	l.mu.Lock()
	if l.failNext != nil {
		err := l.failNext
		l.failNext = nil
		l.mu.Unlock()
		return economy.MutationResult{}, err
	}
	l.mu.Unlock()
	return l.MemoryLedger.Apply(ctx, req)
}

func (l *flakyMemoryLedger) ApplyBatch(ctx context.Context, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	l.mu.Lock()
	if l.failNext != nil {
		err := l.failNext
		l.failNext = nil
		l.mu.Unlock()
		return nil, err
	}
	l.mu.Unlock()
	return l.MemoryLedger.ApplyBatch(ctx, reqs)
}

type failingPGTxLedger struct {
	*economy.PGLedger
	mu       sync.Mutex
	failNext error
}

func (l *failingPGTxLedger) ApplyBatchTx(ctx context.Context, tx pgx.Tx, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	l.mu.Lock()
	if l.failNext != nil {
		err := l.failNext
		l.failNext = nil
		l.mu.Unlock()
		return nil, err
	}
	l.mu.Unlock()
	return l.PGLedger.ApplyBatchTx(ctx, tx, reqs)
}

func allCorrectAnswers(t *testing.T, duel DuelRecord, locale string) map[int]map[string]string {
	t.Helper()
	answers := make(map[int]map[string]string, len(duel.Questions))
	for i, q := range duel.Questions {
		prob, ok := mathengine.GenerateByCode(q.TemplateCode, q.Seed, locale)
		if !ok {
			t.Fatalf("failed to generate question %d (%s/%d)", i, q.TemplateCode, q.Seed)
		}
		answers[i] = prob.Solution.CorrectAnswers
	}
	return answers
}

// --- Unit tests covering Issue #12 ---

func TestDuelsHydrationFailurePropagatesAndRecovers(t *testing.T) {
	ctx := context.Background()
	store := newFakeDuelStore(false)
	svc := newFakeDuelService(store, economy.NewMemoryLedger())
	fixedNow := time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return fixedNow })
	localDate := timewindow.LocalDateString(fixedNow, "Asia/Jakarta")

	seeded, _, err := svc.StartDuel(ctx, "stu-hydrate", 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("seed StartDuel: %v", err)
	}

	wantErr := errors.New("db read unavailable")
	fresh := newFakeDuelService(store, economy.NewMemoryLedger())
	fresh.SetClockForTest(func() time.Time { return fixedNow })

	// Duels doc read failure propagates and leaves durable state untouched.
	store.loadErr = func(_, module string) error {
		if module == duelsStateModule {
			return wantErr
		}
		return nil
	}
	if _, err := fresh.GetLobbyE(ctx, "stu-hydrate", 1, "Asia/Jakarta", "en"); !errors.Is(err, wantErr) {
		t.Fatalf("GetLobbyE duels error = %v; want %v", err, wantErr)
	}

	// Energy doc read failure also propagates instead of faking 0 or max energy.
	store.loadErr = func(_, module string) error {
		if module == duelEnergyModule(localDate) {
			return wantErr
		}
		return nil
	}
	if _, err := fresh.GetLobbyE(ctx, "stu-hydrate", 1, "Asia/Jakarta", "en"); !errors.Is(err, wantErr) {
		t.Fatalf("GetLobbyE energy error = %v; want %v", err, wantErr)
	}

	// Recovery on the SAME instance succeeds cleanly and retains the seeded duel.
	store.loadErr = nil
	lobby, err := fresh.GetLobbyE(ctx, "stu-hydrate", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetLobbyE after recovery: %v", err)
	}
	if lobby.EnergyLeft != DailyEnergyMax-1 {
		t.Fatalf("EnergyLeft after recovery = %d; want %d", lobby.EnergyLeft, DailyEnergyMax-1)
	}
	snapshot, err := fresh.refreshDuels(ctx, "stu-hydrate")
	if err != nil {
		t.Fatal(err)
	}
	if len(fresh.duels)+len(fresh.studentDuels) != 0 {
		t.Fatal("durable reads populated in-memory maps")
	}
	if findDuelIndex(snapshot.Duels, seeded.ID) < 0 {
		t.Fatalf("seeded duel %s missing after recovery", seeded.ID)
	}
}

func TestDuelsStartAndAcceptRollbackOnPartialFailure(t *testing.T) {
	ctx := context.Background()
	store := newFakeDuelStore(false)
	svc := newFakeDuelService(store, economy.NewMemoryLedger())
	fixedNow := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return fixedNow })
	localDate := timewindow.LocalDateString(fixedNow, "Asia/Jakarta")
	energyErr := errors.New("energy write failed")

	// StartDuel fails during energy update -> duel creation rolls back and energy stays 0.
	store.mergeErr = func(_, module string, _ int) error {
		if module == duelEnergyModule(localDate) {
			return energyErr
		}
		return nil
	}
	if _, _, err := svc.StartDuel(ctx, "stu-rb", 1, "Asia/Jakarta", "en", "RANDOM", ""); !errors.Is(err, energyErr) {
		t.Fatalf("StartDuel error = %v; want %v", err, energyErr)
	}
	var doc duelsStateDoc
	if _, err := store.Load(ctx, "stu-rb", duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Duels) != 0 {
		t.Fatalf("expected failed StartDuel to roll back duel creation, got %d duels", len(doc.Duels))
	}
	if used, err := svc.energyUsedFor(ctx, "stu-rb", localDate); err != nil || used != 0 {
		t.Fatalf("expected 0 energy used after rolled-back StartDuel, used=%d err=%v", used, err)
	}

	// Retry succeeds cleanly.
	store.mergeErr = nil
	_, left, err := svc.StartDuel(ctx, "stu-rb", 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil || left != DailyEnergyMax-1 {
		t.Fatalf("retry StartDuel left=%d err=%v; want left=%d", left, err, DailyEnergyMax-1)
	}

	// Warm lobby to create an incoming PENDING duel.
	lobby, err := svc.GetLobbyE(ctx, "stu-rb", 1, "Asia/Jakarta", "en")
	if err != nil || len(lobby.Incoming) != 1 {
		t.Fatalf("GetLobbyE incoming=%d err=%v", len(lobby.Incoming), err)
	}
	incomingID := lobby.Incoming[0].ID

	// AcceptIncoming fails during energy update -> duel stays PENDING and energy stays 1.
	store.mergeErr = func(_, module string, _ int) error {
		if module == duelEnergyModule(localDate) {
			return energyErr
		}
		return nil
	}
	if _, err := svc.AcceptIncoming(ctx, "stu-rb", incomingID, "Asia/Jakarta", "en"); !errors.Is(err, energyErr) {
		t.Fatalf("AcceptIncoming error = %v; want %v", err, energyErr)
	}
	if _, err := store.Load(ctx, "stu-rb", duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if idx := findDuelIndex(doc.Duels, incomingID); idx < 0 || doc.Duels[idx].Record.Status != "PENDING" {
		t.Fatalf("expected incoming duel to stay PENDING after rollback, doc=%+v", doc.Duels)
	}
	if used, err := svc.energyUsedFor(ctx, "stu-rb", localDate); err != nil || used != 1 {
		t.Fatalf("expected energy used to stay 1 after rollback, used=%d err=%v", used, err)
	}

	// Retry succeeds.
	store.mergeErr = nil
	accepted, err := svc.AcceptIncoming(ctx, "stu-rb", incomingID, "Asia/Jakarta", "en")
	if err != nil || accepted.Status != "IN_PROGRESS" {
		t.Fatalf("retry AcceptIncoming status=%s err=%v", accepted.Status, err)
	}

	// Exhaust energy (1 cell remaining -> 3rd cell used by StartDuel), then verify
	// accepting a fresh incoming duel returns ErrNoEnergy and rolls back to PENDING.
	if _, _, err := svc.StartDuel(ctx, "stu-rb", 1, "Asia/Jakarta", "en", "RANDOM", ""); err != nil {
		t.Fatal(err)
	}
	if err := store.SaveMerged(ctx, "stu-rb", duelsStateModule, func(current []byte) (any, error) {
		cur, err := unmarshalDuelsDoc(current)
		if err != nil {
			return nil, err
		}
		cur.Duels = append(cur.Duels, persistedDuel{
			ID:        "pending-exhausted",
			Record:    DuelRecord{ID: "pending-exhausted", Direction: "INCOMING", Status: "PENDING", CreatedAt: fixedNow},
			Templates: templatesForGrade(1),
			Seeds:     []int64{1, 2, 3, 4, 5},
		})
		return cur, nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AcceptIncoming(ctx, "stu-rb", "pending-exhausted", "Asia/Jakarta", "en"); !errors.Is(err, ErrNoEnergy) {
		t.Fatalf("expected ErrNoEnergy on exhausted accept, got %v", err)
	}
	if _, err := store.Load(ctx, "stu-rb", duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if idx := findDuelIndex(doc.Duels, "pending-exhausted"); idx < 0 || doc.Duels[idx].Record.Status != "PENDING" {
		t.Fatalf("expected pending-exhausted to remain PENDING after ErrNoEnergy rollback, doc=%+v", doc.Duels)
	}
}

func TestDuelsCrossInstanceFreshReadAndConcurrentMerge(t *testing.T) {
	ctx := context.Background()
	store := newFakeDuelStore(false)
	ledger := economy.NewMemoryLedger()
	svcA := newFakeDuelService(store, ledger)
	svcB := newFakeDuelService(store, ledger)
	fixedNow := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)
	svcA.SetClockForTest(func() time.Time { return fixedNow })
	svcB.SetClockForTest(func() time.Time { return fixedNow })

	// Warm svcB cache before svcA starts a duel.
	if _, err := svcB.GetLobbyE(ctx, "stu-ci", 1, "Asia/Jakarta", "en"); err != nil {
		t.Fatal(err)
	}
	started, left, err := svcA.StartDuel(ctx, "stu-ci", 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil || left != DailyEnergyMax-1 {
		t.Fatalf("svcA.StartDuel left=%d err=%v", left, err)
	}
	// svcB must read durable state instead of relying on its warmed cache.
	submitted, err := svcB.SubmitDuel(ctx, "stu-ci", started.ID, "en", map[int]map[string]string{})
	if err != nil || submitted.Status != "COMPLETED" {
		t.Fatalf("svcB.SubmitDuel status=%s err=%v", submitted.Status, err)
	}
	lobbyA, err := svcA.GetLobbyE(ctx, "stu-ci", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	if lobbyA.EnergyLeft != 2 || len(lobbyA.History) != 1 || lobbyA.History[0].ID != started.ID {
		t.Fatalf("svcA did not see svcB completion: energy=%d history=%+v", lobbyA.EnergyLeft, lobbyA.History)
	}

	// Concurrent StartDuel across svcA and svcB preserves both duels and debits 2 energy.
	var wg sync.WaitGroup
	errs := make([]error, 2)
	ids := make([]string, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		d, _, err := svcA.StartDuel(ctx, "stu-ci", 1, "Asia/Jakarta", "en", "RANDOM", "")
		ids[0], errs[0] = d.ID, err
	}()
	go func() {
		defer wg.Done()
		d, _, err := svcB.StartDuel(ctx, "stu-ci", 1, "Asia/Jakarta", "en", "CLASSMATE", "")
		ids[1], errs[1] = d.ID, err
	}()
	wg.Wait()
	if errs[0] != nil || errs[1] != nil {
		t.Fatalf("concurrent StartDuel errors: %v, %v", errs[0], errs[1])
	}
	var doc duelsStateDoc
	if _, err := store.Load(ctx, "stu-ci", duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if findDuelIndex(doc.Duels, ids[0]) < 0 || findDuelIndex(doc.Duels, ids[1]) < 0 {
		t.Fatalf("concurrent StartDuel overwrote one duel: ids=%v doc=%+v", ids, doc.Duels)
	}
	if _, _, err := svcA.StartDuel(ctx, "stu-ci", 1, "Asia/Jakarta", "en", "RANDOM", ""); !errors.Is(err, ErrNoEnergy) {
		t.Fatalf("expected ErrNoEnergy on 4th duel, got %v", err)
	}
}

func TestDuelsSubmitPartialFailureAndRewardConsistency(t *testing.T) {
	ctx := context.Background()
	fixedNow := time.Date(2026, 12, 18, 10, 0, 0, 0, time.UTC)

	t.Run("single-tx TxLedger rollback on ApplyBatchTx and commit failure", func(t *testing.T) {
		store := newFakeDuelStore(true)
		ledger := &stagingTxLedger{MemoryLedger: economy.NewMemoryLedger()}
		svc := newFakeDuelService(store, ledger)
		svc.SetClockForTest(func() time.Time { return fixedNow })

		duel, _, err := svc.StartDuel(ctx, "stu-tx", 1, "Asia/Jakarta", "en", "RANDOM", "")
		if err != nil {
			t.Fatal(err)
		}

		// ApplyBatchTx error rolls back transaction cleanly.
		ledger.failNext = errors.New("ledger offline")
		if _, err := svc.SubmitDuel(ctx, "stu-tx", duel.ID, "en", map[int]map[string]string{}); !errors.Is(err, ErrRewardPending) {
			t.Fatalf("expected ErrRewardPending, got %v", err)
		}
		var doc duelsStateDoc
		if _, err := store.Load(ctx, "stu-tx", duelsStateModule, &doc); err != nil {
			t.Fatal(err)
		}
		if idx := findDuelIndex(doc.Duels, duel.ID); idx < 0 || doc.Duels[idx].Record.Status != "IN_PROGRESS" {
			t.Fatalf("expected duel to stay IN_PROGRESS after ApplyBatchTx failure, doc=%+v", doc.Duels)
		}
		if ledger.committed != 0 {
			t.Fatalf("expected 0 committed SP, got %d", ledger.committed)
		}

		// Post-ledger commit failure rolls back transaction cleanly.
		commitBoom := errors.New("commit failed")
		store.commitErr = func() error { return commitBoom }
		if _, err := svc.SubmitDuel(ctx, "stu-tx", duel.ID, "en", map[int]map[string]string{}); !errors.Is(err, commitBoom) {
			t.Fatalf("expected commit error, got %v", err)
		}
		if _, err := store.Load(ctx, "stu-tx", duelsStateModule, &doc); err != nil {
			t.Fatal(err)
		}
		if idx := findDuelIndex(doc.Duels, duel.ID); idx < 0 || doc.Duels[idx].Record.Status != "IN_PROGRESS" {
			t.Fatalf("expected duel to stay IN_PROGRESS after commit failure, doc=%+v", doc.Duels)
		}
		if ledger.committed != 0 {
			t.Fatalf("expected 0 committed SP after rollback, got %d", ledger.committed)
		}

		// Retry succeeds once.
		store.commitErr = nil
		res, err := svc.SubmitDuel(ctx, "stu-tx", duel.ID, "en", map[int]map[string]string{})
		if err != nil || res.Status != "COMPLETED" || res.RewardSP != DuelLossSP {
			t.Fatalf("retry SubmitDuel res=%+v err=%v", res, err)
		}
		if ledger.committed != DuelLossSP {
			t.Fatalf("expected committed SP %d, got %d", DuelLossSP, ledger.committed)
		}
	})

	t.Run("non-TxLedger partial failure freezes grade and matches credited amount", func(t *testing.T) {
		store := newFakeDuelStore(false)
		mem := economy.NewMemoryLedger()
		flaky := &flakyMemoryLedger{MemoryLedger: mem}
		svc1 := newFakeDuelService(store, flaky)
		svc1.SetClockForTest(func() time.Time { return fixedNow })

		duel, _, err := svc1.StartDuel(ctx, "stu-nontx", 1, "Asia/Jakarta", "en", "RANDOM", "")
		if err != nil {
			t.Fatal(err)
		}

		// Phase 2 ledger error leaves duel IN_PROGRESS with PendingGrade frozen.
		flaky.failNext = errors.New("ledger unavailable")
		if _, err := svc1.SubmitDuel(ctx, "stu-nontx", duel.ID, "en", map[int]map[string]string{}); !errors.Is(err, ErrRewardPending) {
			t.Fatalf("expected ErrRewardPending, got %v", err)
		}

		// Phase 2 now succeeds (credits 3 SP LOSS), but Phase 3 finalize SaveMerged fails.
		key := fakeDocKey("stu-nontx", duelsStateModule)
		targetCall := store.mergeCalls[key] + 2 // +1 for phase 1, +2 for phase 3
		store.mergeErr = func(studentID, module string, call int) error {
			if studentID == "stu-nontx" && module == duelsStateModule && call == targetCall {
				return errors.New("finalize write failed")
			}
			return nil
		}
		if _, err := svc1.SubmitDuel(ctx, "stu-nontx", duel.ID, "en", map[int]map[string]string{}); err == nil {
			t.Fatal("expected finalize write error")
		}
		var doc duelsStateDoc
		if _, err := store.Load(ctx, "stu-nontx", duelsStateModule, &doc); err != nil {
			t.Fatal(err)
		}
		if idx := findDuelIndex(doc.Duels, duel.ID); idx < 0 || doc.Duels[idx].Record.Status != "IN_PROGRESS" {
			t.Fatalf("expected duel to stay IN_PROGRESS after finalize failure, doc=%+v", doc.Duels)
		}

		// Fresh instance retries with ALL CORRECT answers (would be 12 SP WIN if re-graded).
		store.mergeErr = nil
		svc2 := newFakeDuelService(store, flaky)
		svc2.SetClockForTest(func() time.Time { return fixedNow })
		winAnswers := allCorrectAnswers(t, duel, "en")
		res, err := svc2.SubmitDuel(ctx, "stu-nontx", duel.ID, "en", winAnswers)
		if err != nil {
			t.Fatalf("retry SubmitDuel on fresh instance: %v", err)
		}
		if res.ScoreUnavailable || res.Status != "COMPLETED" || res.Outcome != "LOSS" || res.RewardSP != DuelLossSP {
			t.Fatalf("expected reconciled LOSS/%d SP, got %+v", DuelLossSP, res)
		}
		probe, err := mem.Apply(ctx, economy.MutationRequest{
			StudentID:      "stu-nontx",
			Currency:       economy.CurrencySP,
			Delta:          1,
			SourceType:     "PROBE",
			IdempotencyKey: "probe-nontx",
		})
		if err != nil || probe.Wallet.TotalSP != DuelLossSP+1 {
			t.Fatalf("expected wallet %d, got %+v err=%v", DuelLossSP+1, probe.Wallet, err)
		}
	})

	t.Run("pre-existing duplicate ledger key reconciles reward and outcome", func(t *testing.T) {
		store := newFakeDuelStore(false)
		mem := economy.NewMemoryLedger()
		svc := newFakeDuelService(store, mem)
		svc.SetClockForTest(func() time.Time { return fixedNow })

		duel, _, err := svc.StartDuel(ctx, "stu-dup-key", 1, "Asia/Jakarta", "en", "RANDOM", "")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := mem.Apply(ctx, economy.MutationRequest{
			StudentID:      "stu-dup-key",
			Currency:       economy.CurrencySP,
			Delta:          DuelLossSP,
			SourceType:     "STAR_DUEL_LOSS",
			SourceID:       duel.ID,
			IdempotencyKey: fmt.Sprintf("duel:%s:reward:%s", duel.ID, "stu-dup-key"),
		}); err != nil {
			t.Fatal(err)
		}
		res, err := svc.SubmitDuel(ctx, "stu-dup-key", duel.ID, "en", allCorrectAnswers(t, duel, "en"))
		if err != nil {
			t.Fatalf("SubmitDuel: %v", err)
		}
		if !res.ScoreUnavailable || res.Status != "COMPLETED" || res.Outcome != "LOSS" || res.RewardSP != DuelLossSP {
			t.Fatalf("expected LOSS/%d SP from existing ledger entry, got %+v", DuelLossSP, res)
		}
		probe, err := mem.Apply(ctx, economy.MutationRequest{
			StudentID:      "stu-dup-key",
			Currency:       economy.CurrencySP,
			Delta:          1,
			SourceType:     "PROBE",
			IdempotencyKey: "probe-dup-key",
		})
		if err != nil || probe.Wallet.TotalSP != DuelLossSP+1 {
			t.Fatalf("expected wallet %d, got %+v err=%v", DuelLossSP+1, probe.Wallet, err)
		}
	})
}

func TestDuelsHTTPStatusMapping(t *testing.T) {
	store := newFakeDuelStore(false)
	ledger := &flakyMemoryLedger{MemoryLedger: economy.NewMemoryLedger()}
	svc := newFakeDuelService(store, ledger)
	fx := reqguardtest.New(t, auth.Principal{
		ID:       "stu-http",
		Role:     auth.RoleStudent,
		Grade:    1,
		Timezone: "Asia/Jakarta",
	})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	hdr := fx.BearerHeader(t, "stu-http")

	// Store failure -> HTTP 503 on all 4 duel endpoints.
	downErr := errors.New("postgres unavailable")
	store.loadErr = func(string, string) error { return downErr }
	store.mergeErr = func(string, string, int) error { return downErr }

	if resp := api.Get("/api/v1/duels/lobby", hdr); resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("lobby with store error: got %d, want 503", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/start", hdr, map[string]any{"mode": "RANDOM"}); resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("start with store error: got %d, want 503", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/missing/accept", hdr); resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("accept with store error: got %d, want 503", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/missing/submit", hdr, map[string]any{"answers": map[string]any{}}); resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("submit with store error: got %d, want 503", resp.Code)
	}

	// Healthy store status codes.
	store.loadErr = nil
	store.mergeErr = nil

	if resp := api.Post("/api/v1/duels/unknown/accept", hdr); resp.Code != http.StatusNotFound {
		t.Fatalf("accept unknown: got %d, want 404", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/unknown/submit", hdr, map[string]any{"answers": map[string]any{}}); resp.Code != http.StatusNotFound {
		t.Fatalf("submit unknown: got %d, want 404", resp.Code)
	}

	lobbyResp := api.Get("/api/v1/duels/lobby", hdr)
	if lobbyResp.Code != http.StatusOK {
		t.Fatalf("healthy lobby: got %d, body=%s", lobbyResp.Code, lobbyResp.Body.String())
	}
	var lobby DuelLobby
	if err := json.Unmarshal(lobbyResp.Body.Bytes(), &lobby); err != nil || len(lobby.Incoming) != 1 {
		t.Fatalf("parse lobby: err=%v incoming=%d", err, len(lobby.Incoming))
	}
	incomingID := lobby.Incoming[0].ID

	if resp := api.Post("/api/v1/duels/"+incomingID+"/submit", hdr, map[string]any{"answers": map[string]any{}}); resp.Code != http.StatusConflict {
		t.Fatalf("submit pending: got %d, want 409", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/"+incomingID+"/accept", hdr); resp.Code != http.StatusOK {
		t.Fatalf("accept pending: got %d, want 200", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/"+incomingID+"/accept", hdr); resp.Code != http.StatusConflict {
		t.Fatalf("double accept: got %d, want 409", resp.Code)
	}
	ledger.failNext = errors.New("private ledger detail")
	failed := api.Post("/api/v1/duels/"+incomingID+"/submit", hdr, map[string]any{"answers": map[string]any{}})
	if failed.Code != http.StatusServiceUnavailable || strings.Contains(failed.Body.String(), "private ledger detail") || !strings.Contains(failed.Body.String(), ErrRewardPending.Error()) {
		t.Fatalf("unexpected response: %d %s", failed.Code, failed.Body.String())
	}
	if resp := api.Post("/api/v1/duels/"+incomingID+"/submit", hdr, map[string]any{"answers": map[string]any{}}); resp.Code != http.StatusOK {
		t.Fatalf("submit active: got %d, want 200", resp.Code)
	}
	if resp := api.Post("/api/v1/duels/"+incomingID+"/accept", hdr); resp.Code != http.StatusConflict {
		t.Fatalf("accept completed: got %d, want 409", resp.Code)
	}

	// Exhaust remaining 2 energy cells, then verify next start returns 429.
	for i := 0; i < DailyEnergyMax-1; i++ {
		if resp := api.Post("/api/v1/duels/start", hdr, map[string]any{"mode": "RANDOM"}); resp.Code != http.StatusOK {
			t.Fatalf("start %d: got %d, want 200", i+1, resp.Code)
		}
	}
	if resp := api.Post("/api/v1/duels/start", hdr, map[string]any{"mode": "RANDOM"}); resp.Code != http.StatusTooManyRequests {
		t.Fatalf("exhausted start: got %d, want 429", resp.Code)
	}
}

// --- PostgreSQL integration tests covering Issue #12 ---

func TestStarDuelsMultiInstanceConcurrencyPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL multi-instance duel test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)
	studentID := newSocialTestStudent(t, pool)
	if _, err := pool.Exec(ctx, `INSERT INTO student_wallets (student_id) VALUES ($1::uuid) ON CONFLICT (student_id) DO NOTHING`, studentID); err != nil {
		t.Fatalf("init wallet: %v", err)
	}

	ledger := economy.NewPGLedger(pool)
	svcA := NewServiceWithPG(pool, ledger)
	svcB := NewServiceWithPG(pool, ledger)
	day1 := time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)
	svcA.SetClockForTest(func() time.Time { return day1 })
	svcB.SetClockForTest(func() time.Time { return day1 })

	// Warm svcB lobby (creates incoming duel).
	lobbyB, err := svcB.GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en")
	if err != nil || len(lobbyB.Incoming) != 1 {
		t.Fatalf("svcB.GetLobbyE: incoming=%d err=%v", len(lobbyB.Incoming), err)
	}
	incomingID := lobbyB.Incoming[0].ID

	// svcA starts a duel; warmed svcB must load it from PG and submit it.
	outgoing, _, err := svcA.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("svcA.StartDuel: %v", err)
	}
	subOut, err := svcB.SubmitDuel(ctx, studentID, outgoing.ID, "en", map[int]map[string]string{})
	if err != nil || subOut.Status != "COMPLETED" {
		t.Fatalf("svcB.SubmitDuel(outgoing): status=%s err=%v", subOut.Status, err)
	}
	lobbyA, err := svcA.GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("svcA.GetLobbyE: %v", err)
	}
	if lobbyA.EnergyLeft != DailyEnergyMax-1 || len(lobbyA.History) != 1 || lobbyA.History[0].ID != outgoing.ID {
		t.Fatalf("unexpected svcA lobby after svcB submit: energy=%d history=%+v", lobbyA.EnergyLeft, lobbyA.History)
	}

	// Concurrent StartDuel across svcA and svcB must keep both duels and consume both cells.
	var wg sync.WaitGroup
	startErrs := make([]error, 2)
	startedIDs := make([]string, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		d, _, err := svcA.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
		startedIDs[0], startErrs[0] = d.ID, err
	}()
	go func() {
		defer wg.Done()
		d, _, err := svcB.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "CLASSMATE", "")
		startedIDs[1], startErrs[1] = d.ID, err
	}()
	wg.Wait()
	if startErrs[0] != nil || startErrs[1] != nil {
		t.Fatalf("concurrent StartDuel errs: %v, %v", startErrs[0], startErrs[1])
	}
	var doc duelsStateDoc
	if _, err := svcA.store.Load(ctx, studentID, duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{incomingID, outgoing.ID, startedIDs[0], startedIDs[1]} {
		if findDuelIndex(doc.Duels, id) < 0 {
			t.Fatalf("duel %s missing after concurrent starts: %+v", id, doc.Duels)
		}
	}
	if _, _, err := svcA.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", ""); !errors.Is(err, ErrNoEnergy) {
		t.Fatalf("expected ErrNoEnergy on 4th duel, got %v", err)
	}

	// Next day: concurrent AcceptIncoming lets exactly one succeed and spends 1 energy.
	day2 := day1.Add(24 * time.Hour)
	svcA.SetClockForTest(func() time.Time { return day2 })
	svcB.SetClockForTest(func() time.Time { return day2 })

	acceptErrs := make([]error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, acceptErrs[0] = svcA.AcceptIncoming(ctx, studentID, incomingID, "Asia/Jakarta", "en")
	}()
	go func() {
		defer wg.Done()
		_, acceptErrs[1] = svcB.AcceptIncoming(ctx, studentID, incomingID, "Asia/Jakarta", "en")
	}()
	wg.Wait()
	okCount, conflictCount := 0, 0
	for _, err := range acceptErrs {
		switch {
		case err == nil:
			okCount++
		case errors.Is(err, ErrDuelNotActive):
			conflictCount++
		default:
			t.Fatalf("unexpected concurrent AcceptIncoming err: %v", err)
		}
	}
	if okCount != 1 || conflictCount != 1 {
		t.Fatalf("concurrent AcceptIncoming ok=%d conflict=%d; want 1 and 1", okCount, conflictCount)
	}
	if used, err := svcA.energyUsedFor(ctx, studentID, timewindow.LocalDateString(day2, "Asia/Jakarta")); err != nil || used != 1 {
		t.Fatalf("expected day2 energy used = 1, got %d err=%v", used, err)
	}

	// Concurrent SubmitDuel across svcA and svcB credits wallet exactly once.
	subResults := make([]DuelRecord, 2)
	subErrs := make([]error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		subResults[0], subErrs[0] = svcA.SubmitDuel(ctx, studentID, incomingID, "en", map[int]map[string]string{})
	}()
	go func() {
		defer wg.Done()
		subResults[1], subErrs[1] = svcB.SubmitDuel(ctx, studentID, incomingID, "en", map[int]map[string]string{})
	}()
	wg.Wait()
	if subErrs[0] != nil || subErrs[1] != nil {
		t.Fatalf("concurrent SubmitDuel errs: %v, %v", subErrs[0], subErrs[1])
	}
	if subResults[0].Status != "COMPLETED" || subResults[1].Status != "COMPLETED" || subResults[0].RewardSP != subResults[1].RewardSP || subResults[0].Outcome != subResults[1].Outcome {
		t.Fatalf("concurrent SubmitDuel mismatch: %+v vs %+v", subResults[0], subResults[1])
	}
	var txCount int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM currency_transactions WHERE idempotency_key = $1`, fmt.Sprintf("duel:%s:reward:%s", incomingID, studentID)).Scan(&txCount); err != nil {
		t.Fatal(err)
	}
	if txCount != 1 {
		t.Fatalf("expected 1 ledger tx for incoming duel, got %d", txCount)
	}
	var totalSP int64
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&totalSP); err != nil {
		t.Fatal(err)
	}
	if want := subOut.RewardSP + subResults[0].RewardSP; totalSP != want {
		t.Fatalf("wallet total_sp=%d; want %d", totalSP, want)
	}
}

func TestStarDuelsPartialFailureAndLedgerAtomicityPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL partial-failure duel test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)
	studentID := newSocialTestStudent(t, pool)
	if _, err := pool.Exec(ctx, `INSERT INTO student_wallets (student_id) VALUES ($1::uuid) ON CONFLICT (student_id) DO NOTHING`, studentID); err != nil {
		t.Fatalf("init wallet: %v", err)
	}

	pgLedger := economy.NewPGLedger(pool)
	fixedNow := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	svc1 := NewServiceWithPG(pool, pgLedger)
	svc1.SetClockForTest(func() time.Time { return fixedNow })

	lobby, err := svc1.GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en")
	if err != nil || len(lobby.Incoming) != 1 {
		t.Fatalf("GetLobbyE: incoming=%d err=%v", len(lobby.Incoming), err)
	}
	incomingID := lobby.Incoming[0].ID

	d1, _, err := svc1.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("StartDuel d1: %v", err)
	}

	// Canceled context propagates errors without corrupting PG or poisoning future calls.
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := svc1.GetLobbyE(canceledCtx, studentID, 1, "Asia/Jakarta", "en"); err == nil {
		t.Fatal("expected canceled context error on GetLobbyE")
	}
	if _, _, err := svc1.StartDuel(canceledCtx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", ""); err == nil {
		t.Fatal("expected canceled context error on StartDuel")
	}
	if _, err := svc1.AcceptIncoming(canceledCtx, studentID, incomingID, "Asia/Jakarta", "en"); err == nil {
		t.Fatal("expected canceled context error on AcceptIncoming")
	}
	if _, err := svc1.SubmitDuel(canceledCtx, studentID, d1.ID, "en", map[int]map[string]string{}); err == nil {
		t.Fatal("expected canceled context error on SubmitDuel")
	}

	// Start 2 more duels to exhaust day1 energy, then verify AcceptIncoming rolls back.
	d2, _, err := svc1.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", "")
	if err != nil {
		t.Fatalf("StartDuel d2: %v", err)
	}
	if _, _, err := svc1.StartDuel(ctx, studentID, 1, "Asia/Jakarta", "en", "RANDOM", ""); err != nil {
		t.Fatalf("StartDuel d3: %v", err)
	}
	if _, err := svc1.AcceptIncoming(ctx, studentID, incomingID, "Asia/Jakarta", "en"); !errors.Is(err, ErrNoEnergy) {
		t.Fatalf("expected ErrNoEnergy on exhausted AcceptIncoming, got %v", err)
	}
	var doc duelsStateDoc
	if _, err := svc1.store.Load(ctx, studentID, duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if idx := findDuelIndex(doc.Duels, incomingID); idx < 0 || doc.Duels[idx].Record.Status != "PENDING" {
		t.Fatalf("expected incoming duel to stay PENDING after ErrNoEnergy rollback, doc=%+v", doc.Duels)
	}

	// failingTxLedger simulates an ApplyBatchTx failure: duel remains IN_PROGRESS and zero ledger rows written.
	flakyPG := &failingPGTxLedger{PGLedger: pgLedger, failNext: errors.New("ledger tx failed")}
	svcFail := NewServiceWithPG(pool, flakyPG)
	svcFail.SetClockForTest(func() time.Time { return fixedNow })
	if _, err := svcFail.SubmitDuel(ctx, studentID, d1.ID, "en", map[int]map[string]string{}); !errors.Is(err, ErrRewardPending) {
		t.Fatalf("expected ErrRewardPending, got %v", err)
	}
	if _, err := svc1.store.Load(ctx, studentID, duelsStateModule, &doc); err != nil {
		t.Fatal(err)
	}
	if idx := findDuelIndex(doc.Duels, d1.ID); idx < 0 || doc.Duels[idx].Record.Status != "IN_PROGRESS" {
		t.Fatalf("expected d1 to stay IN_PROGRESS after failed ApplyBatchTx, doc=%+v", doc.Duels)
	}
	var txCount int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM currency_transactions WHERE idempotency_key = $1`, fmt.Sprintf("duel:%s:reward:%s", d1.ID, studentID)).Scan(&txCount); err != nil {
		t.Fatal(err)
	}
	var totalSP int64
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&totalSP); err != nil {
		t.Fatal(err)
	}
	if txCount != 0 || totalSP != 0 {
		t.Fatalf("expected 0 tx and 0 SP after rolled-back submit, txCount=%d totalSP=%d", txCount, totalSP)
	}

	// Healthy fresh instance retries d1 and commits completion + reward atomically.
	svcHealthy := NewServiceWithPG(pool, pgLedger)
	svcHealthy.SetClockForTest(func() time.Time { return fixedNow })
	retryLobby, err := svcHealthy.GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en")
	if err != nil || retryLobby.EnergyLeft != 0 || len(retryLobby.Active) != 3 {
		t.Fatalf("reload after failed submit: %v, active=%d energy=%d", err, len(retryLobby.Active), retryLobby.EnergyLeft)
	}
	var resumeID string
	for _, active := range retryLobby.Active {
		if active.ID == d1.ID && reflect.DeepEqual(active.Questions, d1.Questions) {
			resumeID = active.ID
		}
	}
	if resumeID == "" {
		t.Fatal("original questions unavailable on reload")
	}
	res1, err := svcHealthy.SubmitDuel(ctx, studentID, resumeID, "en", map[int]map[string]string{})
	if err != nil || res1.Status != "COMPLETED" || res1.RewardSP <= 0 {
		t.Fatalf("retry d1: res=%+v err=%v", res1, err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM currency_transactions WHERE idempotency_key = $1`, fmt.Sprintf("duel:%s:reward:%s", d1.ID, studentID)).Scan(&txCount); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&totalSP); err != nil {
		t.Fatal(err)
	}
	if txCount != 1 || totalSP != res1.RewardSP {
		t.Fatalf("expected 1 tx and %d SP after retry, txCount=%d totalSP=%d", res1.RewardSP, txCount, totalSP)
	}

	// Pre-existing legacy ledger row (3 SP LOSS) + fresh instance submitting winning answers
	// reconciles recorded RewardSP and Outcome with the actually credited amount.
	if _, err := pgLedger.Apply(ctx, economy.MutationRequest{
		StudentID:      studentID,
		Currency:       economy.CurrencySP,
		Delta:          DuelLossSP,
		SourceType:     "STAR_DUEL_LOSS",
		SourceID:       d2.ID,
		IdempotencyKey: fmt.Sprintf("duel:%s:reward:%s", d2.ID, studentID),
	}); err != nil {
		t.Fatalf("seed legacy ledger row: %v", err)
	}
	res2, err := svcHealthy.SubmitDuel(ctx, studentID, d2.ID, "en", allCorrectAnswers(t, d2, "en"))
	if err != nil {
		t.Fatalf("SubmitDuel d2: %v", err)
	}
	if !res2.ScoreUnavailable || res2.Status != "COMPLETED" || res2.Outcome != "LOSS" || res2.RewardSP != DuelLossSP {
		t.Fatalf("expected d2 reconciled to LOSS/%d SP, got %+v", DuelLossSP, res2)
	}
	if err := pool.QueryRow(ctx, `SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid`, studentID).Scan(&totalSP); err != nil {
		t.Fatal(err)
	}
	if want := res1.RewardSP + DuelLossSP; totalSP != want {
		t.Fatalf("wallet total_sp=%d; want %d", totalSP, want)
	}

	// History cap promotion: a newly completed duel originally sitting beyond duelsStateCap
	// must be promoted to index 0 and retained in History after reload.
	capDoc := duelsStateDoc{}
	for i := 0; i < duelsStateCap; i++ {
		id := fmt.Sprintf("cap-completed-%d", i)
		capDoc.Duels = append(capDoc.Duels, persistedDuel{
			ID:     id,
			Record: DuelRecord{ID: id, Status: "COMPLETED", Outcome: "WIN", RewardSP: DuelWinSP},
		})
	}
	capDoc.Duels = append(capDoc.Duels, persistedDuel{
		ID:        "tail-active",
		Record:    DuelRecord{ID: "tail-active", Status: "IN_PROGRESS", OpponentScore: 3, CreatedAt: fixedNow},
		Templates: templatesForGrade(1),
		Seeds:     []int64{11, 22, 33, 44, 55},
	})
	if err := svcHealthy.store.Save(ctx, studentID, duelsStateModule, capDoc); err != nil {
		t.Fatal(err)
	}
	tailRes, err := svcHealthy.SubmitDuel(ctx, studentID, "tail-active", "en", nil)
	if err != nil || tailRes.Status != "COMPLETED" {
		t.Fatalf("SubmitDuel tail-active: res=%+v err=%v", tailRes, err)
	}
	reloadedLobby, err := NewServiceWithPG(pool, pgLedger).GetLobbyE(ctx, studentID, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(reloadedLobby.History) != duelsStateCap || reloadedLobby.History[0].ID != "tail-active" {
		t.Fatalf("expected tail-active promoted to history[0] within cap %d, got len=%d first=%+v", duelsStateCap, len(reloadedLobby.History), reloadedLobby.History)
	}
}

func TestResumeAcceptedDuelAndClassmateLimit(t *testing.T) {
	ctx := context.Background()
	store := newFakeDuelStore(false)
	ledger := &flakyMemoryLedger{MemoryLedger: economy.NewMemoryLedger()}
	svc := newFakeDuelService(store, ledger)
	now := time.Date(2026, 12, 23, 16, 59, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	lobby, err := svc.GetLobbyE(ctx, "student", 1, "Asia/Jakarta", "en")
	if err != nil || len(lobby.Incoming) != 1 {
		t.Fatal("missing invitation", err)
	}
	duel, err := svc.AcceptIncoming(ctx, "student", lobby.Incoming[0].ID, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.StartDuel(ctx, "student", 1, "Asia/Jakarta", "en", "RANDOM", duel.Opponent.ID); !errors.Is(err, ErrClassmateLimit) {
		t.Fatal("repeat opponent via alternate mode", err)
	}
	fresh := newFakeDuelService(store, ledger)
	fresh.SetClockForTest(func() time.Time { return now })
	lobby, err = fresh.GetLobbyE(ctx, "student", 1, "Asia/Jakarta", "en")
	if err != nil || len(lobby.Active) != 1 || lobby.Active[0].ID != duel.ID || len(lobby.Active[0].Questions) != 5 || lobby.EnergyLeft != 2 {
		t.Fatal("accepted duel unavailable", err)
	}
	ledger.failNext = errors.New("unavailable")
	if _, err = fresh.SubmitDuel(ctx, "student", duel.ID, "en", allCorrectAnswers(t, duel, "en")); !errors.Is(err, ErrRewardPending) {
		t.Fatal(err)
	}
	now = now.Add(activeDuelTTL + time.Hour)
	lobby, err = svc.GetLobbyE(ctx, "student", 1, "Asia/Jakarta", "id")
	if err != nil || len(lobby.Active) != 1 || !lobby.Active[0].RewardPending {
		t.Fatal("lost pending reward", err)
	}
	done, err := svc.SubmitDuel(ctx, "student", duel.ID, "id", nil)
	if err != nil || done.PlayerScore != 5 {
		t.Fatal("lost original score", err)
	}
	if _, _, err := svc.StartDuel(ctx, "student", 1, "Asia/Jakarta", "en", "CLASSMATE", duel.Opponent.ID); err != nil {
		t.Fatal(err)
	}
}

func TestConcurrentCrewJoinKeepsOneRosterPG(t *testing.T) {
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
	student := newSocialTestStudent(t, pool)
	var crews []string
	for range 2 {
		svc := NewServiceWithPG(pool, nil)
		crew, err := svc.GetOrCreateCrewE(ctx, newSocialTestStudent(t, pool), "Test Pilot", 1)
		if err != nil {
			t.Fatal(err)
		}
		crews = append(crews, crew.CrewCode)
	}
	var wg sync.WaitGroup
	for _, code := range crews {
		wg.Go(func() { _, _ = NewServiceWithPG(pool, nil).JoinCrew(ctx, student, "Test Pilot", 1, code) })
	}
	wg.Wait()
	var pointer crewMembershipDoc
	svc := NewServiceWithPG(pool, nil)
	if found, err := svc.store.LoadShared(ctx, crewScope, memberKeyPrefix+student, &pointer); err != nil || !found {
		t.Fatal("missing membership", err)
	}
	count := 0
	for _, code := range crews {
		var roster crewStateDoc
		if _, err := svc.store.LoadShared(ctx, crewScope, crewKeyPrefix+code, &roster); err != nil {
			t.Fatal(err)
		}
		for _, member := range roster.Members {
			if member.StudentID == student {
				count++
				if pointer.Code != code {
					t.Fatal("stale roster")
				}
			}
		}
	}
	if count != 1 {
		t.Fatalf("found %d memberships", count)
	}
}

func TestCrewRepairAndStaleLeavePG(t *testing.T) {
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
	student := newSocialTestStudent(t, pool)
	svc := NewServiceWithPG(pool, nil)
	first, err := svc.GetOrCreateCrewE(ctx, student, "Test Pilot", 1)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := svc.store.DeleteShared(ctx, crewScope, crewKeyPrefix+first.CrewCode); err != nil {
			t.Error(err)
		}
	})
	// A legacy leave removed the roster entry but left the pointer intact.
	if err := svc.store.SaveShared(ctx, crewScope, crewKeyPrefix+first.CrewCode, crewStateDoc{Code: first.CrewCode, Name: first.Name}); err != nil {
		t.Fatal(err)
	}
	repaired, err := svc.JoinCrew(ctx, student, "Test Pilot", 1, first.CrewCode)
	if err != nil || len(repaired.Members) != 1 || repaired.Members[0].StudentID != student {
		t.Fatalf("repair failed: %v", err)
	}

	// Pause a leave after hydration, then let another instance commit a join.
	other := NewServiceWithPG(pool, nil)
	target, err := other.GetOrCreateCrewE(ctx, newSocialTestStudent(t, pool), "Other Pilot", 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := other.JoinCrew(ctx, student, "Test Pilot", 1, target.CrewCode); err != nil {
		t.Fatal(err)
	}
	svc.mu.Lock()
	_, err = svc.createPersonalCrewLocked(ctx, student, "Test Pilot", 1)
	svc.mu.Unlock()
	if err == nil {
		t.Fatal("stale leave replaced a newer membership")
	}
	current, err := NewServiceWithPG(pool, nil).GetOrCreateCrewE(ctx, student, "Test Pilot", 1)
	if err != nil || current.CrewCode != target.CrewCode || len(current.Members) != 2 {
		t.Fatalf("committed join lost: %v", err)
	}
	left, err := other.LeaveCrewE(ctx, student, "Test Pilot", 1)
	if err != nil || left.CrewCode == target.CrewCode || len(left.Members) != 1 {
		t.Fatalf("fresh leave failed: %v", err)
	}
	var old crewStateDoc
	if found, err := svc.store.LoadShared(ctx, crewScope, crewKeyPrefix+target.CrewCode, &old); err != nil || !found || len(old.Members) != 1 {
		t.Fatalf("old roster after leave: %v", err)
	}
}
