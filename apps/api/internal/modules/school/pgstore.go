package school

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

type pgClassRow struct {
	id            string
	schoolID      string
	schoolName    string
	name          string
	grade         int
	teacherID     string
	academicYear  int
	rolloverMonth int
	rolloverDay   int
	timezone      string
}

type preparedStudent struct {
	row          parsedCSVRow
	loginID      string
	tempPassword string
	passwordHash string
	crewCode     string
	maskedName   string
	prepareErr   error
}

// teacherAssignmentState mirrors assignments.assignmentState in phase2_state.
type teacherAssignmentState struct {
	Records map[string]teacherAssignmentDTO `json:"records"`
}

type teacherItemSpecDTO struct {
	TemplateCode     string `json:"templateCode"`
	GeneratorVersion int    `json:"generatorVersion,omitempty"`
	Seed             int64  `json:"seed"`
}

type teacherAssignmentDTO struct {
	ID             string                    `json:"id"`
	StudentID      string                    `json:"studentId"`
	Title          string                    `json:"title"`
	AssignedByRole string                    `json:"assignedByRole"`
	AssignedByName string                    `json:"assignedByName"`
	AcademicYear   int                       `json:"academicYear"`
	DueDate        string                    `json:"dueDate"`
	RewardAC       int                       `json:"rewardAc"`
	Items          []teacherItemSpecDTO      `json:"items"`
	Submitted      map[int]map[string]string `json:"submitted"`
	Correct        map[int]bool              `json:"correct"`
	Completed      bool                      `json:"completed"`
	Rewarded       bool                      `json:"rewarded"`
	RequestID      string                    `json:"requestId,omitempty"`
}

func deterministicSeed(key string, index int) int64 {
	const offset = 1469598103934665603
	const prime = 1099511628211
	h := uint64(offset)
	for _, r := range key {
		h ^= uint64(r)
		h *= prime
	}
	return int64(h&0x0fffffffffffffff) + int64((index+1)*7919)
}

func (s *Service) pgMemberSchools(ctx context.Context, q interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}, userID, role string) ([]string, error) {
	if !reqguard.IsUUID(userID) {
		return nil, nil
	}
	rows, err := q.Query(ctx, `
		SELECT school_id::text
		FROM school_memberships
		WHERE user_id = $1::uuid AND role = $2
		ORDER BY school_id
	`, userID, role)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]string, 0)
	for rows.Next() {
		var sid string
		if err := rows.Scan(&sid); err != nil {
			return nil, err
		}
		out = append(out, sid)
	}
	return out, rows.Err()
}

func containsSchoolID(slice []string, target string) bool {
	for _, v := range slice {
		if strings.EqualFold(v, target) {
			return true
		}
	}
	return false
}

func (s *Service) authorizeSchoolAccessPG(ctx context.Context, q interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}, actorID, role, schoolID string) error {
	switch role {
	case string(auth.RoleAdmin):
		return nil
	case string(auth.RoleSchoolAdmin):
		schools, err := s.pgMemberSchools(ctx, q, actorID, string(auth.RoleSchoolAdmin))
		if err != nil {
			return err
		}
		if len(schools) == 0 || !containsSchoolID(schools, schoolID) {
			return ErrForbiddenSchool
		}
		return nil
	default:
		return ErrForbiddenSchool
	}
}

func (s *Service) loadAndAuthorizeClassPG(ctx context.Context, q interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}, actorID, role, classID string, forUpdate bool) (pgClassRow, error) {
	if !reqguard.IsUUID(classID) {
		return pgClassRow{}, ErrClassNotFound
	}
	lockClause := ""
	if forUpdate {
		lockClause = " FOR UPDATE OF c"
	}
	var row pgClassRow
	var teacherID *string
	err := q.QueryRow(ctx, `
		SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
		       c.teacher_id::text, c.academic_year::int,
		       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
		FROM classrooms c
		JOIN schools sc ON sc.id = c.school_id
		WHERE c.id = $1::uuid`+lockClause, classID).Scan(
		&row.id, &row.schoolID, &row.schoolName, &row.name, &row.grade,
		&teacherID, &row.academicYear,
		&row.rolloverMonth, &row.rolloverDay, &row.timezone,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return pgClassRow{}, ErrClassNotFound
	}
	if err != nil {
		return pgClassRow{}, err
	}
	if teacherID != nil {
		row.teacherID = *teacherID
	}

	switch role {
	case string(auth.RoleAdmin):
		return row, nil
	case string(auth.RoleSchoolAdmin):
		if err := s.authorizeSchoolAccessPG(ctx, q, actorID, role, row.schoolID); err != nil {
			return pgClassRow{}, err
		}
		return row, nil
	case string(auth.RoleTeacher):
		if !reqguard.IsUUID(actorID) || !strings.EqualFold(row.teacherID, actorID) {
			return pgClassRow{}, ErrForbiddenClass
		}
		teacherSchools, err := s.pgMemberSchools(ctx, q, actorID, string(auth.RoleTeacher))
		if err != nil {
			return pgClassRow{}, err
		}
		if len(teacherSchools) > 0 && !containsSchoolID(teacherSchools, row.schoolID) {
			return pgClassRow{}, ErrForbiddenClass
		}
		return row, nil
	default:
		return pgClassRow{}, ErrForbiddenClass
	}
}

