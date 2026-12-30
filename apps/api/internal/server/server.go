package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/observability"
)

// ReadinessChecker checks external dependencies (PostgreSQL & Redis) for GET /readyz.
type ReadinessChecker interface {
	Ping(ctx context.Context) error
}

// ModuleRegistrar allows each Go feature module to register routes without editing a monolith.
type ModuleRegistrar func(router chi.Router, api huma.API)

// Dependencies groups stateless infrastructure dependencies injected into the HTTP server.
type Dependencies struct {
	Config              config.Config
	Logger              *slog.Logger
	Metrics             *observability.Metrics
	RequestTimeout      time.Duration
	MetricsBearerToken  string
	MetricsAllowedCIDRs []string
	DBChecker           ReadinessChecker
	RedisCheck          ReadinessChecker
	Registrars          []ModuleRegistrar
}

// App wraps both the Chi router and the Huma OpenAPI 3.1 API instance.
type App struct {
	Router chi.Router
	API    huma.API
}

// New constructs the stateless PlanetLogi HTTP router + OpenAPI 3.1 specification.
func New(deps Dependencies) *App {
	r := chi.NewRouter()

	logger := observability.NewScrubbingLogger(deps.Logger)
	if strings.EqualFold(deps.Config.AppEnv, "production") {
		slog.SetDefault(logger)
	}

	metrics := deps.Metrics
	if metrics == nil {
		metrics = observability.NewMetrics()
	}

	timeout := deps.RequestTimeout
	if timeout <= 0 {
		timeout = 30 * time.Second
	}

	metricsToken := deps.MetricsBearerToken
	if metricsToken == "" {
		metricsToken = os.Getenv("METRICS_BEARER_TOKEN")
	}
	metricsCIDRs := deps.MetricsAllowedCIDRs
	if len(metricsCIDRs) == 0 {
		metricsCIDRs = observability.ParseCIDRList(os.Getenv("METRICS_ALLOWED_CIDRS"))
	}

	originMatcher := newOriginMatcher(deps.Config.AllowedOrigins, deps.Config.PreviewAllowedOriginSuffix, logger)

	r.Use(middleware.RequestID)
	r.Use(metrics.Middleware)
	r.Use(observability.RequestLogger(logger, originMatcher.label))
	r.Use(securityHeadersMiddleware(deps.Config))
	r.Use(observability.TimeoutMiddleware(timeout, isStreamingRequest, logger, metrics))
	r.Use(observability.Recoverer(logger, metrics))
	r.Use(cors.Handler(cors.Options{
		AllowOriginFunc: func(_ *http.Request, origin string) bool {
			return originMatcher.allows(origin)
		},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "Range", "X-CSRF-Token", "X-Parent-OTP", "X-Request-ID"},
		ExposedHeaders:   []string{"Accept-Ranges", "Content-Disposition", "Content-Length", "Content-Range", "X-Request-ID"},
		AllowCredentials: true,
		MaxAge:           300,
	}))
	r.Use(csrfOriginMiddleware(originMatcher))

	// Prometheus Observability Metrics Endpoint (defense-in-depth access control).
	metricsPolicy := observability.MetricsAccessConfig{
		AppEnv:       deps.Config.AppEnv,
		BearerToken:  metricsToken,
		AllowedCIDRs: metricsCIDRs,
		Logger:       logger,
	}
	r.Method(http.MethodGet, "/metrics", observability.ProtectMetrics(metricsPolicy, http.HandlerFunc(metrics.ServePrometheus)))

	// HA Load Balancer Liveness Probe — always 200 while process is alive.
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":  "ok",
			"service": "planetlogi-api",
			"time":    time.Now().UTC().Format(time.RFC3339),
		})
	})

	// HA Load Balancer Readiness Probe — checks PostgreSQL & Redis; returns 503 on outage.
	r.Get("/readyz", func(w http.ResponseWriter, req *http.Request) {
		ctx, cancel := context.WithTimeout(req.Context(), 2*time.Second)
		defer cancel()

		checks := map[string]string{
			"postgres": "ok",
			"redis":    "ok",
		}
		healthy := true

		if deps.DBChecker != nil {
			if err := deps.DBChecker.Ping(ctx); err != nil {
				checks["postgres"] = "unavailable"
				healthy = false
				logger.WarnContext(req.Context(), "readiness check failed", "dependency", "postgres", "error", err)
			}
		}
		if deps.RedisCheck != nil {
			if err := deps.RedisCheck.Ping(ctx); err != nil {
				checks["redis"] = "unavailable"
				healthy = false
				logger.WarnContext(req.Context(), "readiness check failed", "dependency", "redis", "error", err)
			}
		}

		status := http.StatusOK
		state := "ready"
		if !healthy {
			status = http.StatusServiceUnavailable
			state = "degraded"
		}
		writeJSON(w, status, map[string]any{
			"status": state,
			"checks": checks,
		})
	})

	humaCfg := huma.DefaultConfig("PlanetLogi API", "0.1.0")
	humaCfg.Info.Description = "PlanetLogi Elementary Mathematics Learning Platform REST API (Grades 1-6, Bilingual EN/ID)"
	api := humachi.New(r, humaCfg)

	for _, reg := range deps.Registrars {
		if reg != nil {
			reg(r, api)
		}
	}

	return &App{
		Router: r,
		API:    api,
	}
}

