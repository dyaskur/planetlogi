package training

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestDifficultyFilterNormalizationAndCatalogFiltering(t *testing.T) {
	cases := []struct {
		raw  string
		want string
		err  bool
	}{
		{"", DifficultyAll, false},
		{"all", DifficultyAll, false},
		{" EASY ", DifficultyEasy, false},
		{"medium", DifficultyMedium, false},
		{"Hard", DifficultyHard, false},
		{"challenge", DifficultyChallenge, false},
		{"extreme", "", true},
	}
	for _, tc := range cases {
		got, err := NormalizeDifficultyFilter(tc.raw)
		if tc.err && !errors.Is(err, ErrInvalidDifficulty) {
			t.Fatalf("NormalizeDifficultyFilter(%q) err=%v, want ErrInvalidDifficulty", tc.raw, err)
		}
		if !tc.err && (err != nil || got != tc.want) {
			t.Fatalf("NormalizeDifficultyFilter(%q) = (%q, %v), want (%q, nil)", tc.raw, got, err, tc.want)
		}
	}

	svc := NewService(nil)
	ctx := context.Background()
	all, err := svc.ListSkillsFilteredContext(ctx, "stu-diff", "ALL", 0, "all", "en")
	if err != nil || len(all) == 0 {
		t.Fatalf("ListSkillsFilteredContext(all): err=%v len=%d", err, len(all))
	}

	for _, tier := range []string{DifficultyEasy, DifficultyMedium, DifficultyHard, DifficultyChallenge} {
		filtered, err := svc.ListSkillsFilteredContext(ctx, "stu-diff", "ALL", 0, tier, "en")
		if err != nil {
			t.Fatalf("tier %s err=%v", tier, err)
		}
		if len(filtered) == 0 {
			t.Fatalf("tier %s expected non-empty catalog match", tier)
		}
		for _, sk := range filtered {
			if !MatchesDifficulty(sk.Difficulty, tier) {
				t.Fatalf("skill %s (difficulty=%d) should not match tier %s", sk.Code, sk.Difficulty, tier)
			}
		}
	}

	if _, err := svc.ListSkillsFilteredContext(ctx, "stu-diff", "ALL", 0, "impossible", "en"); !errors.Is(err, ErrInvalidDifficulty) {
		t.Fatalf("expected ErrInvalidDifficulty, got %v", err)
	}
}

func TestPracticeBookmarkAndReviewDoesNotLeakUnsubmittedAnswers(t *testing.T) {
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-bm", PilotLevel: 1})
	svc := NewService(ledger)
	ctx := context.Background()

	sess, err := svc.StartPracticeSession("stu-bm", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}

	// Flag Q1 and Q3 for review.
	bm1, err := svc.TogglePracticeBookmark(ctx, "stu-bm", sess.SessionID, 1, true)
	if err != nil || !bm1.Bookmarked || len(bm1.BookmarkedIndexes) != 1 || bm1.BookmarkedIndexes[0] != 1 {
		t.Fatalf("bookmark Q1 failed: %+v err=%v", bm1, err)
	}
	bm3, err := svc.TogglePracticeBookmark(ctx, "stu-bm", sess.SessionID, 3, true)
	if err != nil || len(bm3.BookmarkedIndexes) != 2 {
		t.Fatalf("bookmark Q3 failed: %+v err=%v", bm3, err)
	}

	// Answer ONLY Q1 correctly; leave Q3 unanswered.
	q1 := sess.Questions[0]
	prob1, _ := mathengine.GenerateByCodeVersion(q1.TemplateCode, svc.sessions[sess.SessionID].generatorVersion, q1.Seed, "en")
	if _, view, err := svc.SubmitPracticeAnswer(ctx, "stu-bm", sess.SessionID, 1, "en", prob1.Solution.CorrectAnswers); err != nil {
		t.Fatalf("submit Q1 failed: %v", err)
	} else if len(view.BookmarkedIndexes) != 2 {
		t.Fatalf("expected bookmarked indexes preserved on submit, got %v", view.BookmarkedIndexes)
	}

	// Review must reveal worked solution for answered Q1, NOT for unanswered Q3.
	review, err := svc.GetPracticeReview(ctx, "stu-bm", sess.SessionID, "en")
	if err != nil {
		t.Fatalf("GetPracticeReview: %v", err)
	}
	if !review.Items[0].Answered || !review.Items[0].Bookmarked || review.Items[0].WorkedSolution == nil || review.Items[0].IsCorrect == nil || !*review.Items[0].IsCorrect {
		t.Fatalf("Q1 review should show answered correct + solution: %+v", review.Items[0])
	}
	if review.Items[2].Answered || !review.Items[2].Bookmarked || review.Items[2].WorkedSolution != nil || review.Items[2].SubmittedAnswer != nil || review.Items[2].IsCorrect != nil {
		t.Fatalf("Q3 review MUST NOT leak solution before submission: %+v", review.Items[2])
	}

	// Unflag Q3.
	bm3Off, err := svc.TogglePracticeBookmark(ctx, "stu-bm", sess.SessionID, 3, false)
	if err != nil || len(bm3Off.BookmarkedIndexes) != 1 || bm3Off.BookmarkedIndexes[0] != 1 {
		t.Fatalf("unflag Q3 failed: %+v err=%v", bm3Off, err)
	}

	// Other student cannot read or bookmark.
	if _, err := svc.TogglePracticeBookmark(ctx, "other-student", sess.SessionID, 2, true); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for other student bookmark, got %v", err)
	}
	if _, err := svc.GetPracticeReview(ctx, "other-student", sess.SessionID, "en"); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for other student review, got %v", err)
	}
}

