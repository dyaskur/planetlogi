-- +goose Up
ALTER TABLE daily_orbit_prefs ADD COLUMN placement_tier TEXT
    CHECK (placement_tier IN ('ELEMENTARY', 'INTERMEDIATE', 'ADVANCED', 'MASTER'));

-- +goose Down
ALTER TABLE daily_orbit_prefs DROP COLUMN placement_tier;
