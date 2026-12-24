package school

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/AICSbench/planetlogi/apps/api/internal/platform/reqguard"
)

type StudentCredentialResult struct {
	StudentID           string    `json:"studentId"`
	Username            string    `json:"username"`
	TempPassword        string    `json:"tempPassword"`
	DisplayName         string    `json:"displayName"`
	MaskedName          string    `json:"maskedName"`
	Grade               int       `json:"grade"`
	Alumni              bool      `json:"alumni"`
	AccountProvisioned  bool      `json:"accountProvisioned"`
	CredentialVersion   int       `json:"credentialVersion"`
	CredentialRotatedAt time.Time `json:"credentialRotatedAt"`
}

// ReissueStudentCredentialContext regenerates a one-time temporary password for an
// existing student account without changing the username or student identity.
// The plaintext password is returned once and never persisted; only its bcrypt hash
// and rotation metadata are stored transactionally with an audit record.
func (s *Service) ReissueStudentCredentialContext(ctx context.Context, actorID, role, classID, studentID string) (StudentCredentialResult, error) {
	classID = strings.TrimSpace(classID)
	studentID = strings.TrimSpace(studentID)
	if studentID == "" {
		return StudentCredentialResult{}, ErrStudentNotFound
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return StudentCredentialResult{}, err
		}
		return s.reissueStudentCredentialPG(ctx, actorID, role, classID, studentID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return StudentCredentialResult{}, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return StudentCredentialResult{}, err
	}
	for _, st := range cls.Students {
		if st.StudentID != studentID {
			continue
		}
		tempPW, err := generateTempPassword()
		if err != nil {
			return StudentCredentialResult{}, err
		}
		rotatedAt := s.currentTime().UTC()
		return StudentCredentialResult{
			StudentID:           st.StudentID,
			Username:            st.Username,
			TempPassword:        tempPW,
			DisplayName:         st.DisplayName,
			MaskedName:          st.MaskedName,
			Grade:               st.Grade,
			Alumni:              st.Alumni,
			AccountProvisioned:  st.AccountProvisioned,
			CredentialVersion:   1,
			CredentialRotatedAt: rotatedAt,
		}, nil
	}
	return StudentCredentialResult{}, ErrStudentNotFound
}

func (s *Service) reissueStudentCredentialPG(ctx context.Context, actorID, role, classID, studentID string) (StudentCredentialResult, error) {
	if !reqguard.IsUUID(classID) {
		return StudentCredentialResult{}, ErrClassNotFound
	}
	if !reqguard.IsUUID(studentID) {
		return StudentCredentialResult{}, ErrStudentNotFound
	}
	s.mu.Lock()
	cost := s.bcryptCost
	s.mu.Unlock()
	if cost < bcrypt.MinCost || cost > bcrypt.MaxCost {
		cost = bcrypt.DefaultCost
	}

	var out StudentCredentialResult
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		cls, err := s.loadAndAuthorizeClassPG(ctx, tx, actorID, role, classID, true)
		if err != nil {
			return err
		}
		var username, displayName, maskedName string
		var grade, versionBefore int
		var alumni bool
		err = tx.QueryRow(ctx, `
			SELECT sp.login_id, sp.first_name, sp.masked_display_name,
			       sp.grade::int, sp.is_alumni, sp.credential_version
			FROM student_profiles sp
			WHERE sp.id = $1::uuid
			  AND sp.classroom_id = $2::uuid
			  AND sp.school_id = $3::uuid
			FOR UPDATE
		`, studentID, cls.id, cls.schoolID).Scan(
			&username, &displayName, &maskedName, &grade, &alumni, &versionBefore,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrStudentNotFound
		}
		if err != nil {
			return err
		}
		tempPW, err := generateTempPassword()
		if err != nil {
			return err
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(tempPW), cost)
		if err != nil {
			return err
		}
		now := s.currentTime().UTC()
		var actorPtr *string
		if reqguard.IsUUID(actorID) {
			actorPtr = &actorID
		}
		var rotatedBy any
		if actorPtr != nil {
			rotatedBy = *actorPtr
		}
		if _, err := tx.Exec(ctx, `
			UPDATE student_profiles
			SET password_hash = $2,
			    credential_version = credential_version + 1,
			    credential_rotated_at = $3,
			    credential_rotated_by = $4::uuid,
			    updated_at = NOW()
			WHERE id = $1::uuid
		`, studentID, string(hash), now, rotatedBy); err != nil {
			return err
		}
		if actorPtr != nil {
			diffRaw, err := json.Marshal(map[string]any{
				"schoolId":          cls.schoolID,
				"classroomId":       cls.id,
				"username":          username,
				"credentialVersion": versionBefore + 1,
			})
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
				VALUES ($1::uuid, $2, 'SCHOOL_STUDENT_CREDENTIAL_REISSUED', 'STUDENT', $3, $4::jsonb)
			`, actorID, role, studentID, diffRaw); err != nil {
				return err
			}
		}
		out = StudentCredentialResult{
			StudentID:           studentID,
			Username:            username,
			TempPassword:        tempPW,
			DisplayName:         displayName,
			MaskedName:          maskedName,
			Grade:               grade,
			Alumni:              alumni,
			AccountProvisioned:  true,
			CredentialVersion:   versionBefore + 1,
			CredentialRotatedAt: now,
		}
		return nil
	})
	if err != nil {
		return StudentCredentialResult{}, err
	}
	return out, nil
}
