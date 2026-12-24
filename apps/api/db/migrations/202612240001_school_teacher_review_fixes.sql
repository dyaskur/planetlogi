-- +goose Up
-- Review hardening for school/teacher workflows (issues #19, #20):
-- legacy shared_state cutover evidence, student credential rotation metadata.

CREATE TABLE IF NOT EXISTS school_legacy_cutover (
    scope         TEXT NOT NULL,
    key           TEXT NOT NULL,
    source_sha256 TEXT NOT NULL,
    summary       JSONB NOT NULL DEFAULT '{}'::jsonb,
    completed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (scope, key)
);

ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS credential_version INTEGER NOT NULL DEFAULT 1 CHECK (credential_version >= 1),
    ADD COLUMN IF NOT EXISTS credential_rotated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS credential_rotated_by UUID REFERENCES user_accounts(id) ON DELETE SET NULL;

-- +goose Down
-- Forward-only: this migration records legacy snapshot provenance and credential
-- rotation metadata. Dropping those columns/tables would erase audit evidence.
-- Refuse rollback and recover via a forward corrective migration or verified backup.
DO $$
BEGIN
    RAISE EXCEPTION 'Migration 202612240001_school_teacher_review_fixes is forward-only; rollback is disabled to preserve legacy cutover and credential evidence. Run a forward corrective migration or restore a verified backup.';
END $$;
