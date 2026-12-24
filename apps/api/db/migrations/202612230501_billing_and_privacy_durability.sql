-- +goose Up
-- Durable subscription billing, webhook replay protection, and privacy job tracking
-- (Issues #24 and #25). HTTP mutation/privacy routes remain gated until separate
-- security and privacy/legal sign-off.

CREATE TABLE IF NOT EXISTS billing_subscriptions (
    account_id           TEXT PRIMARY KEY,
    plan_code            TEXT NOT NULL,
    status               TEXT NOT NULL CHECK (status IN ('FREE', 'ACTIVE', 'GRACE_PERIOD', 'CANCELLED', 'EXPIRED')),
    provider             TEXT NOT NULL DEFAULT '',
    auto_renew           BOOLEAN NOT NULL DEFAULT FALSE,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    current_period_start TIMESTAMPTZ NOT NULL,
    current_period_end   TIMESTAMPTZ NOT NULL,
    grace_until          TIMESTAMPTZ,
    cancelled_at         TIMESTAMPTZ,
    last_event_at        TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_checkout_transactions (
    checkout_id     TEXT PRIMARY KEY,
    account_id      TEXT NOT NULL,
    plan_code       TEXT NOT NULL,
    provider        TEXT NOT NULL CHECK (provider IN ('MIDTRANS', 'XENDIT', 'STRIPE')),
    payment_method  TEXT NOT NULL,
    currency        TEXT NOT NULL CHECK (currency IN ('IDR', 'USD')),
    amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
    amount_display  TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED')),
    sandbox_url     TEXT NOT NULL DEFAULT '',
    external_ref    TEXT,
    paid_at         TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ NOT NULL,
    anonymized_at   TIMESTAMPTZ,
    retention_until TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_checkout_account
    ON billing_checkout_transactions(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing_invoices (
    id              TEXT PRIMARY KEY,
    account_id      TEXT NOT NULL,
    checkout_id     TEXT REFERENCES billing_checkout_transactions(checkout_id) ON DELETE SET NULL,
    event_id        TEXT NOT NULL,
    plan_code       TEXT NOT NULL,
    provider        TEXT NOT NULL CHECK (provider IN ('MIDTRANS', 'XENDIT', 'STRIPE')),
    payment_method  TEXT NOT NULL,
    currency        TEXT NOT NULL CHECK (currency IN ('IDR', 'USD')),
    amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
    amount_display  TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('PAID', 'REFUNDED', 'VOID')),
    issued_at       TIMESTAMPTZ NOT NULL,
    anonymized_at   TIMESTAMPTZ,
    retention_until TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_account
    ON billing_invoices(account_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS billing_webhook_events (
    provider           TEXT NOT NULL CHECK (provider IN ('MIDTRANS', 'XENDIT', 'STRIPE')),
    event_id           TEXT NOT NULL,
    event_type         TEXT NOT NULL,
    checkout_id        TEXT,
    account_id         TEXT NOT NULL,
    payload_sha256     TEXT NOT NULL,
    signature_verified BOOLEAN NOT NULL DEFAULT TRUE,
    outcome            TEXT NOT NULL,
    received_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    anonymized_at      TIMESTAMPTZ,
    retention_until    TIMESTAMPTZ,
    PRIMARY KEY (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_billing_webhook_events_account
    ON billing_webhook_events(account_id, received_at DESC);

CREATE TABLE IF NOT EXISTS privacy_jobs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_type          TEXT NOT NULL CHECK (job_type IN ('EXPORT', 'ERASURE')),
    account_id_hash   TEXT NOT NULL,
    requested_by_role TEXT NOT NULL,
    status            TEXT NOT NULL CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
    retention_policy  JSONB NOT NULL DEFAULT '{}'::jsonb,
    store_proofs      JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary           JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message     TEXT,
    requested_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at        TIMESTAMPTZ,
    completed_at      TIMESTAMPTZ,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_privacy_jobs_account_hash
    ON privacy_jobs(account_id_hash, requested_at DESC);

-- +goose Down
DROP TABLE IF EXISTS privacy_jobs;
DROP TABLE IF EXISTS billing_webhook_events;
DROP TABLE IF EXISTS billing_invoices;
DROP TABLE IF EXISTS billing_checkout_transactions;
DROP TABLE IF EXISTS billing_subscriptions;
