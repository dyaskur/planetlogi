package school

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

const (
	// SystemActorUUID is used for audit_logs entries created by scripted CLI runs
	// when no explicit --actor-id UUID is provided.
	SystemActorUUID = "00000000-0000-0000-0000-000000000000"

	staffTempPasswordAlphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	defaultCountryCode        = "ID"
	defaultRolloverMonth      = 7
	defaultRolloverDay        = 1
	maxLicenseSeats           = 1000000
)

// AdminSchoolMember represents a staff member attached to a school.
// It intentionally contains no credential or password fields.
type AdminSchoolMember struct {
	UserID      string    `json:"userId"`
	Email       string    `json:"email"`
	DisplayName string    `json:"displayName"`
	Role        string    `json:"role"`
	CreatedAt   time.Time `json:"createdAt"`
}

// AdminSchoolSummary is returned by GET /api/v1/admin/schools.
type AdminSchoolSummary struct {
	ID             string              `json:"id"`
	Name           string              `json:"name"`
	CountryCode    string              `json:"countryCode"`
	Timezone       string              `json:"timezone"`
	RolloverMonth  int                 `json:"rolloverMonth"`
	RolloverDay    int                 `json:"rolloverDay"`
	LicenseSeats   int                 `json:"licenseSeats"`
	ClassroomCount int                 `json:"classroomCount"`
	StudentCount   int                 `json:"studentCount"`
	StaffCount     int                 `json:"staffCount"`
	Staff          []AdminSchoolMember `json:"staff"`
	CreatedAt      time.Time           `json:"createdAt"`
}

// CreateSchoolInput defines the payload for onboarding a new school.
type CreateSchoolInput struct {
	Name          string `json:"name"`
	CountryCode   string `json:"countryCode,omitempty"`
	Timezone      string `json:"timezone,omitempty"`
	RolloverMonth int    `json:"rolloverMonth,omitempty"`
	RolloverDay   int    `json:"rolloverDay,omitempty"`
	LicenseSeats  int    `json:"licenseSeats,omitempty"`
}

// UpsertSchoolMemberInput defines the payload for creating or attaching a staff account.
type UpsertSchoolMemberInput struct {
	Email       string `json:"email"`
	DisplayName string `json:"displayName,omitempty"`
	Role        string `json:"role"`
}

// SchoolMemberResult is returned once when adding or attaching a school staff member.
// TempPassword is set ONLY when CreatedNew is true and is never persisted or returned on reads.
type SchoolMemberResult struct {
	SchoolID     string    `json:"schoolId"`
	UserID       string    `json:"userId"`
	Email        string    `json:"email"`
	DisplayName  string    `json:"displayName"`
	Role         string    `json:"role"`
	CreatedNew   bool      `json:"createdNew"`
	TempPassword string    `json:"tempPassword,omitempty"`
	CreatedAt    time.Time `json:"createdAt"`
}

// OnboardingAuditLog captures an append-only audit entry in memory mode for tests.
type OnboardingAuditLog struct {
	ActorID    string         `json:"actorId"`
	ActorRole  string         `json:"actorRole"`
	Action     string         `json:"action"`
	EntityType string         `json:"entityType"`
	EntityID   string         `json:"entityId"`
	Diff       map[string]any `json:"diff"`
	CreatedAt  time.Time      `json:"createdAt"`
}

type onboardingUser struct {
	id           string
	email        string
	displayName  string
	role         string
	passwordHash string
	createdAt    time.Time
}

func (s *Service) effectiveBcryptCost() int {
	s.mu.Lock()
	cost := s.bcryptCost
	s.mu.Unlock()
	if cost < bcrypt.MinCost || cost > bcrypt.MaxCost {
		return bcrypt.DefaultCost
	}
	return cost
}

