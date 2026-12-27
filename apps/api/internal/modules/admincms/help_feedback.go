package admincms

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/redis/go-redis/v9"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
)

const (
	// HelpFeedbackQuestionCode is the fixed server-assigned source code for tickets submitted
	// via POST /api/v1/help/feedback so non-staff users cannot spoof arbitrary CMS question codes.
	HelpFeedbackQuestionCode = "help-center"

	// HelpFeedbackNonStaffAuditActorID is recorded in cms_audit_logs.actor_id for non-staff
	// submissions on POST /api/v1/help/feedback so raw student/parent/teacher/school_admin
	// identifiers are never persisted outside family privacy export/erasure pipelines.
	HelpFeedbackNonStaffAuditActorID = "help-portal-user"

	MaxHelpFeedbackMessageRunes = 1000
	MaxHelpFeedbackPerWindow    = 5
	HelpFeedbackWindow          = 10 * time.Minute
	// MaxHelpFeedbackBodyBytes accommodates 1,000 JSON-escaped code points (up to 12 bytes each for
	// surrogate pairs) plus the JSON envelope while keeping a finite bound.
	MaxHelpFeedbackBodyBytes      = 16384
	maxHelpFeedbackLimiterEntries = 4096
	helpFeedbackRedisKeyPrefix    = "help:feedback:rl:"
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

	// Atomic fixed-window counter with guaranteed TTL (matches auth module pattern).
	helpFeedbackIncrScript = redis.NewScript(`
local c = redis.call("INCR", KEYS[1])
if c == 1 or redis.call("PTTL", KEYS[1]) < 0 then
	redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
return c
`)

	// Atomic refund for a reserved slot: decrement only while the current window key exists,
	// still has a positive TTL, and a positive counter; drop the key when the counter reaches zero.
	helpFeedbackReleaseScript = redis.NewScript(`
local c = tonumber(redis.call("GET", KEYS[1]))
if not c or c <= 0 then
	return 0
end
local pttl = redis.call("PTTL", KEYS[1])
if pttl <= 0 then
	return 0
end
local next = redis.call("DECR", KEYS[1])
if next <= 0 then
	redis.call("DEL", KEYS[1])
	return 0
end
return next
`)
)

// HelpFeedbackInput is the minimal payload accepted from any signed-in user on POST /api/v1/help/feedback.
// Actor identity, role, source code, and initial status are strictly assigned server-side.
type HelpFeedbackInput struct {
	Locale  string `json:"locale" enum:"en,id" doc:"Language of the feedback message (en or id)"`
	Message string `json:"message" minLength:"1" maxLength:"1000" doc:"Brief issue description or feedback without personal student details"`
}

// HelpFeedbackReceipt is the minimal response returned after creating a help feedback ticket.
type HelpFeedbackReceipt struct {
	ID     string `json:"id" doc:"Trackable feedback ticket identifier"`
	Status string `json:"status" doc:"Initial ticket status (OPEN)"`
}

// HelpFeedbackRateLimiter enforces per-actor fixed-window submission limits.
type HelpFeedbackRateLimiter interface {
	Allow(ctx context.Context, actorID string) (bool, error)
	Release(ctx context.Context, actorID string) error
}

func hashHelpFeedbackActor(actorID string) string {
	sum := sha256.Sum256([]byte(actorID))
	return hex.EncodeToString(sum[:])
}

func auditActorIDForHelpFeedback(actor auth.Principal) string {
	if actor.Role == auth.RoleAdmin || actor.Role == auth.RoleContentEditor {
		return actor.ID
	}
	return HelpFeedbackNonStaffAuditActorID
}

type redisHelpFeedbackLimiter struct {
	client redis.Scripter
	limit  int64
	window time.Duration
}

// NewRedisHelpFeedbackLimiter builds a Redis-backed atomic fixed-window limiter shared across replicas.
// Keys store only a SHA-256 hash of the actor ID so raw user IDs are never written to Redis.
func NewRedisHelpFeedbackLimiter(client redis.Scripter, limit int, window time.Duration) HelpFeedbackRateLimiter {
	return &redisHelpFeedbackLimiter{
		client: client,
		limit:  int64(limit),
		window: window,
	}
}

func (l *redisHelpFeedbackLimiter) Allow(ctx context.Context, actorID string) (bool, error) {
	if l.client == nil {
		return false, errors.New("redis limiter client is nil")
	}
	key := helpFeedbackRedisKeyPrefix + hashHelpFeedbackActor(actorID)
	count, err := helpFeedbackIncrScript.Run(ctx, l.client, []string{key}, l.window.Milliseconds()).Int64()
	if err != nil {
		return false, err
	}
	return count <= l.limit, nil
}

