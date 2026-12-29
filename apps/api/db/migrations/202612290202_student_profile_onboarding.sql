-- +goose Up
ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS self_reported_school_name TEXT,
    ADD COLUMN IF NOT EXISTS profile_checked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

-- +goose Down
ALTER TABLE student_profiles
    DROP COLUMN IF EXISTS onboarding_completed_at,
    DROP COLUMN IF EXISTS profile_checked_at,
    DROP COLUMN IF EXISTS self_reported_school_name;
