-- +goose Up
CREATE TABLE practice_mistakes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    source text NOT NULL,
    instance text NOT NULL,
    template_code text NOT NULL,
    generator_version integer NOT NULL,
    seed bigint NOT NULL,
    grade smallint NOT NULL,
    topic text NOT NULL,
    skill_code text NOT NULL,
    wrong_count integer NOT NULL DEFAULT 1,
    last_attempt_at timestamptz NOT NULL DEFAULT now(),
    revision integer NOT NULL DEFAULT 0,
    streak smallint NOT NULL DEFAULT 0 CHECK (streak BETWEEN 0 AND 2),
    status text GENERATED ALWAYS AS (CASE WHEN streak = 2 THEN 'mastered' ELSE 'open' END) STORED,
    UNIQUE (student_id, source, instance)
);
CREATE INDEX practice_mistakes_list ON practice_mistakes(student_id, status, last_attempt_at DESC, id);

-- +goose Down
DROP TABLE practice_mistakes;
