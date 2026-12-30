package server

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/observability"
)

type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func newObservedTestApp(t *testing.T, cfg config.Config, timeout time.Duration, token string, cidrs []string, registrars ...ModuleRegistrar) (*App, *observability.Metrics, *lockedBuffer) {
	t.Helper()
	var logBuf lockedBuffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, &slog.HandlerOptions{Level: slog.LevelInfo}))
	metrics := observability.NewMetrics()
	app := New(Dependencies{
		Config:              cfg,
		Logger:              logger,
		Metrics:             metrics,
		RequestTimeout:      timeout,
		MetricsBearerToken:  token,
		MetricsAllowedCIDRs: cidrs,
		Registrars:          registrars,
	})
	return app, metrics, &logBuf
}

func TestServerDuplicateWriteHeaderHTTP(t *testing.T) {
	app, metrics, logBuf := newObservedTestApp(t, config.Load(), 5*time.Second, "", nil, func(r chi.Router, _ huma.API) {
		r.Get("/dup-explicit", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusCreated)
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("created"))
		})
		r.Get("/dup-implicit", func(w http.ResponseWriter, _ *http.Request) {
			_, _ = w.Write([]byte("ok"))
			w.WriteHeader(http.StatusInternalServerError)
		})
	})

	srv := httptest.NewServer(app.Router)
	t.Cleanup(srv.Close)

	for _, tc := range []struct {
		path string
		want int
	}{
		{"/dup-explicit", http.StatusCreated},
		{"/dup-implicit", http.StatusOK},
	} {
		resp, err := srv.Client().Get(srv.URL + tc.path)
		if err != nil {
			t.Fatalf("GET %s failed: %v", tc.path, err)
		}
		_, _ = io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode != tc.want {
			t.Fatalf("GET %s: wire status=%d, want %d", tc.path, resp.StatusCode, tc.want)
		}
	}

	snap := metrics.Snapshot()
	if snap.RequestsTotal != 2 || snap.ErrorsTotal != 0 || snap.Status2xx != 2 || snap.Status5xx != 0 {
		t.Fatalf("unexpected metrics snapshot: %+v", snap)
	}
	metricsResp, err := srv.Client().Get(srv.URL + "/metrics")
	if err != nil {
		t.Fatalf("GET /metrics failed: %v", err)
	}
	mBody, _ := io.ReadAll(metricsResp.Body)
	_ = metricsResp.Body.Close()
	if metricsResp.StatusCode != http.StatusOK || !strings.Contains(string(mBody), "planetlogi_http_requests_total 2") {
		t.Fatalf("unexpected /metrics response %d:\n%s", metricsResp.StatusCode, string(mBody))
	}
	if !strings.Contains(logBuf.String(), `"status":201`) || !strings.Contains(logBuf.String(), `"status":200`) {
		t.Fatalf("expected statuses 201 and 200 in access logs, got:\n%s", logBuf.String())
	}
}

