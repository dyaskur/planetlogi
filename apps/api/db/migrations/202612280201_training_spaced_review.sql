-- +goose Up
CREATE TABLE IF NOT EXISTS training_review_schedules (
    student_id           UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    skill_code           TEXT NOT NULL,
    next_review_date     DATE NOT NULL,
    interval_days        SMALLINT NOT NULL DEFAULT 1 CHECK (interval_days BETWEEN 1 AND 14),
    success_streak       SMALLINT NOT NULL DEFAULT 0 CHECK (success_streak >= 0),
    last_reviewed_date   DATE,
    last_outcome_correct BOOLEAN,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, skill_code)
);

CREATE INDEX IF NOT EXISTS idx_training_review_schedules_due
    ON training_review_schedules (student_id, next_review_date, skill_code);

CREATE TABLE IF NOT EXISTS training_review_receipts (
    student_id     UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    application_id TEXT NOT NULL,
    skill_code     TEXT NOT NULL DEFAULT '',
    applied_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, application_id)
);

-- +goose Down
DROP TABLE IF EXISTS training_review_receipts;
DROP TABLE IF EXISTS training_review_schedules;
