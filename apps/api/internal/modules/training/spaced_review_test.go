package training

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"golang.org/x/crypto/bcrypt"

	dbmigrations "github.com/dyaskur/planetlogi/apps/api/db"
	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

type stubMistakeReferenceSource struct {
	refs map[string][]OpenMistakeReference
	err  error
}

func (s stubMistakeReferenceSource) OpenMistakeReferencesBySkill(_ context.Context, _ string) (map[string][]OpenMistakeReference, error) {
	if s.err != nil {
		return nil, s.err
	}
	return s.refs, nil
}

func TestSpacedReviewIntervalProgressionCapAndWrongAnswerReset(t *testing.T) {
	if got := SpacedReviewIntervals(); len(got) != 4 || got[0] != 1 || got[1] != 3 || got[2] != 7 || got[3] != 14 {
		t.Fatalf("SpacedReviewIntervals() = %v, want [1 3 7 14]", got)
	}

	localDate := "2026-12-28"
	streak := 0
	wantIntervals := []int{1, 3, 7, 14, 14}
	wantDates := []string{"2026-12-29", "2027-01-01", "2027-01-08", "2027-01-22", "2027-02-05"}
	for i, wantInterval := range wantIntervals {
		nextDate, nextStreak, intervalDays, err := ComputeNextReviewForLocalDate(localDate, true, streak)
		if err != nil {
			t.Fatalf("step %d: unexpected error: %v", i, err)
		}
		wantStreak := i + 1
		if wantStreak > 4 {
			wantStreak = 4
		}
		if intervalDays != wantInterval || nextStreak != wantStreak || nextDate != wantDates[i] {
			t.Fatalf("step %d: got date=%s streak=%d interval=%d, want date=%s streak=%d interval=%d",
				i, nextDate, nextStreak, intervalDays, wantDates[i], wantStreak, wantInterval)
		}
		localDate = nextDate
		streak = nextStreak
	}

	nextDate, nextStreak, intervalDays, err := ComputeNextReviewForLocalDate("2027-02-05", false, streak)
	if err != nil {
		t.Fatalf("wrong answer reset: unexpected error: %v", err)
	}
	if nextDate != "2027-02-06" || nextStreak != 0 || intervalDays != 1 {
		t.Fatalf("wrong answer reset = date=%s streak=%d interval=%d, want date=2027-02-06 streak=0 interval=1",
			nextDate, nextStreak, intervalDays)
	}
}

