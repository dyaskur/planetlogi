package admincms

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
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
	helpFeedbackRedisKeyPrefix    = "help:feedback:rl:v2:"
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

	// Atomic fixed-window reservation. The key is a hash with fields "c" (count) and "w" (window token).
	// A missing/expired key starts a fresh window with a caller-supplied token. When the count has
	// reached the limit the script returns not-allowed without incrementing.
	helpFeedbackIncrScript = redis.NewScript(`
local c = redis.call("HGET", KEYS[1], "c")
local w = redis.call("HGET", KEYS[1], "w")
local pttl = redis.call("PTTL", KEYS[1])
if not c or pttl <= 0 then
	local token = ARGV[1]
	redis.call("DEL", KEYS[1])
	redis.call("HSET", KEYS[1], "c", 1, "w", token)
	redis.call("PEXPIRE", KEYS[1], ARGV[2])
	return {1, token}
end
if tonumber(c) >= tonumber(ARGV[3]) then
	return {0, ""}
end
redis.call("HINCRBY", KEYS[1], "c", 1)
return {1, w or ""}
`)

	// Atomic refund bound to the reservation's window token: decrement only while the key exists,
	// still belongs to the same window token, and has a positive counter; drop it at zero.
	helpFeedbackReleaseScript = redis.NewScript(`
local c = tonumber(redis.call("HGET", KEYS[1], "c"))
if not c or c <= 0 then
	return 0
end
if redis.call("HGET", KEYS[1], "w") ~= ARGV[1] then
	return 0
end
if c <= 1 then
	redis.call("DEL", KEYS[1])
	return 0
end
redis.call("HINCRBY", KEYS[1], "c", -1)
return c - 1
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

// HelpFeedbackReservation is an admission decision from HelpFeedbackRateLimiter.
// When allowed, Release refunds this reservation's slot only while it still belongs to the same window.
type HelpFeedbackReservation struct {
	Allowed  bool
	released *atomic.Bool
	release  func(context.Context) error
}

func newAllowedHelpFeedbackReservation(release func(context.Context) error) HelpFeedbackReservation {
	return HelpFeedbackReservation{
		Allowed:  true,
		released: &atomic.Bool{},
		release:  release,
	}
}

func (r HelpFeedbackReservation) Release(ctx context.Context) error {
	if !r.Allowed || r.release == nil {
		return nil
	}
	if r.released != nil && !r.released.CompareAndSwap(false, true) {
		return nil
	}
	return r.release(ctx)
}

// HelpFeedbackRateLimiter enforces per-actor fixed-window submission limits.
type HelpFeedbackRateLimiter interface {
	Allow(ctx context.Context, actorID string) (HelpFeedbackReservation, error)
}

func hashHelpFeedbackActor(actorID string) string {
	sum := sha256.Sum256([]byte(actorID))
	return hex.EncodeToString(sum[:])
}

func newHelpFeedbackWindowToken() (string, error) {
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf[:]), nil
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

func (l *redisHelpFeedbackLimiter) Allow(ctx context.Context, actorID string) (HelpFeedbackReservation, error) {
	if l.client == nil {
		return HelpFeedbackReservation{}, errors.New("redis limiter client is nil")
	}
	newToken, err := newHelpFeedbackWindowToken()
	if err != nil {
		return HelpFeedbackReservation{}, err
	}
	key := helpFeedbackRedisKeyPrefix + hashHelpFeedbackActor(actorID)
	raw, err := helpFeedbackIncrScript.Run(ctx, l.client, []string{key}, newToken, l.window.Milliseconds(), l.limit).Slice()
	if err != nil {
		return HelpFeedbackReservation{}, err
	}
	if len(raw) != 2 {
		return HelpFeedbackReservation{}, errors.New("unexpected help feedback limiter response")
	}
	allowed, ok := raw[0].(int64)
	if !ok {
		return HelpFeedbackReservation{}, errors.New("unexpected help feedback limiter decision")
	}
	if allowed != 1 {
		return HelpFeedbackReservation{Allowed: false}, nil
	}
	windowToken, ok := raw[1].(string)
	if !ok || windowToken == "" {
		return HelpFeedbackReservation{}, errors.New("unexpected help feedback window token")
	}
	return newAllowedHelpFeedbackReservation(func(ctx context.Context) error {
		return helpFeedbackReleaseScript.Run(ctx, l.client, []string{key}, windowToken).Err()
	}), nil
}

type helpFeedbackRateWindow struct {
	count    int
	resetAt  time.Time
	windowID uint64
}

// memoryHelpFeedbackLimiter is a bounded per-process fallback used only when Redis is not configured
// (local development / unit tests).
type memoryHelpFeedbackLimiter struct {
	mu           sync.Mutex
	now          func() time.Time
	limit        int
	window       time.Duration
	entries      map[string]helpFeedbackRateWindow
	nextWindowID uint64
}

func newMemoryHelpFeedbackLimiter(limit int, window time.Duration) *memoryHelpFeedbackLimiter {
	return &memoryHelpFeedbackLimiter{
		now:     time.Now,
		limit:   limit,
		window:  window,
		entries: make(map[string]helpFeedbackRateWindow),
	}
}

// NewMemoryHelpFeedbackLimiterForTest exposes the in-memory limiter with custom limits for unit tests.
func NewMemoryHelpFeedbackLimiterForTest(limit int, window time.Duration) HelpFeedbackRateLimiter {
	return newMemoryHelpFeedbackLimiter(limit, window)
}

func (l *memoryHelpFeedbackLimiter) Allow(_ context.Context, actorID string) (HelpFeedbackReservation, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	key := hashHelpFeedbackActor(actorID)
	if entry, ok := l.entries[key]; ok && now.Before(entry.resetAt) {
		if entry.count >= l.limit {
			return HelpFeedbackReservation{Allowed: false}, nil
		}
		entry.count++
		l.entries[key] = entry
		return l.newReservation(key, entry.windowID), nil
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
			return HelpFeedbackReservation{Allowed: false}, nil
		}
	}

	l.nextWindowID++
	windowID := l.nextWindowID
	l.entries[key] = helpFeedbackRateWindow{
		count:    1,
		resetAt:  now.Add(l.window),
		windowID: windowID,
	}
	return l.newReservation(key, windowID), nil
}

func (l *memoryHelpFeedbackLimiter) newReservation(key string, windowID uint64) HelpFeedbackReservation {
	return newAllowedHelpFeedbackReservation(func(_ context.Context) error {
		l.mu.Lock()
		defer l.mu.Unlock()

		now := l.now()
		entry, ok := l.entries[key]
		if !ok || entry.windowID != windowID || !now.Before(entry.resetAt) || entry.count <= 0 {
			return nil
		}
		entry.count--
		if entry.count <= 0 {
			delete(l.entries, key)
		} else {
			l.entries[key] = entry
		}
		return nil
	})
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
	if p.Role == auth.RoleParent && p.SessionLocked {
		return auth.Principal{}, huma.Error403Forbidden("parent session locked; reauthentication required")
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
		Middlewares:   huma.Middlewares{helpdeskPrivateNoStoreMiddleware},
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
		receipt, err := h.createLearnerTicket(ctx, actor, FeedbackCreateInput{
			QuestionCode: HelpFeedbackQuestionCode,
			Locale:       loc,
			Message:      msg,
		}, ErrHelpFeedbackInvalid)
		if err != nil {
			return nil, err
		}
		return &struct{ Body HelpFeedbackReceipt }{Body: receipt}, nil
	})
}

// createLearnerTicket stores a ticket for any signed-in user under the shared per-actor rate limit.
// invalid is the error text returned when the service rejects the input.
func (h *Handler) createLearnerTicket(ctx context.Context, actor auth.Principal, input FeedbackCreateInput, invalid error) (HelpFeedbackReceipt, error) {
	reservation, err := h.ensureHelpLimiter().Allow(ctx, actor.ID)
	if err != nil {
		return HelpFeedbackReceipt{}, huma.Error503ServiceUnavailable("unable to submit feedback")
	}
	if !reservation.Allowed {
		return HelpFeedbackReceipt{}, huma.Error429TooManyRequests(ErrHelpFeedbackTooMany.Error())
	}
	input.SubmitterID = actor.ID
	input.SubmitterRole = string(actor.Role)
	fb, err := h.svc.CreateFeedbackContext(ctx, auditActorIDForHelpFeedback(actor), string(actor.Role), input)
	if err != nil {
		// Refund this reservation's slot only when ticket creation failed.
		_ = reservation.Release(ctx)
		if errors.Is(err, ErrInvalidFeedback) {
			return HelpFeedbackReceipt{}, huma.Error400BadRequest(invalid.Error())
		}
		return HelpFeedbackReceipt{}, huma.Error503ServiceUnavailable("unable to submit feedback")
	}
	return HelpFeedbackReceipt{ID: fb.ID, Status: fb.Status}, nil
}
