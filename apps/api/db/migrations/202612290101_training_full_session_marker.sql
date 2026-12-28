-- +goose Up
-- A best_session_score of 0 used to mean both "no session yet" and "0 of 10 right".
ALTER TABLE training_skill_stats
    ADD COLUMN IF NOT EXISTS has_full_session BOOLEAN NOT NULL DEFAULT FALSE;

-- Best scores only ever came from finished sessions. Sessions with 0 right are found
-- again through the 10 answered slots stored with them.
UPDATE training_skill_stats AS stats
SET has_full_session = TRUE
WHERE stats.best_session_score > 0
   OR EXISTS (
        SELECT 1
        FROM training_practice_sessions AS sessions
        WHERE sessions.student_id = stats.student_id
          AND sessions.skill_code = stats.skill_code
          AND sessions.mode = 'PRACTICE'
          AND (
                SELECT COUNT(*)
                FROM jsonb_each(
                    CASE WHEN jsonb_typeof(sessions.answered->'answered') = 'object'
                         THEN sessions.answered->'answered'
                         ELSE '{}'::jsonb
                    END
                ) AS slot
                WHERE slot.value = 'true'::jsonb
              ) >= 10
   );

-- +goose Down
ALTER TABLE training_skill_stats DROP COLUMN IF EXISTS has_full_session;
