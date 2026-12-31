-- +goose Up
-- A mistake from a Star Duel stays hidden until the opponent has played the same
-- questions too. NULL means that it can be practised at once.
ALTER TABLE practice_mistakes ADD COLUMN available_from timestamptz;
-- The bank lists the latest mistake first.
DROP INDEX practice_mistakes_list;
CREATE INDEX practice_mistakes_list ON practice_mistakes(student_id, status, last_attempt_at DESC, id DESC);

-- +goose Down
DROP INDEX practice_mistakes_list;
CREATE INDEX practice_mistakes_list ON practice_mistakes(student_id, status, id);
ALTER TABLE practice_mistakes DROP COLUMN available_from;
