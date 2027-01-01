package auth

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound                 = errors.New("account not found")
	ErrInvalidCredentials       = errors.New("invalid login credentials")
	ErrForbidden                = errors.New("forbidden role")
	ErrOTPInvalid               = errors.New("invalid or expired otp")
	ErrOTPRateLimited           = errors.New("too many otp attempts")
	ErrLoginRateLimited         = errors.New("too many login attempts")
	ErrOTPDeliveryUnavailable   = errors.New("otp delivery provider not configured")
	ErrEmailAlreadyExists       = errors.New("email is already registered")
	ErrLoginIDAlreadyExists     = errors.New("student login id is already taken")
	ErrInvalidInput             = errors.New("invalid input")
	ErrRegisterRateLimited      = errors.New("too many registration attempts")
	ErrPasswordResetRateLimited = errors.New("too many password reset attempts")
	ErrPasswordResetInvalid     = errors.New("invalid or expired password reset code")
	ErrAccountStoreUnavailable  = errors.New("account persistence unavailable")
	ErrSessionIssueFailed       = errors.New("account created but session issuance failed")
	ErrParentReauthRequired     = errors.New("parent reauthentication required")
	ErrSessionLocked            = errors.New("parent session locked")
)

type Store interface {
	FindByIdentifier(ctx context.Context, identifier string) (*CredentialRecord, error)
	FindByIDAndRole(ctx context.Context, id string, role Role) (*Principal, error)
	RecentStarPointsFeed(ctx context.Context, limit int) ([]LiveFeedItem, error)
}

// CreateChildStoreParams holds already-validated, password-hashed fields for creating a student row.
type CreateChildStoreParams struct {
	FirstName         string
	MaskedDisplayName string
	LoginID           string
	PasswordHash      string
	Grade             int
	PreferredLocale   string
	Timezone          string
	AvatarItemID      string
	NextPromotionDate time.Time
}

// RegisterParentStoreParams holds already-validated, password-hashed fields for creating a parent account.
type RegisterParentStoreParams struct {
	Email           string
	PasswordHash    string
	DisplayName     string
	PreferredLocale string
	Timezone        string
	FirstChild      *CreateChildStoreParams
}

// AccountStore is an optional extension of Store for self-registration and password reset writes.
type AccountStore interface {
	RegisterParent(ctx context.Context, params RegisterParentStoreParams) (*RegisterParentResult, error)
	UpdateUserPassword(ctx context.Context, userID string, passwordHash string) error
}

// PasswordLookupStore is an optional extension of Store used for server-verified
// parent reauthentication (unlocking a locked session or authorizing sensitive writes).
type PasswordLookupStore interface {
	FindPasswordHashByID(ctx context.Context, id string, role Role) (string, error)
}

type PGStore struct {
	pool *pgxpool.Pool
}

func NewPGStore(pool *pgxpool.Pool) *PGStore {
	return &PGStore{pool: pool}
}

func (s *PGStore) FindByIdentifier(ctx context.Context, identifier string) (*CredentialRecord, error) {
	if s.pool == nil {
		return nil, ErrNotFound
	}
	idClean := strings.TrimSpace(identifier)
	if idClean == "" {
		return nil, ErrNotFound
	}

	if strings.Contains(idClean, "@") {
		rec, err := s.findUserAccountByEmail(ctx, idClean)
		if err == nil {
			return rec, nil
		}
		if !errors.Is(err, ErrNotFound) {
			return nil, err
		}
	}

	rec, err := s.findStudentByLoginID(ctx, idClean)
	if err == nil {
		return rec, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return nil, err
	}

	rec, err = s.findUserAccountByPhone(ctx, idClean)
	if err == nil {
		return rec, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return nil, err
	}

	return s.findUserAccountByEmail(ctx, idClean)
}

func extractMathCurricula(raw []byte) []string {
	if len(raw) == 0 {
		return nil
	}
	var bySubject map[string][]string
	if err := json.Unmarshal(raw, &bySubject); err != nil {
		return nil
	}
	mathList := bySubject["math"]
	if len(mathList) == 0 {
		return nil
	}
	out := make([]string, len(mathList))
	copy(out, mathList)
	return out
}

// studentHasActivitySQL tells a new student from one who has used the site before,
// also when the practice gave no Star Points.
const studentHasActivitySQL = `(
		           COALESCE(w.total_sp, 0) > 0 OR COALESCE(w.pilot_xp, 0) > 0 OR COALESCE(w.total_star_scrolls, 0) > 0
		           OR COALESCE(st.longest_streak, 0) > 0
		           OR EXISTS (SELECT 1 FROM training_skill_stats ts WHERE ts.student_id = sp.id AND ts.recent_window_count > 0)
		       )`

