package admincms

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

var (
	ErrQuestionNotFound        = errors.New("cms question not found")
	ErrBilingualRequired       = errors.New("structural validation failed: bilingual stems, hints, solutions, and valid answer syntax are required")
	ErrStructuralValidation    = errors.New("structural validation failed; fix all error checks before proceeding")
	ErrEditorialReviewRequired = errors.New("publishing requires an approved editorial review matching the current content hash")
	ErrSelfReviewForbidden     = errors.New("authors cannot self-approve their own question; assign an independent reviewer or provide an audited admin override reason")
	ErrChecklistIncomplete     = errors.New("all editorial review checklist attestations must be checked before approving")
	ErrReviewNotesRequired     = errors.New("review notes are required when requesting changes")
	ErrReviewConflict          = errors.New("question content changed since it was opened for review")
	ErrNotInReview             = errors.New("question must be in REVIEW status before recording an editorial review")
	ErrAlreadyPublished        = errors.New("question is already published; save edits as a new draft before re-submitting for review")
	ErrInvalidDraft            = errors.New("grade must be 1-6 and difficulty must be 1-5")
	ErrInvalidFeedback         = errors.New("feedback requires a non-empty question code, locale (en or id), and message")
	ErrInvalidReviewInput      = errors.New("review decision must be APPROVED or CHANGES_REQUESTED")
	ErrFeedbackNotFound        = errors.New("feedback item not found")
	ErrFeedbackStatus          = errors.New("invalid feedback status")
	ErrDuplicateCode           = errors.New("cms question code already exists")
)

type CMSQuestion struct {
	ID             string            `json:"id"`
	Code           string            `json:"code"`
	Grade          int               `json:"grade"`
	SkillCode      string            `json:"skillCode"`
	Difficulty     int               `json:"difficulty"`
	Status         string            `json:"status"` // DRAFT | REVIEW | PUBLISHED
	StemEN         string            `json:"stemEn"`
	StemID         string            `json:"stemId"`
	HintEN         string            `json:"hintEn"`
	HintID         string            `json:"hintId"`
	CorrectAnswer  string            `json:"correctAnswer"`
	SolutionStepEN string            `json:"solutionStepEn"`
	SolutionStepID string            `json:"solutionStepId"`
	AuthorID       string            `json:"authorId,omitempty"`
	AuthorRole     string            `json:"authorRole,omitempty"`
	ContentHash    string            `json:"contentHash,omitempty"`
	Review         *EditorialReview  `json:"review,omitempty"`
	Validation     *ValidationReport `json:"validation,omitempty"`
	PublishedBy    string            `json:"publishedBy,omitempty"`
	PublishedAt    *time.Time        `json:"publishedAt,omitempty"`
	UpdatedAt      time.Time         `json:"updatedAt"`
}

// CMSQuestionDraft intentionally omits status, updatedAt, review, validation,
// authorId, and publishedBy so clients cannot forge workflow state via POST.
type CMSQuestionDraft struct {
	ID             string `json:"id,omitempty"`
	Code           string `json:"code"`
	Grade          int    `json:"grade"`
	SkillCode      string `json:"skillCode"`
	Difficulty     int    `json:"difficulty"`
	StemEN         string `json:"stemEn"`
	StemID         string `json:"stemId"`
	HintEN         string `json:"hintEn"`
	HintID         string `json:"hintId"`
	CorrectAnswer  string `json:"correctAnswer"`
	SolutionStepEN string `json:"solutionStepEn"`
	SolutionStepID string `json:"solutionStepId"`
}

type CMSTemplate struct {
	Code      string `json:"code"`
	Grade     int    `json:"grade"`
	SkillCode string `json:"skillCode"`
}

type FeedbackTicket struct {
	ID             string    `json:"id"`
	QuestionCode   string    `json:"questionCode"`
	Locale         string    `json:"locale"`
	Message        string    `json:"message"`
	Status         string    `json:"status"` // OPEN | IN_REVIEW | RESOLVED
	Category       string    `json:"category,omitempty"`
	Priority       string    `json:"priority,omitempty"`
	AssigneeID     string    `json:"assigneeId,omitempty"`
	ResolutionNote string    `json:"resolutionNote,omitempty"`
	UpdatedBy      string    `json:"updatedBy,omitempty"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt,omitempty"`
	// SubmitterID and SubmitterRole are stored for strict ownership scoping on the
	// Helpdesk endpoints and are never included in admin or public JSON responses.
	SubmitterID   string `json:"-"`
	SubmitterRole string `json:"-"`
	// Question is set only on tickets sent from the question player.
	Question *FeedbackQuestionRef `json:"question,omitempty"`
}

// FeedbackQuestionRef identifies the generated question a learner reported.
type FeedbackQuestionRef struct {
	TemplateCode string `json:"templateCode"`
	// Seed is a decimal string: assignment seeds exceed the integers JavaScript can represent exactly.
	Seed   string `json:"seed"`
	Mode   string `json:"mode"`
	Reason string `json:"reason,omitempty"`
}

type FeedbackCreateInput struct {
	QuestionCode string `json:"questionCode"`
	Locale       string `json:"locale"`
	Message      string `json:"message"`
	Category     string `json:"category,omitempty"`
	Priority     string `json:"priority,omitempty"`
	// Question, SubmitterID, and SubmitterRole are assigned by the server only;
	// they are not accepted from any request body.
	Question      *FeedbackQuestionRef `json:"-"`
	SubmitterID   string               `json:"-"`
	SubmitterRole string               `json:"-"`
}

type AuditLogEntry struct {
	ID         string         `json:"id"`
	ActorID    string         `json:"actorId"`
	ActorRole  string         `json:"actorRole,omitempty"`
	Action     string         `json:"action"`
	TargetType string         `json:"targetType"`
	TargetID   string         `json:"targetId"`
	Summary    string         `json:"summary"`
	Details    map[string]any `json:"details,omitempty"`
	RecordedAt time.Time      `json:"recordedAt"`
}

type Service struct {
	mu                 sync.Mutex
	pool               *pgxpool.Pool
	questions          map[string]*CMSQuestion
	qOrder             []string
	feedback           map[string]*FeedbackTicket
	fbOrder            []string
	ticketMessages     map[string][]HelpTicketMessage
	messageSeq         int64
	auditLogs          []AuditLogEntry
	seq                int
	feedbackCreateHook func(context.Context, string, string, FeedbackCreateInput) (FeedbackTicket, error)
}