func TestSpacedReviewFakeClockDayBoundariesAndTimezoneDifferences(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)

	// 2026-12-27 17:30 UTC is already Monday 2026-12-28 00:30 in Asia/Jakarta,
	// but still Sunday 2026-12-27 17:30 in UTC.
	now := time.Date(2026, 12, 27, 17, 30, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return now }

	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-jkt", "jkt-1", "num-add-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatalf("apply Jakarta outcome: %v", err)
	}
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-utc", "utc-1", "num-add-within-20", "UTC", true); err != nil {
		t.Fatalf("apply UTC outcome: %v", err)
	}

	jkt := svc.reviewSchedules["stu-jkt"]["num-add-within-20"]
	if jkt == nil || jkt.NextReviewDate != "2026-12-29" || jkt.LastReviewedDate != "2026-12-28" {
		t.Fatalf("Jakarta schedule = %+v, want next=2026-12-29 last=2026-12-28", jkt)
	}
	utc := svc.reviewSchedules["stu-utc"]["num-add-within-20"]
	if utc == nil || utc.NextReviewDate != "2026-12-28" || utc.LastReviewedDate != "2026-12-27" {
		t.Fatalf("UTC schedule = %+v, want next=2026-12-28 last=2026-12-27", utc)
	}

	// Jakarta: still local 2026-12-28 at 16:59 UTC (23:59 WIB), not due; one minute later local 29, due.
	now = time.Date(2026, 12, 28, 16, 59, 0, 0, time.UTC)
	queue, err := svc.GetReviewQueue(ctx, "stu-jkt", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("Jakarta before boundary: %v", err)
	}
	if queue.DueCount != 0 || queue.LocalDate != "2026-12-28" {
		t.Fatalf("Jakarta before boundary queue=%+v, want empty on 2026-12-28", queue)
	}
	now = time.Date(2026, 12, 28, 17, 0, 0, 0, time.UTC)
	queue, err = svc.GetReviewQueue(ctx, "stu-jkt", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("Jakarta at boundary: %v", err)
	}
	if queue.DueCount != 1 || queue.LocalDate != "2026-12-29" || queue.Skills[0].SkillCode != "num-add-within-20" {
		t.Fatalf("Jakarta at boundary queue=%+v, want due on 2026-12-29", queue)
	}

	// UTC student becomes due at 2026-12-28 00:00 UTC, while Jakarta is not yet due on the same instant.
	now = time.Date(2026, 12, 28, 0, 0, 0, 0, time.UTC)
	utcQueue, err := svc.GetReviewQueue(ctx, "stu-utc", "UTC", "en")
	if err != nil {
		t.Fatalf("UTC boundary queue: %v", err)
	}
	if utcQueue.DueCount != 1 || utcQueue.LocalDate != "2026-12-28" {
		t.Fatalf("UTC boundary queue=%+v, want due on 2026-12-28", utcQueue)
	}
	jktQueue, err := svc.GetReviewQueue(ctx, "stu-jkt", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("Jakarta simultaneous queue: %v", err)
	}
	if jktQueue.DueCount != 0 || jktQueue.LocalDate != "2026-12-28" {
		t.Fatalf("Jakarta simultaneous queue=%+v, want not due on 2026-12-28", jktQueue)
	}
}

func TestSpacedReviewServiceProgressionResetIdempotencyAndIsolation(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC) // 10:00 Asia/Jakarta
	svc.nowClock = func() time.Time { return now }

	type step struct {
		at        string
		date      string
		isCorrect bool
		interval  int
		streak    int
	}
	steps := []step{
		{"2026-12-28", "2026-12-28", true, 1, 1},
		{"2026-12-29", "2026-12-29", true, 3, 2},
		{"2027-01-01", "2027-01-01", true, 7, 3},
		{"2027-01-08", "2027-01-08", true, 14, 4},
		{"2027-01-22", "2027-01-22", true, 14, 4},
		{"2027-02-05", "2027-02-05", false, 1, 0},
		{"2027-02-06", "2027-02-06", true, 1, 1},
	}
	for i, st := range steps {
		d, err := time.Parse("2006-01-02", st.date)
		if err != nil {
			t.Fatal(err)
		}
		now = time.Date(d.Year(), d.Month(), d.Day(), 3, 0, 0, 0, time.UTC)
		if err := svc.ApplySpacedReviewOutcome(ctx, "stu-prog", fmt.Sprintf("app-%d", i), "num-add-within-20", "Asia/Jakarta", st.isCorrect); err != nil {
			t.Fatalf("step %d apply: %v", i, err)
		}
		sch := svc.reviewSchedules["stu-prog"]["num-add-within-20"]
		if sch == nil {
			t.Fatalf("step %d schedule missing", i)
		}
		nextWant, _, _, _ := ComputeNextReviewForLocalDate(st.date, st.isCorrect, func() int {
			if i == 0 {
				return 0
			}
			return steps[i-1].streak
		}())
		if sch.IntervalDays != st.interval || sch.SuccessStreak != st.streak || sch.NextReviewDate != nextWant {
			t.Fatalf("step %d schedule=%+v, want interval=%d streak=%d next=%s", i, sch, st.interval, st.streak, nextWant)
		}
	}

	// Duplicate application of the same attempt/session ID must not reset or advance the schedule.
	before := *svc.reviewSchedules["stu-prog"]["num-add-within-20"]
	now = time.Date(2027, 2, 10, 3, 0, 0, 0, time.UTC)
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-prog", "app-6", "num-add-within-20", "Asia/Jakarta", false); err != nil {
		t.Fatalf("duplicate apply: %v", err)
	}
	after := *svc.reviewSchedules["stu-prog"]["num-add-within-20"]
	if after != before {
		t.Fatalf("duplicate application mutated schedule: before=%+v after=%+v", before, after)
	}

	// Two-student isolation: same skill, different students and opposite outcomes.
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-other", "app-other", "num-add-within-20", "Asia/Jakarta", false); err != nil {
		t.Fatalf("apply other student: %v", err)
	}
	other := svc.reviewSchedules["stu-other"]["num-add-within-20"]
	if other == nil || other.SuccessStreak != 0 || other.IntervalDays != 1 {
		t.Fatalf("other student schedule=%+v, want reset", other)
	}
	if got := svc.reviewSchedules["stu-prog"]["num-add-within-20"]; got == nil || got.SuccessStreak != 1 || got.IntervalDays != 1 || got.NextReviewDate != before.NextReviewDate {
		t.Fatalf("other student mutated first student's schedule: %+v", got)
	}
}

