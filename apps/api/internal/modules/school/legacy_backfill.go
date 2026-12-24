package school

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/AICSbench/planetlogi/apps/api/internal/platform/reqguard"
)

const (
	legacySchoolStateScope = "school_portal"
	legacySchoolStateKey   = "state_v1"
	legacySystemUserEmail  = "legacy-school-system@planetlogi.local"
)

type legacySchoolPortalState struct {
	Classes     map[string]legacySchoolClassroom  `json:"classes"`
	Assignments map[string][]legacyBulkAssignment `json:"assignments"`
	Rollovers   map[string]legacySchoolRollover   `json:"rollovers"`
}

type legacySchoolClassroom struct {
	ID           string              `json:"id"`
	SchoolName   string              `json:"schoolName"`
	Name         string              `json:"name"`
	Grade        int                 `json:"grade"`
	TeacherID    string              `json:"teacherId"`
	AcademicYear int                 `json:"academicYear"`
	Students     []legacyRosterEntry `json:"students"`
}

type legacyRosterEntry struct {
	StudentID    string `json:"studentId"`
	Username     string `json:"username"`
	TempPassword string `json:"tempPassword"`
	DisplayName  string `json:"displayName"`
	MaskedName   string `json:"maskedName"`
	Grade        int    `json:"grade"`
	Alumni       bool   `json:"alumni"`
	StarPoints   int64  `json:"starPoints"`
	MasteryPct   int    `json:"masteryPct"`
}

type legacyBulkAssignment struct {
	ID            string    `json:"id"`
	ClassID       string    `json:"classId"`
	Title         string    `json:"title"`
	SkillCodes    []string  `json:"skillCodes"`
	QuestionCount int       `json:"questionCount"`
	DueDate       string    `json:"dueDate"`
	AssignedCount int       `json:"assignedCount"`
	CreatedAt     time.Time `json:"createdAt"`
}

type legacySchoolRollover struct {
	TargetYear    int  `json:"targetYear"`
	AlreadyRan    bool `json:"alreadyRan"`
	PromotedCount int  `json:"promotedCount"`
	AlumniCount   int  `json:"alumniCount"`
}

type legacyCutoverSummary struct {
	Schools             int  `json:"schools"`
	Classrooms          int  `json:"classrooms"`
	Students            int  `json:"students"`
	Assignments         int  `json:"assignments"`
	RolloverReceipts    int  `json:"rolloverReceipts"`
	SkippedAssignments  int  `json:"skippedAssignments"`
	PreservedLegacyJSON bool `json:"preservedLegacyJSON"`
}

func legacyStableUUID(kind, key string) string {
	return uuid.NewSHA1(uuid.NameSpaceOID, []byte("planetlogi:school-legacy:"+kind+":"+key)).String()
}

func legacySystemUserID() string {
	return legacyStableUUID("system-user", "global")
}

func clampLegacyGrade(grade int) int {
	if grade < 1 {
		return 1
	}
	if grade > 6 {
		return 6
	}
	return grade
}

func legacyCrewCode(key string, attempt int) string {
	sum := sha256.Sum256([]byte("planetlogi:legacy-crew:" + key + ":" + strconv.Itoa(attempt)))
	n := binary.BigEndian.Uint64(sum[:8]) % 1_000_000_000
	return fmt.Sprintf("%09d", n)
}

func legacyLoginSuffix(key string, attempt int) string {
	sum := sha256.Sum256([]byte("planetlogi:legacy-login:" + key + ":" + strconv.Itoa(attempt)))
	return hex.EncodeToString(sum[:3])
}

func parseLegacyDueDate(raw string, createdAt time.Time) string {
	cleaned := strings.TrimSpace(raw)
	for _, layout := range []string{
		"2006-01-02",
		time.RFC3339,
		"2006-01-02T15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05",
	} {
		if t, err := time.Parse(layout, cleaned); err == nil {
			return t.Format("2006-01-02")
		}
	}
	if !createdAt.IsZero() {
		return createdAt.Format("2006-01-02")
	}
	return "2026-07-01"
}

// ensureLegacySchoolCutover lazily verifies/imports the legacy shared_state snapshot
// once per Service instance before any relational PostgreSQL read or write.
func (s *Service) ensureLegacySchoolCutover(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	s.legacyMu.Lock()
	defer s.legacyMu.Unlock()
	if s.legacyChecked {
		return nil
	}
	if err := s.MigrateLegacySchoolState(ctx); err != nil {
		return err
	}
	s.legacyChecked = true
	return nil
}

