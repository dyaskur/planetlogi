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
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

type retrySightLedger struct {
	*economy.MemoryLedger
	unavailable bool
}

func (l *retrySightLedger) Apply(ctx context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	if l.unavailable {
		return economy.MutationResult{}, errors.New("ledger unavailable")
	}
	return l.MemoryLedger.Apply(ctx, req)
}

func TestSuperSightRetriesFrozenScoreAfterRewardFailure(t *testing.T) {
	ctx := t.Context()
	ledger := &retrySightLedger{MemoryLedger: economy.NewMemoryLedger(), unavailable: true}
	svc := NewService(ledger)
	svc.SetClockForTest(func() time.Time { return time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC) })
	session, err := svc.StartSuperSight(ctx, "pilot", "Asia/Jakarta", "en", false)
	if err != nil {
		t.Fatal(err)
	}
	targets := append([]DiffTarget(nil), svc.sightSess[session.SessionID].targets...)
	tap := func(student string, x, y float64) (bool, SuperSightSession, error) {
		return svc.TapSuperSight(ctx, student, session.SessionID, x, y, "en")
	}
	if hit, _, err := tap("other-pilot", targets[0].X, targets[0].Y); err == nil || hit {
		t.Fatalf("other student could tap: hit=%t err=%v", hit, err)
	}
	if hit, state, err := tap("pilot", targets[0].X, targets[0].Y); err != nil || !hit || state.Score != 10 || state.WrongCount != 0 {
		t.Fatalf("first correct tap: hit=%t state=%+v err=%v", hit, state, err)
	}
	// Repeating an already found point must not award additional points.
	if hit, state, err := tap("pilot", targets[0].X, targets[0].Y); err != nil || hit || state.Score != 10 || state.FoundCount != 1 {
		t.Fatalf("duplicate tap: hit=%t state=%+v err=%v", hit, state, err)
	}
	for wrong := 2; wrong < 5; wrong++ {
		if hit, state, err := tap("pilot", 0, 0); err != nil || hit || state.Completed || state.WrongCount != wrong {
			t.Fatalf("miss %d: hit=%t state=%+v err=%v", wrong, hit, state, err)
		}
	}
	if _, state, err := tap("pilot", 0, 0); !errors.Is(err, ErrRewardPending) || state.WrongCount != 5 {
		t.Fatalf("final miss: state=%+v err=%v; want pending reward", state, err)
	}
	if hub := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 1); hub.WeeklyDiamondScore != 0 || len(hub.History) != 0 {
		t.Fatalf("failed reward recorded a score: %+v", hub)
	}
	ledger.unavailable = false
	for range 2 {
		if hit, state, err := tap("pilot", targets[1].X, targets[1].Y); !errors.Is(err, ErrSessionEnded) || hit || !state.Completed || state.Score != 10 {
			t.Fatalf("tap after reaching limit: hit=%t state=%+v err=%v", hit, state, err)
		}
	}
	hub := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 1)
	if hub.WeeklyDiamondScore != 10 || len(hub.History) != 1 || hub.History[0].Score != 10 {
		t.Fatalf("recovered score was not recorded exactly once: %+v", hub)
	}
}

func TestSuperNovaHistoryPaginatesNewestFirst(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	var oldest, newest string
	for i := 0; i <= HubHistoryPageSize; i++ {
		session, err := svc.StartSuperSight(ctx, "pilot", "Asia/Jakarta", "en", true)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			oldest = session.SessionID
		}
		newest = session.SessionID
		now = now.Add(6 * time.Minute)
		if _, _, err := svc.TapSuperSight(ctx, "pilot", session.SessionID, 0, 0, "en"); !errors.Is(err, ErrSessionEnded) {
			t.Fatalf("expire practice session %d: %v", i, err)
		}
	}
	first := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 0)
	if first.HistoryPage != 1 || first.HistoryPages != 2 || len(first.History) != HubHistoryPageSize || first.History[0].ID != newest {
		t.Fatalf("unexpected first history page: %+v", first)
	}
	last := svc.GetHub(ctx, "pilot", "Asia/Jakarta", 99)
	if last.HistoryPage != 2 || len(last.History) != 1 || last.History[0].ID != oldest {
		t.Fatalf("unexpected last history page: %+v", last)
	}
	for i := 1; i < len(first.History); i++ {
		if !first.History[i-1].RecordedAt.After(first.History[i].RecordedAt) {
			t.Fatal("history is not newest first")
		}
	}
	if hub := svc.GetHub(ctx, "other-pilot", "Asia/Jakarta", 1); len(hub.History) != 0 {
		t.Fatalf("another student's history was visible: %+v", hub.History)
	}
}

