package school

import (
	"context"
	"crypto/rand"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
)

const (
	// DemoSchoolUUID matches the seeded demo school in cmd/seed.
	DemoSchoolUUID = "00000000-0000-0000-0000-000000000001"
	// DemoTeacherUUID matches the seeded demo teacher account in cmd/seed.
	DemoTeacherUUID = "00000000-0000-0000-0000-000000000010"
	// DemoSchoolAdminUUID is the opt-in non-production demo SCHOOL_ADMIN account.
	DemoSchoolAdminUUID = "00000000-0000-0000-0000-000000000011"
	// DemoClassroomUUID is the opt-in non-production demo classroom.
	DemoClassroomUUID = "00000000-0000-0000-0000-000000000101"

	demoSchoolIDMem  = "school-demo-1"
	otherSchoolIDMem = "school-other-2"

	tempPasswordAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"
	defaultRewardAC      = 5
)

var (
	ErrForbiddenClass       = errors.New("teacher is not assigned to this class")
	ErrForbiddenSchool      = errors.New("not authorized for this school")
	ErrClassNotFound        = errors.New("class not found")
	ErrSchoolNotFound       = errors.New("school not found")
	ErrSchoolConflict       = errors.New("school conflict")
	ErrMemberConflict       = errors.New("school member conflict")
	ErrMemberNotFound       = errors.New("school member not found")
	ErrStudentNotFound      = errors.New("student not found")
	ErrInvalidInput         = errors.New("invalid input")
	ErrInvalidSkillForGrade = errors.New("invalid skill for classroom grade")
	ErrInvalidCSV           = errors.New("invalid csv format")
	ErrRolloverNotDue       = errors.New("academic rollover is not yet due for this school calendar")
	ErrRolloverYearInvalid  = errors.New("academic year is not eligible for rollover")
)

type StudentRosterItem struct {
	StudentID          string `json:"studentId"`
	Username           string `json:"username"`
	TempPassword       string `json:"tempPassword"`
	DisplayName        string `json:"displayName"`
	MaskedName         string `json:"maskedName"`
	Grade              int    `json:"grade"`
	Alumni             bool   `json:"alumni"`
	StarPoints         int64  `json:"starPoints"`
	MasteryPct         int    `json:"masteryPct"`
	AccountProvisioned bool   `json:"accountProvisioned"`
}

type Classroom struct {
	ID                          string              `json:"id"`
	SchoolID                    string              `json:"schoolId"`
	SchoolName                  string              `json:"schoolName"`
	Name                        string              `json:"name"`
	Grade                       int                 `json:"grade"`
	TeacherID                   string              `json:"teacherId"`
	AcademicYear                int                 `json:"academicYear"`
	RolloverMonth               int                 `json:"rolloverMonth"`
	RolloverDay                 int                 `json:"rolloverDay"`
	Timezone                    string              `json:"timezone"`
	CurrentCalendarAcademicYear int                 `json:"currentCalendarAcademicYear"`
	NextRolloverDate            string              `json:"nextRolloverDate"`
	RolloverEligible            bool                `json:"rolloverEligible"`
	Students                    []StudentRosterItem `json:"students"`
}

type CSVValidationIssue struct {
	Row    int    `json:"row"`
	Reason string `json:"reason"`
}

type CSVImportReport struct {
	ClassID       string               `json:"classId"`
	TotalRows     int                  `json:"totalRows"`
	ImportedCount int                  `json:"importedCount"`
	SkippedCount  int                  `json:"skippedCount"`
	CreatedPilots []StudentRosterItem  `json:"createdPilots"`
	Issues        []CSVValidationIssue `json:"issues"`
}

type TopicHeatmapCell struct {
	SkillCode      string `json:"skillCode"`
	SkillName      string `json:"skillName"`
	AvgMasteryPct  int    `json:"avgMasteryPct"`
	WeakCount      int    `json:"weakCount"`
	StrongCount    int    `json:"strongCount"`
	AttemptedCount int    `json:"attemptedCount"`
	StudentCount   int    `json:"studentCount"`
}

type BulkAssignmentRecord struct {
	ID             string    `json:"id"`
	ClassID        string    `json:"classId"`
	Title          string    `json:"title"`
	SkillCodes     []string  `json:"skillCodes"`
	QuestionCount  int       `json:"questionCount"`
	DueDate        string    `json:"dueDate"`
	AssignedCount  int       `json:"assignedCount"`
	CompletedCount int       `json:"completedCount"`
	CreatedAt      time.Time `json:"createdAt"`
}

type RolloverResult struct {
	SchoolID       string `json:"schoolId"`
	SchoolName     string `json:"schoolName"`
	TargetYear     int    `json:"targetYear"`
	RolloverDate   string `json:"rolloverDate"`
	AlreadyRan     bool   `json:"alreadyRan"`
	ClassesUpdated int    `json:"classesUpdated"`
	PromotedCount  int    `json:"promotedCount"`
	AlumniCount    int    `json:"alumniCount"`
}

type schoolMeta struct {
	id            string
	name          string
	countryCode   string
	rolloverMonth int
	rolloverDay   int
	timezone      string
	licenseSeats  int
	createdAt     time.Time
}

type rolloverKey struct {
	schoolID     string
	academicYear int
}

type membershipKey struct {
	schoolID string
	userID   string
}

type parsedCSVRow struct {
	rowNum          int
	displayName     string
	grade           int
	useClassGrade   bool
	preferredLocale string
}