// NewServiceWithPG creates a PostgreSQL-backed CMS service where every read
// queries durable relational tables and every mutation commits atomically with
// an append-only audit log entry.
func NewServiceWithPG(pool *pgxpool.Pool) *Service {
	if pool == nil {
		return NewService()
	}
	return &Service{
		pool:           pool,
		questions:      make(map[string]*CMSQuestion),
		feedback:       make(map[string]*FeedbackTicket),
		ticketMessages: make(map[string][]HelpTicketMessage),
	}
}

// SetFeedbackCreateHookForTest overrides feedback creation for deterministic failure injection in tests.
func (s *Service) SetFeedbackCreateHookForTest(fn func(context.Context, string, string, FeedbackCreateInput) (FeedbackTicket, error)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.feedbackCreateHook = fn
}

// NewService creates an in-memory CMS service for isolated unit tests.
func NewService() *Service {
	now := time.Now().UTC()
	s := &Service{
		questions:      make(map[string]*CMSQuestion),
		feedback:       make(map[string]*FeedbackTicket),
		ticketMessages: make(map[string][]HelpTicketMessage),
	}
	seedQ := buildSeedQuestion(now.Add(-2 * time.Hour))
	s.questions[seedQ.ID] = &seedQ
	s.qOrder = append(s.qOrder, seedQ.ID)

	fb := buildSeedFeedback(now.Add(-30 * time.Minute))
	s.feedback[fb.ID] = &fb
	s.fbOrder = append(s.fbOrder, fb.ID)
	s.appendAuditLocked("system", "SYSTEM", "INIT", "CMS", "seed", "Seeded initial bilingual CMS question and feedback queue", map[string]any{"source": "seed"})
	return s
}

func buildSeedQuestion(ts time.Time) CMSQuestion {
	q := CMSQuestion{
		ID:             "cms-q-1",
		Code:           "g3_custom_rocket_fuel",
		Grade:          3,
		SkillCode:      "g3_fractions_add",
		Difficulty:     2,
		Status:         "PUBLISHED",
		StemEN:         "A PlanetLogi shuttle uses 1/4 tank of fuel to reach Orbit A and 2/4 tank to reach Orbit B. What fraction of the tank is used in total?",
		StemID:         "Pesawat PlanetLogi memakai 1/4 tangki bahan bakar ke Orbit A dan 2/4 tangki ke Orbit B. Berapa pecahan tangki yang dipakai seluruhnya?",
		HintEN:         "Add the numerators while keeping the denominator 4.",
		HintID:         "Jumlahkan pembilangnya dan pertahankan penyebut 4.",
		CorrectAnswer:  "3/4",
		SolutionStepEN: "1/4 + 2/4 = 3/4 of the fuel tank.",
		SolutionStepID: "1/4 + 2/4 = 3/4 tangki bahan bakar.",
		AuthorID:       "system",
		AuthorRole:     "SYSTEM",
		PublishedBy:    "system-seed",
		PublishedAt:    &ts,
		UpdatedAt:      ts,
	}
	rep := ValidateQuestion(q)
	q.ContentHash = rep.ContentHash
	q.Validation = &rep
	q.Review = &EditorialReview{
		Decision: ReviewDecisionApproved,
		Checklist: EditorialReviewChecklist{
			MathCorrectnessVerified:      true,
			BilingualAccuracyVerified:    true,
			GradeAppropriatenessVerified: true,
			SolutionPedagogyVerified:     true,
		},
		SubmittedBy:          "system",
		SubmittedAt:          &ts,
		SubmittedContentHash: rep.ContentHash,
		ReviewerID:           "system-seed",
		ReviewerRole:         "SYSTEM",
		ReviewedAt:           &ts,
		ReviewedContentHash:  rep.ContentHash,
		Notes:                "Starter bilingual example seeded with PlanetLogi.",
	}
	return q
}

func buildSeedFeedback(ts time.Time) FeedbackTicket {
	return FeedbackTicket{
		ID:           "fb-1",
		QuestionCode: "g2_sub_regroup",
		Locale:       "id",
		Message:      "Diagram angka puluhan bisa dibuat sedikit lebih besar di tablet.",
		Status:       "OPEN",
		Category:     TicketCategoryGeneral,
		Priority:     TicketPriorityNormal,
		CreatedAt:    ts,
		UpdatedAt:    ts,
	}
}

func cloneQuestion(q *CMSQuestion) CMSQuestion {
	cp := *q
	if q.Review != nil {
		rc := *q.Review
		cp.Review = &rc
	}
	if q.Validation != nil {
		vc := *q.Validation
		vc.Checks = append([]ValidationCheck(nil), q.Validation.Checks...)
		cp.Validation = &vc
	}
	if q.PublishedAt != nil {
		t := *q.PublishedAt
		cp.PublishedAt = &t
	}
	return cp
}

