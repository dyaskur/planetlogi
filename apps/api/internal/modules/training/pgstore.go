package training

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

type pgPracticePayload struct {
	Curated          map[int]*practicebank.Item `json:"curated,omitempty"`
	Seeds            []int64                    `json:"seeds"`
	Answered         map[int]bool               `json:"answered"`
	Bookmarked       map[int]bool               `json:"bookmarked,omitempty"`
	Submitted        map[int]map[string]string  `json:"submitted,omitempty"`
	GeneratorVersion int                        `json:"generatorVersion,omitempty"`
	TemplateCode     string                     `json:"templateCode,omitempty"`
	ResumeEligible   bool                       `json:"resumeEligible,omitempty"`
}

func isUUID(s string) bool { return reqguard.IsUUID(s) }

func isContextErr(ctx context.Context, err error) bool {
	return ctx.Err() != nil || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)
}

func (s *Service) loadStatsAndAveragesOutsideLock(ctx context.Context, studentID string) (map[string]*skillStat, map[string]int, error) {
	if err := ctx.Err(); err != nil {
		return nil, nil, err
	}
	var pgStats map[string]*skillStat
	var avgMap map[string]int
	var err error
	if s.pool != nil && isUUID(studentID) {
		pgStats, err = s.loadStatsPG(ctx, studentID)
		if err != nil {
			return nil, nil, err
		}
	}
	if s.pool != nil {
		avgMap, err = s.loadNationalAveragesPG(ctx)
		if err != nil {
			return nil, nil, err
		}
	}
	return pgStats, avgMap, nil
}

func (s *Service) loadNationalAveragesPG(ctx context.Context) (map[string]int, error) {
	if s.pool == nil {
		return nil, nil
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT skill_code, avg_proficiency_pct
		FROM training_skill_averages
		WHERE qualifying_students >= $1
		  AND computed_at >= NOW() - make_interval(secs => $2)
	`, MinBenchmarkQualifyingStudents, BenchmarkMaxAge.Seconds())
	if err != nil {
		if isContextErr(ctx, err) {
			return nil, err
		}
		slog.WarnContext(ctx, "training skill averages unavailable; omitting optional benchmark", "err", err)
		return nil, nil
	}
	defer rows.Close()
	averages := make(map[string]int)
	for rows.Next() {
		var code string
		var pct int
		if err := rows.Scan(&code, &pct); err != nil {
			if isContextErr(ctx, err) {
				return nil, err
			}
			slog.WarnContext(ctx, "training skill averages unavailable; omitting optional benchmark", "err", err)
			return nil, nil
		}
		averages[code] = pct
	}
	if err := rows.Err(); err != nil {
		if isContextErr(ctx, err) {
			return nil, err
		}
		slog.WarnContext(ctx, "training skill averages unavailable; omitting optional benchmark", "err", err)
		return nil, nil
	}
	return averages, nil
}

func (s *Service) loadStatsPG(ctx context.Context, studentID string) (map[string]*skillStat, error) {
	stMap := make(map[string]*skillStat)
	rows, err := s.pool.Query(ctx, `
		SELECT skill_code, recent_results, best_session_score, best_stars, has_full_session
		FROM training_skill_stats
		WHERE student_id = $1::uuid
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var code string
		var resultsRaw []byte
		var bestScore, bestStars int
		var hasFullSession bool
		if err := rows.Scan(&code, &resultsRaw, &bestScore, &bestStars, &hasFullSession); err != nil {
			return nil, err
		}
		var win []bool
		if err := json.Unmarshal(resultsRaw, &win); err != nil {
			return nil, err
		}
		stMap[code] = &skillStat{recentWindow: win, bestSessionScore: bestScore, bestStars: bestStars, hasFullSession: hasFullSession}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return stMap, nil
}

func (s *Service) ensureMemoryStatsLocked(studentID string) map[string]*skillStat {
	if stMap, ok := s.stats[studentID]; ok {
		return stMap
	}
	stMap := make(map[string]*skillStat)
	s.stats[studentID] = stMap
	return stMap
}

func (s *Service) ensureStatsLoadedPG(ctx context.Context, studentID string) (map[string]*skillStat, error) {
	if s.pool != nil && isUUID(studentID) {
		return s.loadStatsPG(ctx, studentID)
	}
	return s.ensureMemoryStatsLocked(studentID), nil
}

func (s *Service) recordSkillAttemptPG(ctx context.Context, studentID, attemptID, skillCode string, correct bool, sessionScore int) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		inserted, err := recordSkillAttemptTxFlag(ctx, tx, studentID, attemptID, skillCode, correct, sessionScore)
		if err != nil {
			return err
		}
		if inserted {
			return s.applySpacedReviewOutcomeTx(ctx, tx, studentID, attemptID, skillCode, "", correct)
		}
		return nil
	})
}

func recordSkillAttemptTxFlag(ctx context.Context, tx pgx.Tx, studentID, attemptID, skillCode string, correct bool, sessionScore int) (bool, error) {
	if attemptID != "" {
		tag, err := tx.Exec(ctx, `INSERT INTO training_attempt_receipts (student_id, attempt_id)
			VALUES ($1::uuid, $2) ON CONFLICT DO NOTHING`, studentID, attemptID)
		if err != nil {
			return false, err
		}
		if tag.RowsAffected() == 0 {
			return false, nil
		}
	}
	if err := recordSkillStatPG(ctx, tx, studentID, skillCode, correct, sessionScore); err != nil {
		return false, err
	}
	return true, nil
}

