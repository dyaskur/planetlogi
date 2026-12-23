-- +goose Up
-- Durable relational storage for Admin CMS questions, editorial reviews,
-- student/editorial feedback tickets, and append-only audit logs (Issue #21).

CREATE SEQUENCE IF NOT EXISTS cms_question_id_seq START WITH 100;
CREATE SEQUENCE IF NOT EXISTS cms_feedback_id_seq START WITH 100;

CREATE TABLE IF NOT EXISTS cms_questions (
    id               TEXT PRIMARY KEY,
    code             TEXT NOT NULL UNIQUE,
    grade            SMALLINT NOT NULL CHECK (grade BETWEEN 1 AND 6),
    skill_code       TEXT NOT NULL DEFAULT '',
    difficulty       SMALLINT NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
    status           TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'REVIEW', 'PUBLISHED')),
    stem_en          TEXT NOT NULL DEFAULT '',
    stem_id          TEXT NOT NULL DEFAULT '',
    hint_en          TEXT NOT NULL DEFAULT '',
    hint_id          TEXT NOT NULL DEFAULT '',
    correct_answer   TEXT NOT NULL DEFAULT '',
    solution_step_en TEXT NOT NULL DEFAULT '',
    solution_step_id TEXT NOT NULL DEFAULT '',
    author_id        TEXT NOT NULL DEFAULT '',
    author_role      TEXT NOT NULL DEFAULT '',
    content_hash     TEXT NOT NULL DEFAULT '',
    review_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    published_by     TEXT NOT NULL DEFAULT '',
    published_at     TIMESTAMPTZ,
    sort_seq         BIGSERIAL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cms_questions_status_grade
    ON cms_questions (status, grade, updated_at DESC);

CREATE TABLE IF NOT EXISTS cms_feedback_tickets (
    id              TEXT PRIMARY KEY,
    question_code   TEXT NOT NULL,
    locale          TEXT NOT NULL CHECK (locale IN ('en', 'id')),
    message         TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED')),
    resolution_note TEXT NOT NULL DEFAULT '',
    updated_by      TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cms_feedback_status_created
    ON cms_feedback_tickets (status, created_at DESC);

CREATE TABLE IF NOT EXISTS cms_audit_logs (
    seq          BIGSERIAL PRIMARY KEY,
    id           TEXT NOT NULL UNIQUE,
    actor_id     TEXT NOT NULL,
    actor_role   TEXT NOT NULL DEFAULT '',
    action       TEXT NOT NULL,
    target_type  TEXT NOT NULL,
    target_id    TEXT NOT NULL,
    summary      TEXT NOT NULL,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    recorded_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cms_audit_logs_target
    ON cms_audit_logs (target_type, target_id, seq DESC);

-- +goose Down
DROP TABLE IF EXISTS cms_audit_logs;
DROP TABLE IF EXISTS cms_feedback_tickets;
DROP TABLE IF EXISTS cms_questions;
DROP SEQUENCE IF EXISTS cms_feedback_id_seq;
DROP SEQUENCE IF EXISTS cms_question_id_seq;