func TestSpeedDrillServerClockPauseResumeDeadlineAndIdempotentFinish(t *testing.T) {
	now := time.Date(2026, 12, 28, 9, 0, 0, 0, time.UTC) // Monday
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-spd", PilotLevel: 1})
	svc := NewService(ledger)
	svc.nowClock = func() time.Time { return now }
	ctx := context.Background()

	if _, err := svc.StartSpeedDrill(ctx, "stu-spd", StartSpeedDrillInput{
		Grade: 2, DurationSec: 90, Locale: "en",
	}); !errors.Is(err, ErrInvalidDrillDuration) {
		t.Fatalf("expected ErrInvalidDrillDuration, got %v", err)
	}

	drill, err := svc.StartSpeedDrill(ctx, "stu-spd", StartSpeedDrillInput{
		Grade:            2,
		Curriculum:       "SINGAPORE_MOE",
		DifficultyFilter: "easy",
		DurationSec:      SpeedDrill2MinSec,
		Locale:           "en",
	})
	if err != nil {
		t.Fatalf("StartSpeedDrill: %v", err)
	}
	if drill.Status != SpeedDrillStatusActive || drill.RemainingSec != 120 || len(drill.Questions) != SpeedDrillQuestionsFor2Min {
		t.Fatalf("unexpected drill start: status=%s rem=%d q=%d", drill.Status, drill.RemainingSec, len(drill.Questions))
	}

	// Advance 30s and submit Q1 correctly.
	now = now.Add(30 * time.Second)
	rawItem1 := svc.speedDrills[drill.DrillID].items[0]
	prob1, _ := mathengine.GenerateByCodeVersion(rawItem1.TemplateCode, rawItem1.GeneratorVersion, rawItem1.Seed, "en")
	ans1, err := svc.SubmitSpeedDrillAnswer(ctx, "stu-spd", drill.DrillID, "Asia/Jakarta", "en", 1, prob1.Solution.CorrectAnswers)
	if err != nil {
		t.Fatalf("submit Q1 failed: %v", err)
	}
	if !ans1.IsCorrect || ans1.TotalAnswered != 1 || ans1.CorrectCount != 1 || ans1.RemainingSec != 90 {
		t.Fatalf("unexpected Q1 answer resp: %+v", ans1)
	}

	// Duplicate submission rejected.
	if _, err := svc.SubmitSpeedDrillAnswer(ctx, "stu-spd", drill.DrillID, "Asia/Jakarta", "en", 1, prob1.Solution.CorrectAnswers); !errors.Is(err, ErrQuestionAlreadyLocked) {
		t.Fatalf("expected ErrQuestionAlreadyLocked, got %v", err)
	}

	// Flag Q2.
	if bm, err := svc.ToggleSpeedDrillBookmark(ctx, "stu-spd", drill.DrillID, 2, true); err != nil || len(bm.BookmarkedIndexes) != 1 {
		t.Fatalf("bookmark Q2 failed: %+v err=%v", bm, err)
	}

	// Pause, advance clock 45s, verify submissions are rejected while paused.
	paused, err := svc.PauseSpeedDrill(ctx, "stu-spd", drill.DrillID, "en")
	if err != nil || paused.Status != SpeedDrillStatusPaused || paused.RemainingSec != 90 {
		t.Fatalf("PauseSpeedDrill: %+v err=%v", paused, err)
	}
	now = now.Add(45 * time.Second)
	rawItem2 := svc.speedDrills[drill.DrillID].items[1]
	prob2, _ := mathengine.GenerateByCodeVersion(rawItem2.TemplateCode, rawItem2.GeneratorVersion, rawItem2.Seed, "en")
	if _, err := svc.SubmitSpeedDrillAnswer(ctx, "stu-spd", drill.DrillID, "Asia/Jakarta", "en", 2, prob2.Solution.CorrectAnswers); !errors.Is(err, ErrSpeedDrillPaused) {
		t.Fatalf("expected ErrSpeedDrillPaused during pause tampering, got %v", err)
	}

	// Resume shifts deadline by 45s server pause time -> still 90s left.
	resumed, err := svc.ResumeSpeedDrill(ctx, "stu-spd", drill.DrillID, "en")
	if err != nil || resumed.Status != SpeedDrillStatusActive || resumed.RemainingSec != 90 {
		t.Fatalf("ResumeSpeedDrill: %+v err=%v", resumed, err)
	}

	// Advance past deadline (95s) -> answer rejected and drill transitions to EXPIRED.
	now = now.Add(95 * time.Second)
	if _, err := svc.SubmitSpeedDrillAnswer(ctx, "stu-spd", drill.DrillID, "Asia/Jakarta", "en", 2, prob2.Solution.CorrectAnswers); !errors.Is(err, ErrSpeedDrillExpired) {
		t.Fatalf("expected ErrSpeedDrillExpired past deadline, got %v", err)
	}

	// Idempotent finish returns frozen summary with answered Q1 and flagged Q2.
	fin1, err := svc.FinishSpeedDrill(ctx, "stu-spd", drill.DrillID, "en")
	if err != nil {
		t.Fatalf("FinishSpeedDrill 1: %v", err)
	}
	fin2, err := svc.FinishSpeedDrill(ctx, "stu-spd", drill.DrillID, "en")
	if err != nil {
		t.Fatalf("FinishSpeedDrill 2: %v", err)
	}
	if fin1.Status != SpeedDrillStatusExpired || fin1.TotalAnswered != 1 || fin1.CorrectCount != 1 || fin1.AccuracyPct != 100 {
		t.Fatalf("unexpected finish summary: %+v", fin1)
	}
	if fin2.SubmittedAt == nil || fin1.SubmittedAt == nil || *fin1.SubmittedAt != *fin2.SubmittedAt {
		t.Fatalf("finish should be idempotent: fin1=%v fin2=%v", fin1.SubmittedAt, fin2.SubmittedAt)
	}
	if len(fin1.ReviewItems) != 2 {
		t.Fatalf("expected 2 review items (answered Q1 + flagged Q2), got %d", len(fin1.ReviewItems))
	}

	// Weekly goal reflects speed drill question automatically.
	goal, err := svc.GetWeeklyGoal(ctx, "stu-spd", "Asia/Jakarta")
	if err != nil {
		t.Fatalf("GetWeeklyGoal: %v", err)
	}
	if goal.SpeedDrillQuestions != 1 || goal.QuestionsSolvedThisWeek != 1 || goal.ActiveDaysThisWeek != 1 {
		t.Fatalf("unexpected weekly goal after speed drill: %+v", goal)
	}
}