func (s *PGStore) findStudentByLoginID(ctx context.Context, loginID string) (*CredentialRecord, error) {
	var rec CredentialRecord
	var dailyRaw []byte
	err := s.pool.QueryRow(ctx, `
		SELECT sp.id::text, sp.password_hash, sp.first_name, sp.grade, sp.preferred_locale,
		       COALESCE(sp.preferred_theme, 'twilight'), sp.timezone,
		       sp.avatar_item_id, COALESCE(w.total_sp, 0), COALESCE(w.astro_coins, 0), COALESCE(w.pilot_level, 1),
		       COALESCE(st.current_streak, 0),
		       `+studentHasActivitySQL+`,
		       COALESCE(NULLIF(sc.name, ''), sp.self_reported_school_name, ''),
		       (sp.school_id IS NOT NULL OR sp.classroom_id IS NOT NULL),
		       sp.active_daily_curricula_by_subject,
		       sp.profile_checked_at,
		       CASE WHEN sp.profile_check_later_until > NOW() THEN sp.profile_check_later_until END,
		       sp.onboarding_completed_at
		FROM student_profiles sp
		LEFT JOIN schools sc ON sc.id = sp.school_id
		LEFT JOIN student_wallets w ON w.student_id = sp.id
		LEFT JOIN subjects sub ON sub.code = 'math'
		LEFT JOIN student_streaks st ON st.student_id = sp.id AND st.subject_id = sub.id
		WHERE lower(sp.login_id) = lower($1)
		LIMIT 1
	`, loginID).Scan(
		&rec.Principal.ID,
		&rec.PasswordHash,
		&rec.Principal.DisplayName,
		&rec.Principal.Grade,
		&rec.Principal.PreferredLocale,
		&rec.Principal.PreferredTheme,
		&rec.Principal.Timezone,
		&rec.Principal.AvatarItemID,
		&rec.Principal.TotalSP,
		&rec.Principal.AstroCoins,
		&rec.Principal.PilotLevel,
		&rec.Principal.CurrentStreak,
		&rec.Principal.HasActivity,
		&rec.Principal.SchoolName,
		&rec.Principal.SchoolManaged,
		&dailyRaw,
		&rec.Principal.ProfileCheckedAt,
		&rec.Principal.ProfileCheckLaterUntil,
		&rec.Principal.OnboardingCompletedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	rec.Principal.ActiveCurricula = extractMathCurricula(dailyRaw)
	rec.Principal.Role = RoleStudent
	return &rec, nil
}

func (s *PGStore) findUserAccountByEmail(ctx context.Context, email string) (*CredentialRecord, error) {
	var rec CredentialRecord
	var roleStr string
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, role, display_name, password_hash, otp_enabled, preferred_locale,
		       COALESCE(preferred_theme, 'twilight'), timezone,
		       `+privacyConsentRequiredSQL+`
		FROM user_accounts
		WHERE lower(email) = lower($1)
		LIMIT 1
	`, email).Scan(
		&rec.Principal.ID,
		&roleStr,
		&rec.Principal.DisplayName,
		&rec.PasswordHash,
		&rec.Principal.OTPEnabled,
		&rec.Principal.PreferredLocale,
		&rec.Principal.PreferredTheme,
		&rec.Principal.Timezone,
		&rec.Principal.PrivacyConsentRequired,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	rec.Principal.Role = Role(roleStr)
	return &rec, nil
}

func (s *PGStore) findUserAccountByPhone(ctx context.Context, phone string) (*CredentialRecord, error) {
	var rec CredentialRecord
	var roleStr string
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, role, display_name, password_hash, otp_enabled, preferred_locale,
		       COALESCE(preferred_theme, 'twilight'), timezone,
		       `+privacyConsentRequiredSQL+`
		FROM user_accounts
		WHERE phone = $1
		LIMIT 1
	`, phone).Scan(
		&rec.Principal.ID,
		&roleStr,
		&rec.Principal.DisplayName,
		&rec.PasswordHash,
		&rec.Principal.OTPEnabled,
		&rec.Principal.PreferredLocale,
		&rec.Principal.PreferredTheme,
		&rec.Principal.Timezone,
		&rec.Principal.PrivacyConsentRequired,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	rec.Principal.Role = Role(roleStr)
	return &rec, nil
}

func (s *PGStore) FindByIDAndRole(ctx context.Context, id string, role Role) (*Principal, error) {
	if s.pool == nil {
		return nil, ErrNotFound
	}
	if _, err := uuid.Parse(id); err != nil {
		return nil, ErrNotFound
	}
	if role == RoleStudent {
		var p Principal
		var dailyRaw []byte
		err := s.pool.QueryRow(ctx, `
			SELECT sp.id::text, sp.first_name, sp.grade, sp.preferred_locale,
			       COALESCE(sp.preferred_theme, 'twilight'), sp.timezone,
			       sp.avatar_item_id, COALESCE(w.total_sp, 0), COALESCE(w.astro_coins, 0), COALESCE(w.pilot_level, 1),
			       COALESCE(st.current_streak, 0),
			       `+studentHasActivitySQL+`,
			       COALESCE(NULLIF(sc.name, ''), sp.self_reported_school_name, ''),
			       (sp.school_id IS NOT NULL OR sp.classroom_id IS NOT NULL),
			       sp.active_daily_curricula_by_subject,
			       sp.profile_checked_at,
		       CASE WHEN sp.profile_check_later_until > NOW() THEN sp.profile_check_later_until END,
			       sp.onboarding_completed_at
			FROM student_profiles sp
			LEFT JOIN schools sc ON sc.id = sp.school_id
			LEFT JOIN student_wallets w ON w.student_id = sp.id
			LEFT JOIN subjects sub ON sub.code = 'math'
			LEFT JOIN student_streaks st ON st.student_id = sp.id AND st.subject_id = sub.id
			WHERE sp.id = $1::uuid
		`, id).Scan(
			&p.ID, &p.DisplayName, &p.Grade, &p.PreferredLocale, &p.PreferredTheme, &p.Timezone,
			&p.AvatarItemID, &p.TotalSP, &p.AstroCoins, &p.PilotLevel, &p.CurrentStreak, &p.HasActivity,
			&p.SchoolName, &p.SchoolManaged, &dailyRaw, &p.ProfileCheckedAt, &p.ProfileCheckLaterUntil, &p.OnboardingCompletedAt,
		)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		p.ActiveCurricula = extractMathCurricula(dailyRaw)
		p.Role = RoleStudent
		return &p, nil
	}

	var p Principal
	var roleStr string
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, role, display_name, otp_enabled, preferred_locale,
		       COALESCE(preferred_theme, 'twilight'), timezone,
		       `+privacyConsentRequiredSQL+`
		FROM user_accounts
		WHERE id = $1::uuid
	`, id).Scan(&p.ID, &roleStr, &p.DisplayName, &p.OTPEnabled, &p.PreferredLocale, &p.PreferredTheme, &p.Timezone, &p.PrivacyConsentRequired)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	p.Role = Role(roleStr)
	return &p, nil
}

// feedSource turns the ledger's source into a code that the page translates.
func feedSource(sourceType string) string {
	switch strings.ToUpper(strings.TrimSpace(sourceType)) {
	case "DAILY_ORBIT", "DAILY_ORBIT_BONUS":
		return "DAILY_ORBIT"
	case "STAR_DUEL_WIN", "STAR_DUEL_DRAW", "STAR_DUEL_LOSS", "STAR_DUELS":
		return "STAR_DUELS"
	case "SUNDAY_METEOR":
		return "SUNDAY_METEOR"
	case "SUPER_SIGHT", "SUPER_WARP":
		return "SUPER_NOVA"
	default:
		return "PRACTICE"
	}
}

// RecentStarPointsFeed lists the latest Star Points of the last 24 hours, one line per student.
func (s *PGStore) RecentStarPointsFeed(ctx context.Context, limit int) ([]LiveFeedItem, error) {
	if limit <= 0 || limit > 25 {
		limit = 10
	}
	items := make([]LiveFeedItem, 0, limit)
	if s.pool == nil {
		return items, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT latest.id::text, sp.masked_display_name, sp.grade, sp.avatar_item_id,
		       latest.delta, latest.source_type, latest.created_at
		FROM (
			SELECT DISTINCT ON (student_id) id, student_id, delta, source_type, created_at
			FROM currency_transactions
			WHERE currency = 'SP' AND delta > 0 AND created_at > NOW() - INTERVAL '24 hours'
			ORDER BY student_id, created_at DESC, id
		) latest
		JOIN student_profiles sp ON sp.id = latest.student_id
		ORDER BY latest.created_at DESC, latest.id
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var item LiveFeedItem
		var rawSource string
		if err := rows.Scan(&item.ID, &item.MaskedName, &item.Grade, &item.AvatarID, &item.Points, &rawSource, &item.SubmittedAt); err != nil {
			return nil, err
		}
		item.Source = feedSource(rawSource)
		items = append(items, item)
	}
	return items, rows.Err()
}

func generateCrewCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(900000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%09d", 100000000+n.Int64()), nil
}

func pgUniqueConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return strings.ToLower(pgErr.ConstraintName)
	}
	return ""
}

func (s *PGStore) RegisterParent(ctx context.Context, params RegisterParentStoreParams) (*RegisterParentResult, error) {
	if s.pool == nil {
		return nil, ErrAccountStoreUnavailable
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var parentID string
	err = tx.QueryRow(ctx, `
		INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
		VALUES ('PARENT', $1, $2, $3, FALSE, $4, $5)
		RETURNING id::text
	`, params.Email, params.DisplayName, params.PasswordHash, params.PreferredLocale, params.Timezone).Scan(&parentID)
	if err != nil {
		if c := pgUniqueConstraint(err); c != "" {
			return nil, ErrEmailAlreadyExists
		}
		return nil, err
	}

	result := &RegisterParentResult{
		Parent: Principal{
			ID:              parentID,
			Role:            RoleParent,
			DisplayName:     params.DisplayName,
			PreferredLocale: params.PreferredLocale,
			Timezone:        params.Timezone,
			OTPEnabled:      false,
		},
	}

	if params.FirstChild != nil {
		ch := params.FirstChild
		avatar := ch.AvatarItemID
		if avatar == "" {
			avatar = "astro_fox"
		}
		var studentID string
		var insertErr error
		for attempt := 0; attempt < 5; attempt++ {
			crewCode, cerr := generateCrewCode()
			if cerr != nil {
				return nil, cerr
			}
			sp, spErr := tx.Begin(ctx)
			if spErr != nil {
				return nil, spErr
			}
			insertErr = sp.QueryRow(ctx, `
				INSERT INTO student_profiles (
					parent_account_id, login_id, password_hash, first_name, masked_display_name,
					grade, preferred_locale, timezone, avatar_item_id, crew_code, next_promotion_date
				)
				VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
				RETURNING id::text
			`, parentID, ch.LoginID, ch.PasswordHash, ch.FirstName, ch.MaskedDisplayName,
				ch.Grade, ch.PreferredLocale, ch.Timezone, avatar, crewCode, ch.NextPromotionDate).Scan(&studentID)
			if insertErr == nil {
				if cerr := sp.Commit(ctx); cerr != nil {
					return nil, cerr
				}
				break
			}
			_ = sp.Rollback(ctx)
			constraint := pgUniqueConstraint(insertErr)
			if strings.Contains(constraint, "login_id") {
				return nil, ErrLoginIDAlreadyExists
			}
			if strings.Contains(constraint, "crew_code") {
				continue
			}
			return nil, insertErr
		}
		if insertErr != nil {
			return nil, insertErr
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO student_wallets (student_id, total_sp, astro_coins, pilot_xp, pilot_level, total_star_scrolls)
			VALUES ($1::uuid, 0, 0, 0, 1, 0)
			ON CONFLICT (student_id) DO NOTHING
		`, studentID); err != nil {
			return nil, fmt.Errorf("init student wallet: %w", err)
		}

		streakTag, err := tx.Exec(ctx, `
			INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage)
			SELECT $1::uuid, id, 0, 0, 1, 1 FROM subjects WHERE code = 'math'
			ON CONFLICT (student_id, subject_id) DO NOTHING
		`, studentID)
		if err != nil {
			return nil, fmt.Errorf("init student streak: %w", err)
		}
		if streakTag.RowsAffected() == 0 {
			return nil, fmt.Errorf("init student streak: math subject not found")
		}

		result.Child = &Principal{
			ID:              studentID,
			Role:            RoleStudent,
			DisplayName:     ch.FirstName,
			Grade:           ch.Grade,
			PreferredLocale: ch.PreferredLocale,
			Timezone:        ch.Timezone,
			AvatarItemID:    avatar,
			PilotLevel:      1,
		}
	}

	childID := ""
	if result.Child != nil {
		childID = result.Child.ID
	}
	if err := InsertParentalConsent(ctx, tx, parentID, childID, params.PreferredLocale); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

func (s *PGStore) UpdateUserPassword(ctx context.Context, userID string, passwordHash string) error {
	if s.pool == nil {
		return ErrAccountStoreUnavailable
	}
	tag, err := s.pool.Exec(ctx, `
		UPDATE user_accounts
		SET password_hash = $2, updated_at = NOW()
		WHERE id = $1::uuid
	`, userID, passwordHash)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PGStore) FindPasswordHashByID(ctx context.Context, id string, role Role) (string, error) {
	if s.pool == nil {
		return "", ErrNotFound
	}
	if role == RoleStudent {
		return "", ErrForbidden
	}
	var passwordHash string
	err := s.pool.QueryRow(ctx, `
		SELECT password_hash
		FROM user_accounts
		WHERE id = $1::uuid AND role = $2
	`, id, string(role)).Scan(&passwordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return passwordHash, nil
}
