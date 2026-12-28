package admincms

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const cmsSeedAdvisoryLockKey int64 = 72104821

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (s *Service) ensureSeeded(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	var hasAudit bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cms_audit_logs LIMIT 1)`).Scan(&hasAudit); err != nil {
		return err
	}
	if hasAudit {
		return nil
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		return s.ensureSeededTx(ctx, tx)
	})
}

func (s *Service) ensureSeededTx(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, cmsSeedAdvisoryLockKey); err != nil {
		return err
	}
	var qCount, fbCount, audCount int
	if err := tx.QueryRow(ctx, `SELECT (SELECT COUNT(*) FROM cms_questions), (SELECT COUNT(*) FROM cms_feedback_tickets), (SELECT COUNT(*) FROM cms_audit_logs)`).Scan(&qCount, &fbCount, &audCount); err != nil {
		return err
	}
	if qCount > 0 || fbCount > 0 || audCount > 0 {
		return nil
	}

	// Check for legacy shared_state snapshot and migrate cleanly if present.
	var sharedStateReg *string
	if err := tx.QueryRow(ctx, `SELECT to_regclass('public.shared_state')::text`).Scan(&sharedStateReg); err != nil {
		return err
	}
	if sharedStateReg != nil {
		var raw []byte
		err := tx.QueryRow(ctx, `SELECT payload FROM shared_state WHERE scope = $1 AND key = $2`, "admin_cms", "state_v1").Scan(&raw)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err == nil && len(raw) > 0 {
			var legacy struct {
				Questions map[string]CMSQuestion    `json:"questions"`
				QOrder    []string                  `json:"qOrder"`
				Feedback  map[string]FeedbackTicket `json:"feedback"`
				FBOrder   []string                  `json:"fbOrder"`
				AuditLogs []AuditLogEntry           `json:"auditLogs"`
			}
			if json.Unmarshal(raw, &legacy) == nil && (len(legacy.Questions) > 0 || len(legacy.Feedback) > 0 || len(legacy.AuditLogs) > 0) {
				return s.migrateLegacyTx(ctx, tx, legacy.Questions, legacy.QOrder, legacy.Feedback, legacy.FBOrder, legacy.AuditLogs)
			}
		}
	}

	seedQ := buildSeedQuestion(time.Now().UTC().Add(-2 * time.Hour))
	if err := upsertQuestionTx(ctx, tx, seedQ, false); err != nil {
		return err
	}
	seedFB := buildSeedFeedback(time.Now().UTC().Add(-30 * time.Minute))
	if _, err := tx.Exec(ctx, `
		INSERT INTO cms_feedback_tickets (id, question_code, locale, message, status, resolution_note, updated_by, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT (id) DO NOTHING
	`, seedFB.ID, seedFB.QuestionCode, seedFB.Locale, seedFB.Message, seedFB.Status, seedFB.ResolutionNote, seedFB.UpdatedBy, seedFB.CreatedAt, seedFB.UpdatedAt); err != nil {
		return err
	}
	return appendAuditTx(ctx, tx, "system", "SYSTEM", "INIT", "CMS", "seed", "Seeded initial bilingual CMS question and feedback queue", map[string]any{
		"source": "seed",
	})
}

func (s *Service) migrateLegacyTx(
	ctx context.Context,
	tx pgx.Tx,
	questions map[string]CMSQuestion,
	qOrder []string,
	feedback map[string]FeedbackTicket,
	fbOrder []string,
	auditLogs []AuditLogEntry,
) error {
	// Insert questions oldest-first so sort_seq preserves qOrder descending.
	insertedQ := make(map[string]bool, len(questions))
	orderedIDs := make([]string, 0, len(questions))
	for i := len(qOrder) - 1; i >= 0; i-- {
		id := qOrder[i]
		if _, ok := questions[id]; ok && !insertedQ[id] {
			orderedIDs = append(orderedIDs, id)
			insertedQ[id] = true
		}
	}
	for id := range questions {
		if !insertedQ[id] {
			orderedIDs = append(orderedIDs, id)
		}
	}
	for _, id := range orderedIDs {
		q := questions[id]
		if q.ID == "" {
			q.ID = id
		}
		if q.UpdatedAt.IsZero() {
			q.UpdatedAt = time.Now().UTC()
		}
		if q.Status != "DRAFT" && q.Status != "REVIEW" && q.Status != "PUBLISHED" {
			q.Status = "DRAFT"
		}
		if q.Grade < 1 || q.Grade > 6 {
			q.Grade = 1
		}
		if q.Difficulty < 1 || q.Difficulty > 5 {
			q.Difficulty = 2
		}
		if q.AuthorID == "" {
			q.AuthorID = "legacy-migration"
		}
		report := ValidateQuestion(q)
		q.ContentHash = report.ContentHash
		q.Validation = &report
		if q.Review == nil && q.Status == "PUBLISHED" {
			// Do not fabricate human review approval for migrated legacy rows.
			q.Review = &EditorialReview{
				Decision: ReviewDecisionPending,
				Notes:    "Migrated from legacy shared_state snapshot prior to editorial review workflow.",
			}
		}
		if err := upsertQuestionTx(ctx, tx, q, false); err != nil {
			return err
		}
	}

	insertedFB := make(map[string]bool, len(feedback))
	orderedFB := make([]string, 0, len(feedback))
	for _, id := range fbOrder {
		if _, ok := feedback[id]; ok && !insertedFB[id] {
			orderedFB = append(orderedFB, id)
			insertedFB[id] = true
		}
	}
	for id := range feedback {
		if !insertedFB[id] {
			orderedFB = append(orderedFB, id)
		}
	}
	for _, id := range orderedFB {
		fb := feedback[id]
		if fb.ID == "" {
			fb.ID = id
		}
		loc := fb.Locale
		if loc != "en" && loc != "id" {
			loc = "en"
		}
		st := fb.Status
		if st != "OPEN" && st != "IN_REVIEW" && st != "RESOLVED" {
			st = "OPEN"
		}
		created := fb.CreatedAt
		if created.IsZero() {
			created = time.Now().UTC()
		}
		updated := fb.UpdatedAt
		if updated.IsZero() {
			updated = created
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO cms_feedback_tickets (id, question_code, locale, message, status, resolution_note, updated_by, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			ON CONFLICT (id) DO NOTHING
		`, fb.ID, fb.QuestionCode, loc, fb.Message, st, fb.ResolutionNote, fb.UpdatedBy, created, updated); err != nil {
			return err
		}
	}

	// Preserve existing audit logs oldest-first (they were stored newest-first).
	for i := len(auditLogs) - 1; i >= 0; i-- {
		entry := auditLogs[i]
		details := entry.Details
		if details == nil {
			details = map[string]any{"legacyId": entry.ID}
		}
		detailsRaw, _ := json.Marshal(details)
		recAt := entry.RecordedAt
		if recAt.IsZero() {
			recAt = time.Now().UTC()
		}
		if _, err := tx.Exec(ctx, `
			WITH next_s AS (
				SELECT nextval(pg_get_serial_sequence('cms_audit_logs', 'seq')) AS s
			)
			INSERT INTO cms_audit_logs (seq, id, actor_id, actor_role, action, target_type, target_id, summary, details_json, recorded_at)
			SELECT s, 'aud-' || s::text, $1, $2, $3, $4, $5, $6, $7::jsonb, $8
			FROM next_s
		`, entry.ActorID, entry.ActorRole, entry.Action, entry.TargetType, entry.TargetID, entry.Summary, detailsRaw, recAt); err != nil {
			return err
		}
	}
	return appendAuditTx(ctx, tx, "system", "SYSTEM", "MIGRATE_LEGACY_STATE", "CMS", "shared_state", "Migrated legacy admin_cms shared_state snapshot into durable relational CMS tables", map[string]any{
		"questions": len(orderedIDs),
		"feedback":  len(orderedFB),
		"auditLogs": len(auditLogs),
	})
}

