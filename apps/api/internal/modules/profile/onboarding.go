package profile

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

var (
	ErrStudentOnly           = errors.New("student account required for profile check")
	ErrSchoolManagedLock     = errors.New("school-enrolled students cannot change their assigned school or grade")
	ErrProfileAlreadyChecked = errors.New("grade and school can only be confirmed once by the student; ask a parent to update settings")
)

var validCurriculumCodes = map[string]bool{
	"KURIKULUM_MERDEKA": true,
	"SINGAPORE_MOE":     true,
	"CAMBRIDGE_0096":    true,
	"CHALLENGING_MATHS": true,
	"HOTS_WHEEL":        true,
	"EXPLORER_SERIES":   true,
}

// ProfileCheckInput is the payload for the first-login Quick Profile Check endpoint.
type ProfileCheckInput struct {
	SchoolName         string   `json:"schoolName,omitempty" maxLength:"120"`
	Grade              *int     `json:"grade,omitempty" minimum:"1" maximum:"6"`
	PreferredLocale    string   `json:"preferredLocale,omitempty" enum:"en,id"`
	ActiveCurricula    []string `json:"activeCurricula,omitempty"`
	CompleteOnboarding bool     `json:"completeOnboarding,omitempty"`
}

// ProfileCheckResponse echoes the persisted student profile state after confirmation.
type ProfileCheckResponse struct {
	StudentID             string     `json:"studentId"`
	SchoolName            string     `json:"schoolName"`
	SchoolManaged         bool       `json:"schoolManaged"`
	Grade                 int        `json:"grade"`
	PreferredLocale       string     `json:"preferredLocale"`
	ActiveCurricula       []string   `json:"activeCurricula"`
	ProfileCheckedAt      *time.Time `json:"profileCheckedAt,omitempty"`
	OnboardingCompletedAt *time.Time `json:"onboardingCompletedAt,omitempty"`
}

func validateProfileCheckInput(in ProfileCheckInput) ([]string, error) {
	if in.Grade != nil && (*in.Grade < 1 || *in.Grade > 6) {
		return nil, fmt.Errorf("%w: grade must be between 1 and 6", ErrInvalidInput)
	}
	if in.PreferredLocale != "" && in.PreferredLocale != "en" && in.PreferredLocale != "id" {
		return nil, fmt.Errorf("%w: preferredLocale must be en or id", ErrInvalidInput)
	}
	var cleanedCurricula []string
	if in.ActiveCurricula != nil {
		if len(in.ActiveCurricula) == 0 {
			return nil, fmt.Errorf("%w: at least one active curriculum is required", ErrInvalidInput)
		}
		if len(in.ActiveCurricula) > maxCurricula {
			return nil, fmt.Errorf("%w: at most %d curricula", ErrInvalidInput, maxCurricula)
		}
		seen := make(map[string]bool, len(in.ActiveCurricula))
		cleanedCurricula = make([]string, 0, len(in.ActiveCurricula))
		for _, raw := range in.ActiveCurricula {
			code := strings.TrimSpace(raw)
			if !validCurriculumCodes[code] {
				return nil, fmt.Errorf("%w: unsupported curriculum code %q", ErrInvalidInput, code)
			}
			if !seen[code] {
				seen[code] = true
				cleanedCurricula = append(cleanedCurricula, code)
			}
		}
	}
	return cleanedCurricula, nil
}

// ConfirmProfileCheck persists a student's first-login profile check (or repeat confirmation).
// School-enrolled students keep their school and grade read-only: attempting to alter either
// returns ErrSchoolManagedLock while still allowing locale and curricula preferences to be saved.
func (s *Service) ConfirmProfileCheck(ctx context.Context, actor auth.Principal, in ProfileCheckInput) (ProfileCheckResponse, error) {
	if actor.Role != auth.RoleStudent {
		return ProfileCheckResponse{}, ErrStudentOnly
	}
	cleanedCurricula, err := validateProfileCheckInput(in)
	if err != nil {
		return ProfileCheckResponse{}, err
	}
	studentID := actor.ID
	if studentID == "" {
		return ProfileCheckResponse{}, ErrProfileNotFound
	}

	if s.pool != nil && isUUID(studentID) {
		return s.confirmProfileCheckPG(ctx, studentID, in, cleanedCurricula)
	}
	return s.confirmProfileCheckMem(studentID, in, cleanedCurricula)
}