func TestSpacedReviewQueueOrderingTieBreakMistakeMergeAndReadOnly(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 12, 26, 3, 0, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return now }

	// Both due 2026-12-27; stable tie-breaker must be skillCode ASC.
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-q", "a1", "num-place-value-100", "Asia/Jakarta", true); err != nil {
		t.Fatal(err)
	}
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-q", "a2", "num-add-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatal(err)
	}
	// Due 2026-12-29, so it must appear after the older 2026-12-27 skills despite lexicographic order.
	now = time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC)
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-q", "a3", "num-sub-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatal(err)
	}
	svc.SetMistakeReferenceSource(stubMistakeReferenceSource{refs: map[string][]OpenMistakeReference{
		"num-add-within-20": {
			{ID: "mistake-b", WrongCount: 2, LastAttemptAt: "2026-12-27T10:00:00Z"},
			{ID: "mistake-a", WrongCount: 1, LastAttemptAt: "2026-12-26T10:00:00Z"},
			{ID: "mistake-a", WrongCount: 3, LastAttemptAt: "2026-12-28T10:00:00Z"},
		},
		"num-sub-within-20": {{ID: "mistake-s", WrongCount: 1}},
	}})

	now = time.Date(2026, 12, 29, 3, 0, 0, 0, time.UTC) // 10:00 Jakarta on 2026-12-29
	queue, err := svc.GetReviewQueue(ctx, "stu-q", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("GetReviewQueue: %v", err)
	}
	if queue.LocalDate != "2026-12-29" || queue.Timezone != "Asia/Jakarta" || queue.DueCount != 3 {
		t.Fatalf("queue summary=%+v, want localDate=2026-12-29 tz=Asia/Jakarta due=3", queue)
	}
	wantOrder := []string{"num-add-within-20", "num-place-value-100", "num-sub-within-20"}
	for i, wantCode := range wantOrder {
		if queue.Skills[i].SkillCode != wantCode {
			t.Fatalf("queue[%d]=%s, want %s (order=%v)", i, queue.Skills[i].SkillCode, wantCode, []string{
				queue.Skills[0].SkillCode, queue.Skills[1].SkillCode, queue.Skills[2].SkillCode,
			})
		}
	}
	if queue.Skills[0].OverdueDays != 2 || queue.Skills[0].NextReviewDate != "2026-12-27" {
		t.Fatalf("oldest due item=%+v, want due 2026-12-27 overdue 2", queue.Skills[0])
	}
	if queue.Skills[2].OverdueDays != 0 || queue.Skills[2].NextReviewDate != "2026-12-29" {
		t.Fatalf("due-today item=%+v, want due today", queue.Skills[2])
	}
	refs := queue.Skills[0].OpenMistakeRefs
	if len(refs) != 2 || refs[0].ID != "mistake-a" || refs[0].WrongCount != 3 || refs[1].ID != "mistake-b" {
		t.Fatalf("merged mistakes=%+v, want deduped mistake-a (wrong=3) then mistake-b", refs)
	}
	if queue.Skills[1].OpenMistakeRefs == nil || len(queue.Skills[1].OpenMistakeRefs) != 0 {
		t.Fatalf("skills without mistakes should expose empty refs, got %+v", queue.Skills[1].OpenMistakeRefs)
	}

	// GET must not mutate dates, streaks, or create receipts.
	beforeSchedules := svc.reviewSchedules["stu-q"]
	beforeSnapshot := make(map[string]ReviewSchedule, len(beforeSchedules))
	for code, sch := range beforeSchedules {
		beforeSnapshot[code] = *sch
	}
	receiptsBefore := len(svc.reviewReceipts)
	queueAgain, err := svc.GetReviewQueue(ctx, "stu-q", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("second GetReviewQueue: %v", err)
	}
	now = time.Date(2026, 12, 30, 3, 0, 0, 0, time.UTC)
	queueNextDay, err := svc.GetReviewQueue(ctx, "stu-q", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("next-day GetReviewQueue: %v", err)
	}
	if len(queueAgain.Skills) != len(queueNextDay.Skills) || queueNextDay.LocalDate != "2026-12-30" {
		t.Fatalf("unexpected read-only queue snapshots: again=%+v next=%+v", queueAgain, queueNextDay)
	}
	for code, want := range beforeSnapshot {
		if got := svc.reviewSchedules["stu-q"][code]; got == nil || *got != want {
			t.Fatalf("GET mutated schedule for %s: got=%+v want=%+v", code, got, want)
		}
	}
	if len(svc.reviewReceipts) != receiptsBefore {
		t.Fatalf("GET mutated receipts: before=%d after=%d", receiptsBefore, len(svc.reviewReceipts))
	}

	// Optional mistake source failure must not break normal due-skill browsing.
	svc.SetMistakeReferenceSource(stubMistakeReferenceSource{err: errors.New("bank unavailable")})
	if queueFail, err := svc.GetReviewQueue(ctx, "stu-q", "Asia/Jakarta", "en"); err != nil || queueFail.DueCount != 3 {
		t.Fatalf("mistake source error should degrade to empty refs: queue=%+v err=%v", queueFail, err)
	}
}

