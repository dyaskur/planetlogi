package training

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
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
