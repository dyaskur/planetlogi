-- +goose Up
-- Who agreed to which version of the privacy notice, and when. Accounts made before
-- this table have no row, so those parents are asked once when they sign in.
CREATE TABLE parental_consents (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_account_id UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
    -- The child added with this consent. NULL when it was given for the account as a whole.
    student_id        UUID REFERENCES student_profiles(id) ON DELETE SET NULL,
    -- Kept apart from student_id, which becomes NULL when the child is deleted.
    scope             TEXT NOT NULL CHECK (scope IN ('ACCOUNT', 'CHILD')),
    notice_version    TEXT NOT NULL,
    locale            TEXT NOT NULL CHECK (locale IN ('en', 'id')),
    accepted_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX parental_consents_parent ON parental_consents(parent_account_id, notice_version);
CREATE UNIQUE INDEX parental_consents_account_once ON parental_consents(parent_account_id, notice_version) WHERE scope = 'ACCOUNT';
CREATE INDEX parental_consents_student ON parental_consents(student_id) WHERE student_id IS NOT NULL;
-- The sign-in page lists the Star Points of the last day.
CREATE INDEX idx_currency_tx_sp_recent ON currency_transactions(created_at DESC) WHERE currency = 'SP' AND delta > 0;

-- +goose Down
DROP INDEX idx_currency_tx_sp_recent;
DROP TABLE parental_consents;
