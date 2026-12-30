package observability

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"runtime/debug"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

var (
	emailKeys = map[string]struct{}{
		"email":       {},
		"useremail":   {},
		"parentemail": {},
	}
	phoneKeys = map[string]struct{}{
		"phone":       {},
		"phonenumber": {},
		"mobile":      {},
		"whatsapp":    {},
		"tel":         {},
	}
	cookieKeys = map[string]struct{}{
		"cookie":    {},
		"cookies":   {},
		"setcookie": {},
		"placcess":  {},
		"plrefresh": {},
	}
	secretKeys = map[string]struct{}{
		"authorization": {},
		"auth":          {},
		"token":         {},
		"accesstoken":   {},
		"refreshtoken":  {},
		"idtoken":       {},
		"jwt":           {},
		"bearer":        {},
		"password":      {},
		"passwd":        {},
		"pwd":           {},
		"passwordhash":  {},
		"secret":        {},
		"apikey":        {},
		"csrftoken":     {},
		"xsrftoken":     {},
		"sessionid":     {},
		"otp":           {},
		"otpcode":       {},
		"devcode":       {},
		"dsn":           {},
		"databaseurl":   {},
		"redispassword": {},
		"creditcard":    {},
	}
	piiKeys = map[string]struct{}{
		"fullname":    {},
		"firstname":   {},
		"lastname":    {},
		"studentname": {},
		"parentname":  {},
		"birthday":    {},
		"dob":         {},
		"nik":         {},
		"ssn":         {},
		"address":     {},
		"identifier":  {},
	}
)

// ScrubbingHandler wraps a slog.Handler and applies key-based and value-based
// best-effort redaction to log messages and structured attributes.
type ScrubbingHandler struct {
	next slog.Handler
}

// NewScrubbingHandler returns a ScrubbingHandler wrapping next.
// If next is already a *ScrubbingHandler it is returned unchanged.
// If next is nil, a JSON handler writing Info+ logs to stdout is used.
func NewScrubbingHandler(next slog.Handler) slog.Handler {
	if next == nil {
		next = slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	}
	if _, ok := next.(*ScrubbingHandler); ok {
		return next
	}
	return &ScrubbingHandler{next: next}
}

// NewScrubbingLogger returns a *slog.Logger backed by a ScrubbingHandler.
func NewScrubbingLogger(base *slog.Logger) *slog.Logger {
	if base == nil {
		return slog.New(NewScrubbingHandler(nil))
	}
	if _, ok := base.Handler().(*ScrubbingHandler); ok {
		return base
	}
	return slog.New(NewScrubbingHandler(base.Handler()))
}

func (h *ScrubbingHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.next.Enabled(ctx, level)
}

func (h *ScrubbingHandler) Handle(ctx context.Context, r slog.Record) error {
	clean := slog.NewRecord(r.Time, r.Level, ScrubPII(r.Message), r.PC)
	attrs := make([]slog.Attr, 0, r.NumAttrs())
	r.Attrs(func(a slog.Attr) bool {
		attrs = append(attrs, scrubAttr(a))
		return true
	})
	if len(attrs) > 0 {
		clean.AddAttrs(attrs...)
	}
	return h.next.Handle(ctx, clean)
}

func (h *ScrubbingHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	if len(attrs) == 0 {
		return h
	}
	cleaned := make([]slog.Attr, len(attrs))
	for i, a := range attrs {
		cleaned[i] = scrubAttr(a)
	}
	return &ScrubbingHandler{next: h.next.WithAttrs(cleaned)}
}

func (h *ScrubbingHandler) WithGroup(name string) slog.Handler {
	if name == "" {
		return h
	}
	return &ScrubbingHandler{next: h.next.WithGroup(name)}
}

func normalizeKey(key string) string {
	var b strings.Builder
	b.Grow(len(key))
	for i := 0; i < len(key); i++ {
		c := key[i]
		if c == '-' || c == '_' {
			continue
		}
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		b.WriteByte(c)
	}
	return b.String()
}

func sensitiveKeyReplacement(key string) (string, bool) {
	norm := normalizeKey(key)
	if _, ok := emailKeys[norm]; ok {
		return "[REDACTED_EMAIL]", true
	}
	if _, ok := phoneKeys[norm]; ok {
		return "[REDACTED_PHONE]", true
	}
	if _, ok := cookieKeys[norm]; ok {
		return "[REDACTED_COOKIE]", true
	}
	if _, ok := secretKeys[norm]; ok {
		return "[REDACTED_SECRET]", true
	}
	if _, ok := piiKeys[norm]; ok {
		return "[REDACTED_PII]", true
	}
	return "", false
}

