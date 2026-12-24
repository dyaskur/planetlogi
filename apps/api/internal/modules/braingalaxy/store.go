package braingalaxy

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
)

type studentPolicyRow struct {
	CapSec      int
	WindowStart string
	WindowEnd   string
	HasSchool   bool
	Timezone    string
}

type gameSessionRow struct {
	ID              string
	StudentID       string
	GameID          string
	LocalDate       string
	Timezone        string
	Seed            int64
	Status          string
	CloseReason     string
	WindowEndAt     time.Time
	StartedAt       time.Time
	LastSeenAt      time.Time
	LastAccountedAt time.Time
	AccountedMs     int64
	ClosedAt        *time.Time
	VerifiedScore   int
	ScoreFinalized  bool
}

// storeTx abstracts transactional operations shared by the PostgreSQL and in-memory stores.
type storeTx interface {
	LoadPolicy(ctx context.Context, studentID string) (studentPolicyRow, bool, error)
	ListActiveSessions(ctx context.Context, studentID string) ([]gameSessionRow, error)
	GetSession(ctx context.Context, studentID, sessionID string) (gameSessionRow, bool, error)
	GetLatestSession(ctx context.Context, studentID, gameID string, activeOnly bool) (gameSessionRow, bool, error)
	UpsertSession(ctx context.Context, s gameSessionRow) error
	GetUsedMs(ctx context.Context, studentID, localDate string) (int64, error)
	SetUsedMs(ctx context.Context, studentID, localDate string, usedMs int64) error
	ListUnlocks(ctx context.Context, studentID, localDate string) (map[string]bool, error)
	IsUnlocked(ctx context.Context, studentID, localDate, gameID string) (bool, error)
	SetUnlocked(ctx context.Context, studentID, localDate, gameID string) error
	GetHighScores(ctx context.Context, studentID string) (map[string]int, error)
	GetHighScore(ctx context.Context, studentID, gameID string) (int, error)
	SetHighScore(ctx context.Context, studentID, gameID string, best int) error
	GetLegacyHighScores(ctx context.Context, studentID string) (map[string]int, error)
	GetLegacyHighScore(ctx context.Context, studentID, gameID string) (int, error)
	// DebitAndUnlock runs the AC debit (when needCharge is true), unlock insert, and
	// session insert atomically inside a PostgreSQL savepoint when supported.
	DebitAndUnlock(ctx context.Context, ledger economy.Ledger, req economy.MutationRequest, needCharge bool, localDate, gameID string, sess gameSessionRow) (err error)
}

type bgStore interface {
	WithStudentTx(ctx context.Context, studentID string, fn func(tx storeTx) error) error
}

func newUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40 // UUID v4
	b[8] = (b[8] & 0x3f) | 0x80 // RFC 4122 variant
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

func newSeed() (int64, error) {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return 0, err
	}
	v := binary.BigEndian.Uint64(b[:]) % 999999
	return int64(v) + 1, nil
}

// --- PostgreSQL durable multi-instance store ---

type pgStore struct {
	pool *pgxpool.Pool
}

func newPGStore(pool *pgxpool.Pool) *pgStore {
	return &pgStore{pool: pool}
}

