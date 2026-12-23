-- +goose Up
-- Authoritative Brain Galaxy timing, session ownership, daily unlock economy,
-- and server-verified high score tables (Issue #18).

CREATE TABLE brain_galaxy_daily_trackers (
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    local_date DATE NOT NULL,
    used_ms    BIGINT NOT NULL DEFAULT 0 CHECK (used_ms >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, local_date)
);

CREATE TABLE brain_galaxy_daily_unlocks (
    student_id  UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    local_date  DATE NOT NULL,
    game_id     TEXT NOT NULL,
    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, local_date, game_id)
);

CREATE TABLE brain_galaxy_game_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id        UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    game_id           TEXT NOT NULL,
    local_date        DATE NOT NULL,
    timezone          TEXT NOT NULL,
    seed              BIGINT NOT NULL,
    status            TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CLOSED')),
    close_reason      TEXT NOT NULL DEFAULT '',
    window_end_at     TIMESTAMPTZ NOT NULL,
    started_at        TIMESTAMPTZ NOT NULL,
    last_seen_at      TIMESTAMPTZ NOT NULL,
    last_accounted_at TIMESTAMPTZ NOT NULL,
    accounted_ms      BIGINT NOT NULL DEFAULT 0 CHECK (accounted_ms >= 0),
    closed_at         TIMESTAMPTZ,
    verified_score    INTEGER NOT NULL DEFAULT 0 CHECK (verified_score >= 0),
    score_finalized   BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bg_game_sessions_student_status ON brain_galaxy_game_sessions (student_id, status);
CREATE INDEX idx_bg_game_sessions_student_date ON brain_galaxy_game_sessions (student_id, local_date);

CREATE TABLE brain_galaxy_high_scores (
    student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    game_id    TEXT NOT NULL,
    best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, game_id)
);

-- +goose Down
DROP TABLE IF EXISTS brain_galaxy_high_scores;
DROP TABLE IF EXISTS brain_galaxy_game_sessions;
DROP TABLE IF EXISTS brain_galaxy_daily_unlocks;
DROP TABLE IF EXISTS brain_galaxy_daily_trackers;