func (s *Service) confirmProfileCheckPG(ctx context.Context, studentID string, in ProfileCheckInput, cleanedCurricula []string) (ProfileCheckResponse, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return ProfileCheckResponse{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currentGrade int
	var currentLocale string
	var schoolID, classroomID, rosterSchoolName, selfSchoolName string
	var dailyRaw []byte
	var checkedAt, completedAt *time.Time
	err = tx.QueryRow(ctx, `
		SELECT sp.grade, sp.preferred_locale, COALESCE(sp.school_id::text, ''), COALESCE(sp.classroom_id::text, ''),
		       COALESCE(sc.name, ''), COALESCE(sp.self_reported_school_name, ''),
		       sp.active_daily_curricula_by_subject,
		       sp.profile_checked_at, sp.onboarding_completed_at
		FROM student_profiles sp
		LEFT JOIN schools sc ON sc.id = sp.school_id
		WHERE sp.id = $1::uuid
		FOR UPDATE OF sp
	`, studentID).Scan(&currentGrade, &currentLocale, &schoolID, &classroomID, &rosterSchoolName, &selfSchoolName, &dailyRaw, &checkedAt, &completedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProfileCheckResponse{}, ErrProfileNotFound
	}
	if err != nil {
		return ProfileCheckResponse{}, err
	}

	schoolManaged := schoolID != "" || classroomID != ""
	trimmedSchool := strings.TrimSpace(in.SchoolName)
	nextSchoolName := rosterSchoolName
	if nextSchoolName == "" {
		nextSchoolName = selfSchoolName
	}
	nextSelfSchool := selfSchoolName
	if schoolManaged {
		if in.Grade != nil && *in.Grade != currentGrade {
			return ProfileCheckResponse{}, ErrSchoolManagedLock
		}
		if trimmedSchool != "" && !strings.EqualFold(trimmedSchool, strings.TrimSpace(rosterSchoolName)) {
			return ProfileCheckResponse{}, ErrSchoolManagedLock
		}
	} else if checkedAt != nil {
		if in.Grade != nil && *in.Grade != currentGrade {
			return ProfileCheckResponse{}, ErrProfileAlreadyChecked
		}
		if trimmedSchool != "" && !strings.EqualFold(trimmedSchool, strings.TrimSpace(nextSchoolName)) {
			return ProfileCheckResponse{}, ErrProfileAlreadyChecked
		}
	} else if trimmedSchool != "" {
		nextSelfSchool = trimmedSchool
		nextSchoolName = trimmedSchool
	}

	nextGrade := currentGrade
	if !schoolManaged && checkedAt == nil && in.Grade != nil {
		nextGrade = *in.Grade
	}
	nextLocale := currentLocale
	if in.PreferredLocale != "" {
		nextLocale = in.PreferredLocale
	}

	var nextDaily map[string][]string
	if len(dailyRaw) > 0 {
		if err := json.Unmarshal(dailyRaw, &nextDaily); err != nil {
			return ProfileCheckResponse{}, fmt.Errorf("decode active curricula: %w", err)
		}
	}
	if nextDaily == nil {
		nextDaily = map[string][]string{}
	}
	activeCurricula := nextDaily["math"]
	if len(cleanedCurricula) > 0 {
		activeCurricula = cleanedCurricula
		nextDaily["math"] = cleanedCurricula
	}
	dailyJSON, err := json.Marshal(nextDaily)
	if err != nil {
		return ProfileCheckResponse{}, fmt.Errorf("encode active curricula: %w", err)
	}

	err = tx.QueryRow(ctx, `
		UPDATE student_profiles
		SET grade = $2,
		    preferred_locale = $3,
		    active_daily_curricula_by_subject = $4::jsonb,
		    self_reported_school_name = NULLIF($6, ''),
		    profile_checked_at = COALESCE(profile_checked_at, NOW()),
		    onboarding_completed_at = CASE
		        WHEN $5::boolean THEN COALESCE(onboarding_completed_at, NOW())
		        ELSE onboarding_completed_at
		    END,
		    updated_at = NOW()
		WHERE id = $1::uuid
		RETURNING profile_checked_at, onboarding_completed_at
	`, studentID, nextGrade, nextLocale, dailyJSON, in.CompleteOnboarding, nextSelfSchool).Scan(&checkedAt, &completedAt)
	if err != nil {
		return ProfileCheckResponse{}, fmt.Errorf("persist profile check: %w", err)
	}

	if len(cleanedCurricula) > 0 {
		curriculaJSON, err := json.Marshal(cleanedCurricula)
		if err != nil {
			return ProfileCheckResponse{}, fmt.Errorf("encode daily orbit curricula: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE daily_orbit_prefs
			SET active_curricula = $2::jsonb, updated_at = NOW()
			WHERE student_id = $1::uuid
		`, studentID, curriculaJSON); err != nil {
			return ProfileCheckResponse{}, fmt.Errorf("sync daily orbit curricula: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return ProfileCheckResponse{}, err
	}

	return ProfileCheckResponse{
		StudentID:             studentID,
		SchoolName:            nextSchoolName,
		SchoolManaged:         schoolManaged,
		Grade:                 nextGrade,
		PreferredLocale:       nextLocale,
		ActiveCurricula:       activeCurricula,
		ProfileCheckedAt:      checkedAt,
		OnboardingCompletedAt: completedAt,
	}, nil
}

func (s *Service) confirmProfileCheckMem(studentID string, in ProfileCheckInput, cleanedCurricula []string) (ProfileCheckResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	b := s.getOrCreateLocked(studentID)
	schoolManaged := b.Child.SchoolManaged || b.Child.SchoolID != "" || b.Child.ClassroomID != ""
	trimmedSchool := strings.TrimSpace(in.SchoolName)

	if schoolManaged {
		if in.Grade != nil && *in.Grade != b.Child.Grade {
			return ProfileCheckResponse{}, ErrSchoolManagedLock
		}
		if trimmedSchool != "" && !strings.EqualFold(trimmedSchool, strings.TrimSpace(b.Child.SchoolName)) {
			return ProfileCheckResponse{}, ErrSchoolManagedLock
		}
	} else if b.Child.ProfileCheckedAt != nil {
		if in.Grade != nil && *in.Grade != b.Child.Grade {
			return ProfileCheckResponse{}, ErrProfileAlreadyChecked
		}
		if trimmedSchool != "" && !strings.EqualFold(trimmedSchool, strings.TrimSpace(b.Child.SchoolName)) {
			return ProfileCheckResponse{}, ErrProfileAlreadyChecked
		}
	} else {
		if in.Grade != nil {
			b.Child.Grade = *in.Grade
		}
		if trimmedSchool != "" {
			b.Child.SchoolName = trimmedSchool
		}
	}

	if in.PreferredLocale != "" {
		b.Settings.Language = in.PreferredLocale
	}
	if len(cleanedCurricula) > 0 {
		out := make([]string, len(cleanedCurricula))
		copy(out, cleanedCurricula)
		b.Settings.DailyOrbitCurricula = out
	}

	now := time.Now().UTC()
	if b.Child.ProfileCheckedAt == nil {
		b.Child.ProfileCheckedAt = &now
	}
	if in.CompleteOnboarding && b.Child.OnboardingCompletedAt == nil {
		done := now
		b.Child.OnboardingCompletedAt = &done
	}

	curriculaCopy := make([]string, len(b.Settings.DailyOrbitCurricula))
	copy(curriculaCopy, b.Settings.DailyOrbitCurricula)
	return ProfileCheckResponse{
		StudentID:             studentID,
		SchoolName:            b.Child.SchoolName,
		SchoolManaged:         schoolManaged,
		Grade:                 b.Child.Grade,
		PreferredLocale:       b.Settings.Language,
		ActiveCurricula:       curriculaCopy,
		ProfileCheckedAt:      b.Child.ProfileCheckedAt,
		OnboardingCompletedAt: b.Child.OnboardingCompletedAt,
	}, nil
}

// ProfileCheckLaterDays is how long "later" holds, on every device.
const ProfileCheckLaterDays = 14

// ProfileCheckLaterResponse says until when the profile check stays closed.
type ProfileCheckLaterResponse struct {
	ProfileCheckLaterUntil time.Time `json:"profileCheckLaterUntil"`
}

// PostponeProfileCheck stores "later" with the account, so the student is not
// asked again on another device. A repeated call keeps the date that still holds.
func (s *Service) PostponeProfileCheck(ctx context.Context, actor auth.Principal) (ProfileCheckLaterResponse, error) {
	if actor.Role != auth.RoleStudent {
		return ProfileCheckLaterResponse{}, ErrStudentOnly
	}
	if s.pool == nil || !isUUID(actor.ID) {
		return ProfileCheckLaterResponse{ProfileCheckLaterUntil: time.Now().UTC().AddDate(0, 0, ProfileCheckLaterDays)}, nil
	}
	var out ProfileCheckLaterResponse
	err := s.pool.QueryRow(ctx, `
		UPDATE student_profiles
		SET profile_check_later_until = CASE
			WHEN profile_check_later_until > NOW() THEN profile_check_later_until
			ELSE NOW() + make_interval(days => $2)
		END
		WHERE id = $1::uuid
		RETURNING profile_check_later_until
	`, actor.ID, ProfileCheckLaterDays).Scan(&out.ProfileCheckLaterUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProfileCheckLaterResponse{}, ErrProfileNotFound
	}
	return out, err
}

func (h *Handler) registerProfileCheckRoute(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "profile-check-later",
		Method:      http.MethodPost,
		Path:        "/api/v1/profile/check/later",
		Summary:     "Postpone the student's profile check on every device",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *AuthIn) (*struct{ Body ProfileCheckLaterResponse }, error) {
		actor, _, err := h.resolvePrincipal(ctx, *in)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		res, err := h.svc.PostponeProfileCheck(ctx, actor)
		switch {
		case errors.Is(err, ErrStudentOnly):
			return nil, huma.Error403Forbidden("student account required")
		case errors.Is(err, ErrProfileNotFound):
			return nil, huma.Error404NotFound(err.Error())
		case err != nil:
			slog.ErrorContext(ctx, "postpone profile check failed", "err", err)
			return nil, huma.Error500InternalServerError("internal error")
		}
		return &struct{ Body ProfileCheckLaterResponse }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "profile-check",
		Method:      http.MethodPost,
		Path:        "/api/v1/profile/check",
		Summary:     "Confirm or update student first-login profile check (locale, curricula, and grade/school if not school-managed)",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body ProfileCheckInput
	}) (*struct{ Body ProfileCheckResponse }, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if actor.Role != auth.RoleStudent {
			return nil, huma.Error403Forbidden("student account required")
		}
		res, err := h.svc.ConfirmProfileCheck(ctx, actor, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrStudentOnly), errors.Is(err, ErrSchoolManagedLock), errors.Is(err, ErrProfileAlreadyChecked):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "profile check failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		return &struct{ Body ProfileCheckResponse }{Body: res}, nil
	})
}
