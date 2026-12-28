-- +goose Up
-- Question reports from the player (#160): which generated question was reported, and why.
-- All four columns stay NULL for Help Center and staff-created tickets.
ALTER TABLE cms_feedback_tickets
    ADD COLUMN IF NOT EXISTS question_template_code TEXT,
    ADD COLUMN IF NOT EXISTS question_seed          BIGINT,
    ADD COLUMN IF NOT EXISTS question_mode          TEXT,
    ADD COLUMN IF NOT EXISTS report_reason          TEXT;

-- +goose Down
ALTER TABLE cms_feedback_tickets
    DROP COLUMN IF EXISTS report_reason,
    DROP COLUMN IF EXISTS question_mode,
    DROP COLUMN IF EXISTS question_seed,
    DROP COLUMN IF EXISTS question_template_code;
