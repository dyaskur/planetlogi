package server

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/billing"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/customization"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/leaderboards"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/profile"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/social"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

type stubAuthStore struct {
	principals map[string]auth.Principal
}

func (s *stubAuthStore) FindByIdentifier(context.Context, string) (*auth.CredentialRecord, error) {
	return nil, auth.ErrNotFound
}

func (s *stubAuthStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	p, ok := s.principals[id]
	if !ok || p.Role != role {
		return nil, auth.ErrNotFound
	}
	cp := p
	return &cp, nil
}

func (s *stubAuthStore) RecentStarPointsFeed(context.Context, int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func hardeningFixture(t *testing.T) (config.Config, *auth.Service, func(auth.Role, string) string) {
	t.Helper()
	cfg := config.Config{
		AppEnv:          "development",
		AllowedOrigins:  []string{"https://app.planetlogi.test"},
		JWTAccessSecret: "security-hardening-test-secret",
	}
	store := &stubAuthStore{principals: map[string]auth.Principal{
		"stu-1": {
			ID: "stu-1", Role: auth.RoleStudent, DisplayName: "Raka Pratama",
			Grade: 3, PreferredLocale: "id", Timezone: "Asia/Jakarta",
		},
		"parent-1": {
			ID: "parent-1", Role: auth.RoleParent, DisplayName: "Budi Santoso",
			PreferredLocale: "id", Timezone: "Asia/Jakarta",
		},
		"teacher-1": {
			ID: "teacher-1", Role: auth.RoleTeacher, DisplayName: "Teacher One",
			PreferredLocale: "en", Timezone: "Asia/Jakarta",
		},
		"unassigned-admin": {
			ID: "unassigned-admin", Role: auth.RoleSchoolAdmin, DisplayName: "Unassigned Admin",
			PreferredLocale: "en", Timezone: "Asia/Jakarta",
		},
		"admin-1": {
			ID: "admin-1", Role: auth.RoleAdmin, DisplayName: "Admin One",
			PreferredLocale: "en", Timezone: "Asia/Jakarta",
		},
	}}
	authSvc := auth.NewService(cfg, store, nil, nil)
	mint := func(role auth.Role, sub string) string {
		t.Helper()
		claims := auth.TokenClaims{
			Role:      role,
			TokenType: "access",
			RegisteredClaims: jwt.RegisteredClaims{
				Subject:   sub,
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	return cfg, authSvc, mint
}

func TestSecurityHeadersTransportAndCORSAllowlist(t *testing.T) {
	devCfg := config.Config{AppEnv: "development", AllowedOrigins: []string{"https://app.planetlogi.test"}}
	devApp := New(Dependencies{Config: devCfg})

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /healthz, got %d", rec.Code)
	}
	wantHeaders := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options":        "DENY",
		"Referrer-Policy":        "strict-origin-when-cross-origin",
	}
	for name, want := range wantHeaders {
		if got := rec.Header().Get(name); got != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}
	if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Errorf("CSP missing frame-ancestors 'none': %q", rec.Header().Get("Content-Security-Policy"))
	}
	if !strings.Contains(rec.Header().Get("Permissions-Policy"), "camera=()") {
		t.Errorf("Permissions-Policy missing camera restriction: %q", rec.Header().Get("Permissions-Policy"))
	}
	if hsts := rec.Header().Get("Strict-Transport-Security"); hsts != "" {
		t.Errorf("dev plain HTTP should not set HSTS, got %q", hsts)
	}

	// TLS requests get HSTS even in development.
	tlsReq := httptest.NewRequest(http.MethodGet, "https://api.planetlogi.test/healthz", nil)
	tlsReq.TLS = &tls.ConnectionState{}
	tlsRec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(tlsRec, tlsReq)
	if !strings.Contains(tlsRec.Header().Get("Strict-Transport-Security"), "max-age=31536000") {
		t.Errorf("TLS response missing HSTS: %q", tlsRec.Header().Get("Strict-Transport-Security"))
	}

	// Production always emits HSTS.
	prodCfg := config.Config{AppEnv: "production", AllowedOrigins: []string{"https://app.planetlogi.test"}}
	prodApp := New(Dependencies{Config: prodCfg})
	prodRec := httptest.NewRecorder()
	prodApp.Router.ServeHTTP(prodRec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if !strings.Contains(prodRec.Header().Get("Strict-Transport-Security"), "includeSubDomains") {
		t.Errorf("production response missing HSTS: %q", prodRec.Header().Get("Strict-Transport-Security"))
	}

	// Security headers are still present on error responses (401 from protected route).
	_, authSvc, _ := hardeningFixture(t)
	billingApp := New(Dependencies{
		Config: devCfg,
		Registrars: []ModuleRegistrar{
			billing.NewHandler(billing.NewService(false), authSvc).RegisterRoutes,
		},
	})
	errRec := httptest.NewRecorder()
	billingApp.Router.ServeHTTP(errRec, httptest.NewRequest(http.MethodGet, "/api/v1/billing/subscription", nil))
	if errRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", errRec.Code)
	}
	if errRec.Header().Get("X-Content-Type-Options") != "nosniff" || errRec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("security headers missing on error response: %v", errRec.Header())
	}

	// CORS allowlist reflects only configured origins.
	allowedReq := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	allowedReq.Header.Set("Origin", "https://app.planetlogi.test")
	allowedRec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(allowedRec, allowedReq)
	if got := allowedRec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.planetlogi.test" {
		t.Errorf("allowed origin ACAO = %q", got)
	}

	blockedReq := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	blockedReq.Header.Set("Origin", "https://evil.example")
	blockedRec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(blockedRec, blockedReq)
	if got := blockedRec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("disallowed origin got ACAO = %q", got)
	}

	preflightAllowed := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/me", nil)
	preflightAllowed.Header.Set("Origin", "https://app.planetlogi.test")
	preflightAllowed.Header.Set("Access-Control-Request-Method", "GET")
	preRec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(preRec, preflightAllowed)
	if got := preRec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.planetlogi.test" {
		t.Errorf("allowed preflight ACAO = %q (status %d)", got, preRec.Code)
	}

	preflightBlocked := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/me", nil)
	preflightBlocked.Header.Set("Origin", "https://evil.example")
	preflightBlocked.Header.Set("Access-Control-Request-Method", "GET")
	blockedPreRec := httptest.NewRecorder()
	devApp.Router.ServeHTTP(blockedPreRec, preflightBlocked)
	if got := blockedPreRec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("disallowed preflight got ACAO = %q", got)
	}
}

