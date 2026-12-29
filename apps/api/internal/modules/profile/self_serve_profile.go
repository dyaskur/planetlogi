package profile

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

var (
	// ErrSchoolManaged is returned when a parent tries to change school/grade for a student
	// enrolled in a school-managed roster (school_id or classroom_id is set).
	ErrSchoolManaged = errors.New("school and grade are managed by the school roster; please contact your school administrator")
)

const maxSelfReportedSchoolNameLen = 120

// UpdateChildSchoolGradeInput allows a parent to self-serve school name and grade updates
// for a parent-managed (non-school-enrolled) child profile.
type UpdateChildSchoolGradeInput struct {
	SchoolName *string `json:"schoolName,omitempty" maxLength:"120"`
	Grade      *int    `json:"grade,omitempty" minimum:"1" maximum:"6"`
	OTPCode    string  `json:"otpCode,omitempty"`
}

func validateSchoolGradeInput(in UpdateChildSchoolGradeInput) error {
	if in.SchoolName == nil && in.Grade == nil {
		return fmt.Errorf("%w: at least one of schoolName or grade is required", ErrInvalidInput)
	}
	if in.SchoolName != nil {
		trimmed := strings.TrimSpace(*in.SchoolName)
		if len([]rune(trimmed)) > maxSelfReportedSchoolNameLen {
			return fmt.Errorf("%w: schoolName must be at most %d characters", ErrInvalidInput, maxSelfReportedSchoolNameLen)
		}
	}
	if in.Grade != nil && (*in.Grade < 1 || *in.Grade > 6) {
		return fmt.Errorf("%w: grade must be between 1 and 6", ErrInvalidInput)
	}
	return nil
}