func (l *redisHelpFeedbackLimiter) Release(ctx context.Context, actorID string) error {
	if l.client == nil {
		return errors.New("redis limiter client is nil")
	}
	key := helpFeedbackRedisKeyPrefix + hashHelpFeedbackActor(actorID)
	return helpFeedbackReleaseScript.Run(ctx, l.client, []string{key}).Err()
}

type helpFeedbackRateWindow struct {
	count   int
	resetAt time.Time
}

// memoryHelpFeedbackLimiter is a bounded per-process fallback used only when Redis is not configured
// (local development / unit tests).
type memoryHelpFeedbackLimiter struct {
	mu      sync.Mutex
	now     func() time.Time
	limit   int
	window  time.Duration
	entries map[string]helpFeedbackRateWindow
}

func newMemoryHelpFeedbackLimiter(limit int, window time.Duration) *memoryHelpFeedbackLimiter {
	return &memoryHelpFeedbackLimiter{
		now:     time.Now,
		limit:   limit,
		window:  window,
		entries: make(map[string]helpFeedbackRateWindow),
	}
}

func (l *memoryHelpFeedbackLimiter) Allow(_ context.Context, actorID string) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	key := hashHelpFeedbackActor(actorID)
	if entry, ok := l.entries[key]; ok && now.Before(entry.resetAt) {
		if entry.count >= l.limit {
			return false, nil
		}
		entry.count++
		l.entries[key] = entry
		return true, nil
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
			return false, nil
		}
	}

	l.entries[key] = helpFeedbackRateWindow{
		count:   1,
		resetAt: now.Add(l.window),
	}
	return true, nil
}

func (l *memoryHelpFeedbackLimiter) Release(_ context.Context, actorID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	key := hashHelpFeedbackActor(actorID)
	entry, ok := l.entries[key]
	if !ok {
		return nil
	}
	if !now.Before(entry.resetAt) {
		delete(l.entries, key)
		return nil
	}
	if entry.count > 1 {
		entry.count--
		l.entries[key] = entry
		return nil
	}
	delete(l.entries, key)
	return nil
}

func (l *memoryHelpFeedbackLimiter) setClock(fn func() time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if fn == nil {
		l.now = time.Now
		return
	}
	l.now = fn
}

// SetHelpFeedbackLimiter overrides the rate limiter (e.g. wiring Redis or test doubles).
func (h *Handler) SetHelpFeedbackLimiter(limiter HelpFeedbackRateLimiter) {
	h.helpLimiterMu.Lock()
	defer h.helpLimiterMu.Unlock()
	h.helpLimiter = limiter
}

// SetHelpFeedbackClockForTest overrides the in-memory fallback rate-limiter clock in tests.
func (h *Handler) SetHelpFeedbackClockForTest(fn func() time.Time) {
	lim := h.ensureHelpLimiter()
	if mem, ok := lim.(*memoryHelpFeedbackLimiter); ok {
		mem.setClock(fn)
	}
}

func (h *Handler) ensureHelpLimiter() HelpFeedbackRateLimiter {
	h.helpLimiterMu.Lock()
	defer h.helpLimiterMu.Unlock()
	if h.helpLimiter == nil {
		h.helpLimiter = newMemoryHelpFeedbackLimiter(MaxHelpFeedbackPerWindow, HelpFeedbackWindow)
	}
	return h.helpLimiter
}

// resolveAuthenticatedActor authenticates any known signed-in PlanetLogi role without
// weakening resolveActor (which stays strictly restricted to ADMIN and CONTENT_EDITOR).
// Non-credential infrastructure errors are sanitized as HTTP 503.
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
		return auth.Principal{}, huma.Error503ServiceUnavailable("unable to verify session")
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
		OperationID:   "help-submit-feedback",
		Method:        http.MethodPost,
		Path:          "/api/v1/help/feedback",
		Summary:       "Submit a Help Center feedback ticket as any signed-in user (no listing or triage access)",
		Tags:          []string{"Help"},
		DefaultStatus: http.StatusCreated,
		MaxBodyBytes:  MaxHelpFeedbackBodyBytes,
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
		allowed, err := h.ensureHelpLimiter().Allow(ctx, actor.ID)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to submit feedback")
		}
		if !allowed {
			return nil, huma.Error429TooManyRequests(ErrHelpFeedbackTooMany.Error())
		}
		fb, err := h.svc.CreateFeedbackContext(ctx, auditActorIDForHelpFeedback(actor), string(actor.Role), FeedbackCreateInput{
			QuestionCode: HelpFeedbackQuestionCode,
			Locale:       loc,
			Message:      msg,
		})
		if err != nil {
			// Refund the reserved rate-limit slot only when ticket creation failed.
			_ = h.ensureHelpLimiter().Release(ctx, actor.ID)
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
