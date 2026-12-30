package assignments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
)

// Bounds for parent-built assignments; each item is rendered on every read.
const (
	MaxTitleLen  = 120
	MaxTemplates = 20
)

var (
	ErrAssignmentNotFound = errors.New("assignment not found")
	ErrNotLinkedChild     = errors.New("parent can only assign to linked children")
	ErrInvalidInput       = errors.New("invalid input")
	// ErrRewardUnavailable means the completion AC could not be credited; it can be retried.
	ErrRewardUnavailable = errors.New("assignment reward could not be credited; please retry")
	// ErrSubmissionConflict means a concurrent request replaced the assignment
	// with different questions, so this answer was not stored.
	ErrSubmissionConflict = errors.New("assignment changed while submitting; reopen it and try again")
)

type AssignedByRole string

const (
	AssignedBySystem  AssignedByRole = "SYSTEM"
	AssignedByParent  AssignedByRole = "PARENT"
	AssignedByTeacher AssignedByRole = "TEACHER"
)

type AssignmentSummary struct {
	ID             string         `json:"id"`
	Title          string         `json:"title"`
	AssignedByRole AssignedByRole `json:"assignedByRole"`
	AssignedByName string         `json:"assignedByName"`
	AcademicYear   int            `json:"academicYear"`
	DueDate        string         `json:"dueDate"`
	Status         string         `json:"status"` // INCOMPLETE | COMPLETE
	QuestionCount  int            `json:"questionCount"`
	CompletedCount int            `json:"completedCount"`
	Score          int            `json:"score"`
	RewardAC       int            `json:"rewardAc"`
}

