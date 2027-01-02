package supernova

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

// memoryStateStore simulates phase2_state shared across two API service instances.
type memoryStateStore struct {
	mu   sync.Mutex
	docs map[string][]byte
}

func newMemoryStateStore() *memoryStateStore {
	return &memoryStateStore{docs: make(map[string][]byte)}
}

func (m *memoryStateStore) Load(_ context.Context, studentID, module string, dest any) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	raw, ok := m.docs[studentID+":"+module]
	if !ok {
		return false, nil
	}
	return true, json.Unmarshal(raw, dest)
}

func (m *memoryStateStore) SaveMerged(_ context.Context, studentID, module string, merge func(current []byte) (any, error)) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	key := studentID + ":" + module
	val, err := merge(m.docs[key])
	if err != nil {
		return err
	}
	raw, err := json.Marshal(val)
	if err != nil {
		return err
	}
	m.docs[key] = raw
	return nil
}

func TestSuperSightPersistsAcrossInstancesAndDeletesOnFinish(t *testing.T) {
	ctx := t.Context()
	store := newMemoryStateStore()
	ledger := economy.NewMemoryLedger()
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)

	svcA := NewServiceWithStore(store, ledger)
	svcA.SetClockForTest(func() time.Time { return now })

	started, err := svcA.StartSuperSight(ctx, "pilot", "Asia/Jakarta", "en", false)
	if err != nil {
		t.Fatalf("StartSuperSight: %v", err)
	}
	targets := append([]DiffTarget(nil), svcA.sightSess[started.SessionID].targets...)
	if len(targets) != SuperSightDiffCount {
		t.Fatalf("got %d targets, want %d", len(targets), SuperSightDiffCount)
	}

	// Tap first target on instance A.
	hit, sessA, err := svcA.TapSuperSight(ctx, "pilot", started.SessionID, targets[0].X, targets[0].Y, "en")
	if err != nil || !hit || sessA.FoundCount != 1 {
		t.Fatalf("first tap on A: hit=%v found=%d err=%v", hit, sessA.FoundCount, err)
	}

	// Simulate API restart: brand-new service instance B sharing the same store.
	svcB := NewServiceWithStore(store, ledger)
	svcB.SetClockForTest(func() time.Time { return now.Add(15 * time.Second) })

	for i := 1; i < len(targets); i++ {
		hit, sessB, err := svcB.TapSuperSight(ctx, "pilot", started.SessionID, targets[i].X, targets[i].Y, "en")
		if err != nil || !hit {
			t.Fatalf("tap %d on B: hit=%v err=%v", i+1, hit, err)
		}
		if i == len(targets)-1 && (!sessB.Completed || sessB.Score != 50) {
			t.Fatalf("final tap on B: completed=%v score=%d", sessB.Completed, sessB.Score)
		}
	}

	// Finished session must be deleted from persisted store so a third instance returns ErrSightNotFound.
	svcC := NewServiceWithStore(store, ledger)
	svcC.SetClockForTest(func() time.Time { return now.Add(20 * time.Second) })
	if _, _, err := svcC.TapSuperSight(ctx, "pilot", started.SessionID, targets[0].X, targets[0].Y, "en"); !errors.Is(err, ErrSightNotFound) {
		t.Fatalf("expected ErrSightNotFound after finish+restart, got %v", err)
	}

	// Weekly score must be persisted and visible on instance C.
	hub := svcC.GetHub(ctx, "pilot", "Asia/Jakarta", 1)
	if hub.WeeklyDiamondScore != 50 {
		t.Fatalf("weekly score on C = %d, want 50", hub.WeeklyDiamondScore)
	}
}