func TestSpacedReviewCompletedSessionUpdatesQueueOnceAndMasteredSkillReturns(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)
	now := time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC) // 10:00 Jakarta
	svc.nowClock = func() time.Time { return now }

	sess, err := svc.StartPracticeSession("stu-sess", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	for i, q := range sess.Questions {
		prob, ok := mathengine.GenerateByCodeVersion(q.TemplateCode, svc.sessions[sess.SessionID].generatorVersion, q.Seed, "en")
		if !ok {
			t.Fatalf("generate question %d", i+1)
		}
		if _, _, err := svc.SubmitPracticeAnswerWithTZ(ctx, "stu-sess", sess.SessionID, "Asia/Jakarta", "en", i+1, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("submit question %d: %v", i+1, err)
		}
	}

	// Session completion marks the skill mastered and updates the review schedule once.
	skills, err := svc.ListSkills("stu-sess", "SINGAPORE_MOE", 1, "en")
	if err != nil {
		t.Fatalf("ListSkills: %v", err)
	}
	mastered := false
	for _, sk := range skills {
		if sk.Code == "num-add-within-20" && sk.ProficiencyTier == TierMastery && sk.ProficiencyPct == 100 {
			mastered = true
		}
	}
	if !mastered {
		t.Fatalf("expected completed 10/10 session to be MASTERY in %+v", skills)
	}
	sch := svc.reviewSchedules["stu-sess"]["num-add-within-20"]
	if sch == nil || sch.NextReviewDate != "2026-12-29" || sch.IntervalDays != 1 || sch.SuccessStreak != 1 {
		t.Fatalf("session completion schedule=%+v, want next=2026-12-29 interval=1 streak=1", sch)
	}
	if q, err := svc.GetReviewQueue(ctx, "stu-sess", "Asia/Jakarta", "en"); err != nil || q.DueCount != 0 {
		t.Fatalf("same-day queue=%+v err=%v, want empty before due date", q, err)
	}

	// Re-applying the same session ID as an error must be ignored (idempotent once per session ID).
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-sess", sess.SessionID, "num-add-within-20", "Asia/Jakarta", false); err != nil {
		t.Fatalf("duplicate session apply: %v", err)
	}
	if got := svc.reviewSchedules["stu-sess"]["num-add-within-20"]; got == nil || *got != *sch {
		t.Fatalf("duplicate session apply mutated schedule: got=%+v want=%+v", got, sch)
	}

	// On the due date the previously mastered skill returns in the queue.
	now = time.Date(2026, 12, 29, 3, 0, 0, 0, time.UTC)
	q, err := svc.GetReviewQueue(ctx, "stu-sess", "Asia/Jakarta", "en")
	if err != nil {
		t.Fatalf("due-day queue: %v", err)
	}
	if q.DueCount != 1 || q.Skills[0].SkillCode != "num-add-within-20" || q.Skills[0].SkillName != "Addition within 20" || q.Skills[0].LessonCode == "" {
		t.Fatalf("due-day queue=%+v, want previously mastered skill with tutorial lesson", q)
	}

	// An error on a later eligible session resets the skill to due tomorrow.
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-sess", "next-session", "num-add-within-20", "Asia/Jakarta", false); err != nil {
		t.Fatalf("wrong-answer reset apply: %v", err)
	}
	reset := svc.reviewSchedules["stu-sess"]["num-add-within-20"]
	if reset == nil || reset.NextReviewDate != "2026-12-30" || reset.IntervalDays != 1 || reset.SuccessStreak != 0 {
		t.Fatalf("wrong-answer reset schedule=%+v, want next=2026-12-30 interval=1 streak=0", reset)
	}
	if q, err := svc.GetReviewQueue(ctx, "stu-sess", "Asia/Jakarta", "en"); err != nil || q.DueCount != 0 {
		t.Fatalf("wrong-answer reset queue=%+v err=%v, want not due again until tomorrow", q, err)
	}
	now = time.Date(2026, 12, 30, 3, 0, 0, 0, time.UTC)
	if q, err := svc.GetReviewQueue(ctx, "stu-sess", "Asia/Jakarta", "en"); err != nil || q.DueCount != 1 {
		t.Fatalf("reset due queue=%+v err=%v, want due on 2026-12-30", q, err)
	}
}

