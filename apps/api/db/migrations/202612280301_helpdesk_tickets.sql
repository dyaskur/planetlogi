-- +goose Up
-- Helpdesk ticket ownership, categorization and two-way replies (#155).
ALTER TABLE cms_feedback_tickets
    ADD COLUMN IF NOT EXISTS submitter_id   TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS submitter_role TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS category       TEXT NOT NULL DEFAULT 'GENERAL',
    ADD COLUMN IF NOT EXISTS priority       TEXT NOT NULL DEFAULT 'NORMAL',
    ADD COLUMN IF NOT EXISTS assignee_id    TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_cms_feedback_submitter
    ON cms_feedback_tickets (submitter_id, created_at DESC);

CREATE TABLE IF NOT EXISTS help_ticket_messages (
    id          BIGSERIAL PRIMARY KEY,
    ticket_id   TEXT NOT NULL REFERENCES cms_feedback_tickets(id) ON DELETE CASCADE,
    visibility  TEXT NOT NULL CHECK (visibility IN ('PUBLIC_REPLY', 'INTERNAL_NOTE')),
    author_id   TEXT NOT NULL DEFAULT '',
    author_role TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_help_ticket_messages_ticket
    ON help_ticket_messages (ticket_id, created_at ASC, id ASC);

-- +goose Down
DROP TABLE IF EXISTS help_ticket_messages;
DROP INDEX IF EXISTS idx_cms_feedback_submitter;
ALTER TABLE cms_feedback_tickets
    DROP COLUMN IF EXISTS assignee_id,
    DROP COLUMN IF EXISTS priority,
    DROP COLUMN IF EXISTS category,
    DROP COLUMN IF EXISTS submitter_role,
    DROP COLUMN IF EXISTS submitter_id;
