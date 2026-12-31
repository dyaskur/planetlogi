package auth

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgconn"
)

// PrivacyNoticeVersion names the privacy notice that the web app shows at /{locale}/privacy.
// Change it together with apps/web/src/config/privacyNotice.ts whenever the meaning of the
// notice changes: every parent is then asked to read and accept the new one.
const PrivacyNoticeVersion = "2026-12-31"

// ErrPrivacyNoticeOutdated means that the parent agreed to a notice that is no longer in use.
var ErrPrivacyNoticeOutdated = errors.New("privacy notice has changed; please read it again")

// privacyConsentRequiredSQL is true for a parent who has not accepted the current notice.
const privacyConsentRequiredSQL = `(role = 'PARENT' AND NOT EXISTS (
	SELECT 1 FROM parental_consents pc
	WHERE pc.parent_account_id = user_accounts.id AND pc.notice_version = '` + PrivacyNoticeVersion + `'))`

// CheckParentalConsent verifies that a parent agreed, and to the notice that is in use now.
func CheckParentalConsent(accepted bool, noticeVersion string) error {
	if !accepted {
		return fmt.Errorf("%w: parental consent is required", ErrInvalidInput)
	}
	if noticeVersion != PrivacyNoticeVersion {
		return ErrPrivacyNoticeOutdated
	}
	return nil
}

// ConsentExecer is a pool or a transaction.
type ConsentExecer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// InsertParentalConsent records consent to the current notice. Pass the transaction that
// creates the account or child, so that neither exists without the other. childID may be empty.
func InsertParentalConsent(ctx context.Context, db ConsentExecer, parentID, childID, locale string) error {
	if locale != "id" {
		locale = "en"
	}
	if _, err := db.Exec(ctx, `
		INSERT INTO parental_consents (parent_account_id, student_id, notice_version, locale)
		VALUES ($1::uuid, NULLIF($2, '')::uuid, $3, $4)
	`, parentID, childID, PrivacyNoticeVersion, locale); err != nil {
		return fmt.Errorf("record parental consent: %w", err)
	}
	return nil
}

// ConsentStore is an optional extension of Store for parents who registered before the notice.
type ConsentStore interface {
	RecordParentalConsent(ctx context.Context, parentID, locale string) error
}

func (s *PGStore) RecordParentalConsent(ctx context.Context, parentID, locale string) error {
	if s.pool == nil {
		return ErrAccountStoreUnavailable
	}
	return InsertParentalConsent(ctx, s.pool, parentID, "", locale)
}

// AcceptPrivacyNotice records that a signed-in parent agreed to the current notice.
// A second click or a second tab adds nothing.
func (s *Service) AcceptPrivacyNotice(ctx context.Context, p Principal, noticeVersion, locale string) error {
	if p.Role != RoleParent {
		return ErrForbidden
	}
	if p.SessionLocked {
		return ErrSessionLocked
	}
	if err := CheckParentalConsent(true, noticeVersion); err != nil {
		return err
	}
	if !p.PrivacyConsentRequired {
		return nil
	}
	store, ok := s.store.(ConsentStore)
	if !ok {
		return ErrAccountStoreUnavailable
	}
	return store.RecordParentalConsent(ctx, p.ID, locale)
}