func TestReviewQueueEndpointReturnsOrderedDueSkillsWithNoStoreHeaders(t *testing.T) {
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("pass123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := newStubAuthStore(string(hash))
	cfg := config.Config{
		AppEnv:           "test",
		JWTAccessSecret:  "test-access-secret-key-for-issue-121-queue!",
		JWTRefreshSecret: "test-refresh-secret-key-for-issue-121-queue!",
		JWTAccessTTL:     15 * time.Minute,
		JWTRefreshTTL:    24 * time.Hour,
	}
	authSvc := auth.NewService(cfg, store, nil, nil)
	svc := NewService(nil)
	now := time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return now }
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-hdr-1", "ep-2", "num-sub-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)
	if err := svc.ApplySpacedReviewOutcome(ctx, "stu-hdr-1", "ep-1", "num-add-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 12, 29, 3, 0, 0, 0, time.UTC)

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, authSvc).RegisterRoutes},
	})
	_, pair, err := authSvc.Login(ctx, "pilot1", "pass123")
	if err != nil {
		t.Fatalf("login: %v", err)
	}

	get := func(token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/training/review-queue?locale=id", nil)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	unauth := get("")
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status=%d body=%s", unauth.Code, unauth.Body.String())
	}
	if cc := unauth.Header().Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("401 Cache-Control=%q want private, no-store", cc)
	}
	if vary := unauth.Header().Get("Vary"); vary != "Cookie, Authorization" {
		t.Fatalf("401 Vary=%q want Cookie, Authorization", vary)
	}

	rec := get(pair.AccessToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "private, no-store" {
		t.Fatalf("Cache-Control=%q want private, no-store", cc)
	}
	if vary := rec.Header().Get("Vary"); vary != "Cookie, Authorization" {
		t.Fatalf("Vary=%q want Cookie, Authorization", vary)
	}
	var view ReviewQueueView
	if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil {
		t.Fatalf("unmarshal queue view: %v", err)
	}
	if view.LocalDate != "2026-12-29" || view.Timezone != "Asia/Jakarta" || view.DueCount != 2 {
		t.Fatalf("queue view=%+v, want localDate=2026-12-29 tz=Asia/Jakarta due=2", view)
	}
	if view.Skills[0].SkillCode != "num-add-within-20" || view.Skills[1].SkillCode != "num-sub-within-20" {
		t.Fatalf("queue order=%v, want num-add-within-20 then num-sub-within-20", []string{
			view.Skills[0].SkillCode, view.Skills[1].SkillCode,
		})
	}
	if view.Skills[0].SkillName != "Penjumlahan sampai 20" {
		t.Fatalf("locale=id skill name=%q, want Indonesian name", view.Skills[0].SkillName)
	}

	// Repeating the GET returns the same payload without mutating schedule rows.
	rec2 := get(pair.AccessToken)
	if rec2.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), rec2.Body.Bytes()) {
		t.Fatalf("second queue GET changed response: first=%s second=%s", rec.Body.String(), rec2.Body.String())
	}
}