func TestWeeklyGoalTimezoneAggregationAndConfig(t *testing.T) {
	// Monday 2026-12-28 00:30 WIB (Sunday 2026-12-27 17:30 UTC).
	now := time.Date(2026, 12, 27, 17, 30, 0, 0, time.UTC)
	svc := NewService(nil)
	svc.nowClock = func() time.Time { return now }
	ctx := context.Background()

	// Daily Orbit attempt in Asia/Jakarta lands on Monday 2026-12-28.
	if err := svc.RecordSkillAttemptWithMeta(ctx, "stu-goal", "do:2026-12-28:q1", "num-add-within-20", WeeklySourceDailyOrbit, "Asia/Jakarta", true); err != nil {
		t.Fatalf("RecordSkillAttemptWithMeta: %v", err)
	}
	// Duplicate attempt ID must NOT double-count.
	if err := svc.RecordSkillAttemptWithMeta(ctx, "stu-goal", "do:2026-12-28:q1", "num-add-within-20", WeeklySourceDailyOrbit, "Asia/Jakarta", true); err != nil {
		t.Fatalf("RecordSkillAttemptWithMeta dup: %v", err)
	}

	// Advance to Tuesday and answer 1 training question.
	now = now.Add(24 * time.Hour)
	sess, err := svc.StartPracticeSession("stu-goal", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	q1 := sess.Questions[0]
	prob1, _ := mathengine.GenerateByCodeVersion(q1.TemplateCode, svc.sessions[sess.SessionID].generatorVersion, q1.Seed, "en")
	if _, _, err := svc.SubmitPracticeAnswer(ctx, "stu-goal", sess.SessionID, 1, "en", prob1.Solution.CorrectAnswers); err != nil {
		t.Fatalf("SubmitPracticeAnswer: %v", err)
	}

	goal, err := svc.GetWeeklyGoal(ctx, "stu-goal", "Asia/Jakarta")
	if err != nil {
		t.Fatalf("GetWeeklyGoal: %v", err)
	}
	if goal.WeekStartDate != "2026-12-28" || goal.WeekEndDate != "2027-01-03" {
		t.Fatalf("unexpected ISO week bounds: %s..%s", goal.WeekStartDate, goal.WeekEndDate)
	}
	if goal.DailyOrbitQuestions != 1 || goal.TrainingQuestions != 1 || goal.QuestionsSolvedThisWeek != 2 || goal.ActiveDaysThisWeek != 2 {
		t.Fatalf("unexpected weekly aggregation: %+v", goal)
	}

	// Configure ACTIVE_DAYS goal of 2 -> should mark completed.
	updated, err := svc.UpdateWeeklyGoal(ctx, "stu-goal", "Asia/Jakarta", "PARENT", WeeklyGoalTypeActiveDays, 2)
	if err != nil {
		t.Fatalf("UpdateWeeklyGoal: %v", err)
	}
	if updated.GoalType != WeeklyGoalTypeActiveDays || updated.TargetValue != 2 || updated.CurrentValue != 2 || !updated.IsCompleted || updated.ProgressPct != 100 || updated.UpdatedByRole != "PARENT" {
		t.Fatalf("unexpected updated weekly goal: %+v", updated)
	}

	if _, err := svc.UpdateWeeklyGoal(ctx, "stu-goal", "Asia/Jakarta", "STUDENT", WeeklyGoalTypeActiveDays, 9); !errors.Is(err, ErrInvalidWeeklyGoal) {
		t.Fatalf("expected ErrInvalidWeeklyGoal for active days=9, got %v", err)
	}
	if _, err := svc.UpdateWeeklyGoal(ctx, "stu-goal", "Asia/Jakarta", "STUDENT", WeeklyGoalTypeQuestions, 2); !errors.Is(err, ErrInvalidWeeklyGoal) {
		t.Fatalf("expected ErrInvalidWeeklyGoal for questions=2, got %v", err)
	}
}

func TestWeeklyProgressGracefulWithoutTablePG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PG test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, crew_code)
		SELECT parent_account_id, 'test-wk-' || gen_random_uuid(), password_hash, 'Week Pilot', 'Week Pilot', 1,
			left(replace(gen_random_uuid()::text, '-', ''), 9)
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID)
	})

	svc := NewServiceWithPG(pool, nil)
	if err := svc.RecordSkillAttemptWithMeta(ctx, studentID, "wk-test-1", "num-add-within-20", WeeklySourceDailyOrbit, "Asia/Jakarta", true); err != nil {
		t.Fatalf("RecordSkillAttemptWithMeta should succeed even if weekly progress table is missing: %v", err)
	}
	goal, err := svc.GetWeeklyGoal(ctx, studentID, "Asia/Jakarta")
	if err != nil {
		t.Fatalf("GetWeeklyGoal should degrade gracefully: %v", err)
	}
	if goal.TargetValue <= 0 {
		t.Fatalf("expected positive default target, got %+v", goal)
	}
}