type AssignmentQuestionView struct {
	Index           int                         `json:"index"`
	Question        mathengine.RenderedQuestion `json:"question"`
	SubmittedAnswer map[string]string           `json:"submittedAnswer,omitempty"`
	IsCorrect       *bool                       `json:"isCorrect,omitempty"`
	WorkedSolution  *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

type AssignmentDetail struct {
	Summary   AssignmentSummary        `json:"summary"`
	Questions []AssignmentQuestionView `json:"questions"`
}

type itemSpec struct {
	templateCode     string
	generatorVersion int
	seed             int64
}

type assignmentRecord struct {
	id             string
	studentID      string
	title          string
	assignedByRole AssignedByRole
	assignedByName string
	academicYear   int
	dueDate        string
	rewardAC       int
	items          []itemSpec
	submitted      map[int]map[string]string
	submittedAt    map[int]int64
	correct        map[int]bool
	completed      bool
	rewarded       bool
	persisted      bool
	revision       uint64
	requestID      string
}

type Service struct {
	mu          sync.Mutex
	ledger      economy.Ledger
	pool        *pgxpool.Pool
	store       state.Store
	records     map[string]*assignmentRecord
	parentLinks map[string][]string // parentID -> []studentID
}

func NewService(ledger economy.Ledger) *Service {
	svc := &Service{
		ledger:  ledger,
		records: make(map[string]*assignmentRecord),
		parentLinks: map[string][]string{
			"demo-parent": {"demo-pilot1"},
		},
	}
	svc.seedDefaults("demo-pilot1")
	return svc
}

func NewServiceWithDeps(pool *pgxpool.Pool, store state.Store, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.pool = pool
	svc.store = store
	return svc
}

type assignmentState struct {
	Records map[string]assignmentRecordDTO `json:"records"`
}

type assignmentRecordDTO struct {
	ID             string                    `json:"id"`
	StudentID      string                    `json:"studentId"`
	Title          string                    `json:"title"`
	AssignedByRole AssignedByRole            `json:"assignedByRole"`
	AssignedByName string                    `json:"assignedByName"`
	AcademicYear   int                       `json:"academicYear"`
	DueDate        string                    `json:"dueDate"`
	RewardAC       int                       `json:"rewardAc"`
	Items          []itemSpecDTO             `json:"items"`
	Submitted      map[int]map[string]string `json:"submitted"`
	SubmittedAt    map[int]int64             `json:"submittedAt,omitempty"`
	Correct        map[int]bool              `json:"correct"`
	Completed      bool                      `json:"completed"`
	Rewarded       bool                      `json:"rewarded"`
	RequestID      string                    `json:"requestId,omitempty"`
}

type itemSpecDTO struct {
	TemplateCode     string `json:"templateCode"`
	GeneratorVersion int    `json:"generatorVersion,omitempty"`
	Seed             int64  `json:"seed"`
}

func toRecordDTO(r *assignmentRecord) assignmentRecordDTO {
	items := make([]itemSpecDTO, len(r.items))
	for i, item := range r.items {
		items[i] = itemSpecDTO{TemplateCode: item.templateCode, GeneratorVersion: item.generatorVersion, Seed: item.seed}
	}
	submitted := make(map[int]map[string]string, len(r.submitted))
	for q, answers := range r.submitted {
		copied := make(map[string]string, len(answers))
		for key, value := range answers {
			copied[key] = value
		}
		submitted[q] = copied
	}
	submittedAt := make(map[int]int64, len(r.submittedAt))
	for q, at := range r.submittedAt {
		submittedAt[q] = at
	}
	correct := make(map[int]bool, len(r.correct))
	for q, ok := range r.correct {
		correct[q] = ok
	}
	return assignmentRecordDTO{
		ID: r.id, StudentID: r.studentID, Title: r.title,
		AssignedByRole: r.assignedByRole, AssignedByName: r.assignedByName,
		AcademicYear: r.academicYear, DueDate: r.dueDate, RewardAC: r.rewardAC,
		Items: items, Submitted: submitted, SubmittedAt: submittedAt, Correct: correct,
		Completed: r.completed, Rewarded: r.rewarded, RequestID: r.requestID,
	}
}

func (d assignmentRecordDTO) toRecord() *assignmentRecord {
	items := make([]itemSpec, len(d.Items))
	for i, item := range d.Items {
		items[i] = itemSpec{templateCode: item.TemplateCode, generatorVersion: item.GeneratorVersion, seed: item.Seed}
	}
	submitted := d.Submitted
	if submitted == nil {
		submitted = make(map[int]map[string]string)
	}
	submittedAt := d.SubmittedAt
	if submittedAt == nil {
		submittedAt = make(map[int]int64)
	}
	correct := d.Correct
	if correct == nil {
		correct = make(map[int]bool)
	}
	return &assignmentRecord{
		id: d.ID, studentID: d.StudentID, title: d.Title,
		assignedByRole: d.AssignedByRole, assignedByName: d.AssignedByName,
		academicYear: d.AcademicYear, dueDate: d.DueDate, rewardAC: d.RewardAC,
		items: items, submitted: submitted, submittedAt: submittedAt, correct: correct,
		completed: d.Completed, rewarded: d.Rewarded,
		persisted: true, revision: 1, requestID: d.RequestID,
	}
}

// ensureStudentLoaded refreshes the student's assignments from the store and merges
// records written by other instances; the mutex is never held while the store queries.
func (s *Service) ensureStudentLoaded(ctx context.Context, studentID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	var st assignmentState
	if _, err := s.store.Load(ctx, studentID, "assignments", &st); err != nil {
		return err
	}
	s.mu.Lock()
	for id, dto := range st.Records {
		if local, ok := s.records[id]; ok {
			// Keep newer local submissions while importing records written by
			// another instance.
			merged := mergeAssignmentRecord(dto, toRecordDTO(local))
			rec := merged.toRecord()
			if !local.persisted {
				rec.persisted = false
			}
			if local.revision > 0 {
				rec.revision = local.revision
			}
			s.records[id] = rec
		} else {
			s.records[id] = dto.toRecord()
		}
	}
	s.reconcileRequestAliasesLocked(studentID)
	s.mu.Unlock()

	// A merge may have completed an assignment while this instance was
	// offline; award any pending completion reward once on load.
	if s.ledger != nil {
		type pendingReward struct {
			id        string
			requestID string
		}
		s.mu.Lock()
		pending := make([]pendingReward, 0)
		needsPersist := false
		for _, rec := range s.records {
			if rec.studentID == studentID && rec.completed && !rec.rewarded {
				pending = append(pending, pendingReward{id: rec.id, requestID: rec.requestID})
				if !rec.persisted {
					needsPersist = true
				}
			}
		}
		s.mu.Unlock()
		if needsPersist {
			// The completed answer must be durable before its reward is
			// credited; if storage is unavailable, defer the credit and keep
			// read-only assignment loading available.
			if err := s.persistStudent(ctx, studentID); err != nil {
				slog.WarnContext(ctx, "assignment completion persist failed; reward deferred", "err", err)
				return nil
			}
		}
		// Persistence may have folded a local record into a durable alias.
		// Resolve the IDs and drop progress the durable record did not keep.
		s.mu.Lock()
		resolved := make([]*assignmentRecord, 0, len(pending))
		for _, p := range pending {
			var rec *assignmentRecord
			if p.requestID != "" {
				for _, candidate := range s.records {
					if candidate.studentID == studentID && candidate.requestID == p.requestID {
						rec = candidate
						break
					}
				}
			}
			if rec == nil {
				rec = s.records[p.id]
			}
			if rec != nil && rec.completed && !rec.rewarded && rec.persisted {
				resolved = append(resolved, rec)
			}
		}
		s.mu.Unlock()
		awarded := false
		for _, rec := range resolved {
			if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyAC,
				Delta:          int64(rec.rewardAC),
				SourceType:     "ASSIGNMENT_COMPLETE",
				SourceID:       rec.id,
				IdempotencyKey: fmt.Sprintf("asgn:%s:%s", rec.id, studentID),
			}); err != nil {
				// Reads must stay available while a reward is retryable; the
				// next load or submission attempt will reconcile it.
				slog.WarnContext(ctx, "assignment reward reconciliation failed", "assignment", rec.id, "err", err)
				continue
			}
			s.mu.Lock()
			rec.rewarded = true
			rec.revision++
			s.mu.Unlock()
			awarded = true
		}
		if awarded {
			if err := s.persistStudent(ctx, studentID); err != nil {
				return err
			}
		}
	}
	return nil
}

// reconcileRequestAliasesLocked folds a local record whose create failed into
// the durable record another instance stored for the same request ID. It runs
// before any read or submission so a local duplicate can never be graded or
// rewarded.
func (s *Service) reconcileRequestAliasesLocked(studentID string) {
	durableByRequest := make(map[string]string)
	for id, rec := range s.records {
		if rec.studentID == studentID && rec.requestID != "" && rec.persisted {
			durableByRequest[rec.requestID] = id
		}
	}
	for id, rec := range s.records {
		if rec.studentID != studentID || rec.persisted || rec.requestID == "" {
			continue
		}
		durableID, ok := durableByRequest[rec.requestID]
		if !ok || durableID == id {
			continue
		}
		if durable, ok := s.records[durableID]; ok {
			merged := mergeAssignmentRecord(toRecordDTO(durable), toRecordDTO(rec)).toRecord()
			// The durable record has not stored this local progress yet, even
			// when the local record itself was persisted under its old ID.
			hasProgress := len(rec.submitted) > 0 || rec.completed || rec.rewarded
			merged.persisted = !hasProgress
			merged.revision = durable.revision
			if hasProgress {
				merged.revision++
			}
			s.records[durableID] = merged
		}
		delete(s.records, id)
	}
}

