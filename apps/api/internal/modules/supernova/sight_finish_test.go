package supernova

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

const sightTZ = "Asia/Jakarta"

// sightClock is 11:00 on a Tuesday in Jakarta, inside the ranked window.
type sightClock struct{ now time.Time }

func newSightClock() *sightClock {
	return &sightClock{now: time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)}
}

func (c *sightClock) use(svc *Service) *Service {
	svc.SetClockForTest(func() time.Time { return c.now })
	return svc
}

// playSight starts a round and finds the given number of differences.
func playSight(t *testing.T, svc *Service, practice bool, find int) SuperSightSession {
	t.Helper()
	sess, err := svc.StartSuperSight(t.Context(), "pilot", sightTZ, "en", practice)
	if err != nil {
		t.Fatal(err)
	}
	targets := append([]DiffTarget(nil), svc.sightSess[sess.SessionID].targets...)
	for _, target := range targets[:find] {
		hit, next, err := svc.TapSuperSight(t.Context(), "pilot", sess.SessionID, target.X, target.Y, "en")
		if err != nil || !hit {
			t.Fatalf("tap: hit=%v err=%v", hit, err)
		}
		sess = next
	}
	return sess
}

func wantSightHub(t *testing.T, svc *Service, weekly, entries int) HubSummary {
	t.Helper()
	hub := svc.GetHub(t.Context(), "pilot", sightTZ, 1)
	if hub.WeeklyDiamondScore != weekly || len(hub.History) != entries {
		t.Fatalf("weekly=%d history=%+v; want %d with %d entries", hub.WeeklyDiamondScore, hub.History, weekly, entries)
	}
	return hub
}

func TestSuperSightOverdueRoundIsRecordedFromTheHub(t *testing.T) {
	for _, after := range []time.Duration{6 * time.Minute, time.Hour, 25 * time.Hour} {
		for _, restart := range []bool{false, true} {
			clock, store, ledger := newSightClock(), newMemoryStateStore(), economy.NewMemoryLedger()
			svc := clock.use(NewServiceWithStore(store, ledger))
			deadline := clock.now.Add(SuperSightTimeLimitS * time.Second)
			sess := playSight(t, svc, false, 4)
			wantSightHub(t, svc, 0, 0) // still running

			clock.now = clock.now.Add(after)
			if restart {
				svc = clock.use(NewServiceWithStore(store, ledger))
			}
			hub := wantSightHub(t, svc, 40, 1)
			if !hub.History[0].RecordedAt.Equal(deadline) {
				t.Errorf("after %v: recorded at %v; want the deadline %v", after, hub.History[0].RecordedAt, deadline)
			}
			wantSightHub(t, svc, 40, 1)

			var doc supernovaSessionsDoc
			if _, err := store.Load(t.Context(), "pilot", supernovaSessionsModule, &doc); err != nil || len(doc.Sight) != 0 {
				t.Errorf("after %v: round still stored: %+v err=%v", after, doc.Sight, err)
			}
			if after < staleSessionRetention {
				// The tab that was left open learns how the round ended.
				_, late, err := svc.TapSuperSight(t.Context(), "pilot", sess.SessionID, 0, 0, "en")
				if !errors.Is(err, ErrSessionEnded) || late.EndReason != SightEndTimeUp || late.Score != 40 || late.WrongCount != 0 {
					t.Errorf("late tap: %+v err=%v", late, err)
				}
			}
		}
	}
}

func TestSuperSightOverdueRoundIsRecordedWithoutAStore(t *testing.T) {
	clock := newSightClock()
	svc := clock.use(NewService(nil))
	playSight(t, svc, false, 2)
	clock.now = clock.now.Add(6 * time.Minute)
	wantSightHub(t, svc, 20, 1)
}

func TestSuperSightCleanUpRecordsBeforeItDeletes(t *testing.T) {
	stale := staleSessionRetention + 10*time.Minute
	touch := map[string]func(svc *Service, id string) error{
		"tap": func(svc *Service, id string) error {
			_, _, err := svc.TapSuperSight(t.Context(), "pilot", id, 0, 0, "en")
			return err
		},
		"finish": func(svc *Service, id string) error {
			_, err := svc.FinishSuperSight(t.Context(), "pilot", id, "en")
			return err
		},
		// Saving any other session prunes the stored document.
		"start warp": func(svc *Service, _ string) error {
			_, err := svc.StartSuperWarp(t.Context(), "pilot", sightTZ, "en", 1, true)
			return err
		},
		"start sight": func(svc *Service, _ string) error {
			_, err := svc.StartSuperSight(t.Context(), "pilot", sightTZ, "en", true)
			return err
		},
	}
	for name, call := range touch {
		for _, restart := range []bool{false, true} {
			clock, store := newSightClock(), newMemoryStateStore()
			svc := clock.use(NewServiceWithStore(store, nil))
			sess := playSight(t, svc, false, 4)
			clock.now = clock.now.Add(stale)
			if restart {
				svc = clock.use(NewServiceWithStore(store, nil))
			}
			if err := call(svc, sess.SessionID); err != nil && !errors.Is(err, ErrSightNotFound) {
				t.Fatalf("%s: %v", name, err)
			}
			// A fresh process shows only what was stored.
			wantSightHub(t, clock.use(NewServiceWithStore(store, nil)), 40, 1)
		}
	}
}