func TestServerPanicRecoveryAndScrubbing(t *testing.T) {
	t.Run("panic before headers returns 500 and scrubs log", func(t *testing.T) {
		app, metrics, logBuf := newObservedTestApp(t, config.Load(), 5*time.Second, "", nil, func(r chi.Router, _ huma.API) {
			r.Get("/boom", func(_ http.ResponseWriter, _ *http.Request) {
				panic("failed parent@example.com phone +62 812-3456-7890 token=secretTok99 Cookie: pl_access=cookieVal99")
			})
		})

		srv := httptest.NewServer(app.Router)
		t.Cleanup(srv.Close)

		resp, err := srv.Client().Get(srv.URL + "/boom")
		if err != nil {
			t.Fatalf("GET /boom failed: %v", err)
		}
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()

		if resp.StatusCode != http.StatusInternalServerError {
			t.Fatalf("expected 500, got %d", resp.StatusCode)
		}
		if resp.Header.Get("X-Content-Type-Options") != "nosniff" {
			t.Fatalf("expected security headers on 500 response, got %v", resp.Header)
		}
		if strings.Contains(string(body), "parent@example.com") || strings.Contains(string(body), "812-3456-7890") {
			t.Fatalf("panic payload leaked to HTTP client: %s", string(body))
		}

		snap := metrics.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 1 || snap.Status5xx != 1 || snap.PanicsTotal != 1 || snap.DurationCount != 1 {
			t.Fatalf("unexpected metrics snapshot: %+v", snap)
		}

		logs := logBuf.String()
		for _, leaked := range []string{"parent@example.com", "812-3456-7890", "secretTok99", "cookieVal99"} {
			if strings.Contains(logs, leaked) {
				t.Fatalf("PII/secret %q leaked in panic log:\n%s", leaked, logs)
			}
		}
		for _, token := range []string{"[REDACTED_EMAIL]", "[REDACTED_PHONE]", "[REDACTED_SECRET]", "[REDACTED_COOKIE]"} {
			if !strings.Contains(logs, token) {
				t.Fatalf("expected redaction token %q in log:\n%s", token, logs)
			}
		}
	})

	t.Run("panic after WriteHeader keeps first status and records panic", func(t *testing.T) {
		app, metrics, logBuf := newObservedTestApp(t, config.Load(), 5*time.Second, "", nil, func(r chi.Router, _ huma.API) {
			r.Get("/late-boom", func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte("partial"))
				panic("late failure user@school.id")
			})
		})

		srv := httptest.NewServer(app.Router)
		t.Cleanup(srv.Close)

		resp, err := srv.Client().Get(srv.URL + "/late-boom")
		if err != nil {
			t.Fatalf("GET /late-boom failed: %v", err)
		}
		_, _ = io.ReadAll(resp.Body)
		_ = resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Fatalf("expected wire status 200 after committed header, got %d", resp.StatusCode)
		}
		snap := metrics.Snapshot()
		if snap.RequestsTotal != 1 || snap.Status2xx != 1 || snap.ErrorsTotal != 0 || snap.PanicsTotal != 1 {
			t.Fatalf("unexpected snapshot: %+v", snap)
		}
		if strings.Contains(logBuf.String(), "user@school.id") {
			t.Fatalf("email leaked in late panic log:\n%s", logBuf.String())
		}
	})
}

func TestServerTimeoutsCooperativeAndStuckHandler(t *testing.T) {
	t.Run("cooperative timeout returns 504 with metrics and security headers", func(t *testing.T) {
		app, metrics, logBuf := newObservedTestApp(t, config.Load(), 40*time.Millisecond, "", nil, func(r chi.Router, _ huma.API) {
			r.Get("/slow-coop", func(_ http.ResponseWriter, req *http.Request) {
				<-req.Context().Done()
			})
		})

		srv := httptest.NewServer(app.Router)
		t.Cleanup(srv.Close)

		resp, err := srv.Client().Get(srv.URL + "/slow-coop")
		if err != nil {
			t.Fatalf("GET /slow-coop failed: %v", err)
		}
		_, _ = io.ReadAll(resp.Body)
		_ = resp.Body.Close()

		if resp.StatusCode != http.StatusGatewayTimeout {
			t.Fatalf("expected 504, got %d", resp.StatusCode)
		}
		if resp.Header.Get("X-Frame-Options") != "DENY" {
			t.Fatalf("expected security header on 504, got %v", resp.Header)
		}
		snap := metrics.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 1 || snap.Status5xx != 1 || snap.TimeoutsTotal != 1 {
			t.Fatalf("unexpected timeout snapshot: %+v", snap)
		}
		if snap.DurationSum < 0.03 {
			t.Fatalf("expected latency >= 30ms, got %fs", snap.DurationSum)
		}
		if !strings.Contains(logBuf.String(), "http request timed out") {
			t.Fatalf("expected timeout log entry, got:\n%s", logBuf.String())
		}
	})

	t.Run("stuck non-cooperative handler returns 504 cleanly with ErrHandlerTimeout", func(t *testing.T) {
		release := make(chan struct{})
		lateWriteErr := make(chan error, 1)
		t.Cleanup(func() { close(release) })

		app, metrics, _ := newObservedTestApp(t, config.Load(), 40*time.Millisecond, "", nil, func(r chi.Router, _ huma.API) {
			r.Get("/slow-stuck", func(w http.ResponseWriter, _ *http.Request) {
				<-release
				w.WriteHeader(http.StatusOK)
				_, err := w.Write([]byte("too late"))
				lateWriteErr <- err
			})
		})

		srv := httptest.NewServer(app.Router)
		t.Cleanup(srv.Close)

		resp, err := srv.Client().Get(srv.URL + "/slow-stuck")
		if err != nil {
			t.Fatalf("GET /slow-stuck failed: %v", err)
		}
		_, _ = io.ReadAll(resp.Body)
		_ = resp.Body.Close()

		if resp.StatusCode != http.StatusGatewayTimeout {
			t.Fatalf("expected 504, got %d", resp.StatusCode)
		}
		snap := metrics.Snapshot()
		if snap.RequestsTotal != 1 || snap.ErrorsTotal != 1 || snap.TimeoutsTotal != 1 || snap.Status5xx != 1 {
			t.Fatalf("unexpected snapshot: %+v", snap)
		}

		// Unblock handler and verify late Write returns http.ErrHandlerTimeout without racing.
		release <- struct{}{}
		select {
		case err := <-lateWriteErr:
			if err != http.ErrHandlerTimeout {
				t.Fatalf("expected http.ErrHandlerTimeout, got %v", err)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for late handler write result")
		}
	})
}

func TestServerAccessLoggingOmitsSensitiveData(t *testing.T) {
	app, _, logBuf := newObservedTestApp(t, config.Load(), 5*time.Second, "", nil, func(r chi.Router, _ huma.API) {
		r.Get("/api/v1/lookup/{target}", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
		})
	})

	req := httptest.NewRequest(http.MethodGet, "/api/v1/lookup/parent@example.com?email=query@example.com&phone=+6281234567890&token=secretQueryTok", nil)
	req.Header.Set("Authorization", "Bearer superSecretHeaderJWT")
	req.Header.Set("Cookie", "pl_access=secretAccessCookie; pl_refresh=secretRefreshCookie")
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	logs := logBuf.String()
	for _, secret := range []string{
		"parent@example.com",
		"query@example.com",
		"6281234567890",
		"secretQueryTok",
		"superSecretHeaderJWT",
		"secretAccessCookie",
		"secretRefreshCookie",
	} {
		if strings.Contains(logs, secret) {
			t.Fatalf("sensitive value %q leaked in access logs:\n%s", secret, logs)
		}
	}
	var entry map[string]any
	if err := json.Unmarshal([]byte(strings.TrimSpace(logs)), &entry); err != nil {
		t.Fatalf("expected valid JSON log line, got %v: %s", err, logs)
	}
	if entry["path"] != "/api/v1/lookup/[REDACTED_EMAIL]" {
		t.Fatalf("expected scrubbed path, got %v", entry["path"])
	}
}