func sameAnswerMap(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for key, value := range a {
		if b[key] != value {
			return false
		}
	}
	return true
}

func sameAssignmentItems(a, b []itemSpecDTO) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].TemplateCode != b[i].TemplateCode || a[i].GeneratorVersion != b[i].GeneratorVersion || a[i].Seed != b[i].Seed {
			return false
		}
	}
	return true
}

func mergeAssignmentRecord(existing, snap assignmentRecordDTO) assignmentRecordDTO {
	// Assignment identity and question seeds are immutable once durable; only
	// progress and reward state may be merged from a concurrent snapshot.
	merged := existing
	if !sameAssignmentItems(existing.Items, snap.Items) {
		// A request-ID alias with different questions is a different assignment;
		// never copy its answers or correctness onto the durable record.
		return merged
	}
	merged.Completed = existing.Completed || snap.Completed
	merged.Rewarded = existing.Rewarded || snap.Rewarded
	submitted := make(map[int]map[string]string, len(existing.Submitted)+len(snap.Submitted))
	submittedAt := make(map[int]int64, len(existing.SubmittedAt)+len(snap.SubmittedAt))
	for q, answers := range existing.Submitted {
		submitted[q] = answers
		submittedAt[q] = existing.SubmittedAt[q]
	}
	correct := make(map[int]bool, len(existing.Correct)+len(snap.Correct))
	for q, ok := range existing.Correct {
		correct[q] = ok
	}
	for q, answers := range snap.Submitted {
		if at, ok := existing.SubmittedAt[q]; !ok || snap.SubmittedAt[q] >= at {
			submitted[q] = answers
			submittedAt[q] = snap.SubmittedAt[q]
			// Correctness travels with the answer and timestamp that won the
			// merge; a losing snapshot must not overwrite the stored result.
			if val, exists := snap.Correct[q]; exists {
				correct[q] = val
			} else {
				delete(correct, q)
			}
		}
	}
	merged.Submitted = submitted
	merged.SubmittedAt = submittedAt
	merged.Correct = correct
	merged.Completed = merged.Completed || len(submitted) == len(merged.Items)
	return merged
}

func mergeAssignmentState(currentRaw []byte, snapshot assignmentState) (any, error) {
	merged, _, err := mergeAssignmentStateAliases(currentRaw, snapshot)
	return merged, err
}

// mergeAssignmentStateAliases merges a snapshot into the stored document and also reports which
// local assignment IDs were folded into an existing durable record with the same request ID
// (localID -> durableID), so the caller can reconcile memory with what was actually stored.
func mergeAssignmentStateAliases(currentRaw []byte, snapshot assignmentState) (assignmentState, map[string]string, error) {
	aliases := make(map[string]string)
	current := assignmentState{Records: make(map[string]assignmentRecordDTO)}
	if len(currentRaw) > 0 {
		if err := json.Unmarshal(currentRaw, &current); err != nil {
			return assignmentState{}, nil, err
		}
	}
	if current.Records == nil {
		current.Records = make(map[string]assignmentRecordDTO)
	}
	requestIDs := make(map[string]string)
	for id, rec := range current.Records {
		if rec.RequestID != "" {
			requestIDs[rec.StudentID+"\x00"+rec.RequestID] = id
		}
	}
	for id, snap := range snapshot.Records {
		if snap.RequestID != "" {
			if existingID, ok := requestIDs[snap.StudentID+"\x00"+snap.RequestID]; ok {
				current.Records[existingID] = mergeAssignmentRecord(current.Records[existingID], snap)
				if existingID != id {
					aliases[id] = existingID
				}
				continue
			}
		}
		if existing, ok := current.Records[id]; ok {
			current.Records[id] = mergeAssignmentRecord(existing, snap)
		} else {
			current.Records[id] = snap
		}
	}
	return current, aliases, nil
}

func (s *Service) persistStudent(ctx context.Context, studentID string) error {
	return s.persistStudentAttemptWith(ctx, studentID, true, nil, nil)
}

func (s *Service) persistStudentAttempt(ctx context.Context, studentID string, allowRetry bool) error {
	return s.persistStudentAttemptWith(ctx, studentID, allowRetry, nil, nil)
}