func TestHTTPRoleBoundariesAndDisabledBillingGates(t *testing.T) {
	cfg, authSvc, mint := hardeningFixture(t)
	billingSvc := billing.NewService(false)
	profileSvc := profile.NewService(nil, nil, authSvc, false)
	schoolSvc := school.NewService()
	app := New(Dependencies{
		Config: cfg,
		Registrars: []ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			billing.NewHandler(billingSvc, authSvc).RegisterRoutes,
			profile.NewHandler(profileSvc, authSvc).RegisterRoutes,
			school.NewHandler(schoolSvc, authSvc).RegisterRoutes,
			admincms.NewHandler(admincms.NewService(), authSvc).RegisterRoutes,
		},
	})
	student := mint(auth.RoleStudent, "stu-1")
	parent := mint(auth.RoleParent, "parent-1")
	teacher := mint(auth.RoleTeacher, "teacher-1")
	unassignedAdmin := mint(auth.RoleSchoolAdmin, "unassigned-admin")
	admin := mint(auth.RoleAdmin, "admin-1")

	cases := []struct {
		name, method, path, body, bearer string
		want                             int
	}{
		{"auth me unauthenticated", "GET", "/api/v1/auth/me", "", "", 401},
		{"auth me parent", "GET", "/api/v1/auth/me", "", parent, 200},

		{"billing subscription unauthenticated", "GET", "/api/v1/billing/subscription", "", "", 401},
		{"billing subscription student forbidden", "GET", "/api/v1/billing/subscription", "", student, 403},
		{"billing subscription teacher forbidden", "GET", "/api/v1/billing/subscription", "", teacher, 403},
		{"billing subscription admin forbidden", "GET", "/api/v1/billing/subscription", "", admin, 403},
		{"billing subscription parent allowed", "GET", "/api/v1/billing/subscription", "", parent, 200},

		{"parent settings unauthenticated", "PATCH", "/api/v1/profile/settings", `{"language":"id"}`, "", 401},
		{"parent settings student forbidden", "PATCH", "/api/v1/profile/settings", `{"language":"id"}`, student, 403},
		{"parent settings teacher forbidden", "PATCH", "/api/v1/profile/settings", `{"language":"id"}`, teacher, 403},
		{"parent overview unauthenticated", "GET", "/api/v1/parent/overview", "", "", 401},
		{"parent overview student forbidden", "GET", "/api/v1/parent/overview", "", student, 403},

		{"teacher classes unauthenticated", "GET", "/api/v1/teacher/classes", "", "", 401},
		{"teacher classes student forbidden", "GET", "/api/v1/teacher/classes", "", student, 403},
		{"teacher classes parent forbidden", "GET", "/api/v1/teacher/classes", "", parent, 403},
		{"teacher classes unassigned school admin forbidden", "GET", "/api/v1/teacher/classes", "", unassignedAdmin, 403},
		{"teacher classes assigned teacher allowed", "GET", "/api/v1/teacher/classes", "", teacher, 200},
		{"teacher cross-school create forbidden", "POST", "/api/v1/teacher/classes", `{"schoolId":"school-other-2","name":"Cross","grade":3}`, teacher, 403},
		{"teacher unassigned class heatmap forbidden", "GET", "/api/v1/teacher/classes/cls-other/heatmap?locale=en", "", teacher, 403},

		{"admin cms unauthenticated", "GET", "/api/v1/admin/cms/overview", "", "", 401},
		{"admin cms student forbidden", "GET", "/api/v1/admin/cms/overview", "", student, 403},
		{"admin cms parent forbidden", "GET", "/api/v1/admin/cms/overview", "", parent, 403},
		{"admin cms teacher forbidden", "GET", "/api/v1/admin/cms/overview", "", teacher, 403},

		// BILLING_ENABLED=false keeps every billing/privacy mutation fail-closed at 503.
		{"checkout unauthenticated disabled", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, "", 503},
		{"checkout student disabled", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, student, 503},
		{"checkout parent disabled", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, parent, 503},
		{"renew parent disabled", "PATCH", "/api/v1/billing/subscription/renew", `{"autoRenew":true}`, parent, 503},
		{"webhook disabled", "POST", "/api/v1/billing/webhooks/stripe", `{}`, "", 503},
		{"privacy export parent disabled", "GET", "/api/v1/privacy/export", "", parent, 503},
		{"privacy erasure parent disabled", "DELETE", "/api/v1/privacy/erasure", "", parent, 503},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			if tc.bearer != "" {
				req.Header.Set("Authorization", "Bearer "+tc.bearer)
			}
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("got %d, want %d: %s", rec.Code, tc.want, rec.Body.String())
			}
		})
	}
}