func recordSkillStatPG(ctx context.Context, tx pgx.Tx, studentID, skillCode string, correct bool, sessionScore int) error {
	if _, err := tx.Exec(ctx, `INSERT INTO training_skill_stats (student_id, skill_code)
		VALUES ($1::uuid, $2) ON CONFLICT DO NOTHING`, studentID, skillCode); err != nil {
		return err
	}
	var st skillStat
	var results []byte
	if err := tx.QueryRow(ctx, `SELECT recent_results, best_session_score, best_stars, has_full_session
		FROM training_skill_stats WHERE student_id = $1::uuid AND skill_code = $2 FOR UPDATE`,
		studentID, skillCode).Scan(&results, &st.bestSessionScore, &st.bestStars, &st.hasFullSession); err != nil {
		return err
	}
	if err := json.Unmarshal(results, &st.recentWindow); err != nil {
		return err
	}
	st.record(correct, sessionScore)
	return saveSkillStatPG(ctx, tx, studentID, skillCode, &st)
}

func saveSkillStatPG(ctx context.Context, tx pgx.Tx, studentID, skillCode string, st *skillStat) error {
	resultsRaw, err := json.Marshal(st.recentWindow)
	if err != nil {
		return err
	}
	correct := 0
	for _, ok := range st.recentWindow {
		if ok {
			correct++
		}
	}
	pct, tier := ComputeProficiency(st.recentWindow)
	_, err = tx.Exec(ctx, `
		UPDATE training_skill_stats SET
			recent_results = $3::jsonb, recent_window_count = $4, recent_correct_count = $5,
			proficiency_pct = $6, proficiency_tier = $7, best_session_score = $8, best_stars = $9,
			has_full_session = $10,
			updated_at = NOW()
		WHERE student_id = $1::uuid AND skill_code = $2
	`, studentID, skillCode, resultsRaw, len(st.recentWindow), correct, pct, string(tier), st.bestSessionScore, st.bestStars, st.hasFullSession)
	return err
}

func (s *Service) latestActiveSessionIDPG(ctx context.Context, tx pgx.Tx, studentID string) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `SELECT id FROM training_practice_sessions WHERE student_id = $1::uuid AND mode = 'PRACTICE'
 AND answered->'resumeEligible' = 'true'::jsonb
 AND (SELECT count(*) FROM jsonb_each(COALESCE(answered->'answered', '{}'::jsonb)) AS a WHERE a.value = 'true'::jsonb) < jsonb_array_length(COALESCE(answered->'seeds', '[]'::jsonb))
 ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`, studentID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrSessionNotFound
	}
	return id, err
}

func (s *Service) loadSessionPG(ctx context.Context, tx pgx.Tx, sessionID string) (*activePractice, error) {
	var studentID, skillCode string
	var payloadRaw []byte
	var correct int
	err := tx.QueryRow(ctx, `
		SELECT student_id::text, skill_code, answered, correct_count
		FROM training_practice_sessions
		WHERE id = $1 FOR UPDATE
	`, sessionID).Scan(&studentID, &skillCode, &payloadRaw, &correct)
	if err != nil {
		return nil, err
	}
	var payload pgPracticePayload
	if err := json.Unmarshal(payloadRaw, &payload); err != nil {
		return nil, err
	}
	if payload.Answered == nil {
		payload.Answered = make(map[int]bool)
	}
	if payload.Bookmarked == nil {
		payload.Bookmarked = make(map[int]bool)
	}
	if payload.Submitted == nil {
		payload.Submitted = make(map[int]map[string]string)
	}
	tmplCode := payload.TemplateCode
	if tmplCode == "" {
		for _, entry := range s.catalog {
			if entry.code == skillCode {
				tmplCode = entry.templateCode
				break
			}
		}
	}
	return &activePractice{
		resumeEligible:   payload.ResumeEligible,
		sessionID:        sessionID,
		studentID:        studentID,
		skillCode:        skillCode,
		templateCode:     tmplCode,
		generatorVersion: payload.GeneratorVersion,
		seeds:            payload.Seeds,
		curated:          payload.Curated,
		answered:         payload.Answered,
		bookmarked:       payload.Bookmarked,
		submitted:        payload.Submitted,
		correct:          correct,
	}, nil
}

func (s *Service) saveSessionPG(ctx context.Context, sess *activePractice, grade int) error {
	if s.pool == nil || sess == nil || !isUUID(sess.studentID) {
		return nil
	}
	raw, err := json.Marshal(pgPracticePayload{
		ResumeEligible:   sess.resumeEligible,
		Seeds:            sess.seeds,
		Curated:          sess.curated,
		Answered:         sess.answered,
		Bookmarked:       sess.bookmarked,
		Submitted:        sess.submitted,
		GeneratorVersion: sess.generatorVersion,
		TemplateCode:     sess.templateCode,
	})
	if err != nil {
		return err
	}
	var baseSeed int64
	if len(sess.seeds) > 0 {
		baseSeed = sess.seeds[0]
	}
	if grade < 1 || grade > 6 {
		grade = 1
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO training_practice_sessions
			(id, student_id, skill_code, grade, mode, seed, answered, correct_count)
		VALUES ($1, $2::uuid, $3, $4, 'PRACTICE', $5, $6::jsonb, $7)
		ON CONFLICT (id) DO UPDATE SET
			answered = EXCLUDED.answered,
			correct_count = EXCLUDED.correct_count
	`, sess.sessionID, sess.studentID, sess.skillCode, grade, baseSeed, raw, sess.correct)
	return err
}

func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.pool = pool
	return svc
}