func generateStaffTempPassword() (string, error) {
	maxIdx := big.NewInt(int64(len(staffTempPasswordAlphabet)))
	var b strings.Builder
	b.WriteString("pl-")
	for i := 0; i < 12; i++ {
		n, err := rand.Int(rand.Reader, maxIdx)
		if err != nil {
			return "", err
		}
		b.WriteByte(staffTempPasswordAlphabet[n.Int64()])
	}
	return b.String(), nil
}

func normalizeAndValidateCreateSchool(in CreateSchoolInput) (CreateSchoolInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	nameLen := utf8.RuneCountInString(in.Name)
	if nameLen < 2 || nameLen > 120 {
		return in, fmt.Errorf("%w: school name must be between 2 and 120 characters", ErrInvalidInput)
	}

	in.CountryCode = strings.ToUpper(strings.TrimSpace(in.CountryCode))
	if in.CountryCode == "" {
		in.CountryCode = defaultCountryCode
	}
	if len(in.CountryCode) != 2 ||
		in.CountryCode[0] < 'A' || in.CountryCode[0] > 'Z' ||
		in.CountryCode[1] < 'A' || in.CountryCode[1] > 'Z' {
		return in, fmt.Errorf("%w: countryCode must be a 2-letter ISO code", ErrInvalidInput)
	}

	in.Timezone = strings.TrimSpace(in.Timezone)
	if in.Timezone == "" {
		in.Timezone = DefaultTimezone
	}
	if _, err := time.LoadLocation(in.Timezone); err != nil {
		return in, fmt.Errorf("%w: timezone %q is not a valid IANA timezone", ErrInvalidInput, in.Timezone)
	}

	if in.RolloverMonth == 0 {
		in.RolloverMonth = defaultRolloverMonth
	}
	if in.RolloverMonth < 1 || in.RolloverMonth > 12 {
		return in, fmt.Errorf("%w: rolloverMonth must be between 1 and 12", ErrInvalidInput)
	}

	if in.RolloverDay == 0 {
		in.RolloverDay = defaultRolloverDay
	}
	if in.RolloverDay < 1 || in.RolloverDay > 28 {
		return in, fmt.Errorf("%w: rolloverDay must be between 1 and 28", ErrInvalidInput)
	}

	if in.LicenseSeats < 0 || in.LicenseSeats > maxLicenseSeats {
		return in, fmt.Errorf("%w: licenseSeats must be between 0 and %d", ErrInvalidInput, maxLicenseSeats)
	}
	return in, nil
}

func normalizeAndValidateEmail(raw string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(raw))
	if email == "" || len(email) > 254 || strings.ContainsAny(email, " \t\r\n") {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	at := strings.IndexByte(email, '@')
	if at <= 0 || at != strings.LastIndexByte(email, '@') {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	domain := email[at+1:]
	if len(domain) < 3 || !strings.Contains(domain, ".") || strings.HasPrefix(domain, ".") || strings.HasSuffix(domain, ".") {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	return email, nil
}

func normalizeAndValidateMemberRole(raw string) (string, error) {
	role := strings.ToUpper(strings.TrimSpace(raw))
	if role != string(auth.RoleSchoolAdmin) && role != string(auth.RoleTeacher) {
		return "", fmt.Errorf("%w: role must be SCHOOL_ADMIN or TEACHER", ErrInvalidInput)
	}
	return role, nil
}

func normalizeActorUUID(actorID string) string {
	trimmed := strings.TrimSpace(actorID)
	if reqguard.IsUUID(trimmed) {
		return trimmed
	}
	return SystemActorUUID
}

// AuditLogsForTest returns a copy of recorded in-memory onboarding audit entries.
func (s *Service) AuditLogsForTest() []OnboardingAuditLog {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]OnboardingAuditLog, len(s.onboardingAuditLogs))
	copy(out, s.onboardingAuditLogs)
	return out
}