func TestNonJakartaStudentTimezoneForTrainingAndParentGoalPaths(t *testing.T) {
	ctx := context.Background()
	svc := NewService(nil)

	// 2026-12-27 15:30 UTC == Monday 2026-12-28 00:30 Asia/Tokyo (vs Sunday 2026-12-27 22:30 WIB).
	tokyoInstant := time.Date(2026, 12, 27, 15, 30, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return tokyoInstant }

	sess, err := svc.StartPracticeSession("stu-tokyo", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	q1 := sess.Questions[0]
	prob1, _ := mathengine.GenerateByCodeVersion(q1.TemplateCode, svc.sessions[sess.SessionID].generatorVersion, q1.Seed, "en")
	if _, _, err := svc.SubmitPracticeAnswerWithTZ(ctx, "stu-tokyo", sess.SessionID, "Asia/Tokyo", "en", 1, prob1.Solution.CorrectAnswers); err != nil {
		t.Fatalf("SubmitPracticeAnswerWithTZ: %v", err)
	}

	// Parent queries & updates with tz="" (must use child's remembered Asia/Tokyo TZ, NOT Asia/Jakarta).
	goal, err := svc.GetWeeklyGoal(ctx, "stu-tokyo", "")
	if err != nil {
		t.Fatalf("GetWeeklyGoal: %v", err)
	}
	if goal.Timezone != "Asia/Tokyo" || goal.LocalDate != "2026-12-28" || goal.WeekStartDate != "2026-12-28" || goal.TrainingQuestions != 1 {
		t.Fatalf("expected Tokyo Monday 2026-12-28 bucket, got %+v", goal)
	}
	updated, err := svc.UpdateWeeklyGoal(ctx, "stu-tokyo", "", "PARENT", WeeklyGoalTypeQuestions, 20)
	if err != nil {
		t.Fatalf("UpdateWeeklyGoal: %v", err)
	}
	if updated.Timezone != "Asia/Tokyo" || updated.LocalDate != "2026-12-28" || updated.QuestionsSolvedThisWeek != 1 {
		t.Fatalf("parent UpdateWeeklyGoal lost Tokyo TZ: %+v", updated)
	}

	// 2026-12-28 06:30 UTC == Sunday 2026-12-27 22:30 America/Los_Angeles (vs Monday 2026-12-28 13:30 WIB).
	laInstant := time.Date(2026, 12, 28, 6, 30, 0, 0, time.UTC)
	svc.nowClock = func() time.Time { return laInstant }
	svc.SetStudentTimezone("stu-la", "America/Los_Angeles")
	if err := svc.RecordSkillAttemptWithMeta(ctx, "stu-la", "la-1", "num-add-within-20", WeeklySourceDailyOrbit, "", true); err != nil {
		t.Fatalf("RecordSkillAttemptWithMeta LA: %v", err)
	}
	laGoal, err := svc.GetWeeklyGoal(ctx, "stu-la", "")
	if err != nil {
		t.Fatalf("GetWeeklyGoal LA: %v", err)
	}
	if laGoal.Timezone != "America/Los_Angeles" || laGoal.LocalDate != "2026-12-27" || laGoal.WeekStartDate != "2026-12-21" || laGoal.DailyOrbitQuestions != 1 {
		t.Fatalf("expected LA Sunday 2026-12-27 (week 2026-12-21), got %+v", laGoal)
	}
}

func TestInMemoryOperationsHonorContextCancellation(t *testing.T) {
	svc := NewService(nil)
	sess, err := svc.StartPracticeSession("stu-ctx", "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession: %v", err)
	}
	drill, err := svc.StartSpeedDrill(context.Background(), "stu-ctx", StartSpeedDrillInput{
		Grade: 1, DurationSec: SpeedDrill2MinSec, Locale: "en",
	})
	if err != nil {
		t.Fatalf("StartSpeedDrill: %v", err)
	}

	// Pre-lock cancellation
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.GetWeeklyGoal(canceled, "stu-ctx", "UTC"); !errors.Is(err, context.Canceled) {
		t.Fatalf("GetWeeklyGoal pre-lock ctx err = %v", err)
	}
	if _, err := svc.UpdateWeeklyGoal(canceled, "stu-ctx", "UTC", "STUDENT", WeeklyGoalTypeQuestions, 20); !errors.Is(err, context.Canceled) {
		t.Fatalf("UpdateWeeklyGoal pre-lock ctx err = %v", err)
	}
	if _, err := svc.TogglePracticeBookmark(canceled, "stu-ctx", sess.SessionID, 1, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("TogglePracticeBookmark pre-lock ctx err = %v", err)
	}
	if _, err := svc.GetPracticeReview(canceled, "stu-ctx", sess.SessionID, "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("GetPracticeReview pre-lock ctx err = %v", err)
	}
	if _, err := svc.PauseSpeedDrill(canceled, "stu-ctx", drill.DrillID, "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("PauseSpeedDrill pre-lock ctx err = %v", err)
	}

	// Post-lock cancellation via beforeMemLock hook
	postCtx, postCancel := context.WithCancel(context.Background())
	svc.beforeMemLock = func() { postCancel() }
	if _, err := svc.GetWeeklyGoal(postCtx, "stu-ctx", "UTC"); !errors.Is(err, context.Canceled) {
		t.Fatalf("GetWeeklyGoal post-lock ctx err = %v", err)
	}
	postCtx2, postCancel2 := context.WithCancel(context.Background())
	svc.beforeMemLock = func() { postCancel2() }
	if _, err := svc.SubmitSpeedDrillAnswer(postCtx2, "stu-ctx", drill.DrillID, "UTC", "en", 1, map[string]string{"answer": "1"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("SubmitSpeedDrillAnswer post-lock ctx err = %v", err)
	}
	svc.beforeMemLock = nil
}

func TestPrivateNoStoreHeadersAcrossStatuses(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("pass123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := newStubAuthStore(string(hash))
	cfg := config.Config{
		AppEnv:           "test",
		JWTAccessSecret:  "test-access-secret-key-for-issue-100-32bytes!",
		JWTRefreshSecret: "test-refresh-secret-key-for-issue-100-32bytes!",
		JWTAccessTTL:     15 * time.Minute,
		JWTRefreshTTL:    24 * time.Hour,
	}
	authSvc := auth.NewService(cfg, store, nil, nil)
	svc := NewService(nil)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, authSvc).RegisterRoutes},
	})

	_, stuPair, err := authSvc.Login(context.Background(), "pilot1", "pass123")
	if err != nil {
		t.Fatalf("student login: %v", err)
	}
	_, parentPair, err := authSvc.Login(context.Background(), "parent1", "pass123")
	if err != nil {
		t.Fatalf("parent login: %v", err)
	}
	_, teacherPair, err := authSvc.Login(context.Background(), "teacher1", "pass123")
	if err != nil {
		t.Fatalf("teacher login: %v", err)
	}

	assertHeaders := func(t *testing.T, label string, rec *httptest.ResponseRecorder, wantStatus int) {
		t.Helper()
		if rec.Code != wantStatus {
			t.Fatalf("%s status=%d want=%d body=%s", label, rec.Code, wantStatus, rec.Body.String())
		}
		if cc := rec.Header().Get("Cache-Control"); cc != "private, no-store" {
			t.Fatalf("%s Cache-Control=%q want private, no-store", label, cc)
		}
		if vary := rec.Header().Get("Vary"); vary != "Cookie, Authorization" {
			t.Fatalf("%s Vary=%q want Cookie, Authorization", label, vary)
		}
	}

	do := func(method, path, token string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	// 401 unauthenticated
	assertHeaders(t, "GET weekly-goal 401", do(http.MethodGet, "/api/v1/training/weekly-goal", "", nil), http.StatusUnauthorized)
	assertHeaders(t, "PUT weekly-goal 401", do(http.MethodPut, "/api/v1/training/weekly-goal", "", map[string]any{"goalType": "QUESTIONS", "targetValue": 20}), http.StatusUnauthorized)
	assertHeaders(t, "GET speed-drill 401", do(http.MethodGet, "/api/v1/training/speed-drills/missing", "", nil), http.StatusUnauthorized)

	// 200 student GET/PUT weekly goal
	assertHeaders(t, "GET weekly-goal 200", do(http.MethodGet, "/api/v1/training/weekly-goal", stuPair.AccessToken, nil), http.StatusOK)
	assertHeaders(t, "PUT weekly-goal 200", do(http.MethodPut, "/api/v1/training/weekly-goal", stuPair.AccessToken, map[string]any{"goalType": "QUESTIONS", "targetValue": 25}), http.StatusOK)

	// 400 invalid goal target & parent missing studentId
	assertHeaders(t, "PUT weekly-goal 400 invalid", do(http.MethodPut, "/api/v1/training/weekly-goal", stuPair.AccessToken, map[string]any{"goalType": "QUESTIONS", "targetValue": 2}), http.StatusBadRequest)
	assertHeaders(t, "GET weekly-goal 400 parent no child", do(http.MethodGet, "/api/v1/training/weekly-goal", parentPair.AccessToken, nil), http.StatusBadRequest)

	// 403 forbidden roles
	assertHeaders(t, "GET weekly-goal 403 teacher", do(http.MethodGet, "/api/v1/training/weekly-goal", teacherPair.AccessToken, nil), http.StatusForbidden)
	assertHeaders(t, "PUT weekly-goal 403 unlinked parent", do(http.MethodPut, "/api/v1/training/weekly-goal", parentPair.AccessToken, map[string]any{"studentId": "other-child", "goalType": "QUESTIONS", "targetValue": 20}), http.StatusForbidden)

	// 404 missing drill / review
	assertHeaders(t, "GET speed-drill 404", do(http.MethodGet, "/api/v1/training/speed-drills/nope", stuPair.AccessToken, nil), http.StatusNotFound)
	assertHeaders(t, "GET session review 404", do(http.MethodGet, "/api/v1/training/sessions/nope/review", stuPair.AccessToken, nil), http.StatusNotFound)

	// 200 start drill -> pause -> 409 submit while paused
	startRec := do(http.MethodPost, "/api/v1/training/speed-drills", stuPair.AccessToken, map[string]any{"grade": 1, "durationSec": 120})
	assertHeaders(t, "POST speed-drill 200", startRec, http.StatusOK)
	var drillView SpeedDrillView
	if err := json.Unmarshal(startRec.Body.Bytes(), &drillView); err != nil {
		t.Fatalf("unmarshal drill: %v", err)
	}
	assertHeaders(t, "POST pause 200", do(http.MethodPost, "/api/v1/training/speed-drills/"+drillView.DrillID+"/pause", stuPair.AccessToken, nil), http.StatusOK)
	assertHeaders(t, "POST answer while paused 409", do(http.MethodPost, "/api/v1/training/speed-drills/"+drillView.DrillID+"/answer", stuPair.AccessToken, map[string]any{"questionIndex": 1, "answers": map[string]string{"answer": "1"}}), http.StatusConflict)
	assertHeaders(t, "PUT weekly-goal 422 bad enum", do(http.MethodPut, "/api/v1/training/weekly-goal", stuPair.AccessToken, map[string]any{"goalType": "NOPE", "targetValue": 20}), http.StatusUnprocessableEntity)
}

