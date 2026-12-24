-- +goose Up
-- PR #45 review fixes: audit-log retention timestamps and durable privacy job
-- queue with leases for crash/restart recovery.

ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_audit_logs_retention_until
    ON audit_logs(retention_until) WHERE retention_until IS NOT NULL;

CREATE TABLE IF NOT EXISTS privacy_job_queue (
    job_id       UUID PRIMARY KEY REFERENCES privacy_jobs(id) ON DELETE CASCADE,
    job_type     TEXT NOT NULL CHECK (job_type IN ('EXPORT', 'ERASURE')),
    account_id   TEXT NOT NULL,
    attempts     INTEGER NOT NULL DEFAULT 0,
    available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lease_owner  TEXT,
    lease_until  TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_privacy_job_queue_claim
    ON privacy_job_queue(available_at, lease_until);

-- +goose Down
DROP TABLE IF EXISTS privacy_job_queue;
DROP INDEX IF EXISTS idx_audit_logs_retention_until;
ALTER TABLE audit_logs
    DROP COLUMN IF EXISTS retention_until,
    DROP COLUMN IF EXISTS anonymized_at;
