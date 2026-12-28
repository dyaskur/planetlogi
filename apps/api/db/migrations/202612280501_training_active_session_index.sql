-- +goose Up
CREATE INDEX training_active_session_lookup ON training_practice_sessions (student_id, created_at DESC, id DESC) WHERE mode = 'PRACTICE' AND answered->'resumeEligible' = 'true'::jsonb;

-- +goose Down
DROP INDEX IF EXISTS training_active_session_lookup;