func (s *Service) listClassesPG(ctx context.Context, actorID, role, schoolIDFilter string) ([]Classroom, error) {
	if schoolIDFilter != "" && !reqguard.IsUUID(schoolIDFilter) {
		return nil, fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
	}
	var allowedSchools []string
	var filterTeacherID string
	switch role {
	case string(auth.RoleAdmin):
		// Platform admin may optionally filter by schoolId.
	case string(auth.RoleSchoolAdmin):
		schools, err := s.pgMemberSchools(ctx, s.pool, actorID, string(auth.RoleSchoolAdmin))
		if err != nil {
			return nil, err
		}
		if len(schools) == 0 {
			return nil, ErrForbiddenSchool
		}
		if schoolIDFilter != "" {
			if !containsSchoolID(schools, schoolIDFilter) {
				return nil, ErrForbiddenSchool
			}
			allowedSchools = []string{schoolIDFilter}
		} else {
			allowedSchools = schools
		}
	case string(auth.RoleTeacher):
		if !reqguard.IsUUID(actorID) {
			return []Classroom{}, nil
		}
		filterTeacherID = actorID
		teacherSchools, err := s.pgMemberSchools(ctx, s.pool, actorID, string(auth.RoleTeacher))
		if err != nil {
			return nil, err
		}
		if schoolIDFilter != "" {
			if len(teacherSchools) > 0 && !containsSchoolID(teacherSchools, schoolIDFilter) {
				return nil, ErrForbiddenSchool
			}
			allowedSchools = []string{schoolIDFilter}
		} else if len(teacherSchools) > 0 {
			allowedSchools = teacherSchools
		}
	default:
		return nil, ErrForbiddenClass
	}

	var rows pgx.Rows
	var err error
	switch {
	case filterTeacherID != "" && len(allowedSchools) > 0:
		rows, err = s.pool.Query(ctx, `
			SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
			       COALESCE(c.teacher_id::text, ''), c.academic_year::int,
			       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
			FROM classrooms c
			JOIN schools sc ON sc.id = c.school_id
			WHERE c.teacher_id = $1::uuid AND c.school_id = ANY($2::uuid[])
			ORDER BY c.academic_year DESC, c.grade ASC, c.name ASC, c.id ASC
		`, filterTeacherID, allowedSchools)
	case filterTeacherID != "":
		rows, err = s.pool.Query(ctx, `
			SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
			       COALESCE(c.teacher_id::text, ''), c.academic_year::int,
			       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
			FROM classrooms c
			JOIN schools sc ON sc.id = c.school_id
			WHERE c.teacher_id = $1::uuid
			ORDER BY c.academic_year DESC, c.grade ASC, c.name ASC, c.id ASC
		`, filterTeacherID)
	case len(allowedSchools) > 0:
		rows, err = s.pool.Query(ctx, `
			SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
			       COALESCE(c.teacher_id::text, ''), c.academic_year::int,
			       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
			FROM classrooms c
			JOIN schools sc ON sc.id = c.school_id
			WHERE c.school_id = ANY($1::uuid[])
			ORDER BY sc.name ASC, c.academic_year DESC, c.grade ASC, c.name ASC, c.id ASC
		`, allowedSchools)
	case schoolIDFilter != "":
		rows, err = s.pool.Query(ctx, `
			SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
			       COALESCE(c.teacher_id::text, ''), c.academic_year::int,
			       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
			FROM classrooms c
			JOIN schools sc ON sc.id = c.school_id
			WHERE c.school_id = $1::uuid
			ORDER BY c.academic_year DESC, c.grade ASC, c.name ASC, c.id ASC
		`, schoolIDFilter)
	default:
		rows, err = s.pool.Query(ctx, `
			SELECT c.id::text, c.school_id::text, sc.name, c.name, c.grade::int,
			       COALESCE(c.teacher_id::text, ''), c.academic_year::int,
			       sc.academic_rollover_month::int, sc.academic_rollover_day::int, sc.timezone
			FROM classrooms c
			JOIN schools sc ON sc.id = c.school_id
			ORDER BY sc.name ASC, c.academic_year DESC, c.grade ASC, c.name ASC, c.id ASC
		`)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := s.currentTime()
	classes := make([]Classroom, 0)
	classIDs := make([]string, 0)
	classIdx := make(map[string]int)
	for rows.Next() {
		var r pgClassRow
		if err := rows.Scan(&r.id, &r.schoolID, &r.schoolName, &r.name, &r.grade, &r.teacherID, &r.academicYear, &r.rolloverMonth, &r.rolloverDay, &r.timezone); err != nil {
			return nil, err
		}
		cls := Classroom{
			ID:           r.id,
			SchoolID:     r.schoolID,
			SchoolName:   r.schoolName,
			Name:         r.name,
			Grade:        r.grade,
			TeacherID:    r.teacherID,
			AcademicYear: r.academicYear,
			Students:     []StudentRosterItem{},
		}
		s.populateCalendarFields(&cls, schoolMeta{
			id:            r.schoolID,
			name:          r.schoolName,
			rolloverMonth: r.rolloverMonth,
			rolloverDay:   r.rolloverDay,
			timezone:      r.timezone,
		}, now)
		classIdx[cls.ID] = len(classes)
		classIDs = append(classIDs, cls.ID)
		classes = append(classes, cls)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(classIDs) == 0 {
		return classes, nil
	}

	sRows, err := s.pool.Query(ctx, `
		SELECT sp.classroom_id::text, sp.id::text, sp.login_id, sp.first_name, sp.masked_display_name,
		       sp.grade::int, sp.is_alumni,
		       COALESCE(w.total_sp, 0)::bigint,
		       COALESCE(ROUND(AVG(tss.proficiency_pct) FILTER (WHERE tss.recent_window_count > 0))::int, 0)
		FROM student_profiles sp
		LEFT JOIN student_wallets w ON w.student_id = sp.id
		LEFT JOIN training_skill_stats tss ON tss.student_id = sp.id
		WHERE sp.classroom_id = ANY($1::uuid[])
		GROUP BY sp.classroom_id, sp.id, sp.login_id, sp.first_name, sp.masked_display_name,
		         sp.grade, sp.is_alumni, w.total_sp
		ORDER BY sp.is_alumni ASC, sp.first_name ASC, sp.login_id ASC
	`, classIDs)
	if err != nil {
		return nil, err
	}
	defer sRows.Close()

	for sRows.Next() {
		var cid string
		var item StudentRosterItem
		if err := sRows.Scan(
			&cid, &item.StudentID, &item.Username, &item.DisplayName, &item.MaskedName,
			&item.Grade, &item.Alumni, &item.StarPoints, &item.MasteryPct,
		); err != nil {
			return nil, err
		}
		item.TempPassword = "" // Never expose passwords after initial creation.
		item.AccountProvisioned = true
		if idx, ok := classIdx[cid]; ok {
			classes[idx].Students = append(classes[idx].Students, item)
		}
	}
	if err := sRows.Err(); err != nil {
		return nil, err
	}
	return classes, nil
}

func (s *Service) createClassPG(ctx context.Context, actorID, role string, in CreateClassInput) (Classroom, error) {
	var created Classroom
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var schoolID string
		var targetTeacherID *string

		switch role {
		case string(auth.RoleAdmin):
			if in.SchoolID == "" {
				return fmt.Errorf("%w: schoolId is required", ErrInvalidInput)
			}
			if !reqguard.IsUUID(in.SchoolID) {
				return fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
			}
			schoolID = in.SchoolID
			if in.TeacherID != "" {
				if !reqguard.IsUUID(in.TeacherID) {
					return fmt.Errorf("%w: teacherId must be a valid UUID", ErrInvalidInput)
				}
				tid := in.TeacherID
				var exists bool
				if err := tx.QueryRow(ctx, `
					SELECT EXISTS (
						SELECT 1 FROM user_accounts ua
						JOIN school_memberships sm ON sm.user_id = ua.id
						WHERE ua.id = $1::uuid AND ua.role = 'TEACHER'
						  AND sm.school_id = $2::uuid AND sm.role = 'TEACHER'
					)
				`, tid, schoolID).Scan(&exists); err != nil {
					return err
				}
				if !exists {
					return ErrForbiddenSchool
				}
				targetTeacherID = &tid
			}
		case string(auth.RoleSchoolAdmin):
			schools, err := s.pgMemberSchools(ctx, tx, actorID, string(auth.RoleSchoolAdmin))
			if err != nil {
				return err
			}
			if len(schools) == 0 {
				return ErrForbiddenSchool
			}
			if in.SchoolID != "" {
				if !reqguard.IsUUID(in.SchoolID) {
					return fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
				}
				if !containsSchoolID(schools, in.SchoolID) {
					return ErrForbiddenSchool
				}
				schoolID = in.SchoolID
			} else if len(schools) == 1 {
				schoolID = schools[0]
			} else {
				return fmt.Errorf("%w: schoolId is required when administering multiple schools", ErrInvalidInput)
			}
			if in.TeacherID != "" {
				if !reqguard.IsUUID(in.TeacherID) {
					return fmt.Errorf("%w: teacherId must be a valid UUID", ErrInvalidInput)
				}
				tid := in.TeacherID
				var exists bool
				if err := tx.QueryRow(ctx, `
					SELECT EXISTS (
						SELECT 1 FROM user_accounts ua
						JOIN school_memberships sm ON sm.user_id = ua.id
						WHERE ua.id = $1::uuid AND ua.role = 'TEACHER'
						  AND sm.school_id = $2::uuid AND sm.role = 'TEACHER'
					)
				`, tid, schoolID).Scan(&exists); err != nil {
					return err
				}
				if !exists {
					return ErrForbiddenSchool
				}
				targetTeacherID = &tid
			}
		case string(auth.RoleTeacher):
			if in.TeacherID != "" && !strings.EqualFold(in.TeacherID, actorID) {
				return ErrForbiddenClass
			}
			if !reqguard.IsUUID(actorID) {
				return ErrForbiddenSchool
			}
			schools, err := s.pgMemberSchools(ctx, tx, actorID, string(auth.RoleTeacher))
			if err != nil {
				return err
			}
			if len(schools) == 0 {
				return ErrForbiddenSchool
			}
			if in.SchoolID != "" {
				if !reqguard.IsUUID(in.SchoolID) {
					return fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
				}
				if !containsSchoolID(schools, in.SchoolID) {
					return ErrForbiddenSchool
				}
				schoolID = in.SchoolID
			} else if len(schools) == 1 {
				schoolID = schools[0]
			} else {
				return fmt.Errorf("%w: schoolId is required when assigned to multiple schools", ErrInvalidInput)
			}
			tid := actorID
			targetTeacherID = &tid
		default:
			return ErrForbiddenSchool
		}

		var meta schoolMeta
		err := tx.QueryRow(ctx, `
			SELECT id::text, name, academic_rollover_month::int, academic_rollover_day::int, timezone
			FROM schools
			WHERE id = $1::uuid
		`, schoolID).Scan(&meta.id, &meta.name, &meta.rolloverMonth, &meta.rolloverDay, &meta.timezone)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSchoolNotFound
		}
		if err != nil {
			return err
		}

		now := s.currentTime()
		curYear, _, _ := CalendarAcademicYear(now, meta.timezone, meta.rolloverMonth, meta.rolloverDay)
		var cid string
		if err := tx.QueryRow(ctx, `
			INSERT INTO classrooms (school_id, teacher_id, name, grade, academic_year)
			VALUES ($1::uuid, $2::uuid, $3, $4, $5)
			RETURNING id::text
		`, schoolID, targetTeacherID, in.Name, in.Grade, curYear).Scan(&cid); err != nil {
			return err
		}

		tidStr := ""
		if targetTeacherID != nil {
			tidStr = *targetTeacherID
		}
		created = Classroom{
			ID:           cid,
			SchoolID:     meta.id,
			SchoolName:   meta.name,
			Name:         in.Name,
			Grade:        in.Grade,
			TeacherID:    tidStr,
			AcademicYear: curYear,
			Students:     []StudentRosterItem{},
		}
		s.populateCalendarFields(&created, meta, now)
		return nil
	})
	if err != nil {
		return Classroom{}, err
	}
	return created, nil
}

