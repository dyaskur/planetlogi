package braingalaxy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// legacyStateModule is the phase2_state module name used by the pre-authority
// Brain Galaxy implementation (scores were client-submitted without a
// verifiable transcript, timers lived in a per-student JSON document).
const legacyStateModule = "brain_galaxy_v1"

type legacyTrackerDoc struct {
	UsedSec      int       `json:"usedSec"`
	LastBeatAt   time.Time `json:"lastBeatAt,omitempty"`
	ActiveGameID string    `json:"activeGameId,omitempty"`
}

type legacyBrainGalaxyDoc struct {
	DailyTrack   map[string]legacyTrackerDoc `json:"dailyTrack,omitempty"`
	EnteredGames map[string]bool             `json:"enteredGames,omitempty"`
	HighScores   map[string]int              `json:"highScores,omitempty"`
}

// BackfillLegacyForStudent migrates one student's legacy brain_galaxy_v1
// document into the authoritative tables exactly once. It is idempotent: the
// daily timer uses GREATEST, unlocks use ON CONFLICT DO NOTHING, legacy high
// scores use GREATEST in a separate provenance-marked table, and a per-student
// marker records completion under a transaction-scoped advisory lock.
func BackfillLegacyForStudent(ctx context.Context, pool *pgxpool.Pool, studentID string) error {
	if pool == nil {
		return nil
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		return backfillLegacyForStudentTx(ctx, tx, studentID)
	})
}

// BackfillLegacyAll migrates every student with a legacy brain_galaxy_v1
// document. It is used by the seed/rollout path and matches the per-student
// helper's idempotency guarantees.
func BackfillLegacyAll(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return nil
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('brain_galaxy_legacy_backfill', 0))`); err != nil {
			return fmt.Errorf("acquire brain galaxy legacy backfill lock: %w", err)
		}
		rows, err := tx.Query(ctx, `
			SELECT student_id::text
			FROM phase2_state
			WHERE module = $1
			ORDER BY student_id
		`, legacyStateModule)
		if err != nil {
			return err
		}
		var studentIDs []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			studentIDs = append(studentIDs, id)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()
		for _, id := range studentIDs {
			if err := backfillLegacyForStudentTx(ctx, tx, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func backfillLegacyForStudentTx(ctx context.Context, tx pgx.Tx, studentID string) error {
	var migrated bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM brain_galaxy_legacy_backfills
			WHERE student_id = $1::uuid
		)
	`, studentID).Scan(&migrated); err != nil {
		return fmt.Errorf("check brain galaxy legacy backfill marker: %w", err)
	}
	if migrated {
		return nil
	}

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('brain_galaxy_legacy:' || $1, 0))`, studentID); err != nil {
		return fmt.Errorf("acquire brain galaxy legacy student lock: %w", err)
	}
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM brain_galaxy_legacy_backfills
			WHERE student_id = $1::uuid
		)
	`, studentID).Scan(&migrated); err != nil {
		return fmt.Errorf("recheck brain galaxy legacy backfill marker: %w", err)
	}
	if migrated {
		return nil
	}

	var raw []byte
	err := tx.QueryRow(ctx, `
		SELECT payload
		FROM phase2_state
		WHERE student_id = $1::uuid AND module = $2
	`, studentID, legacyStateModule).Scan(&raw)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("load brain galaxy legacy document: %w", err)
	}

	var doc legacyBrainGalaxyDoc
	if err == nil {
		if err := json.Unmarshal(raw, &doc); err != nil {
			return fmt.Errorf("decode brain galaxy legacy document: %w", err)
		}
	}

	dailyDays := 0
	for date, tr := range doc.DailyTrack {
		if _, parseErr := time.Parse("2006-01-02", date); parseErr != nil {
			continue
		}
		usedSec := tr.UsedSec
		if usedSec < 0 {
			usedSec = 0
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO brain_galaxy_daily_trackers (student_id, local_date, used_ms, updated_at)
			VALUES ($1::uuid, $2::date, $3, NOW())
			ON CONFLICT (student_id, local_date) DO UPDATE SET
				used_ms = GREATEST(brain_galaxy_daily_trackers.used_ms, EXCLUDED.used_ms),
				updated_at = NOW()
		`, studentID, date, int64(usedSec)*1000); err != nil {
			return fmt.Errorf("backfill brain galaxy daily tracker: %w", err)
		}
		dailyDays++
	}

	unlockCount := 0
	for key, entered := range doc.EnteredGames {
		if !entered {
			continue
		}
		date, gameID, ok := strings.Cut(key, ":")
		if !ok || strings.TrimSpace(gameID) == "" {
			continue
		}
		if _, parseErr := time.Parse("2006-01-02", date); parseErr != nil {
			continue
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO brain_galaxy_daily_unlocks (student_id, local_date, game_id, unlocked_at)
			VALUES ($1::uuid, $2::date, $3, NOW())
			ON CONFLICT (student_id, local_date, game_id) DO NOTHING
		`, studentID, date, gameID); err != nil {
			return fmt.Errorf("backfill brain galaxy daily unlock: %w", err)
		}
		unlockCount++
	}

	highScoreCount := 0
	for gameID, score := range doc.HighScores {
		if strings.TrimSpace(gameID) == "" || score <= 0 {
			continue
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO brain_galaxy_legacy_high_scores (student_id, game_id, best_score, migrated_at)
			VALUES ($1::uuid, $2, $3, NOW())
			ON CONFLICT (student_id, game_id) DO UPDATE SET
				best_score = GREATEST(brain_galaxy_legacy_high_scores.best_score, EXCLUDED.best_score),
				migrated_at = NOW()
		`, studentID, gameID, score); err != nil {
			return fmt.Errorf("backfill brain galaxy legacy high score: %w", err)
		}
		highScoreCount++
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO brain_galaxy_legacy_backfills (
			student_id, source_module, migrated_daily_days, migrated_unlocks, migrated_high_scores, migrated_at
		) VALUES ($1::uuid, $2, $3, $4, $5, NOW())
		ON CONFLICT (student_id) DO NOTHING
	`, studentID, legacyStateModule, dailyDays, unlockCount, highScoreCount); err != nil {
		return fmt.Errorf("record brain galaxy legacy backfill marker: %w", err)
	}
	return nil
}
