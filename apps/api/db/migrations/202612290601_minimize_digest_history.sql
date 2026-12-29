-- +goose Up
-- Older deliveries stored the entire child list. Keep the delivery metadata only.
UPDATE weekly_digest_deliveries
SET summary_json = '{}'::jsonb
WHERE jsonb_typeof(summary_json) = 'array';

-- +goose Down
-- Removed personal data cannot be restored.
SELECT 1;
