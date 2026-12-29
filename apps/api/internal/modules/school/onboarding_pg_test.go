package school_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

func TestAdminSchoolOnboardingPG(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	t.Cleanup(pool.Close)

	svc := school.NewServiceWithPG(pool)
	suffix := uuid.NewString()[:8]
	schoolName := fmt.Sprintf("PlanetLogi Onboarding Test %s", suffix)
	adminEmail := fmt.Sprintf("onboard-adm-%s@example.test", suffix)
	teacherEmail := fmt.Sprintf("onboard-tch-%s@example.test", suffix)
	actorID := school.SystemActorUUID

	var createdSchoolID string
	var createdAdminID, createdTeacherID, classroomID string
	t.Cleanup(func() {
		cleanCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if classroomID != "" {
			_, _ = pool.Exec(cleanCtx, `DELETE FROM classrooms WHERE id = $1::uuid`, classroomID)
		}
		if createdSchoolID != "" {
			_, _ = pool.Exec(cleanCtx, `DELETE FROM school_memberships WHERE school_id = $1::uuid`, createdSchoolID)
			_, _ = pool.Exec(cleanCtx, `DELETE FROM audit_logs WHERE entity_id LIKE $1`, createdSchoolID+"%")
			_, _ = pool.Exec(cleanCtx, `DELETE FROM schools WHERE id = $1::uuid`, createdSchoolID)
		}
		for _, uid := range []string{createdAdminID, createdTeacherID} {
			if uid != "" {
				_, _ = pool.Exec(cleanCtx, `DELETE FROM user_accounts WHERE id = $1::uuid`, uid)
			}
		}
	})

	created, err := svc.CreateSchoolContext(ctx, actorID, string(auth.RoleAdmin), school.CreateSchoolInput{
		Name:          schoolName,
		CountryCode:   "ID",
		Timezone:      "Asia/Jakarta",
		RolloverMonth: 7,
		RolloverDay:   1,
		LicenseSeats:  150,
	})
	if err != nil {
		t.Fatalf("CreateSchoolContext failed: %v", err)
	}
	createdSchoolID = created.ID

	// Case-insensitive duplicate name must conflict.
	if _, err := svc.CreateSchoolContext(ctx, actorID, string(auth.RoleAdmin), school.CreateSchoolInput{
		Name:          strings.ToUpper(schoolName),
		CountryCode:   "ID",
		Timezone:      "Asia/Jakarta",
		RolloverMonth: 7,
		RolloverDay:   1,
		LicenseSeats:  50,
	}); !errors.Is(err, school.ErrSchoolConflict) {
		t.Fatalf("expected ErrSchoolConflict for duplicate school name, got %v", err)
	}

	// Provision SCHOOL_ADMIN and verify bcrypt password hash matches temp password.
	adm, err := svc.AddSchoolMemberContext(ctx, actorID, string(auth.RoleAdmin), createdSchoolID, school.UpsertSchoolMemberInput{
		Email:       adminEmail,
		DisplayName: "Admin Tester",
		Role:        string(auth.RoleSchoolAdmin),
	})
	if err != nil {
		t.Fatalf("AddSchoolMemberContext SCHOOL_ADMIN failed: %v", err)
	}
	createdAdminID = adm.UserID
	if !adm.CreatedNew || adm.TempPassword == "" {
		t.Fatalf("expected CreatedNew with TempPassword, got %+v", adm)
	}
	var hash string
	if err := pool.QueryRow(ctx, `SELECT password_hash FROM user_accounts WHERE id = $1::uuid`, adm.UserID).Scan(&hash); err != nil {
		t.Fatalf("query admin password_hash: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(adm.TempPassword)); err != nil {
		t.Fatalf("temp password does not match stored bcrypt hash: %v", err)
	}

	// Provision TEACHER and verify duplicate/incompatible role conflicts.
	tch, err := svc.AddSchoolMemberContext(ctx, actorID, string(auth.RoleAdmin), createdSchoolID, school.UpsertSchoolMemberInput{
		Email:       teacherEmail,
		DisplayName: "Teacher Tester",
		Role:        string(auth.RoleTeacher),
	})
	if err != nil {
		t.Fatalf("AddSchoolMemberContext TEACHER failed: %v", err)
	}
	createdTeacherID = tch.UserID
	if _, err := svc.AddSchoolMemberContext(ctx, actorID, string(auth.RoleAdmin), createdSchoolID, school.UpsertSchoolMemberInput{
		Email: teacherEmail,
		Role:  string(auth.RoleTeacher),
	}); !errors.Is(err, school.ErrMemberConflict) {
		t.Fatalf("expected ErrMemberConflict for duplicate membership, got %v", err)
	}
	if _, err := svc.AddSchoolMemberContext(ctx, actorID, string(auth.RoleAdmin), createdSchoolID, school.UpsertSchoolMemberInput{
		Email: teacherEmail,
		Role:  string(auth.RoleSchoolAdmin),
	}); !errors.Is(err, school.ErrMemberConflict) {
		t.Fatalf("expected ErrMemberConflict for incompatible role, got %v", err)
	}

	// Assign a classroom to the teacher so we can verify revoke clears teacher_id (CWE-863).
	if err := pool.QueryRow(ctx, `
		INSERT INTO classrooms (school_id, teacher_id, name, grade, academic_year)
		VALUES ($1::uuid, $2::uuid, 'Test Class 4A', 4, 2026)
		RETURNING id::text
	`, createdSchoolID, createdTeacherID).Scan(&classroomID); err != nil {
		t.Fatalf("insert test classroom: %v", err)
	}

	// Audit logs must never contain plaintext temp passwords.
	var leakCount int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE entity_id LIKE $1 AND (diff_json::text LIKE $2 OR diff_json::text LIKE $3)
	`, createdSchoolID+"%", "%"+adm.TempPassword+"%", "%"+tch.TempPassword+"%").Scan(&leakCount); err != nil {
		t.Fatalf("query audit_logs hygiene: %v", err)
	}
	if leakCount != 0 {
		t.Fatalf("found %d audit_logs entries leaking plaintext temp password", leakCount)
	}

	// ListAdminSchoolsContext returns counts and no secret fields.
	schools, err := svc.ListAdminSchoolsContext(ctx, string(auth.RoleAdmin))
	if err != nil {
		t.Fatalf("ListAdminSchoolsContext failed: %v", err)
	}
	found := false
	for _, s := range schools {
		if s.ID == createdSchoolID {
			found = true
			if s.StaffCount != 2 || s.ClassroomCount != 1 {
				t.Fatalf("unexpected counts for onboarded school: %+v", s)
			}
		}
	}
	if !found {
		t.Fatalf("onboarded school %s not found in ListAdminSchoolsContext", createdSchoolID)
	}

	// Revoking teacher membership must also clear classrooms.teacher_id.
	if err := svc.RevokeSchoolMemberContext(ctx, actorID, string(auth.RoleAdmin), createdSchoolID, createdTeacherID); err != nil {
		t.Fatalf("RevokeSchoolMemberContext failed: %v", err)
	}
	var assignedTeacher *string
	if err := pool.QueryRow(ctx, `SELECT teacher_id::text FROM classrooms WHERE id = $1::uuid`, classroomID).Scan(&assignedTeacher); err != nil {
		t.Fatalf("query classroom teacher_id after revoke: %v", err)
	}
	if assignedTeacher != nil {
		t.Fatalf("expected classroom teacher_id to be cleared on revoke, got %q", *assignedTeacher)
	}
}
