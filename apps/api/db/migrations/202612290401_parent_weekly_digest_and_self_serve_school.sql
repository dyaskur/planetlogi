-- +goose Up
-- Issue #67: Parent weekly bilingual progress digest preferences, idempotent delivery log,
-- and parent self-serve school name for non-school-managed student profiles.

ALTER TABLE user_accounts
    ADD COLUMN IF NOT EXISTS weekly_digest_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS weekly_digest_channel TEXT NOT NULL DEFAULT 'email' CHECK (weekly_digest_channel IN ('email', 'whatsapp')),
    ADD COLUMN IF NOT EXISTS weekly_digest_locale TEXT NOT NULL DEFAULT 'en' CHECK (weekly_digest_locale IN ('en', 'id')),
    ADD COLUMN IF NOT EXISTS weekly_digest_day_of_week SMALLINT NOT NULL DEFAULT 0 CHECK (weekly_digest_day_of_week BETWEEN 0 AND 6),
    ADD COLUMN IF NOT EXISTS weekly_digest_hour_local SMALLINT NOT NULL DEFAULT 9 CHECK (weekly_digest_hour_local BETWEEN 0 AND 23);

ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS self_reported_school_name TEXT;

CREATE TABLE IF NOT EXISTS weekly_digest_deliveries (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id              UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
    week_key               TEXT NOT NULL,
    channel                TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
    locale                 TEXT NOT NULL CHECK (locale IN ('en', 'id')),
    status                 TEXT NOT NULL CHECK (status IN ('PENDING', 'SENT', 'SKIPPED_DEV_NOOP', 'SKIPPED_OPT_OUT', 'FAILED')),
    provider_name          TEXT,
    unsubscribe_token_hash TEXT NOT NULL,
    summary_json           JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message          TEXT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at                TIMESTAMPTZ,
    UNIQUE (parent_id, week_key)
);

CREATE INDEX IF NOT EXISTS idx_weekly_digest_unsub_hash
    ON weekly_digest_deliveries (unsubscribe_token_hash);

CREATE INDEX IF NOT EXISTS idx_weekly_digest_parent_week
    ON weekly_digest_deliveries (parent_id, week_key);

-- +goose Down
DROP INDEX IF EXISTS idx_weekly_digest_parent_week;
DROP INDEX IF EXISTS idx_weekly_digest_unsub_hash;
DROP TABLE IF EXISTS weekly_digest_deliveries;

ALTER TABLE student_profiles
    DROP COLUMN IF EXISTS self_reported_school_name;

ALTER TABLE user_accounts
    DROP COLUMN IF EXISTS weekly_digest_hour_local,
    DROP COLUMN IF EXISTS weekly_digest_day_of_week,
    DROP COLUMN IF EXISTS weekly_digest_locale,
    DROP COLUMN IF EXISTS weekly_digest_channel,
    DROP COLUMN IF EXISTS weekly_digest_enabled;