// ListAdminSchoolsContext returns all schools with classroom, student, and staff counts.
// Requires ADMIN role.
func (s *Service) ListAdminSchoolsContext(ctx context.Context, role string) ([]AdminSchoolSummary, error) {
	if role != string(auth.RoleAdmin) {
		return nil, ErrForbiddenSchool
	}
	if s.pool != nil {
		return s.listAdminSchoolsPG(ctx)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]AdminSchoolSummary, 0, len(s.schools))
	for _, meta := range s.schools {
		if meta == nil {
			continue
		}
		classCount := 0
		studentCount := 0
		for _, cls := range s.classes {
			if cls.SchoolID == meta.id {
				classCount++
				for _, st := range cls.Students {
					if !st.Alumni {
						studentCount++
					}
				}
			}
		}
		staff := make([]AdminSchoolMember, 0)
		for k, memberRole := range s.memberships {
			if k.schoolID != meta.id {
				continue
			}
			m := AdminSchoolMember{
				UserID:      k.userID,
				Role:        memberRole,
				DisplayName: k.userID,
				CreatedAt:   meta.createdAt,
			}
			if u, ok := s.onboardingUsers[k.userID]; ok && u != nil {
				m.Email = u.email
				m.DisplayName = u.displayName
				m.CreatedAt = u.createdAt
			}
			staff = append(staff, m)
		}
		sort.Slice(staff, func(i, j int) bool {
			if staff[i].Role != staff[j].Role {
				return staff[i].Role < staff[j].Role
			}
			return staff[i].Email < staff[j].Email
		})
		cc := meta.countryCode
		if cc == "" {
			cc = defaultCountryCode
		}
		out = append(out, AdminSchoolSummary{
			ID:             meta.id,
			Name:           meta.name,
			CountryCode:    cc,
			Timezone:       meta.timezone,
			RolloverMonth:  meta.rolloverMonth,
			RolloverDay:    meta.rolloverDay,
			LicenseSeats:   meta.licenseSeats,
			ClassroomCount: classCount,
			StudentCount:   studentCount,
			StaffCount:     len(staff),
			Staff:          staff,
			CreatedAt:      meta.createdAt,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

func (s *Service) listAdminSchoolsPG(ctx context.Context) ([]AdminSchoolSummary, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT s.id::text,
		       s.name,
		       s.country_code,
		       s.timezone,
		       s.academic_rollover_month::int,
		       s.academic_rollover_day::int,
		       s.license_seats::int,
		       s.created_at,
		       COALESCE((SELECT COUNT(*)::int FROM classrooms c WHERE c.school_id = s.id), 0),
		       COALESCE((SELECT COUNT(*)::int FROM student_profiles sp WHERE sp.school_id = s.id AND sp.is_alumni = FALSE), 0),
		       COALESCE((SELECT COUNT(*)::int FROM school_memberships sm WHERE sm.school_id = s.id), 0)
		FROM schools s
		ORDER BY LOWER(s.name) ASC, s.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	schools := make([]AdminSchoolSummary, 0)
	idxByID := make(map[string]int)
	for rows.Next() {
		var sc AdminSchoolSummary
		if err := rows.Scan(
			&sc.ID, &sc.Name, &sc.CountryCode, &sc.Timezone,
			&sc.RolloverMonth, &sc.RolloverDay, &sc.LicenseSeats, &sc.CreatedAt,
			&sc.ClassroomCount, &sc.StudentCount, &sc.StaffCount,
		); err != nil {
			return nil, err
		}
		sc.Staff = []AdminSchoolMember{}
		idxByID[sc.ID] = len(schools)
		schools = append(schools, sc)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(schools) == 0 {
		return schools, nil
	}

	mRows, err := s.pool.Query(ctx, `
		SELECT sm.school_id::text,
		       sm.user_id::text,
		       COALESCE(ua.email, ''),
		       ua.display_name,
		       sm.role,
		       sm.created_at
		FROM school_memberships sm
		JOIN user_accounts ua ON ua.id = sm.user_id
		ORDER BY sm.role ASC, LOWER(COALESCE(ua.email, '')) ASC, ua.display_name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer mRows.Close()

	for mRows.Next() {
		var schoolID string
		var m AdminSchoolMember
		if err := mRows.Scan(&schoolID, &m.UserID, &m.Email, &m.DisplayName, &m.Role, &m.CreatedAt); err != nil {
			return nil, err
		}
		if idx, ok := idxByID[schoolID]; ok {
			schools[idx].Staff = append(schools[idx].Staff, m)
		}
	}
	if err := mRows.Err(); err != nil {
		return nil, err
	}
	return schools, nil
}

// CreateSchoolContext creates a new school with validated timezone and rollover config,
// enforcing case-insensitive unique school names and recording an append-only audit log.
func (s *Service) CreateSchoolContext(ctx context.Context, actorID, role string, in CreateSchoolInput) (AdminSchoolSummary, error) {
	if role != string(auth.RoleAdmin) {
		return AdminSchoolSummary{}, ErrForbiddenSchool
	}
	clean, err := normalizeAndValidateCreateSchool(in)
	if err != nil {
		return AdminSchoolSummary{}, err
	}
	if s.pool != nil {
		return s.createSchoolPG(ctx, actorID, role, clean)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, existing := range s.schools {
		if existing != nil && strings.EqualFold(existing.name, clean.Name) {
			return AdminSchoolSummary{}, fmt.Errorf("%w: school named %q already exists", ErrSchoolConflict, clean.Name)
		}
	}
	now := s.currentTime().UTC()
	id := uuid.NewString()
	meta := &schoolMeta{
		id:            id,
		name:          clean.Name,
		countryCode:   clean.CountryCode,
		timezone:      clean.Timezone,
		rolloverMonth: clean.RolloverMonth,
		rolloverDay:   clean.RolloverDay,
		licenseSeats:  clean.LicenseSeats,
		createdAt:     now,
	}
	s.schools[id] = meta
	s.onboardingAuditLogs = append(s.onboardingAuditLogs, OnboardingAuditLog{
		ActorID:    normalizeActorUUID(actorID),
		ActorRole:  role,
		Action:     "ADMIN_SCHOOL_CREATED",
		EntityType: "SCHOOL",
		EntityID:   id,
		Diff: map[string]any{
			"name":          clean.Name,
			"countryCode":   clean.CountryCode,
			"timezone":      clean.Timezone,
			"rolloverMonth": clean.RolloverMonth,
			"rolloverDay":   clean.RolloverDay,
			"licenseSeats":  clean.LicenseSeats,
		},
		CreatedAt: now,
	})
	return AdminSchoolSummary{
		ID:            id,
		Name:          clean.Name,
		CountryCode:   clean.CountryCode,
		Timezone:      clean.Timezone,
		RolloverMonth: clean.RolloverMonth,
		RolloverDay:   clean.RolloverDay,
		LicenseSeats:  clean.LicenseSeats,
		Staff:         []AdminSchoolMember{},
		CreatedAt:     now,
	}, nil
}

func (s *Service) createSchoolPG(ctx context.Context, actorID, role string, clean CreateSchoolInput) (AdminSchoolSummary, error) {
	var out AdminSchoolSummary
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var dupID string
		err := tx.QueryRow(ctx, `
			SELECT id::text FROM schools WHERE LOWER(name) = LOWER($1) LIMIT 1
		`, clean.Name).Scan(&dupID)
		if err == nil {
			return fmt.Errorf("%w: school named %q already exists", ErrSchoolConflict, clean.Name)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		err = tx.QueryRow(ctx, `
			INSERT INTO schools (name, country_code, timezone, academic_rollover_month, academic_rollover_day, license_seats)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id::text, name, country_code, timezone, academic_rollover_month::int, academic_rollover_day::int, license_seats::int, created_at
		`, clean.Name, clean.CountryCode, clean.Timezone, clean.RolloverMonth, clean.RolloverDay, clean.LicenseSeats).Scan(
			&out.ID, &out.Name, &out.CountryCode, &out.Timezone,
			&out.RolloverMonth, &out.RolloverDay, &out.LicenseSeats, &out.CreatedAt,
		)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return fmt.Errorf("%w: school named %q already exists", ErrSchoolConflict, clean.Name)
			}
			return err
		}
		out.Staff = []AdminSchoolMember{}

		diffRaw, err := json.Marshal(map[string]any{
			"name":          out.Name,
			"countryCode":   out.CountryCode,
			"timezone":      out.Timezone,
			"rolloverMonth": out.RolloverMonth,
			"rolloverDay":   out.RolloverDay,
			"licenseSeats":  out.LicenseSeats,
		})
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
			VALUES ($1::uuid, $2, 'ADMIN_SCHOOL_CREATED', 'SCHOOL', $3, $4::jsonb)
		`, normalizeActorUUID(actorID), role, out.ID, diffRaw)
		return err
	})
	if err != nil {
		return AdminSchoolSummary{}, err
	}
	return out, nil
}

// AddSchoolMemberContext creates or attaches a SCHOOL_ADMIN or TEACHER account to a school.
// When creating a new account, a bcrypt-hashed one-time temporary password is generated and
// returned once in TempPassword; it is never logged, stored in plaintext, or returned on reads.
func (s *Service) AddSchoolMemberContext(ctx context.Context, actorID, role, schoolID string, in UpsertSchoolMemberInput) (SchoolMemberResult, error) {
	if role != string(auth.RoleAdmin) {
		return SchoolMemberResult{}, ErrForbiddenSchool
	}
	schoolID = strings.TrimSpace(schoolID)
	email, err := normalizeAndValidateEmail(in.Email)
	if err != nil {
		return SchoolMemberResult{}, err
	}
	memberRole, err := normalizeAndValidateMemberRole(in.Role)
	if err != nil {
		return SchoolMemberResult{}, err
	}
	displayName := strings.TrimSpace(in.DisplayName)
	if displayName != "" && utf8.RuneCountInString(displayName) > 100 {
		return SchoolMemberResult{}, fmt.Errorf("%w: displayName must be at most 100 characters", ErrInvalidInput)
	}
	if s.pool != nil {
		return s.addSchoolMemberPG(ctx, actorID, role, schoolID, email, displayName, memberRole)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	canonicalID := s.canonicalSchoolIDLocked(schoolID)
	meta, ok := s.schools[canonicalID]
	if !ok || meta == nil {
		return SchoolMemberResult{}, ErrSchoolNotFound
	}
	var existing *onboardingUser
	for _, u := range s.onboardingUsers {
		if strings.EqualFold(u.email, email) {
			existing = u
			break
		}
	}
	now := s.currentTime().UTC()
	var res SchoolMemberResult
	if existing != nil {
		if existing.role != memberRole {
			return SchoolMemberResult{}, fmt.Errorf("%w: email already belongs to a %s account", ErrMemberConflict, existing.role)
		}
		mk := membershipKey{schoolID: canonicalID, userID: existing.id}
		if _, exists := s.memberships[mk]; exists {
			return SchoolMemberResult{}, fmt.Errorf("%w: user is already a member of this school", ErrMemberConflict)
		}
		s.memberships[mk] = memberRole
		res = SchoolMemberResult{
			SchoolID:    canonicalID,
			UserID:      existing.id,
			Email:       existing.email,
			DisplayName: existing.displayName,
			Role:        memberRole,
			CreatedNew:  false,
			CreatedAt:   now,
		}
	} else {
		if utf8.RuneCountInString(displayName) < 2 {
			return SchoolMemberResult{}, fmt.Errorf("%w: displayName must be between 2 and 100 characters for a new account", ErrInvalidInput)
		}
		tempPW, err := generateStaffTempPassword()
		if err != nil {
			return SchoolMemberResult{}, err
		}
		cost := s.bcryptCost
		if cost < bcrypt.MinCost || cost > bcrypt.MaxCost {
			cost = bcrypt.DefaultCost
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(tempPW), cost)
		if err != nil {
			return SchoolMemberResult{}, err
		}
		uid := uuid.NewString()
		u := &onboardingUser{
			id:           uid,
			email:        email,
			displayName:  displayName,
			role:         memberRole,
			passwordHash: string(hash),
			createdAt:    now,
		}
		s.onboardingUsers[uid] = u
		s.memberships[membershipKey{schoolID: canonicalID, userID: uid}] = memberRole
		res = SchoolMemberResult{
			SchoolID:     canonicalID,
			UserID:       uid,
			Email:        email,
			DisplayName:  displayName,
			Role:         memberRole,
			CreatedNew:   true,
			TempPassword: tempPW,
			CreatedAt:    now,
		}
	}
	s.onboardingAuditLogs = append(s.onboardingAuditLogs, OnboardingAuditLog{
		ActorID:    normalizeActorUUID(actorID),
		ActorRole:  role,
		Action:     "ADMIN_SCHOOL_MEMBER_ADDED",
		EntityType: "SCHOOL_MEMBERSHIP",
		EntityID:   canonicalID + ":" + res.UserID,
		Diff: map[string]any{
			"schoolId":   canonicalID,
			"userId":     res.UserID,
			"email":      res.Email,
			"role":       res.Role,
			"createdNew": res.CreatedNew,
		},
		CreatedAt: now,
	})
	return res, nil
}

func (s *Service) addSchoolMemberPG(ctx context.Context, actorID, role, schoolID, email, displayName, memberRole string) (SchoolMemberResult, error) {
	if !reqguard.IsUUID(schoolID) {
		return SchoolMemberResult{}, ErrSchoolNotFound
	}
	cost := s.effectiveBcryptCost()
	var out SchoolMemberResult

	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var schoolTZ string
		err := tx.QueryRow(ctx, `
			SELECT timezone FROM schools WHERE id = $1::uuid
		`, schoolID).Scan(&schoolTZ)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSchoolNotFound
		}
		if err != nil {
			return err
		}

		var existingID, existingRole, existingDisplayName string
		err = tx.QueryRow(ctx, `
			SELECT id::text, role, display_name
			FROM user_accounts
			WHERE LOWER(email) = LOWER($1)
			LIMIT 1
		`, email).Scan(&existingID, &existingRole, &existingDisplayName)

		createdNew := false
		var tempPW string
		var userID, finalDisplayName string
		var createdAt time.Time

		switch {
		case errors.Is(err, pgx.ErrNoRows):
			if utf8.RuneCountInString(displayName) < 2 {
				return fmt.Errorf("%w: displayName must be between 2 and 100 characters for a new account", ErrInvalidInput)
			}
			tempPW, err = generateStaffTempPassword()
			if err != nil {
				return err
			}
			hash, err := bcrypt.GenerateFromPassword([]byte(tempPW), cost)
			if err != nil {
				return err
			}
			err = tx.QueryRow(ctx, `
				INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
				VALUES ($1, $2, $3, $4, FALSE, 'en', $5)
				RETURNING id::text
			`, memberRole, email, displayName, string(hash), schoolTZ).Scan(&userID)
			if err != nil {
				var pgErr *pgconn.PgError
				if errors.As(err, &pgErr) && pgErr.Code == "23505" {
					return fmt.Errorf("%w: account with email %q already exists", ErrMemberConflict, email)
				}
				return err
			}
			finalDisplayName = displayName
			createdNew = true
		case err != nil:
			return err
		default:
			if existingRole != memberRole {
				return fmt.Errorf("%w: email already belongs to a %s account", ErrMemberConflict, existingRole)
			}
			userID = existingID
			finalDisplayName = existingDisplayName
		}

		err = tx.QueryRow(ctx, `
			INSERT INTO school_memberships (school_id, user_id, role)
			VALUES ($1::uuid, $2::uuid, $3)
			RETURNING created_at
		`, schoolID, userID, memberRole).Scan(&createdAt)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return fmt.Errorf("%w: user is already a member of this school", ErrMemberConflict)
			}
			return err
		}

		diffRaw, err := json.Marshal(map[string]any{
			"schoolId":   schoolID,
			"userId":     userID,
			"email":      email,
			"role":       memberRole,
			"createdNew": createdNew,
		})
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
			VALUES ($1::uuid, $2, 'ADMIN_SCHOOL_MEMBER_ADDED', 'SCHOOL_MEMBERSHIP', $3, $4::jsonb)
		`, normalizeActorUUID(actorID), role, schoolID+":"+userID, diffRaw); err != nil {
			return err
		}

		out = SchoolMemberResult{
			SchoolID:     schoolID,
			UserID:       userID,
			Email:        email,
			DisplayName:  finalDisplayName,
			Role:         memberRole,
			CreatedNew:   createdNew,
			TempPassword: tempPW,
			CreatedAt:    createdAt,
		}
		return nil
	})
	if err != nil {
		return SchoolMemberResult{}, err
	}
	return out, nil
}

// RevokeSchoolMemberContext removes a staff membership link from a school and records an audit entry.
func (s *Service) RevokeSchoolMemberContext(ctx context.Context, actorID, role, schoolID, userID string) error {
	if role != string(auth.RoleAdmin) {
		return ErrForbiddenSchool
	}
	schoolID = strings.TrimSpace(schoolID)
	userID = strings.TrimSpace(userID)
	if schoolID == "" || userID == "" {
		return ErrMemberNotFound
	}
	if s.pool != nil {
		return s.revokeSchoolMemberPG(ctx, actorID, role, schoolID, userID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	canonicalID := s.canonicalSchoolIDLocked(schoolID)
	if _, ok := s.schools[canonicalID]; !ok {
		return ErrSchoolNotFound
	}
	mk := membershipKey{schoolID: canonicalID, userID: userID}
	memberRole, exists := s.memberships[mk]
	if !exists {
		return ErrMemberNotFound
	}
	delete(s.memberships, mk)
	for _, cls := range s.classes {
		if s.canonicalSchoolIDLocked(cls.SchoolID) == canonicalID && cls.TeacherID == userID {
			cls.TeacherID = ""
		}
	}
	s.onboardingAuditLogs = append(s.onboardingAuditLogs, OnboardingAuditLog{
		ActorID:    normalizeActorUUID(actorID),
		ActorRole:  role,
		Action:     "ADMIN_SCHOOL_MEMBER_REVOKED",
		EntityType: "SCHOOL_MEMBERSHIP",
		EntityID:   canonicalID + ":" + userID,
		Diff: map[string]any{
			"schoolId": canonicalID,
			"userId":   userID,
			"role":     memberRole,
		},
		CreatedAt: s.currentTime().UTC(),
	})
	return nil
}

func (s *Service) revokeSchoolMemberPG(ctx context.Context, actorID, role, schoolID, userID string) error {
	if !reqguard.IsUUID(schoolID) {
		return ErrSchoolNotFound
	}
	if !reqguard.IsUUID(userID) {
		return ErrMemberNotFound
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schools WHERE id = $1::uuid)`, schoolID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return ErrSchoolNotFound
		}

		var removedRole string
		err := tx.QueryRow(ctx, `
			DELETE FROM school_memberships
			WHERE school_id = $1::uuid AND user_id = $2::uuid
			RETURNING role
		`, schoolID, userID).Scan(&removedRole)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrMemberNotFound
		}
		if err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			UPDATE classrooms
			SET teacher_id = NULL
			WHERE school_id = $1::uuid AND teacher_id = $2::uuid
		`, schoolID, userID); err != nil {
			return err
		}

		diffRaw, err := json.Marshal(map[string]any{
			"schoolId": schoolID,
			"userId":   userID,
			"role":     removedRole,
		})
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
			VALUES ($1::uuid, $2, 'ADMIN_SCHOOL_MEMBER_REVOKED', 'SCHOOL_MEMBERSHIP', $3, $4::jsonb)
		`, normalizeActorUUID(actorID), role, schoolID+":"+userID, diffRaw)
		return err
	})
}