func TestSuperWarpPersistsAcrossInstancesAndKeepsItsResult(t *testing.T) {
	ctx := t.Context()
	store := newMemoryStateStore()
	ledger := economy.NewMemoryLedger()
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)

	svcA := NewServiceWithStore(store, ledger)
	svcA.SetClockForTest(func() time.Time { return now })

	started, err := svcA.StartSuperWarp(ctx, "pilot", "Asia/Jakarta", "en", 3, false)
	if err != nil {
		t.Fatalf("StartSuperWarp: %v", err)
	}
	answers := warpAnswersFromScreen(t, svcA, started, "en")

	// Pause on instance A.
	now = now.Add(15 * time.Second)
	clockA, err := svcA.PauseSuperWarp(ctx, "pilot", started.SessionID, 1)
	if err != nil || !clockA.Paused || clockA.RemainingS != 105 {
		t.Fatalf("pause on A: %+v err=%v", clockA, err)
	}

	// Simulate API restart: instance B resumes and finishes the sprint.
	svcB := NewServiceWithStore(store, ledger)
	svcB.SetClockForTest(func() time.Time { return now.Add(2 * time.Minute) })

	clockB, err := svcB.ResumeSuperWarp(ctx, "pilot", started.SessionID, 1)
	if err != nil || clockB.Paused || clockB.RemainingS != 105 {
		t.Fatalf("resume on B: %+v err=%v", clockB, err)
	}

	score, hub, err := svcB.FinishSuperWarp(ctx, "pilot", started.SessionID, "en", answers)
	if err != nil || score != len(started.Questions) {
		t.Fatalf("finish on B: score=%d want=%d err=%v", score, len(started.Questions), err)
	}
	if hub.WeeklyDiamondScore != len(started.Questions) {
		t.Fatalf("weekly score = %d, want %d", hub.WeeklyDiamondScore, len(started.Questions))
	}

	// A finish whose reply was lost in a restart gets the same result, not a new grade.
	svcC := NewServiceWithStore(store, ledger)
	svcC.SetClockForTest(func() time.Time { return now.Add(3 * time.Minute) })
	again, hubC, err := svcC.FinishSuperWarp(ctx, "pilot", started.SessionID, "en", nil)
	if err != nil || again != score || hubC.WeeklyDiamondScore != score || len(hubC.History) != 1 {
		t.Fatalf("finish again on C: score=%d hub=%+v err=%v", again, hubC, err)
	}
	if review := svcC.WarpReview("pilot", started.SessionID, "en"); len(review) != score || !review[0].IsCorrect {
		t.Fatalf("review on C: %+v", review)
	}
	// It is gone a day later.
	svcD := NewServiceWithStore(store, ledger)
	svcD.SetClockForTest(func() time.Time { return now.Add(staleSessionRetention + 10*time.Minute) })
	if _, _, err := svcD.FinishSuperWarp(ctx, "pilot", started.SessionID, "en", answers); !errors.Is(err, ErrWarpNotFound) {
		t.Fatalf("expected ErrWarpNotFound a day later, got %v", err)
	}
}

func TestStaleSessionsArePrunedAfterOneDay(t *testing.T) {
	ctx := t.Context()
	store := newMemoryStateStore()
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)

	svcA := NewServiceWithStore(store, nil)
	svcA.SetClockForTest(func() time.Time { return now })

	sight, err := svcA.StartSuperSight(ctx, "pilot", "Asia/Jakarta", "en", true)
	if err != nil {
		t.Fatal(err)
	}
	warp, err := svcA.StartSuperWarp(ctx, "pilot", "Asia/Jakarta", "en", 2, true)
	if err != nil {
		t.Fatal(err)
	}

	// Advance > 1 day past deadline.
	svcB := NewServiceWithStore(store, nil)
	svcB.SetClockForTest(func() time.Time { return now.Add(staleSessionRetention + 10*time.Minute) })

	if _, _, err := svcB.TapSuperSight(ctx, "pilot", sight.SessionID, 0.5, 0.5, "en"); !errors.Is(err, ErrSightNotFound) {
		t.Fatalf("expected stale sight session to return ErrSightNotFound, got %v", err)
	}
	if _, _, err := svcB.FinishSuperWarp(ctx, "pilot", warp.SessionID, "en", nil); !errors.Is(err, ErrWarpNotFound) {
		t.Fatalf("expected stale warp session to return ErrWarpNotFound, got %v", err)
	}
	var doc supernovaSessionsDoc
	if found, err := store.Load(ctx, "pilot", supernovaSessionsModule, &doc); err != nil {
		t.Fatalf("load sessions doc: %v", err)
	} else if found {
		if _, ok := doc.Sight[sight.SessionID]; ok {
			t.Fatalf("expected stale sight session %s to be deleted from store", sight.SessionID)
		}
		if _, ok := doc.Warp[warp.SessionID]; ok {
			t.Fatalf("expected stale warp session %s to be deleted from store", warp.SessionID)
		}
	}
}

