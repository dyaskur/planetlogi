package school

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/state"
)

const (
	// DemoTeacherUUID matches the seeded demo teacher account in cmd/seed.
	DemoTeacherUUID  = "00000000-0000-0000-0000-000000000010"
	schoolStateScope = "school_portal"
	schoolStateKey   = "state_v1"
)

var (
	ErrForbiddenClass = errors.New("teacher is not assigned to this class")
	ErrClassNotFound  = errors.New("class not found")
	ErrInvalidInput   = errors.New("assignment title and due date are required")
)

type StudentRosterItem struct {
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

type Classroom struct {
	ID           string              `json:"id"`
	SchoolName   string              `json:"schoolName"`
	Name         string              `json:"name"`
	Grade        int                 `json:"grade"`
	TeacherID    string              `json:"teacherId"`
	AcademicYear int                 `json:"academicYear"`
	Students     []StudentRosterItem `json:"students"`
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
	SkillCode     string `json:"skillCode"`
	SkillName     string `json:"skillName"`
	AvgMasteryPct int    `json:"avgMasteryPct"`
	WeakCount     int    `json:"weakCount"`
	StrongCount   int    `json:"strongCount"`
}

type BulkAssignmentRecord struct {
	ID            string    `json:"id"`
	ClassID       string    `json:"classId"`
	Title         string    `json:"title"`
	SkillCodes    []string  `json:"skillCodes"`
	QuestionCount int       `json:"questionCount"`
	DueDate       string    `json:"dueDate"`
	AssignedCount int       `json:"assignedCount"`
	CreatedAt     time.Time `json:"createdAt"`
}

type RolloverResult struct {
	TargetYear    int  `json:"targetYear"`
	AlreadyRan    bool `json:"alreadyRan"`
	PromotedCount int  `json:"promotedCount"`
	AlumniCount   int  `json:"alumniCount"`
}

type schoolStateDoc struct {
	Classes     map[string]Classroom              `json:"classes"`
	Assignments map[string][]BulkAssignmentRecord `json:"assignments"`
	Rollovers   map[int]RolloverResult            `json:"rollovers"`
	Seq         int                               `json:"seq"`
}

type Service struct {
	mu          sync.Mutex
	store       *state.PGStore
	classes     map[string]*Classroom
	assignments map[string][]BulkAssignmentRecord
	rollovers   map[int]RolloverResult
	seq         int
}

func NewServiceWithPG(pool *pgxpool.Pool) *Service {
	s := NewService()
	s.store = state.NewPGStore(pool)
	return s
}

func (s *Service) exportDocLocked() schoolStateDoc {
	doc := schoolStateDoc{
		Classes:     make(map[string]Classroom, len(s.classes)),
		Assignments: make(map[string][]BulkAssignmentRecord, len(s.assignments)),
		Rollovers:   make(map[int]RolloverResult, len(s.rollovers)),
		Seq:         s.seq,
	}
	for id, cls := range s.classes {
		if cls != nil {
			cp := *cls
			cp.Students = append([]StudentRosterItem(nil), cls.Students...)
			doc.Classes[id] = cp
		}
	}
	for cid, list := range s.assignments {
		doc.Assignments[cid] = append([]BulkAssignmentRecord(nil), list...)
	}
	for yr, res := range s.rollovers {
		doc.Rollovers[yr] = res
	}
	return doc
}

func (s *Service) importDocLocked(doc schoolStateDoc) {
	if len(doc.Classes) == 0 {
		return
	}
	s.classes = make(map[string]*Classroom, len(doc.Classes))
	for id, cls := range doc.Classes {
		cp := cls
		cp.Students = append([]StudentRosterItem(nil), cls.Students...)
		s.classes[id] = &cp
	}
	s.assignments = make(map[string][]BulkAssignmentRecord, len(doc.Assignments))
	for cid, list := range doc.Assignments {
		s.assignments[cid] = append([]BulkAssignmentRecord(nil), list...)
	}
	s.rollovers = make(map[int]RolloverResult, len(doc.Rollovers))
	for yr, res := range doc.Rollovers {
		s.rollovers[yr] = res
	}
	s.seq = doc.Seq
}

func (s *Service) hydrateLocked(ctx context.Context) error {
	if s.store == nil {
		return nil
	}
	var doc schoolStateDoc
	found, err := s.store.LoadShared(ctx, schoolStateScope, schoolStateKey, &doc)
	if err != nil {
		return err
	}
	if found {
		s.importDocLocked(doc)
	}
	return nil
}

// mutateDurableLocked runs fn against an isolated state clone and installs the
// result into live memory only after the PostgreSQL transaction commits.
func (s *Service) mutateDurableLocked(ctx context.Context, fn func(work *Service) error) error {
	if s.store == nil {
		return fn(s)
	}
	baseSnap := s.exportDocLocked()
	var committed schoolStateDoc
	err := s.store.SaveSharedMerged(ctx, schoolStateScope, schoolStateKey, func(current []byte) (any, error) {
		work := &Service{
			classes:     make(map[string]*Classroom),
			assignments: make(map[string][]BulkAssignmentRecord),
			rollovers:   make(map[int]RolloverResult),
		}
		var doc schoolStateDoc
		if len(current) > 0 && json.Unmarshal(current, &doc) == nil && len(doc.Classes) > 0 {
			work.importDocLocked(doc)
		} else {
			work.importDocLocked(baseSnap)
		}
		if err := fn(work); err != nil {
			return nil, err
		}
		committed = work.exportDocLocked()
		return committed, nil
	})
	if err != nil {
		return err
	}
	s.importDocLocked(committed)
	return nil
}

func NewService() *Service {
	s := &Service{
		classes:     make(map[string]*Classroom),
		assignments: make(map[string][]BulkAssignmentRecord),
		rollovers:   make(map[int]RolloverResult),
	}
	s.classes["cls-3a"] = &Classroom{
		ID:           "cls-3a",
		SchoolName:   "PlanetLogi Demo Primary School",
		Name:         "3-Alpha",
		Grade:        3,
		TeacherID:    "teacher-1",
		AcademicYear: 2026,
		Students: []StudentRosterItem{
			{StudentID: "stu-3a-1", Username: "raka3a", TempPassword: "star-101", DisplayName: "Raka Pratama", MaskedName: "Raka P.", Grade: 3, StarPoints: 145, MasteryPct: 86},
			{StudentID: "stu-3a-2", Username: "maya3a", TempPassword: "star-102", DisplayName: "Maya Kusuma", MaskedName: "Maya K.", Grade: 3, StarPoints: 172, MasteryPct: 92},
			{StudentID: "stu-3a-3", Username: "budi3a", TempPassword: "star-103", DisplayName: "Budi Santoso", MaskedName: "Budi S.", Grade: 3, StarPoints: 88, MasteryPct: 58},
		},
	}
	s.classes["cls-6b"] = &Classroom{
		ID:           "cls-6b",
		SchoolName:   "PlanetLogi Demo Primary School",
		Name:         "6-Beta",
		Grade:        6,
		TeacherID:    "teacher-1",
		AcademicYear: 2026,
		Students: []StudentRosterItem{
			{StudentID: "stu-6b-1", Username: "chloe6b", TempPassword: "star-201", DisplayName: "Chloe Zhang", MaskedName: "Chloe Z.", Grade: 6, StarPoints: 230, MasteryPct: 94},
			{StudentID: "stu-6b-2", Username: "dimas6b", TempPassword: "star-202", DisplayName: "Dimas Aditya", MaskedName: "Dimas A.", Grade: 6, StarPoints: 190, MasteryPct: 79},
		},
	}
	s.classes["cls-other"] = &Classroom{
		ID:           "cls-other",
		SchoolName:   "Other Galaxy School",
		Name:         "4-Gamma",
		Grade:        4,
		TeacherID:    "teacher-2",
		AcademicYear: 2026,
		Students:     []StudentRosterItem{},
	}
	return s
}

func (s *Service) canAccessLocked(teacherID, role string, cls *Classroom) bool {
	if role == "ADMIN" || role == "SCHOOL_ADMIN" {
		return true
	}
	if cls.TeacherID == teacherID {
		return true
	}
	// Link the seeded demo teacher UUID to the default demo classes ("teacher-1").
	if teacherID == DemoTeacherUUID && cls.TeacherID == "teacher-1" {
		return true
	}
	return false
}

func (s *Service) ListClasses(teacherID, role string) []Classroom {
	out, _ := s.ListClassesContext(context.Background(), teacherID, role)
	return out
}

func (s *Service) ListClassesContext(ctx context.Context, teacherID, role string) ([]Classroom, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.hydrateLocked(ctx); err != nil {
		return nil, err
	}
	out := make([]Classroom, 0)
	for _, cls := range s.classes {
		if s.canAccessLocked(teacherID, role, cls) {
			cp := *cls
			cp.Students = append([]StudentRosterItem{}, cls.Students...)
			out = append(out, cp)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (s *Service) CreateClass(teacherID, schoolName, name string, grade int) Classroom {
	created, _ := s.CreateClassContext(context.Background(), teacherID, schoolName, name, grade)
	return created
}

func (s *Service) CreateClassContext(ctx context.Context, teacherID, schoolName, name string, grade int) (Classroom, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var created Classroom
	err := s.mutateDurableLocked(ctx, func(work *Service) error {
		g := grade
		if g < 1 || g > 6 {
			g = 1
		}
		work.seq++
		id := fmt.Sprintf("cls-%d", work.seq+10)
		cls := &Classroom{
			ID:           id,
			SchoolName:   strings.TrimSpace(schoolName),
			Name:         strings.TrimSpace(name),
			Grade:        g,
			TeacherID:    teacherID,
			AcademicYear: time.Now().Year(),
			Students:     []StudentRosterItem{},
		}
		if cls.SchoolName == "" {
			cls.SchoolName = "PlanetLogi Demo Primary School"
		}
		work.classes[id] = cls
		created = *cls
		return nil
	})
	if err != nil {
		return Classroom{}, err
	}
	return created, nil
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

// ImportCSV parses CSV lines ("display_name,grade" or with header) and generates login credentials cleanly for 500+ rows.
func (s *Service) ImportCSV(teacherID, role, classID, csvContent string) (CSVImportReport, error) {
	return s.ImportCSVContext(context.Background(), teacherID, role, classID, csvContent)
}

func (s *Service) ImportCSVContext(ctx context.Context, teacherID, role, classID, csvContent string) (CSVImportReport, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var report CSVImportReport
	err := s.mutateDurableLocked(ctx, func(work *Service) error {
		cls, ok := work.classes[classID]
		if !ok {
			return ErrClassNotFound
		}
		if !work.canAccessLocked(teacherID, role, cls) {
			return ErrForbiddenClass
		}

		r := csv.NewReader(strings.NewReader(csvContent))
		r.FieldsPerRecord = -1
		r.TrimLeadingSpace = true
		type csvRow struct {
			fields []string
			line   int
		}
		var rows []csvRow
		for {
			fields, err := r.Read()
			if err == io.EOF {
				break
			}
			if err != nil {
				return fmt.Errorf("invalid csv format: %w", err)
			}
			line, _ := r.FieldPos(0)
			rows = append(rows, csvRow{fields: fields, line: line})
		}

		rep := CSVImportReport{
			ClassID:       classID,
			CreatedPilots: make([]StudentRosterItem, 0),
			Issues:        make([]CSVValidationIssue, 0),
		}

		for idx, record := range rows {
			row, rowNum := record.fields, record.line
			if len(row) == 0 {
				continue
			}
			firstCol := strings.TrimSpace(row[0])
			// Skip header row automatically
			if idx == 0 && (strings.EqualFold(firstCol, "name") || strings.EqualFold(firstCol, "display_name")) {
				continue
			}
			rep.TotalRows++
			if len(firstCol) < 2 {
				rep.SkippedCount++
				rep.Issues = append(rep.Issues, CSVValidationIssue{Row: rowNum, Reason: "display name must be at least 2 characters"})
				continue
			}
			grade := cls.Grade
			if len(row) >= 2 && strings.TrimSpace(row[1]) != "" {
				g, convErr := strconv.Atoi(strings.TrimSpace(row[1]))
				if convErr != nil || g < 1 || g > 6 {
					rep.SkippedCount++
					rep.Issues = append(rep.Issues, CSVValidationIssue{Row: rowNum, Reason: "grade must be an integer between 1 and 6"})
					continue
				}
				grade = g
			}
			work.seq++
			slug := strings.ToLower(strings.Fields(firstCol)[0])
			pilot := StudentRosterItem{
				StudentID:    fmt.Sprintf("stu-csv-%d", work.seq),
				Username:     fmt.Sprintf("%s%d", slug, 100+work.seq),
				TempPassword: fmt.Sprintf("orbit-%04d", (work.seq*73)%9000+1000),
				DisplayName:  firstCol,
				MaskedName:   maskName(firstCol),
				Grade:        grade,
				StarPoints:   0,
				MasteryPct:   0,
			}
			cls.Students = append(cls.Students, pilot)
			rep.CreatedPilots = append(rep.CreatedPilots, pilot)
			rep.ImportedCount++
		}
		report = rep
		return nil
	})
	if err != nil {
		return CSVImportReport{}, err
	}
	return report, nil
}

func (s *Service) GetClassHeatmap(teacherID, role, classID string) ([]TopicHeatmapCell, error) {
	return s.GetClassHeatmapLocalizedContext(context.Background(), teacherID, role, classID, "en")
}

func (s *Service) GetClassHeatmapLocalized(teacherID, role, classID, locale string) ([]TopicHeatmapCell, error) {
	return s.GetClassHeatmapLocalizedContext(context.Background(), teacherID, role, classID, locale)
}

func (s *Service) GetClassHeatmapLocalizedContext(ctx context.Context, teacherID, role, classID, locale string) ([]TopicHeatmapCell, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.hydrateLocked(ctx); err != nil {
		return nil, err
	}
	cls, ok := s.classes[classID]
	if !ok {
		return nil, ErrClassNotFound
	}
	if !s.canAccessLocked(teacherID, role, cls) {
		return nil, ErrForbiddenClass
	}
	n := len(cls.Students)
	if n == 0 {
		n = 1
	}
	// Map heatmap cells to real curriculum skill codes from mathengine (#20).
	templates := mathengine.TemplatesForGrade(cls.Grade)
	seen := make(map[string]bool)
	presets := []struct {
		pct    int
		weak   int
		strong int
	}{
		{84, max(1, n/4), max(1, (n*3)/4)},
		{62, max(1, n/2), max(1, n/2)},
		{76, max(1, n/3), max(1, (n*2)/3)},
		{54, max(1, (n*2)/3), max(1, n/3)},
	}
	cells := make([]TopicHeatmapCell, 0, len(presets))
	for _, tpl := range templates {
		if seen[tpl.SkillCode] {
			continue
		}
		seen[tpl.SkillCode] = true
		p := presets[len(cells)%len(presets)]
		cells = append(cells, TopicHeatmapCell{
			SkillCode:     tpl.SkillCode,
			SkillName:     tpl.SkillName.For(locale),
			AvgMasteryPct: p.pct,
			WeakCount:     p.weak,
			StrongCount:   p.strong,
		})
		if len(cells) >= len(presets) {
			break
		}
	}
	if len(cells) == 0 {
		return []TopicHeatmapCell{
			{SkillCode: fmt.Sprintf("g%d_number_ops", cls.Grade), SkillName: "Whole Numbers & Operations", AvgMasteryPct: 84, WeakCount: max(1, n/4), StrongCount: max(1, (n*3)/4)},
		}, nil
	}
	return cells, nil
}

func (s *Service) CreateBulkAssignment(teacherID, role, classID, title, dueDate string, skillCodes []string, questionCount int) (BulkAssignmentRecord, error) {
	return s.CreateBulkAssignmentContext(context.Background(), teacherID, role, classID, title, dueDate, skillCodes, questionCount)
}

func (s *Service) CreateBulkAssignmentContext(ctx context.Context, teacherID, role, classID, title, dueDate string, skillCodes []string, questionCount int) (BulkAssignmentRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(title) == "" || strings.TrimSpace(dueDate) == "" {
		return BulkAssignmentRecord{}, ErrInvalidInput
	}
	var rec BulkAssignmentRecord
	err := s.mutateDurableLocked(ctx, func(work *Service) error {
		cls, ok := work.classes[classID]
		if !ok {
			return ErrClassNotFound
		}
		if !work.canAccessLocked(teacherID, role, cls) {
			return ErrForbiddenClass
		}
		qc := questionCount
		if qc <= 0 {
			qc = 10
		}
		work.seq++
		rec = BulkAssignmentRecord{
			ID:            fmt.Sprintf("bulk-%d", work.seq),
			ClassID:       classID,
			Title:         strings.TrimSpace(title),
			SkillCodes:    skillCodes,
			QuestionCount: qc,
			DueDate:       strings.TrimSpace(dueDate),
			AssignedCount: len(cls.Students),
			CreatedAt:     time.Now().UTC(),
		}
		work.assignments[classID] = append([]BulkAssignmentRecord{rec}, work.assignments[classID]...)
		return nil
	})
	if err != nil {
		return BulkAssignmentRecord{}, err
	}
	return rec, nil
}

func (s *Service) ListBulkAssignments(teacherID, role, classID string) ([]BulkAssignmentRecord, error) {
	return s.ListBulkAssignmentsContext(context.Background(), teacherID, role, classID)
}

func (s *Service) ListBulkAssignmentsContext(ctx context.Context, teacherID, role, classID string) ([]BulkAssignmentRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.hydrateLocked(ctx); err != nil {
		return nil, err
	}
	cls, ok := s.classes[classID]
	if !ok {
		return nil, ErrClassNotFound
	}
	if !s.canAccessLocked(teacherID, role, cls) {
		return nil, ErrForbiddenClass
	}
	return append([]BulkAssignmentRecord{}, s.assignments[classID]...), nil
}

// RunAnnualPromotion performs an idempotent academic year rollover (e.g., July 1): P1->P2...P5->P6, P6->Alumni.
func (s *Service) RunAnnualPromotion(targetAcademicYear int) RolloverResult {
	res, _ := s.RunAnnualPromotionContext(context.Background(), targetAcademicYear)
	return res
}

func (s *Service) RunAnnualPromotionContext(ctx context.Context, targetAcademicYear int) (RolloverResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var res RolloverResult
	err := s.mutateDurableLocked(ctx, func(work *Service) error {
		if prev, done := work.rollovers[targetAcademicYear]; done {
			prev.AlreadyRan = true
			res = prev
			return nil
		}
		r := RolloverResult{TargetYear: targetAcademicYear}
		for _, cls := range work.classes {
			if cls.AcademicYear >= targetAcademicYear {
				continue
			}
			cls.AcademicYear = targetAcademicYear
			if cls.Grade < 6 {
				cls.Grade++
			}
			for i := range cls.Students {
				if cls.Students[i].Alumni {
					continue
				}
				if cls.Students[i].Grade >= 6 {
					cls.Students[i].Alumni = true
					r.AlumniCount++
				} else {
					cls.Students[i].Grade++
					r.PromotedCount++
				}
			}
		}
		work.rollovers[targetAcademicYear] = r
		res = r
		return nil
	})
	if err != nil {
		return RolloverResult{}, err
	}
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

func (h *Handler) resolveTeacher(ctx context.Context, in authIn) (string, string, error) {
	tok := in.CookieAccess
	if tok == "" && strings.HasPrefix(strings.ToLower(in.Authorization), "bearer ") {
		tok = strings.TrimSpace(in.Authorization[7:])
	}
	if h.authSvc == nil || tok == "" {
		return "", "", huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return "", "", huma.Error401Unauthorized("authentication required")
		}
		return "", "", err
	}
	// School admins have no school association in this in-memory service.
	// Deny them until access can be scoped rather than grant cross-school access.
	if p.Role != auth.RoleTeacher && p.Role != auth.RoleAdmin {
		return "", "", huma.Error403Forbidden("teacher or admin required")
	}
	return p.ID, string(p.Role), nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "teacher-list-classes",
		Method:      http.MethodGet,
		Path:        "/api/v1/teacher/classes",
		Summary:     "List classrooms scoped strictly to the authenticated teacher",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			Classes []Classroom `json:"classes"`
		}
	}, error) {
		tid, role, err := h.resolveTeacher(ctx, *in)
		if err != nil {
			return nil, err
		}
		classes, err := h.svc.ListClassesContext(ctx, tid, role)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load classrooms")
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
		Summary:     "Create a new classroom",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SchoolName string `json:"schoolName"`
			Name       string `json:"name"`
			Grade      int    `json:"grade"`
		}
	}) (*struct{ Body Classroom }, error) {
		tid, _, err := h.resolveTeacher(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		created, err := h.svc.CreateClassContext(ctx, tid, in.Body.SchoolName, in.Body.Name, in.Body.Grade)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to create classroom")
		}
		return &struct{ Body Classroom }{Body: created}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-import-csv",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/classes/{classId}/import-csv",
		Summary:     "Bulk import students from CSV with validation report & login credentials",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID string `path:"classId"`
		Body    struct {
			CSVContent string `json:"csvContent"`
		}
	}) (*struct{ Body CSVImportReport }, error) {
		tid, role, err := h.resolveTeacher(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		rep, err := h.svc.ImportCSVContext(ctx, tid, role, in.ClassID, in.Body.CSVContent)
		if err != nil {
			if errors.Is(err, ErrForbiddenClass) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, ErrClassNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if strings.Contains(err.Error(), "invalid csv format") {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to import csv roster")
		}
		return &struct{ Body CSVImportReport }{Body: rep}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-class-heatmap",
		Method:      http.MethodGet,
		Path:        "/api/v1/teacher/classes/{classId}/heatmap",
		Summary:     "Get class proficiency heatmap & weak-topic drilldown",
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
		tid, role, err := h.resolveTeacher(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		cells, err := h.svc.GetClassHeatmapLocalizedContext(ctx, tid, role, in.ClassID, in.Locale)
		if err != nil {
			if errors.Is(err, ErrClassNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrForbiddenClass) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load class heatmap")
		}
		assigns, err := h.svc.ListBulkAssignmentsContext(ctx, tid, role, in.ClassID)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load class assignments")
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
		Summary:     "Create a class-wide bulk math revision assignment",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ClassID string `path:"classId"`
		Body    struct {
			Title         string   `json:"title"`
			DueDate       string   `json:"dueDate"`
			SkillCodes    []string `json:"skillCodes"`
			QuestionCount int      `json:"questionCount"`
		}
	}) (*struct{ Body BulkAssignmentRecord }, error) {
		tid, role, err := h.resolveTeacher(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		rec, err := h.svc.CreateBulkAssignmentContext(ctx, tid, role, in.ClassID, in.Body.Title, in.Body.DueDate, in.Body.SkillCodes, in.Body.QuestionCount)
		if err != nil {
			if errors.Is(err, ErrInvalidInput) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			if errors.Is(err, ErrClassNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrForbiddenClass) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to create bulk assignment")
		}
		return &struct{ Body BulkAssignmentRecord }{Body: rec}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "teacher-annual-rollover",
		Method:      http.MethodPost,
		Path:        "/api/v1/teacher/rollover",
		Summary:     "Run idempotent annual automatic grade promotion (P1->P2..P6->Alumni)",
		Tags:        []string{"Teacher"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			AcademicYear int `json:"academicYear"`
		}
	}) (*struct{ Body RolloverResult }, error) {
		_, role, err := h.resolveTeacher(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if role != string(auth.RoleAdmin) {
			return nil, huma.Error403Forbidden("admin required")
		}
		yr := in.Body.AcademicYear
		if yr < 2026 {
			yr = 2027
		}
		res, err := h.svc.RunAnnualPromotionContext(ctx, yr)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to execute annual promotion")
		}
		return &struct{ Body RolloverResult }{Body: res}, nil
	})
}