// MigrateLegacySchoolState performs an idempotent, transactional, verified cutover of
// the legacy shared_state(school_portal/state_v1) JSON snapshot into the relational
// school tables. The legacy shared_state row is intentionally preserved untouched.
func (s *Service) MigrateLegacySchoolState(ctx context.Context) error {
	if s.pool == nil {
		return nil
	}
	now := s.currentTime().UTC()

	type preparedLegacyClass struct {
		schoolID     string
		academicYear int
		studentCount int
	}

	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "school_portal:"+legacySchoolStateKey); err != nil {
			return err
		}
		var raw []byte
		err := tx.QueryRow(ctx, `
			SELECT payload
			FROM shared_state
			WHERE scope = $1 AND key = $2
			FOR UPDATE
		`, legacySchoolStateScope, legacySchoolStateKey).Scan(&raw)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		sum := sha256.Sum256(raw)
		sourceSHA := hex.EncodeToString(sum[:])

		var existingSHA string
		err = tx.QueryRow(ctx, `
			SELECT source_sha256
			FROM school_legacy_cutover
			WHERE scope = $1 AND key = $2
		`, legacySchoolStateScope, legacySchoolStateKey).Scan(&existingSHA)
		if err == nil {
			if existingSHA != sourceSHA {
				return fmt.Errorf("legacy school snapshot changed after cutover (stored sha %s, current %s); refusing to overwrite relational school state", existingSHA, sourceSHA)
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		var doc legacySchoolPortalState
		if err := json.Unmarshal(raw, &doc); err != nil {
			return fmt.Errorf("decode legacy school snapshot: %w", err)
		}

		// Stable ordering makes deterministic UUID allocation and rollover receipt
		// attribution reproducible across retries/instances.
		classKeys := make([]string, 0, len(doc.Classes))
		for key := range doc.Classes {
			classKeys = append(classKeys, key)
		}
		sort.Strings(classKeys)

		schoolIDByName := make(map[string]string)
		schoolNameByID := make(map[string]string)
		classIDs := make(map[string]string)
		classGrade := make(map[string]int)
		classAcademicYear := make(map[string]int)
		classSchool := make(map[string]string)
		classCountBySchool := make(map[string]int)
		classes := make([]preparedLegacyClass, 0, len(classKeys))

		for _, mapKey := range classKeys {
			cls := doc.Classes[mapKey]
			legacyKey := strings.TrimSpace(cls.ID)
			if legacyKey == "" {
				legacyKey = mapKey
			}
			if legacyKey == "" {
				legacyKey = fmt.Sprintf("class-%s", mapKey)
			}
			schoolName := strings.TrimSpace(cls.SchoolName)
			if schoolName == "" {
				schoolName = "Legacy School"
			}
			schoolID, ok := schoolIDByName[schoolName]
			if !ok {
				schoolID = legacyStableUUID("school", strings.ToLower(schoolName))
				if _, err := tx.Exec(ctx, `
					INSERT INTO schools (id, name, country_code, academic_rollover_month, academic_rollover_day, timezone)
					VALUES ($1::uuid, $2, 'ID', 7, 1, $3)
					ON CONFLICT (id) DO NOTHING
				`, schoolID, schoolName, DefaultTimezone); err != nil {
					return fmt.Errorf("backfill legacy school %q: %w", schoolName, err)
				}
				schoolIDByName[schoolName] = schoolID
				schoolNameByID[schoolID] = schoolName
			}
			classUUID := legacyStableUUID("classroom", legacyKey)
			classIDs[mapKey] = classUUID
			if legacyKey != mapKey {
				classIDs[legacyKey] = classUUID
			}
			academicYear := cls.AcademicYear
			if academicYear <= 0 {
				academicYear = 2026
			}
			grade := clampLegacyGrade(cls.Grade)
			classGrade[classUUID] = grade
			classGrade[mapKey] = grade
			classAcademicYear[classUUID] = academicYear
			classAcademicYear[mapKey] = academicYear
			classSchool[classUUID] = schoolID
			classSchool[mapKey] = schoolID
			classCountBySchool[schoolID]++

			name := strings.TrimSpace(cls.Name)
			if name == "" {
				name = "Legacy Classroom"
			}
			var teacherID *string
			tid := strings.TrimSpace(cls.TeacherID)
			if tid != "" {
				candidate := tid
				if !reqguard.IsUUID(candidate) && candidate == "teacher-1" {
					candidate = DemoTeacherUUID
				}
				if reqguard.IsUUID(candidate) {
					var exists bool
					if err := tx.QueryRow(ctx, `
						SELECT EXISTS (SELECT 1 FROM user_accounts WHERE id = $1::uuid)
					`, candidate).Scan(&exists); err != nil {
						return err
					}
					if exists {
						teacherID = &candidate
					}
				}
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO classrooms (id, school_id, teacher_id, name, grade, academic_year)
				VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)
				ON CONFLICT (id) DO NOTHING
			`, classUUID, schoolID, teacherID, name, grade, academicYear); err != nil {
				return fmt.Errorf("backfill legacy classroom %q: %w", legacyKey, err)
			}

			prepared := preparedLegacyClass{
				schoolID:     schoolID,
				academicYear: academicYear,
			}
			if len(cls.Students) == 0 {
				classes = append(classes, prepared)
				continue
			}

			custodianEmail := fmt.Sprintf("school-custodian+%s@planetlogi.local", schoolID)
			var custodianID string
			if err := tx.QueryRow(ctx, `
				INSERT INTO user_accounts (role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
				VALUES ('PARENT', $1, $2, '!locked-school-custodian', FALSE, 'en', $3)
				ON CONFLICT (LOWER(email)) WHERE email IS NOT NULL
				DO UPDATE SET display_name = EXCLUDED.display_name
				RETURNING id::text
			`, custodianEmail, schoolName+" Custodian", loadSchoolLocation(DefaultTimezone).String()).Scan(&custodianID); err != nil {
				return fmt.Errorf("ensure legacy school custodian: %w", err)
			}

			studentEntries := append([]legacyRosterEntry(nil), cls.Students...)
			sort.SliceStable(studentEntries, func(i, j int) bool {
				if studentEntries[i].StudentID == studentEntries[j].StudentID {
					return studentEntries[i].Username < studentEntries[j].Username
				}
				return studentEntries[i].StudentID < studentEntries[j].StudentID
			})
			for idx, st := range studentEntries {
				legacyStudentKey := strings.TrimSpace(st.StudentID)
				username := strings.TrimSpace(st.Username)
				if legacyStudentKey == "" {
					if username != "" {
						legacyStudentKey = username
					} else {
						legacyStudentKey = fmt.Sprintf("student-%d", idx+1)
					}
				}
				studentUUID := legacyStableUUID("student", classUUID+":"+legacyStudentKey)
				var alreadyExists bool
				if err := tx.QueryRow(ctx, `
					SELECT EXISTS (SELECT 1 FROM student_profiles WHERE id = $1::uuid)
				`, studentUUID).Scan(&alreadyExists); err != nil {
					return err
				}
				if alreadyExists {
					continue
				}
				displayName := strings.TrimSpace(st.DisplayName)
				if displayName == "" {
					displayName = strings.TrimSpace(st.MaskedName)
				}
				if displayName == "" {
					displayName = username
				}
				if displayName == "" {
					displayName = "Legacy Pilot"
				}
				masked := strings.TrimSpace(st.MaskedName)
				if masked == "" {
					masked = maskName(displayName)
				}
				studentGrade := clampLegacyGrade(st.Grade)
				if st.Grade < 1 || st.Grade > 6 {
					studentGrade = grade
				}
				loginBase := username
				if loginBase == "" {
					loginBase = "legacy" + strings.ReplaceAll(studentUUID[:8], "-", "")
				}
				loginCandidate := loginBase
				for attempt := 0; attempt < 16; attempt++ {
					if attempt > 0 {
						loginCandidate = loginBase + "_" + legacyLoginSuffix(studentUUID, attempt)
					}
					var ownerID string
					err := tx.QueryRow(ctx, `
						SELECT id::text FROM student_profiles WHERE LOWER(login_id) = LOWER($1) LIMIT 1
					`, loginCandidate).Scan(&ownerID)
					if errors.Is(err, pgx.ErrNoRows) {
						break
					}
					if err != nil {
						return err
					}
					if ownerID == studentUUID {
						break
					}
				}
				crewCode := ""
				for attempt := 0; attempt < 32; attempt++ {
					candidate := legacyCrewCode(studentUUID, attempt)
					var taken bool
					if err := tx.QueryRow(ctx, `
						SELECT EXISTS (SELECT 1 FROM student_profiles WHERE crew_code = $1)
					`, candidate).Scan(&taken); err != nil {
						return err
					}
					if !taken {
						crewCode = candidate
						break
					}
				}
				if crewCode == "" {
					return fmt.Errorf("backfill legacy student %q: unable to allocate unique crew code", legacyKey)
				}
				// Legacy credentials were synthetic/plaintext in old shared_state. Never
				// copy them into password_hash: lock the account until a scoped credential
				// reissue generates a fresh one-time password.
				passwordHash := "!locked-legacy-student"
				var nextPromo *string
				if !st.Alumni {
					next := dateForYear(academicYear+1, 7, 1).Format("2006-01-02")
					nextPromo = &next
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO student_profiles (
						id, parent_account_id, school_id, classroom_id, login_id, password_hash,
						first_name, masked_display_name, grade, preferred_locale, timezone,
						crew_code, next_promotion_date, is_alumni
					)
					VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6,
						$7, $8, $9, 'en', $10, $11, $12::date, $13)
					ON CONFLICT (id) DO NOTHING
				`, studentUUID, custodianID, schoolID, classUUID, loginCandidate, passwordHash,
					displayName, masked, studentGrade, loadSchoolLocation(DefaultTimezone).String(),
					crewCode, nextPromo, st.Alumni,
				); err != nil {
					return fmt.Errorf("backfill legacy student %q: %w", legacyStudentKey, err)
				}
				if st.StarPoints > 0 {
					if _, err := tx.Exec(ctx, `
						INSERT INTO student_wallets (student_id, total_sp)
						VALUES ($1::uuid, $2)
						ON CONFLICT (student_id) DO NOTHING
					`, studentUUID, st.StarPoints); err != nil {
						return err
					}
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO student_streaks (student_id, subject_id)
					SELECT $1::uuid, s.id FROM subjects s WHERE s.code = 'math' LIMIT 1
					ON CONFLICT (student_id, subject_id) DO NOTHING
				`, studentUUID); err != nil {
					return err
				}
				prepared.studentCount++
			}
			classes = append(classes, prepared)
		}

		summary := legacyCutoverSummary{
			Schools:             len(schoolIDByName),
			Classrooms:          len(classes),
			PreservedLegacyJSON: true,
		}
		for _, cls := range classes {
			summary.Students += cls.studentCount
		}

		assignmentKeys := make([]string, 0, len(doc.Assignments))
		for key := range doc.Assignments {
			assignmentKeys = append(assignmentKeys, key)
		}
		sort.Strings(assignmentKeys)
		var systemUserID string
		ensureSystemUser := func() (string, error) {
			if systemUserID != "" {
				return systemUserID, nil
			}
			id := legacySystemUserID()
			var returned string
			if err := tx.QueryRow(ctx, `
				INSERT INTO user_accounts (id, role, email, display_name, password_hash, otp_enabled, preferred_locale, timezone)
				VALUES ($1::uuid, 'TEACHER', $2, 'Legacy School Portal', '!locked-legacy-school-system', FALSE, 'en', $3)
				ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name
				RETURNING id::text
			`, id, legacySystemUserEmail, loadSchoolLocation(DefaultTimezone).String()).Scan(&returned); err != nil {
				return "", fmt.Errorf("ensure legacy system account: %w", err)
			}
			systemUserID = returned
			return returned, nil
		}

		for _, mapKey := range assignmentKeys {
			list := doc.Assignments[mapKey]
			for idx, rec := range list {
				classUUID := classIDs[mapKey]
				if classUUID == "" {
					classUUID = classIDs[rec.ClassID]
				}
				if classUUID == "" {
					summary.SkippedAssignments++
					continue
				}
				legacyAssignmentKey := strings.TrimSpace(rec.ID)
				if legacyAssignmentKey == "" {
					legacyAssignmentKey = fmt.Sprintf("%s:%d", mapKey, idx)
				}
				assignmentUUID := legacyStableUUID("assignment", classUUID+":"+legacyAssignmentKey)
				sysID, err := ensureSystemUser()
				if err != nil {
					return err
				}
				grade := classGrade[classUUID]
				qc := rec.QuestionCount
				if qc < 1 {
					qc = DefaultBulkQuestionCount
				}
				if qc > MaxBulkQuestionCount {
					qc = MaxBulkQuestionCount
				}
				skillCodes := append([]string(nil), rec.SkillCodes...)
				if skillCodes == nil {
					skillCodes = []string{}
				}
				templateCodes := []string{}
				if specs, valErr := ValidateSkillsForGrade(grade, skillCodes); valErr == nil {
					if expanded, expErr := ExpandTemplateCodes(specs, qc); expErr == nil {
						templateCodes = expanded
					}
				}
				title := strings.TrimSpace(rec.Title)
				if title == "" {
					title = "Legacy assignment"
				}
				createdAt := rec.CreatedAt
				if createdAt.IsZero() {
					createdAt = now
				}
				assignedCount := rec.AssignedCount
				if assignedCount < 0 {
					assignedCount = 0
				}
				dueDate := parseLegacyDueDate(rec.DueDate, createdAt)
				academicYear := classAcademicYear[classUUID]
				if academicYear <= 0 {
					academicYear = 2026
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO classroom_bulk_assignments (
						id, school_id, classroom_id, assigned_by_id, assigned_by_name,
						title, skill_codes, template_codes, question_count, due_date,
						academic_year, assigned_count, created_at
					)
					VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10::date, $11, $12, $13)
					ON CONFLICT (id) DO NOTHING
				`, assignmentUUID, classSchool[classUUID], classUUID, sysID, "Legacy School Portal",
					title, skillCodes, templateCodes, qc, dueDate, academicYear, assignedCount, createdAt,
				); err != nil {
					return fmt.Errorf("backfill legacy assignment %q: %w", legacyAssignmentKey, err)
				}
				summary.Assignments++
			}
		}

		// Map legacy schools in deterministic order so any single school keeps exact
		// legacy aggregate rollover counts; multi-school snapshots keep receipts on each.
		schoolIDs := make([]string, 0, len(schoolIDByName))
		for _, id := range schoolIDByName {
			schoolIDs = append(schoolIDs, id)
		}
		sort.Strings(schoolIDs)
		rolloverKeys := make([]string, 0, len(doc.Rollovers))
		for key := range doc.Rollovers {
			rolloverKeys = append(rolloverKeys, key)
		}
		sort.Strings(rolloverKeys)
		for _, mapKey := range rolloverKeys {
			roll := doc.Rollovers[mapKey]
			targetYear := roll.TargetYear
			if targetYear <= 0 {
				targetYear, _ = strconv.Atoi(mapKey)
			}
			if targetYear <= 0 {
				continue
			}
			rolloverDate := dateForYear(targetYear, 7, 1).Format("2006-01-02")
			for idx, schoolID := range schoolIDs {
				classesUpdated := 0
				for _, cls := range classes {
					if cls.schoolID == schoolID && cls.academicYear >= targetYear {
						classesUpdated++
					}
				}
				promoted := 0
				alumni := 0
				if idx == 0 {
					promoted = roll.PromotedCount
					alumni = roll.AlumniCount
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO school_academic_rollovers (
						school_id, academic_year, rollover_date, executed_by_id,
						executed_by_role, classes_updated, promoted_count, alumni_count
					)
					VALUES ($1::uuid, $2, $3::date, NULL, 'LEGACY_MIGRATION', $4, $5, $6)
					ON CONFLICT (school_id, academic_year) DO NOTHING
				`, schoolID, targetYear, rolloverDate, classesUpdated, promoted, alumni); err != nil {
					return fmt.Errorf("backfill legacy rollover %d: %w", targetYear, err)
				}
				summary.RolloverReceipts++
			}
		}

		summaryRaw, err := json.Marshal(summary)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO school_legacy_cutover (scope, key, source_sha256, summary)
			VALUES ($1, $2, $3, $4::jsonb)
			ON CONFLICT (scope, key) DO NOTHING
		`, legacySchoolStateScope, legacySchoolStateKey, sourceSHA, summaryRaw); err != nil {
			return err
		}
		return nil
	})
}