func TestSuperSightOverdueRoundCountsForItsOwnWeek(t *testing.T) {
	clock := newSightClock()
	clock.now = time.Date(2026, 12, 5, 14, 58, 0, 0, time.UTC) // Saturday 21:58 in Jakarta
	svc := clock.use(NewServiceWithStore(newMemoryStateStore(), nil))
	week := svc.weekKey(sightTZ)
	playSight(t, svc, false, 3)
	clock.now = clock.now.Add(40 * time.Hour) // Monday
	wantSightHub(t, svc, 0, 1)
	if got := svc.weeklyScores["pilot:"+week]; got != 30 {
		t.Fatalf("score of %s = %d; want 30", week, got)
	}
}

func TestSuperSightFinishRecordsOnce(t *testing.T) {
	for _, tc := range []struct {
		name   string
		wait   time.Duration
		reason string
	}{
		{"left early", time.Minute, SightEndLeft},
		{"time up", SuperSightTimeLimitS*time.Second + 1, SightEndTimeUp},
	} {
		for _, practice := range []bool{false, true} {
			clock := newSightClock()
			svc := clock.use(NewServiceWithStore(newMemoryStateStore(), economy.NewMemoryLedger()))
			sess := playSight(t, svc, practice, 2)
			clock.now = clock.now.Add(tc.wait)
			if _, err := svc.FinishSuperSight(t.Context(), "other-pilot", sess.SessionID, "en"); !errors.Is(err, ErrSightNotFound) {
				t.Fatalf("%s: another pilot ended the round: %v", tc.name, err)
			}
			for range 2 {
				done, err := svc.FinishSuperSight(t.Context(), "pilot", sess.SessionID, "en")
				if err != nil || !done.Completed || done.Score != 20 || done.EndReason != tc.reason {
					t.Fatalf("%s: %+v err=%v", tc.name, done, err)
				}
			}
			weekly := 20
			if practice {
				weekly = 0
			}
			wantSightHub(t, svc, weekly, 1)
			clock.now = clock.now.Add(time.Hour)
			wantSightHub(t, svc, weekly, 1)
		}
	}
}

func TestSuperSightRoundWithoutAFindIsNotRecordedWhenAbandoned(t *testing.T) {
	clock := newSightClock()
	svc := clock.use(NewServiceWithStore(newMemoryStateStore(), nil))
	left := playSight(t, svc, false, 0)
	if done, err := svc.FinishSuperSight(t.Context(), "pilot", left.SessionID, "en"); err != nil || !done.Completed {
		t.Fatalf("finish: %+v err=%v", done, err)
	}
	playSight(t, svc, false, 0)
	clock.now = clock.now.Add(6 * time.Minute)
	wantSightHub(t, svc, 0, 0)
}

func TestSuperSightEndReasonOfATap(t *testing.T) {
	svc := newSightClock().use(NewService(nil))
	if sess := playSight(t, svc, true, 4); sess.EndReason != "" {
		t.Fatalf("running round has end reason %q", sess.EndReason)
	}
	if sess := playSight(t, svc, true, 5); sess.EndReason != SightEndCompleted {
		t.Fatalf("end reason %q; want %q", sess.EndReason, SightEndCompleted)
	}
	sess := playSight(t, svc, true, 0)
	for range SuperSightMaxWrong {
		_, sess, _ = svc.TapSuperSight(t.Context(), "pilot", sess.SessionID, 0, 0, "en")
	}
	if sess.EndReason != SightEndTooManyWrong {
		t.Fatalf("end reason %q; want %q", sess.EndReason, SightEndTooManyWrong)
	}
}

func TestSuperSightOverdueRoundWaitsForTheLedger(t *testing.T) {
	clock, store := newSightClock(), newMemoryStateStore()
	ledger := &retrySightLedger{MemoryLedger: economy.NewMemoryLedger(), unavailable: true}
	svc := clock.use(NewServiceWithStore(store, ledger))
	sess := playSight(t, svc, false, 4)
	clock.now = clock.now.Add(6 * time.Minute)
	wantSightHub(t, svc, 0, 0)
	if _, err := svc.FinishSuperSight(t.Context(), "pilot", sess.SessionID, "en"); !errors.Is(err, ErrRewardPending) {
		t.Fatalf("finish err=%v; want ErrRewardPending", err)
	}
	// Two days later and after a restart the round is still there.
	clock.now = clock.now.Add(48 * time.Hour)
	svc = clock.use(NewServiceWithStore(store, ledger))
	wantSightHub(t, svc, 0, 0)
	ledger.unavailable = false
	wantSightHub(t, svc, 40, 1)
	wantSightHub(t, svc, 40, 1)
}

func TestSuperSightHTTPFinish(t *testing.T) {
	clock := newSightClock()
	svc := clock.use(NewServiceWithStore(newMemoryStateStore(), nil))
	fx := reqguardtest.New(t, auth.Principal{ID: "pilot", Role: auth.RoleStudent, Grade: 3, Timezone: sightTZ})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	sess := playSight(t, svc, false, 1)
	clock.now = clock.now.Add(6 * time.Minute)

	const path = "/api/v1/super-nova/super-sight/finish"
	if res := api.Post(path, map[string]any{"sessionId": sess.SessionID}); res.Code != http.StatusUnauthorized {
		t.Fatalf("signed out: status=%d; want 401", res.Code)
	}
	res := api.Post(path, fx.BearerHeader(t, "pilot"), map[string]any{"sessionId": sess.SessionID})
	var got SuperSightSession
	if err := json.Unmarshal(res.Body.Bytes(), &got); err != nil || res.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s err=%v", res.Code, res.Body.String(), err)
	}
	if !got.Completed || got.Score != 10 || got.EndReason != SightEndTimeUp {
		t.Fatalf("finished round: %+v", got)
	}
}