// Service manages school-scoped classrooms, real CSV student provisioning,
// progress-driven heatmaps, grade-validated bulk assignments, and idempotent
// calendar-based per-school academic rollover.
type Service struct {
	mu            sync.Mutex
	legacyMu      sync.Mutex
	legacyChecked bool
	pool          *pgxpool.Pool
	stateStore    *state.PGStore
	nowFn         func() time.Time
	bcryptCost    int
	schools             map[string]*schoolMeta
	memberships         map[membershipKey]string // role: "SCHOOL_ADMIN" | "TEACHER"
	onboardingUsers     map[string]*onboardingUser
	onboardingAuditLogs []OnboardingAuditLog
	classes             map[string]*Classroom
	assignments         map[string][]BulkAssignmentRecord
	rollovers           map[rolloverKey]RolloverResult
	progress            map[string]map[string]int // studentID -> skillCode -> proficiencyPct (in-memory mode)
	seq                 int
}

func NewServiceWithPG(pool *pgxpool.Pool) *Service {
	return &Service{
		pool:            pool,
		stateStore:      state.NewPGStore(pool),
		nowFn:           time.Now,
		bcryptCost:      bcrypt.DefaultCost,
		schools:         make(map[string]*schoolMeta),
		memberships:     make(map[membershipKey]string),
		onboardingUsers: make(map[string]*onboardingUser),
		classes:         make(map[string]*Classroom),
		assignments:     make(map[string][]BulkAssignmentRecord),
		rollovers:       make(map[rolloverKey]RolloverResult),
		progress:        make(map[string]map[string]int),
	}
}

// NewService constructs an isolated in-memory fixture for unit tests, OpenAPI
// generation, and non-DB access tests. Production servers always use NewServiceWithPG.
func NewService() *Service {
	s := &Service{
		// Default in-memory clock sits on the July 1, 2027 rollover boundary so
		// existing non-DB access tests exercising 2027 rollover behave deterministically.
		nowFn:           func() time.Time { return time.Date(2027, 7, 1, 9, 0, 0, 0, time.UTC) },
		bcryptCost:      bcrypt.DefaultCost,
		schools:         make(map[string]*schoolMeta),
		memberships:     make(map[membershipKey]string),
		onboardingUsers: make(map[string]*onboardingUser),
		classes:         make(map[string]*Classroom),
		assignments:     make(map[string][]BulkAssignmentRecord),
		rollovers:       make(map[rolloverKey]RolloverResult),
		progress:        make(map[string]map[string]int),
	}
	s.schools[demoSchoolIDMem] = &schoolMeta{
		id:            demoSchoolIDMem,
		name:          "PlanetLogi Demo Primary School",
		rolloverMonth: 7,
		rolloverDay:   1,
		timezone:      DefaultTimezone,
	}
	s.schools[otherSchoolIDMem] = &schoolMeta{
		id:            otherSchoolIDMem,
		name:          "Other Galaxy School",
		rolloverMonth: 7,
		rolloverDay:   1,
		timezone:      DefaultTimezone,
	}
	s.memberships[membershipKey{schoolID: demoSchoolIDMem, userID: "teacher-1"}] = string(auth.RoleTeacher)
	s.memberships[membershipKey{schoolID: otherSchoolIDMem, userID: "teacher-2"}] = string(auth.RoleTeacher)

	s.classes["cls-3a"] = &Classroom{
		ID:           "cls-3a",
		SchoolID:     demoSchoolIDMem,
		SchoolName:   "PlanetLogi Demo Primary School",
		Name:         "3-Alpha",
		Grade:        3,
		TeacherID:    "teacher-1",
		AcademicYear: 2026,
		Students: []StudentRosterItem{
			{StudentID: "stu-3a-1", Username: "raka3a", TempPassword: "", DisplayName: "Raka Pratama", MaskedName: "Raka P.", Grade: 3, StarPoints: 0, MasteryPct: 0, AccountProvisioned: false},
			{StudentID: "stu-3a-2", Username: "maya3a", TempPassword: "", DisplayName: "Maya Kusuma", MaskedName: "Maya K.", Grade: 3, StarPoints: 0, MasteryPct: 0, AccountProvisioned: false},
			{StudentID: "stu-3a-3", Username: "budi3a", TempPassword: "", DisplayName: "Budi Santoso", MaskedName: "Budi S.", Grade: 3, StarPoints: 0, MasteryPct: 0, AccountProvisioned: false},
		},
	}
	s.classes["cls-6b"] = &Classroom{
		ID:           "cls-6b",
		SchoolID:     demoSchoolIDMem,
		SchoolName:   "PlanetLogi Demo Primary School",
		Name:         "6-Beta",
		Grade:        6,
		TeacherID:    "teacher-1",
		AcademicYear: 2026,
		Students: []StudentRosterItem{
			{StudentID: "stu-6b-1", Username: "chloe6b", TempPassword: "", DisplayName: "Chloe Zhang", MaskedName: "Chloe Z.", Grade: 6, StarPoints: 0, MasteryPct: 0, AccountProvisioned: false},
			{StudentID: "stu-6b-2", Username: "dimas6b", TempPassword: "", DisplayName: "Dimas Aditya", MaskedName: "Dimas A.", Grade: 6, StarPoints: 0, MasteryPct: 0, AccountProvisioned: false},
		},
	}
	s.classes["cls-other"] = &Classroom{
		ID:           "cls-other",
		SchoolID:     otherSchoolIDMem,
		SchoolName:   "Other Galaxy School",
		Name:         "4-Gamma",
		Grade:        4,
		TeacherID:    "teacher-2",
		AcademicYear: 2026,
		Students:     []StudentRosterItem{},
	}
	return s
}

// SetClockForTest overrides the wall clock used for calendar rollover checks.
func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if fn != nil {
		s.nowFn = fn
	}
}