func TestSuperWarpScoresSubmittedAnswersOnce(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	const tz = "Asia/Jakarta"
	session, err := svc.StartSuperWarp(ctx, "pilot", tz, "id", 3, false)
	if err != nil {
		t.Fatal(err)
	}
	if session.DurationS != 120 || session.AutoSkipS != 10 || len(session.Questions) < 2 {
		t.Fatalf("unexpected sprint configuration: %+v", session)
	}
	// Use the generated problem's solution as an input fixture. Leave all
	// other questions unanswered and include an out-of-range answer.
	state := svc.warpSess[session.SessionID]
	problem, ok := mathengine.GenerateByCode(state.templates[0], state.seeds[0], "id")
	if !ok {
		t.Fatal("first question could not be regenerated")
	}
	answers := map[int]map[string]string{
		1: problem.Solution.CorrectAnswers, len(session.Questions) + 1: problem.Solution.CorrectAnswers,
	}
	if _, _, err := svc.FinishSuperWarp(ctx, "other-pilot", session.SessionID, "id", answers); err == nil {
		t.Fatal("another pilot could finish the session")
	}
	now = now.Add(120 * time.Second)
	score, _, err := svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "id", answers)
	if err != nil || score != 1 {
		t.Fatalf("score=%d err=%v; want one point for the single correct answer", score, err)
	}
	now = now.Add(time.Minute)
	score, _, err = svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "id", nil)
	if err != nil || score != 1 {
		t.Fatalf("retry score=%d err=%v; want the original result", score, err)
	}
	hub := svc.GetHub(ctx, "pilot", tz, 1)
	if hub.WeeklyDiamondScore != 1 || len(hub.History) != 1 || hub.History[0].ID != session.SessionID {
		t.Fatalf("ranked sprint not recorded exactly once: %+v", hub)
	}
}

func TestSuperWarpRetriesFrozenScoreAfterRewardFailure(t *testing.T) {
	ctx := t.Context()
	ledger := &retrySightLedger{MemoryLedger: economy.NewMemoryLedger(), unavailable: true}
	svc := NewService(ledger)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })
	const tz = "Asia/Jakarta"

	session, err := svc.StartSuperWarp(ctx, "pilot", tz, "en", 3, false)
	if err != nil {
		t.Fatal(err)
	}
	state := svc.warpSess[session.SessionID]
	q1, ok := mathengine.GenerateByCode(state.templates[0], state.seeds[0], "en")
	if !ok {
		t.Fatal("first question could not be regenerated")
	}
	q2, ok := mathengine.GenerateByCode(state.templates[1], state.seeds[1], "en")
	if !ok {
		t.Fatal("second question could not be regenerated")
	}

	firstAnswers := map[int]map[string]string{1: q1.Solution.CorrectAnswers}
	expandedAnswers := map[int]map[string]string{
		1: q1.Solution.CorrectAnswers,
		2: q2.Solution.CorrectAnswers,
	}

	// First on-time finish grades score 1 and freezes it, but ledger fails.
	if _, _, err := svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "en", firstAnswers); !errors.Is(err, ErrRewardPending) {
		t.Fatalf("first finish err=%v; want ErrRewardPending", err)
	}
	if hub := svc.GetHub(ctx, "pilot", tz, 1); hub.WeeklyDiamondScore != 0 || len(hub.History) != 0 {
		t.Fatalf("failed reward recorded a score: %+v", hub)
	}

	// Advance past the server deadline + grace window while ledger is still down.
	now = now.Add((WarpDurationS + WarpFinishGraceS + 60) * time.Second)
	if _, _, err := svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "en", expandedAnswers); !errors.Is(err, ErrRewardPending) {
		t.Fatalf("second finish err=%v; want ErrRewardPending", err)
	}
	if hub := svc.GetHub(ctx, "pilot", tz, 1); hub.WeeklyDiamondScore != 0 || len(hub.History) != 0 {
		t.Fatalf("second failed reward recorded a score: %+v", hub)
	}

	// Once the ledger recovers, retrying must persist the frozen on-time score (1),
	// ignoring both the extra Q2 answer and the expired clock.
	ledger.unavailable = false
	score, _, err := svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "en", expandedAnswers)
	if err != nil || score != 1 {
		t.Fatalf("recovered score=%d err=%v; want frozen score 1", score, err)
	}
	hub := svc.GetHub(ctx, "pilot", tz, 1)
	if hub.WeeklyDiamondScore != 1 || len(hub.History) != 1 || hub.History[0].Score != 1 {
		t.Fatalf("recovered frozen score not recorded once: %+v", hub)
	}

	// Repeated retry after an ambiguous network drop stays idempotent.
	score, _, err = svc.FinishSuperWarp(ctx, "pilot", session.SessionID, "en", firstAnswers)
	if err != nil || score != 1 {
		t.Fatalf("idempotent retry score=%d err=%v; want 1", score, err)
	}
	hub = svc.GetHub(ctx, "pilot", tz, 1)
	if hub.WeeklyDiamondScore != 1 || len(hub.History) != 1 || hub.History[0].Score != 1 {
		t.Fatalf("idempotent retry duplicated score: %+v", hub)
	}
}