func upsertQuestionTx(ctx context.Context, tx pgx.Tx, q CMSQuestion, bumpSort bool) error {
	reviewRaw := []byte("{}")
	if q.Review != nil {
		b, err := json.Marshal(q.Review)
		if err != nil {
			return err
		}
		reviewRaw = b
	}
	valRaw := []byte("{}")
	if q.Validation != nil {
		b, err := json.Marshal(q.Validation)
		if err != nil {
			return err
		}
		valRaw = b
	}
	updatedAt := q.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = time.Now().UTC()
	}
	if bumpSort {
		_, err := tx.Exec(ctx, `
			INSERT INTO cms_questions (
				id, code, grade, skill_code, difficulty, status,
				stem_en, stem_id, hint_en, hint_id, correct_answer, solution_step_en, solution_step_id,
				author_id, author_role, content_hash, review_json, validation_json,
				published_by, published_at, sort_seq, created_at, updated_at
			) VALUES (
				$1, $2, $3, $4, $5, $6,
				$7, $8, $9, $10, $11, $12, $13,
				$14, $15, $16, $17::jsonb, $18::jsonb,
				$19, $20, nextval(pg_get_serial_sequence('cms_questions', 'sort_seq')), $21, $21
			)
			ON CONFLICT (id) DO UPDATE SET
				code = EXCLUDED.code,
				grade = EXCLUDED.grade,
				skill_code = EXCLUDED.skill_code,
				difficulty = EXCLUDED.difficulty,
				status = EXCLUDED.status,
				stem_en = EXCLUDED.stem_en,
				stem_id = EXCLUDED.stem_id,
				hint_en = EXCLUDED.hint_en,
				hint_id = EXCLUDED.hint_id,
				correct_answer = EXCLUDED.correct_answer,
				solution_step_en = EXCLUDED.solution_step_en,
				solution_step_id = EXCLUDED.solution_step_id,
				author_id = EXCLUDED.author_id,
				author_role = EXCLUDED.author_role,
				content_hash = EXCLUDED.content_hash,
				review_json = EXCLUDED.review_json,
				validation_json = EXCLUDED.validation_json,
				published_by = EXCLUDED.published_by,
				published_at = EXCLUDED.published_at,
				updated_at = EXCLUDED.updated_at
		`,
			q.ID, q.Code, q.Grade, q.SkillCode, q.Difficulty, q.Status,
			q.StemEN, q.StemID, q.HintEN, q.HintID, q.CorrectAnswer, q.SolutionStepEN, q.SolutionStepID,
			q.AuthorID, q.AuthorRole, q.ContentHash, reviewRaw, valRaw,
			q.PublishedBy, q.PublishedAt, updatedAt,
		)
		return err
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO cms_questions (
			id, code, grade, skill_code, difficulty, status,
			stem_en, stem_id, hint_en, hint_id, correct_answer, solution_step_en, solution_step_id,
			author_id, author_role, content_hash, review_json, validation_json,
			published_by, published_at, created_at, updated_at
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10, $11, $12, $13,
			$14, $15, $16, $17::jsonb, $18::jsonb,
			$19, $20, $21, $21
		)
		ON CONFLICT (id) DO NOTHING
	`,
		q.ID, q.Code, q.Grade, q.SkillCode, q.Difficulty, q.Status,
		q.StemEN, q.StemID, q.HintEN, q.HintID, q.CorrectAnswer, q.SolutionStepEN, q.SolutionStepID,
		q.AuthorID, q.AuthorRole, q.ContentHash, reviewRaw, valRaw,
		q.PublishedBy, q.PublishedAt, updatedAt,
	)
	return err
}

func scanQuestion(row pgx.Row) (CMSQuestion, error) {
	var q CMSQuestion
	var reviewRaw, valRaw []byte
	var publishedAt *time.Time
	err := row.Scan(
		&q.ID, &q.Code, &q.Grade, &q.SkillCode, &q.Difficulty, &q.Status,
		&q.StemEN, &q.StemID, &q.HintEN, &q.HintID, &q.CorrectAnswer, &q.SolutionStepEN, &q.SolutionStepID,
		&q.AuthorID, &q.AuthorRole, &q.ContentHash, &reviewRaw, &valRaw,
		&q.PublishedBy, &publishedAt, &q.UpdatedAt,
	)
	if err != nil {
		return CMSQuestion{}, err
	}
	q.PublishedAt = publishedAt
	if len(reviewRaw) > 0 && string(reviewRaw) != "{}" && string(reviewRaw) != "null" {
		var rev EditorialReview
		if json.Unmarshal(reviewRaw, &rev) == nil && rev.Decision != "" {
			q.Review = &rev
		}
	}
	if len(valRaw) > 0 && string(valRaw) != "{}" && string(valRaw) != "null" {
		var rep ValidationReport
		if json.Unmarshal(valRaw, &rep) == nil && len(rep.Checks) > 0 {
			q.Validation = &rep
		}
	}
	if q.Validation == nil {
		rep := ValidateQuestion(q)
		q.Validation = &rep
	}
	if q.ContentHash == "" {
		q.ContentHash = ComputeContentHash(q)
	}
	return q, nil
}

const selectQuestionColumns = `
	id, code, grade, skill_code, difficulty, status,
	stem_en, stem_id, hint_en, hint_id, correct_answer, solution_step_en, solution_step_id,
	author_id, author_role, content_hash, review_json, validation_json,
	published_by, published_at, updated_at
`

func getQuestionTx(ctx context.Context, tx pgx.Tx, id string, forUpdate bool) (CMSQuestion, error) {
	sql := `SELECT ` + selectQuestionColumns + ` FROM cms_questions WHERE id = $1`
	if forUpdate {
		sql += ` FOR UPDATE`
	}
	q, err := scanQuestion(tx.QueryRow(ctx, sql, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	return q, err
}

func nextQuestionIDTx(ctx context.Context, tx pgx.Tx) (string, error) {
	for {
		var seq int64
		if err := tx.QueryRow(ctx, `SELECT nextval('cms_question_id_seq')`).Scan(&seq); err != nil {
			return "", err
		}
		candidate := fmt.Sprintf("cms-q-%d", seq)
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cms_questions WHERE id = $1)`, candidate).Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
}