// SetBcryptCostForTest allows tests to lower bcrypt cost without affecting production defaults.
func (s *Service) SetBcryptCostForTest(cost int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if cost >= bcrypt.MinCost && cost <= bcrypt.MaxCost {
		s.bcryptCost = cost
	}
}

// AssignSchoolAdmin grants a user SCHOOL_ADMIN membership for one school in in-memory mode.
func (s *Service) AssignSchoolAdmin(schoolID, userID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.memberships[membershipKey{schoolID: schoolID, userID: userID}] = string(auth.RoleSchoolAdmin)
}

// AssignTeacherMembership grants a user TEACHER membership for one school in in-memory mode.
func (s *Service) AssignTeacherMembership(schoolID, userID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.memberships[membershipKey{schoolID: schoolID, userID: userID}] = string(auth.RoleTeacher)
}

// RecordStudentProgressForTest records real proficiency stats for in-memory heatmap tests.
func (s *Service) RecordStudentProgressForTest(studentID, skillCode string, pct int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if pct < 0 {
		pct = 0
	}
	if pct > 100 {
		pct = 100
	}
	if s.progress[studentID] == nil {
		s.progress[studentID] = make(map[string]int)
	}
	s.progress[studentID][skillCode] = pct
}

func (s *Service) currentTime() time.Time {
	if s.nowFn == nil {
		return time.Now()
	}
	return s.nowFn()
}

func (s *Service) populateCalendarFields(cls *Classroom, meta schoolMeta, now time.Time) {
	cls.SchoolID = meta.id
	if meta.name != "" {
		cls.SchoolName = meta.name
	}
	cls.RolloverMonth = meta.rolloverMonth
	cls.RolloverDay = meta.rolloverDay
	cls.Timezone = meta.timezone
	curYear, _, nextDate := CalendarAcademicYear(now, meta.timezone, meta.rolloverMonth, meta.rolloverDay)
	cls.CurrentCalendarAcademicYear = curYear
	cls.NextRolloverDate = nextDate.Format("2006-01-02")
	cls.RolloverEligible = cls.AcademicYear < curYear
}

func (s *Service) canonicalSchoolIDLocked(input string) string {
	trimmed := strings.TrimSpace(input)
	for id := range s.schools {
		if strings.EqualFold(id, trimmed) {
			return id
		}
	}
	return trimmed
}

func (s *Service) memberSchoolsLocked(userID, role string) []string {
	out := make([]string, 0)
	for k, r := range s.memberships {
		if strings.EqualFold(k.userID, userID) && r == role {
			out = append(out, k.schoolID)
		}
	}
	sort.Strings(out)
	return out
}

func (s *Service) hasMembershipLocked(schoolID, userID, role string) bool {
	for k, r := range s.memberships {
		if strings.EqualFold(k.schoolID, schoolID) && strings.EqualFold(k.userID, userID) && r == role {
			return true
		}
	}
	return false
}

func (s *Service) canAccessLocked(actorID, role string, cls *Classroom) error {
	switch role {
	case string(auth.RoleAdmin):
		return nil
	case string(auth.RoleSchoolAdmin):
		admins := s.memberSchoolsLocked(actorID, string(auth.RoleSchoolAdmin))
		if len(admins) == 0 || !s.hasMembershipLocked(cls.SchoolID, actorID, string(auth.RoleSchoolAdmin)) {
			return ErrForbiddenSchool
		}
		return nil
	case string(auth.RoleTeacher):
		if !strings.EqualFold(cls.TeacherID, actorID) {
			return ErrForbiddenClass
		}
		teacherSchools := s.memberSchoolsLocked(actorID, string(auth.RoleTeacher))
		if len(teacherSchools) > 0 && !s.hasMembershipLocked(cls.SchoolID, actorID, string(auth.RoleTeacher)) {
			return ErrForbiddenClass
		}
		return nil
	default:
		return ErrForbiddenClass
	}
}

func (s *Service) ListClasses(teacherID, role string) []Classroom {
	out, _ := s.ListClassesContext(context.Background(), teacherID, role, "")
	return out
}