func TestSuperWarpHTTPFrozenScoreRetryAndIdempotency(t *testing.T) {
	ledger := &retrySightLedger{MemoryLedger: economy.NewMemoryLedger(), unavailable: true}
	svc := NewService(ledger)
	now := time.Date(2026, 12, 1, 4, 0, 0, 0, time.UTC)
	svc.SetClockForTest(func() time.Time { return now })

	fx := reqguardtest.New(t,
		auth.Principal{ID: "pilot", Role: auth.RoleStudent, Grade: 3, Timezone: "Asia/Jakarta"},
	)
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)

	startResp := api.Post("/api/v1/super-nova/super-warp/start?locale=en", fx.BearerHeader(t, "pilot"), map[string]any{
		"isPractice": false,
	})
	if startResp.Code != http.StatusOK {
		t.Fatalf("start status=%d body=%s", startResp.Code, startResp.Body.String())
	}
	var started struct {
		SessionID string `json:"sessionId"`
	}
	if err := json.Unmarshal(startResp.Body.Bytes(), &started); err != nil {
		t.Fatalf("decode start response: %v", err)
	}
	state := svc.warpSess[started.SessionID]
	q1, ok := mathengine.GenerateByCode(state.templates[0], state.seeds[0], "en")
	if !ok {
		t.Fatal("first question could not be regenerated")
	}
	q2, ok := mathengine.GenerateByCode(state.templates[1], state.seeds[1], "en")
	if !ok {
		t.Fatal("second question could not be regenerated")
	}

	firstFinish := api.Post("/api/v1/super-nova/super-warp/finish?locale=en", fx.BearerHeader(t, "pilot"), map[string]any{
		"sessionId": started.SessionID,
		"answers": map[string]map[string]string{
			"1": q1.Solution.CorrectAnswers,
		},
	})
	if firstFinish.Code != http.StatusServiceUnavailable {
		t.Fatalf("first finish status=%d body=%s; want 503", firstFinish.Code, firstFinish.Body.String())
	}

	now = now.Add((WarpDurationS + WarpFinishGraceS + 60) * time.Second)
	ledger.unavailable = false

	retryFinish := api.Post("/api/v1/super-nova/super-warp/finish?locale=en", fx.BearerHeader(t, "pilot"), map[string]any{
		"sessionId": started.SessionID,
		"answers": map[string]map[string]string{
			"1": q1.Solution.CorrectAnswers,
			"2": q2.Solution.CorrectAnswers,
		},
	})
	if retryFinish.Code != http.StatusOK {
		t.Fatalf("retry finish status=%d body=%s; want 200", retryFinish.Code, retryFinish.Body.String())
	}
	var retryBody struct {
		Score int        `json:"score"`
		Hub   HubSummary `json:"hub"`
	}
	if err := json.Unmarshal(retryFinish.Body.Bytes(), &retryBody); err != nil {
		t.Fatalf("decode retry response: %v", err)
	}
	if retryBody.Score != 1 || retryBody.Hub.WeeklyDiamondScore != 1 || len(retryBody.Hub.History) != 1 {
		t.Fatalf("unexpected retry body: %+v", retryBody)
	}

	repeatFinish := api.Post("/api/v1/super-nova/super-warp/finish?locale=en", fx.BearerHeader(t, "pilot"), map[string]any{
		"sessionId": started.SessionID,
		"answers": map[string]map[string]string{
			"1": q1.Solution.CorrectAnswers,
		},
	})
	if repeatFinish.Code != http.StatusOK {
		t.Fatalf("repeat finish status=%d body=%s; want 200", repeatFinish.Code, repeatFinish.Body.String())
	}
	var repeatBody struct {
		Score int        `json:"score"`
		Hub   HubSummary `json:"hub"`
	}
	if err := json.Unmarshal(repeatFinish.Body.Bytes(), &repeatBody); err != nil {
		t.Fatalf("decode repeat response: %v", err)
	}
	if repeatBody.Score != 1 || repeatBody.Hub.WeeklyDiamondScore != 1 || len(repeatBody.Hub.History) != 1 {
		t.Fatalf("unexpected idempotent repeat body: %+v", repeatBody)
	}
}
