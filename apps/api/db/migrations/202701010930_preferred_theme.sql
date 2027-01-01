-- +goose Up
ALTER TABLE user_accounts
    ADD COLUMN IF NOT EXISTS preferred_theme TEXT NOT NULL DEFAULT 'twilight'
    CHECK (preferred_theme IN ('twilight', 'berry', 'aurora', 'deep-space', 'cloud-sky', 'cotton-candy'));

ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS preferred_theme TEXT NOT NULL DEFAULT 'twilight'
    CHECK (preferred_theme IN ('twilight', 'berry', 'aurora', 'deep-space', 'cloud-sky', 'cotton-candy'));

-- +goose Down
ALTER TABLE student_profiles
    DROP COLUMN IF EXISTS preferred_theme;

ALTER TABLE user_accounts
    DROP COLUMN IF EXISTS preferred_theme;