func (s *Service) ListClassesContext(ctx context.Context, actorID, role, schoolIDFilter string) ([]Classroom, error) {
	schoolIDFilter = strings.TrimSpace(schoolIDFilter)
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return nil, err
		}
		return s.listClassesPG(ctx, actorID, role, schoolIDFilter)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	schoolIDFilter = s.canonicalSchoolIDLocked(schoolIDFilter)
	if role == string(auth.RoleSchoolAdmin) {
		assigned := s.memberSchoolsLocked(actorID, string(auth.RoleSchoolAdmin))
		if len(assigned) == 0 {
			return nil, ErrForbiddenSchool
		}
		if schoolIDFilter != "" && !s.hasMembershipLocked(schoolIDFilter, actorID, string(auth.RoleSchoolAdmin)) {
			return nil, ErrForbiddenSchool
		}
	}
	now := s.currentTime()
	out := make([]Classroom, 0)
	for _, cls := range s.classes {
		if schoolIDFilter != "" && cls.SchoolID != schoolIDFilter {
			continue
		}
		if err := s.canAccessLocked(actorID, role, cls); err != nil {
			continue
		}
		cp := *cls
		cp.Students = append([]StudentRosterItem(nil), cls.Students...)
		for i := range cp.Students {
			cp.Students[i].TempPassword = ""
			if skills := s.progress[cp.Students[i].StudentID]; len(skills) > 0 {
				sum := 0
				for _, pct := range skills {
					sum += pct
				}
				cp.Students[i].MasteryPct = (sum + len(skills)/2) / len(skills)
			}
		}
		if meta, ok := s.schools[cls.SchoolID]; ok && meta != nil {
			s.populateCalendarFields(&cp, *meta, now)
		}
		out = append(out, cp)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

type CreateClassInput struct {
	SchoolID   string
	SchoolName string
	Name       string
	Grade      int
	TeacherID  string
}

func (s *Service) CreateClass(teacherID, schoolName, name string, grade int) Classroom {
	created, _ := s.CreateClassContext(context.Background(), teacherID, string(auth.RoleTeacher), CreateClassInput{
		SchoolName: schoolName,
		Name:       name,
		Grade:      grade,
	})
	return created
}

func (s *Service) CreateClassContext(ctx context.Context, actorID, role string, in CreateClassInput) (Classroom, error) {
	in.SchoolID = strings.TrimSpace(in.SchoolID)
	in.Name = strings.TrimSpace(in.Name)
	in.TeacherID = strings.TrimSpace(in.TeacherID)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 80 {
		return Classroom{}, fmt.Errorf("%w: classroom name must be 1..80 characters", ErrInvalidInput)
	}
	if in.Grade < 1 || in.Grade > 6 {
		return Classroom{}, fmt.Errorf("%w: grade must be between 1 and 6", ErrInvalidInput)
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return Classroom{}, err
		}
		return s.createClassPG(ctx, actorID, role, in)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if in.SchoolID != "" {
		in.SchoolID = s.canonicalSchoolIDLocked(in.SchoolID)
	}
	var schoolID string
	var targetTeacherID string
	switch role {
	case string(auth.RoleAdmin):
		schoolID = in.SchoolID
		if schoolID == "" {
			schoolID = demoSchoolIDMem
		}
		if _, ok := s.schools[schoolID]; !ok {
			return Classroom{}, ErrSchoolNotFound
		}
		targetTeacherID = in.TeacherID
	case string(auth.RoleSchoolAdmin):
		assigned := s.memberSchoolsLocked(actorID, string(auth.RoleSchoolAdmin))
		if len(assigned) == 0 {
			return Classroom{}, ErrForbiddenSchool
		}
		if in.SchoolID != "" {
			if !s.hasMembershipLocked(in.SchoolID, actorID, string(auth.RoleSchoolAdmin)) {
				return Classroom{}, ErrForbiddenSchool
			}
			schoolID = in.SchoolID
		} else if len(assigned) == 1 {
			schoolID = assigned[0]
		} else {
			return Classroom{}, fmt.Errorf("%w: schoolId is required when administering multiple schools", ErrInvalidInput)
		}
		if in.TeacherID != "" {
			if !s.hasMembershipLocked(schoolID, in.TeacherID, string(auth.RoleTeacher)) {
				return Classroom{}, ErrForbiddenSchool
			}
			targetTeacherID = in.TeacherID
		}
	case string(auth.RoleTeacher):
		if in.TeacherID != "" && !strings.EqualFold(in.TeacherID, actorID) {
			return Classroom{}, ErrForbiddenClass
		}
		schools := s.memberSchoolsLocked(actorID, string(auth.RoleTeacher))
		if len(schools) == 0 {
			return Classroom{}, ErrForbiddenSchool
		}
		if in.SchoolID != "" {
			if !s.hasMembershipLocked(in.SchoolID, actorID, string(auth.RoleTeacher)) {
				return Classroom{}, ErrForbiddenSchool
			}
			schoolID = in.SchoolID
		} else if len(schools) == 1 {
			schoolID = schools[0]
		} else {
			return Classroom{}, fmt.Errorf("%w: schoolId is required when assigned to multiple schools", ErrInvalidInput)
		}
		targetTeacherID = actorID
	default:
		return Classroom{}, ErrForbiddenSchool
	}
	meta := s.schools[schoolID]
	now := s.currentTime()
	curYear, _, _ := CalendarAcademicYear(now, meta.timezone, meta.rolloverMonth, meta.rolloverDay)
	s.seq++
	id := fmt.Sprintf("cls-%d", s.seq+10)
	cls := &Classroom{
		ID:           id,
		SchoolID:     schoolID,
		SchoolName:   meta.name,
		Name:         in.Name,
		Grade:        in.Grade,
		TeacherID:    targetTeacherID,
		AcademicYear: curYear,
		Students:     []StudentRosterItem{},
	}
	s.classes[id] = cls
	cp := *cls
	s.populateCalendarFields(&cp, *meta, now)
	return cp, nil
}

func maskName(name string) string {
	parts := strings.Fields(strings.TrimSpace(name))
	if len(parts) == 0 {
		return "Pilot P."
	}
	if len(parts) == 1 {
		return parts[0] + " P."
	}
	last := parts[len(parts)-1]
	initial := []rune(last)[0]
	return parts[0] + " " + strings.ToUpper(string(initial)) + "."
}

func parseCSVRows(csvContent string, defaultGrade int) (totalRows int, valid []parsedCSVRow, issues []CSVValidationIssue, err error) {
	return parseCSVRowsContext(context.Background(), csvContent, defaultGrade)
}

func parseCSVRowsContext(ctx context.Context, csvContent string, defaultGrade int) (totalRows int, valid []parsedCSVRow, issues []CSVValidationIssue, err error) {
	r := csv.NewReader(strings.NewReader(csvContent))
	r.FieldsPerRecord = -1
	r.TrimLeadingSpace = true

	type rawRow struct {
		fields []string
		line   int
	}
	var rows []rawRow
	for {
		if err := ctx.Err(); err != nil {
			return 0, nil, nil, err
		}
		fields, readErr := r.Read()
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return 0, nil, nil, fmt.Errorf("%w: %v", ErrInvalidCSV, readErr)
		}
		line, _ := r.FieldPos(0)
		rows = append(rows, rawRow{fields: fields, line: line})
	}

	valid = make([]parsedCSVRow, 0, len(rows))
	issues = make([]CSVValidationIssue, 0)
	for idx, rec := range rows {
		if err := ctx.Err(); err != nil {
			return 0, nil, nil, err
		}
		if len(rec.fields) == 0 {
			continue
		}
		firstCol := strings.TrimSpace(rec.fields[0])
		if idx == 0 && (strings.EqualFold(firstCol, "name") ||
			strings.EqualFold(firstCol, "display_name") ||
			strings.EqualFold(firstCol, "first_name") ||
			strings.EqualFold(firstCol, "firstname")) {
			continue
		}
		totalRows++
		nameLen := utf8.RuneCountInString(firstCol)
		if nameLen < 2 {
			issues = append(issues, CSVValidationIssue{Row: rec.line, Reason: "display name must be at least 2 characters"})
			continue
		}
		if nameLen > 80 {
			issues = append(issues, CSVValidationIssue{Row: rec.line, Reason: "display name must be 80 characters or fewer"})
			continue
		}
		grade := defaultGrade
		useClassGrade := len(rec.fields) < 2 || strings.TrimSpace(rec.fields[1]) == ""
		if !useClassGrade {
			g, convErr := strconv.Atoi(strings.TrimSpace(rec.fields[1]))
			if convErr != nil || g < 1 || g > 6 {
				issues = append(issues, CSVValidationIssue{Row: rec.line, Reason: "grade must be an integer between 1 and 6"})
				continue
			}
			grade = g
		}
		locale := "en"
		if len(rec.fields) >= 3 && strings.TrimSpace(rec.fields[2]) != "" {
			loc := strings.ToLower(strings.TrimSpace(rec.fields[2]))
			if loc != "en" && loc != "id" {
				issues = append(issues, CSVValidationIssue{Row: rec.line, Reason: "preferred locale must be en or id"})
				continue
			}
			locale = loc
		}
		valid = append(valid, parsedCSVRow{
			rowNum:          rec.line,
			displayName:     firstCol,
			grade:           grade,
			useClassGrade:   useClassGrade,
			preferredLocale: locale,
		})
	}
	return totalRows, valid, issues, nil
}