func (p *pgStore) WithStudentTx(ctx context.Context, studentID string, fn func(tx storeTx) error) error {
	var pending []pendingCompensation
	err := pgx.BeginFunc(ctx, p.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('brain_galaxy:' || $1, 0))`, studentID); err != nil {
			return fmt.Errorf("acquire brain galaxy lock: %w", err)
		}
		if err := backfillLegacyForStudentTx(ctx, tx, studentID); err != nil {
			return err
		}
		return fn(&pgStoreTx{tx: tx, pendingCompensations: &pending})
	})
	if err != nil {
		for _, comp := range pending {
			if refundErr := compensateDebit(ctx, comp.ledger, comp.request, comp.sessionID); refundErr != nil {
				err = errors.Join(err, refundErr)
			}
		}
	}
	return err
}

type pendingCompensation struct {
	ledger    economy.Ledger
	request   economy.MutationRequest
	sessionID string
}

type pgStoreTx struct {
	tx                   pgx.Tx
	pendingCompensations *[]pendingCompensation
}

func (t *pgStoreTx) LoadPolicy(ctx context.Context, studentID string) (studentPolicyRow, bool, error) {
	var row studentPolicyRow
	err := t.tx.QueryRow(ctx, `
		SELECT brain_galaxy_daily_cap_sec,
		       brain_galaxy_window_start::text,
		       brain_galaxy_window_end::text,
		       (school_id IS NOT NULL OR classroom_id IS NOT NULL),
		       COALESCE(NULLIF(timezone, ''), 'Asia/Jakarta')
		FROM student_profiles
		WHERE id = $1::uuid
	`, studentID).Scan(&row.CapSec, &row.WindowStart, &row.WindowEnd, &row.HasSchool, &row.Timezone)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return studentPolicyRow{}, false, nil
		}
		return studentPolicyRow{}, false, err
	}
	return row, true, nil
}

const sessionSelectCols = `
	id::text, student_id::text, game_id, local_date::text, timezone, seed,
	status, close_reason, window_end_at, started_at, last_seen_at,
	last_accounted_at, accounted_ms, closed_at, verified_score, score_finalized
`

func scanSession(row pgx.Row) (gameSessionRow, bool, error) {
	var s gameSessionRow
	err := row.Scan(
		&s.ID, &s.StudentID, &s.GameID, &s.LocalDate, &s.Timezone, &s.Seed,
		&s.Status, &s.CloseReason, &s.WindowEndAt, &s.StartedAt, &s.LastSeenAt,
		&s.LastAccountedAt, &s.AccountedMs, &s.ClosedAt, &s.VerifiedScore, &s.ScoreFinalized,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return gameSessionRow{}, false, nil
		}
		return gameSessionRow{}, false, err
	}
	s.WindowEndAt = s.WindowEndAt.UTC()
	s.StartedAt = s.StartedAt.UTC()
	s.LastSeenAt = s.LastSeenAt.UTC()
	s.LastAccountedAt = s.LastAccountedAt.UTC()
	if s.ClosedAt != nil {
		u := s.ClosedAt.UTC()
		s.ClosedAt = &u
	}
	return s, true, nil
}

func (t *pgStoreTx) ListActiveSessions(ctx context.Context, studentID string) ([]gameSessionRow, error) {
	rows, err := t.tx.Query(ctx, `
		SELECT `+sessionSelectCols+`
		FROM brain_galaxy_game_sessions
		WHERE student_id = $1::uuid AND status = 'ACTIVE'
		ORDER BY started_at ASC, id ASC
		FOR UPDATE
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []gameSessionRow
	for rows.Next() {
		s, ok, err := scanSession(rows)
		if err != nil {
			return nil, err
		}
		if ok {
			out = append(out, s)
		}
	}
	return out, rows.Err()
}

func (t *pgStoreTx) GetSession(ctx context.Context, studentID, sessionID string) (gameSessionRow, bool, error) {
	return scanSession(t.tx.QueryRow(ctx, `
		SELECT `+sessionSelectCols+`
		FROM brain_galaxy_game_sessions
		WHERE id = $1::uuid AND student_id = $2::uuid
		FOR UPDATE
	`, sessionID, studentID))
}

func (t *pgStoreTx) GetLatestSession(ctx context.Context, studentID, gameID string, activeOnly bool) (gameSessionRow, bool, error) {
	statusClause := ""
	if activeOnly {
		statusClause = "AND status = 'ACTIVE'"
	}
	if gameID != "" {
		return scanSession(t.tx.QueryRow(ctx, `
			SELECT `+sessionSelectCols+`
			FROM brain_galaxy_game_sessions
			WHERE student_id = $1::uuid AND game_id = $2 `+statusClause+`
			ORDER BY started_at DESC, id DESC
			LIMIT 1
			FOR UPDATE
		`, studentID, gameID))
	}
	return scanSession(t.tx.QueryRow(ctx, `
		SELECT `+sessionSelectCols+`
		FROM brain_galaxy_game_sessions
		WHERE student_id = $1::uuid `+statusClause+`
		ORDER BY started_at DESC, id DESC
		LIMIT 1
		FOR UPDATE
	`, studentID))
}