func TestChildPrivacyShowcaseLeaderboardsAndDuelLobby(t *testing.T) {
	cfg, authSvc, mint := hardeningFixture(t)
	student := mint(auth.RoleStudent, "stu-1")

	customSvc := customization.NewService(economy.NewMemoryLedger())
	customSvc.SetStudentShowcaseProfile("priv-id", "Zzyzx", "Ayu Lestari", 1, 12)
	if _, err := customSvc.SaveBuddy(t.Context(), "priv-id", "Zzyzx", customization.AstroBuddyConfig{
		Adjective: "Secretword", BodyShape: "star", ColorHex: "#22D3EE", FullName: "Zzyzx Lestari",
	}); err != nil {
		t.Fatalf("SaveBuddy: %v", err)
	}

	socialSvc := social.NewService(economy.NewMemoryLedger())
	leaderSvc := leaderboards.NewService(economy.NewMemoryLedger())

	app := New(Dependencies{
		Config: cfg,
		Registrars: []ModuleRegistrar{
			customization.NewHandler(customSvc, authSvc).RegisterRoutes,
			social.NewHandler(socialSvc, authSvc).RegisterRoutes,
			leaderboards.NewHandler(leaderSvc, authSvc).RegisterRoutes,
		},
	})

	assertNoRawPII := func(label string, body []byte) {
		t.Helper()
		raw := string(body)
		for _, forbidden := range []string{
			"first_name", "firstName", "\"email\"", "@", "Zzyzx", "Secretword", "priv-id", "08123456789",
		} {
			if strings.Contains(raw, forbidden) {
				t.Errorf("%s exposed %q: %s", label, forbidden, raw)
			}
		}
	}

	// Public showcase: unauthenticated, masked names only, no private profile fields.
	showRec := httptest.NewRecorder()
	app.Router.ServeHTTP(showRec, httptest.NewRequest(http.MethodGet, "/api/v1/showcase?grade=1", nil))
	if showRec.Code != http.StatusOK {
		t.Fatalf("showcase: got %d %s", showRec.Code, showRec.Body.String())
	}
	assertNoRawPII("unauthenticated showcase", showRec.Body.Bytes())
	var showcase struct {
		Entries []struct {
			MaskedName string `json:"maskedName"`
			StudentID  string `json:"studentId"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(showRec.Body.Bytes(), &showcase); err != nil || len(showcase.Entries) != 1 {
		t.Fatalf("showcase decode: err=%v body=%s", err, showRec.Body.String())
	}
	if showcase.Entries[0].MaskedName != "Ayu L." || showcase.Entries[0].StudentID != "" {
		t.Fatalf("unexpected showcase entry: %+v", showcase.Entries[0])
	}

	// Leaderboard requires a student token and never serializes raw PII fields.
	if ident, err := authSvc.ResolveStudent(t.Context(), student); err != nil {
		t.Fatalf("student token should resolve: %v", err)
	} else if ident.ID != "stu-1" || ident.Grade != 3 {
		t.Fatalf("unexpected student identity: %+v", ident)
	}
	lbReq := httptest.NewRequest(http.MethodGet, "/api/v1/leaderboards/HERO_OF_DAY?scope=NATIONAL&viewMode=TOP50&locale=id", nil)
	lbReq.Header.Set("Authorization", "Bearer "+student)
	lbRec := httptest.NewRecorder()
	app.Router.ServeHTTP(lbRec, lbReq)
	if lbRec.Code != http.StatusOK {
		t.Fatalf("leaderboard: got %d %s", lbRec.Code, lbRec.Body.String())
	}
	assertNoRawPII("authenticated leaderboard", lbRec.Body.Bytes())

	// Duel lobby requires a student token and exposes masked opponents only.
	lobbyReq := httptest.NewRequest(http.MethodGet, "/api/v1/duels/lobby?locale=en", nil)
	lobbyReq.Header.Set("Authorization", "Bearer "+student)
	lobbyRec := httptest.NewRecorder()
	app.Router.ServeHTTP(lobbyRec, lobbyReq)
	if lobbyRec.Code != http.StatusOK {
		t.Fatalf("duel lobby: got %d %s", lobbyRec.Code, lobbyRec.Body.String())
	}
	assertNoRawPII("authenticated duel lobby", lobbyRec.Body.Bytes())
	var lobby struct {
		Opponents []struct {
			MaskedName string `json:"maskedName"`
		} `json:"opponents"`
	}
	if err := json.Unmarshal(lobbyRec.Body.Bytes(), &lobby); err != nil || len(lobby.Opponents) == 0 {
		t.Fatalf("lobby decode: err=%v body=%s", err, lobbyRec.Body.String())
	}
	for _, opp := range lobby.Opponents {
		if opp.MaskedName == "" || !strings.Contains(opp.MaskedName, ".") {
			t.Errorf("unmasked opponent name: %q", opp.MaskedName)
		}
	}

	// Unauthenticated calls to student-only endpoints are rejected with 401.
	for _, path := range []string{"/api/v1/leaderboards/HERO_OF_DAY", "/api/v1/duels/lobby"} {
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s unauthenticated: got %d, want 401", path, rec.Code)
		}
	}

	// Sanity check that no response accidentally embeds the raw fixture values.
	if bytes.Contains(showRec.Body.Bytes(), []byte("Zzyzx")) {
		t.Fatal("raw first_name leaked into showcase")
	}
}

func TestPRPreviewCORSAndCSRFAllowlist(t *testing.T) {
	// Default (empty suffix) rejects PR preview origins.
	defaultApp := New(Dependencies{Config: config.Config{
		AppEnv:         "development",
		AllowedOrigins: []string{"https://app.pages.dev"},
	}})
	preflight := func(app *App, origin string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/login", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", http.MethodPost)
		req.Header.Set("Access-Control-Request-Headers", "content-type")
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}
	cookiePost := func(app *App, origin string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/healthz", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Cookie", "pl_access=test-token")
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	if got := preflight(defaultApp, "https://pr-53.app.pages.dev").Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("expected PR preview origin rejected by default, got ACAO=%q", got)
	}
	if rec := cookiePost(defaultApp, "https://pr-53.app.pages.dev"); rec.Code != http.StatusForbidden {
		t.Fatalf("expected CSRF 403 by default for PR preview origin, got %d", rec.Code)
	}

	// Opt-in project-specific suffix permits strictly https://pr-<digits>.<suffix>.
	previewApp := New(Dependencies{Config: config.Config{
		AppEnv:                     "development",
		AllowedOrigins:             []string{"https://app.pages.dev"},
		PreviewAllowedOriginSuffix: ".App.Pages.Dev",
	}})
	for _, allowed := range []string{"https://app.pages.dev", "https://pr-1.app.pages.dev", "https://pr-53.app.pages.dev"} {
		if got := preflight(previewApp, allowed).Header().Get("Access-Control-Allow-Origin"); got != allowed {
			t.Errorf("origin %q: got ACAO=%q, want %q", allowed, got, allowed)
		}
		if rec := cookiePost(previewApp, allowed); rec.Code == http.StatusForbidden {
			t.Errorf("origin %q: unexpectedly blocked by CSRF middleware (403)", allowed)
		}
	}

	denied := []string{
		"http://pr-53.app.pages.dev",
		"https://pr-abc.app.pages.dev",
		"https://shots-pr-53.app.pages.dev",
		"https://evil.app.pages.dev",
		"https://pr-53.other.pages.dev",
		"https://pr-53.app.pages.dev.evil.com",
		"https://evil.pages.dev",
	}
	for _, origin := range denied {
		if got := preflight(previewApp, origin).Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("denied origin %q unexpectedly got ACAO=%q", origin, got)
		}
		if rec := cookiePost(previewApp, origin); rec.Code != http.StatusForbidden {
			t.Errorf("denied origin %q: got %d, want 403 from CSRF middleware", origin, rec.Code)
		}
	}

	// Broad or malformed suffixes fail validation.
	for _, bad := range []string{"pages.dev", ".pages.dev", "dev", "https://app.pages.dev", "*.app.pages.dev", "app.pages.dev/path"} {
		if err := config.ValidatePreviewOriginSuffix(bad); err == nil {
			t.Errorf("expected ValidatePreviewOriginSuffix(%q) to fail", bad)
		}
	}
	if err := config.ValidatePreviewOriginSuffix("app.pages.dev"); err != nil {
		t.Errorf("expected ValidatePreviewOriginSuffix(app.pages.dev) to pass, got %v", err)
	}
	if err := (config.Config{AppEnv: "development", PreviewAllowedOriginSuffix: "pages.dev"}).ValidateForServer(); err == nil {
		t.Errorf("expected ValidateForServer to reject bare pages.dev suffix")
	}
}
