-- +goose Up
-- Issues #19 & #20: School-scoped RBAC, teacher-classroom binding,
-- calendar-based idempotent per-school rollover, durable bulk assignment
-- delivery tracking, and alumni tracking for Grades 1-6 promotion.

ALTER TABLE schools
    ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta';

ALTER TABLE student_profiles
    ADD COLUMN IF NOT EXISTS is_alumni BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS graduated_academic_year SMALLINT;

CREATE TABLE IF NOT EXISTS school_memberships (
    school_id  UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('SCHOOL_ADMIN', 'TEACHER')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (school_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_school_memberships_user
    ON school_memberships(user_id);

CREATE TABLE IF NOT EXISTS school_academic_rollovers (
    school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    academic_year    SMALLINT NOT NULL,
    rollover_date    DATE NOT NULL,
    executed_by_id   UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    executed_by_role TEXT NOT NULL,
    classes_updated  INTEGER NOT NULL DEFAULT 0,
    promoted_count   INTEGER NOT NULL DEFAULT 0,
    alumni_count     INTEGER NOT NULL DEFAULT 0,
    executed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (school_id, academic_year)
);

CREATE TABLE IF NOT EXISTS classroom_bulk_assignments (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id        UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    classroom_id     UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
    assigned_by_id   UUID NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
    assigned_by_name TEXT NOT NULL,
    title            TEXT NOT NULL,
    skill_codes      TEXT[] NOT NULL,
    template_codes   TEXT[] NOT NULL,
    question_count   SMALLINT NOT NULL CHECK (question_count BETWEEN 1 AND 20),
    due_date         DATE NOT NULL,
    academic_year    SMALLINT NOT NULL,
    assigned_count   INTEGER NOT NULL DEFAULT 0,
    request_id       TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_classroom_bulk_assignments_class
    ON classroom_bulk_assignments(classroom_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_classroom_bulk_assignments_req
    ON classroom_bulk_assignments(classroom_id, request_id)
    WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS classroom_bulk_assignment_deliveries (
    bulk_assignment_id    UUID NOT NULL REFERENCES classroom_bulk_assignments(id) ON DELETE CASCADE,
    student_id            UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
    student_assignment_id TEXT NOT NULL,
    delivered_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bulk_assignment_id, student_id)
);

-- +goose Down
-- Forward-only: this migration mutates promoted grades, alumni state,
-- daily_orbit_prefs.grade, next_promotion_date, and delivered phase2_state
-- assignment documents. Dropping its tracking tables/columns would leave that
-- state without rollover/assignment evidence, so rollback fails closed.
-- Recover via a forward corrective migration or restore a verified backup
-- (see docs/08-technical-architecture-and-database.md §3.5).
DO $$
BEGIN
    RAISE EXCEPTION 'Migration 202612230201_school_teacher_workflows is forward-only; rollback is disabled to preserve school rosters, rollover receipts, and delivered assignment evidence. Run a forward corrective migration or restore a verified backup.';
END $$;
