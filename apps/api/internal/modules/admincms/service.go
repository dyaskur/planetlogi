package admincms

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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

var (
	ErrQuestionNotFound  = errors.New("cms question not found")
	ErrBilingualRequired = errors.New("publishing requires non-empty EN and ID stems and a valid numeric or fraction answer")
	ErrFeedbackNotFound  = errors.New("feedback item not found")
	ErrFeedbackStatus    = errors.New("invalid feedback status")
	ErrDuplicateCode     = errors.New("cms question code already exists")
)

type CMSQuestion struct {
	ID             string    `json:"id"`
	Code           string    `json:"code"`
	Grade          int       `json:"grade"`
	SkillCode      string    `json:"skillCode"`
	Difficulty     int       `json:"difficulty"`
	Status         string    `json:"status"` // DRAFT | REVIEW | PUBLISHED
	StemEN         string    `json:"stemEn"`
	StemID         string    `json:"stemId"`
	HintEN         string    `json:"hintEn"`
	HintID         string    `json:"hintId"`
	CorrectAnswer  string    `json:"correctAnswer"`
	SolutionStepEN string    `json:"solutionStepEn"`
	SolutionStepID string    `json:"solutionStepId"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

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
	ID           string    `json:"id"`
	QuestionCode string    `json:"questionCode"`
	Locale       string    `json:"locale"`
	Message      string    `json:"message"`
	Status       string    `json:"status"` // OPEN | IN_REVIEW | RESOLVED
	CreatedAt    time.Time `json:"createdAt"`
}

type AuditLogEntry struct {
	ID         string    `json:"id"`
	ActorID    string    `json:"actorId"`
	Action     string    `json:"action"`
	TargetType string    `json:"targetType"`
	TargetID   string    `json:"targetId"`
	Summary    string    `json:"summary"`
	RecordedAt time.Time `json:"recordedAt"`
}

type cmsStateDoc struct {
	Questions map[string]CMSQuestion    `json:"questions"`
	QOrder    []string                  `json:"qOrder"`
	Feedback  map[string]FeedbackTicket `json:"feedback"`
	FBOrder   []string                  `json:"fbOrder"`
	AuditLogs []AuditLogEntry           `json:"auditLogs"`
	Seq       int                       `json:"seq"`
}

const (
	cmsStateScope = "admin_cms"
	cmsStateKey   = "state_v1"
)

type Service struct {
	mu        sync.Mutex
	store     *state.PGStore
	questions map[string]*CMSQuestion
	qOrder    []string
	feedback  map[string]*FeedbackTicket
	fbOrder   []string
	auditLogs []AuditLogEntry
	seq       int
}

func NewServiceWithPG(pool *pgxpool.Pool) *Service {
	s := NewService()
	s.store = state.NewPGStore(pool)
	return s
}

func (s *Service) exportDocLocked() cmsStateDoc {
	doc := cmsStateDoc{
		Questions: make(map[string]CMSQuestion, len(s.questions)),
		QOrder:    append([]string(nil), s.qOrder...),
		Feedback:  make(map[string]FeedbackTicket, len(s.feedback)),
		FBOrder:   append([]string(nil), s.fbOrder...),
		AuditLogs: append([]AuditLogEntry(nil), s.auditLogs...),
		Seq:       s.seq,
	}
	for id, q := range s.questions {
		if q != nil {
			doc.Questions[id] = *q
		}
	}
	for id, f := range s.feedback {
		if f != nil {
			doc.Feedback[id] = *f
		}
	}
	return doc
}

func (s *Service) importDocLocked(doc cmsStateDoc) {
	if len(doc.Questions) == 0 && len(doc.Feedback) == 0 && len(doc.AuditLogs) == 0 {
		return
	}
	s.questions = make(map[string]*CMSQuestion, len(doc.Questions))
	for id, q := range doc.Questions {
		cp := q
		s.questions[id] = &cp
	}
	s.qOrder = append([]string(nil), doc.QOrder...)
	s.feedback = make(map[string]*FeedbackTicket, len(doc.Feedback))
	for id, f := range doc.Feedback {
		cp := f
		s.feedback[id] = &cp
	}
	s.fbOrder = append([]string(nil), doc.FBOrder...)
	s.auditLogs = append([]AuditLogEntry(nil), doc.AuditLogs...)
	s.seq = doc.Seq
}

func (s *Service) hydrateLocked(ctx context.Context) {
	if s.store == nil {
		return
	}
	var doc cmsStateDoc
	found, err := s.store.LoadShared(ctx, cmsStateScope, cmsStateKey, &doc)
	if err == nil && found {
		s.importDocLocked(doc)
	}
}

func (s *Service) mutateDurableLocked(ctx context.Context, fn func() error) error {
	if s.store == nil {
		return fn()
	}
	return s.store.SaveSharedMerged(ctx, cmsStateScope, cmsStateKey, func(current []byte) (any, error) {
		var doc cmsStateDoc
		if len(current) > 0 && json.Unmarshal(current, &doc) == nil {
			s.importDocLocked(doc)
		}
		if err := fn(); err != nil {
			return nil, err
		}
		return s.exportDocLocked(), nil
	})
}

func NewService() *Service {
	s := &Service{
		questions: make(map[string]*CMSQuestion),
		feedback:  make(map[string]*FeedbackTicket),
	}
	seedQ := &CMSQuestion{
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
		UpdatedAt:      time.Now().UTC().Add(-2 * time.Hour),
	}
	s.questions[seedQ.ID] = seedQ
	s.qOrder = append(s.qOrder, seedQ.ID)

	fb := &FeedbackTicket{
		ID:           "fb-1",
		QuestionCode: "g2_sub_regroup",
		Locale:       "id",
		Message:      "Diagram angka puluhan bisa dibuat sedikit lebih besar di tablet.",
		Status:       "OPEN",
		CreatedAt:    time.Now().UTC().Add(-30 * time.Minute),
	}
	s.feedback[fb.ID] = fb
	s.fbOrder = append(s.fbOrder, fb.ID)
	s.appendAuditLocked("system", "INIT", "CMS", "seed", "Seeded initial bilingual CMS question and feedback queue")
	return s
}

func (s *Service) appendAuditLocked(actorID, action, targetType, targetID, summary string) {
	s.seq++
	s.auditLogs = append([]AuditLogEntry{{
		ID:         fmt.Sprintf("aud-%d", s.seq),
		ActorID:    actorID,
		Action:     action,
		TargetType: targetType,
		TargetID:   targetID,
		Summary:    summary,
		RecordedAt: time.Now().UTC(),
	}}, s.auditLogs...)
}

func (s *Service) ListQuestions() []CMSQuestion {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hydrateLocked(context.Background())
	out := make([]CMSQuestion, 0, len(s.qOrder))
	for _, id := range s.qOrder {
		if q := s.questions[id]; q != nil {
			out = append(out, *q)
		}
	}
	return out
}

func (s *Service) SaveQuestion(actorID string, q CMSQuestion) (CMSQuestion, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var saved CMSQuestion
	err := s.mutateDurableLocked(context.Background(), func() error {
		cur := q
		if cur.Code != "" {
			for id, existing := range s.questions {
				if id != cur.ID && existing.Code == cur.Code {
					return ErrDuplicateCode
				}
			}
		}
		if cur.Grade < 1 || cur.Grade > 6 {
			cur.Grade = 1
		}
		if cur.Difficulty < 1 || cur.Difficulty > 5 {
			cur.Difficulty = 2
		}
		if cur.ID == "" {
			for {
				s.seq++
				cur.ID = fmt.Sprintf("cms-q-%d", s.seq+10)
				if _, exists := s.questions[cur.ID]; !exists {
					break
				}
			}
			cur.Status = "DRAFT"
			s.qOrder = append([]string{cur.ID}, s.qOrder...)
		} else if existing, ok := s.questions[cur.ID]; ok {
			cur.Status = existing.Status
			if cur.Status == "PUBLISHED" {
				cur.Status = "DRAFT"
			}
		} else {
			cur.Status = "DRAFT"
			s.qOrder = append([]string{cur.ID}, s.qOrder...)
		}
		if cur.Code == "" {
			base := fmt.Sprintf("g%d_cms_%s", cur.Grade, cur.ID)
			cur.Code = base
			for suffix := 2; ; suffix++ {
				used := false
				for id, existing := range s.questions {
					if id != cur.ID && existing.Code == cur.Code {
						used = true
						break
					}
				}
				if !used {
					break
				}
				cur.Code = fmt.Sprintf("%s-%d", base, suffix)
			}
		}
		cur.UpdatedAt = time.Now().UTC()
		cp := cur
		s.questions[cur.ID] = &cp
		s.appendAuditLocked(actorID, "SAVE_QUESTION", "QUESTION", cur.ID, fmt.Sprintf("Saved question %s (G%d)", cur.Code, cur.Grade))
		saved = cp
		return nil
	})
	if err != nil {
		return CMSQuestion{}, err
	}
	return saved, nil
}

// PublishQuestion checks the bilingual stems and answer format, not mathematical correctness.
func (s *Service) PublishQuestion(actorID, id string) (CMSQuestion, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var published CMSQuestion
	err := s.mutateDurableLocked(context.Background(), func() error {
		q, ok := s.questions[id]
		if !ok {
			return ErrQuestionNotFound
		}
		if strings.TrimSpace(q.StemEN) == "" || strings.TrimSpace(q.StemID) == "" || strings.TrimSpace(q.CorrectAnswer) == "" {
			return ErrBilingualRequired
		}
		// Fraction equivalence requires both answers to parse as numbers or fractions.
		prob := mathengine.GeneratedProblem{
			Question: mathengine.RenderedQuestion{
				ID:        q.ID,
				InputType: "single_numeric",
				Locale:    "en",
				Stem:      q.StemEN,
			},
			Solution: mathengine.WorkedSolution{
				CorrectAnswers: map[string]string{"answer": strings.TrimSpace(q.CorrectAnswer)},
			},
			GradingStrategy: "fraction_equiv",
		}
		if !mathengine.Grade(prob, map[string]string{"answer": strings.TrimSpace(q.CorrectAnswer)}).IsCorrect {
			return ErrBilingualRequired
		}
		q.Status = "PUBLISHED"
		q.UpdatedAt = time.Now().UTC()
		s.appendAuditLocked(actorID, "PUBLISH_QUESTION", "QUESTION", q.ID, fmt.Sprintf("Published bilingual question %s", q.Code))
		published = *q
		return nil
	})
	if err != nil {
		return CMSQuestion{}, err
	}
	return published, nil
}

func (s *Service) PreviewGenerator(templateCode string, seed int64) (mathengine.RenderedQuestion, mathengine.RenderedQuestion, error) {
	enProb, okEN := mathengine.GenerateByCode(templateCode, seed, "en")
	idProb, okID := mathengine.GenerateByCode(templateCode, seed, "id")
	if !okEN || !okID {
		return mathengine.RenderedQuestion{}, mathengine.RenderedQuestion{}, fmt.Errorf("unknown template code: %s", templateCode)
	}
	return enProb.Question, idProb.Question, nil
}

func (s *Service) ListFeedback() []FeedbackTicket {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hydrateLocked(context.Background())
	out := make([]FeedbackTicket, 0, len(s.fbOrder))
	for _, id := range s.fbOrder {
		if f := s.feedback[id]; f != nil {
			out = append(out, *f)
		}
	}
	return out
}

func (s *Service) UpdateFeedbackStatus(actorID, id, status string) (FeedbackTicket, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var updated FeedbackTicket
	err := s.mutateDurableLocked(context.Background(), func() error {
		f, ok := s.feedback[id]
		if !ok {
			return ErrFeedbackNotFound
		}
		st := strings.ToUpper(strings.TrimSpace(status))
		if st != "OPEN" && st != "IN_REVIEW" && st != "RESOLVED" {
			return ErrFeedbackStatus
		}
		f.Status = st
		s.appendAuditLocked(actorID, "TRIAGE_FEEDBACK", "FEEDBACK", f.ID, fmt.Sprintf("Marked ticket %s as %s", f.ID, st))
		updated = *f
		return nil
	})
	if err != nil {
		return FeedbackTicket{}, err
	}
	return updated, nil
}

func (s *Service) ListAuditLogs() []AuditLogEntry {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hydrateLocked(context.Background())
	return append([]AuditLogEntry(nil), s.auditLogs...)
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

func (h *Handler) resolveActor(ctx context.Context, in authIn) (string, error) {
	tok := in.CookieAccess
	if tok == "" && strings.HasPrefix(strings.ToLower(in.Authorization), "bearer ") {
		tok = strings.TrimSpace(in.Authorization[7:])
	}
	if h.authSvc == nil || tok == "" {
		return "", huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return "", huma.Error401Unauthorized("authentication required")
		}
		return "", err
	}
	if p.Role != auth.RoleAdmin && p.Role != auth.RoleContentEditor {
		return "", huma.Error403Forbidden("content editor or admin required")
	}
	return p.ID, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-overview",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/cms/overview",
		Summary:     "Get CMS questions, generator templates, student feedback queue, and audit logs",
		Tags:        []string{"AdminCMS"},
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
		out.Body.Questions = h.svc.ListQuestions()
		out.Body.Templates = allTpls
		out.Body.Feedback = h.svc.ListFeedback()
		out.Body.AuditLogs = h.svc.ListAuditLogs()
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-save-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions",
		Summary:     "Create or update a bilingual EN/ID draft question (writes audit log)",
		Tags:        []string{"AdminCMS"},
		Errors:      []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusConflict},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body CMSQuestionDraft
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		d := in.Body
		q := CMSQuestion{ID: d.ID, Code: d.Code, Grade: d.Grade, SkillCode: d.SkillCode, Difficulty: d.Difficulty,
			StemEN: d.StemEN, StemID: d.StemID, HintEN: d.HintEN, HintID: d.HintID,
			CorrectAnswer: d.CorrectAnswer, SolutionStepEN: d.SolutionStepEN, SolutionStepID: d.SolutionStepID}
		saved, err := h.svc.SaveQuestion(actor, q)
		if errors.Is(err, ErrDuplicateCode) {
			return nil, huma.Error409Conflict(err.Error())
		}
		if err != nil {
			return nil, err
		}
		return &struct{ Body CMSQuestion }{Body: saved}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-publish-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/cms/questions/{id}/publish",
		Summary:     "Validate both EN & ID payloads via mathengine and publish question",
		Tags:        []string{"AdminCMS"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID string `path:"id"`
	}) (*struct{ Body CMSQuestion }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		q, err := h.svc.PublishQuestion(actor, in.ID)
		if err != nil {
			if errors.Is(err, ErrBilingualRequired) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error404NotFound(err.Error())
		}
		return &struct{ Body CMSQuestion }{Body: q}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "admin-cms-generator-preview",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/cms/generator/preview",
		Summary:     "Test a procedural mathengine template side-by-side in EN and ID",
		Tags:        []string{"AdminCMS"},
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
		enQ, idQ, err := h.svc.PreviewGenerator(in.TemplateCode, in.Seed)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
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
		OperationID: "admin-cms-triage-feedback",
		Method:      http.MethodPatch,
		Path:        "/api/v1/admin/cms/feedback/{id}",
		Summary:     "Update student feedback ticket status (writes audit log)",
		Tags:        []string{"AdminCMS"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		ID   string `path:"id"`
		Body struct {
			Status string `json:"status"`
		}
	}) (*struct{ Body FeedbackTicket }, error) {
		actor, err := h.resolveActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		f, err := h.svc.UpdateFeedbackStatus(actor, in.ID, in.Body.Status)
		if err != nil {
			if errors.Is(err, ErrFeedbackStatus) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error404NotFound(err.Error())
		}
		return &struct{ Body FeedbackTicket }{Body: f}, nil
	})
}
