package supernova

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

const warpTZ = "Asia/Jakarta"

// warpAnswersFromScreen answers every question the way a child can: only
// through the option buttons or the boxes that the question itself brings.
func warpAnswersFromScreen(t *testing.T, svc *Service, start SuperWarpStart, locale string) map[int]map[string]string {
	t.Helper()
	state := svc.warpSess[start.SessionID]
	answers := make(map[int]map[string]string, len(start.Questions))
	for i, wq := range start.Questions {
		problem, ok := mathengine.GenerateByCodeVersion(state.templates[i], state.templateVersions[i], state.seeds[i], locale)
		if !ok {
			t.Fatalf("question %d (%s) could not be regenerated", wq.Index, state.templates[i])
		}
		right := problem.Solution.CorrectAnswers
		given := map[string]string{}
		if wq.Question.InputType == mathengine.InputMCQ {
			for _, option := range wq.Question.Options {
				if option.Key == right["choice"] {
					given["choice"] = option.Key
				}
			}
		} else {
			for _, part := range wq.Question.Parts {
				given[part.Key] = right[part.Key]
			}
		}
		answers[wq.Index] = given
	}
	return answers
}

func TestSuperWarpEveryQuestionCanBeAnsweredFromTheScreen(t *testing.T) {
	svc := NewService(nil)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC) })
	for grade := 1; grade <= 6; grade++ {
		for _, locale := range []string{"en", "id"} {
			start, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, locale, grade, true)
			if err != nil {
				t.Fatal(err)
			}
			answers := warpAnswersFromScreen(t, svc, start, locale)
			score, _, err := svc.FinishSuperWarp(t.Context(), "pilot", start.SessionID, locale, answers)
			if err != nil || score != len(start.Questions) {
				t.Errorf("grade %d %s: score=%d err=%v; want %d", grade, locale, score, err, len(start.Questions))
			}
		}
	}
}

func TestSuperWarpPauseKeepsTimeAndAnswers(t *testing.T) {
	for _, practice := range []bool{true, false} {
		svc := NewService(nil)
		now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
		svc.SetClockForTest(func() time.Time { return now })
		start, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, "en", 1, practice)
		if err != nil {
			t.Fatal(err)
		}
		if start.PausesLeft != WarpMaxPauses {
			t.Fatalf("pausesLeft=%d; want %d", start.PausesLeft, WarpMaxPauses)
		}
		if _, err := svc.PauseSuperWarp(t.Context(), "other-pilot", start.SessionID, 1); !errors.Is(err, ErrWarpNotFound) {
			t.Fatalf("another pilot paused the sprint: %v", err)
		}

		now = now.Add(10 * time.Second)
		clock, err := svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, 1)
		if err != nil || !clock.Paused || clock.RemainingS != 110 || clock.PausesLeft != WarpMaxPauses-1 {
			t.Fatalf("pause: %+v err=%v", clock, err)
		}
		// A repeated request (lost reply) neither costs a pause nor moves the clock.
		now = now.Add(5 * time.Minute)
		clock, err = svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, 1)
		if err != nil || clock.RemainingS != 110 || clock.PausesLeft != WarpMaxPauses-1 {
			t.Fatalf("repeated pause: %+v err=%v", clock, err)
		}
		for range 2 {
			clock, err = svc.ResumeSuperWarp(t.Context(), "pilot", start.SessionID, 1)
			if err != nil || clock.Paused || clock.RemainingS != 110 {
				t.Fatalf("resume: %+v err=%v", clock, err)
			}
		}

		now = now.Add(110 * time.Second)
		answers := warpAnswersFromScreen(t, svc, start, "en")
		score, hub, err := svc.FinishSuperWarp(t.Context(), "pilot", start.SessionID, "en", answers)
		if err != nil || score != len(start.Questions) {
			t.Fatalf("practice=%t: score=%d err=%v; want every answer to count", practice, score, err)
		}
		wantWeekly := len(start.Questions)
		if practice {
			wantWeekly = 0
		}
		if hub.WeeklyDiamondScore != wantWeekly {
			t.Fatalf("practice=%t: weekly score=%d; want %d", practice, hub.WeeklyDiamondScore, wantWeekly)
		}
		if _, err := svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, 1); !errors.Is(err, ErrWarpFinished) {
			t.Fatalf("pause after finish: %v; want ErrWarpFinished", err)
		}
	}
}

// If the reply to a pause is lost, the page plays on while the server clock
// stands still. The answers still count.
func TestSuperWarpFinishWhilePausedCounts(t *testing.T) {
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	start, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, "en", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, 1); err != nil {
		t.Fatal(err)
	}
	now = now.Add(10 * time.Minute)
	answers := warpAnswersFromScreen(t, svc, start, "en")
	if score, _, err := svc.FinishSuperWarp(t.Context(), "pilot", start.SessionID, "en", answers); err != nil || score != len(start.Questions) {
		t.Fatalf("score=%d err=%v", score, err)
	}
}

