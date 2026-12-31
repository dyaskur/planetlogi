package profile

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/reports"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

var (
	ErrOTPRequired     = errors.New("parent OTP verification is required to update protected settings")
	ErrNoLinkedChild   = errors.New("no linked child found for this parent")
	ErrProfileNotFound = errors.New("student profile not found")
	ErrInvalidInput    = errors.New("invalid settings")
	ErrParentOnly      = errors.New("parent access required to change family settings")
	ErrLoginIDConflict = errors.New("student login id is already taken")
)

var childLoginIDPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$`)

type ParentProfile struct {
	Name        string `json:"name"`
	MaskedEmail string `json:"maskedEmail"`
	MaskedPhone string `json:"maskedPhone"`
}

type ChildProfile struct {
	StudentID              string     `json:"studentId"`
	LoginID                string     `json:"loginId,omitempty"`
	FirstName              string     `json:"firstName"`
	Grade                  int        `json:"grade"`
	SchoolID               string     `json:"schoolId,omitempty"`
	ClassroomID            string     `json:"classroomId,omitempty"`
	SchoolName             string     `json:"schoolName"`
	SelfReportedSchoolName string     `json:"selfReportedSchoolName,omitempty"`
	SchoolManaged          bool       `json:"schoolManaged"`
	IsSchoolManaged        bool       `json:"isSchoolManaged"`
	NextPromotionDate      string     `json:"nextPromotionDate"`
	Birthday               string     `json:"birthday"`
	Gender                 string     `json:"gender"`
	AvatarItemID           string     `json:"avatarItemId"`
	ProfileCheckedAt       *time.Time `json:"profileCheckedAt,omitempty"`
	OnboardingCompletedAt  *time.Time `json:"onboardingCompletedAt,omitempty"`
}

type CreateChildInput struct {
	FirstName    string `json:"firstName" minLength:"1" maxLength:"60"`
	LoginID      string `json:"loginId" minLength:"3" maxLength:"32"`
	Password     string `json:"password" doc:"Child account password (6-72 bytes; validated server-side without echoing)"`
	Grade        int    `json:"grade" minimum:"1" maximum:"6"`
	Language     string `json:"language,omitempty"`
	Gender       string `json:"gender,omitempty"`
	Birthday     string `json:"birthday,omitempty"`
	AvatarItemID string `json:"avatarItemId,omitempty"`

	ParentalConsentAccepted bool   `json:"parentalConsentAccepted,omitempty"`
	PrivacyNoticeVersion    string `json:"privacyNoticeVersion,omitempty" maxLength:"32" doc:"Version of the privacy notice the parent agreed to; anything but the current one is refused with 412"`
	PrivacyNoticeLocale     string `json:"privacyNoticeLocale,omitempty" enum:"en,id" doc:"Language the notice was read in; defaults to the parent's language"`
}

type ResetChildPasswordInput struct {
	NewPassword string `json:"newPassword" doc:"New child password (6-72 bytes; validated server-side without echoing)"`
	OTPCode     string `json:"otpCode,omitempty"`
}

type FamilySettings struct {
	OTPEnabled             bool     `json:"otpEnabled"`
	Language               string   `json:"language"`
	DailyOrbitCurricula    []string `json:"dailyOrbitCurricula"`
	StarDuelCurricula      []string `json:"starDuelCurricula"`
	BrainGalaxyDailyCapMin int      `json:"brainGalaxyDailyCapMin"`
	BrainGalaxyWindowStart string   `json:"brainGalaxyWindowStart"`
	BrainGalaxyWindowEnd   string   `json:"brainGalaxyWindowEnd"`
	// The hours that really apply: the parent's hours within the school or default hours.
	BrainGalaxyOpenStart       string `json:"brainGalaxyOpenStart"`
	BrainGalaxyOpenEnd         string `json:"brainGalaxyOpenEnd"`
	BrainGalaxyLimitedBySchool bool   `json:"brainGalaxyLimitedBySchool"`
	BrainGalaxyAlwaysClosed    bool   `json:"brainGalaxyAlwaysClosed"`
	SubscriptionPlanName       string `json:"subscriptionPlanName"`
	SubscriptionValidUntil     string `json:"subscriptionValidUntil"`
	BillingEnabled             bool   `json:"billingEnabled"`
}

type ProfileBundle struct {
	Parent   ParentProfile  `json:"parent"`
	Child    ChildProfile   `json:"child"`
	Settings FamilySettings `json:"settings"`
}

type ParentChildOverview struct {
	Child           ChildProfile         `json:"child"`
	StreakDays      int                  `json:"streakDays"`
	CryoShields     int                  `json:"cryoShields"`
	MasteryCount    int                  `json:"masteryCount"`
	CompetentCount  int                  `json:"competentCount"`
	BeginningCount  int                  `json:"beginningCount"`
	IncompleteCount int                  `json:"incompleteCount"`
	FocusSkills     []training.SkillView `json:"focusSkills"`
	StrengthSkills  []training.SkillView `json:"strengthSkills"`
}

type Service struct {
	mu                  sync.Mutex
	profiles            map[string]*ProfileBundle
	memChildren         map[string][]ChildProfile
	memChildLoginIDs    map[string]string
	memChildHashes      map[string]string
	memChildSeq         int
	memDigestPrefs      map[string]WeeklyDigestPreferences
	memDigestDeliveries map[string]memDigestDelivery
	digestSender        DigestSender
	appEnv              string
	webOrigin           string
	parentOrigin        string
	unsubscribeOrigin   string
	pool                *pgxpool.Pool
	reportsH            *reports.Handler
	streakSvc           *streak.Service
	authSvc             *auth.Service
	billingFlag         bool
}

func NewService(reportsH *reports.Handler, streakSvc *streak.Service, authSvc *auth.Service, billingEnabled bool) *Service {
	return &Service{
		profiles:            make(map[string]*ProfileBundle),
		memChildren:         make(map[string][]ChildProfile),
		memChildLoginIDs:    make(map[string]string),
		memChildHashes:      make(map[string]string),
		memDigestPrefs:      make(map[string]WeeklyDigestPreferences),
		memDigestDeliveries: make(map[string]memDigestDelivery),
		reportsH:            reportsH,
		streakSvc:           streakSvc,
		authSvc:             authSvc,
		billingFlag:         billingEnabled,
	}
}

func NewServiceWithPG(pool *pgxpool.Pool, reportsH *reports.Handler, streakSvc *streak.Service, authSvc *auth.Service, billingEnabled bool) *Service {
	svc := NewService(reportsH, streakSvc, authSvc, billingEnabled)
	svc.pool = pool
	return svc
}

// isUUID reports whether studentID is a real (PostgreSQL-backed) ID.
func isUUID(s string) bool { return reqguard.IsUUID(s) }

func (s *Service) resolveChildID(ctx context.Context, actor auth.Principal, preferred string) (string, error) {
	if actor.Role != auth.RoleParent {
		return actor.ID, nil
	}
	if s.pool != nil {
		if !isUUID(actor.ID) {
			if actor.ID == "demo-parent" && (preferred == "" || preferred == "demo-pilot1") {
				return "demo-pilot1", nil
			}
			return "", ErrNoLinkedChild
		}
		if preferred != "" {
			// The parent explicitly picked a child: only a student linked to this
			// parent's account is acceptable, whatever was requested.
			if !isUUID(preferred) {
				return "", ErrNoLinkedChild
			}
			var child string
			err := s.pool.QueryRow(ctx, `
				SELECT id::text FROM student_profiles
				WHERE id = $1::uuid AND parent_account_id = $2::uuid
			`, preferred, actor.ID).Scan(&child)
			if errors.Is(err, pgx.ErrNoRows) {
				return "", ErrNoLinkedChild
			}
			return child, err
		}
		var child string
		err := s.pool.QueryRow(ctx, `
			SELECT id::text FROM student_profiles
			WHERE parent_account_id = $1::uuid
			ORDER BY created_at, id
			LIMIT 1
		`, actor.ID).Scan(&child)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNoLinkedChild
		}
		return child, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if added := s.memChildren[actor.ID]; len(added) > 0 {
		if preferred == "" {
			if actor.ID == "demo-parent" {
				return "demo-pilot1", nil
			}
			return added[0].StudentID, nil
		}
		if actor.ID == "demo-parent" && preferred == "demo-pilot1" {
			return "demo-pilot1", nil
		}
		for _, ch := range added {
			if ch.StudentID == preferred {
				return ch.StudentID, nil
			}
		}
		return "", ErrNoLinkedChild
	}
	if actor.ID != "demo-parent" {
		return "", ErrNoLinkedChild
	}
	if preferred != "" && preferred != "demo-pilot1" {
		return "", ErrNoLinkedChild
	}
	return "demo-pilot1", nil
}

func maskEmail(email string) string {
	at := strings.IndexByte(email, '@')
	if at <= 0 {
		return ""
	}
	return email[:1] + "***" + email[at:]
}

func maskPhone(phone string) string {
	if len(phone) <= 4 {
		return "****"
	}
	return phone[:len(phone)-4] + "-****-" + phone[len(phone)-2:]
}

func clockMinutes(raw string) string {
	if len(raw) >= 5 {
		return raw[:5]
	}
	return raw
}

func (s *Service) loadBundlePG(ctx context.Context, childID string) (ProfileBundle, error) {
	var b ProfileBundle
	var dob, promo *time.Time
	var gender *string
	var school, selfReportedSchool, schoolID, classroomID, winStart, winEnd string
	var schoolManaged bool
	var dailyRaw, duelRaw []byte
	var capSec int
	var parentID, email, phone string
	var otp bool
	err := s.pool.QueryRow(ctx, `
		SELECT sp.login_id, sp.first_name, sp.grade, sp.birthday, sp.gender, sp.avatar_item_id,
		       sp.next_promotion_date, sp.preferred_locale,
		       sp.active_daily_curricula_by_subject, sp.active_duel_curricula_by_subject,
		       sp.brain_galaxy_daily_cap_sec, sp.brain_galaxy_window_start::text,
		       sp.brain_galaxy_window_end::text, COALESCE(NULLIF(sc.name, ''), sp.self_reported_school_name, ''),
		       COALESCE(sp.self_reported_school_name, ''),
		       COALESCE(sp.school_id::text, ''), COALESCE(sp.classroom_id::text, ''),
		       (sp.school_id IS NOT NULL OR sp.classroom_id IS NOT NULL),
		       sp.profile_checked_at, sp.onboarding_completed_at,
		       sp.parent_account_id::text, ua.display_name, COALESCE(ua.email, ''),
		       COALESCE(ua.phone, ''), ua.otp_enabled
		FROM student_profiles sp
		JOIN user_accounts ua ON ua.id = sp.parent_account_id
		LEFT JOIN schools sc ON sc.id = sp.school_id
		WHERE sp.id = $1::uuid
	`, childID).Scan(
		&b.Child.LoginID, &b.Child.FirstName, &b.Child.Grade, &dob, &gender, &b.Child.AvatarItemID,
		&promo, &b.Settings.Language, &dailyRaw, &duelRaw, &capSec, &winStart, &winEnd,
		&school, &selfReportedSchool, &schoolID, &classroomID, &schoolManaged,
		&b.Child.ProfileCheckedAt, &b.Child.OnboardingCompletedAt,
		&parentID, &b.Parent.Name, &email, &phone, &otp,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProfileBundle{}, ErrProfileNotFound
	}
	if err != nil {
		return ProfileBundle{}, err
	}
	b.Child.StudentID = childID
	b.Child.SchoolName = school
	b.Child.SelfReportedSchoolName = selfReportedSchool
	b.Child.SchoolID = schoolID
	b.Child.ClassroomID = classroomID
	b.Child.SchoolManaged = schoolManaged
	b.Child.IsSchoolManaged = schoolManaged
	if dob != nil {
		b.Child.Birthday = dob.Format("2006-01-02")
	}
	if gender != nil {
		b.Child.Gender = *gender
	}
	if promo != nil {
		b.Child.NextPromotionDate = promo.Format("2 Jan 2006")
	}
	b.Parent.MaskedEmail = maskEmail(email)
	b.Parent.MaskedPhone = maskPhone(phone)
	var daily, duel map[string][]string
	_ = json.Unmarshal(dailyRaw, &daily)
	_ = json.Unmarshal(duelRaw, &duel)
	b.Settings.DailyOrbitCurricula = daily["math"]
	b.Settings.StarDuelCurricula = duel["math"]
	b.Settings.BrainGalaxyDailyCapMin = capSec / 60
	b.Settings.BrainGalaxyWindowStart = clockMinutes(winStart)
	b.Settings.BrainGalaxyWindowEnd = clockMinutes(winEnd)
	b.applyBrainGalaxyHours()
	b.Settings.OTPEnabled = otp
	b.Settings.SubscriptionPlanName = "PlanetLogi Galaxy All-Access"
	b.Settings.SubscriptionValidUntil = "Open Beta"
	b.Settings.BillingEnabled = s.billingFlag
	_ = parentID
	return b, nil
}

func parseClock(raw string) (int, bool) {
	t, err := time.Parse("15:04", clockMinutes(raw))
	if err != nil {
		return 0, false
	}
	return t.Hour()*60 + t.Minute(), true
}

// applyBrainGalaxyHours fills in the hours the game really uses, so the profile
// never shows other hours than Brain Galaxy itself.
func (b *ProfileBundle) applyBrainGalaxyHours() {
	start, okStart := parseClock(b.Settings.BrainGalaxyWindowStart)
	end, okEnd := parseClock(b.Settings.BrainGalaxyWindowEnd)
	school := b.Child.SchoolManaged || b.Child.SchoolID != "" || b.Child.ClassroomID != ""
	h := timewindow.EffectiveBrainGalaxyHours(school, okStart && okEnd, start, end)
	b.Settings.BrainGalaxyOpenStart = fmt.Sprintf("%02d:%02d", h.StartMinutes/60, h.StartMinutes%60)
	b.Settings.BrainGalaxyOpenEnd = fmt.Sprintf("%02d:%02d", h.EndMinutes/60, h.EndMinutes%60)
	b.Settings.BrainGalaxyLimitedBySchool = h.LimitedBySchool
	b.Settings.BrainGalaxyAlwaysClosed = h.IsEmpty()
}

func (s *Service) getOrCreateLocked(studentID string) *ProfileBundle {
	b, ok := s.profiles[studentID]
	if !ok {
		b = &ProfileBundle{
			Parent: ParentProfile{
				Name:        "Budi Santoso",
				MaskedEmail: "b***@planetlogi.local",
				MaskedPhone: "+62 812-****-8901",
			},
			Child: ChildProfile{
				StudentID:         studentID,
				FirstName:         "Raka",
				Grade:             1,
				SchoolName:        "SDN Bintang Galaksi 01",
				NextPromotionDate: "1 Jul 2027",
				Birthday:          "2019-08-14",
				Gender:            "MALE",
				AvatarItemID:      "astro_fox",
			},
			Settings: FamilySettings{
				OTPEnabled:             false,
				Language:               "en",
				DailyOrbitCurricula:    []string{"SINGAPORE_MOE", "HOTS_WHEEL"},
				StarDuelCurricula:      []string{"SINGAPORE_MOE"},
				BrainGalaxyDailyCapMin: 25,
				BrainGalaxyWindowStart: "08:00",
				BrainGalaxyWindowEnd:   "20:00",
				SubscriptionPlanName:   "PlanetLogi Galaxy All-Access",
				SubscriptionValidUntil: "Open Beta",
				BillingEnabled:         s.billingFlag,
			},
		}
		s.profiles[studentID] = b
	}
	b.applyBrainGalaxyHours()
	return b
}

func (s *Service) GetBundle(ctx context.Context, actor auth.Principal, childID string) (ProfileBundle, error) {
	childID, err := s.resolveChildID(ctx, actor, childID)
	if err != nil {
		return ProfileBundle{}, err
	}
	if s.pool != nil && isUUID(childID) {
		return s.loadBundlePG(ctx, childID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return *s.getOrCreateLocked(childID), nil
}

type UpdateSettingsInput struct {
	// ChildID selects which linked child the settings apply to; empty means the
	// parent's first linked child. The parent-child link is re-validated server-side.
	ChildID                string   `json:"childId,omitempty"`
	OTPEnabled             *bool    `json:"otpEnabled,omitempty"`
	OTPCode                string   `json:"otpCode,omitempty"`
	Language               string   `json:"language,omitempty"`
	DailyOrbitCurricula    []string `json:"dailyOrbitCurricula,omitempty"`
	StarDuelCurricula      []string `json:"starDuelCurricula,omitempty"`
	BrainGalaxyDailyCapMin *int     `json:"brainGalaxyDailyCapMin,omitempty"`
	BrainGalaxyWindowStart string   `json:"brainGalaxyWindowStart,omitempty"`
	BrainGalaxyWindowEnd   string   `json:"brainGalaxyWindowEnd,omitempty"`
}

const (
	maxCurricula      = 8
	maxCurriculumCode = 32
)

var hhmmPattern = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

func validateSettingsInput(in UpdateSettingsInput) error {
	if in.Language != "" && in.Language != "en" && in.Language != "id" {
		return fmt.Errorf("%w: language must be en or id", ErrInvalidInput)
	}
	for _, list := range [][]string{in.DailyOrbitCurricula, in.StarDuelCurricula} {
		if len(list) > maxCurricula {
			return fmt.Errorf("%w: at most %d curricula", ErrInvalidInput, maxCurricula)
		}
		for _, c := range list {
			if c == "" || len(c) > maxCurriculumCode {
				return fmt.Errorf("%w: curriculum code must be 1..%d characters", ErrInvalidInput, maxCurriculumCode)
			}
		}
	}
	for _, t := range []string{in.BrainGalaxyWindowStart, in.BrainGalaxyWindowEnd} {
		if t != "" && !hhmmPattern.MatchString(t) {
			return fmt.Errorf("%w: Brain Galaxy window times must be HH:MM", ErrInvalidInput)
		}
	}
	return nil
}

func (s *Service) UpdateSettings(ctx context.Context, actor auth.Principal, in UpdateSettingsInput) (ProfileBundle, error) {
	if actor.Role != auth.RoleParent {
		return ProfileBundle{}, ErrParentOnly
	}
	if err := validateSettingsInput(in); err != nil {
		return ProfileBundle{}, err
	}
	childID, err := s.resolveChildID(ctx, actor, in.ChildID)
	if err != nil {
		return ProfileBundle{}, err
	}
	var b ProfileBundle
	if s.pool != nil && isUUID(childID) {
		b, err = s.loadBundlePG(ctx, childID)
	} else {
		s.mu.Lock()
		b = *s.getOrCreateLocked(childID)
		s.mu.Unlock()
	}
	if err != nil {
		return ProfileBundle{}, err
	}

	// OTP gate. Turning OTP on also needs a verified code: it proves the parent can actually
	// receive codes, so enabling it can never lock them out of their own settings (e.g. when no
	// delivery provider is configured). Fail closed without a verifier.
	enablingOTP := in.OTPEnabled != nil && *in.OTPEnabled && !b.Settings.OTPEnabled
	otpVerified := false
	if b.Settings.OTPEnabled || enablingOTP {
		if in.OTPCode == "" || s.authSvc == nil {
			return ProfileBundle{}, ErrOTPRequired
		}
		if err := s.authSvc.VerifyParentOTP(ctx, actor, in.OTPCode); err != nil {
			return ProfileBundle{}, ErrOTPRequired
		}
		otpVerified = true
	}

	if in.OTPEnabled != nil {
		b.Settings.OTPEnabled = *in.OTPEnabled
	}
	if in.Language == "en" || in.Language == "id" {
		b.Settings.Language = in.Language
	}
	if len(in.DailyOrbitCurricula) > 0 {
		b.Settings.DailyOrbitCurricula = in.DailyOrbitCurricula
	}
	if len(in.StarDuelCurricula) > 0 {
		b.Settings.StarDuelCurricula = in.StarDuelCurricula
	}
	if in.BrainGalaxyDailyCapMin != nil {
		capMin := *in.BrainGalaxyDailyCapMin
		if capMin < 0 {
			capMin = 0
		}
		if capMin > 25 {
			capMin = 25
		}
		b.Settings.BrainGalaxyDailyCapMin = capMin
	}
	if in.BrainGalaxyWindowStart != "" {
		b.Settings.BrainGalaxyWindowStart = in.BrainGalaxyWindowStart
	}
	if in.BrainGalaxyWindowEnd != "" {
		b.Settings.BrainGalaxyWindowEnd = in.BrainGalaxyWindowEnd
	}
	if s.pool != nil && isUUID(childID) {
		// One transaction that re-reads the OTP flag under row locks: a request authorized while
		// OTP was off cannot commit after another request turned it on, and the child settings
		// and the parent's OTP flag change together or not at all.
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return ProfileBundle{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		var parentID string
		var otpNow bool
		if err := tx.QueryRow(ctx, `
			SELECT sp.parent_account_id::text, ua.otp_enabled
			FROM student_profiles sp
			JOIN user_accounts ua ON ua.id = sp.parent_account_id
			WHERE sp.id = $1::uuid
			FOR UPDATE OF sp, ua
		`, childID).Scan(&parentID, &otpNow); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ProfileBundle{}, ErrProfileNotFound
			}
			return ProfileBundle{}, err
		}
		if otpNow && !otpVerified {
			return ProfileBundle{}, ErrOTPRequired
		}
		sets := make([]string, 0, 6)
		args := []any{childID}
		next := 2
		if in.Language == "en" || in.Language == "id" {
			sets = append(sets, fmt.Sprintf("preferred_locale = $%d", next))
			args = append(args, in.Language)
			next++
		}
		if len(in.DailyOrbitCurricula) > 0 {
			daily, _ := json.Marshal(map[string][]string{"math": in.DailyOrbitCurricula})
			sets = append(sets, fmt.Sprintf("active_daily_curricula_by_subject = $%d::jsonb", next))
			args = append(args, daily)
			next++
		}
		if len(in.StarDuelCurricula) > 0 {
			duel, _ := json.Marshal(map[string][]string{"math": in.StarDuelCurricula})
			sets = append(sets, fmt.Sprintf("active_duel_curricula_by_subject = $%d::jsonb", next))
			args = append(args, duel)
			next++
		}
		if in.BrainGalaxyDailyCapMin != nil {
			sets = append(sets, fmt.Sprintf("brain_galaxy_daily_cap_sec = $%d", next))
			args = append(args, b.Settings.BrainGalaxyDailyCapMin*60)
			next++
		}
		if in.BrainGalaxyWindowStart != "" {
			sets = append(sets, fmt.Sprintf("brain_galaxy_window_start = $%d::time", next))
			args = append(args, in.BrainGalaxyWindowStart)
			next++
		}
		if in.BrainGalaxyWindowEnd != "" {
			sets = append(sets, fmt.Sprintf("brain_galaxy_window_end = $%d::time", next))
			args = append(args, in.BrainGalaxyWindowEnd)
		}
		if len(sets) > 0 {
			query := "UPDATE student_profiles SET " + strings.Join(sets, ", ") + ", updated_at = NOW() WHERE id = $1::uuid"
			if _, err := tx.Exec(ctx, query, args...); err != nil {
				return ProfileBundle{}, fmt.Errorf("persist family settings: %w", err)
			}
		}
		if len(in.DailyOrbitCurricula) > 0 {
			// Daily Orbit selects questions from daily_orbit_prefs.active_curricula, so the
			// parent's curriculum change must reach that row in the same transaction or the
			// settings update is a silent no-op for Daily Orbit.
			dailyJSON, err := json.Marshal(in.DailyOrbitCurricula)
			if err != nil {
				return ProfileBundle{}, fmt.Errorf("encode daily orbit curricula: %w", err)
			}
			if _, err := tx.Exec(ctx, `
				UPDATE daily_orbit_prefs
				SET active_curricula = $2::jsonb, updated_at = NOW()
				WHERE student_id = $1::uuid
			`, childID, dailyJSON); err != nil {
				return ProfileBundle{}, fmt.Errorf("sync daily orbit curricula: %w", err)
			}
		}
		if in.OTPEnabled != nil && isUUID(parentID) {
			if _, err := tx.Exec(ctx, `UPDATE user_accounts SET otp_enabled = $2, updated_at = NOW() WHERE id = $1::uuid`, parentID, *in.OTPEnabled); err != nil {
				return ProfileBundle{}, fmt.Errorf("persist otp setting: %w", err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return ProfileBundle{}, err
		}
		return s.loadBundlePG(ctx, childID)
	}

	s.mu.Lock()
	b = *s.getOrCreateLocked(childID)
	if in.OTPEnabled != nil {
		b.Settings.OTPEnabled = *in.OTPEnabled
	}
	if in.Language == "en" || in.Language == "id" {
		b.Settings.Language = in.Language
	}
	if len(in.DailyOrbitCurricula) > 0 {
		b.Settings.DailyOrbitCurricula = in.DailyOrbitCurricula
	}
	if len(in.StarDuelCurricula) > 0 {
		b.Settings.StarDuelCurricula = in.StarDuelCurricula
	}
	if in.BrainGalaxyDailyCapMin != nil {
		capMin := *in.BrainGalaxyDailyCapMin
		if capMin < 0 {
			capMin = 0
		}
		if capMin > 25 {
			capMin = 25
		}
		b.Settings.BrainGalaxyDailyCapMin = capMin
	}
	if in.BrainGalaxyWindowStart != "" {
		b.Settings.BrainGalaxyWindowStart = in.BrainGalaxyWindowStart
	}
	if in.BrainGalaxyWindowEnd != "" {
		b.Settings.BrainGalaxyWindowEnd = in.BrainGalaxyWindowEnd
	}
	b.applyBrainGalaxyHours()
	*s.getOrCreateLocked(childID) = b
	s.mu.Unlock()
	return b, nil
}

// ListChildren returns every child linked to the authenticated parent, or the
// student's own profile, so the assignment builder can select a child.
func (s *Service) ListChildren(ctx context.Context, actor auth.Principal) ([]ChildProfile, error) {
	if actor.Role != auth.RoleParent {
		bundle, err := s.GetBundle(ctx, actor, "")
		if err != nil {
			return nil, err
		}
		return []ChildProfile{bundle.Child}, nil
	}
	if s.pool == nil || !isUUID(actor.ID) {
		s.mu.Lock()
		defer s.mu.Unlock()
		var out []ChildProfile
		if actor.ID == "demo-parent" {
			out = append(out, ChildProfile{StudentID: "demo-pilot1", LoginID: "pilot1", FirstName: "Demo Pilot", Grade: 1, AvatarItemID: "astro_fox"})
		}
		if added := s.memChildren[actor.ID]; len(added) > 0 {
			out = append(out, added...)
		}
		if len(out) == 0 {
			return nil, ErrNoLinkedChild
		}
		return out, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id::text FROM student_profiles
		WHERE parent_account_id = $1::uuid
		ORDER BY created_at, id
	`, actor.ID)
	if err != nil {
		return nil, err
	}
	childIDs := make([]string, 0)
	for rows.Next() {
		var childID string
		if err := rows.Scan(&childID); err != nil {
			rows.Close()
			return nil, err
		}
		childIDs = append(childIDs, childID)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	children := make([]ChildProfile, 0, len(childIDs))
	for _, childID := range childIDs {
		bundle, err := s.loadBundlePG(ctx, childID)
		if err != nil {
			return nil, err
		}
		children = append(children, bundle.Child)
	}
	if len(children) == 0 {
		return nil, ErrNoLinkedChild
	}
	return children, nil
}

func generateCrewCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(900000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%09d", 100000000+n.Int64()), nil
}

func buildMaskedName(firstName, parentName string) string {
	first := strings.TrimSpace(firstName)
	if fields := strings.Fields(first); len(fields) > 0 {
		first = fields[0]
	}
	parentFields := strings.Fields(strings.TrimSpace(parentName))
	if len(parentFields) > 0 {
		last := []rune(parentFields[len(parentFields)-1])
		if len(last) > 0 {
			return fmt.Sprintf("%s %s.", first, strings.ToUpper(string(last[0])))
		}
	}
	return first
}

func nextPromotionDate(now time.Time) time.Time {
	year := now.Year()
	if now.Month() >= time.July {
		year++
	}
	return time.Date(year, time.July, 1, 0, 0, 0, 0, time.UTC)
}

func pgUniqueConstraintName(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return strings.ToLower(pgErr.ConstraintName)
	}
	return ""
}

func validateCreateChildInput(in CreateChildInput) error {
	firstName := strings.TrimSpace(in.FirstName)
	if firstName == "" || len([]rune(firstName)) > 60 {
		return fmt.Errorf("%w: first name is required", ErrInvalidInput)
	}
	loginID := strings.TrimSpace(in.LoginID)
	if !childLoginIDPattern.MatchString(loginID) {
		return fmt.Errorf("%w: loginId must be 3-32 letters, numbers, dots, underscores, or hyphens", ErrInvalidInput)
	}
	if len(in.Password) < 6 || len([]byte(in.Password)) > 72 {
		return fmt.Errorf("%w: password must be 6-72 characters", ErrInvalidInput)
	}
	if in.Grade < 1 || in.Grade > 6 {
		return fmt.Errorf("%w: grade must be between 1 and 6", ErrInvalidInput)
	}
	if in.Language != "" && in.Language != "en" && in.Language != "id" {
		return fmt.Errorf("%w: language must be en or id", ErrInvalidInput)
	}
	if in.Gender != "" && in.Gender != "MALE" && in.Gender != "FEMALE" && in.Gender != "UNSPECIFIED" {
		return fmt.Errorf("%w: gender must be MALE, FEMALE, or UNSPECIFIED", ErrInvalidInput)
	}
	if in.Birthday != "" {
		if _, err := time.Parse("2006-01-02", in.Birthday); err != nil {
			return fmt.Errorf("%w: birthday must be YYYY-MM-DD", ErrInvalidInput)
		}
	}
	return nil
}

