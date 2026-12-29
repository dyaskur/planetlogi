package dailyorbit

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

type pgExecutor interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Service) dbPG() pgExecutor {
	if s.tx != nil {
		return s.tx
	}
	return s.pool
}

// The per-student lock covers initialization and every session/prefs mutation,
// including when the rows do not exist yet. The service mutex guards s.tx.
func (s *Service) beginStudentPG(ctx context.Context, studentID string) error {
	if s.pool == nil || !isUUID(studentID) {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('daily_orbit:' || $1::uuid::text, 0))`, studentID); err != nil {
		_ = tx.Rollback(context.Background())
		return err
	}
	s.tx = tx
	return nil
}

func (s *Service) rollbackPG() {
	if s.tx != nil {
		_ = s.tx.Rollback(context.Background())
		s.tx = nil
	}
}

func (s *Service) commitPG(ctx context.Context) error {
	if s.tx == nil {
		return nil
	}
	err := s.tx.Commit(ctx)
	s.tx = nil
	return err
}

type pgSlotPayload struct {
	Curated          *practicebank.Item `json:"curated,omitempty"`
	Index            int                `json:"index"`
	StageName        string             `json:"stageName"`
	NodeShape        string             `json:"nodeShape"`
	RewardSP         int                `json:"rewardSp"`
	TemplateCode     string             `json:"templateCode"`
	GeneratorVersion int                `json:"generatorVersion,omitempty"`
	Seed             int64              `json:"seed"`
	Status           SlotStatus         `json:"status"`
	EarnedSP         int                `json:"earnedSp"`
	Submitted        map[string]string  `json:"submitted,omitempty"`
}

type pgSessionPayload struct {
	Slots                []pgSlotPayload `json:"slots"`
	CompletedCount       int             `json:"completedCount"`
	CompletionBonusAward bool            `json:"completionBonusAward"`
	Replaced             []string        `json:"replaced,omitempty"`
}

func isUUID(s string) bool { return reqguard.IsUUID(s) }

func (s *Service) subjectIDPG(ctx context.Context) (string, error) {
	if s.subjectID != "" {
		return s.subjectID, nil
	}
	var id string
	err := s.dbPG().QueryRow(ctx, `SELECT id::text FROM subjects WHERE code = 'math' LIMIT 1`).Scan(&id)
	if err != nil {
		return "", err
	}
	s.subjectID = id
	return id, nil
}

// lockAuthoritativeGradePG reads and row-locks the student's profile grade inside
// the active transaction, serializing with school academic rollover updates.
func (s *Service) lockAuthoritativeGradePG(ctx context.Context, studentID string) (int, bool, error) {
	if s.pool == nil || !isUUID(studentID) {
		return 0, false, nil
	}
	var grade int
	err := s.dbPG().QueryRow(ctx, `
		SELECT grade::int
		FROM student_profiles
		WHERE id = $1::uuid
		FOR UPDATE
	`, studentID).Scan(&grade)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	if grade < 1 || grade > 6 {
		return 0, false, nil
	}
	return grade, true, nil
}

func (s *Service) loadPrefsPG(ctx context.Context, studentID string) (*studentPrefs, error) {
	if s.pool == nil || !isUUID(studentID) {
		return nil, nil
	}
	var grade int
	var tier, placement string
	var curriculaRaw []byte
	var totalSP int64
	err := s.dbPG().QueryRow(ctx, `
		SELECT grade, tier, active_curricula, total_sp, COALESCE(placement_tier, '')
		FROM daily_orbit_prefs
		WHERE student_id = $1::uuid
	`, studentID).Scan(&grade, &tier, &curriculaRaw, &totalSP, &placement)
	if errors.Is(err, pgx.ErrNoRows) {
		// No prefs row yet: seed the selection from the parent-managed curriculum in
		// student_profiles so a parent's settings change takes effect before the
		// student's first Daily Orbit visit (getOrCreateSessionLocked persists the row
		// on the next save). Returning nil falls back to the built-in defaults.
		return s.seedCurriculaFromProfilePG(ctx, studentID)
	}
	if err != nil {
		return nil, err
	}
	var curricula []string
	if err := json.Unmarshal(curriculaRaw, &curricula); err != nil {
		return nil, err
	}
	if len(curricula) == 0 {
		curricula = []string{"SINGAPORE_MOE", "HOTS_WHEEL"}
	}
	return &studentPrefs{
		grade:           grade,
		tier:            Tier(tier),
		placement:       Tier(placement),
		activeCurricula: curricula,
		totalSP:         totalSP,
	}, nil
}

// seedCurriculaFromProfilePG returns initial prefs whose active curricula come from the
// parent-managed selection in student_profiles (the "math" subject list), filtered to the
// curricula Daily Orbit supports. It returns nil, nil when the student profile is missing
// or carries no usable selection, so the caller falls back to its built-in defaults.
func (s *Service) seedCurriculaFromProfilePG(ctx context.Context, studentID string) (*studentPrefs, error) {
	if s.pool == nil || !isUUID(studentID) {
		return nil, nil
	}
	var curriculaRaw []byte
	err := s.dbPG().QueryRow(ctx, `
		SELECT active_daily_curricula_by_subject->'math'
		FROM student_profiles
		WHERE id = $1::uuid
	`, studentID).Scan(&curriculaRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var selected []string
	if err := json.Unmarshal(curriculaRaw, &selected); err != nil {
		return nil, err
	}
	valid := make([]string, 0, len(selected))
	for _, c := range selected {
		if validCurriculaSet[c] {
			valid = append(valid, c)
		}
	}
	if len(valid) == 0 {
		return nil, nil
	}
	return &studentPrefs{
		tier:            TierElementary,
		activeCurricula: valid,
		totalSP:         12,
	}, nil
}

func (s *Service) savePrefsPG(ctx context.Context, studentID string, p *studentPrefs) error {
	if s.pool == nil || !isUUID(studentID) || p == nil {
		return nil
	}
	curriculaRaw, err := json.Marshal(p.activeCurricula)
	if err != nil {
		return err
	}
	_, err = s.dbPG().Exec(ctx, `
		INSERT INTO daily_orbit_prefs (student_id, grade, tier, active_curricula, total_sp, placement_tier, updated_at)
		VALUES ($1::uuid, $2, $3, $4::jsonb, $5, NULLIF($6, ''), NOW())
		ON CONFLICT (student_id) DO UPDATE SET
			grade = EXCLUDED.grade,
			tier = EXCLUDED.tier,
			active_curricula = EXCLUDED.active_curricula,
			total_sp = EXCLUDED.total_sp,
 placement_tier = EXCLUDED.placement_tier,
			updated_at = NOW()
	`, studentID, p.grade, string(p.tier), curriculaRaw, p.totalSP, string(p.placement))
	return err
}

func (s *Service) loadSessionPG(ctx context.Context, studentID, localDate string) (*internalSession, error) {
	if s.pool == nil || !isUUID(studentID) {
		return nil, nil
	}
	subjID, err := s.subjectIDPG(ctx)
	if err != nil {
		return nil, err
	}

	var tier string
	var questionsRaw []byte
	var changeUsed, correctCount, totalSPEarned int
	err = s.dbPG().QueryRow(ctx, `
		SELECT tier, questions_json, change_question_used, correct_count, total_sp_earned
		FROM daily_orbit_sessions
		WHERE student_id = $1::uuid AND subject_id = $2::uuid AND local_date = $3::date
	`, studentID, subjID, localDate).Scan(&tier, &questionsRaw, &changeUsed, &correctCount, &totalSPEarned)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var payload pgSessionPayload
	if err := json.Unmarshal(questionsRaw, &payload); err != nil {
		return nil, err
	}
	if len(payload.Slots) != 10 {
		return nil, fmt.Errorf("invalid persisted session slot count: %d", len(payload.Slots))
	}
	slots := make([]*internalSlot, 10)
	for i, ps := range payload.Slots {
		slots[i] = &internalSlot{
			index:            ps.Index,
			stageName:        ps.StageName,
			nodeShape:        ps.NodeShape,
			rewardSP:         ps.RewardSP,
			templateCode:     ps.TemplateCode,
			curated:          ps.Curated,
			generatorVersion: ps.GeneratorVersion,
			seed:             ps.Seed,
			status:           ps.Status,
			earnedSP:         ps.EarnedSP,
			submitted:        ps.Submitted,
		}
	}
	return &internalSession{
		localDate:            localDate,
		tier:                 Tier(tier),
		slots:                slots,
		changeQuestionUsed:   changeUsed,
		correctCount:         correctCount,
		completedCount:       payload.CompletedCount,
		totalSPEarned:        totalSPEarned,
		completionBonusAward: payload.CompletionBonusAward,
		replaced:             payload.Replaced,
	}, nil
}

// recentTemplatesPG reads the template codes of the student's last days before
// localDate, newest first.
func (s *Service) recentTemplatesPG(ctx context.Context, studentID, localDate string) ([][]string, error) {
	subjID, err := s.subjectIDPG(ctx)
	if err != nil {
		return nil, err
	}
	var recent [][]string
	err = s.dbPG().QueryRow(ctx, `
		SELECT coalesce(jsonb_agg(day.codes ORDER BY day.local_date DESC), '[]'::jsonb)
		FROM (
			SELECT local_date, jsonb_path_query_array(questions_json, '$.slots[*].templateCode') AS codes
			FROM daily_orbit_sessions
			WHERE student_id = $1::uuid AND subject_id = $2::uuid AND local_date < $3::date
			ORDER BY local_date DESC
			LIMIT $4
		) day
	`, studentID, subjID, localDate, recentDays).Scan(&recent)
	return recent, err
}

func (s *Service) saveSessionPG(ctx context.Context, studentID string, sess *internalSession) error {
	if s.pool == nil || !isUUID(studentID) || sess == nil {
		return nil
	}
	subjID, err := s.subjectIDPG(ctx)
	if err != nil {
		return err
	}

	payload := pgSessionPayload{
		Slots:                make([]pgSlotPayload, len(sess.slots)),
		CompletedCount:       sess.completedCount,
		CompletionBonusAward: sess.completionBonusAward,
		Replaced:             sess.replaced,
	}
	for i, sl := range sess.slots {
		payload.Slots[i] = pgSlotPayload{
			Index:            sl.index,
			StageName:        sl.stageName,
			NodeShape:        sl.nodeShape,
			RewardSP:         sl.rewardSP,
			TemplateCode:     sl.templateCode,
			Curated:          sl.curated,
			GeneratorVersion: sl.generatorVersion,
			Seed:             sl.seed,
			Status:           sl.status,
			EarnedSP:         sl.earnedSP,
			Submitted:        sl.submitted,
		}
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	_, err = s.dbPG().Exec(ctx, `
		INSERT INTO daily_orbit_sessions
			(student_id, subject_id, local_date, tier, questions_json, change_question_used, correct_count, total_sp_earned, completed_at)
		VALUES ($1::uuid, $2::uuid, $3::date, $4, $5::jsonb, $6, $7, $8, CASE WHEN $9 >= 10 THEN NOW() ELSE NULL END)
		ON CONFLICT (student_id, subject_id, local_date) DO UPDATE SET
			tier = EXCLUDED.tier,
			questions_json = EXCLUDED.questions_json,
			change_question_used = EXCLUDED.change_question_used,
			correct_count = EXCLUDED.correct_count,
			total_sp_earned = EXCLUDED.total_sp_earned,
			completed_at = COALESCE(daily_orbit_sessions.completed_at, EXCLUDED.completed_at)
	`, studentID, subjID, sess.localDate, string(sess.tier), raw, sess.changeQuestionUsed, sess.correctCount, sess.totalSPEarned, sess.completedCount)
	return err
}

func (s *Service) loadTodaySPBreakdownPG(ctx context.Context, studentID, tz, localDate string) (starDuels int, sundayMeteor int, err error) {
	if s.pool == nil || !isUUID(studentID) {
		return 0, 0, nil
	}
	if tz == "" {
		tz = "UTC"
	}
	rows, err := s.dbPG().Query(ctx, `
		SELECT source_type, COALESCE(SUM(delta), 0)::bigint
		FROM currency_transactions
		WHERE student_id = $1::uuid
		  AND currency = 'SP'
		  AND delta > 0
		  AND (created_at AT TIME ZONE $2)::date = $3::date
		  AND source_type IN ('STAR_DUEL_WIN', 'STAR_DUEL_DRAW', 'STAR_DUEL_LOSS', 'STAR_DUELS', 'SUNDAY_METEOR')
		GROUP BY source_type
	`, studentID, tz, localDate)
	if err != nil {
		return 0, 0, err
	}
	defer rows.Close()

	for rows.Next() {
		var sourceType string
		var sum int64
		if err := rows.Scan(&sourceType, &sum); err != nil {
			return 0, 0, err
		}
		switch sourceType {
		case "STAR_DUEL_WIN", "STAR_DUEL_DRAW", "STAR_DUEL_LOSS", "STAR_DUELS":
			starDuels += int(sum)
		case "SUNDAY_METEOR":
			sundayMeteor += int(sum)
		}
	}
	return starDuels, sundayMeteor, rows.Err()
}