func cloneDetails(in map[string]any) map[string]any {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func (s *Service) appendAuditLocked(actorID, actorRole, action, targetType, targetID, summary string, details map[string]any) {
	s.seq++
	s.auditLogs = append([]AuditLogEntry{{
		ID:         fmt.Sprintf("aud-%d", s.seq),
		ActorID:    strings.TrimSpace(actorID),
		ActorRole:  strings.TrimSpace(actorRole),
		Action:     action,
		TargetType: targetType,
		TargetID:   targetID,
		Summary:    summary,
		Details:    cloneDetails(details),
		RecordedAt: time.Now().UTC(),
	}}, s.auditLogs...)
}

func normalizeAndValidateDraftMeta(q *CMSQuestion) error {
	q.Code = strings.TrimSpace(q.Code)
	q.SkillCode = strings.TrimSpace(q.SkillCode)
	q.CorrectAnswer = strings.TrimSpace(q.CorrectAnswer)
	if q.Grade == 0 {
		q.Grade = 1
	}
	if q.Difficulty == 0 {
		q.Difficulty = 2
	}
	if q.Grade < 1 || q.Grade > 6 || q.Difficulty < 1 || q.Difficulty > 5 {
		return ErrInvalidDraft
	}
	return nil
}

func applySaveState(existing *CMSQuestion, incoming CMSQuestion, actorID, actorRole string, now time.Time) (CMSQuestion, bool) {
	cur := incoming
	rep := ValidateQuestion(cur)
	cur.ContentHash = rep.ContentHash
	cur.Validation = &rep
	cur.UpdatedAt = now
	invalidated := false

	if existing == nil {
		cur.Status = "DRAFT"
		cur.AuthorID = actorID
		cur.AuthorRole = actorRole
		cur.Review = nil
		cur.PublishedBy = ""
		cur.PublishedAt = nil
		return cur, false
	}

	contentChanged := existing.ContentHash != "" && existing.ContentHash != rep.ContentHash
	if existing.ContentHash == "" {
		contentChanged = ComputeContentHash(*existing) != rep.ContentHash
	}

	if existing.Status == "REVIEW" || existing.Status == "PUBLISHED" || contentChanged {
		cur.Status = "DRAFT"
		cur.PublishedBy = ""
		cur.PublishedAt = nil
		if existing.AuthorID == "" || contentChanged {
			cur.AuthorID = actorID
			cur.AuthorRole = actorRole
		} else {
			cur.AuthorID = existing.AuthorID
			cur.AuthorRole = existing.AuthorRole
		}
		if existing.Review != nil {
			invalidated = existing.Review.Decision == ReviewDecisionApproved || existing.Status == "REVIEW" || existing.Status == "PUBLISHED"
			cur.Review = &EditorialReview{
				Decision:          ReviewDecisionPending,
				Checklist:         EditorialReviewChecklist{},
				Notes:             existing.Review.Notes,
				InvalidatedByEdit: invalidated,
			}
		} else {
			cur.Review = nil
		}
		return cur, invalidated
	}

	// Unchanged DRAFT preserves existing metadata and review history (e.g. CHANGES_REQUESTED notes).
	cur.Status = "DRAFT"
	cur.PublishedBy = ""
	cur.PublishedAt = nil
	if existing.AuthorID == "" {
		cur.AuthorID = actorID
		cur.AuthorRole = actorRole
	} else {
		cur.AuthorID = existing.AuthorID
		cur.AuthorRole = existing.AuthorRole
	}
	if existing.Review != nil {
		rc := *existing.Review
		cur.Review = &rc
	}
	return cur, false
}

func applySubmitForReview(q *CMSQuestion, actorID string, now time.Time) (ValidationReport, error) {
	if q.Status == "PUBLISHED" {
		return ValidationReport{}, ErrAlreadyPublished
	}
	rep := ValidateQuestion(*q)
	q.ContentHash = rep.ContentHash
	q.Validation = &rep
	if !rep.StructuralValid {
		return rep, ErrStructuralValidation
	}
	q.Status = "REVIEW"
	q.UpdatedAt = now
	q.Review = &EditorialReview{
		Decision:             ReviewDecisionPending,
		Checklist:            EditorialReviewChecklist{},
		SubmittedBy:          actorID,
		SubmittedAt:          &now,
		SubmittedContentHash: rep.ContentHash,
		InvalidatedByEdit:    false,
	}
	return rep, nil
}

func applyReviewDecision(q *CMSQuestion, actorID, actorRole string, input EditorialReviewInput, now time.Time) (string, ValidationReport, error) {
	if q.Status != "REVIEW" {
		return "", ValidationReport{}, ErrNotInReview
	}
	decision := strings.ToUpper(strings.TrimSpace(input.Decision))
	if decision != ReviewDecisionApproved && decision != ReviewDecisionChangesRequested {
		return "", ValidationReport{}, ErrInvalidReviewInput
	}
	notes := strings.TrimSpace(input.Notes)
	rep := ValidateQuestion(*q)
	if input.ExpectedContentHash != rep.ContentHash {
		return "", rep, ErrReviewConflict
	}
	q.ContentHash = rep.ContentHash
	q.Validation = &rep

	prevSubmittedBy := ""
	var prevSubmittedAt *time.Time
	prevSubmittedHash := rep.ContentHash
	if q.Review != nil {
		prevSubmittedBy = q.Review.SubmittedBy
		prevSubmittedAt = q.Review.SubmittedAt
		if q.Review.SubmittedContentHash != "" {
			prevSubmittedHash = q.Review.SubmittedContentHash
		}
	}

	if decision == ReviewDecisionChangesRequested {
		if notes == "" {
			return "", rep, ErrReviewNotesRequired
		}
		q.Status = "DRAFT"
		q.UpdatedAt = now
		q.Review = &EditorialReview{
			Decision:             ReviewDecisionChangesRequested,
			Checklist:            input.Checklist,
			SubmittedBy:          prevSubmittedBy,
			SubmittedAt:          prevSubmittedAt,
			SubmittedContentHash: prevSubmittedHash,
			ReviewerID:           actorID,
			ReviewerRole:         actorRole,
			ReviewedAt:           &now,
			Notes:                notes,
		}
		return "REVIEW_CHANGES_REQUESTED", rep, nil
	}

	// APPROVED
	if !rep.StructuralValid {
		return "", rep, ErrStructuralValidation
	}
	if !input.Checklist.AllChecked() {
		return "", rep, ErrChecklistIncomplete
	}

	selfApproved := false
	overrideReason := strings.TrimSpace(input.SelfApprovalReason)
	if q.AuthorID != "" && q.AuthorID == actorID {
		if actorRole != string(auth.RoleAdmin) || utf8.RuneCountInString(overrideReason) < MinSelfApprovalReasonLen {
			return "", rep, ErrSelfReviewForbidden
		}
		selfApproved = true
	} else {
		overrideReason = ""
	}

	q.Status = "REVIEW"
	q.UpdatedAt = now
	q.Review = &EditorialReview{
		Decision:             ReviewDecisionApproved,
		Checklist:            input.Checklist,
		SubmittedBy:          prevSubmittedBy,
		SubmittedAt:          prevSubmittedAt,
		SubmittedContentHash: prevSubmittedHash,
		ReviewerID:           actorID,
		ReviewerRole:         actorRole,
		ReviewedAt:           &now,
		ReviewedContentHash:  rep.ContentHash,
		Notes:                notes,
		SelfApproved:         selfApproved,
		SelfApprovalReason:   overrideReason,
	}
	action := "REVIEW_APPROVED"
	if selfApproved {
		action = "REVIEW_SELF_OVERRIDE_APPROVED"
	}
	return action, rep, nil
}

func applyPublish(q *CMSQuestion, actorID string, now time.Time) (ValidationReport, error) {
	rep := ValidateQuestion(*q)
	q.ContentHash = rep.ContentHash
	q.Validation = &rep
	if !rep.StructuralValid {
		return rep, ErrStructuralValidation
	}
	if q.Status != "REVIEW" ||
		q.Review == nil ||
		q.Review.Decision != ReviewDecisionApproved ||
		q.Review.ReviewedContentHash != rep.ContentHash ||
		!q.Review.Checklist.AllChecked() ||
		strings.TrimSpace(q.Review.ReviewerID) == "" {
		return rep, ErrEditorialReviewRequired
	}
	q.Status = "PUBLISHED"
	q.PublishedBy = actorID
	q.PublishedAt = &now
	q.UpdatedAt = now
	return rep, nil
}

// --- Service Methods ---

func (s *Service) ListQuestions() []CMSQuestion {
	out, _ := s.ListQuestionsContext(context.Background())
	return out
}

func (s *Service) ListQuestionsContext(ctx context.Context) ([]CMSQuestion, error) {
	if s.pool != nil {
		return s.listQuestionsPG(ctx)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]CMSQuestion, 0, len(s.qOrder))
	for _, id := range s.qOrder {
		if q := s.questions[id]; q != nil {
			out = append(out, cloneQuestion(q))
		}
	}
	return out, nil
}