type stubAuthStore struct {
	users map[string]*auth.CredentialRecord
}

func newStubAuthStore(passwordHash string) *stubAuthStore {
	return &stubAuthStore{
		users: map[string]*auth.CredentialRecord{
			"pilot1": {
				Principal: auth.Principal{
					ID: "stu-hdr-1", Role: auth.RoleStudent, DisplayName: "Pilot 1",
					Grade: 1, PreferredLocale: "en", Timezone: "Asia/Jakarta",
				},
				PasswordHash: passwordHash,
			},
			"parent1": {
				Principal: auth.Principal{
					ID: "par-hdr-1", Role: auth.RoleParent, DisplayName: "Parent 1",
					PreferredLocale: "en", Timezone: "Asia/Jakarta",
				},
				PasswordHash: passwordHash,
			},
			"teacher1": {
				Principal: auth.Principal{
					ID: "tch-hdr-1", Role: auth.RoleTeacher, DisplayName: "Teacher 1",
					PreferredLocale: "en", Timezone: "Asia/Jakarta",
				},
				PasswordHash: passwordHash,
			},
		},
	}
}

func (s *stubAuthStore) FindByIdentifier(_ context.Context, identifier string) (*auth.CredentialRecord, error) {
	if rec, ok := s.users[identifier]; ok {
		return rec, nil
	}
	return nil, auth.ErrNotFound
}

