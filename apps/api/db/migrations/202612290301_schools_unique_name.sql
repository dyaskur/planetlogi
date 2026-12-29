-- +goose Up
CREATE UNIQUE INDEX IF NOT EXISTS uq_schools_name_lower ON schools (LOWER(name));

-- +goose Down
DROP INDEX IF EXISTS uq_schools_name_lower;