func TestSessionNotFoundReturnsHTTP404WithStructuredCode(t *testing.T) {
	svc := NewServiceWithStore(newMemoryStateStore(), nil)
	fx := reqguardtest.New(t, auth.Principal{ID: "pilot", Role: auth.RoleStudent, Grade: 3, Timezone: "Asia/Jakarta"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)

	cases := []struct {
		name string
		path string
		body map[string]any
	}{
		{"sight tap", "/api/v1/super-nova/super-sight/tap", map[string]any{"sessionId": "missing-sight", "x": 0.5, "y": 0.5}},
		{"sight finish", "/api/v1/super-nova/super-sight/finish", map[string]any{"sessionId": "missing-sight"}},
		{"warp pause", "/api/v1/super-nova/super-warp/pause", map[string]any{"sessionId": "missing-warp", "pause": 1}},
		{"warp resume", "/api/v1/super-nova/super-warp/resume", map[string]any{"sessionId": "missing-warp", "pause": 1}},
		{"warp finish", "/api/v1/super-nova/super-warp/finish", map[string]any{"sessionId": "missing-warp", "answers": map[string]any{}}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res := api.Post(tc.path, fx.BearerHeader(t, "pilot"), tc.body)
			if res.Code != http.StatusNotFound {
				t.Fatalf("status=%d body=%s; want 404", res.Code, res.Body.String())
			}
			var payload struct {
				Code   string `json:"code"`
				Status int    `json:"status"`
			}
			if err := json.Unmarshal(res.Body.Bytes(), &payload); err != nil {
				t.Fatalf("decode error body: %v (%s)", err, res.Body.String())
			}
			if payload.Code != CodeSessionNotFound {
				t.Fatalf("error code=%q want %q (body=%s)", payload.Code, CodeSessionNotFound, res.Body.String())
			}
		})
	}
}

func TestSuperSightProceduralGeneratorThousandSeeds(t *testing.T) {
	if len(sightCatalog) < 18 {
		t.Fatalf("expected ~20 catalog objects, got %d", len(sightCatalog))
	}
	for seed := int64(1); seed <= 1000; seed++ {
		puzzle := generateSightPuzzle(seed, seed%2 == 0, "test")
		if len(puzzle.targets) != SuperSightDiffCount {
			t.Fatalf("seed %d: got %d targets, want %d", seed, len(puzzle.targets), SuperSightDiffCount)
		}
		if len(puzzle.sceneA) != len(sightCatalog) {
			t.Fatalf("seed %d: sceneA has %d objects, want %d", seed, len(puzzle.sceneA), len(sightCatalog))
		}
		if len(puzzle.sceneB) == 0 || len(puzzle.sceneB) > len(puzzle.sceneA) {
			t.Fatalf("seed %d: unexpected sceneB len %d", seed, len(puzzle.sceneB))
		}
		for i, tgt := range puzzle.targets {
			if tgt.Radius <= 0 || tgt.X-tgt.Radius < 0 || tgt.X+tgt.Radius > 1 ||
				tgt.Y-tgt.Radius < 0 || tgt.Y+tgt.Radius > 1 {
				t.Fatalf("seed %d target %d out of bounds: %+v", seed, i, tgt)
			}
			for j := 0; j < i; j++ {
				other := puzzle.targets[j]
				dist := math.Hypot(tgt.X-other.X, tgt.Y-other.Y)
				if dist < tgt.Radius+other.Radius {
					t.Fatalf("seed %d targets %d and %d overlap: dist=%.4f < %.4f", seed, i, j, dist, tgt.Radius+other.Radius)
				}
				if dist < sightMinSpacing-1e-9 {
					t.Fatalf("seed %d targets %d and %d below min spacing: dist=%.4f < %.4f", seed, i, j, dist, sightMinSpacing)
				}
			}
		}
	}
}

