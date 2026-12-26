package admincms

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

const (
	// HelpFeedbackQuestionCode is the fixed server-assigned source code for tickets submitted
	// via POST /api/v1/help/feedback so non-staff users cannot spoof arbitrary CMS question codes.
	HelpFeedbackQuestionCode = "help-center"

	MaxHelpFeedbackMessageRunes   = 1000
	MaxHelpFeedbackPerWindow      = 5
	HelpFeedbackWindow            = 10 * time.Minute
	MaxHelpFeedbackBodyBytes      = 4096
	maxHelpFeedbackLimiterEntries = 4096
)

var (
	ErrHelpFeedbackInvalid = errors.New("feedback requires locale (en or id) and a message of 1..1000 characters")
	ErrHelpFeedbackTooMany = errors.New("too many feedback submissions; please try again later")
	validHelpFeedbackRoles = map[auth.Role]bool{
		auth.RoleStudent:       true,
		auth.RoleParent:        true,
		auth.RoleTeacher:       true,
		auth.RoleSchoolAdmin:   true,
		auth.RoleContentEditor: true,
		auth.RoleAdmin:         true,
	}
)

// HelpFeedbackInput is the minimal payload accepted from any signed-in user on POST /api/v1/help/feedback.
// Actor identity, role, source code, and initial status are strictly assigned server-side.
type HelpFeedbackInput struct {
	Locale  string `json:"locale" enum:"en,id" doc:"Language of the feedback message (en or id)"`
	Message string `json:"message" minLength:"1" maxLength:"1000" doc:"Brief issue description or feedback without personal student details"`
}

// HelpFeedbackReceipt is the minimal response returned to non-staff and staff callers after creating a ticket.
type HelpFeedbackReceipt struct {
	ID     string `json:"id" doc:"Trackable feedback ticket identifier"`
	Status string `json:"status" doc:"Initial ticket status (OPEN)"`
}

type helpFeedbackRateWindow struct {
	count   int
	resetAt time.Time
}

type helpFeedbackLimiter struct {
	mu      sync.Mutex
	now     func() time.Time
	limit   int
	window  time.Duration
	entries map[string]helpFeedbackRateWindow
}

func newHelpFeedbackLimiter(limit int, window time.Duration) *helpFeedbackLimiter {
	return &helpFeedbackLimiter{
		now:     time.Now,
		limit:   limit,
		window:  window,
		entries: make(map[string]helpFeedbackRateWindow),
	}
}

func (l *helpFeedbackLimiter) allow(actorID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	if entry, ok := l.entries[actorID]; ok && now.Before(entry.resetAt) {
		if entry.count >= l.limit {
			return false
		}
		entry.count++
		l.entries[actorID] = entry
		return true
	}

	// Keep memory bounded by pruning expired windows when capacity grows.
	if len(l.entries) >= maxHelpFeedbackLimiterEntries {
		for k, v := range l.entries {
			if !now.Before(v.resetAt) {
				delete(l.entries, k)
			}
		}
		if len(l.entries) >= maxHelpFeedbackLimiterEntries {
			// Refuse creating new unbounded entries while saturated.
			return false
		}
	}

	l.entries[actorID] = helpFeedbackRateWindow{
		count:   1,
		resetAt: now.Add(l.window),
	}
	return true
}

func (l *helpFeedbackLimiter) setClock(fn func() time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if fn == nil {
		l.now = time.Now
		return
	}
	l.now = fn
}

// SetHelpFeedbackClockForTest overrides the per-actor rate-limiter clock in tests.
func (h *Handler) SetHelpFeedbackClockForTest(fn func() time.Time) {
	h.ensureHelpLimiter().setClock(fn)
}

func (h *Handler) ensureHelpLimiter() *helpFeedbackLimiter {
	h.helpLimiterOnce.Do(func() {
		if h.helpLimiter == nil {
			h.helpLimiter = newHelpFeedbackLimiter(MaxHelpFeedbackPerWindow, HelpFeedbackWindow)
		}
	})
	return h.helpLimiter
}

// resolveAuthenticatedActor authenticates any known signed-in PlanetLogi role without
// weakening resolveActor (which stays strictly restricted to ADMIN and CONTENT_EDITOR).
func (h *Handler) resolveAuthenticatedActor(ctx context.Context, in authIn) (auth.Principal, error) {
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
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
	if p == nil || strings.TrimSpace(p.ID) == "" {
		return auth.Principal{}, huma.Error401Unauthorized("authentication required")
	}
	if !validHelpFeedbackRoles[p.Role] {
		return auth.Principal{}, huma.Error403Forbidden("account role not permitted")
	}
	return *p, nil
}

func validateHelpFeedbackInput(in HelpFeedbackInput) (string, string, error) {
	loc := strings.ToLower(strings.TrimSpace(in.Locale))
	if loc != "en" && loc != "id" {
		return "", "", ErrHelpFeedbackInvalid
	}
	if strings.ContainsRune(in.Message, '\x00') {
		return "", "", ErrHelpFeedbackInvalid
	}
	msg := strings.TrimSpace(in.Message)
	n := utf8.RuneCountInString(msg)
	if n < 1 || n > MaxHelpFeedbackMessageRunes {
		return "", "", ErrHelpFeedbackInvalid
	}
	return loc, msg, nil
}

func (h *Handler) registerHelpFeedbackRoute(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID:  "help-submit-feedback",
		Method:       http.MethodPost,
		Path:         "/api/v1/help/feedback",
		Summary:      "Submit a Help Center feedback ticket as any signed-in user (no listing or triage access)",
		Tags:         []string{"Help"},
		MaxBodyBytes: MaxHelpFeedbackBodyBytes,
		Errors: []int{
			http.StatusBadRequest,
			http.StatusUnauthorized,
			http.StatusForbidden,
			http.StatusRequestEntityTooLarge,
			http.StatusUnprocessableEntity,
			http.StatusTooManyRequests,
			http.StatusServiceUnavailable,
		},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body HelpFeedbackInput
	}) (*struct{ Body HelpFeedbackReceipt }, error) {
		actor, err := h.resolveAuthenticatedActor(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		loc, msg, err := validateHelpFeedbackInput(in.Body)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if !h.ensureHelpLimiter().allow(actor.ID) {
			return nil, huma.Error429TooManyRequests(ErrHelpFeedbackTooMany.Error())
		}
		fb, err := h.svc.CreateFeedbackContext(ctx, actor.ID, string(actor.Role), FeedbackCreateInput{
			QuestionCode: HelpFeedbackQuestionCode,
			Locale:       loc,
			Message:      msg,
		})
		if err != nil {
			if errors.Is(err, ErrInvalidFeedback) {
				return nil, huma.Error400BadRequest(ErrHelpFeedbackInvalid.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to submit feedback")
		}
		return &struct{ Body HelpFeedbackReceipt }{
			Body: HelpFeedbackReceipt{
				ID:     fb.ID,
				Status: fb.Status,
			},
		}, nil
	})
}