func (s *Service) persistStudentAttemptWith(ctx context.Context, studentID string, allowRetry bool, override *assignmentRecordDTO, capture func(pgx.Tx, any) error) error {
	if s.store == nil || !isUUID(studentID) {
		s.mu.Lock()
		for _, rec := range s.records {
			if rec.studentID == studentID {
				rec.persisted = true
			}
		}
		s.mu.Unlock()
		return nil
	}
	s.mu.Lock()
	st := assignmentState{Records: make(map[string]assignmentRecordDTO)}
	revisions := make(map[string]uint64)
	for id, rec := range s.records {
		if rec.studentID == studentID {
			st.Records[id] = toRecordDTO(rec)
			revisions[id] = rec.revision
		}
	}
	if override != nil {
		if existing, ok := st.Records[override.ID]; ok {
			st.Records[override.ID] = mergeAssignmentRecord(existing, *override)
		} else {
			st.Records[override.ID] = *override
		}
	}
	s.mu.Unlock()
	var err error
	var aliases map[string]string
	var durable assignmentState
	merge := func(current []byte) (any, error) {
		merged, a, mergeErr := mergeAssignmentStateAliases(current, st)
		durable, aliases = merged, a
		return merged, mergeErr
	}
	if pg, ok := s.store.(*state.PGStore); ok && s.pool != nil && capture != nil {
		err = pg.SaveMergedWith(ctx, studentID, "assignments", merge, capture)
	} else if ms, ok := s.store.(state.MergeStore); ok {
		err = ms.SaveMerged(ctx, studentID, "assignments", merge)
	} else {
		err = s.store.Save(ctx, studentID, "assignments", st)
	}
	if err != nil {
		return err
	}
	s.mu.Lock()
	// A concurrent create (e.g. on another instance) with the same request ID won the durable
	// slot: drop our local duplicate and adopt the stored record, so responses and later reads
	// use an ID every instance can load.
	needsSecondSave := false
	for localID, durableID := range aliases {
		if dto, ok := durable.Records[durableID]; ok {
			if existing, exists := s.records[durableID]; exists {
				merged := mergeAssignmentRecord(toRecordDTO(existing), dto).toRecord()
				merged.revision = existing.revision
				merged.persisted = existing.persisted
				s.records[durableID] = merged
			} else {
				rec := dto.toRecord()
				rec.persisted = true
				s.records[durableID] = rec
			}
		}
		local, localExists := s.records[localID]
		if localExists && local.revision != revisions[localID] {
			// Progress arrived after the save snapshot; carry it into the
			// durable record and persist again before acknowledging.
			if durableRec, ok := s.records[durableID]; ok {
				merged := mergeAssignmentRecord(toRecordDTO(durableRec), toRecordDTO(local)).toRecord()
				merged.persisted = false
				merged.revision = durableRec.revision + 1
				s.records[durableID] = merged
				needsSecondSave = true
			}
		}
		delete(s.records, localID)
		delete(revisions, localID)
	}
	for id, rec := range s.records {
		if rec.studentID == studentID && rec.revision == revisions[id] {
			rec.persisted = true
		}
	}
	s.mu.Unlock()
	if needsSecondSave && allowRetry {
		return s.persistStudentAttempt(ctx, studentID, false)
	}
	return nil
}

func (s *Service) seedDefaults(studentID string) {
	s.records["asgn-1"] = &assignmentRecord{
		id:             "asgn-1",
		studentID:      studentID,
		title:          "Weekly Orbit Warmup: Addition & Place Value",
		assignedByRole: AssignedBySystem,
		assignedByName: "PlanetLogi",
		academicYear:   2026,
		dueDate:        "2026-12-03",
		rewardAC:       5,
		items: []itemSpec{
			{templateCode: "g1_add_within_20", generatorVersion: mathengine.CurrentTemplateVersion("g1_add_within_20"), seed: 701},
			{templateCode: "g1_sub_within_20", generatorVersion: mathengine.CurrentTemplateVersion("g1_sub_within_20"), seed: 702},
			{templateCode: "g1_place_value_tens_ones", generatorVersion: mathengine.CurrentTemplateVersion("g1_place_value_tens_ones"), seed: 703},
			{templateCode: "g1_pattern_hots", generatorVersion: mathengine.CurrentTemplateVersion("g1_pattern_hots"), seed: 704},
		},
		submitted:   make(map[int]map[string]string),
		submittedAt: make(map[int]int64),
		correct:     make(map[int]bool),
	}
}

func (s *Service) LinkParentChild(parentID, studentID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.parentLinks[parentID] = append(s.parentLinks[parentID], studentID)
}

// isUUID reports whether studentID is a real (PostgreSQL-backed) ID.
func isUUID(s string) bool { return reqguard.IsUUID(s) }

