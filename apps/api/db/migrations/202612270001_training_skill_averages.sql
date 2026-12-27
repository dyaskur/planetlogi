-- +goose Up
CREATE TABLE IF NOT EXISTS training_skill_averages (
    skill_code           TEXT PRIMARY KEY,
    avg_proficiency_pct  SMALLINT NOT NULL CHECK (avg_proficiency_pct BETWEEN 0 AND 100),
    qualifying_students  INTEGER NOT NULL CHECK (qualifying_students >= 50),
    computed_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- +goose Down
DROP TABLE IF EXISTS training_skill_averages;