func asciiSlug(displayName string) string {
	fields := strings.Fields(strings.ToLower(displayName))
	if len(fields) == 0 {
		return "pilot"
	}
	var b strings.Builder
	for _, r := range fields[0] {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			if b.Len() >= 12 {
				break
			}
		}
	}
	if b.Len() == 0 {
		return "pilot"
	}
	return b.String()
}

func randomDigits(length int) (string, error) {
	var b strings.Builder
	b.Grow(length)
	ten := big.NewInt(10)
	for i := 0; i < length; i++ {
		n, err := rand.Int(rand.Reader, ten)
		if err != nil {
			return "", err
		}
		b.WriteByte(byte('0' + n.Int64()))
	}
	return b.String(), nil
}

func generateTempPassword() (string, error) {
	maxIdx := big.NewInt(int64(len(tempPasswordAlphabet)))
	var b strings.Builder
	b.WriteString("star-")
	for i := 0; i < 6; i++ {
		n, err := rand.Int(rand.Reader, maxIdx)
		if err != nil {
			return "", err
		}
		b.WriteByte(tempPasswordAlphabet[n.Int64()])
	}
	return b.String(), nil
}

func generateLoginID(displayName string) (string, error) {
	suffix, err := randomDigits(4)
	if err != nil {
		return "", err
	}
	return asciiSlug(displayName) + suffix, nil
}

// ImportCSV parses CSV lines ("display_name,grade[,preferred_locale]") and reports per-row validation issues.
func (s *Service) ImportCSV(teacherID, role, classID, csvContent string) (CSVImportReport, error) {
	return s.ImportCSVContext(context.Background(), teacherID, role, classID, csvContent)
}

func (s *Service) ImportCSVContext(ctx context.Context, actorID, role, classID, csvContent string) (CSVImportReport, error) {
	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return CSVImportReport{}, err
		}
		return s.importCSVPG(ctx, actorID, role, classID, csvContent)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return CSVImportReport{}, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return CSVImportReport{}, err
	}
	totalRows, validRows, issues, err := parseCSVRowsContext(ctx, csvContent, cls.Grade)
	if err != nil {
		return CSVImportReport{}, err
	}
	if err := ctx.Err(); err != nil {
		return CSVImportReport{}, err
	}
	rep := CSVImportReport{
		ClassID:       classID,
		TotalRows:     totalRows,
		SkippedCount:  len(issues),
		CreatedPilots: make([]StudentRosterItem, 0, len(validRows)),
		Issues:        issues,
	}
	nextSeq := s.seq
	newPilots := make([]StudentRosterItem, 0, len(validRows))
	for _, row := range validRows {
		if err := ctx.Err(); err != nil {
			return CSVImportReport{}, err
		}
		nextSeq++
		loginID, err := generateLoginID(row.displayName)
		if err != nil {
			return CSVImportReport{}, err
		}
		pilot := StudentRosterItem{
			StudentID:          fmt.Sprintf("stu-csv-%d", nextSeq),
			Username:           loginID,
			TempPassword:       "",
			DisplayName:        row.displayName,
			MaskedName:         maskName(row.displayName),
			Grade:              row.grade,
			StarPoints:         0,
			MasteryPct:         0,
			AccountProvisioned: false,
		}
		newPilots = append(newPilots, pilot)
		rep.CreatedPilots = append(rep.CreatedPilots, pilot)
		rep.ImportedCount++
	}
	s.seq = nextSeq
	cls.Students = append(cls.Students, newPilots...)
	return rep, nil
}