func upsertSessionQuery(ctx context.Context, tx pgx.Tx, s gameSessionRow) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO brain_galaxy_game_sessions (
			id, student_id, game_id, local_date, timezone, seed,
			status, close_reason, window_end_at, started_at, last_seen_at,
			last_accounted_at, accounted_ms, closed_at, verified_score, score_finalized, updated_at
		) VALUES (
			$1::uuid, $2::uuid, $3, $4::date, $5, $6,
			$7, $8, $9, $10, $11,
			$12, $13, $14, $15, $16, NOW()
		)
		ON CONFLICT (id) DO UPDATE SET
			status = EXCLUDED.status,
			close_reason = EXCLUDED.close_reason,
			last_seen_at = EXCLUDED.last_seen_at,
			last_accounted_at = EXCLUDED.last_accounted_at,
			accounted_ms = EXCLUDED.accounted_ms,
			closed_at = EXCLUDED.closed_at,
			verified_score = EXCLUDED.verified_score,
			score_finalized = EXCLUDED.score_finalized,
			updated_at = NOW()
	`, s.ID, s.StudentID, s.GameID, s.LocalDate, s.Timezone, s.Seed,
		s.Status, s.CloseReason, s.WindowEndAt, s.StartedAt, s.LastSeenAt,
		s.LastAccountedAt, s.AccountedMs, s.ClosedAt, s.VerifiedScore, s.ScoreFinalized)
	return err
}

func (t *pgStoreTx) UpsertSession(ctx context.Context, s gameSessionRow) error {
	return upsertSessionQuery(ctx, t.tx, s)
}

func (t *pgStoreTx) GetUsedMs(ctx context.Context, studentID, localDate string) (int64, error) {
	var usedMs int64
	err := t.tx.QueryRow(ctx, `
		SELECT used_ms
		FROM brain_galaxy_daily_trackers
		WHERE student_id = $1::uuid AND local_date = $2::date
		FOR UPDATE
	`, studentID, localDate).Scan(&usedMs)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil
		}
		return 0, err
	}
	return usedMs, nil
}

func (t *pgStoreTx) SetUsedMs(ctx context.Context, studentID, localDate string, usedMs int64) error {
	if usedMs < 0 {
		usedMs = 0
	}
	_, err := t.tx.Exec(ctx, `
		INSERT INTO brain_galaxy_daily_trackers (student_id, local_date, used_ms, updated_at)
		VALUES ($1::uuid, $2::date, $3, NOW())
		ON CONFLICT (student_id, local_date) DO UPDATE SET
			used_ms = GREATEST(brain_galaxy_daily_trackers.used_ms, EXCLUDED.used_ms),
			updated_at = NOW()
	`, studentID, localDate, usedMs)
	return err
}

func (t *pgStoreTx) ListUnlocks(ctx context.Context, studentID, localDate string) (map[string]bool, error) {
	rows, err := t.tx.Query(ctx, `
		SELECT game_id FROM brain_galaxy_daily_unlocks
		WHERE student_id = $1::uuid AND local_date = $2::date
	`, studentID, localDate)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]bool)
	for rows.Next() {
		var gid string
		if err := rows.Scan(&gid); err != nil {
			return nil, err
		}
		out[gid] = true
	}
	return out, rows.Err()
}

func (t *pgStoreTx) IsUnlocked(ctx context.Context, studentID, localDate, gameID string) (bool, error) {
	var exists bool
	err := t.tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM brain_galaxy_daily_unlocks
			WHERE student_id = $1::uuid AND local_date = $2::date AND game_id = $3
		)
	`, studentID, localDate, gameID).Scan(&exists)
	return exists, err
}

func (t *pgStoreTx) SetUnlocked(ctx context.Context, studentID, localDate, gameID string) error {
	_, err := t.tx.Exec(ctx, `
		INSERT INTO brain_galaxy_daily_unlocks (student_id, local_date, game_id, unlocked_at)
		VALUES ($1::uuid, $2::date, $3, NOW())
		ON CONFLICT (student_id, local_date, game_id) DO NOTHING
	`, studentID, localDate, gameID)
	return err
}

