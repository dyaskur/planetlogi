-- +goose Up
ALTER TABLE practice_mistakes ADD COLUMN curated_snapshot jsonb;
-- +goose Down
ALTER TABLE practice_mistakes DROP COLUMN curated_snapshot;