// CreateChild creates an additional Grade 1-6 student profile linked to the authenticated parent,
// along with initial student_wallets and student_streaks rows.
func (s *Service) CreateChild(ctx context.Context, actor auth.Principal, in CreateChildInput) (ChildProfile, error) {
	if actor.Role != auth.RoleParent {
		return ChildProfile{}, ErrParentOnly
	}
	if err := validateCreateChildInput(in); err != nil {
		return ChildProfile{}, err
	}
	if err := auth.CheckParentalConsent(in.ParentalConsentAccepted, in.PrivacyNoticeVersion); err != nil {
		if errors.Is(err, auth.ErrInvalidInput) {
			return ChildProfile{}, fmt.Errorf("%w: parental consent is required", ErrInvalidInput)
		}
		return ChildProfile{}, err
	}

	firstName := strings.TrimSpace(in.FirstName)
	loginID := strings.TrimSpace(in.LoginID)
	lang := in.Language
	if lang == "" {
		lang = actor.PreferredLocale
	}
	if lang != "id" {
		lang = "en"
	}
	tz := strings.TrimSpace(actor.Timezone)
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	avatar := strings.TrimSpace(in.AvatarItemID)
	if avatar == "" {
		avatar = "astro_fox"
	}
	promoDate := nextPromotionDate(time.Now().UTC())

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return ChildProfile{}, fmt.Errorf("hash child password: %w", err)
	}

	if s.pool != nil && isUUID(actor.ID) {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return ChildProfile{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var birthdayArg any
		if in.Birthday != "" {
			birthdayArg = in.Birthday
		}
		var genderArg any
		if in.Gender != "" {
			genderArg = in.Gender
		}

		var studentID string
		var insertErr error
		maskedName := buildMaskedName(firstName, actor.DisplayName)
		for attempt := 0; attempt < 5; attempt++ {
			crewCode, cerr := generateCrewCode()
			if cerr != nil {
				return ChildProfile{}, cerr
			}
			sp, spErr := tx.Begin(ctx)
			if spErr != nil {
				return ChildProfile{}, spErr
			}
			insertErr = sp.QueryRow(ctx, `
				INSERT INTO student_profiles (
					parent_account_id, login_id, password_hash, first_name, masked_display_name,
					grade, birthday, gender, preferred_locale, timezone, avatar_item_id, crew_code, next_promotion_date
				)
				VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13)
				RETURNING id::text
			`, actor.ID, loginID, string(hash), firstName, maskedName,
				in.Grade, birthdayArg, genderArg, lang, tz, avatar, crewCode, promoDate).Scan(&studentID)
			if insertErr == nil {
				if cerr := sp.Commit(ctx); cerr != nil {
					return ChildProfile{}, cerr
				}
				break
			}
			_ = sp.Rollback(ctx)
			c := pgUniqueConstraintName(insertErr)
			if strings.Contains(c, "login_id") {
				return ChildProfile{}, ErrLoginIDConflict
			}
			if strings.Contains(c, "crew_code") {
				continue
			}
			return ChildProfile{}, insertErr
		}
		if insertErr != nil {
			return ChildProfile{}, insertErr
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO student_wallets (student_id, total_sp, astro_coins, pilot_xp, pilot_level, total_star_scrolls)
			VALUES ($1::uuid, 0, 0, 0, 1, 0)
			ON CONFLICT (student_id) DO NOTHING
		`, studentID); err != nil {
			return ChildProfile{}, fmt.Errorf("init child wallet: %w", err)
		}

		streakTag, err := tx.Exec(ctx, `
			INSERT INTO student_streaks (student_id, subject_id, current_streak, longest_streak, cryo_shields, nova_pet_stage)
			SELECT $1::uuid, id, 0, 0, 1, 1 FROM subjects WHERE code = 'math'
			ON CONFLICT (student_id, subject_id) DO NOTHING
		`, studentID)
		if err != nil {
			return ChildProfile{}, fmt.Errorf("init child streak: %w", err)
		}
		if streakTag.RowsAffected() == 0 {
			return ChildProfile{}, fmt.Errorf("init child streak: math subject not found")
		}

		noticeLocale := in.PrivacyNoticeLocale
		if noticeLocale == "" {
			noticeLocale = actor.PreferredLocale
		}
		if err := auth.InsertParentalConsent(ctx, tx, actor.ID, studentID, noticeLocale); err != nil {
			return ChildProfile{}, err
		}

		if err := tx.Commit(ctx); err != nil {
			return ChildProfile{}, err
		}
		return ChildProfile{
			StudentID:         studentID,
			LoginID:           loginID,
			FirstName:         firstName,
			Grade:             in.Grade,
			NextPromotionDate: promoDate.Format("2 Jan 2006"),
			Birthday:          in.Birthday,
			Gender:            in.Gender,
			AvatarItemID:      avatar,
		}, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	normLogin := strings.ToLower(loginID)
	if normLogin == "pilot1" {
		return ChildProfile{}, ErrLoginIDConflict
	}
	if _, exists := s.memChildLoginIDs[normLogin]; exists {
		return ChildProfile{}, ErrLoginIDConflict
	}
	s.memChildSeq++
	studentID := fmt.Sprintf("mem-child-%d", s.memChildSeq)
	child := ChildProfile{
		StudentID:         studentID,
		LoginID:           loginID,
		FirstName:         firstName,
		Grade:             in.Grade,
		NextPromotionDate: promoDate.Format("2 Jan 2006"),
		Birthday:          in.Birthday,
		Gender:            in.Gender,
		AvatarItemID:      avatar,
	}
	s.memChildLoginIDs[normLogin] = studentID
	s.memChildHashes[studentID] = string(hash)
	s.memChildren[actor.ID] = append(s.memChildren[actor.ID], child)
	s.profiles[studentID] = &ProfileBundle{
		Parent: ParentProfile{
			Name: actor.DisplayName,
		},
		Child: child,
		Settings: FamilySettings{
			OTPEnabled:             actor.OTPEnabled,
			Language:               lang,
			DailyOrbitCurricula:    []string{"SINGAPORE_MOE", "HOTS_WHEEL"},
			StarDuelCurricula:      []string{"SINGAPORE_MOE"},
			BrainGalaxyDailyCapMin: 25,
			BrainGalaxyWindowStart: "08:00",
			BrainGalaxyWindowEnd:   "20:00",
			SubscriptionPlanName:   "PlanetLogi Galaxy All-Access",
			SubscriptionValidUntil: "Open Beta",
			BillingEnabled:         s.billingFlag,
		},
	}
	return child, nil
}

// ResetChildPassword lets an authenticated parent reset the password of one of their linked children.
// If Parent OTP is enabled on the parent account, a valid 6-digit OTP code is required.
func (s *Service) ResetChildPassword(ctx context.Context, actor auth.Principal, childID string, in ResetChildPasswordInput) error {
	if actor.Role != auth.RoleParent {
		return ErrParentOnly
	}
	if strings.TrimSpace(childID) == "" {
		return fmt.Errorf("%w: childId is required", ErrInvalidInput)
	}
	if len(in.NewPassword) < 6 || len([]byte(in.NewPassword)) > 72 {
		return fmt.Errorf("%w: password must be 6-72 characters", ErrInvalidInput)
	}

	resolvedID, err := s.resolveChildID(ctx, actor, childID)
	if err != nil {
		return err
	}

	otpEnabled := actor.OTPEnabled
	if s.pool != nil && isUUID(actor.ID) {
		if err := s.pool.QueryRow(ctx, `SELECT otp_enabled FROM user_accounts WHERE id = $1::uuid`, actor.ID).Scan(&otpEnabled); err != nil {
			return err
		}
	} else {
		s.mu.Lock()
		if b, ok := s.profiles[resolvedID]; ok {
			otpEnabled = b.Settings.OTPEnabled
		}
		s.mu.Unlock()
	}

	otpVerified := false
	if otpEnabled || in.OTPCode != "" {
		if in.OTPCode == "" || s.authSvc == nil {
			return ErrOTPRequired
		}
		if err := s.authSvc.VerifyParentOTP(ctx, actor, in.OTPCode); err != nil {
			return ErrOTPRequired
		}
		otpVerified = true
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("hash child password: %w", err)
	}

	if s.pool != nil && isUUID(resolvedID) {
		// Serialize with concurrent OTP enablement by locking the parent row before updating.
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var otpNow bool
		if err := tx.QueryRow(ctx, `
			SELECT otp_enabled
			FROM user_accounts
			WHERE id = $1::uuid
			FOR UPDATE
		`, actor.ID).Scan(&otpNow); err != nil {
			return err
		}
		if otpNow && !otpVerified {
			return ErrOTPRequired
		}

		tag, err := tx.Exec(ctx, `
			UPDATE student_profiles
			SET password_hash = $1, updated_at = NOW()
			WHERE id = $2::uuid AND parent_account_id = $3::uuid
		`, string(hash), resolvedID, actor.ID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNoLinkedChild
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		if s.authSvc != nil {
			if err := s.authSvc.RevokeAllSessionsForPrincipal(ctx, resolvedID); err != nil {
				slog.ErrorContext(ctx, "failed to revoke child sessions after password reset", "childId", resolvedID, "err", err)
			}
		}
		return nil
	}

	s.mu.Lock()
	s.memChildHashes[resolvedID] = string(hash)
	s.mu.Unlock()
	if s.authSvc != nil {
		if err := s.authSvc.RevokeAllSessionsForPrincipal(ctx, resolvedID); err != nil {
			slog.ErrorContext(ctx, "failed to revoke child sessions after password reset", "childId", resolvedID, "err", err)
		}
	}
	return nil
}

func (s *Service) GetParentOverview(ctx context.Context, actor auth.Principal, locale, childID string) (ParentChildOverview, error) {
	childID, err := s.resolveChildID(ctx, actor, childID)
	if err != nil {
		return ParentChildOverview{}, err
	}
	bundle, err := s.GetBundle(ctx, actor, childID)
	if err != nil {
		return ParentChildOverview{}, err
	}

	ov := ParentChildOverview{
		Child:          bundle.Child,
		StreakDays:     0,
		CryoShields:    streak.StartingCryoShields,
		FocusSkills:    []training.SkillView{},
		StrengthSkills: []training.SkillView{},
	}
	if s.streakSvc != nil {
		tz := actor.Timezone
		if tz == "" {
			tz = "Asia/Jakarta"
		}
		st, err := s.streakSvc.GetStatus(childID, tz)
		if err != nil {
			return ParentChildOverview{}, err
		}
		ov.StreakDays = st.CurrentStreak
		ov.CryoShields = st.CryoShields
	}
	if s.reportsH != nil {
		prof, err := s.reportsH.BuildProficiency(childID, "ALL", bundle.Child.Grade, locale)
		if err != nil {
			return ParentChildOverview{}, err
		}
		ov.MasteryCount = prof.MasteryCount
		ov.CompetentCount = prof.CompetentCount
		ov.BeginningCount = prof.BeginningCount
		ov.IncompleteCount = prof.IncompleteCount
		ov.StrengthSkills, ov.FocusSkills = reports.StrengthsAndFocusAreas(prof.Skills, 3)
	}
	return ov, nil
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

func (h *Handler) resolvePrincipal(ctx context.Context, in AuthIn) (auth.Principal, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	if h.authSvc == nil {
		return auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Budi Santoso"}, locale, nil
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if tok != "" {
		if p, err := h.authSvc.ResolvePrincipal(ctx, tok); err == nil {
			return *p, locale, nil
		}
	}
	return auth.Principal{}, locale, auth.ErrInvalidCredentials
}

func (h *Handler) requireUnlockedParent(actor auth.Principal) error {
	if actor.Role == auth.RoleParent && actor.SessionLocked {
		return huma.Error403Forbidden("parent session locked; reauthentication required")
	}
	return nil
}

func (h *Handler) requireParentReauth(ctx context.Context, actor auth.Principal) error {
	if h.authSvc == nil || actor.Role != auth.RoleParent {
		return nil
	}
	if err := h.authSvc.RequireParentReauth(ctx, actor); err != nil {
		switch {
		case errors.Is(err, auth.ErrSessionLocked):
			return huma.Error403Forbidden("parent session locked; reauthentication required")
		case errors.Is(err, auth.ErrParentReauthRequired):
			return huma.Error403Forbidden("parent reauthentication required")
		default:
			return huma.Error503ServiceUnavailable("unable to verify parent reauthentication")
		}
	}
	return nil
}

var authSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

// lookupError returns 404 for known "nothing linked/found" outcomes and a generic 500 otherwise,
// so database errors are logged instead of being echoed to the client.
func lookupError(ctx context.Context, err error) error {
	if errors.Is(err, ErrNoLinkedChild) || errors.Is(err, ErrProfileNotFound) {
		return huma.Error404NotFound(err.Error())
	}
	slog.ErrorContext(ctx, "profile lookup failed", "err", err)
	return huma.Error500InternalServerError("internal error")
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	h.registerProfileCheckRoute(api)

	huma.Register(api, huma.Operation{
		OperationID: "profile-get",
		Method:      http.MethodGet,
		Path:        "/api/v1/profile/bundle",
		Summary:     "Get Parent & Child profile cards and family settings",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ChildID string `query:"childId" doc:"Linked child the bundle is for; defaults to the parent's first child"`
	}) (*struct{ Body ProfileBundle }, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if err := h.requireUnlockedParent(actor); err != nil {
			return nil, err
		}
		bundle, err := h.svc.GetBundle(ctx, actor, in.ChildID)
		if err != nil {
			return nil, lookupError(ctx, err)
		}
		return &struct{ Body ProfileBundle }{Body: bundle}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-children",
		Method:      http.MethodGet,
		Path:        "/api/v1/profile/children",
		Summary:     "List the authenticated parent's linked children",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *AuthIn) (*struct {
		Body struct {
			Children []ChildProfile `json:"children"`
		}
	}, error) {
		actor, _, err := h.resolvePrincipal(ctx, *in)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if err := h.requireUnlockedParent(actor); err != nil {
			return nil, err
		}
		children, err := h.svc.ListChildren(ctx, actor)
		if err != nil {
			return nil, lookupError(ctx, err)
		}
		out := &struct {
			Body struct {
				Children []ChildProfile `json:"children"`
			}
		}{}
		out.Body.Children = children
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-create-child",
		Method:      http.MethodPost,
		Path:        "/api/v1/profile/children",
		Summary:     "Create an additional Grade 1-6 child profile linked to the authenticated parent",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body CreateChildInput
	}) (*struct {
		Body struct {
			Child ChildProfile `json:"child"`
		}
	}, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireParentReauth(ctx, actor); err != nil {
			return nil, err
		}
		child, err := h.svc.CreateChild(ctx, actor, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrParentOnly):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, auth.ErrPrivacyNoticeOutdated):
				return nil, huma.Error412PreconditionFailed(err.Error())
			case errors.Is(err, ErrLoginIDConflict):
				return nil, huma.Error409Conflict("student login id is already taken")
			default:
				slog.ErrorContext(ctx, "create child failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		out := &struct {
			Body struct {
				Child ChildProfile `json:"child"`
			}
		}{}
		out.Body.Child = child
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-reset-child-password",
		Method:      http.MethodPost,
		Path:        "/api/v1/profile/children/{childId}/reset-password",
		Summary:     "Reset a linked child's password from an authenticated parent account",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ChildID string `path:"childId" doc:"Linked child's student ID"`
		Body    ResetChildPasswordInput
	}) (*struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireParentReauth(ctx, actor); err != nil {
			return nil, err
		}
		if err := h.svc.ResetChildPassword(ctx, actor, in.ChildID, in.Body); err != nil {
			switch {
			case errors.Is(err, ErrOTPRequired), errors.Is(err, ErrParentOnly):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrNoLinkedChild), errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "reset child password failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		out := &struct {
			Body struct {
				OK bool `json:"ok"`
			}
		}{}
		out.Body.OK = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-update-settings",
		Method:      http.MethodPatch,
		Path:        "/api/v1/profile/settings",
		Summary:     "Update OTP-protected family language, curricula, and Brain Galaxy screen-time limits",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body UpdateSettingsInput
	}) (*struct{ Body ProfileBundle }, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		// Family settings are parent-sensitive (AGENTS.md guardrail #6).
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireParentReauth(ctx, actor); err != nil {
			return nil, err
		}
		updated, err := h.svc.UpdateSettings(ctx, actor, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrOTPRequired), errors.Is(err, ErrParentOnly):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrNoLinkedChild), errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "update family settings failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		return &struct{ Body ProfileBundle }{Body: updated}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "parent-overview",
		Method:      http.MethodGet,
		Path:        "/api/v1/parent/overview",
		Summary:     "Parent Portal family dashboard snapshot (streaks, mastery counts, top focus areas)",
		Tags:        []string{"Parent"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ChildID string `query:"childId" doc:"Linked child the overview is for; defaults to the parent's first child"`
	}) (*struct{ Body ParentChildOverview }, error) {
		actor, locale, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireUnlockedParent(actor); err != nil {
			return nil, err
		}
		ov, err := h.svc.GetParentOverview(ctx, actor, locale, in.ChildID)
		if err != nil {
			if errors.Is(err, ErrNoLinkedChild) || errors.Is(err, ErrProfileNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			slog.ErrorContext(ctx, "parent overview failed", "err", err)
			return nil, huma.Error500InternalServerError("internal error")
		}
		return &struct{ Body ParentChildOverview }{Body: ov}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-update-child-school-grade",
		Method:      http.MethodPatch,
		Path:        "/api/v1/profile/children/{childId}/school-grade",
		Summary:     "Update a linked parent-managed child's self-reported school name and grade (OTP-gated; blocked for school-managed rosters)",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ChildID string `path:"childId" doc:"Linked child's student ID"`
		Body    UpdateChildSchoolGradeInput
	}) (*struct {
		Body struct {
			Child ChildProfile `json:"child"`
		}
	}, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireParentReauth(ctx, actor); err != nil {
			return nil, err
		}
		child, err := h.svc.UpdateChildSchoolGrade(ctx, actor, in.ChildID, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrOTPRequired), errors.Is(err, ErrParentOnly), errors.Is(err, ErrSchoolManaged):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrNoLinkedChild), errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "update child school/grade failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		out := &struct {
			Body struct {
				Child ChildProfile `json:"child"`
			}
		}{}
		out.Body.Child = child
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-get-digest-preferences",
		Method:      http.MethodGet,
		Path:        "/api/v1/profile/digest-preferences",
		Summary:     "Get authenticated parent's weekly progress digest preferences",
		Tags:        []string{"Parent"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *AuthIn) (*struct{ Body WeeklyDigestPreferences }, error) {
		actor, _, err := h.resolvePrincipal(ctx, *in)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireUnlockedParent(actor); err != nil {
			return nil, err
		}
		prefs, err := h.svc.GetDigestPreferences(ctx, actor)
		if err != nil {
			return nil, lookupError(ctx, err)
		}
		return &struct{ Body WeeklyDigestPreferences }{Body: prefs}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-update-digest-preferences",
		Method:      http.MethodPatch,
		Path:        "/api/v1/profile/digest-preferences",
		Summary:     "Update authenticated parent's weekly progress digest preferences",
		Tags:        []string{"Parent"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body UpdateWeeklyDigestPreferencesInput
	}) (*struct{ Body WeeklyDigestPreferences }, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent account required")
		}
		if err := h.requireParentReauth(ctx, actor); err != nil {
			return nil, err
		}
		prefs, err := h.svc.UpdateDigestPreferences(ctx, actor, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrParentOnly):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "update digest preferences failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		return &struct{ Body WeeklyDigestPreferences }{Body: prefs}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "parent-digest-unsubscribe-post",
		Method:      http.MethodPost,
		Path:        "/api/v1/parent/digest/unsubscribe",
		Summary:     "1-click unauthenticated unsubscribe from weekly parent progress digest",
		Tags:        []string{"Parent"},
	}, func(ctx context.Context, in *struct {
		Token   string `query:"token"`
		RawBody []byte `contentType:"application/x-www-form-urlencoded"`
	}) (*struct{ Body UnsubscribeResult }, error) {
		// RFC 8058 and the confirmation form carry the token in the URL.
		// Existing API clients send a JSON body instead.
		token := in.Token
		if token == "" {
			var body struct {
				Token string `json:"token"`
			}
			if err := json.Unmarshal(in.RawBody, &body); err != nil {
				return nil, huma.Error400BadRequest(ErrUnsubscribeTokenInvalid.Error())
			}
			token = body.Token
		}
		res, err := h.svc.UnsubscribeByToken(ctx, token)
		if err != nil {
			if errors.Is(err, ErrUnsubscribeTokenInvalid) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			slog.ErrorContext(ctx, "digest unsubscribe failed", "err", err)
			return nil, huma.Error500InternalServerError("internal error")
		}
		return &struct{ Body UnsubscribeResult }{Body: res}, nil
	})

	// Document both encodings after registration so Huma leaves form bytes
	// untouched instead of applying JSON validation to every content type.
	post := api.OpenAPI().Paths["/api/v1/parent/digest/unsubscribe"].Post
	form := &huma.MediaType{Schema: &huma.Schema{Type: "object", Properties: map[string]*huma.Schema{
		"List-Unsubscribe": {Type: "string", Enum: []any{"One-Click"}},
	}}}
	post.RequestBody.Content = map[string]*huma.MediaType{
		"application/json": {Schema: &huma.Schema{Type: "object", Properties: map[string]*huma.Schema{
			"token": {Type: "string"},
		}, Required: []string{"token"}}},
		"application/x-www-form-urlencoded": form,
		"multipart/form-data":               form,
	}

	huma.Register(api, huma.Operation{
		OperationID: "parent-digest-unsubscribe-get",
		Method:      http.MethodGet,
		Path:        "/api/v1/parent/digest/unsubscribe",
		Summary:     "Confirm unsubscribe from the weekly parent progress digest",
		Tags:        []string{"Parent"},
		Responses:   map[string]*huma.Response{"200": {Description: "Unsubscribe confirmation", Content: map[string]*huma.MediaType{"text/html": {Schema: &huma.Schema{Type: "string"}}}}},
	}, func(_ context.Context, _ *struct {
		Token string `query:"token" required:"true"`
	}) (*digestConfirmation, error) {
		// A form without an action posts to the current URL, retaining the token
		// without reflecting it in the page or opting out link scanners.
		return &digestConfirmation{
			ContentType:    "text/html; charset=utf-8",
			CacheControl:   "no-store",
			ReferrerPolicy: "no-referrer",
			Body: []byte(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PlanetLogi</title><h1>PlanetLogi</h1>
<form method="POST"><button type="submit" name="List-Unsubscribe" value="One-Click">Unsubscribe from weekly digests<br><span lang="id">Berhenti berlangganan ringkasan mingguan</span></button></form></html>`),
		}, nil
	})
}

type digestConfirmation struct {
	ContentType    string `header:"Content-Type"`
	CacheControl   string `header:"Cache-Control"`
	ReferrerPolicy string `header:"Referrer-Policy"`
	Body           []byte
}