// A request that timed out in the browser can still arrive, after the student
// has moved on. It is refused and must not touch the clock of a later moment.
func TestSuperWarpRefusesRequestsOutOfOrder(t *testing.T) {
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	start, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, "en", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	type change func(ctx context.Context, studentID, sessionID string, pause int) (WarpClock, error)
	step := func(name string, change change, pause int, want WarpClock) {
		t.Helper()
		want.SessionID = start.SessionID
		if got, err := change(t.Context(), "pilot", start.SessionID, pause); err != nil || got != want {
			t.Fatalf("%s: %+v err=%v; want %+v", name, got, err, want)
		}
	}
	refused := func(name string, change change, pause int) {
		t.Helper()
		if got, err := change(t.Context(), "pilot", start.SessionID, pause); !errors.Is(err, ErrWarpPauseOrder) {
			t.Fatalf("%s: %+v err=%v; want ErrWarpPauseOrder", name, got, err)
		}
	}

	refused("second pause before the first", svc.PauseSuperWarp, 2)
	refused("resume before any pause", svc.ResumeSuperWarp, 1)
	step("first pause", svc.PauseSuperWarp, 1, WarpClock{Paused: true, RemainingS: 120, PausesLeft: 2})
	now = now.Add(time.Minute)
	step("first resume", svc.ResumeSuperWarp, 1, WarpClock{RemainingS: 120, PausesLeft: 2})
	now = now.Add(10 * time.Second)
	refused("late first pause", svc.PauseSuperWarp, 1)
	refused("third pause before the second", svc.PauseSuperWarp, 3)

	// The refusals neither stopped the clock nor cost a pause.
	step("second pause", svc.PauseSuperWarp, 2, WarpClock{Paused: true, RemainingS: 110, PausesLeft: 1})
	now = now.Add(time.Minute)
	refused("late first resume", svc.ResumeSuperWarp, 1)
	step("repeated second pause", svc.PauseSuperWarp, 2, WarpClock{Paused: true, RemainingS: 110, PausesLeft: 1})

	// The second resume never arrives and the page plays on until the third
	// pause. No time is lost, and that pause can be ended as usual.
	now = now.Add(20 * time.Second)
	step("third pause", svc.PauseSuperWarp, 3, WarpClock{Paused: true, RemainingS: 110, PausesLeft: 0})
	refused("late second resume", svc.ResumeSuperWarp, 2)
	step("third resume", svc.ResumeSuperWarp, 3, WarpClock{RemainingS: 110, PausesLeft: 0})
}

func TestSuperWarpPauseLimitAndDeadline(t *testing.T) {
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	start, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, "en", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	for pause := 1; pause <= WarpMaxPauses; pause++ {
		if _, err := svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, pause); err != nil {
			t.Fatalf("pause %d: %v", pause, err)
		}
		now = now.Add(time.Minute)
		if _, err := svc.ResumeSuperWarp(t.Context(), "pilot", start.SessionID, pause); err != nil {
			t.Fatalf("resume %d: %v", pause, err)
		}
	}
	if _, err := svc.PauseSuperWarp(t.Context(), "pilot", start.SessionID, WarpMaxPauses+1); !errors.Is(err, ErrWarpPauseLimit) {
		t.Fatalf("pause %d: %v; want ErrWarpPauseLimit", WarpMaxPauses+1, err)
	}
	// The refused pause did not stop the clock.
	now = now.Add((WarpDurationS + WarpFinishGraceS + 1) * time.Second)
	if _, _, err := svc.FinishSuperWarp(t.Context(), "pilot", start.SessionID, "en", nil); !errors.Is(err, ErrWarpExpired) {
		t.Fatalf("finish after the deadline: %v; want ErrWarpExpired", err)
	}

	late, err := svc.StartSuperWarp(t.Context(), "pilot", warpTZ, "en", 1, true)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add((WarpDurationS + WarpFinishGraceS + 1) * time.Second)
	if _, err := svc.PauseSuperWarp(t.Context(), "pilot", late.SessionID, 1); !errors.Is(err, ErrWarpExpired) {
		t.Fatalf("pause after the deadline: %v; want ErrWarpExpired", err)
	}
}

func TestSuperWarpHTTPPauseResumeAndExpired(t *testing.T) {
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	fx := reqguardtest.New(t, auth.Principal{ID: "pilot", Role: auth.RoleStudent, Grade: 1, Timezone: warpTZ})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	post := func(action string, body map[string]any, wantStatus int, out any) {
		t.Helper()
		resp := api.Post("/api/v1/super-nova/super-warp/"+action+"?locale=en", fx.BearerHeader(t, "pilot"), body)
		if resp.Code != wantStatus {
			t.Fatalf("%s status=%d body=%s; want %d", action, resp.Code, resp.Body.String(), wantStatus)
		}
		if out != nil {
			if err := json.Unmarshal(resp.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}

	var start SuperWarpStart
	post("start", map[string]any{"isPractice": true}, http.StatusOK, &start)
	session := func(pause int) map[string]any {
		return map[string]any{"sessionId": start.SessionID, "pause": pause}
	}
	post("pause", map[string]any{"sessionId": "warp-unknown", "pause": 1}, http.StatusNotFound, nil)
	post("pause", session(0), http.StatusUnprocessableEntity, nil)
	post("pause", session(2), http.StatusConflict, nil)
	post("resume", session(1), http.StatusConflict, nil)

	for pause := 1; pause <= WarpMaxPauses; pause++ {
		var clock WarpClock
		post("pause", session(pause), http.StatusOK, &clock)
		if !clock.Paused {
			t.Fatalf("sprint is not paused: %+v", clock)
		}
		now = now.Add(3 * time.Minute)
		post("resume", session(pause), http.StatusOK, &clock)
		if clock.Paused || clock.RemainingS != WarpDurationS {
			t.Fatalf("resumed clock: %+v", clock)
		}
	}
	post("pause", session(WarpMaxPauses+1), http.StatusConflict, nil)

	now = now.Add(10 * time.Minute)
	finish := map[string]any{"sessionId": start.SessionID, "answers": map[string]map[string]string{"1": {"answer": "1"}}}
	// The retry after a lost reply has to say the same thing.
	for range 2 {
		var result struct {
			Score   int  `json:"score"`
			Expired bool `json:"expired"`
		}
		post("finish", finish, http.StatusOK, &result)
		if result.Score != 0 || !result.Expired {
			t.Fatalf("late finish: %+v; want expired with score 0", result)
		}
	}
}
