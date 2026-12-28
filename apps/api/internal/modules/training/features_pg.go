package training

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

func isUndefinedTableErr(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "42P01"
}

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Service) resolveStudentTimezonePG(ctx context.Context, q rowQuerier, studentID, fallbackTZ string) (string, error) {
	if tz := fallbackTZ; isValidIANATZ(tz) {
		return tz, nil
	}
	if q == nil || !isUUID(studentID) {
		return "Asia/Jakarta", nil
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	var tz string
	err := q.QueryRow(ctx, `SELECT timezone FROM student_profiles WHERE id = $1::uuid`, studentID).Scan(&tz)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || (isUndefinedTableErr(err) && ctx.Err() == nil) {
			return "Asia/Jakarta", nil
		}
		return "", err
	}
	if !isValidIANATZ(tz) {
		return "Asia/Jakarta", nil
	}
	return tz, nil
}

func (s *Service) saveSpeedDrillPG(ctx context.Context, d *speedDrillState) error {
	if s.pool == nil || d == nil || !isUUID(d.studentID) {
		return nil
	}
	itemsRaw, err := json.Marshal(d.items)
	if err != nil {
		return err
	}
	answersRaw, err := json.Marshal(d.answers)
	if err != nil {
		return err
	}
	bookmarksRaw, err := json.Marshal(d.bookmarks)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO training_speed_drills (
			id, student_id, grade, curriculum, difficulty_filter, skill_code,
			duration_sec, status, questions_json, answers_json, bookmarks_json,
			started_at, paused_at, pause_count, elapsed_paused_sec, deadline_at,
			submitted_at, total_answered, correct_count, updated_at
		) VALUES (
			$1, $2::uuid, $3, $4, $5, $6,
			$7, $8, $9::jsonb, $10::jsonb, $11::jsonb,
			$12, $13, $14, $15, $16,
			$17, $18, $19, NOW()
		)
	`, d.id, d.studentID, d.grade, d.curriculum, d.difficultyFilter, d.skillCode,
		d.durationSec, d.status, itemsRaw, answersRaw, bookmarksRaw,
		d.startedAt, d.pausedAt, d.pauseCount, d.elapsedPausedSec, d.deadlineAt,
		d.submittedAt, d.totalAnswered, d.correctCount)
	return err
}

func (s *Service) loadSpeedDrillPG(ctx context.Context, tx pgx.Tx, drillID string) (*speedDrillState, error) {
	var d speedDrillState
	var itemsRaw, answersRaw, bookmarksRaw []byte
	err := tx.QueryRow(ctx, `
		SELECT
			id, student_id::text, grade, curriculum, difficulty_filter, skill_code,
			duration_sec, status, questions_json, answers_json, bookmarks_json,
			started_at, paused_at, pause_count, elapsed_paused_sec, deadline_at,
			submitted_at, total_answered, correct_count
		FROM training_speed_drills
		WHERE id = $1 FOR UPDATE
	`, drillID).Scan(
		&d.id, &d.studentID, &d.grade, &d.curriculum, &d.difficultyFilter, &d.skillCode,
		&d.durationSec, &d.status, &itemsRaw, &answersRaw, &bookmarksRaw,
		&d.startedAt, &d.pausedAt, &d.pauseCount, &d.elapsedPausedSec, &d.deadlineAt,
		&d.submittedAt, &d.totalAnswered, &d.correctCount,
	)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(itemsRaw, &d.items); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(answersRaw, &d.answers); err != nil {
		return nil, err
	}
	if d.answers == nil {
		d.answers = make(map[int]SpeedDrillAnswerRecord)
	}
	if err := json.Unmarshal(bookmarksRaw, &d.bookmarks); err != nil {
		return nil, err
	}
	if d.bookmarks == nil {
		d.bookmarks = make(map[int]bool)
	}
	return &d, nil
}

func (s *Service) updateSpeedDrillPG(ctx context.Context, tx pgx.Tx, d *speedDrillState) error {
	answersRaw, err := json.Marshal(d.answers)
	if err != nil {
		return err
	}
	bookmarksRaw, err := json.Marshal(d.bookmarks)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		UPDATE training_speed_drills SET
			status = $2,
			answers_json = $3::jsonb,
			bookmarks_json = $4::jsonb,
			paused_at = $5,
			pause_count = $6,
			elapsed_paused_sec = $7,
			deadline_at = $8,
			submitted_at = $9,
			total_answered = $10,
			correct_count = $11,
			updated_at = NOW()
		WHERE id = $1
	`, d.id, d.status, answersRaw, bookmarksRaw,
		d.pausedAt, d.pauseCount, d.elapsedPausedSec, d.deadlineAt,
		d.submittedAt, d.totalAnswered, d.correctCount)
	return err
}