func (s *stubAuthStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	for _, rec := range s.users {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			p := rec.Principal
			return &p, nil
		}
	}
	return nil, auth.ErrNotFound
}

func (s *stubAuthStore) RecentStarPointsFeed(_ context.Context, _ int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func TestPGPostLockTimestampNoMutexHoldAndErrorPropagation(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping PG concurrency/error test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	var studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, timezone, crew_code)
		SELECT parent_account_id, 'test-r154-' || gen_random_uuid(), password_hash, 'Race Pilot', 'Race Pilot', 1, 'Asia/Tokyo',
			left(replace(gen_random_uuid()::text, '-', ''), 9)
		FROM student_profiles WHERE login_id = 'pilot1'
		RETURNING id::text
	`).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM student_profiles WHERE id = $1::uuid`, studentID)
	})

	t0 := time.Date(2026, 12, 28, 9, 0, 0, 0, time.UTC)
	var clockNs atomic.Int64
	clockNs.Store(t0.UnixNano())

	svc := NewServiceWithPG(pool, nil)
	svc.nowClock = func() time.Time { return time.Unix(0, clockNs.Load()).UTC() }

	// 1. Create drill & practice session, then verify ALL PG paths do NOT block on s.mu.
	drill, err := svc.StartSpeedDrill(ctx, studentID, StartSpeedDrillInput{
		Grade: 1, DurationSec: SpeedDrill2MinSec, Locale: "en",
	})
	if err != nil {
		t.Fatalf("StartSpeedDrill PG: %v", err)
	}
	sess, err := svc.StartPracticeSession(studentID, "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSession PG: %v", err)
	}

	svc.mu.Lock()
	done := make(chan error, 1)
	go func() {
		if _, err := svc.GetWeeklyGoal(ctx, studentID, ""); err != nil {
			done <- err
			return
		}
		if _, err := svc.UpdateWeeklyGoal(ctx, studentID, "", "PARENT", WeeklyGoalTypeQuestions, 40); err != nil {
			done <- err
			return
		}
		if _, err := svc.TogglePracticeBookmark(ctx, studentID, sess.SessionID, 1, true); err != nil {
			done <- err
			return
		}
		if _, err := svc.GetPracticeReview(ctx, studentID, sess.SessionID, "en"); err != nil {
			done <- err
			return
		}
		if _, err := svc.GetSpeedDrill(ctx, studentID, drill.DrillID, "en"); err != nil {
			done <- err
			return
		}
		if _, err := svc.ToggleSpeedDrillBookmark(ctx, studentID, drill.DrillID, 1, true); err != nil {
			done <- err
			return
		}
		if _, _, err := svc.SubmitPracticeAnswerWithTZ(ctx, studentID, sess.SessionID, "Asia/Tokyo", "en", 1, map[string]string{"answer": "0"}); err != nil {
			done <- err
			return
		}
		done <- nil
	}()
	select {
	case err := <-done:
		svc.mu.Unlock()
		if err != nil {
			t.Fatalf("PG operations failed while s.mu held: %v", err)
		}
	case <-time.After(3 * time.Second):
		svc.mu.Unlock()
		t.Fatal("PG operation deadlocked waiting on s.mu")
	}

	// 2. Post-lock timestamp capture: hold FOR UPDATE lock on the drill while clock advances past deadline.
	lockTx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var lockedID string
	if err := lockTx.QueryRow(ctx, `SELECT id FROM training_speed_drills WHERE id = $1 FOR UPDATE`, drill.DrillID).Scan(&lockedID); err != nil {
		_ = lockTx.Rollback(ctx)
		t.Fatal(err)
	}

	var submitErr error
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		// Initiated while clock is still at t0 (120s left!), before deadline.
		_, submitErr = svc.SubmitSpeedDrillAnswer(ctx, studentID, drill.DrillID, "Asia/Tokyo", "en", 1, map[string]string{"answer": "1"})
	}()

	// Give the goroutine time to block on Postgres row lock, then advance clock past deadline and release lock.
	time.Sleep(150 * time.Millisecond)
	clockNs.Store(t0.Add(125 * time.Second).UnixNano())
	_ = lockTx.Commit(ctx)
	wg.Wait()

	if !errors.Is(submitErr, ErrSpeedDrillExpired) {
		t.Fatalf("expected ErrSpeedDrillExpired from post-lock timestamp, got %v", submitErr)
	}

	// 3. Context cancellation and closed pool MUST propagate (never return fake defaults).
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.GetWeeklyGoal(canceled, studentID, ""); !errors.Is(err, context.Canceled) {
		t.Fatalf("GetWeeklyGoal canceled err=%v, want context.Canceled", err)
	}
	if _, err := svc.UpdateWeeklyGoal(canceled, studentID, "", "STUDENT", WeeklyGoalTypeQuestions, 25); !errors.Is(err, context.Canceled) {
		t.Fatalf("UpdateWeeklyGoal canceled err=%v, want context.Canceled", err)
	}

	closedPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	closedPool.Close()
	closedSvc := NewServiceWithPG(closedPool, nil)
	if _, err := closedSvc.GetWeeklyGoal(ctx, studentID, "Asia/Tokyo"); err == nil {
		t.Fatal("GetWeeklyGoal on closed pool must return error, not fake default")
	}
	if _, err := closedSvc.UpdateWeeklyGoal(ctx, studentID, "Asia/Tokyo", "STUDENT", WeeklyGoalTypeQuestions, 25); err == nil {
		t.Fatal("UpdateWeeklyGoal on closed pool must return error")
	}
}