func TestSuperSightChallengeFairnessAndPracticeVariety(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC) })

	// Two students in the same week on attempt #1 get the exact same puzzle.
	s1, err := svc.StartSuperSight(ctx, "student-a", "Asia/Jakarta", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	s2, err := svc.StartSuperSight(ctx, "student-b", "Asia/Jakarta", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	if s1.PuzzleID != s2.PuzzleID {
		t.Fatalf("challenge attempt 1 puzzle ID mismatch: %q vs %q", s1.PuzzleID, s2.PuzzleID)
	}
	if !slices.Equal(s1.SceneA, s2.SceneA) || !slices.Equal(s1.SceneB, s2.SceneB) {
		t.Fatal("same week and attempt produced different scenes for two students")
	}

	// Response JSON must not contain a plain "differences" list.
	fullJSON, err := json.Marshal(s1)
	if err != nil {
		t.Fatal(err)
	}
	var generic map[string]any
	if err := json.Unmarshal(fullJSON, &generic); err != nil {
		t.Fatal(err)
	}
	if _, hasDiffs := generic["differences"]; hasDiffs {
		t.Fatalf("SuperSightSession leaked plain differences field: %s", string(fullJSON))
	}
	if _, hasTargets := generic["targets"]; hasTargets {
		t.Fatalf("SuperSightSession leaked targets field: %s", string(fullJSON))
	}

	// Five practice games in a row should produce at least 4 distinct puzzles.
	seen := make(map[string]bool)
	for i := 0; i < 5; i++ {
		ps, err := svc.StartSuperSight(ctx, "student-a", "Asia/Jakarta", "en", true)
		if err != nil {
			t.Fatal(err)
		}
		if ps.PuzzleID == s1.PuzzleID {
			t.Fatalf("practice puzzle matched challenge puzzle ID %q", ps.PuzzleID)
		}
		raw, _ := json.Marshal(ps.SceneB)
		seen[string(raw)] = true
	}
	if len(seen) < 4 {
		t.Fatalf("expected at least 4 distinct practice scenes out of 5, got %d", len(seen))
	}
}

func TestWeekKeyAroundSundayMidnightAcrossTimezones(t *testing.T) {
	// 2026-12-06 is a Sunday in UTC; 2026-12-07 is Monday (ISO week 2026-W50).
	// Week before is 2026-W49.
	cases := []struct {
		name string
		utc  time.Time
		tz   string
		want string
	}{
		// Asia/Jakarta (UTC+7): Monday 00:00 WIB == Sunday 17:00 UTC.
		{"Jakarta Sunday 23:59", time.Date(2026, 12, 6, 16, 59, 0, 0, time.UTC), "Asia/Jakarta", "2026-W49"},
		{"Jakarta Monday 00:30", time.Date(2026, 12, 6, 17, 30, 0, 0, time.UTC), "Asia/Jakarta", "2026-W50"},

		// Asia/Makassar (UTC+8): Monday 00:00 WITA == Sunday 16:00 UTC.
		{"Makassar Sunday 23:59", time.Date(2026, 12, 6, 15, 59, 0, 0, time.UTC), "Asia/Makassar", "2026-W49"},
		{"Makassar Monday 00:01", time.Date(2026, 12, 6, 16, 1, 0, 0, time.UTC), "Asia/Makassar", "2026-W50"},

		// America/New_York (EST UTC-5 in Dec): Monday 00:00 EST == Monday 05:00 UTC.
		{"NewYork Sunday 23:59", time.Date(2026, 12, 7, 4, 59, 0, 0, time.UTC), "America/New_York", "2026-W49"},
		{"NewYork Monday 00:01", time.Date(2026, 12, 7, 5, 1, 0, 0, time.UTC), "America/New_York", "2026-W50"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := timewindow.ISOWeekKey(tc.utc, tc.tz); got != tc.want {
				t.Fatalf("ISOWeekKey(%s, %s) = %q, want %q", tc.utc.Format(time.RFC3339), tc.tz, got, tc.want)
			}
		})
	}
}

func TestWeekNSessionDoesNotAffectWeekNPlusOneScore(t *testing.T) {
	ctx := t.Context()
	store := newMemoryStateStore()
	ledger := economy.NewMemoryLedger()
	svc := NewServiceWithStore(store, ledger)

	// Week 49: Saturday 2026-12-05 10:00 WIB (03:00 UTC).
	weekN := time.Date(2026, 12, 5, 3, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return weekN })
	sess, err := svc.StartSuperSight(ctx, "pilot", "Asia/Jakarta", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	targets := append([]DiffTarget(nil), svc.sightSess[sess.SessionID].targets...)
	for _, tgt := range targets {
		if _, _, err := svc.TapSuperSight(ctx, "pilot", sess.SessionID, tgt.X, tgt.Y, "en"); err != nil {
			t.Fatal(err)
		}
	}
	if got := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 1).WeeklyDiamondScore; got != 50 {
		t.Fatalf("week N score = %d, want 50", got)
	}

	// Week 50: Monday 2026-12-07 00:30 WIB (Sunday 2026-12-06 17:30 UTC).
	weekNPlus1 := time.Date(2026, 12, 6, 17, 30, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return weekNPlus1 })
	if got := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 1).WeeklyDiamondScore; got != 0 {
		t.Fatalf("week N+1 score leaked from week N: got %d, want 0", got)
	}
}