func (s *Service) GetClassHeatmap(teacherID, role, classID string) ([]TopicHeatmapCell, error) {
	return s.GetClassHeatmapLocalizedContext(context.Background(), teacherID, role, classID, "en")
}

func (s *Service) GetClassHeatmapLocalized(teacherID, role, classID, locale string) ([]TopicHeatmapCell, error) {
	return s.GetClassHeatmapLocalizedContext(context.Background(), teacherID, role, classID, locale)
}

func (s *Service) GetClassHeatmapLocalizedContext(ctx context.Context, actorID, role, classID, locale string) ([]TopicHeatmapCell, error) {
	if locale != "id" {
		locale = "en"
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return nil, err
		}
		return s.getClassHeatmapPG(ctx, actorID, role, classID, locale)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return nil, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return nil, err
	}
	activeStudents := make([]string, 0, len(cls.Students))
	for _, st := range cls.Students {
		if !st.Alumni {
			activeStudents = append(activeStudents, st.StudentID)
		}
	}
	specs := SkillsForGrade(cls.Grade)
	cells := make([]TopicHeatmapCell, 0, len(specs))
	for _, spec := range specs {
		sumPct := 0
		attempted := 0
		weak := 0
		strong := 0
		for _, sid := range activeStudents {
			if stats := s.progress[sid]; stats != nil {
				if pct, exists := stats[spec.SkillCode]; exists {
					attempted++
					sumPct += pct
					if pct >= 80 {
						strong++
					} else if pct < 60 {
						weak++
					}
				}
			}
		}
		avg := 0
		if attempted > 0 {
			avg = (sumPct + attempted/2) / attempted
		}
		cells = append(cells, TopicHeatmapCell{
			SkillCode:      spec.SkillCode,
			SkillName:      spec.SkillName.For(locale),
			AvgMasteryPct:  avg,
			WeakCount:      weak,
			StrongCount:    strong,
			AttemptedCount: attempted,
			StudentCount:   len(activeStudents),
		})
	}
	return cells, nil
}

func validateBulkAssignmentRequest(grade int, title, dueDate string, skillCodes []string, questionCount int) (cleanTitle, cleanDue string, qc int, specs []GradeSkillSpec, templateCodes []string, err error) {
	cleanTitle = strings.TrimSpace(title)
	cleanDue = strings.TrimSpace(dueDate)
	if cleanTitle == "" || cleanDue == "" {
		return "", "", 0, nil, nil, ErrInvalidInput
	}
	if utf8.RuneCountInString(cleanTitle) > 120 {
		return "", "", 0, nil, nil, fmt.Errorf("%w: title must be 1..120 characters", ErrInvalidInput)
	}
	if _, parseErr := time.Parse("2006-01-02", cleanDue); parseErr != nil {
		return "", "", 0, nil, nil, fmt.Errorf("%w: dueDate must use YYYY-MM-DD", ErrInvalidInput)
	}
	qc = questionCount
	if qc == 0 {
		qc = DefaultBulkQuestionCount
	}
	specs, err = ValidateSkillsForGrade(grade, skillCodes)
	if err != nil {
		return "", "", 0, nil, nil, err
	}
	templateCodes, err = ExpandTemplateCodes(specs, qc)
	if err != nil {
		return "", "", 0, nil, nil, err
	}
	return cleanTitle, cleanDue, qc, specs, templateCodes, nil
}

func (s *Service) CreateBulkAssignment(teacherID, role, classID, title, dueDate string, skillCodes []string, questionCount int) (BulkAssignmentRecord, error) {
	return s.CreateBulkAssignmentContext(context.Background(), teacherID, role, classID, title, dueDate, skillCodes, questionCount, "")
}

func (s *Service) CreateBulkAssignmentContext(ctx context.Context, actorID, role, classID, title, dueDate string, skillCodes []string, questionCount int, requestID string) (BulkAssignmentRecord, error) {
	requestID = strings.TrimSpace(requestID)
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return BulkAssignmentRecord{}, err
		}
		return s.createBulkAssignmentPG(ctx, actorID, role, classID, title, dueDate, skillCodes, questionCount, requestID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return BulkAssignmentRecord{}, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return BulkAssignmentRecord{}, err
	}
	cleanTitle, cleanDue, qc, specs, _, err := validateBulkAssignmentRequest(cls.Grade, title, dueDate, skillCodes, questionCount)
	if err != nil {
		return BulkAssignmentRecord{}, err
	}
	canonicalSkills := make([]string, len(specs))
	for i, sp := range specs {
		canonicalSkills[i] = sp.SkillCode
	}
	assignedCount := 0
	for _, st := range cls.Students {
		if !st.Alumni {
			assignedCount++
		}
	}
	s.seq++
	rec := BulkAssignmentRecord{
		ID:             fmt.Sprintf("bulk-%d", s.seq),
		ClassID:        classID,
		Title:          cleanTitle,
		SkillCodes:     canonicalSkills,
		QuestionCount:  qc,
		DueDate:        cleanDue,
		AssignedCount:  assignedCount,
		CompletedCount: 0,
		CreatedAt:      s.currentTime().UTC(),
	}
	s.assignments[classID] = append([]BulkAssignmentRecord{rec}, s.assignments[classID]...)
	return rec, nil
}

func (s *Service) ListBulkAssignments(teacherID, role, classID string) ([]BulkAssignmentRecord, error) {
	return s.ListBulkAssignmentsContext(context.Background(), teacherID, role, classID)
}