func (t *pgStoreTx) GetHighScores(ctx context.Context, studentID string) (map[string]int, error) {
	rows, err := t.tx.Query(ctx, `
		SELECT game_id, best_score FROM brain_galaxy_high_scores
		WHERE student_id = $1::uuid
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]int)
	for rows.Next() {
		var gid string
		var score int
		if err := rows.Scan(&gid, &score); err != nil {
			return nil, err
		}
		out[gid] = score
	}
	return out, rows.Err()
}

func (t *pgStoreTx) GetHighScore(ctx context.Context, studentID, gameID string) (int, error) {
	var score int
	err := t.tx.QueryRow(ctx, `
		SELECT best_score FROM brain_galaxy_high_scores
		WHERE student_id = $1::uuid AND game_id = $2
	`, studentID, gameID).Scan(&score)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil
		}
		return 0, err
	}
	return score, nil
}

func (t *pgStoreTx) SetHighScore(ctx context.Context, studentID, gameID string, best int) error {
	_, err := t.tx.Exec(ctx, `
		INSERT INTO brain_galaxy_high_scores (student_id, game_id, best_score, updated_at)
		VALUES ($1::uuid, $2, $3, NOW())
		ON CONFLICT (student_id, game_id) DO UPDATE SET
			best_score = GREATEST(brain_galaxy_high_scores.best_score, EXCLUDED.best_score),
			updated_at = NOW()
	`, studentID, gameID, best)
	return err
}

func (t *pgStoreTx) GetLegacyHighScores(ctx context.Context, studentID string) (map[string]int, error) {
	rows, err := t.tx.Query(ctx, `
		SELECT game_id, best_score FROM brain_galaxy_legacy_high_scores
		WHERE student_id = $1::uuid
	`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]int)
	for rows.Next() {
		var gid string
		var score int
		if err := rows.Scan(&gid, &score); err != nil {
			return nil, err
		}
		out[gid] = score
	}
	return out, rows.Err()
}

func (t *pgStoreTx) GetLegacyHighScore(ctx context.Context, studentID, gameID string) (int, error) {
	var score int
	err := t.tx.QueryRow(ctx, `
		SELECT best_score FROM brain_galaxy_legacy_high_scores
		WHERE student_id = $1::uuid AND game_id = $2
	`, studentID, gameID).Scan(&score)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, nil
		}
		return 0, err
	}
	return score, nil
}

func (t *pgStoreTx) DebitAndUnlock(ctx context.Context, ledger economy.Ledger, req economy.MutationRequest, needCharge bool, localDate, gameID string, sess gameSessionRow) error {
	if pgLedger, ok := ledger.(*economy.PGLedger); ok {
		subTx, err := t.tx.Begin(ctx)
		if err != nil {
			return err
		}
		if needCharge {
			if _, err := pgLedger.ApplyBatchTx(ctx, subTx, []economy.MutationRequest{req}); err != nil {
				_ = subTx.Rollback(ctx)
				return err
			}
		}
		if _, err := subTx.Exec(ctx, `
			INSERT INTO brain_galaxy_daily_unlocks (student_id, local_date, game_id, unlocked_at)
			VALUES ($1::uuid, $2::date, $3, NOW())
			ON CONFLICT (student_id, local_date, game_id) DO NOTHING
		`, sess.StudentID, localDate, gameID); err != nil {
			_ = subTx.Rollback(ctx)
			return err
		}
		if err := upsertSessionQuery(ctx, subTx, sess); err != nil {
			_ = subTx.Rollback(ctx)
			return err
		}
		return subTx.Commit(ctx)
	}

	// Non-PG ledger fallback with compensating refund on failure.
	// Scope the debit idempotency key to this session attempt so a retry after
	// a refunded failure actually charges 1 AC instead of colliding with the
	// refunded key.
	nonTxReq := req
	nonTxReq.IdempotencyKey = fmt.Sprintf("%s:%s", req.IdempotencyKey, sess.ID)
	charged := false
	if needCharge && ledger != nil {
		res, err := ledger.Apply(ctx, nonTxReq)
		if err != nil {
			return err
		}
		charged = !res.WasDuplicate
	}
	compensate := func(err error) error {
		if !charged {
			return err
		}
		if refundErr := compensateDebit(ctx, ledger, nonTxReq, sess.ID); refundErr != nil {
			return errors.Join(err, refundErr)
		}
		return err
	}
	subTx, err := t.tx.Begin(ctx)
	if err != nil {
		return compensate(err)
	}
	if _, err := subTx.Exec(ctx, `
		INSERT INTO brain_galaxy_daily_unlocks (student_id, local_date, game_id, unlocked_at)
		VALUES ($1::uuid, $2::date, $3, NOW())
		ON CONFLICT (student_id, local_date, game_id) DO NOTHING
	`, sess.StudentID, localDate, gameID); err != nil {
		_ = subTx.Rollback(ctx)
		return compensate(err)
	}
	if err := upsertSessionQuery(ctx, subTx, sess); err != nil {
		_ = subTx.Rollback(ctx)
		return compensate(err)
	}
	if err := subTx.Commit(ctx); err != nil {
		_ = subTx.Rollback(ctx)
		return compensate(err)
	}
	// The savepoint is released, but the outer student transaction has not
	// committed yet. Keep compensation coverage until WithStudentTx finishes so
	// an outer rollback/commit failure still refunds the non-transactional debit.
	if charged && t.pendingCompensations != nil {
		*t.pendingCompensations = append(*t.pendingCompensations, pendingCompensation{
			ledger:    ledger,
			request:   nonTxReq,
			sessionID: sess.ID,
		})
	}
	return nil
}

func compensateDebit(ctx context.Context, ledger economy.Ledger, debitReq economy.MutationRequest, sessionID string) error {
	if ledger == nil {
		return nil
	}
	refundCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	refundReq := economy.MutationRequest{
		StudentID:      debitReq.StudentID,
		Currency:       debitReq.Currency,
		Delta:          -debitReq.Delta,
		SourceType:     "BRAIN_GALAXY_ENTRY_REFUND",
		SourceID:       debitReq.SourceID,
		IdempotencyKey: fmt.Sprintf("brain-galaxy:entry-refund:%s:%s:%s", debitReq.StudentID, debitReq.SourceID, sessionID),
	}
	const maxAttempts = 3
	var lastErr error
attemptLoop:
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if _, err := ledger.Apply(refundCtx, refundReq); err == nil {
			return nil
		} else {
			lastErr = err
		}
		if attempt == maxAttempts || refundCtx.Err() != nil {
			break
		}
		timer := time.NewTimer(time.Duration(attempt) * 50 * time.Millisecond)
		select {
		case <-timer.C:
		case <-refundCtx.Done():
			timer.Stop()
			break attemptLoop
		}
	}
	slog.Error("brain galaxy entry debit refund failed",
		"student_id", debitReq.StudentID,
		"game_id", debitReq.SourceID,
		"session_id", sessionID,
		"attempts", maxAttempts,
		"error", lastErr,
	)
	return fmt.Errorf("brain galaxy entry debit refund failed: %w", lastErr)
}

// --- In-memory store for fast unit tests ---

type memStore struct {
	mu           sync.Mutex
	trackers     map[string]int64          // studentID:localDate -> usedMs
	unlocks      map[string]bool           // studentID:localDate:gameID -> true
	sessions     map[string]gameSessionRow // sessionID -> session
	sessionOrder []string
	highScores   map[string]int // studentID:gameID -> best
	failCommit   error
}

func newMemStore() *memStore {
	return &memStore{
		trackers:   make(map[string]int64),
		unlocks:    make(map[string]bool),
		sessions:   make(map[string]gameSessionRow),
		highScores: make(map[string]int),
	}
}

func (m *memStore) SetFailNextCommitForTest(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.failCommit = err
}

func (m *memStore) WithStudentTx(_ context.Context, _ string, fn func(tx storeTx) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	return fn(&memStoreTx{m: m})
}

type memStoreTx struct {
	m *memStore
}

func (t *memStoreTx) LoadPolicy(_ context.Context, _ string) (studentPolicyRow, bool, error) {
	return studentPolicyRow{}, false, nil
}

func cloneSession(s gameSessionRow) gameSessionRow {
	if s.ClosedAt != nil {
		c := *s.ClosedAt
		s.ClosedAt = &c
	}
	return s
}

func (t *memStoreTx) ListActiveSessions(_ context.Context, studentID string) ([]gameSessionRow, error) {
	var out []gameSessionRow
	for _, id := range t.m.sessionOrder {
		s := t.m.sessions[id]
		if s.StudentID == studentID && s.Status == "ACTIVE" {
			out = append(out, cloneSession(s))
		}
	}
	return out, nil
}

func (t *memStoreTx) GetSession(_ context.Context, studentID, sessionID string) (gameSessionRow, bool, error) {
	s, ok := t.m.sessions[sessionID]
	if !ok || s.StudentID != studentID {
		return gameSessionRow{}, false, nil
	}
	return cloneSession(s), true, nil
}

func (t *memStoreTx) GetLatestSession(_ context.Context, studentID, gameID string, activeOnly bool) (gameSessionRow, bool, error) {
	for i := len(t.m.sessionOrder) - 1; i >= 0; i-- {
		s := t.m.sessions[t.m.sessionOrder[i]]
		if s.StudentID != studentID {
			continue
		}
		if gameID != "" && s.GameID != gameID {
			continue
		}
		if activeOnly && s.Status != "ACTIVE" {
			continue
		}
		return cloneSession(s), true, nil
	}
	return gameSessionRow{}, false, nil
}

func (t *memStoreTx) UpsertSession(_ context.Context, s gameSessionRow) error {
	if _, exists := t.m.sessions[s.ID]; !exists {
		t.m.sessionOrder = append(t.m.sessionOrder, s.ID)
	}
	t.m.sessions[s.ID] = cloneSession(s)
	return nil
}

func (t *memStoreTx) GetUsedMs(_ context.Context, studentID, localDate string) (int64, error) {
	return t.m.trackers[studentID+":"+localDate], nil
}

func (t *memStoreTx) SetUsedMs(_ context.Context, studentID, localDate string, usedMs int64) error {
	k := studentID + ":" + localDate
	if usedMs > t.m.trackers[k] {
		t.m.trackers[k] = usedMs
	}
	return nil
}

func (t *memStoreTx) ListUnlocks(_ context.Context, studentID, localDate string) (map[string]bool, error) {
	prefix := studentID + ":" + localDate + ":"
	out := make(map[string]bool)
	for k, v := range t.m.unlocks {
		if v && len(k) > len(prefix) && k[:len(prefix)] == prefix {
			out[k[len(prefix):]] = true
		}
	}
	return out, nil
}

func (t *memStoreTx) IsUnlocked(_ context.Context, studentID, localDate, gameID string) (bool, error) {
	return t.m.unlocks[studentID+":"+localDate+":"+gameID], nil
}

func (t *memStoreTx) SetUnlocked(_ context.Context, studentID, localDate, gameID string) error {
	t.m.unlocks[studentID+":"+localDate+":"+gameID] = true
	return nil
}

func (t *memStoreTx) GetHighScores(_ context.Context, studentID string) (map[string]int, error) {
	prefix := studentID + ":"
	out := make(map[string]int)
	for k, v := range t.m.highScores {
		if len(k) > len(prefix) && k[:len(prefix)] == prefix {
			out[k[len(prefix):]] = v
		}
	}
	return out, nil
}

func (t *memStoreTx) GetHighScore(_ context.Context, studentID, gameID string) (int, error) {
	return t.m.highScores[studentID+":"+gameID], nil
}

func (t *memStoreTx) SetHighScore(_ context.Context, studentID, gameID string, best int) error {
	k := studentID + ":" + gameID
	if best > t.m.highScores[k] {
		t.m.highScores[k] = best
	}
	return nil
}

func (t *memStoreTx) GetLegacyHighScores(_ context.Context, _ string) (map[string]int, error) {
	return map[string]int{}, nil
}

func (t *memStoreTx) GetLegacyHighScore(_ context.Context, _, _ string) (int, error) {
	return 0, nil
}

func (t *memStoreTx) DebitAndUnlock(ctx context.Context, ledger economy.Ledger, req economy.MutationRequest, needCharge bool, localDate, gameID string, sess gameSessionRow) error {
	// Scope the non-transactional debit idempotency key to this session attempt
	// so a retry after a compensating refund charges 1 AC cleanly.
	nonTxReq := req
	nonTxReq.IdempotencyKey = fmt.Sprintf("%s:%s", req.IdempotencyKey, sess.ID)
	charged := false
	if needCharge && ledger != nil {
		res, err := ledger.Apply(ctx, nonTxReq)
		if err != nil {
			return err
		}
		charged = !res.WasDuplicate
	}
	if t.m.failCommit != nil {
		err := t.m.failCommit
		t.m.failCommit = nil
		if charged {
			if refundErr := compensateDebit(ctx, ledger, nonTxReq, sess.ID); refundErr != nil {
				return errors.Join(err, refundErr)
			}
		}
		return err
	}
	t.m.unlocks[sess.StudentID+":"+localDate+":"+gameID] = true
	if _, exists := t.m.sessions[sess.ID]; !exists {
		t.m.sessionOrder = append(t.m.sessionOrder, sess.ID)
	}
	t.m.sessions[sess.ID] = cloneSession(sess)
	return nil
}
