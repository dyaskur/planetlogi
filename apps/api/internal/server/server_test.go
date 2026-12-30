package server

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
)

type stubChecker struct{ err error }

func (s stubChecker) Ping(_ context.Context) error { return s.err }

func TestHealthzAndReadyz(t *testing.T) {
	cfg := config.Load()

	t.Run("healthz returns 200", func(t *testing.T) {
		app := New(Dependencies{Config: cfg})
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}
	})

	t.Run("readyz returns 200 when db and redis healthy", func(t *testing.T) {
		app := New(Dependencies{
			Config:     cfg,
			DBChecker:  stubChecker{},
			RedisCheck: stubChecker{},
		})
		req := httptest.NewRequest(http.MethodGet, "/readyz", nil)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}
	})

	t.Run("readyz returns 503 when postgres fails", func(t *testing.T) {
		app := New(Dependencies{
			Config:     cfg,
			DBChecker:  stubChecker{err: errors.New("connection refused")},
			RedisCheck: stubChecker{},
		})
		req := httptest.NewRequest(http.MethodGet, "/readyz", nil)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("expected 503, got %d", rec.Code)
		}
	})

	t.Run("timeout middleware exempts SSE streams", func(t *testing.T) {
		var sseHasDeadline, jsonHasDeadline bool
		app := New(Dependencies{
			Config: cfg,
			Registrars: []ModuleRegistrar{
				func(r chi.Router, _ huma.API) {
					r.Get("/api/v1/duels/stream", func(w http.ResponseWriter, req *http.Request) {
						_, sseHasDeadline = req.Context().Deadline()
						w.WriteHeader(http.StatusOK)
					})
					r.Get("/api/v1/regular", func(w http.ResponseWriter, req *http.Request) {
						_, jsonHasDeadline = req.Context().Deadline()
						w.WriteHeader(http.StatusOK)
					})
				},
			},
		})

		sseReq := httptest.NewRequest(http.MethodGet, "/api/v1/duels/stream", nil)
		app.Router.ServeHTTP(httptest.NewRecorder(), sseReq)
		if sseHasDeadline {
			t.Fatalf("expected registered stream route to bypass 30s timeout deadline")
		}

		// Client-supplied headers must NOT be able to opt out of the deadline.
		jsonReq := httptest.NewRequest(http.MethodGet, "/api/v1/regular", nil)
		jsonReq.Header.Set("Accept", "text/event-stream")
		jsonReq.Header.Set("Upgrade", "websocket")
		app.Router.ServeHTTP(httptest.NewRecorder(), jsonReq)
		if !jsonHasDeadline {
			t.Fatalf("expected ordinary route to keep 30s deadline regardless of Accept/Upgrade headers")
		}
	})

	t.Run("csrfOriginMiddleware allows Origin null only for exact digest unsubscribe", func(t *testing.T) {
		csrfCfg := cfg
		csrfCfg.AllowedOrigins = []string{"https://planetlogi.yaskur.net"}
		app := New(Dependencies{
			Config: csrfCfg,
			Registrars: []ModuleRegistrar{
				func(r chi.Router, _ huma.API) {
					r.Post("/api/v1/parent/digest/unsubscribe", func(w http.ResponseWriter, _ *http.Request) {
						w.WriteHeader(http.StatusOK)
					})
					r.Post("/api/v1/profile/settings", func(w http.ResponseWriter, _ *http.Request) {
						w.WriteHeader(http.StatusOK)
					})
				},
			},
		})

		unsubReq := httptest.NewRequest(http.MethodPost, "/api/v1/parent/digest/unsubscribe?token=abc", nil)
		unsubReq.Header.Set("Origin", "null")
		unsubReq.Header.Set("Cookie", "pl_access=secret")
		unsubRec := httptest.NewRecorder()
		app.Router.ServeHTTP(unsubRec, unsubReq)
		if unsubRec.Code != http.StatusOK {
			t.Fatalf("expected 200 for unsubscribe with Origin: null, got %d: %s", unsubRec.Code, unsubRec.Body.String())
		}

		unsubForeignReq := httptest.NewRequest(http.MethodPost, "/api/v1/parent/digest/unsubscribe?token=abc", nil)
		unsubForeignReq.Header.Set("Origin", "https://evil.example")
		unsubForeignReq.Header.Set("Cookie", "pl_access=secret")
		unsubForeignRec := httptest.NewRecorder()
		app.Router.ServeHTTP(unsubForeignRec, unsubForeignReq)
		if unsubForeignRec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for unsubscribe with foreign Origin, got %d: %s", unsubForeignRec.Code, unsubForeignRec.Body.String())
		}

		unsubAllowedReq := httptest.NewRequest(http.MethodPost, "/api/v1/parent/digest/unsubscribe?token=abc", nil)
		unsubAllowedReq.Header.Set("Origin", "https://planetlogi.yaskur.net")
		unsubAllowedReq.Header.Set("Cookie", "pl_access=secret")
		unsubAllowedRec := httptest.NewRecorder()
		app.Router.ServeHTTP(unsubAllowedRec, unsubAllowedReq)
		if unsubAllowedRec.Code != http.StatusOK {
			t.Fatalf("expected 200 for unsubscribe with allowed Origin, got %d: %s", unsubAllowedRec.Code, unsubAllowedRec.Body.String())
		}

		settingsReq := httptest.NewRequest(http.MethodPost, "/api/v1/profile/settings", nil)
		settingsReq.Header.Set("Origin", "null")
		settingsReq.Header.Set("Cookie", "pl_access=secret")
		settingsRec := httptest.NewRecorder()
		app.Router.ServeHTTP(settingsRec, settingsReq)
		if settingsRec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for profile/settings with Origin: null, got %d: %s", settingsRec.Code, settingsRec.Body.String())
		}
	})
}