func (s *Service) ListBulkAssignmentsContext(ctx context.Context, actorID, role, classID string) ([]BulkAssignmentRecord, error) {
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return nil, err
		}
		return s.listBulkAssignmentsPG(ctx, actorID, role, classID)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return nil, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return nil, err
	}
	return append([]BulkAssignmentRecord(nil), s.assignments[classID]...), nil
}

// RunAnnualPromotion performs a per-school calendar-based idempotent rollover in unit-test mode.
func (s *Service) RunAnnualPromotion(targetAcademicYear int) RolloverResult {
	res, _ := s.RunSchoolRolloverContext(context.Background(), "admin-test", string(auth.RoleAdmin), demoSchoolIDMem, targetAcademicYear)
	return res
}

// RunSchoolRolloverContext executes a calendar-gated, durable, idempotent academic year rollover
// strictly scoped to a single school.
func (s *Service) RunSchoolRolloverContext(ctx context.Context, actorID, role, schoolID string, targetAcademicYear int) (RolloverResult, error) {
	schoolID = strings.TrimSpace(schoolID)
	if role != string(auth.RoleSchoolAdmin) && role != string(auth.RoleAdmin) {
		return RolloverResult{}, ErrForbiddenSchool
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return RolloverResult{}, err
		}
		return s.runSchoolRolloverPG(ctx, actorID, role, schoolID, targetAcademicYear)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if schoolID != "" {
		schoolID = s.canonicalSchoolIDLocked(schoolID)
	}
	switch role {
	case string(auth.RoleSchoolAdmin):
		assigned := s.memberSchoolsLocked(actorID, string(auth.RoleSchoolAdmin))
		if len(assigned) == 0 {
			return RolloverResult{}, ErrForbiddenSchool
		}
		if schoolID != "" {
			if !s.hasMembershipLocked(schoolID, actorID, string(auth.RoleSchoolAdmin)) {
				return RolloverResult{}, ErrForbiddenSchool
			}
		} else if len(assigned) == 1 {
			schoolID = assigned[0]
		} else {
			return RolloverResult{}, fmt.Errorf("%w: schoolId is required when administering multiple schools", ErrInvalidInput)
		}
	case string(auth.RoleAdmin):
		if schoolID == "" {
			schoolID = demoSchoolIDMem
		}
	}
	meta, ok := s.schools[schoolID]
	if !ok {
		return RolloverResult{}, ErrSchoolNotFound
	}
	currentYear, _, _ := CalendarAcademicYear(s.currentTime(), meta.timezone, meta.rolloverMonth, meta.rolloverDay)
	if targetAcademicYear <= 0 {
		targetAcademicYear = currentYear
	}
	rKey := rolloverKey{schoolID: schoolID, academicYear: targetAcademicYear}
	if prev, done := s.rollovers[rKey]; done {
		prev.AlreadyRan = true
		return prev, nil
	}
	rollDate := dateForYear(targetAcademicYear, meta.rolloverMonth, meta.rolloverDay)
	if targetAcademicYear > currentYear {
		return RolloverResult{}, fmt.Errorf("%w: academic year %d is not due until %s", ErrRolloverNotDue, targetAcademicYear, rollDate.Format("2006-01-02"))
	}
	if targetAcademicYear < currentYear {
		return RolloverResult{}, fmt.Errorf("%w: academic year %d precedes current school calendar year %d", ErrRolloverYearInvalid, targetAcademicYear, currentYear)
	}
	res := RolloverResult{
		SchoolID:     meta.id,
		SchoolName:   meta.name,
		TargetYear:   targetAcademicYear,
		RolloverDate: rollDate.Format("2006-01-02"),
	}
	for _, cls := range s.classes {
		if cls.SchoolID != schoolID || cls.AcademicYear >= targetAcademicYear {
			continue
		}
		cls.AcademicYear = targetAcademicYear
		if cls.Grade < 6 {
			cls.Grade++
		}
		res.ClassesUpdated++
		for i := range cls.Students {
			if cls.Students[i].Alumni {
				continue
			}
			if cls.Students[i].Grade >= 6 {
				cls.Students[i].Alumni = true
				res.AlumniCount++
			} else {
				cls.Students[i].Grade++
				res.PromotedCount++
			}
		}
	}
	s.rollovers[rKey] = res
	return res, nil
}

// --- Huma HTTP Handler ---

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type authIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}
type AuthIn = authIn

func (h *Handler) resolveStaff(ctx context.Context, in authIn) (string, string, error) {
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
	if p.Role != auth.RoleTeacher && p.Role != auth.RoleSchoolAdmin && p.Role != auth.RoleAdmin {
		return "", "", huma.Error403Forbidden("teacher, school admin, or admin required")
	}
	return p.ID, string(p.Role), nil
}

