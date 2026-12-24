-- +goose Up
-- Additive continuity tables for pre-authority Brain Galaxy state that lived in
-- phase2_state (module = 'brain_galaxy_v1'). Legacy high scores were recorded
-- without a verifiable move transcript, so they are preserved separately and
-- clearly marked as unverified instead of entering the authority-owned
-- brain_galaxy_high_scores table.

CREATE TABLE brain_galaxy_legacy_high_scores (
    student_id  UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    game_id     TEXT NOT NULL,
    best_score  INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
    migrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, game_id)
);

CREATE TABLE brain_galaxy_legacy_backfills (
    student_id            UUID PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
    source_module         TEXT NOT NULL DEFAULT 'brain_galaxy_v1',
    migrated_daily_days   INTEGER NOT NULL DEFAULT 0,
    migrated_unlocks      INTEGER NOT NULL DEFAULT 0,
    migrated_high_scores  INTEGER NOT NULL DEFAULT 0,
    migrated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- +goose Down
DROP TABLE IF EXISTS brain_galaxy_legacy_backfills;
DROP TABLE IF EXISTS brain_galaxy_legacy_high_scores;
