-- +goose Up
CREATE TABLE IF NOT EXISTS training_speed_drills (
    id                 TEXT PRIMARY KEY,
    student_id         UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    grade              SMALLINT NOT NULL CHECK (grade BETWEEN 1 AND 6),
    curriculum         TEXT NOT NULL DEFAULT 'ALL',
    difficulty_filter  TEXT NOT NULL DEFAULT 'all',
    skill_code         TEXT NOT NULL DEFAULT '',
    duration_sec       INTEGER NOT NULL CHECK (duration_sec IN (120, 300)),
    status             TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED')),
    questions_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
    answers_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    bookmarks_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paused_at          TIMESTAMPTZ,
    pause_count        INTEGER NOT NULL DEFAULT 0,
    elapsed_paused_sec INTEGER NOT NULL DEFAULT 0,
    deadline_at        TIMESTAMPTZ NOT NULL,
    submitted_at       TIMESTAMPTZ,
    total_answered     INTEGER NOT NULL DEFAULT 0,
    correct_count      INTEGER NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_training_speed_drills_student_created
    ON training_speed_drills (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_weekly_goals (
    student_id       UUID PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
    goal_type        TEXT NOT NULL DEFAULT 'QUESTIONS' CHECK (goal_type IN ('QUESTIONS', 'ACTIVE_DAYS')),
    target_value     INTEGER NOT NULL DEFAULT 30 CHECK (target_value BETWEEN 1 AND 500),
    updated_by_role  TEXT NOT NULL DEFAULT 'SYSTEM',
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_weekly_progress (
    student_id            UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    local_date            DATE NOT NULL,
    questions_solved      INTEGER NOT NULL DEFAULT 0 CHECK (questions_solved >= 0),
    daily_orbit_questions INTEGER NOT NULL DEFAULT 0 CHECK (daily_orbit_questions >= 0),
    training_questions    INTEGER NOT NULL DEFAULT 0 CHECK (training_questions >= 0),
    speed_drill_questions INTEGER NOT NULL DEFAULT 0 CHECK (speed_drill_questions >= 0),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, local_date)
);

-- +goose Down
DROP TABLE IF EXISTS student_weekly_progress;
DROP TABLE IF EXISTS student_weekly_goals;
DROP TABLE IF EXISTS training_speed_drills;