func nextUniqueCodeTx(ctx context.Context, tx pgx.Tx, excludeID string, grade int, id string) (string, error) {
	base := fmt.Sprintf("g%d_cms_%s", grade, id)
	candidate := base
	for suffix := 2; ; suffix++ {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cms_questions WHERE code = $1 AND id <> $2)`, candidate, excludeID).Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
		candidate = fmt.Sprintf("%s-%d", base, suffix)
	}
}

func nextFeedbackIDTx(ctx context.Context, tx pgx.Tx) (string, error) {
	for {
		var seq int64
		if err := tx.QueryRow(ctx, `SELECT nextval('cms_feedback_id_seq')`).Scan(&seq); err != nil {
			return "", err
		}
		candidate := fmt.Sprintf("fb-%d", seq)
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cms_feedback_tickets WHERE id = $1)`, candidate).Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
}

// appendAuditTx inserts an immutable append-only audit log entry within the
// caller's transaction. No UPDATE or DELETE is ever issued on cms_audit_logs.
func appendAuditTx(ctx context.Context, tx pgx.Tx, actorID, actorRole, action, targetType, targetID, summary string, details map[string]any) error {
	var detailsRaw []byte
	if len(details) > 0 {
		b, err := json.Marshal(details)
		if err != nil {
			return err
		}
		detailsRaw = b
	} else {
		detailsRaw = []byte("{}")
	}
	_, err := tx.Exec(ctx, `
		WITH next_s AS (
			SELECT nextval(pg_get_serial_sequence('cms_audit_logs', 'seq')) AS s
		)
		INSERT INTO cms_audit_logs (seq, id, actor_id, actor_role, action, target_type, target_id, summary, details_json, recorded_at)
		SELECT s, 'aud-' || s::text, $1, $2, $3, $4, $5, $6, $7::jsonb, $8
		FROM next_s
	`, strings.TrimSpace(actorID), strings.TrimSpace(actorRole), action, targetType, targetID, summary, detailsRaw, time.Now().UTC())
	return err
}