func (s *Service) GetQuestionContext(ctx context.Context, id string) (CMSQuestion, error) {
	if s.pool != nil {
		return s.getQuestionPG(ctx, id)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.questions[id]
	if !ok {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	return cloneQuestion(q), nil
}

func (s *Service) SaveQuestion(actorID string, q CMSQuestion) (CMSQuestion, error) {
	return s.SaveQuestionWithRoleContext(context.Background(), actorID, string(auth.RoleContentEditor), q)
}

func (s *Service) SaveQuestionContext(ctx context.Context, actorID string, q CMSQuestion) (CMSQuestion, error) {
	return s.SaveQuestionWithRoleContext(ctx, actorID, string(auth.RoleContentEditor), q)
}

func (s *Service) SaveQuestionWithRoleContext(ctx context.Context, actorID, actorRole string, q CMSQuestion) (CMSQuestion, error) {
	if err := normalizeAndValidateDraftMeta(&q); err != nil {
		return CMSQuestion{}, err
	}
	now := time.Now().UTC()

	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return CMSQuestion{}, err
		}
		var saved CMSQuestion
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			var existingPtr *CMSQuestion
			if q.ID == "" {
				id, err := nextQuestionIDTx(ctx, tx)
				if err != nil {
					return err
				}
				q.ID = id
			} else {
				ex, err := getQuestionTx(ctx, tx, q.ID, true)
				if err == nil {
					existingPtr = &ex
				} else if !errors.Is(err, ErrQuestionNotFound) {
					return err
				}
			}

			if q.Code == "" {
				code, err := nextUniqueCodeTx(ctx, tx, q.ID, q.Grade, q.ID)
				if err != nil {
					return err
				}
				q.Code = code
			} else {
				var dup bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cms_questions WHERE code = $1 AND id <> $2)`, q.Code, q.ID).Scan(&dup); err != nil {
					return err
				}
				if dup {
					return ErrDuplicateCode
				}
			}

			next, invalidated := applySaveState(existingPtr, q, actorID, actorRole, now)
			if err := upsertQuestionTx(ctx, tx, next, true); err != nil {
				if isUniqueViolation(err) {
					return ErrDuplicateCode
				}
				return err
			}
			summary := fmt.Sprintf("Saved question %s (G%d) as DRAFT", next.Code, next.Grade)
			if invalidated {
				summary = fmt.Sprintf("Saved edits to %s (G%d); reset to DRAFT and invalidated prior review", next.Code, next.Grade)
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, "SAVE_QUESTION", "QUESTION", next.ID, summary, map[string]any{
				"code":              next.Code,
				"grade":             next.Grade,
				"contentHash":       next.ContentHash,
				"structuralValid":   next.Validation != nil && next.Validation.StructuralValid,
				"invalidatedReview": invalidated,
			}); err != nil {
				return err
			}
			saved = next
			return nil
		})
		if err != nil {
			return CMSQuestion{}, err
		}
		return saved, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if q.Code != "" {
		for id, existing := range s.questions {
			if id != q.ID && existing.Code == q.Code {
				return CMSQuestion{}, ErrDuplicateCode
			}
		}
	}
	var existingPtr *CMSQuestion
	isNew := false
	if q.ID == "" {
		for {
			s.seq++
			candidate := fmt.Sprintf("cms-q-%d", s.seq+10)
			if _, exists := s.questions[candidate]; !exists {
				q.ID = candidate
				break
			}
		}
		isNew = true
	} else if ex, ok := s.questions[q.ID]; ok {
		existingPtr = ex
	} else {
		isNew = true
	}
	if q.Code == "" {
		base := fmt.Sprintf("g%d_cms_%s", q.Grade, q.ID)
		q.Code = base
		for suffix := 2; ; suffix++ {
			used := false
			for id, existing := range s.questions {
				if id != q.ID && existing.Code == q.Code {
					used = true
					break
				}
			}
			if !used {
				break
			}
			q.Code = fmt.Sprintf("%s-%d", base, suffix)
		}
	}
	next, invalidated := applySaveState(existingPtr, q, actorID, actorRole, now)
	cp := cloneQuestion(&next)
	s.questions[cp.ID] = &cp
	if isNew {
		s.qOrder = append([]string{cp.ID}, s.qOrder...)
	}
	summary := fmt.Sprintf("Saved question %s (G%d) as DRAFT", cp.Code, cp.Grade)
	if invalidated {
		summary = fmt.Sprintf("Saved edits to %s (G%d); reset to DRAFT and invalidated prior review", cp.Code, cp.Grade)
	}
	s.appendAuditLocked(actorID, actorRole, "SAVE_QUESTION", "QUESTION", cp.ID, summary, map[string]any{
		"code":              cp.Code,
		"grade":             cp.Grade,
		"contentHash":       cp.ContentHash,
		"structuralValid":   cp.Validation != nil && cp.Validation.StructuralValid,
		"invalidatedReview": invalidated,
	})
	return cloneQuestion(&cp), nil
}

func (s *Service) SubmitForReview(actorID, actorRole, id string) (CMSQuestion, error) {
	return s.SubmitForReviewContext(context.Background(), actorID, actorRole, id)
}

func (s *Service) SubmitForReviewContext(ctx context.Context, actorID, actorRole, id string) (CMSQuestion, error) {
	now := time.Now().UTC()
	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return CMSQuestion{}, err
		}
		var updated CMSQuestion
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			q, err := getQuestionTx(ctx, tx, id, true)
			if err != nil {
				return err
			}
			rep, err := applySubmitForReview(&q, actorID, now)
			if err != nil {
				return err
			}
			if err := upsertQuestionTx(ctx, tx, q, true); err != nil {
				return err
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, "SUBMIT_FOR_REVIEW", "QUESTION", q.ID, fmt.Sprintf("Submitted question %s for editorial review", q.Code), map[string]any{
				"code":         q.Code,
				"contentHash":  rep.ContentHash,
				"warningCount": rep.WarningCount,
			}); err != nil {
				return err
			}
			updated = q
			return nil
		})
		if err != nil {
			return CMSQuestion{}, err
		}
		return updated, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.questions[id]
	if !ok {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	work := cloneQuestion(q)
	rep, err := applySubmitForReview(&work, actorID, now)
	if err != nil {
		return CMSQuestion{}, err
	}
	*q = work
	s.appendAuditLocked(actorID, actorRole, "SUBMIT_FOR_REVIEW", "QUESTION", q.ID, fmt.Sprintf("Submitted question %s for editorial review", q.Code), map[string]any{
		"code":         q.Code,
		"contentHash":  rep.ContentHash,
		"warningCount": rep.WarningCount,
	})
	return cloneQuestion(q), nil
}

func (s *Service) ReviewQuestion(actorID, actorRole, id string, input EditorialReviewInput) (CMSQuestion, error) {
	return s.ReviewQuestionContext(context.Background(), actorID, actorRole, id, input)
}

func (s *Service) ReviewQuestionContext(ctx context.Context, actorID, actorRole, id string, input EditorialReviewInput) (CMSQuestion, error) {
	now := time.Now().UTC()
	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return CMSQuestion{}, err
		}
		var updated CMSQuestion
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			q, err := getQuestionTx(ctx, tx, id, true)
			if err != nil {
				return err
			}
			action, rep, err := applyReviewDecision(&q, actorID, actorRole, input, now)
			if err != nil {
				return err
			}
			if err := upsertQuestionTx(ctx, tx, q, true); err != nil {
				return err
			}
			summary := fmt.Sprintf("Recorded editorial review %s on %s", q.Review.Decision, q.Code)
			if q.Review.SelfApproved {
				summary = fmt.Sprintf("Admin self-approved %s with documented override reason", q.Code)
			}
			details := map[string]any{
				"code":         q.Code,
				"decision":     q.Review.Decision,
				"authorId":     q.AuthorID,
				"reviewerId":   actorID,
				"contentHash":  rep.ContentHash,
				"selfApproved": q.Review.SelfApproved,
				"warningCount": rep.WarningCount,
			}
			if q.Review.SelfApprovalReason != "" {
				details["selfApprovalReason"] = q.Review.SelfApprovalReason
			}
			if q.Review.Notes != "" {
				details["notes"] = q.Review.Notes
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, action, "QUESTION", q.ID, summary, details); err != nil {
				return err
			}
			updated = q
			return nil
		})
		if err != nil {
			return CMSQuestion{}, err
		}
		return updated, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.questions[id]
	if !ok {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	work := cloneQuestion(q)
	action, rep, err := applyReviewDecision(&work, actorID, actorRole, input, now)
	if err != nil {
		return CMSQuestion{}, err
	}
	*q = work
	summary := fmt.Sprintf("Recorded editorial review %s on %s", q.Review.Decision, q.Code)
	if q.Review.SelfApproved {
		summary = fmt.Sprintf("Admin self-approved %s with documented override reason", q.Code)
	}
	details := map[string]any{
		"code":         q.Code,
		"decision":     q.Review.Decision,
		"authorId":     q.AuthorID,
		"reviewerId":   actorID,
		"contentHash":  rep.ContentHash,
		"selfApproved": q.Review.SelfApproved,
		"warningCount": rep.WarningCount,
	}
	if q.Review.SelfApprovalReason != "" {
		details["selfApprovalReason"] = q.Review.SelfApprovalReason
	}
	if q.Review.Notes != "" {
		details["notes"] = q.Review.Notes
	}
	s.appendAuditLocked(actorID, actorRole, action, "QUESTION", q.ID, summary, details)
	return cloneQuestion(q), nil
}

// PublishQuestion requires structural validation AND an approved editorial
// review matching the question's current content hash.
func (s *Service) PublishQuestion(actorID, id string) (CMSQuestion, error) {
	return s.PublishQuestionWithRoleContext(context.Background(), actorID, string(auth.RoleContentEditor), id)
}

func (s *Service) PublishQuestionContext(ctx context.Context, actorID, id string) (CMSQuestion, error) {
	return s.PublishQuestionWithRoleContext(ctx, actorID, string(auth.RoleContentEditor), id)
}

func (s *Service) PublishQuestionWithRoleContext(ctx context.Context, actorID, actorRole, id string) (CMSQuestion, error) {
	now := time.Now().UTC()
	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return CMSQuestion{}, err
		}
		var published CMSQuestion
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			q, err := getQuestionTx(ctx, tx, id, true)
			if err != nil {
				return err
			}
			rep, err := applyPublish(&q, actorID, now)
			if err != nil {
				return err
			}
			if err := upsertQuestionTx(ctx, tx, q, true); err != nil {
				return err
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, "PUBLISH_QUESTION", "QUESTION", q.ID, fmt.Sprintf("Published reviewed bilingual question %s", q.Code), map[string]any{
				"code":         q.Code,
				"contentHash":  rep.ContentHash,
				"reviewerId":   q.Review.ReviewerID,
				"selfApproved": q.Review.SelfApproved,
				"warningCount": rep.WarningCount,
			}); err != nil {
				return err
			}
			published = q
			return nil
		})
		if err != nil {
			return CMSQuestion{}, err
		}
		return published, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	q, ok := s.questions[id]
	if !ok {
		return CMSQuestion{}, ErrQuestionNotFound
	}
	work := cloneQuestion(q)
	rep, err := applyPublish(&work, actorID, now)
	if err != nil {
		return CMSQuestion{}, err
	}
	*q = work
	s.appendAuditLocked(actorID, actorRole, "PUBLISH_QUESTION", "QUESTION", q.ID, fmt.Sprintf("Published reviewed bilingual question %s", q.Code), map[string]any{
		"code":         q.Code,
		"contentHash":  rep.ContentHash,
		"reviewerId":   q.Review.ReviewerID,
		"selfApproved": q.Review.SelfApproved,
		"warningCount": rep.WarningCount,
	})
	return cloneQuestion(q), nil
}

func (s *Service) PreviewGenerator(templateCode string, seed int64) (mathengine.RenderedQuestion, mathengine.RenderedQuestion, error) {
	return s.previewQuestion(context.Background(), templateCode, seed)
}

var errUnknownTemplate = errors.New("unknown template code")

func (s *Service) previewQuestion(ctx context.Context, templateCode string, seed int64) (mathengine.RenderedQuestion, mathengine.RenderedQuestion, error) {
	version := mathengine.CurrentTemplateVersion(templateCode)
	var item *practicebank.Item
	if version == 0 && s.pool != nil {
		var err error
		item, err = practicebank.ByCode(ctx, s.pool, templateCode)
		if err != nil {
			return mathengine.RenderedQuestion{}, mathengine.RenderedQuestion{}, err
		}
	}
	enProb, okEN := item.Problem(templateCode, version, seed, "en")
	idProb, okID := item.Problem(templateCode, version, seed, "id")
	if !okEN || !okID {
		return mathengine.RenderedQuestion{}, mathengine.RenderedQuestion{}, fmt.Errorf("%w: %s", errUnknownTemplate, templateCode)
	}
	return enProb.Question, idProb.Question, nil
}

func (s *Service) ListFeedback() []FeedbackTicket {
	out, _ := s.ListFeedbackContext(context.Background())
	return out
}

func (s *Service) ListFeedbackContext(ctx context.Context) ([]FeedbackTicket, error) {
	if s.pool != nil {
		return s.listFeedbackPG(ctx)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]FeedbackTicket, 0, len(s.fbOrder))
	for _, id := range s.fbOrder {
		if f := s.feedback[id]; f != nil {
			out = append(out, *f)
		}
	}
	return out, nil
}

func (s *Service) CreateFeedbackContext(ctx context.Context, actorID, actorRole string, input FeedbackCreateInput) (FeedbackTicket, error) {
	s.mu.Lock()
	hook := s.feedbackCreateHook
	s.mu.Unlock()
	if hook != nil {
		return hook(ctx, actorID, actorRole, input)
	}
	qCode := strings.TrimSpace(input.QuestionCode)
	loc := strings.ToLower(strings.TrimSpace(input.Locale))
	msg := strings.TrimSpace(input.Message)
	hasReason := input.Question != nil && input.Question.Reason != ""
	if qCode == "" || (msg == "" && !hasReason) || (loc != "en" && loc != "id") {
		return FeedbackTicket{}, ErrInvalidFeedback
	}
	category, ok := normalizeOptionalTicketCategory(input.Category)
	if !ok {
		return FeedbackTicket{}, ErrInvalidFeedback
	}
	if category == "" {
		category = deriveFeedbackCategory(qCode)
	}
	priority, ok := normalizeOptionalTicketPriority(input.Priority)
	if !ok {
		return FeedbackTicket{}, ErrInvalidFeedback
	}
	if priority == "" {
		priority = TicketPriorityNormal
	}
	submitterID := strings.TrimSpace(input.SubmitterID)
	submitterRole := strings.TrimSpace(input.SubmitterRole)
	auditDetails := map[string]any{"questionCode": qCode, "locale": loc}
	var question *FeedbackQuestionRef
	if input.Question != nil {
		ref := *input.Question
		question = &ref
		auditDetails["templateCode"] = ref.TemplateCode
		auditDetails["seed"] = ref.Seed
		auditDetails["mode"] = ref.Mode
		if ref.Reason != "" {
			auditDetails["reason"] = ref.Reason
		}
	}
	now := time.Now().UTC()

	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return FeedbackTicket{}, err
		}
		var created FeedbackTicket
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			id, err := nextFeedbackIDTx(ctx, tx)
			if err != nil {
				return err
			}
			fb := FeedbackTicket{
				ID:            id,
				QuestionCode:  qCode,
				Locale:        loc,
				Message:       msg,
				Status:        "OPEN",
				Category:      category,
				Priority:      priority,
				CreatedAt:     now,
				UpdatedAt:     now,
				SubmitterID:   submitterID,
				SubmitterRole: submitterRole,
				Question:      question,
			}
			refArgs, err := feedbackQuestionArgs(question)
			if err != nil {
				return err
			}
			args := append([]any{fb.ID, fb.QuestionCode, fb.Locale, fb.Message, fb.Status, now}, refArgs...)
			args = append(args, fb.SubmitterID, fb.SubmitterRole, fb.Category, fb.Priority)
			if _, err := tx.Exec(ctx, `
				INSERT INTO cms_feedback_tickets (id, question_code, locale, message, status, resolution_note, updated_by, created_at, updated_at,
					question_template_code, question_seed, question_mode, report_reason,
					submitter_id, submitter_role, category, priority)
				VALUES ($1, $2, $3, $4, $5, '', '', $6, $6, $7, $8, $9, $10, $11, $12, $13, $14)
			`, args...); err != nil {
				return err
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, "CREATE_FEEDBACK", "FEEDBACK", fb.ID, fmt.Sprintf("Logged feedback ticket %s for %s (%s)", fb.ID, fb.QuestionCode, fb.Locale), auditDetails); err != nil {
				return err
			}
			created = fb
			return nil
		})
		if err != nil {
			return FeedbackTicket{}, err
		}
		return created, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	var id string
	for {
		s.seq++
		candidate := fmt.Sprintf("fb-%d", s.seq+10)
		if _, exists := s.feedback[candidate]; !exists {
			id = candidate
			break
		}
	}
	fb := FeedbackTicket{
		ID:            id,
		QuestionCode:  qCode,
		Locale:        loc,
		Message:       msg,
		Status:        "OPEN",
		Category:      category,
		Priority:      priority,
		CreatedAt:     now,
		UpdatedAt:     now,
		SubmitterID:   submitterID,
		SubmitterRole: submitterRole,
		Question:      question,
	}
	cp := fb
	s.feedback[id] = &cp
	s.fbOrder = append([]string{id}, s.fbOrder...)
	s.appendAuditLocked(actorID, actorRole, "CREATE_FEEDBACK", "FEEDBACK", id, fmt.Sprintf("Logged feedback ticket %s for %s (%s)", id, qCode, loc), auditDetails)
	return fb, nil
}

func (s *Service) UpdateFeedbackStatus(actorID, id, status string) (FeedbackTicket, error) {
	return s.UpdateFeedbackWithNoteContext(context.Background(), actorID, string(auth.RoleContentEditor), id, status, "")
}

func (s *Service) UpdateFeedbackStatusContext(ctx context.Context, actorID, id, status string) (FeedbackTicket, error) {
	return s.UpdateFeedbackWithNoteContext(ctx, actorID, string(auth.RoleContentEditor), id, status, "")
}

func (s *Service) UpdateFeedbackWithNoteContext(ctx context.Context, actorID, actorRole, id, status, resolutionNote string) (FeedbackTicket, error) {
	st := strings.ToUpper(strings.TrimSpace(status))
	if st != "OPEN" && st != "IN_REVIEW" && st != "RESOLVED" {
		return FeedbackTicket{}, ErrFeedbackStatus
	}
	note := strings.TrimSpace(resolutionNote)
	now := time.Now().UTC()

	if s.pool != nil {
		if err := s.ensureSeeded(ctx); err != nil {
			return FeedbackTicket{}, err
		}
		var updated FeedbackTicket
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			fb, err := scanFeedbackTicket(tx.QueryRow(ctx, `
				SELECT `+feedbackTicketColumns+`
				FROM cms_feedback_tickets
				WHERE id = $1
				FOR UPDATE
			`, id))
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrFeedbackNotFound
			}
			if err != nil {
				return err
			}
			fb.Status = st
			if note != "" {
				fb.ResolutionNote = note
			}
			fb.UpdatedBy = actorID
			fb.UpdatedAt = now
			if _, err := tx.Exec(ctx, `
				UPDATE cms_feedback_tickets
				SET status = $2, resolution_note = $3, updated_by = $4, updated_at = $5
				WHERE id = $1
			`, fb.ID, fb.Status, fb.ResolutionNote, fb.UpdatedBy, fb.UpdatedAt); err != nil {
				return err
			}
			details := map[string]any{"status": st, "questionCode": fb.QuestionCode}
			if note != "" {
				details["resolutionNote"] = note
			}
			if err := appendAuditTx(ctx, tx, actorID, actorRole, "TRIAGE_FEEDBACK", "FEEDBACK", fb.ID, fmt.Sprintf("Marked ticket %s as %s", fb.ID, st), details); err != nil {
				return err
			}
			updated = fb
			return nil
		})
		if err != nil {
			return FeedbackTicket{}, err
		}
		return updated, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.feedback[id]
	if !ok {
		return FeedbackTicket{}, ErrFeedbackNotFound
	}
	f.Status = st
	if note != "" {
		f.ResolutionNote = note
	}
	f.UpdatedBy = actorID
	f.UpdatedAt = now
	details := map[string]any{"status": st, "questionCode": f.QuestionCode}
	if note != "" {
		details["resolutionNote"] = note
	}
	s.appendAuditLocked(actorID, actorRole, "TRIAGE_FEEDBACK", "FEEDBACK", f.ID, fmt.Sprintf("Marked ticket %s as %s", f.ID, st), details)
	return *f, nil
}

func (s *Service) ListAuditLogs() []AuditLogEntry {
	out, _ := s.ListAuditLogsContext(context.Background())
	return out
}

func (s *Service) ListAuditLogsContext(ctx context.Context) ([]AuditLogEntry, error) {
	if s.pool != nil {
		return s.listAuditLogsPG(ctx)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]AuditLogEntry, len(s.auditLogs))
	for i, entry := range s.auditLogs {
		cp := entry
		cp.Details = cloneDetails(entry.Details)
		out[i] = cp
	}
	return out, nil
}

// --- Huma HTTP Handler ---

type Handler struct {
	svc           *Service
	authSvc       *auth.Service
	helpLimiterMu sync.Mutex
	helpLimiter   HelpFeedbackRateLimiter
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{
		svc:         svc,
		authSvc:     authSvc,
		helpLimiter: newMemoryHelpFeedbackLimiter(MaxHelpFeedbackPerWindow, HelpFeedbackWindow),
	}
}

// NewHandlerWithRedis constructs an AdminCMS/Help handler using Redis for shared per-actor
// help-feedback rate limiting across replicas; falls back to bounded memory when rdb is nil.
func NewHandlerWithRedis(svc *Service, authSvc *auth.Service, rdb *redis.Client) *Handler {
	h := NewHandler(svc, authSvc)
	if rdb != nil {
		h.helpLimiter = NewRedisHelpFeedbackLimiter(rdb, MaxHelpFeedbackPerWindow, HelpFeedbackWindow)
	}
	return h
}

type authIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}
type AuthIn = authIn

func (h *Handler) resolveActor(ctx context.Context, in authIn) (auth.Principal, error) {
	tok := in.CookieAccess
	if tok == "" && strings.HasPrefix(strings.ToLower(in.Authorization), "bearer ") {
		tok = strings.TrimSpace(in.Authorization[7:])
	}
	if h.authSvc == nil || tok == "" {
		return auth.Principal{}, huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return auth.Principal{}, huma.Error401Unauthorized("authentication required")
		}
		return auth.Principal{}, err
	}
	if p.Role != auth.RoleAdmin && p.Role != auth.RoleContentEditor {
		return auth.Principal{}, huma.Error403Forbidden("content editor or admin required")
	}
	return *p, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-overview",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/cms/overview",
		Summary:     "Get durable CMS questions, generator templates, feedback queue, and append-only audit logs",
		Tags:        []string{"AdminCMS"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			Questions []CMSQuestion    `json:"questions"`
			Templates []CMSTemplate    `json:"templates"`
			Feedback  []FeedbackTicket `json:"feedback"`
			AuditLogs []AuditLogEntry  `json:"auditLogs"`
		}
	}, error) {
		if _, err := h.resolveActor(ctx, *in); err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Questions []CMSQuestion    `json:"questions"`
				Templates []CMSTemplate    `json:"templates"`
				Feedback  []FeedbackTicket `json:"feedback"`
				AuditLogs []AuditLogEntry  `json:"auditLogs"`
			}
		}{}
		allTpls := make([]CMSTemplate, 0)
		for g := 1; g <= 6; g++ {
			for _, tpl := range mathengine.TemplatesForGrade(g) {
				allTpls = append(allTpls, CMSTemplate{Code: tpl.Code, Grade: tpl.Grade, SkillCode: tpl.SkillCode})
			}
		}
		questions, err := h.svc.ListQuestionsContext(ctx)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load cms questions")
		}
		feedback, err := h.svc.ListFeedbackContext(ctx)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load cms feedback")
		}
		auditLogs, err := h.svc.ListAuditLogsContext(ctx)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load cms audit logs")
		}
		out.Body.Questions = questions
		out.Body.Templates = allTpls
		out.Body.Feedback = feedback
		out.Body.AuditLogs = auditLogs
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-save-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions",
		Summary:     "Create or update a bilingual EN/ID draft question with structural diagnostics (writes append-only audit log)",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusConflict, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body CMSQuestionDraft
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		d := in.Body
		q := CMSQuestion{
			ID: d.ID, Code: d.Code, Grade: d.Grade, SkillCode: d.SkillCode, Difficulty: d.Difficulty,
			StemEN: d.StemEN, StemID: d.StemID, HintEN: d.HintEN, HintID: d.HintID,
			CorrectAnswer: d.CorrectAnswer, SolutionStepEN: d.SolutionStepEN, SolutionStepID: d.SolutionStepID,
		}
		saved, err := h.svc.SaveQuestionWithRoleContext(ctx, actor.ID, string(actor.Role), q)
		if errors.Is(err, ErrInvalidDraft) {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if errors.Is(err, ErrDuplicateCode) {
			return nil, huma.Error409Conflict(err.Error())
		}
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to save cms question")
		}
		return &struct{ Body CMSQuestion }{Body: saved}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-submit-review",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions/{id}/submit-review",
		Summary:     "Run structural validation checks and submit a draft question for human editorial review",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		q, err := h.svc.SubmitForReviewContext(ctx, actor.ID, string(actor.Role), in.ID)
		if err != nil {
			switch {
			case errors.Is(err, ErrStructuralValidation):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrQuestionNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrAlreadyPublished):
				return nil, huma.Error409Conflict(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to submit cms question for review")
			}
		}
		return &struct{ Body CMSQuestion }{Body: q}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-review-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions/{id}/review",
		Summary:     "Record human editorial review checklist decision (enforces separation of duties)",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body EditorialReviewInput
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		q, err := h.svc.ReviewQuestionContext(ctx, actor.ID, string(actor.Role), in.ID, in.Body)
		if err != nil {
			switch {
			case errors.Is(err, ErrInvalidReviewInput),
				errors.Is(err, ErrStructuralValidation),
				errors.Is(err, ErrChecklistIncomplete),
				errors.Is(err, ErrReviewNotesRequired):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrSelfReviewForbidden):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrQuestionNotFound):
				return nil, huma.Error404NotFound(err.Error())
			case errors.Is(err, ErrNotInReview), errors.Is(err, ErrReviewConflict):
				return nil, huma.Error409Conflict(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to record editorial review")
			}
		}
		return &struct{ Body CMSQuestion }{Body: q}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-publish-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions/{id}/publish",
		Summary:     "Publish a question after passing structural checks and human editorial approval for its current content hash",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		q, err := h.svc.PublishQuestionWithRoleContext(ctx, actor.ID, string(actor.Role), in.ID)
		if err != nil {
			switch {
			case errors.Is(err, ErrStructuralValidation), errors.Is(err, ErrBilingualRequired):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrEditorialReviewRequired):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrQuestionNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("unable to publish cms question")
			}
		}
		return &struct{ Body CMSQuestion }{Body: q}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-generator-preview",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/cms/generator/preview",
		Summary:     "Preview a generator or published curated question in EN and ID",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		TemplateCode string `query:"templateCode" default:"g1_add_within_20"`
		Seed         int64  `query:"seed" default:"42"`
	}) (*struct {
		Body struct {
			EN mathengine.RenderedQuestion `json:"en"`
			ID mathengine.RenderedQuestion `json:"id"`
		}
	}, error) {
		if _, err := h.resolveActor(ctx, in.AuthIn); err != nil {
			return nil, err
		}
		enQ, idQ, err := h.svc.previewQuestion(ctx, in.TemplateCode, in.Seed)
		if err != nil {
			if errors.Is(err, errUnknownTemplate) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("question lookup unavailable")
		}
		out := &struct {
			Body struct {
				EN mathengine.RenderedQuestion `json:"en"`
				ID mathengine.RenderedQuestion `json:"id"`
			}
		}{}
		out.Body.EN = enQ
		out.Body.ID = idQ
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-create-feedback",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/feedback",
		Summary:     "Create a durable CMS feedback ticket (writes append-only audit log)",
		Tags:        []string{"AdminCMS"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body FeedbackCreateInput
	}) (*struct{ Body FeedbackTicket }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		in.Body.SubmitterID = actor.ID
		in.Body.SubmitterRole = string(actor.Role)
		fb, err := h.svc.CreateFeedbackContext(ctx, actor.ID, string(actor.Role), in.Body)
		if err != nil {
			if errors.Is(err, ErrInvalidFeedback) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to create feedback ticket")
		}
		return &struct{ Body FeedbackTicket }{Body: fb}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-triage-feedback",
		Method:      http.MethodPatch,
		Path:        "/api/v1/admin/cms/feedback/{id}",
		Summary:     "Update CMS feedback ticket status and optional resolution note (writes append-only audit log)",
		Tags:        []string{"AdminCMS"},
		Middlewares: huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
		Errors:      []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body struct {
			Status         string `json:"status"`
			ResolutionNote string `json:"resolutionNote,omitempty"`
		}
	}) (*struct{ Body FeedbackTicket }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		f, err := h.svc.UpdateFeedbackWithNoteContext(ctx, actor.ID, string(actor.Role), in.ID, in.Body.Status, in.Body.ResolutionNote)
		if err != nil {
			if errors.Is(err, ErrFeedbackStatus) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			if errors.Is(err, ErrFeedbackNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to update feedback ticket")
		}
		return &struct{ Body FeedbackTicket }{Body: f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-audit-logs",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/cms/audit-logs",
		Summary:     "List immutable append-only CMS audit logs ordered newest first",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			AuditLogs []AuditLogEntry `json:"auditLogs"`
		}
	}, error) {
		if _, err := h.resolveActor(ctx, *in); err != nil {
			return nil, err
		}
		logs, err := h.svc.ListAuditLogsContext(ctx)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to load cms audit logs")
		}
		out := &struct {
			Body struct {
				AuditLogs []AuditLogEntry `json:"auditLogs"`
			}
		}{}
		out.Body.AuditLogs = logs
		return out, nil
	})

	h.registerHelpFeedbackRoute(api)
	h.registerQuestionReportRoute(api)
	h.registerHelpdeskRoutes(api)
}