func mapServiceError(err error, fallback string) error {
	switch {
	case errors.Is(err, ErrForbiddenClass), errors.Is(err, ErrForbiddenSchool):
		return huma.Error403Forbidden(err.Error())
	case errors.Is(err, ErrClassNotFound), errors.Is(err, ErrSchoolNotFound), errors.Is(err, ErrStudentNotFound), errors.Is(err, ErrMemberNotFound):
		return huma.Error404NotFound(err.Error())
	case errors.Is(err, ErrRolloverNotDue), errors.Is(err, ErrSchoolConflict), errors.Is(err, ErrMemberConflict):
		return huma.Error409Conflict(err.Error())
	case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrInvalidSkillForGrade), errors.Is(err, ErrInvalidCSV), errors.Is(err, ErrRolloverYearInvalid):
		return huma.Error400BadRequest(err.Error())
	default:
		return huma.Error503ServiceUnavailable(fallback)
	}
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "teacher-list-classes",
		Method:      http.MethodGet,
		Path:        "/api/v1/teacher/classes",
		Summary:     "List classrooms scoped strictly to the authenticated teacher or school admin",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		SchoolID string `query:"schoolId,omitempty"`
	}) (*struct {
		Body struct {
			Classes []Classroom `json:"classes"`
		}
	}, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		classes, err := h.svc.ListClassesContext(ctx, actorID, role, in.SchoolID)
		if err != nil {
			return nil, mapServiceError(err, "unable to load classrooms")
		}
		out := &struct {
			Body struct {
				Classes []Classroom `json:"classes"`
			}
		}{}
		out.Body.Classes = classes
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-create-class",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/classes",
		Summary:     "Create a new classroom scoped to an authorized school",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SchoolID   string `json:"schoolId,omitempty"`
			SchoolName string `json:"schoolName,omitempty"`
			Name       string `json:"name"`
			Grade      int    `json:"grade"`
			TeacherID  string `json:"teacherId,omitempty"`
		}
	}) (*struct{ Body Classroom }, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		created, err := h.svc.CreateClassContext(ctx, actorID, role, CreateClassInput{
			SchoolID:   in.Body.SchoolID,
			SchoolName: in.Body.SchoolName,
			Name:       in.Body.Name,
			Grade:      in.Body.Grade,
			TeacherID:  in.Body.TeacherID,
		})
		if err != nil {
			return nil, mapServiceError(err, "unable to create classroom")
		}
		return &struct{ Body Classroom }{Body: created}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-import-csv",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/classes/{classId}/import-csv",
		Summary:     "Bulk import students from CSV with validation report and provisioned login accounts",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID string `path:"classId"`
		Body    struct {
			CSVContent string `json:"csvContent"`
		}
	}) (*struct{ Body CSVImportReport }, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		rep, err := h.svc.ImportCSVContext(ctx, actorID, role, in.ClassID, in.Body.CSVContent)
		if err != nil {
			return nil, mapServiceError(err, "unable to import csv roster")
		}
		return &struct{ Body CSVImportReport }{Body: rep}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-reissue-student-credentials",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/classes/{classId}/students/{studentId}/reissue-credentials",
		Summary:     "Reissue a one-time temporary password for an existing student identity within an authorized classroom",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID   string `path:"classId"`
		StudentID string `path:"studentId"`
	}) (*struct{ Body StudentCredentialResult }, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		res, err := h.svc.ReissueStudentCredentialContext(ctx, actorID, role, in.ClassID, in.StudentID)
		if err != nil {
			return nil, mapServiceError(err, "unable to reissue student credential")
		}
		return &struct{ Body StudentCredentialResult }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-class-heatmap",
		Method:      http.MethodGet,
		Path:        "/api/v1/teacher/classes/{classId}/heatmap",
		Summary:     "Get class proficiency heatmap computed from real student progress and bulk assignments",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID string `path:"classId"`
		Locale  string `query:"locale" default:"en"`
	}) (*struct {
		Body struct {
			Cells       []TopicHeatmapCell     `json:"cells"`
			Assignments []BulkAssignmentRecord `json:"assignments"`
		}
	}, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		cells, err := h.svc.GetClassHeatmapLocalizedContext(ctx, actorID, role, in.ClassID, in.Locale)
		if err != nil {
			return nil, mapServiceError(err, "unable to load class heatmap")
		}
		assigns, err := h.svc.ListBulkAssignmentsContext(ctx, actorID, role, in.ClassID)
		if err != nil {
			return nil, mapServiceError(err, "unable to load class assignments")
		}
		out := &struct {
			Body struct {
				Cells       []TopicHeatmapCell     `json:"cells"`
				Assignments []BulkAssignmentRecord `json:"assignments"`
			}
		}{}
		out.Body.Cells = cells
		out.Body.Assignments = assigns
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-bulk-assignment",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/classes/{classId}/assignments",
		Summary:     "Create and deliver a grade-validated class-wide math revision assignment",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID string `path:"classId"`
		Body    struct {
			Title         string   `json:"title"`
			DueDate       string   `json:"dueDate"`
			SkillCodes    []string `json:"skillCodes"`
			QuestionCount int      `json:"questionCount"`
			RequestID     string   `json:"requestId,omitempty"`
		}
	}) (*struct{ Body BulkAssignmentRecord }, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		rec, err := h.svc.CreateBulkAssignmentContext(ctx, actorID, role, in.ClassID, in.Body.Title, in.Body.DueDate, in.Body.SkillCodes, in.Body.QuestionCount, in.Body.RequestID)
		if err != nil {
			return nil, mapServiceError(err, "unable to create bulk assignment")
		}
		return &struct{ Body BulkAssignmentRecord }{Body: rec}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-annual-rollover",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/rollover",
		Summary:     "Run calendar-gated idempotent annual automatic grade promotion for one school",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SchoolID     string `json:"schoolId,omitempty"`
			AcademicYear int    `json:"academicYear"`
		}
	}) (*struct{ Body RolloverResult }, error) {
		actorID, role, err := h.resolveStaff(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if role != string(auth.RoleSchoolAdmin) && role != string(auth.RoleAdmin) {
			return nil, huma.Error403Forbidden("school admin or admin required")
		}
		res, err := h.svc.RunSchoolRolloverContext(ctx, actorID, role, in.Body.SchoolID, in.Body.AcademicYear)
		if err != nil {
			return nil, mapServiceError(err, "unable to execute annual promotion")
		}
		return &struct{ Body RolloverResult }{Body: res}, nil
	})

	h.registerAdminOnboardingRoutes(api)
}

// Helper kept local to avoid importing extra packages in pgstore.
func newUUIDString() string {
	return uuid.NewString()
}
