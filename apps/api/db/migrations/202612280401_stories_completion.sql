-- +goose Up
-- Current authored chapters contain 20 pages. Preserve legacy final-page bookmarks.
UPDATE phase2_state s
SET payload = jsonb_set(s.payload, '{completed}',
    COALESCE(s.payload->'completed', '{}'::jsonb) || COALESCE((
        SELECT jsonb_object_agg(b.key, 'true'::jsonb)
        FROM jsonb_each(COALESCE(s.payload->'bookmarks', '{}'::jsonb)) b
        WHERE jsonb_typeof(b.value) = 'number' AND (b.value #>> '{}')::numeric >= 20
    ), '{}'::jsonb), true)
WHERE s.module = 'stories_progress_v1';

-- +goose Down
-- Keep completion on rollback to avoid erasing progress.
SELECT 1;