func (s *Service) isLinked(ctx context.Context, parentID, studentID string) (bool, error) {
	if s.pool != nil {
		if !isUUID(parentID) || !isUUID(studentID) {
			return parentID == "demo-parent" && studentID == "demo-pilot1", nil
		}
		var ok bool
		err := s.pool.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM student_profiles
				WHERE id = $1::uuid AND parent_account_id = $2::uuid
			)
		`, studentID, parentID).Scan(&ok)
		return ok, err
	}
	if parentID == "demo-parent" && studentID == "demo-pilot1" {
		return true, nil
	}
	for _, cid := range s.parentLinks[parentID] {
		if cid == studentID {
			return true, nil
		}
	}
	return false, nil
}

func (s *Service) ListForStudent(ctx context.Context, studentID, statusFilter, assignedByFilter string, year int) ([]AssignmentSummary, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]AssignmentSummary, 0)
	for _, r := range s.records {
		if r.studentID != studentID {
			continue
		}
		st := "INCOMPLETE"
		if r.completed {
			st = "COMPLETE"
		}
		if statusFilter != "" && statusFilter != "ALL" && st != statusFilter {
			continue
		}
		if assignedByFilter != "" && assignedByFilter != "ALL" && string(r.assignedByRole) != assignedByFilter {
			continue
		}
		if year > 0 && r.academicYear != year {
			continue
		}
		out = append(out, toSummary(r))
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].DueDate != out[j].DueDate {
			return out[i].DueDate < out[j].DueDate
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func assignmentSeed(requestID string, index int) int64 {
	const offset = 1469598103934665603
	const prime = 1099511628211
	h := uint64(offset)
	for _, r := range requestID {
		h ^= uint64(r)
		h *= prime
	}
	return int64(h) + int64(index*7919)
}

func (s *Service) CreateParentCustomAssignment(ctx context.Context, parentID, parentName, studentID, title, dueDate string, templateCodes []string, requestID string) (AssignmentSummary, error) {
	if title == "" || utf8.RuneCountInString(title) > MaxTitleLen {
		return AssignmentSummary{}, fmt.Errorf("%w: title must be 1..%d characters", ErrInvalidInput, MaxTitleLen)
	}
	if len(templateCodes) == 0 || len(templateCodes) > MaxTemplates {
		return AssignmentSummary{}, fmt.Errorf("%w: between 1 and %d question templates are required", ErrInvalidInput, MaxTemplates)
	}
	linked, err := s.isLinked(ctx, parentID, studentID)
	if err != nil {
		return AssignmentSummary{}, err
	}
	if !linked {
		return AssignmentSummary{}, ErrNotLinkedChild
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return AssignmentSummary{}, err
	}
	s.mu.Lock()
	summary, err := func() (AssignmentSummary, error) {
		if len(templateCodes) == 0 {
			return AssignmentSummary{}, fmt.Errorf("%w: at least one question template is required", ErrInvalidInput)
		}
		// A retried create request reuses its stable request ID, so an
		// ambiguous save outcome cannot produce a duplicate assignment.
		if requestID != "" {
			for _, rec := range s.records {
				if rec.studentID == studentID && rec.requestID == requestID {
					return toSummary(rec), nil
				}
			}
		}
		// UUIDs stay unique across restarts and replicas, so reward idempotency
		// keys never collide with a previous assignment.
		id := "asgn-" + uuid.NewString()
		items := make([]itemSpec, 0, len(templateCodes))
		for i, code := range templateCodes {
			if _, ok := mathengine.GenerateByCode(code, int64(1000+i), "en"); !ok {
				return AssignmentSummary{}, fmt.Errorf("%w: unknown question template %q", ErrInvalidInput, code)
			}
			seed := time.Now().UnixNano() + int64(i*7919)
			if requestID != "" {
				// A retried create must reproduce the same questions; otherwise
				// a local retry and the durable alias describe different items.
				seed = assignmentSeed(requestID, i)
			}
			items = append(items, itemSpec{templateCode: code, generatorVersion: mathengine.CurrentTemplateVersion(code), seed: seed})
		}
		if dueDate == "" {
			dueDate = time.Now().UTC().AddDate(0, 0, 7).Format("2006-01-02")
		} else if _, err := time.Parse("2006-01-02", dueDate); err != nil {
			return AssignmentSummary{}, fmt.Errorf("%w: dueDate must use YYYY-MM-DD", ErrInvalidInput)
		}
		rec := &assignmentRecord{
			id:             id,
			studentID:      studentID,
			title:          title,
			assignedByRole: AssignedByParent,
			assignedByName: parentName,
			academicYear:   time.Now().UTC().Year(),
			dueDate:        dueDate,
			rewardAC:       5,
			items:          items,
			submitted:      make(map[int]map[string]string),
			submittedAt:    make(map[int]int64),
			correct:        make(map[int]bool),
			revision:       1,
			requestID:      requestID,
		}
		s.records[id] = rec
		return toSummary(rec), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return AssignmentSummary{}, err
	}
	if err := s.persistStudent(ctx, studentID); err != nil {
		return AssignmentSummary{}, err
	}
	if requestID != "" {
		// Answer with the durable record for this request (it may have been created by a
		// concurrent request with the same request ID).
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, rec := range s.records {
			if rec.studentID == studentID && rec.requestID == requestID {
				return toSummary(rec), nil
			}
		}
	}
	return summary, nil
}

func (s *Service) GetDetail(ctx context.Context, studentID, assignmentID, locale string) (AssignmentDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return AssignmentDetail{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	rec, ok := s.records[assignmentID]
	if !ok || rec.studentID != studentID {
		return AssignmentDetail{}, ErrAssignmentNotFound
	}
	return renderDetail(rec, locale), nil
}

// refreshAssignment reloads the durable assignment (and any request-ID alias)
// without running reward reconciliation, so a response can compare the answer
// that actually committed.
func (s *Service) refreshAssignment(ctx context.Context, studentID, assignmentID, requestID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	var st assignmentState
	if _, err := s.store.Load(ctx, studentID, "assignments", &st); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	local := s.records[assignmentID]
	durableID := assignmentID
	dto, found := st.Records[durableID]
	if !found && requestID != "" {
		for id, candidate := range st.Records {
			if candidate.StudentID == studentID && candidate.RequestID == requestID {
				durableID = id
				dto = candidate
				found = true
				break
			}
		}
	}
	if !found {
		return nil
	}
	// Persistence may have folded this local ID into the durable one; keep the
	// progress and durability state of the canonical local record.
	if local == nil && durableID != assignmentID {
		local = s.records[durableID]
	}
	merged := dto
	if local != nil {
		merged = mergeAssignmentRecord(dto, toRecordDTO(local))
	}
	rec := merged.toRecord()
	if local != nil && local.revision > 0 {
		rec.revision = local.revision
	}
	// Keep the local durability state: a concurrent submission may have merged
	// progress that this refresh did not save, and crediting its reward before
	// that answer is durable is forbidden.
	rec.persisted = local == nil || local.persisted
	s.records[durableID] = rec
	if local != nil && local.id != durableID {
		delete(s.records, local.id)
	}
	return nil
}

func (s *Service) SubmitQuestion(ctx context.Context, studentID, assignmentID string, qIndex int, answers map[string]string, locale string) (mathengine.GradeResult, AssignmentDetail, error) {
	if err := reqguard.ValidateAnswers(answers); err != nil {
		return mathengine.GradeResult{}, AssignmentDetail{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return mathengine.GradeResult{}, AssignmentDetail{}, err
	}

	s.mu.Lock()
	var res mathengine.GradeResult
	var rewardAC int
	var rewardID string
	var rewardRequestID string
	var assignmentRequestID string
	var localItems []itemSpecDTO
	var gradedAnswers map[string]string
	var submissionDiscarded bool
	var needsReward bool
	var alreadySubmitted bool
	var candidateDTO *assignmentRecordDTO
	var candidateRevision uint64
	var attemptItem itemSpecDTO
	detail, err := func() (AssignmentDetail, error) {
		rec, ok := s.records[assignmentID]
		if !ok || rec.studentID != studentID {
			return AssignmentDetail{}, ErrAssignmentNotFound
		}
		assignmentRequestID = rec.requestID
		localItems = toRecordDTO(rec).Items
		if qIndex < 1 || qIndex > len(rec.items) {
			return AssignmentDetail{}, fmt.Errorf("%w: invalid question index", ErrInvalidInput)
		}
		item := rec.items[qIndex-1]
		attemptItem = localItems[qIndex-1]
		prob, _ := mathengine.GenerateByCodeVersion(item.templateCode, item.generatorVersion, item.seed, locale)
		if err := mathengine.ValidateSubmission(prob, answers); err != nil {
			return AssignmentDetail{}, err
		}
		if _, done := rec.submitted[qIndex]; done {
			alreadySubmitted = true
			// Retry only flushes an unpersisted snapshot or an uncredited
			// reward; stored answers are never overwritten.
			if !rec.persisted || (rec.completed && !rec.rewarded && s.ledger != nil) {
				if rec.completed && !rec.rewarded && s.ledger != nil {
					needsReward = true
					rewardAC = rec.rewardAC
					rewardID = rec.id
					rewardRequestID = rec.requestID
				}
			}
			// Re-submitting an answered question is idempotent: the stored answer and its result
			// are returned (never overwritten), so a client retrying after a failed response gets
			// the real outcome instead of an error.
			gradedAnswers = rec.submitted[qIndex]
			res = mathengine.Grade(prob, gradedAnswers)
			return renderDetail(rec, locale), nil
		}
		// Clone before mutating so a failed persistence or mistake capture
		// cannot leave rolled-back state in memory.
		dto := toRecordDTO(rec)
		candidate := dto.toRecord()
		gradedAnswers = answers
		res = mathengine.Grade(prob, gradedAnswers)
		candidate.submitted[qIndex] = answers
		candidate.submittedAt[qIndex] = time.Now().UnixNano()
		candidate.correct[qIndex] = res.IsCorrect
		candidate.completed = len(candidate.submitted) == len(candidate.items)
		candidate.revision = rec.revision + 1
		candidate.persisted = false
		if candidate.completed {
			if !candidate.rewarded && s.ledger != nil {
				needsReward = true
				rewardAC = candidate.rewardAC
				rewardID = candidate.id
				rewardRequestID = candidate.requestID
			} else if s.ledger == nil {
				candidate.rewarded = true
			}
		}
		outDTO := toRecordDTO(candidate)
		candidateDTO = &outDTO
		candidateRevision = candidate.revision
		return renderDetail(candidate, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return res, detail, err
	}

	// Capture before mutating memory or awarding AC when running without a store.
	if !alreadySubmitted && !res.IsCorrect && s.pool != nil && s.store == nil && isUUID(studentID) {
		if err := mistakes.Capture(ctx, s.pool, studentID, "assignments", assignmentID, qIndex, attemptItem.TemplateCode, attemptItem.GeneratorVersion, attemptItem.Seed); err != nil {
			return res, detail, err
		}
	}

	applyCandidate := func(persisted bool) {
		if candidateDTO == nil {
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if existing, ok := s.records[candidateDTO.ID]; ok {
			merged := mergeAssignmentRecord(toRecordDTO(existing), *candidateDTO).toRecord()
			if existing.revision >= candidateRevision {
				merged.revision = existing.revision + 1
			} else {
				merged.revision = candidateRevision
			}
			merged.persisted = persisted || s.store == nil || !isUUID(studentID)
			s.records[candidateDTO.ID] = merged
		} else if !persisted {
			rec := candidateDTO.toRecord()
			rec.persisted = s.store == nil || !isUUID(studentID)
			s.records[candidateDTO.ID] = rec
		}
		candidateDTO = nil
	}

	var capture func(pgx.Tx, any) error
	if !alreadySubmitted && !res.IsCorrect && s.pool != nil {
		capture = func(tx pgx.Tx, value any) error {
			durableID := assignmentID
			if assignmentRequestID != "" {
				for id, r := range value.(assignmentState).Records {
					if r.StudentID == studentID && r.RequestID == assignmentRequestID {
						durableID = id
						break
					}
				}
			}
			if r, ok := value.(assignmentState).Records[durableID]; ok {
				if !sameAssignmentItems(localItems, r.Items) || !sameAnswerMap(r.Submitted[qIndex], gradedAnswers) {
					return nil
				}
			}
			return mistakes.Capture(ctx, tx, studentID, "assignments", durableID, qIndex, attemptItem.TemplateCode, attemptItem.GeneratorVersion, attemptItem.Seed)
		}
	}

	resolveAliases := func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		found := false
		if assignmentRequestID != "" {
			for id, rec := range s.records {
				if rec.studentID == studentID && rec.requestID == assignmentRequestID {
					assignmentID = id
					detail = renderDetail(rec, locale)
					submissionDiscarded = !sameAssignmentItems(localItems, toRecordDTO(rec).Items) ||
						!sameAnswerMap(rec.submitted[qIndex], gradedAnswers)
					found = true
					break
				}
			}
		}
		if !found {
			// Assignments created without a request ID cannot be matched by
			// alias, so compare the refreshed record under its own ID.
			if rec, ok := s.records[assignmentID]; ok && rec.studentID == studentID {
				detail = renderDetail(rec, locale)
				submissionDiscarded = !sameAssignmentItems(localItems, toRecordDTO(rec).Items) ||
					!sameAnswerMap(rec.submitted[qIndex], gradedAnswers)
			}
		}
		if rewardRequestID != "" {
			for id, rec := range s.records {
				if rec.studentID == studentID && rec.requestID == rewardRequestID {
					rewardID = id
					break
				}
			}
		}
	}

	var rewardErr error
	if needsReward {
		// Make the completing answer durable before crediting: a crash after the credit must
		// never lose the progress that earned it (a retry then only re-attempts the credit,
		// which the idempotency key keeps single).
		if err := s.persistStudentAttemptWith(ctx, studentID, true, candidateDTO, capture); err != nil {
			if capture == nil {
				applyCandidate(false)
			}
			return res, detail, err
		}
		applyCandidate(true)
		capture = nil
		resolveAliases()
		// The durable alias may have different questions and discarded the
		// local completion; only credit a record that is still complete.
		s.mu.Lock()
		if rec, ok := s.records[rewardID]; ok && rec.completed && rec.persisted && !rec.rewarded {
			rewardAC = rec.rewardAC
			detail = renderDetail(rec, locale)
		} else {
			needsReward = false
		}
		s.mu.Unlock()
		// The ledger can block on its own transaction; never hold the service
		// mutex across it. The idempotency key makes a retry safe.
		if needsReward {
			if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyAC,
				Delta:          int64(rewardAC),
				SourceType:     "ASSIGNMENT_COMPLETE",
				SourceID:       rewardID,
				IdempotencyKey: fmt.Sprintf("asgn:%s:%s", rewardID, studentID),
			}); err != nil {
				rewardErr = fmt.Errorf("%w: %v", ErrRewardUnavailable, err)
			} else {
				s.mu.Lock()
				if rec, ok := s.records[rewardID]; ok {
					rec.rewarded = true
					detail = renderDetail(rec, locale)
				}
				s.mu.Unlock()
			}
		}
	}

	// Persist submitted answers even when the reward failed so a retry can
	// award it without re-answering the questions.
	if err := s.persistStudentAttemptWith(ctx, studentID, true, candidateDTO, capture); err != nil {
		if capture == nil {
			applyCandidate(false)
		}
		return res, detail, err
	}
	applyCandidate(true)
	// Refresh from the durable document so the response compares against the
	// answer that actually won any concurrent merge, without crediting a
	// pending reward as a side effect.
	if err := s.refreshAssignment(ctx, studentID, assignmentID, assignmentRequestID); err != nil {
		return res, detail, err
	}
	resolveAliases()
	if submissionDiscarded {
		return res, detail, ErrSubmissionConflict
	}
	if _, transactional := s.store.(*state.PGStore); !alreadySubmitted && !res.IsCorrect && s.pool != nil && s.store != nil && !transactional && isUUID(studentID) {
		if err := mistakes.Capture(ctx, s.pool, studentID, "assignments", assignmentID, qIndex, attemptItem.TemplateCode, attemptItem.GeneratorVersion, attemptItem.Seed); err != nil {
			return res, detail, err
		}
	}
	if rewardErr != nil {
		return res, detail, rewardErr
	}
	return res, detail, nil
}

func toSummary(r *assignmentRecord) AssignmentSummary {
	score := 0
	for _, ok := range r.correct {
		if ok {
			score++
		}
	}
	status := "INCOMPLETE"
	if r.completed {
		status = "COMPLETE"
	}
	return AssignmentSummary{
		ID:             r.id,
		Title:          r.title,
		AssignedByRole: r.assignedByRole,
		AssignedByName: r.assignedByName,
		AcademicYear:   r.academicYear,
		DueDate:        r.dueDate,
		Status:         status,
		QuestionCount:  len(r.items),
		CompletedCount: len(r.submitted),
		Score:          score,
		RewardAC:       r.rewardAC,
	}
}

func renderDetail(r *assignmentRecord, locale string) AssignmentDetail {
	qs := make([]AssignmentQuestionView, len(r.items))
	for i, item := range r.items {
		idx := i + 1
		prob, _ := mathengine.GenerateByCodeVersion(item.templateCode, item.generatorVersion, item.seed, locale)
		qv := AssignmentQuestionView{
			Index:           idx,
			Question:        prob.Question,
			SubmittedAnswer: r.submitted[idx],
		}
		if _, done := r.submitted[idx]; done {
			ok := r.correct[idx]
			qv.IsCorrect = &ok
			sol := prob.Solution
			qv.WorkedSolution = &sol
		}
		qs[i] = qv
	}
	return AssignmentDetail{Summary: toSummary(r), Questions: qs}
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

func (h *Handler) resolveUser(ctx context.Context, in AuthIn) (string, string, auth.Role, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	if h.authSvc == nil {
		return "demo-pilot1", "Budi Santoso", auth.RoleParent, locale, nil
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if tok != "" {
		if p, err := h.authSvc.ResolvePrincipal(ctx, tok); err == nil {
			if p.Role == auth.RoleParent && p.SessionLocked {
				return "", "", "", locale, auth.ErrSessionLocked
			}
			return p.ID, p.DisplayName, p.Role, locale, nil
		}
	}
	return "", "", "", locale, auth.ErrInvalidCredentials
}

func authResolveError(err error) error {
	if errors.Is(err, auth.ErrSessionLocked) {
		return huma.Error403Forbidden("parent session locked; reauthentication required")
	}
	return huma.Error401Unauthorized("authentication required")
}

var authSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

// toHTTPError maps service errors to responses without echoing internal (e.g. database) errors.
func toHTTPError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, ErrNotLinkedChild):
		return huma.Error403Forbidden(err.Error())
	case errors.Is(err, ErrAssignmentNotFound):
		return huma.Error404NotFound(err.Error())
	case errors.Is(err, ErrInvalidInput), errors.Is(err, reqguard.ErrInvalidAnswers), errors.Is(err, mathengine.ErrBlankAnswer):
		return huma.Error400BadRequest(err.Error())
	case errors.Is(err, ErrRewardUnavailable):
		slog.WarnContext(ctx, "assignment reward credit failed", "err", err)
		return huma.Error503ServiceUnavailable(ErrRewardUnavailable.Error())
	case errors.Is(err, ErrSubmissionConflict):
		return huma.Error409Conflict(ErrSubmissionConflict.Error())
	default:
		slog.ErrorContext(ctx, "assignments request failed", "err", err)
		return huma.Error500InternalServerError("internal error")
	}
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "assignments-list",
		Method:      http.MethodGet,
		Path:        "/api/v1/assignments",
		Summary:     "List student assignments with status, year, and assigned-by filters",
		Tags:        []string{"Assignments"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Status     string `query:"status" default:"ALL"`
		AssignedBy string `query:"assignedBy" default:"ALL"`
		Year       int    `query:"year" default:"0"`
	}) (*struct {
		Body struct {
			Assignments []AssignmentSummary `json:"assignments"`
		}
	}, error) {
		id, _, _, _, err := h.resolveUser(ctx, in.AuthIn)
		if err != nil {
			return nil, authResolveError(err)
		}
		out := &struct {
			Body struct {
				Assignments []AssignmentSummary `json:"assignments"`
			}
		}{}
		assignments, err := h.svc.ListForStudent(ctx, id, in.Status, in.AssignedBy, in.Year)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out.Body.Assignments = assignments
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "assignments-create-custom",
		Method:      http.MethodPost,
		Path:        "/api/v1/assignments/custom",
		Summary:     "Parent Personalised Assignment Builder — create targeted homework for a linked child",
		Tags:        []string{"Assignments"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			StudentID     string   `json:"studentId" minLength:"1" maxLength:"64"`
			Title         string   `json:"title" minLength:"1" maxLength:"120"`
			DueDate       string   `json:"dueDate,omitempty"`
			TemplateCodes []string `json:"templateCodes" minItems:"1" maxItems:"20"`
			RequestID     string   `json:"requestId,omitempty"`
		}
	}) (*struct{ Body AssignmentSummary }, error) {
		uid, name, role, _, err := h.resolveUser(ctx, in.AuthIn)
		if err != nil {
			return nil, authResolveError(err)
		}
		if role != auth.RoleParent {
			return nil, huma.Error403Forbidden("parent access required")
		}
		summary, err := h.svc.CreateParentCustomAssignment(ctx, uid, name, in.Body.StudentID, in.Body.Title, in.Body.DueDate, in.Body.TemplateCodes, in.Body.RequestID)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body AssignmentSummary }{Body: summary}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "assignments-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/assignments/{id}",
		Summary:     "Open an assignment and inspect its questions",
		Tags:        []string{"Assignments"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body AssignmentDetail }, error) {
		uid, _, _, locale, err := h.resolveUser(ctx, in.AuthIn)
		if err != nil {
			return nil, authResolveError(err)
		}
		detail, err := h.svc.GetDetail(ctx, uid, in.ID, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body AssignmentDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "assignments-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/assignments/{id}/submit",
		Summary:     "Submit an assignment question answer and award AC upon full completion",
		Tags:        []string{"Assignments"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body struct {
			QuestionIndex int               `json:"questionIndex" minimum:"1"`
			Answers       map[string]string `json:"answers"`
		}
	}) (*struct {
		Body struct {
			Result     mathengine.GradeResult `json:"result"`
			Assignment AssignmentDetail       `json:"assignment"`
		}
	}, error) {
		uid, _, _, locale, err := h.resolveUser(ctx, in.AuthIn)
		if err != nil {
			return nil, authResolveError(err)
		}
		res, detail, err := h.svc.SubmitQuestion(ctx, uid, in.ID, in.Body.QuestionIndex, in.Body.Answers, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out := &struct {
			Body struct {
				Result     mathengine.GradeResult `json:"result"`
				Assignment AssignmentDetail       `json:"assignment"`
			}
		}{}
		out.Body.Result = res
		out.Body.Assignment = detail
		return out, nil
	})
}