func scrubAttr(a slog.Attr) slog.Attr {
	if a.Equal(slog.Attr{}) {
		return a
	}
	val := a.Value.Resolve()
	if repl, ok := sensitiveKeyReplacement(a.Key); ok {
		return slog.String(a.Key, repl)
	}
	switch val.Kind() {
	case slog.KindString:
		return slog.String(a.Key, ScrubPII(val.String()))
	case slog.KindGroup:
		groupAttrs := val.Group()
		cleaned := make([]slog.Attr, 0, len(groupAttrs))
		for _, ga := range groupAttrs {
			if ga.Equal(slog.Attr{}) {
				continue
			}
			cleaned = append(cleaned, scrubAttr(ga))
		}
		return slog.Attr{Key: a.Key, Value: slog.GroupValue(cleaned...)}
	case slog.KindAny:
		raw := val.Any()
		if raw == nil {
			return slog.Any(a.Key, nil)
		}
		switch v := raw.(type) {
		case error:
			return slog.String(a.Key, ScrubPII(v.Error()))
		case fmt.Stringer:
			return slog.String(a.Key, ScrubPII(v.String()))
		case []byte:
			return slog.String(a.Key, ScrubPII(string(v)))
		default:
			return slog.String(a.Key, ScrubPII(fmt.Sprint(v)))
		}
	default:
		return slog.Attr{Key: a.Key, Value: val}
	}
}

// RequestLogger emits structured JSON access logs containing only non-sensitive metadata
// and a scrubbed URL path (never query strings, Cookie, Authorization, or request bodies).
// originLabel turns a non-empty Origin header into the logged origin. It must return only known
// values, so that a caller cannot write its own text to the logs. Browsers leave the header out
// when a page reads from its own host, so such requests have no origin field.
func RequestLogger(logger *slog.Logger, originLabel func(string) string) func(http.Handler) http.Handler {
	safeLogger := NewScrubbingLogger(logger)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sw := WrapResponseWriter(w)
			start := time.Now()
			aborted := false
			panicked := false
			// Read now: a handler that outlives its timeout may still change the headers later.
			origin := r.Header.Get("Origin")
			if origin != "" {
				origin = originLabel(origin)
			}

			defer func() {
				if rvr := recover(); rvr != nil {
					if rvr == http.ErrAbortHandler {
						aborted = true
					} else {
						panicked = true
					}
					logAccess(safeLogger, r, sw, origin, time.Since(start), panicked, aborted)
					panic(rvr)
				}
				logAccess(safeLogger, r, sw, origin, time.Since(start), false, false)
			}()

			next.ServeHTTP(sw, r)
		})
	}
}

func logAccess(logger *slog.Logger, r *http.Request, sw *StatusWriter, origin string, duration time.Duration, panicked, aborted bool) {
	if aborted {
		return
	}
	status := sw.Status()
	if panicked && !sw.WroteHeader() {
		status = http.StatusInternalServerError
	}
	attrs := []slog.Attr{
		slog.String("request_id", middleware.GetReqID(r.Context())),
		slog.String("method", r.Method),
		slog.String("path", ScrubRequestPath(r.URL.Path)),
	}
	route := routePatternFromContext(r.Context())
	if route == "" {
		if tr := trackerFromContext(r.Context()); tr == nil || !tr.timeoutRecorded.Load() {
			if rctx := chi.RouteContext(r.Context()); rctx != nil {
				route = rctx.RoutePattern()
			}
		}
	}
	if route != "" {
		attrs = append(attrs, slog.String("route", route))
	}
	if origin != "" {
		attrs = append(attrs, slog.String("origin", origin))
	}
	durationMS := float64(duration.Microseconds()) / 1000.0
	attrs = append(attrs,
		slog.Int("status", status),
		slog.Float64("duration_ms", durationMS),
		slog.Int64("bytes", sw.BytesWritten()),
	)

	level := slog.LevelInfo
	if status >= 500 {
		level = slog.LevelError
	} else if status >= 400 {
		level = slog.LevelWarn
	}
	logger.LogAttrs(r.Context(), level, "http request completed", attrs...)
}

// Recoverer catches panics inside HTTP handlers, records the panic metric, logs a scrubbed
// structured error with stack trace, and writes a safe JSON 500 if headers have not been sent.
func Recoverer(logger *slog.Logger, metrics *Metrics) func(http.Handler) http.Handler {
	safeLogger := NewScrubbingLogger(logger)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				rvr := recover()
				if rvr == nil {
					return
				}
				if rvr == http.ErrAbortHandler {
					panic(rvr)
				}
				if metrics != nil {
					metrics.RecordPanic(r.Context())
				}
				safeLogger.ErrorContext(r.Context(), "http handler panic recovered",
					"request_id", middleware.GetReqID(r.Context()),
					"method", r.Method,
					"path", ScrubRequestPath(r.URL.Path),
					"panic", ScrubPII(fmt.Sprint(rvr)),
					"stack", ScrubPII(string(debug.Stack())),
				)
				if r.Header.Get("Connection") != "Upgrade" && !HeaderWritten(w) {
					w.Header().Set("Content-Type", "application/json; charset=utf-8")
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = w.Write([]byte(`{"detail":"internal server error"}` + "\n"))
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