func (s *Service) loadWeeklyGoalAndProgressPG(ctx context.Context, studentID, weekStart, weekEnd string) (weeklyGoalConfig, map[string]*weeklyDayRecord, error) {
	if err := ctx.Err(); err != nil {
		return weeklyGoalConfig{}, nil, err
	}
	cfg := weeklyGoalConfig{
		goalType:      WeeklyGoalTypeQuestions,
		targetValue:   DefaultWeeklyGoalTarget,
		updatedByRole: "SYSTEM",
	}
	err := s.pool.QueryRow(ctx, `
		SELECT goal_type, target_value, updated_by_role, updated_at
		FROM student_weekly_goals
		WHERE student_id = $1::uuid
	`, studentID).Scan(&cfg.goalType, &cfg.targetValue, &cfg.updatedByRole, &cfg.updatedAt)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return cfg, nil, err
	}

	dayMap := make(map[string]*weeklyDayRecord)
	rows, err := s.pool.Query(ctx, `
		SELECT local_date::text, questions_solved, daily_orbit_questions, training_questions, speed_drill_questions
		FROM student_weekly_progress
		WHERE student_id = $1::uuid AND local_date BETWEEN $2::date AND $3::date
	`, studentID, weekStart, weekEnd)
	if err != nil {
		return cfg, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var d string
		var rec weeklyDayRecord
		if err := rows.Scan(&d, &rec.questionsSolved, &rec.dailyOrbitQuestions, &rec.trainingQuestions, &rec.speedDrillQuestions); err != nil {
			return cfg, nil, err
		}
		dayMap[d] = &rec
	}
	if err := rows.Err(); err != nil {
		return cfg, nil, err
	}
	return cfg, dayMap, nil
}

func (s *Service) saveWeeklyGoalPG(ctx context.Context, studentID string, cfg weeklyGoalConfig) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO student_weekly_goals (student_id, goal_type, target_value, updated_by_role, updated_at)
		VALUES ($1::uuid, $2, $3, $4, NOW())
		ON CONFLICT (student_id) DO UPDATE SET
			goal_type = EXCLUDED.goal_type,
			target_value = EXCLUDED.target_value,
			updated_by_role = EXCLUDED.updated_by_role,
			updated_at = NOW()
	`, studentID, cfg.goalType, cfg.targetValue, cfg.updatedByRole)
	return err
}

// recordWeeklyProgressPG increments the student's daily progress row inside the caller's tx.
// Uses a savepoint so a missing migration table (SQLSTATE 42P01) during rolling deploys
// degrades gracefully without aborting the surrounding Daily Orbit or Training transaction.
func (s *Service) recordWeeklyProgressPG(ctx context.Context, tx pgx.Tx, studentID, source, tz string, now time.Time) error {
	if tx == nil || !isUUID(studentID) {
		return nil
	}
	resolvedTZ, err := s.resolveStudentTimezonePG(ctx, tx, studentID, tz)
	if err != nil {
		return err
	}
	localDate := timewindow.LocalDateString(now, resolvedTZ)
	orbitDelta, trainDelta, speedDelta := 0, 0, 0
	switch source {
	case WeeklySourceDailyOrbit:
		orbitDelta = 1
	case WeeklySourceSpeedDrill:
		speedDelta = 1
	default:
		trainDelta = 1
	}

	if _, err := tx.Exec(ctx, `SAVEPOINT sp_weekly_progress`); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO student_weekly_progress (
			student_id, local_date, questions_solved, daily_orbit_questions,
			training_questions, speed_drill_questions, updated_at
		) VALUES ($1::uuid, $2::date, 1, $3, $4, $5, NOW())
		ON CONFLICT (student_id, local_date) DO UPDATE SET
			questions_solved = student_weekly_progress.questions_solved + 1,
			daily_orbit_questions = student_weekly_progress.daily_orbit_questions + EXCLUDED.daily_orbit_questions,
			training_questions = student_weekly_progress.training_questions + EXCLUDED.training_questions,
			speed_drill_questions = student_weekly_progress.speed_drill_questions + EXCLUDED.speed_drill_questions,
			updated_at = NOW()
	`, studentID, localDate, orbitDelta, trainDelta, speedDelta)
	if err != nil {
		if isUndefinedTableErr(err) && ctx.Err() == nil {
			_, _ = tx.Exec(ctx, `ROLLBACK TO SAVEPOINT sp_weekly_progress`)
			_, _ = tx.Exec(ctx, `RELEASE SAVEPOINT sp_weekly_progress`)
			slog.WarnContext(ctx, "student_weekly_progress table unavailable; skipping weekly goal update", "err", err)
			return nil
		}
		_, _ = tx.Exec(ctx, `ROLLBACK TO SAVEPOINT sp_weekly_progress`)
		return err
	}
	_, err = tx.Exec(ctx, `RELEASE SAVEPOINT sp_weekly_progress`)
	return err
}