func (s *Service) importCSVPG(ctx context.Context, actorID, role, classID, csvContent string) (CSVImportReport, error) {
	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	// Authorize and read classroom defaults before doing CPU-bound bcrypt hashing.
	cls, err := s.loadAndAuthorizeClassPG(ctx, s.pool, actorID, role, classID, false)
	if err != nil {
		return CSVImportReport{}, err
	}
	totalRows, validRows, issues, err := parseCSVRowsContext(ctx, csvContent, cls.grade)
	if err != nil {
		return CSVImportReport{}, err
	}
	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	rep := CSVImportReport{
		ClassID:       cls.id,
		TotalRows:     totalRows,
		SkippedCount:  len(issues),
		CreatedPilots: make([]StudentRosterItem, 0, len(validRows)),
		Issues:        issues,
	}
	if len(validRows) == 0 {
		return rep, nil
	}

	s.mu.Lock()
	cost := s.bcryptCost
	s.mu.Unlock()

	prepared := make([]preparedStudent, len(validRows))
	workerCount := 1
	if len(validRows) > 8 {
		workerCount = 4
	}
	jobs := make(chan int, len(validRows))
	for i := range validRows {
		jobs <- i
	}
	close(jobs)

	var wg sync.WaitGroup
	for w := 0; w < workerCount; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				if ctx.Err() != nil {
					return
				}
				row := validRows[idx]
				loginID, lErr := generateLoginID(row.displayName)
				if lErr != nil {
					prepared[idx].prepareErr = lErr
					continue
				}
				tempPW, pErr := generateTempPassword()
				if pErr != nil {
					prepared[idx].prepareErr = pErr
					continue
				}
				hash, hErr := bcrypt.GenerateFromPassword([]byte(tempPW), cost)
				if hErr != nil {
					prepared[idx].prepareErr = hErr
					continue
				}
				crewCode, cErr := randomDigits(9)
				if cErr != nil {
					prepared[idx].prepareErr = cErr
					continue
				}
				prepared[idx] = preparedStudent{
					row:          row,
					loginID:      loginID,
					tempPassword: tempPW,
					passwordHash: string(hash),
					crewCode:     crewCode,
					maskedName:   maskName(row.displayName),
				}
			}
		}()
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	for _, p := range prepared {
		if p.prepareErr != nil {
			return CSVImportReport{}, p.prepareErr
		}
	}

	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	now := s.currentTime()
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		lockedCls, err := s.loadAndAuthorizeClassPG(ctx, tx, actorID, role, classID, true)
		if err != nil {
			return err
		}
		// Rollover may have advanced the classroom during password hashing.
		for i := range prepared {
			if prepared[i].row.useClassGrade {
				prepared[i].row.grade = lockedCls.grade
			}
		}
		_, _, nextRollover := CalendarAcademicYear(now, lockedCls.timezone, lockedCls.rolloverMonth, lockedCls.rolloverDay)
		nextPromoDate := nextRollover.Format("2006-01-02")

		// Ensure a locked per-school custodian account satisfies student_profiles.parent_account_id
		// without creating any usable parent credentials.
		custodianEmail := fmt.Sprintf("school-custodian+%s@planetlogi.local", lockedCls.schoolID)
		var custodianID string
		if err := tx.QueryRow(ctx, `
			INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
			VALUES ('PARENT', $1, $2, '!locked-school-custodian', FALSE, 'en', $3)
			ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL
			DO UPDATE SET display_name = EXCLUDED.display_name
			RETURNING id::text
		`, custodianEmail, lockedCls.schoolName+" Custodian", loadSchoolLocation(lockedCls.timezone).String()).Scan(&custodianID); err != nil {
			return err
		}

		var mathSubjectID string
		if err := tx.QueryRow(ctx, `SELECT id::text FROM subjects WHERE code = 'math'`).Scan(&mathSubjectID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		for i := range prepared {
			if err := ctx.Err(); err != nil {
				return err
			}
			p := &prepared[i]
			var studentID string
			var inserted bool
			for attempt := 0; attempt < 5; attempt++ {
				spName := fmt.Sprintf("sp_csv_%d_%d", i, attempt)
				if _, err := tx.Exec(ctx, "SAVEPOINT "+spName); err != nil {
					return err
				}
				err := tx.QueryRow(ctx, `
					INSERT INTO student_profiles (
						parent_account_id, school_id, classroom_id, login_id, password_hash,
						first_name, masked_display_name, grade, preferred_locale, timezone,
						crew_code, next_promotion_date, is_alumni
					)
					VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12::date, FALSE)
					RETURNING id::text
				`, custodianID, lockedCls.schoolID, lockedCls.id, p.loginID, p.passwordHash,
					p.row.displayName, p.maskedName, p.row.grade, p.row.preferredLocale,
					loadSchoolLocation(lockedCls.timezone).String(), p.crewCode, nextPromoDate,
				).Scan(&studentID)
				if err == nil {
					if _, err := tx.Exec(ctx, "RELEASE SAVEPOINT "+spName); err != nil {
						return err
					}
					inserted = true
					break
				}
				if _, rbErr := tx.Exec(ctx, "ROLLBACK TO SAVEPOINT "+spName); rbErr != nil {
					return rbErr
				}
				if _, relErr := tx.Exec(ctx, "RELEASE SAVEPOINT "+spName); relErr != nil {
					return relErr
				}
				var pgErr *pgconn.PgError
				if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
					return err
				}
				newLogin, lErr := generateLoginID(p.row.displayName)
				if lErr != nil {
					return lErr
				}
				newCrew, cErr := randomDigits(9)
				if cErr != nil {
					return cErr
				}
				p.loginID = newLogin
				p.crewCode = newCrew
			}
			if !inserted {
				return fmt.Errorf("failed to allocate unique login credentials for row %d", p.row.rowNum)
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO student_wallets (student_id)
				VALUES ($1::uuid)
				ON CONFLICT (student_id) DO NOTHING
			`, studentID); err != nil {
				return err
			}
			if mathSubjectID != "" {
				if _, err := tx.Exec(ctx, `
					INSERT INTO student_streaks (student_id, subject_id)
					VALUES ($1::uuid, $2::uuid)
					ON CONFLICT (student_id, subject_id) DO NOTHING
				`, studentID, mathSubjectID); err != nil {
					return err
				}
			}
			rep.CreatedPilots = append(rep.CreatedPilots, StudentRosterItem{
				StudentID:          studentID,
				Username:           p.loginID,
				TempPassword:       p.tempPassword, // Returned exactly once on creation.
				DisplayName:        p.row.displayName,
				MaskedName:         p.maskedName,
				Grade:              p.row.grade,
				Alumni:             false,
				StarPoints:         0,
				MasteryPct:         0,
				AccountProvisioned: true,
			})
			rep.ImportedCount++
		}
		return nil
	})
	if err != nil {
		return CSVImportReport{}, err
	}
	return rep, nil
}

func (s *Service) getClassHeatmapPG(ctx context.Context, actorID, role, classID, locale string) ([]TopicHeatmapCell, error) {
	cls, err := s.loadAndAuthorizeClassPG(ctx, s.pool, actorID, role, classID, false)
	if err != nil {
		return nil, err
	}
	specs := SkillsForGrade(cls.grade)
	skillCodes := make([]string, len(specs))
	for i, sp := range specs {
		skillCodes[i] = sp.SkillCode
	}

	sRows, err := s.pool.Query(ctx, `
		SELECT id::text
		FROM student_profiles
		WHERE classroom_id = $1::uuid AND school_id = $2::uuid AND is_alumni = FALSE
		ORDER BY id
	`, cls.id, cls.schoolID)
	if err != nil {
		return nil, err
	}
	defer sRows.Close()
	studentIDs := make([]string, 0)
	for sRows.Next() {
		var sid string
		if err := sRows.Scan(&sid); err != nil {
			return nil, err
		}
		studentIDs = append(studentIDs, sid)
	}
	if err := sRows.Err(); err != nil {
		return nil, err
	}

	type agg struct {
		sumPct    int
		attempted int
		weak      int
		strong    int
	}
	aggs := make(map[string]*agg, len(specs))
	if len(studentIDs) > 0 && len(skillCodes) > 0 {
		tRows, err := s.pool.Query(ctx, `
			SELECT skill_code,
			       SUM(proficiency_pct)::int,
			       COUNT(*)::int,
			       COUNT(*) FILTER (WHERE proficiency_pct < 60)::int,
			       COUNT(*) FILTER (WHERE proficiency_pct >= 80)::int
			FROM training_skill_stats
			WHERE student_id = ANY($1::uuid[])
			  AND skill_code = ANY($2::text[])
			  AND recent_window_count > 0
			GROUP BY skill_code
		`, studentIDs, skillCodes)
		if err != nil {
			return nil, err
		}
		defer tRows.Close()
		for tRows.Next() {
			var code string
			var a agg
			if err := tRows.Scan(&code, &a.sumPct, &a.attempted, &a.weak, &a.strong); err != nil {
				return nil, err
			}
			aggs[code] = &a
		}
		if err := tRows.Err(); err != nil {
			return nil, err
		}
	}

	cells := make([]TopicHeatmapCell, 0, len(specs))
	for _, spec := range specs {
		a := aggs[spec.SkillCode]
		cell := TopicHeatmapCell{
			SkillCode:    spec.SkillCode,
			SkillName:    spec.SkillName.For(locale),
			StudentCount: len(studentIDs),
		}
		if a != nil && a.attempted > 0 {
			cell.AttemptedCount = a.attempted
			cell.AvgMasteryPct = (a.sumPct + a.attempted/2) / a.attempted
			cell.WeakCount = a.weak
			cell.StrongCount = a.strong
		}
		cells = append(cells, cell)
	}
	return cells, nil
}

func (s *Service) createBulkAssignmentPG(ctx context.Context, actorID, role, classID, title, dueDate string, skillCodes []string, questionCount int, requestID string) (BulkAssignmentRecord, error) {
	var rec BulkAssignmentRecord
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		cls, err := s.loadAndAuthorizeClassPG(ctx, tx, actorID, role, classID, true)
		if err != nil {
			return err
		}
		var reqIDPtr *string
		if requestID != "" {
			reqIDPtr = &requestID
			var existing BulkAssignmentRecord
			var due time.Time
			findErr := tx.QueryRow(ctx, `
				SELECT id::text, classroom_id::text, title, skill_codes, question_count::int,
				       due_date, assigned_count, created_at
				FROM classroom_bulk_assignments
				WHERE classroom_id = $1::uuid AND request_id = $2
			`, cls.id, requestID).Scan(
				&existing.ID, &existing.ClassID, &existing.Title, &existing.SkillCodes,
				&existing.QuestionCount, &due, &existing.AssignedCount, &existing.CreatedAt,
			)
			if findErr == nil {
				existing.DueDate = due.Format("2006-01-02")
				rec = existing
				return nil
			}
			if !errors.Is(findErr, pgx.ErrNoRows) {
				return findErr
			}
		}

		cleanTitle, cleanDue, qc, specs, templateCodes, err := validateBulkAssignmentRequest(cls.grade, title, dueDate, skillCodes, questionCount)
		if err != nil {
			return err
		}
		canonicalSkills := make([]string, len(specs))
		for i, sp := range specs {
			canonicalSkills[i] = sp.SkillCode
		}
		assignedByName := "Teacher"
		if reqguard.IsUUID(actorID) {
			var name string
			if err := tx.QueryRow(ctx, `SELECT display_name FROM user_accounts WHERE id = $1::uuid`, actorID).Scan(&name); err == nil && strings.TrimSpace(name) != "" {
				assignedByName = strings.TrimSpace(name)
			}
		}

		sRows, err := tx.Query(ctx, `
			SELECT id::text
			FROM student_profiles
			WHERE classroom_id = $1::uuid AND school_id = $2::uuid AND is_alumni = FALSE
			ORDER BY id ASC
		`, cls.id, cls.schoolID)
		if err != nil {
			return err
		}
		defer sRows.Close()
		studentIDs := make([]string, 0)
		for sRows.Next() {
			var sid string
			if err := sRows.Scan(&sid); err != nil {
				return err
			}
			studentIDs = append(studentIDs, sid)
		}
		if err := sRows.Err(); err != nil {
			return err
		}

		var bulkID string
		var createdAt time.Time
		if err := tx.QueryRow(ctx, `
			INSERT INTO classroom_bulk_assignments (
				school_id, classroom_id, assigned_by_id, assigned_by_name,
				title, skill_codes, template_codes, question_count, due_date,
				academic_year, assigned_count, request_id
			)
			VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9::date, $10, $11, $12)
			RETURNING id::text, created_at
		`, cls.schoolID, cls.id, actorID, assignedByName, cleanTitle, canonicalSkills,
			templateCodes, qc, cleanDue, cls.academicYear, len(studentIDs), reqIDPtr,
		).Scan(&bulkID, &createdAt); err != nil {
			return err
		}

		for _, sid := range studentIDs {
			studentAssignmentID := "asgn-" + newUUIDString()
			asgnReqID := "teacher-bulk:" + bulkID + ":" + sid
			items := make([]teacherItemSpecDTO, len(templateCodes))
			for i, tplCode := range templateCodes {
				items[i] = teacherItemSpecDTO{
					TemplateCode:     tplCode,
					GeneratorVersion: mathengine.CurrentTemplateVersion(tplCode),
					Seed:             deterministicSeed(asgnReqID, i),
				}
			}
			dto := teacherAssignmentDTO{
				ID:             studentAssignmentID,
				StudentID:      sid,
				Title:          cleanTitle,
				AssignedByRole: "TEACHER",
				AssignedByName: assignedByName,
				AcademicYear:   cls.academicYear,
				DueDate:        cleanDue,
				RewardAC:       defaultRewardAC,
				Items:          items,
				Submitted:      map[int]map[string]string{},
				Correct:        map[int]bool{},
				Completed:      false,
				Rewarded:       false,
				RequestID:      asgnReqID,
			}
			if err := s.stateStore.SaveMergedTx(ctx, tx, sid, "assignments", func(current []byte) (any, error) {
				st := teacherAssignmentState{Records: make(map[string]teacherAssignmentDTO)}
				if len(current) > 0 {
					var rawDoc struct {
						Records map[string]json.RawMessage `json:"records"`
					}
					if err := json.Unmarshal(current, &rawDoc); err != nil {
						return nil, err
					}
					if rawDoc.Records != nil {
						merged := make(map[string]json.RawMessage, len(rawDoc.Records)+1)
						for k, v := range rawDoc.Records {
							merged[k] = v
						}
						encoded, err := json.Marshal(dto)
						if err != nil {
							return nil, err
						}
						merged[studentAssignmentID] = encoded
						return map[string]any{"records": merged}, nil
					}
				}
				st.Records[studentAssignmentID] = dto
				return st, nil
			}); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO classroom_bulk_assignment_deliveries (bulk_assignment_id, student_id, student_assignment_id)
				VALUES ($1::uuid, $2::uuid, $3)
			`, bulkID, sid, studentAssignmentID); err != nil {
				return err
			}
		}

		rec = BulkAssignmentRecord{
			ID:             bulkID,
			ClassID:        cls.id,
			Title:          cleanTitle,
			SkillCodes:     canonicalSkills,
			QuestionCount:  qc,
			DueDate:        cleanDue,
			AssignedCount:  len(studentIDs),
			CompletedCount: 0,
			CreatedAt:      createdAt.UTC(),
		}
		return nil
	})
	if err != nil {
		return BulkAssignmentRecord{}, err
	}
	return rec, nil
}