// UpdateChildSchoolGrade lets an authenticated parent update a linked parent-managed child's
// self_reported_school_name and grade. Respects OTP policy and blocks school-managed rosters
// with ErrSchoolManaged (HTTP 403). Syncs daily_orbit_prefs.grade and logs to audit_logs.
func (s *Service) UpdateChildSchoolGrade(ctx context.Context, actor auth.Principal, childID string, in UpdateChildSchoolGradeInput) (ChildProfile, error) {
	if actor.Role != auth.RoleParent {
		return ChildProfile{}, ErrParentOnly
	}
	if strings.TrimSpace(childID) == "" {
		return ChildProfile{}, fmt.Errorf("%w: childId is required", ErrInvalidInput)
	}
	if err := validateSchoolGradeInput(in); err != nil {
		return ChildProfile{}, err
	}
	resolvedID, err := s.resolveChildID(ctx, actor, childID)
	if err != nil {
		return ChildProfile{}, err
	}

	// Determine whether OTP is enabled before verifying code (also re-checked FOR UPDATE in PG tx).
	otpEnabled := actor.OTPEnabled
	if s.pool != nil && isUUID(actor.ID) {
		if err := s.pool.QueryRow(ctx, `SELECT otp_enabled FROM user_accounts WHERE id = $1::uuid`, actor.ID).Scan(&otpEnabled); err != nil {
			return ChildProfile{}, err
		}
	} else {
		s.mu.Lock()
		if b, ok := s.profiles[resolvedID]; ok {
			otpEnabled = b.Settings.OTPEnabled
		}
		s.mu.Unlock()
	}

	otpVerified := false
	if otpEnabled {
		if in.OTPCode == "" || s.authSvc == nil {
			return ChildProfile{}, ErrOTPRequired
		}
		if err := s.authSvc.VerifyParentOTP(ctx, actor, in.OTPCode); err != nil {
			return ChildProfile{}, ErrOTPRequired
		}
		otpVerified = true
	}

	if s.pool != nil && isUUID(resolvedID) {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return ChildProfile{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var otpNow bool
		var schoolID, classroomID, prevSchool *string
		var prevGrade int
		err = tx.QueryRow(ctx, `
			SELECT ua.otp_enabled, sp.school_id::text, sp.classroom_id::text,
			       sp.self_reported_school_name, sp.grade
			FROM student_profiles sp
			JOIN user_accounts ua ON ua.id = sp.parent_account_id
			WHERE sp.id = $1::uuid AND sp.parent_account_id = $2::uuid
			FOR UPDATE OF sp, ua
		`, resolvedID, actor.ID).Scan(&otpNow, &schoolID, &classroomID, &prevSchool, &prevGrade)
		if errors.Is(err, pgx.ErrNoRows) {
			return ChildProfile{}, ErrNoLinkedChild
		}
		if err != nil {
			return ChildProfile{}, err
		}
		if otpNow && !otpVerified {
			return ChildProfile{}, ErrOTPRequired
		}
		if schoolID != nil || classroomID != nil {
			return ChildProfile{}, ErrSchoolManaged
		}

		newSchool := prevSchool
		if in.SchoolName != nil {
			trimmed := strings.TrimSpace(*in.SchoolName)
			if trimmed == "" {
				newSchool = nil
			} else {
				newSchool = &trimmed
			}
		}
		newGrade := prevGrade
		if in.Grade != nil {
			newGrade = *in.Grade
		}

		if _, err := tx.Exec(ctx, `
			UPDATE student_profiles
			SET self_reported_school_name = $2,
			    grade = $3,
			    updated_at = NOW()
			WHERE id = $1::uuid
		`, resolvedID, newSchool, newGrade); err != nil {
			return ChildProfile{}, fmt.Errorf("update child school and grade: %w", err)
		}

		if newGrade != prevGrade {
			if _, err := tx.Exec(ctx, `
				UPDATE daily_orbit_prefs
				SET grade = $2, updated_at = NOW()
				WHERE student_id = $1::uuid
			`, resolvedID, newGrade); err != nil {
				return ChildProfile{}, fmt.Errorf("sync daily orbit grade: %w", err)
			}
		}

		beforeSchool := ""
		if prevSchool != nil {
			beforeSchool = *prevSchool
		}
		afterSchool := ""
		if newSchool != nil {
			afterSchool = *newSchool
		}
		diffBytes, _ := json.Marshal(map[string]any{
			"before": map[string]any{"schoolName": beforeSchool, "grade": prevGrade},
			"after":  map[string]any{"schoolName": afterSchool, "grade": newGrade},
		})
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
			VALUES ($1::uuid, $2, 'PARENT_UPDATE_CHILD_SCHOOL_GRADE', 'student_profile', $3, $4::jsonb)
		`, actor.ID, string(actor.Role), resolvedID, diffBytes); err != nil {
			return ChildProfile{}, fmt.Errorf("record school/grade audit log: %w", err)
		}

		if err := tx.Commit(ctx); err != nil {
			return ChildProfile{}, err
		}
		bundle, err := s.loadBundlePG(ctx, resolvedID)
		if err != nil {
			return ChildProfile{}, err
		}
		return bundle.Child, nil
	}

	// In-memory path (unit tests & demo mode)
	s.mu.Lock()
	defer s.mu.Unlock()
	b := s.getOrCreateLocked(resolvedID)
	if b.Child.IsSchoolManaged {
		return ChildProfile{}, ErrSchoolManaged
	}
	if in.SchoolName != nil {
		trimmed := strings.TrimSpace(*in.SchoolName)
		b.Child.SelfReportedSchoolName = trimmed
		b.Child.SchoolName = trimmed
	}
	if in.Grade != nil {
		b.Child.Grade = *in.Grade
	}
	if added := s.memChildren[actor.ID]; len(added) > 0 {
		for i := range added {
			if added[i].StudentID == resolvedID {
				added[i].SelfReportedSchoolName = b.Child.SelfReportedSchoolName
				added[i].SchoolName = b.Child.SchoolName
				added[i].Grade = b.Child.Grade
			}
		}
	}
	return b.Child, nil
}