func TestSightModeSeparation(t *testing.T) {
	// The partition assumes each catalog index identifies a unique position.
	catalogPositions := map[[2]float64]bool{}
	for _, item := range sightCatalog {
		pos := [2]float64{item.base.X, item.base.Y}
		if catalogPositions[pos] {
			t.Fatalf("duplicate catalog position %v", pos)
		}
		catalogPositions[pos] = true
	}
	type layout [SuperSightDiffCount][2]float64
	positions := func(p sightPuzzle) layout {
		t.Helper()
		if len(p.targets) != SuperSightDiffCount {
			t.Fatalf("got %d targets", len(p.targets))
		}
		var l layout
		for i, tgt := range p.targets {
			l[i] = [2]float64{tgt.X, tgt.Y}
		}
		slices.SortFunc(l[:], func(a, b [2]float64) int {
			if c := cmp.Compare(a[0], b[0]); c != 0 {
				return c
			}
			return cmp.Compare(a[1], b[1])
		})
		return l
	}
	challenge := generateSightPuzzle(challengeSightSeed("2026-W53", 6), false, "challenge")
	practice := generateSightPuzzle(practiceSightSeed(7511), true, "practice")
	if positions(challenge) == positions(practice) {
		t.Fatalf("practice revealed attempt six: %v", positions(challenge))
	}
	seen := map[layout]bool{}
	for i := int64(1); i <= 4096; i++ {
		seen[positions(generateSightPuzzle(practiceSightSeed(i), true, "practice"))] = true
	}
	if len(seen) < 1000 {
		t.Fatalf("only %d practice layouts", len(seen))
	}
	for w := 1; w <= 53; w++ {
		week := fmt.Sprintf("2026-W%02d", w)
		for a := 1; a <= 100; a++ {
			p := generateSightPuzzle(challengeSightSeed(week, a), false, "challenge")
			if seen[positions(p)] {
				t.Fatalf("%s attempt %d overlaps practice", week, a)
			}
		}
	}
}

func TestSightResumesLegacyLayout(t *testing.T) {
	// Before mode separation this challenge seed produced an odd index sum.
	seed := challengeSightSeed("2026-W53", 6)
	legacy := sightPuzzleFromSeed(seed, false, "legacy")
	if !legacy.practiceLayout {
		t.Fatal("expected a layout now reserved for practice")
	}
	legacy.targets[0].Found = true
	restored := sightFromPersisted(&persistedSightState{Seed: seed, PuzzleID: legacy.id, Targets: legacy.targets})
	if !slices.Equal(restored.sceneA, legacy.sceneA) || !slices.Equal(restored.sceneB, legacy.sceneB) || !slices.Equal(restored.targets, legacy.targets) {
		t.Fatal("resuming a saved session changed its scene or progress")
	}
}

func TestSightExhaustionPreservesChallengeAttempt(t *testing.T) {
	for _, persistent := range []bool{false, true} {
		t.Run(fmt.Sprintf("persistent=%t", persistent), func(t *testing.T) {
			svc := NewService(nil)
			if persistent {
				svc = NewServiceWithStore(newMemoryStateStore(), economy.NewMemoryLedger())
			}
			svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC) })
			start := func() (SuperSightSession, error) {
				return svc.StartSuperSight(t.Context(), "pilot", "Asia/Jakarta", "en", false)
			}
			catalog := sightCatalog
			t.Cleanup(func() { sightCatalog = catalog })
			sightCatalog = nil
			if _, err := start(); err == nil {
				t.Fatal("empty catalog should reject challenge")
			}
			sightCatalog = catalog
			session, err := start()
			if err != nil {
				t.Fatal(err)
			}
			if want := "ss-" + svc.weekKey("Asia/Jakarta") + "-a1"; session.PuzzleID != want {
				t.Fatalf("got %s after generation failure, want %s", session.PuzzleID, want)
			}
		})
	}
}