func (h *Handler) resolveAdmin(ctx context.Context, in authIn) (string, string, error) {
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if h.authSvc == nil || tok == "" {
		return "", "", huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return "", "", huma.Error401Unauthorized("authentication required")
		}
		return "", "", huma.Error503ServiceUnavailable("unable to verify session")
	}
	if p.Role != auth.RoleAdmin {
		return "", "", huma.Error403Forbidden("admin required")
	}
	return p.ID, string(p.Role), nil
}

func (h *Handler) registerAdminOnboardingRoutes(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "admin-list-schools",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/schools",
		Summary:     "List all schools with classroom, student, and staff counts (ADMIN only)",
		Tags:        []string{"Admin Schools"},
	}, func(ctx context.Context, in *struct {
		AuthIn
	}) (*struct {
		Body struct {
			Schools []AdminSchoolSummary `json:"schools"`
		}
	}, error) {
		_, role, err := h.resolveAdmin(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		schools, err := h.svc.ListAdminSchoolsContext(ctx, role)
		if err != nil {
			return nil, mapServiceError(err, "unable to load schools")
		}
		out := &struct {
			Body struct {
				Schools []AdminSchoolSummary `json:"schools"`
			}
		}{}
		out.Body.Schools = schools
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "admin-create-school",
		Method:        http.MethodPost,
		Path:          "/api/v1/admin/schools",
		DefaultStatus: http.StatusCreated,
		Summary:       "Create a new school for B2B onboarding (ADMIN only)",
		Tags:          []string{"Admin Schools"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body CreateSchoolInput
	}) (*struct{ Body AdminSchoolSummary }, error) {
		actorID, role, err := h.resolveAdmin(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		created, err := h.svc.CreateSchoolContext(ctx, actorID, role, in.Body)
		if err != nil {
			return nil, mapServiceError(err, "unable to create school")
		}
		return &struct{ Body AdminSchoolSummary }{Body: created}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "admin-add-school-member",
		Method:        http.MethodPost,
		Path:          "/api/v1/admin/schools/{schoolId}/members",
		DefaultStatus: http.StatusCreated,
		Summary:       "Create or attach a SCHOOL_ADMIN or TEACHER account to a school (ADMIN only)",
		Tags:          []string{"Admin Schools"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		SchoolID string `path:"schoolId"`
		Body     UpsertSchoolMemberInput
	}) (*struct{ Body SchoolMemberResult }, error) {
		actorID, role, err := h.resolveAdmin(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		res, err := h.svc.AddSchoolMemberContext(ctx, actorID, role, in.SchoolID, in.Body)
		if err != nil {
			return nil, mapServiceError(err, "unable to add school member")
		}
		return &struct{ Body SchoolMemberResult }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "admin-revoke-school-member",
		Method:        http.MethodDelete,
		Path:          "/api/v1/admin/schools/{schoolId}/members/{userId}",
		DefaultStatus: http.StatusNoContent,
		Summary:       "Revoke a staff membership from a school (ADMIN only)",
		Tags:          []string{"Admin Schools"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		SchoolID string `path:"schoolId"`
		UserID   string `path:"userId"`
	}) (*struct{}, error) {
		actorID, role, err := h.resolveAdmin(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.svc.RevokeSchoolMemberContext(ctx, actorID, role, in.SchoolID, in.UserID); err != nil {
			return nil, mapServiceError(err, "unable to revoke school member")
		}
		return nil, nil
	})
}