func (s *Service) listQuestionsPG(ctx context.Context) ([]CMSQuestion, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `SELECT `+selectQuestionColumns+` FROM cms_questions ORDER BY sort_seq DESC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]CMSQuestion, 0)
	for rows.Next() {
		q, err := scanQuestion(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, q)
	}
	return out, rows.Err()
}

func (s *Service) getQuestionPG(ctx context.Context, id string) (CMSQuestion, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return CMSQuestion{}, err
	}
	q, err := scanQuestion(s.pool.QueryRow(ctx, `SELECT `+selectQuestionColumns+` FROM cms_questions WHERE id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	return q, err
}

const feedbackTicketColumns = `id, question_code, locale, message, status, category, priority, assignee_id, resolution_note, updated_by, created_at, updated_at,
	question_template_code, question_seed, question_mode, report_reason, submitter_id, submitter_role`

func scanFeedbackTicket(row pgx.Row) (FeedbackTicket, error) {
	var (
		fb                         FeedbackTicket
		templateCode, mode, reason *string
		seed                       *int64
	)
	if err := row.Scan(&fb.ID, &fb.QuestionCode, &fb.Locale, &fb.Message, &fb.Status, &fb.Category, &fb.Priority, &fb.AssigneeID, &fb.ResolutionNote, &fb.UpdatedBy, &fb.CreatedAt, &fb.UpdatedAt,
		&templateCode, &seed, &mode, &reason, &fb.SubmitterID, &fb.SubmitterRole); err != nil {
		return FeedbackTicket{}, err
	}
	if templateCode != nil && seed != nil && mode != nil {
		fb.Question = &FeedbackQuestionRef{
			TemplateCode: *templateCode,
			Seed:         strconv.FormatInt(*seed, 10),
			Mode:         *mode,
		}
		if reason != nil {
			fb.Question.Reason = *reason
		}
	}
	return fb, nil
}