func (s *Service) listBulkAssignmentsPG(ctx context.Context, actorID, role, classID string) ([]BulkAssignmentRecord, error) {
	cls, err := s.loadAndAuthorizeClassPG(ctx, s.pool, actorID, role, classID, false)
	if err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT cba.id::text, cba.classroom_id::text, cba.title, cba.skill_codes,
		       cba.question_count::int, cba.due_date, cba.assigned_count,
		       COALESCE(COUNT(d.student_id) FILTER (
		           WHERE COALESCE((ps.payload->'records'->d.student_assignment_id->>'completed')::boolean, FALSE)
		       ), 0)::int AS completed_count,
		       cba.created_at
		FROM classroom_bulk_assignments cba
		LEFT JOIN classroom_bulk_assignment_deliveries d ON d.bulk_assignment_id = cba.id
		LEFT JOIN phase2_state ps ON ps.student_id = d.student_id AND ps.module = 'assignments'
		WHERE cba.classroom_id = $1::uuid
		GROUP BY cba.id
		ORDER BY cba.created_at DESC, cba.id DESC
	`, cls.id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]BulkAssignmentRecord, 0)
	for rows.Next() {
		var r BulkAssignmentRecord
		var due time.Time
		if err := rows.Scan(
			&r.ID, &r.ClassID, &r.Title, &r.SkillCodes,
			&r.QuestionCount, &due, &r.AssignedCount, &r.CompletedCount, &r.CreatedAt,
		); err != nil {
			return nil, err
		}
		r.DueDate = due.Format("2006-01-02")
		r.CreatedAt = r.CreatedAt.UTC()
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) runSchoolRolloverPG(ctx context.Context, actorID, role, schoolID string, targetAcademicYear int) (RolloverResult, error) {
	var result RolloverResult
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		resolvedSchoolID := schoolID
		switch role {
		case string(auth.RoleSchoolAdmin):
			schools, err := s.pgMemberSchools(ctx, tx, actorID, string(auth.RoleSchoolAdmin))
			if err != nil {
				return err
			}
			if len(schools) == 0 {
				return ErrForbiddenSchool
			}
			if resolvedSchoolID != "" {
				if !reqguard.IsUUID(resolvedSchoolID) {
					return fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
				}
				if !containsSchoolID(schools, resolvedSchoolID) {
					return ErrForbiddenSchool
				}
			} else if len(schools) == 1 {
				resolvedSchoolID = schools[0]
			} else {
				return fmt.Errorf("%w: schoolId is required when administering multiple schools", ErrInvalidInput)
			}
		case string(auth.RoleAdmin):
			if resolvedSchoolID == "" {
				return fmt.Errorf("%w: schoolId is required for academic rollover", ErrInvalidInput)
			}
			if !reqguard.IsUUID(resolvedSchoolID) {
				return fmt.Errorf("%w: schoolId must be a valid UUID", ErrInvalidInput)
			}
		default:
			return ErrForbiddenSchool
		}

		// Lock the school row so concurrent rollovers across API instances serialize strictly.
		var meta schoolMeta
		err := tx.QueryRow(ctx, `
			SELECT id::text, name, academic_rollover_month::int, academic_rollover_day::int, timezone
			FROM schools
			WHERE id = $1::uuid
			FOR UPDATE
		`, resolvedSchoolID).Scan(&meta.id, &meta.name, &meta.rolloverMonth, &meta.rolloverDay, &meta.timezone)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSchoolNotFound
		}
		if err != nil {
			return err
		}

		currentCalendarYear, _, _ := CalendarAcademicYear(s.currentTime(), meta.timezone, meta.rolloverMonth, meta.rolloverDay)
		if targetAcademicYear <= 0 {
			targetAcademicYear = currentCalendarYear
		}

		// Check durable idempotency receipt before calendar checks so completed historical years
		// always return AlreadyRan=true cleanly.
		var prevDate time.Time
		var prevClasses, prevPromoted, prevAlumni int
		findErr := tx.QueryRow(ctx, `
			SELECT rollover_date, classes_updated, promoted_count, alumni_count
			FROM school_academic_rollovers
			WHERE school_id = $1::uuid AND academic_year = $2
		`, meta.id, targetAcademicYear).Scan(&prevDate, &prevClasses, &prevPromoted, &prevAlumni)
		if findErr == nil {
			result = RolloverResult{
				SchoolID:       meta.id,
				SchoolName:     meta.name,
				TargetYear:     targetAcademicYear,
				RolloverDate:   prevDate.Format("2006-01-02"),
				AlreadyRan:     true,
				ClassesUpdated: prevClasses,
				PromotedCount:  prevPromoted,
				AlumniCount:    prevAlumni,
			}
			return nil
		}
		if !errors.Is(findErr, pgx.ErrNoRows) {
			return findErr
		}

		rolloverDate := dateForYear(targetAcademicYear, meta.rolloverMonth, meta.rolloverDay)
		if targetAcademicYear > currentCalendarYear {
			return fmt.Errorf("%w: academic year %d is not due until %s", ErrRolloverNotDue, targetAcademicYear, rolloverDate.Format("2006-01-02"))
		}
		if targetAcademicYear < currentCalendarYear {
			return fmt.Errorf("%w: academic year %d precedes current school calendar year %d", ErrRolloverYearInvalid, targetAcademicYear, currentCalendarYear)
		}
		nextPromoDate := dateForYear(targetAcademicYear+1, meta.rolloverMonth, meta.rolloverDay)

		// Lock eligible classrooms for this school only.
		cRows, err := tx.Query(ctx, `
			SELECT id::text
			FROM classrooms
			WHERE school_id = $1::uuid AND academic_year < $2
			FOR UPDATE
		`, meta.id, targetAcademicYear)
		if err != nil {
			return err
		}
		eligibleClassIDs := make([]string, 0)
		for cRows.Next() {
			var cid string
			if err := cRows.Scan(&cid); err != nil {
				cRows.Close()
				return err
			}
			eligibleClassIDs = append(eligibleClassIDs, cid)
		}
		cRows.Close()
		if err := cRows.Err(); err != nil {
			return err
		}

		// Lock eligible active students: those in eligible classrooms OR unassigned to a classroom
		// whose next_promotion_date is unset or on/before this rollover date.
		sRows, err := tx.Query(ctx, `
			SELECT id::text, grade::int
			FROM student_profiles
			WHERE school_id = $1::uuid
			  AND is_alumni = FALSE
			  AND (
			      classroom_id = ANY($2::uuid[])
			      OR (classroom_id IS NULL AND (next_promotion_date IS NULL OR next_promotion_date <= $3::date))
			  )
			ORDER BY id ASC
			FOR UPDATE
		`, meta.id, eligibleClassIDs, rolloverDate.Format("2006-01-02"))
		if err != nil {
			return err
		}
		promoteIDs := make([]string, 0)
		alumniIDs := make([]string, 0)
		for sRows.Next() {
			var sid string
			var grade int
			if err := sRows.Scan(&sid, &grade); err != nil {
				sRows.Close()
				return err
			}
			if grade >= 6 {
				alumniIDs = append(alumniIDs, sid)
			} else {
				promoteIDs = append(promoteIDs, sid)
			}
		}
		sRows.Close()
		if err := sRows.Err(); err != nil {
			return err
		}

		if len(alumniIDs) > 0 {
			if _, err := tx.Exec(ctx, `
				UPDATE student_profiles
				SET is_alumni = TRUE,
				    graduated_academic_year = $2,
				    next_promotion_date = NULL,
				    updated_at = NOW()
				WHERE id = ANY($1::uuid[])
			`, alumniIDs, targetAcademicYear); err != nil {
				return err
			}
		}
		if len(promoteIDs) > 0 {
			if _, err := tx.Exec(ctx, `
				UPDATE student_profiles
				SET grade = grade + 1,
				    next_promotion_date = $2::date,
				    updated_at = NOW()
				WHERE id = ANY($1::uuid[])
			`, promoteIDs, nextPromoDate.Format("2006-01-02")); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				UPDATE daily_orbit_prefs dop
				SET grade = sp.grade,
				    updated_at = NOW()
				FROM student_profiles sp
				WHERE dop.student_id = sp.id AND sp.id = ANY($1::uuid[])
			`, promoteIDs); err != nil {
				return err
			}
		}

		if len(eligibleClassIDs) > 0 {
			if _, err := tx.Exec(ctx, `
				UPDATE classrooms
				SET academic_year = $2,
				    grade = LEAST(grade + 1, 6)
				WHERE id = ANY($1::uuid[])
			`, eligibleClassIDs, targetAcademicYear); err != nil {
				return err
			}
		}

		var execByID *string
		if reqguard.IsUUID(actorID) {
			execByID = &actorID
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO school_academic_rollovers (
				school_id, academic_year, rollover_date, executed_by_id,
				executed_by_role, classes_updated, promoted_count, alumni_count
			)
			VALUES ($1::uuid, $2, $3::date, $4::uuid, $5, $6, $7, $8)
		`, meta.id, targetAcademicYear, rolloverDate.Format("2006-01-02"), execByID,
			role, len(eligibleClassIDs), len(promoteIDs), len(alumniIDs),
		); err != nil {
			return err
		}

		if reqguard.IsUUID(actorID) {
			diffRaw, _ := json.Marshal(map[string]any{
				"schoolId":       meta.id,
				"academicYear":   targetAcademicYear,
				"rolloverDate":   rolloverDate.Format("2006-01-02"),
				"classesUpdated": len(eligibleClassIDs),
				"promotedCount":  len(promoteIDs),
				"alumniCount":    len(alumniIDs),
			})
			if _, err := tx.Exec(ctx, `
				INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, diff_json)
				VALUES ($1::uuid, $2, 'SCHOOL_ACADEMIC_ROLLOVER', 'SCHOOL', $3, $4::jsonb)
			`, actorID, role, meta.id, diffRaw); err != nil {
				return err
			}
		}

		result = RolloverResult{
			SchoolID:       meta.id,
			SchoolName:     meta.name,
			TargetYear:     targetAcademicYear,
			RolloverDate:   rolloverDate.Format("2006-01-02"),
			AlreadyRan:     false,
			ClassesUpdated: len(eligibleClassIDs),
			PromotedCount:  len(promoteIDs),
			AlumniCount:    len(alumniIDs),
		}
		return nil
	})
	if err != nil {
		return RolloverResult{}, err
	}
	return result, nil
}

// EnsureDemoSchoolData idempotently binds the opt-in non-production demo teacher,
// creates an opt-in non-production demo SCHOOL_ADMIN, creates DemoClassroomUUID,
// and enrolls pilot1 into it when SEED_DEMO_STAFF=true outside production.
func (s *Service) EnsureDemoSchoolData(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var schoolExists, teacherExists bool
		var rolloverMonth, rolloverDay int
		var tz string
		if err := tx.QueryRow(ctx, `
			SELECT TRUE, academic_rollover_month::int, academic_rollover_day::int, timezone
			FROM schools WHERE id = $1::uuid
		`, DemoSchoolUUID).Scan(&schoolExists, &rolloverMonth, &rolloverDay, &tz); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			return err
		}
		if !schoolExists {
			return nil
		}
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM user_accounts WHERE id = $1::uuid)
		`, DemoTeacherUUID).Scan(&teacherExists); err != nil {
			return err
		}
		if !teacherExists {
			return nil
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO school_memberships (school_id, user_id, role)
			VALUES ($1::uuid, $2::uuid, 'TEACHER')
			ON CONFLICT (school_id, user_id) DO NOTHING
		`, DemoSchoolUUID, DemoTeacherUUID); err != nil {
			return err
		}

		hash, err := bcrypt.GenerateFromPassword([]byte("planet123"), s.bcryptCost)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_accounts (id, role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
			VALUES ($1::uuid, 'SCHOOL_ADMIN', 'schooladmin@planetlogi.local', 'Kepala Sekolah Bintang', $2, FALSE, 'id', $3)
			ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL DO NOTHING
		`, DemoSchoolAdminUUID, string(hash), loadSchoolLocation(tz).String()); err != nil {
			return err
		}
		var schoolAdminID string
		if err := tx.QueryRow(ctx, `
			SELECT id::text FROM user_accounts WHERE LOWER(email) = 'schooladmin@planetlogi.local'
		`).Scan(&schoolAdminID); err == nil && reqguard.IsUUID(schoolAdminID) {
			if _, err := tx.Exec(ctx, `
				INSERT INTO school_memberships (school_id, user_id, role)
				VALUES ($1::uuid, $2::uuid, 'SCHOOL_ADMIN')
				ON CONFLICT (school_id, user_id) DO NOTHING
			`, DemoSchoolUUID, schoolAdminID); err != nil {
				return err
			}
		}

		curYear, _, _ := CalendarAcademicYear(s.currentTime(), tz, rolloverMonth, rolloverDay)
		if _, err := tx.Exec(ctx, `
			INSERT INTO classrooms (id, school_id, teacher_id, name, grade, academic_year)
			VALUES ($1::uuid, $2::uuid, $3::uuid, '1-Alpha', 1, $4)
			ON CONFLICT (id) DO NOTHING
		`, DemoClassroomUUID, DemoSchoolUUID, DemoTeacherUUID, curYear); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			UPDATE student_profiles
			SET classroom_id = $1::uuid
			WHERE login_id = 'pilot1' AND school_id = $2::uuid AND classroom_id IS NULL
		`, DemoClassroomUUID, DemoSchoolUUID); err != nil {
			return err
		}
		return nil
	})
}