func TestServerAccessLoggingNamesOnlyKnownOrigins(t *testing.T) {
	cfg := config.Load()
	cfg.AllowedOrigins = []string{"https://learn.example.com"}
	cfg.PreviewAllowedOriginSuffix = "planetlogi.pages.dev"
	const learn = "https://learn.example.com"
	for _, tc := range []struct {
		name, method, path, origin, cookie string
		want                               any
		status                             float64
	}{
		{"allowed", http.MethodPost, "/ok", "https://Learn.example.com", "", learn, 200},
		{"preview", http.MethodPost, "/ok", "https://pr-12345678901234567890.planetlogi.pages.dev", "", "preview", 200},
		{"unknown", http.MethodPost, "/ok", "https://evil.example.com", "", "other", 200},
		{"null", http.MethodPost, "/ok", "null", "", "other", 200},
		{"missing", http.MethodGet, "/ok", "", "", nil, 200},
		{"blocked", http.MethodPost, "/ok", "https://evil.example.com", "pl_access=x", "other", 403},
		{"preflight", http.MethodOptions, "/ok", learn, "", learn, 200},
		{"panic", http.MethodPost, "/panic", learn, "", learn, 500},
		{"timeout", http.MethodPost, "/slow", learn, "", learn, 504},
	} {
		t.Run(tc.name, func(t *testing.T) {
			done := make(chan struct{})
			limit := 5 * time.Second
			if tc.path == "/slow" {
				limit = 50 * time.Millisecond
			}
			app, _, logBuf := newObservedTestApp(t, cfg, limit, "", nil, func(r chi.Router, _ huma.API) {
				r.HandleFunc("/ok", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
				r.HandleFunc("/panic", func(http.ResponseWriter, *http.Request) { panic("boom") })
				r.HandleFunc("/slow", func(_ http.ResponseWriter, r *http.Request) {
					defer close(done)
					<-r.Context().Done()
					// With -race, this fails if the headers are read after the timeout.
					for i := 0; i < 1000; i++ {
						r.Header.Set("X-Late", "1")
					}
				})
			})
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if tc.cookie != "" {
				req.Header.Set("Cookie", tc.cookie)
			}
			if tc.method == http.MethodOptions {
				req.Header.Set("Access-Control-Request-Method", http.MethodPost)
			}
			app.Router.ServeHTTP(httptest.NewRecorder(), req)
			if tc.path == "/slow" {
				<-done
			}
			for _, line := range strings.Split(strings.TrimSpace(logBuf.String()), "\n") {
				var entry map[string]any
				if err := json.Unmarshal([]byte(line), &entry); err != nil {
					t.Fatalf("expected valid JSON log line, got %v: %s", err, line)
				}
				if entry["msg"] != "http request completed" {
					continue
				}
				if got, found := entry["origin"]; got != tc.want || found != (tc.want != nil) || entry["status"] != tc.status {
					t.Errorf("logged origin %v (present: %v) and status %v, want %v and %v", got, found, entry["status"], tc.want, tc.status)
				}
				return
			}
			t.Fatalf("no access log line in:\n%s", logBuf.String())
		})
	}
}

func TestServerMetricsProtectionAndProdDefaultLogger(t *testing.T) {
	origDefault := slog.Default()
	t.Cleanup(func() { slog.SetDefault(origDefault) })

	prodCfg := config.Load()
	prodCfg.AppEnv = "production"

	t.Run("production unauthenticated metrics access controls", func(t *testing.T) {
		app, _, logBuf := newObservedTestApp(t, prodCfg, 5*time.Second, "", nil)

		// Verify slog.Default() is scrubbed in production.
		slog.ErrorContext(t.Context(), "module db error", "err", "postgres://planetlogi:prodPass@db:5432/planetlogi email=kid@example.com phone=+628111222333")
		if strings.Contains(logBuf.String(), "prodPass") || strings.Contains(logBuf.String(), "kid@example.com") || strings.Contains(logBuf.String(), "8111222333") {
			t.Fatalf("production default slog leaked PII/secret:\n%s", logBuf.String())
		}

		// Direct loopback succeeds
		reqLocal := httptest.NewRequest(http.MethodGet, "/metrics", nil)
		reqLocal.RemoteAddr = "127.0.0.1:45678"
		recLocal := httptest.NewRecorder()
		app.Router.ServeHTTP(recLocal, reqLocal)
		if recLocal.Code != http.StatusOK {
			t.Fatalf("expected 200 on direct loopback, got %d", recLocal.Code)
		}

		// Proxied header denied
		reqProxy := httptest.NewRequest(http.MethodGet, "/metrics", nil)
		reqProxy.RemoteAddr = "127.0.0.1:45678"
		reqProxy.Header.Set("CF-Connecting-IP", "203.0.113.10")
		recProxy := httptest.NewRecorder()
		app.Router.ServeHTTP(recProxy, reqProxy)
		if recProxy.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on proxied request, got %d", recProxy.Code)
		}

		// Public IP denied
		reqPub := httptest.NewRequest(http.MethodGet, "/metrics", nil)
		reqPub.RemoteAddr = "198.51.100.20:45678"
		recPub := httptest.NewRecorder()
		app.Router.ServeHTTP(recPub, reqPub)
		if recPub.Code != http.StatusForbidden {
			t.Fatalf("expected 403 on public IP, got %d", recPub.Code)
		}
	})

	t.Run("bearer token enforced via router", func(t *testing.T) {
		app, _, _ := newObservedTestApp(t, prodCfg, 5*time.Second, "my-prom-token", nil)

		recNoTok := httptest.NewRecorder()
		app.Router.ServeHTTP(recNoTok, httptest.NewRequest(http.MethodGet, "/metrics", nil))
		if recNoTok.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 without bearer token, got %d", recNoTok.Code)
		}

		reqOK := httptest.NewRequest(http.MethodGet, "/metrics", nil)
		reqOK.Header.Set("Authorization", "Bearer my-prom-token")
		recOK := httptest.NewRecorder()
		app.Router.ServeHTTP(recOK, reqOK)
		if recOK.Code != http.StatusOK {
			t.Fatalf("expected 200 with valid bearer token, got %d", recOK.Code)
		}
	})
}
