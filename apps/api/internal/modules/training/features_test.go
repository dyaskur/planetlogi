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
	"sync"
	"sync/atomic"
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
	adminPool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminPool.Close)

	schema := fmt.Sprintf("training_no_weekly_%d", time.Now().UnixNano())
	quotedSchema := pgx.Identifier{schema}.Sanitize()
	if _, err := adminPool.Exec(ctx, `CREATE SCHEMA `+quotedSchema); err != nil {
		t.Fatalf("create isolated schema %s: %v", schema, err)
	}
	t.Cleanup(func() {
		if _, err := adminPool.Exec(context.Background(), `DROP SCHEMA IF EXISTS `+quotedSchema+` CASCADE`); err != nil {
			t.Errorf("drop isolated schema %s: %v", schema, err)
		}
	})

	scopedDSN, err := trainingTestScopedDSN(dsn, schema)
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
		t.Fatalf("dbmigrations.Up in schema %s: %v", schema, migErr)
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	// Explicitly drop the weekly goal tables inside the isolated schema so PostgreSQL emits real 42P01.
	if _, err := pool.Exec(ctx, `DROP TABLE student_weekly_progress, student_weekly_goals`); err != nil {
		t.Fatalf("drop weekly tables in isolated schema: %v", err)
	}
	var bothMissing bool
	if err := pool.QueryRow(ctx, `SELECT to_regclass('student_weekly_progress') IS NULL AND to_regclass('student_weekly_goals') IS NULL`).Scan(&bothMissing); err != nil {
		t.Fatalf("check missing tables: %v", err)
	}
	if !bothMissing {
		t.Fatal("expected student_weekly_progress and student_weekly_goals to be missing in isolated schema")
	}

	var parentID, studentID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash)
		VALUES ('PARENT', $1, 'Missing Table Parent', 'synthetic-hash')
		RETURNING id::text
	`, fmt.Sprintf("missing-weekly-%d@example.invalid", time.Now().UnixNano())).Scan(&parentID); err != nil {
		t.Fatalf("create synthetic parent: %v", err)
	}
	if err := pool.QueryRow(ctx, `
		INSERT INTO student_profiles (parent_account_id, login_id, password_hash, first_name, masked_display_name, grade, timezone, crew_code)
		VALUES ($1::uuid, $2, 'synthetic-hash', 'Week Pilot', 'Week Pilot', 1, 'Asia/Jakarta', $3)
		RETURNING id::text
	`, parentID, fmt.Sprintf("test-wk-%d", time.Now().UnixNano()), fmt.Sprintf("%09d", time.Now().UnixNano()%1000000000)).Scan(&studentID); err != nil {
		t.Fatalf("create test student: %v", err)
	}

	svc := NewServiceWithPG(pool, nil)

	// (a) GetWeeklyGoal hits real 42P01 and degrades gracefully to defaults.
	goal, err := svc.GetWeeklyGoal(ctx, studentID, "Asia/Jakarta")
	if err != nil {
		t.Fatalf("GetWeeklyGoal should degrade gracefully on 42P01: %v", err)
	}
	if goal.GoalType != WeeklyGoalTypeQuestions || goal.TargetValue != DefaultWeeklyGoalTarget || goal.QuestionsSolvedThisWeek != 0 {
		t.Fatalf("unexpected fallback goal: %+v", goal)
	}

	// (b) UpdateWeeklyGoal MUST propagate real 42P01 instead of faking a save.
	if _, err := svc.UpdateWeeklyGoal(ctx, studentID, "Asia/Jakarta", "STUDENT", WeeklyGoalTypeQuestions, 25); err == nil {
		t.Fatal("UpdateWeeklyGoal must propagate 42P01 when student_weekly_goals does not exist")
	} else if !isUndefinedTableErr(err) {
		t.Fatalf("expected SQLSTATE 42P01, got: %v", err)
	}

	// (c) SubmitPracticeAnswer hits real 42P01 inside savepoint, rolls back only savepoint,
	// commits surrounding tx, and persists practice session + training_skill_stats rows cleanly.
	sess, err := svc.StartPracticeSessionContext(ctx, studentID, "num-add-within-20", "en")
	if err != nil {
		t.Fatalf("StartPracticeSessionContext: %v", err)
	}
	if _, _, err := svc.SubmitPracticeAnswer(ctx, studentID, sess.SessionID, 1, "en", map[string]string{"answer": "0"}); err != nil {
		t.Fatalf("SubmitPracticeAnswer should succeed despite missing weekly progress table (42P01): %v", err)
	}
	var sessionAnswered bool
	if err := pool.QueryRow(ctx, `SELECT (answered->'answered'->>'1')::boolean FROM training_practice_sessions WHERE id = $1`, sess.SessionID).Scan(&sessionAnswered); err != nil || !sessionAnswered {
		t.Fatalf("expected practice answer committed despite 42P01 savepoint rollback, answered=%v err=%v", sessionAnswered, err)
	}
	var statWindowCount int
	if err := pool.QueryRow(ctx, `SELECT recent_window_count FROM training_skill_stats WHERE student_id = $1::uuid AND skill_code = 'num-add-within-20'`, studentID).Scan(&statWindowCount); err != nil || statWindowCount != 1 {
		t.Fatalf("expected training_skill_stats persisted despite 42P01, count=%d err=%v", statWindowCount, err)
	}

	// (d) RecordSkillAttemptWithMeta hits real 42P01 inside savepoint and commits stats + receipt.
	if err := svc.RecordSkillAttemptWithMeta(ctx, studentID, "wk-42p01-1", "num-add-within-20", WeeklySourceDailyOrbit, "Asia/Jakarta", true); err != nil {
		t.Fatalf("RecordSkillAttemptWithMeta should succeed on 42P01: %v", err)
	}
	if err := pool.QueryRow(ctx, `SELECT recent_window_count FROM training_skill_stats WHERE student_id = $1::uuid AND skill_code = 'num-add-within-20'`, studentID).Scan(&statWindowCount); err != nil || statWindowCount != 2 {
		t.Fatalf("expected training_skill_stats count=2 after external attempt despite 42P01, count=%d err=%v", statWindowCount, err)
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
	if err := svc.RecordSkillAttempt(canceled, "stu-ctx", "att-pre", "num-add-within-20", true); !errors.Is(err, context.Canceled) {
		t.Fatalf("RecordSkillAttempt pre-lock ctx err = %v", err)
	}
	postCtx3, postCancel3 := context.WithCancel(context.Background())
	svc.beforeMemLock = func() { postCancel3() }
	if err := svc.RecordSkillAttempt(postCtx3, "stu-ctx", "att-post", "num-add-within-20", true); !errors.Is(err, context.Canceled) {
		t.Fatalf("RecordSkillAttempt post-lock ctx err = %v", err)
	}
	if _, err := svc.StartPracticeSessionContext(canceled, "stu-ctx", "num-add-within-20", "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("StartPracticeSessionContext pre-lock ctx err = %v", err)
	}
	postCtx4, postCancel4 := context.WithCancel(context.Background())
	svc.beforeMemLock = func() { postCancel4() }
	if _, err := svc.StartPracticeSessionContext(postCtx4, "stu-ctx", "num-add-within-20", "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("StartPracticeSessionContext post-lock ctx err = %v", err)
	}
	// Deterministic contention test: cancel ctx while goroutine is waiting on s.mu (no time.Sleep).
	waitCtx, waitCancel := context.WithCancel(context.Background())
	entered := make(chan struct{})
	svc.beforeMemLock = func() { close(entered) }
	svc.mu.Lock()
	errCh := make(chan error, 1)
	go func() {
		errCh <- svc.RecordSkillAttempt(waitCtx, "stu-ctx", "att-wait", "num-add-within-20", true)
	}()
	<-entered
	waitCancel()
	svc.mu.Unlock()
	if err := <-errCh; !errors.Is(err, context.Canceled) {
		t.Fatalf("RecordSkillAttempt canceled while waiting on s.mu err = %v", err)
	}
	svc.beforeMemLock = nil
}

func TestColdInMemoryParentWeeklyGoalUsesAuthoritativeStudentTimezone(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("pass123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &stubAuthStore{
		users: map[string]*auth.CredentialRecord{
			"parent1": {
				Principal: auth.Principal{
					ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Parent JKT",
					PreferredLocale: "en", Timezone: "Asia/Jakarta",
				},
				PasswordHash: string(hash),
			},
			"pilot1": {
				Principal: auth.Principal{
					ID: "demo-pilot1", Role: auth.RoleStudent, DisplayName: "Pilot Auckland",
					Grade: 2, PreferredLocale: "en", Timezone: "Pacific/Auckland",
				},
				PasswordHash: string(hash),
			},
		},
	}
	cfg := config.Config{
		AppEnv:           "test",
		JWTAccessSecret:  "test-access-secret-key-for-issue-100-cold-tz!",
		JWTRefreshSecret: "test-refresh-secret-key-for-issue-100-cold-tz!",
		JWTAccessTTL:     15 * time.Minute,
		JWTRefreshTTL:    24 * time.Hour,
	}
	authSvc := auth.NewService(cfg, store, nil, nil)
	svc := NewService(nil)
	// 2026-12-27 12:00 UTC == Monday 2026-12-28 01:00 Pacific/Auckland (week 2026-12-28..2027-01-03)
	//                     == Sunday 2026-12-27 19:00 Asia/Jakarta     (week 2026-12-21..2026-12-27)
	svc.nowClock = func() time.Time { return time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC) }

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, authSvc).RegisterRoutes},
	})
	_, parentPair, err := authSvc.Login(context.Background(), "parent1", "pass123")
	if err != nil {
		t.Fatalf("parent login: %v", err)
	}

	// Cold GET (zero prior student training calls)
	getReq := httptest.NewRequest(http.MethodGet, "/api/v1/training/weekly-goal?studentId=demo-pilot1", nil)
	getReq.Header.Set("Authorization", "Bearer "+parentPair.AccessToken)
	getRec := httptest.NewRecorder()
	app.Router.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("cold parent GET status=%d body=%s", getRec.Code, getRec.Body.String())
	}
	var gotView WeeklyGoalView
	if err := json.Unmarshal(getRec.Body.Bytes(), &gotView); err != nil {
		t.Fatalf("unmarshal GET view: %v", err)
	}
	if gotView.Timezone != "Pacific/Auckland" || gotView.LocalDate != "2026-12-28" || gotView.WeekStartDate != "2026-12-28" || gotView.WeekEndDate != "2027-01-03" {
		t.Fatalf("cold parent GET resolved wrong TZ/week: %+v", gotView)
	}

	// Cold PUT
	var buf bytes.Buffer
	_ = json.NewEncoder(&buf).Encode(map[string]any{
		"studentId":   "demo-pilot1",
		"goalType":    "QUESTIONS",
		"targetValue": 35,
	})
	putReq := httptest.NewRequest(http.MethodPut, "/api/v1/training/weekly-goal", &buf)
	putReq.Header.Set("Content-Type", "application/json")
	putReq.Header.Set("Authorization", "Bearer "+parentPair.AccessToken)
	putRec := httptest.NewRecorder()
	app.Router.ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK {
		t.Fatalf("cold parent PUT status=%d body=%s", putRec.Code, putRec.Body.String())
	}
	var putView WeeklyGoalView
	if err := json.Unmarshal(putRec.Body.Bytes(), &putView); err != nil {
		t.Fatalf("unmarshal PUT view: %v", err)
	}
	if putView.Timezone != "Pacific/Auckland" || putView.LocalDate != "2026-12-28" || putView.WeekStartDate != "2026-12-28" || putView.TargetValue != 35 {
		t.Fatalf("cold parent PUT resolved wrong TZ/week: %+v", putView)
	}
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

	// 503 closed PG pool on weekly-goal GET/PUT and speed-drill GET
	uuidStuID := "00000000-0000-4000-8000-000000000099"
	uuidStore := &stubAuthStore{
		users: map[string]*auth.CredentialRecord{
			"uuidpilot": {
				Principal: auth.Principal{
					ID: uuidStuID, Role: auth.RoleStudent, DisplayName: "UUID Pilot",
					Grade: 1, PreferredLocale: "en", Timezone: "Asia/Jakarta",
				},
				PasswordHash: string(hash),
			},
		},
	}
	uuidAuthSvc := auth.NewService(cfg, uuidStore, nil, nil)
	closedPool, err := pgxpool.New(context.Background(), "postgres://invalid:invalid@127.0.0.1:1/none?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	closedPool.Close()
	errApp := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(NewServiceWithPG(closedPool, nil), uuidAuthSvc).RegisterRoutes},
	})
	_, uuidPair, err := uuidAuthSvc.Login(context.Background(), "uuidpilot", "pass123")
	if err != nil {
		t.Fatalf("uuid student login: %v", err)
	}
	doErr := func(method, path string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set("Authorization", "Bearer "+uuidPair.AccessToken)
		rec := httptest.NewRecorder()
		errApp.Router.ServeHTTP(rec, req)
		return rec
	}
	assertHeaders(t, "GET weekly-goal 503", doErr(http.MethodGet, "/api/v1/training/weekly-goal", nil), http.StatusServiceUnavailable)
	assertHeaders(t, "PUT weekly-goal 503", doErr(http.MethodPut, "/api/v1/training/weekly-goal", map[string]any{"goalType": "QUESTIONS", "targetValue": 25}), http.StatusServiceUnavailable)
	assertHeaders(t, "GET speed-drill 503", doErr(http.MethodGet, "/api/v1/training/speed-drills/any-id", nil), http.StatusServiceUnavailable)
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
		if _, err := svc.StartPracticeSessionContext(ctx, studentID, "num-add-within-20", "en"); err != nil {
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

	// StartPracticeSessionContext must honor canceled ctx in PG mode.
	preCanceled, preCancel := context.WithCancel(ctx)
	preCancel()
	if _, err := svc.StartPracticeSessionContext(preCanceled, studentID, "num-add-within-20", "en"); !errors.Is(err, context.Canceled) {
		t.Fatalf("StartPracticeSessionContext PG canceled err=%v, want context.Canceled", err)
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