// feedbackQuestionArgs returns the four question reference column values, all NULL without a reference.
func feedbackQuestionArgs(ref *FeedbackQuestionRef) ([]any, error) {
	if ref == nil {
		return []any{nil, nil, nil, nil}, nil
	}
	seed, err := strconv.ParseInt(ref.Seed, 10, 64)
	if err != nil {
		return nil, ErrInvalidFeedback
	}
	var reason any
	if ref.Reason != "" {
		reason = ref.Reason
	}
	return []any{ref.TemplateCode, seed, ref.Mode, reason}, nil
}

func (s *Service) listFeedbackPG(ctx context.Context) ([]FeedbackTicket, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT `+feedbackTicketColumns+`
		FROM cms_feedback_tickets
		ORDER BY created_at DESC, id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]FeedbackTicket, 0)
	for rows.Next() {
		fb, err := scanFeedbackTicket(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, fb)
	}
	return out, rows.Err()
}

func (s *Service) listAuditLogsPG(ctx context.Context) ([]AuditLogEntry, error) {
	if err := s.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, actor_id, actor_role, action, target_type, target_id, summary, details_json, recorded_at
		FROM cms_audit_logs
		ORDER BY seq DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AuditLogEntry, 0)
	for rows.Next() {
		var entry AuditLogEntry
		var detailsRaw []byte
		if err := rows.Scan(&entry.ID, &entry.ActorID, &entry.ActorRole, &entry.Action, &entry.TargetType, &entry.TargetID, &entry.Summary, &detailsRaw, &entry.RecordedAt); err != nil {
			return nil, err
		}
		if len(detailsRaw) > 0 && string(detailsRaw) != "{}" && string(detailsRaw) != "null" {
			var details map[string]any
			if json.Unmarshal(detailsRaw, &details) == nil && len(details) > 0 {
				entry.Details = details
			}
		}
		out = append(out, entry)
	}
	return out, rows.Err()
}