func TestSpacedReviewPGPersistenceGracefulFallbackAndReadOnlyQueue(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PostgreSQL spaced review test")
	}
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())

	adminPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminPool.Close)

	setupSchema := func(name string) (*pgxpool.Pool, func()) {
		t.Helper()
		quoted := pgx.Identifier{name}.Sanitize()
		if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quoted); err != nil {
			t.Fatalf("create schema %s: %v", name, err)
		}
		scopedDSN, err := trainingTestScopedDSN(dsn, name)
		if err != nil {
			t.Fatal(err)
		}
		migrateDB, err := sql.Open("pgx", scopedDSN)
		if err != nil {
			t.Fatal(err)
		}
		migErr := dbmigrations.Up(ctx, migrateDB)
		_ = migrateDB.Close()
		if migErr != nil {
			t.Fatalf("migrations in schema %s: %v", name, migErr)
		}
		cfg, err := pgxpool.ParseConfig(dsn)
		if err != nil {
			t.Fatal(err)
		}
		if cfg.ConnConfig.RuntimeParams == nil {
			cfg.ConnConfig.RuntimeParams = map[string]string{}
		}
		cfg.ConnConfig.RuntimeParams["search_path"] = name
		pool, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		cleanup := func() {
			pool.Close()
			_, _ = adminPool.Exec(context.Background(), `DROP SCHEMA IF EXISTS `+quoted+` CASCADE`)
		}
		return pool, cleanup
	}

	prepareStudent := func(pool *pgxpool.Pool) string {
		t.Helper()
		var parentID string
		if err := pool.QueryRow(ctx, `
			INSERT INTO user_accounts (role, email, display_name, password_hash)
			VALUES ('PARENT', $1, 'Review Parent', 'synthetic-hash')
			RETURNING id::text
		`, fmt.Sprintf("review-parent-%s@example.invalid", suffix)).Scan(&parentID); err != nil {
			t.Fatalf("create parent: %v", err)
		}
		var studentID string
		if err := pool.QueryRow(ctx, `
			INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, timezone, crew_code)
			VALUES ($1::uuid, $2, 'synthetic-hash', 'Review Pilot', 'Review Pilot', 1, 'Asia/Jakarta', $3)
			RETURNING id::text
		`, parentID, fmt.Sprintf("review-pilot-%s", suffix), fmt.Sprintf("%09d", time.Now().UnixNano()%1000000000)).Scan(&studentID); err != nil {
			t.Fatalf("create student: %v", err)
		}
		return studentID
	}

	pool, cleanup := setupSchema(fmt.Sprintf("training_review_pg_%d", time.Now().UnixNano()))
	t.Cleanup(cleanup)
	studentID := prepareStudent(pool)
	svc := NewServiceWithPG(pool, nil)
	now := time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return now }

	if err := svc.ApplySpacedReviewOutcome(ctx, studentID, "pg-a1", "num-add-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatalf("PG apply: %v", err)
	}
	// Duplicate same session/attempt ID at a later date must not change the row.
	now = time.Date(2026, 12, 28, 3, 0, 0, 0, time.UTC)
	if err := svc.ApplySpacedReviewOutcome(ctx, studentID, "pg-a1", "num-add-within-20", "Asia/Jakarta", false); err != nil {
		t.Fatalf("PG duplicate apply: %v", err)
	}
	if err := svc.ApplySpacedReviewOutcome(ctx, studentID, "pg-a2", "num-sub-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatalf("PG second skill apply: %v", err)
	}
	now = time.Date(2026, 12, 29, 3, 0, 0, 0, time.UTC)

	var nextDate string
	var streak, interval int
	if err := pool.QueryRow(ctx, `SELECT next_review_date::text, success_streak, interval_days FROM training_review_schedules WHERE student_id = $1::uuid AND skill_code = 'num-add-within-20'`, studentID).Scan(&nextDate, &streak, &interval); err != nil {
		t.Fatalf("read schedule: %v", err)
	}
	if nextDate != "2026-12-28" || streak != 1 || interval != 1 {
		t.Fatalf("PG duplicate apply mutated row: date=%s streak=%d interval=%d", nextDate, streak, interval)
	}
	var receiptCount int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM training_review_receipts WHERE student_id = $1::uuid`, studentID).Scan(&receiptCount); err != nil || receiptCount != 2 {
		t.Fatalf("receipts=%d err=%v, want 2", receiptCount, err)
	}

	queue, err := svc.GetReviewQueue(ctx, studentID, "", "en")
	if err != nil {
		t.Fatalf("PG GetReviewQueue: %v", err)
	}
	if queue.DueCount != 2 || queue.Skills[0].SkillCode != "num-add-within-20" || queue.Skills[1].SkillCode != "num-sub-within-20" {
		t.Fatalf("PG queue=%+v, want oldest add then sub", queue)
	}
	// GET must not mutate rows.
	if err := pool.QueryRow(ctx, `SELECT next_review_date::text, success_streak, interval_days FROM training_review_schedules WHERE student_id = $1::uuid AND skill_code = 'num-add-within-20'`, studentID).Scan(&nextDate, &streak, &interval); err != nil {
		t.Fatalf("read schedule after GET: %v", err)
	}
	if nextDate != "2026-12-28" || streak != 1 || interval != 1 {
		t.Fatalf("PG GET mutated schedule: date=%s streak=%d interval=%d", nextDate, streak, interval)
	}
	queue2, err := svc.GetReviewQueue(ctx, studentID, "", "en")
	if err != nil || queue2.DueCount != 2 {
		t.Fatalf("second PG queue=%+v err=%v", queue2, err)
	}

	// Rolling-deploy fallback: 42P01 on both tables degrades apply to a no-op and GET to empty queue.
	if _, err := pool.Exec(ctx, `DROP TABLE training_review_receipts, training_review_schedules`); err != nil {
		t.Fatalf("drop review tables: %v", err)
	}
	if err := svc.ApplySpacedReviewOutcome(ctx, studentID, "pg-after-drop", "num-add-within-20", "Asia/Jakarta", true); err != nil {
		t.Fatalf("Apply on missing tables should degrade gracefully: %v", err)
	}
	empty, err := svc.GetReviewQueue(ctx, studentID, "", "en")
	if err != nil {
		t.Fatalf("GetReviewQueue on missing tables should degrade gracefully: %v", err)
	}
	if empty.DueCount != 0 || empty.Skills == nil || len(empty.Skills) != 0 {
		t.Fatalf("empty queue on missing tables=%+v", empty)
	}
}