// isStreamingRequest decides the timeout exemption from the server-controlled route path only,
// never from client-supplied headers (Accept / Upgrade), so clients cannot opt out of the deadline.
func isStreamingRequest(r *http.Request) bool {
	path := strings.TrimSuffix(r.URL.Path, "/")
	return strings.HasSuffix(path, "/stream") || strings.HasSuffix(path, "/events")
}

type originMatcher struct {
	exact   map[string]bool
	preview *regexp.Regexp
}

func newOriginMatcher(allowedOrigins []string, rawPreviewSuffix string, logger *slog.Logger) originMatcher {
	exact := make(map[string]bool, len(allowedOrigins))
	for _, o := range allowedOrigins {
		trimmed := strings.ToLower(strings.TrimSpace(o))
		if trimmed != "" {
			exact[trimmed] = true
		}
	}
	var preview *regexp.Regexp
	if suffix := config.NormalizePreviewOriginSuffix(rawPreviewSuffix); suffix != "" {
		if err := config.ValidatePreviewOriginSuffix(suffix); err != nil {
			if logger != nil {
				logger.Warn("ignoring invalid PREVIEW_ALLOWED_ORIGIN_SUFFIX", "error", err)
			}
		} else {
			preview = regexp.MustCompile(`^https://pr-[0-9]+\.` + regexp.QuoteMeta(suffix) + `$`)
		}
	}
	return originMatcher{exact: exact, preview: preview}
}

func (m originMatcher) hasRules() bool {
	return len(m.exact) > 0 || m.preview != nil
}

func (m originMatcher) allows(origin string) bool {
	normalized := strings.ToLower(strings.TrimSpace(origin))
	if normalized == "" {
		return false
	}
	if m.exact[normalized] {
		return true
	}
	if m.preview != nil && m.preview.MatchString(normalized) {
		return true
	}
	return false
}

// label names an origin for the logs, using only values from our own configuration.
func (m originMatcher) label(origin string) string {
	normalized := strings.ToLower(strings.TrimSpace(origin))
	switch {
	case m.exact[normalized]:
		return normalized
	case m.allows(normalized):
		return "preview"
	default:
		return "other"
	}
}

func csrfOriginMiddleware(matcher originMatcher) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodPatch || r.Method == http.MethodDelete {
				origin := strings.ToLower(strings.TrimSpace(r.Header.Get("Origin")))
				cookieHdr := r.Header.Get("Cookie")
				hasSessionCookie := strings.Contains(cookieHdr, "pl_access=") || strings.Contains(cookieHdr, "pl_refresh=")
				isAllowedNullUnsubscribeOrigin := r.URL.Path == "/api/v1/parent/digest/unsubscribe" && origin == "null"
				if origin != "" && !isAllowedNullUnsubscribeOrigin && hasSessionCookie && matcher.hasRules() && !matcher.allows(origin) {
					writeJSON(w, http.StatusForbidden, map[string]string{"detail": "cross-origin cookie request blocked"})
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func securityHeadersMiddleware(cfg config.Config) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
			w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
			w.Header().Set("Permissions-Policy", "camera=(), geolocation=(), microphone=()")
			if r.TLS != nil || strings.EqualFold(cfg.AppEnv, "production") {
				w.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
			}
			next.ServeHTTP(w, r)
		})
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
