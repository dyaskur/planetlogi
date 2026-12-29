package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

type multiUserAuthStore struct {
	byEmail map[string]auth.CredentialRecord
	byID    map[string]auth.Principal
}

func newMultiUserAuthStore(pwHash string) *multiUserAuthStore {
	users := []struct {
		email string
		p     auth.Principal
	}{
		{
			email: "student@planetlogi.test",
			p: auth.Principal{
				ID: "stu-prod-1", Role: auth.RoleStudent, DisplayName: "Student One",
				Grade: 3, PreferredLocale: "en", Timezone: "Asia/Jakarta",
			},
		},
		{
			email: "schooladmin@planetlogi.test",
			p: auth.Principal{
				ID: "sa-prod-1", Role: auth.RoleSchoolAdmin, DisplayName: "School Admin",
				PreferredLocale: "id", Timezone: "Asia/Jakarta",
			},
		},
		{
			email: "editor@planetlogi.test",
			p: auth.Principal{
				ID: "edt-prod-1", Role: auth.RoleContentEditor, DisplayName: "Content Editor",
				PreferredLocale: "en", Timezone: "Asia/Jakarta",
			},
		},
		{
			email: "admin@planetlogi.test",
			p: auth.Principal{
				ID: "adm-prod-1", Role: auth.RoleAdmin, DisplayName: "Platform Admin",
				PreferredLocale: "en", Timezone: "Asia/Jakarta",
			},
		},
	}

	byEmail := make(map[string]auth.CredentialRecord, len(users))
	byID := make(map[string]auth.Principal, len(users))
	for _, u := range users {
		byEmail[strings.ToLower(u.email)] = auth.CredentialRecord{
			Principal:    u.p,
			PasswordHash: pwHash,
		}
		byID[u.p.ID] = u.p
	}
	return &multiUserAuthStore{byEmail: byEmail, byID: byID}
}

func (s *multiUserAuthStore) FindByIdentifier(_ context.Context, identifier string) (*auth.CredentialRecord, error) {
	rec, ok := s.byEmail[strings.ToLower(strings.TrimSpace(identifier))]
	if !ok {
		return nil, auth.ErrNotFound
	}
	cp := rec
	return &cp, nil
}

func (s *multiUserAuthStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	p, ok := s.byID[id]
	if !ok || p.Role != role {
		return nil, auth.ErrNotFound
	}
	cp := p
	return &cp, nil
}

func (s *multiUserAuthStore) RecentStarPointsFeed(context.Context, int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func TestAdminProxyTwoHostIsolation(t *testing.T) {
	const (
		webOrigin   = "https://planetlogi.yaskur.net"
		adminOrigin = "https://admin.planetlogi.yaskur.net"
		testPass    = "synthetic-prod-test-pw"
	)

	t.Setenv("APP_ENV", "production")
	t.Setenv("WEB_ORIGIN", webOrigin)
	t.Setenv("ALLOWED_ORIGINS", webOrigin+","+adminOrigin)
	t.Setenv("COOKIE_DOMAIN", "")
	t.Setenv("COOKIE_SECURE", "true")
	t.Setenv("COOKIE_SAME_SITE", "lax")
	t.Setenv("JWT_ACCESS_SECRET", "prod-test-access-secret-value-001")
	t.Setenv("JWT_REFRESH_SECRET", "prod-test-refresh-secret-value-002")

	cfg := config.Load()
	if err := cfg.ValidateForServer(); err != nil {
		t.Fatalf("ValidateForServer failed: %v", err)
	}

	pwHash, err := bcrypt.GenerateFromPassword([]byte(testPass), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash password: %v", err)
	}
	authSvc := auth.NewService(cfg, newMultiUserAuthStore(string(pwHash)), nil, nil)
	app := New(Dependencies{
		Config: cfg,
		Registrars: []ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			admincms.NewHandler(admincms.NewService(), authSvc).RegisterRoutes,
			school.NewHandler(school.NewService(), authSvc).RegisterRoutes,
		},
	})

	// Upstream Go API server over TLS.
	apiSrv := httptest.NewTLSServer(app.Router)
	defer apiSrv.Close()

	apiURL, err := url.Parse(apiSrv.URL)
	if err != nil {
		t.Fatalf("parse api URL: %v", err)
	}

	// Simulate first-party /api/* reverse proxy on admin host preserving Origin and Set-Cookie headers.
	makeProxy := func(expectedOrigin string) *httptest.Server {
		rp := httputil.NewSingleHostReverseProxy(apiURL)
		rp.Transport = apiSrv.Client().Transport
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if reqOrigin := strings.TrimSpace(r.Header.Get("Origin")); reqOrigin != "" && !strings.EqualFold(reqOrigin, expectedOrigin) {
				writeJSON(w, http.StatusForbidden, map[string]string{"detail": "cross-origin request blocked"})
				return
			}
			w.Header().Set("Cache-Control", "no-store, private")
			rp.ServeHTTP(w, r)
		})
		return httptest.NewTLSServer(handler)
	}

	webProxy := makeProxy(webOrigin)
	defer webProxy.Close()
	adminProxy := makeProxy(adminOrigin)
	defer adminProxy.Close()

	newClient := func(base *httptest.Server) *http.Client {
		jar, err := cookiejar.New(nil)
		if err != nil {
			t.Fatalf("cookiejar: %v", err)
		}
		return &http.Client{
			Transport: base.Client().Transport,
			Jar:       jar,
		}
	}

	doJSON := func(t *testing.T, client *http.Client, baseURL, method, path, origin string, body any) *http.Response {
		t.Helper()
		var reader io.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatalf("marshal: %v", err)
			}
			reader = bytes.NewReader(raw)
		}
		req, err := http.NewRequest(method, baseURL+path, reader)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("do %s %s: %v", method, path, err)
		}
		return resp
	}

	summarizeCookies := func(cookies []*http.Cookie) []string {
		out := make([]string, 0, len(cookies))
		for _, c := range cookies {
			out = append(out, fmt.Sprintf("%s(path=%s,maxAge=%d)", c.Name, c.Path, c.MaxAge))
		}
		return out
	}

	assertProdCookies := func(t *testing.T, resp *http.Response) {
		t.Helper()
		var accessFound, refreshFound bool
		for _, c := range resp.Cookies() {
			if c.Name != "pl_access" && c.Name != "pl_refresh" {
				continue
			}
			if !c.HttpOnly || !c.Secure || c.Domain != "" || c.SameSite != http.SameSiteLaxMode {
				t.Errorf("cookie %s attributes invalid: HttpOnly=%v Secure=%v Domain=%q SameSite=%v", c.Name, c.HttpOnly, c.Secure, c.Domain, c.SameSite)
			}
			if c.Name == "pl_access" && c.Path == "/" {
				accessFound = true
			}
			if c.Name == "pl_refresh" && c.Path == "/api/v1/auth" {
				refreshFound = true
			}
		}
		if !accessFound || !refreshFound {
			t.Fatalf("expected separate host-only pl_access (/) and pl_refresh (/api/v1/auth) cookies, got %v", summarizeCookies(resp.Cookies()))
		}
	}

	webClient := newClient(webProxy)
	adminClient := newClient(adminProxy)

	// 1. Student signs in on web; admin host stays unauthenticated.
	resp := doJSON(t, webClient, webProxy.URL, http.MethodPost, "/api/v1/auth/login", webOrigin, map[string]string{
		"identifier": "student@planetlogi.test", "password": testPass,
	})
	assertProdCookies(t, resp)
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodGet, "/api/v1/auth/me", adminOrigin, nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("admin /auth/me after web login = %d, want 401", resp.StatusCode)
	}
	_ = resp.Body.Close()

	// 2. Denied roles (STUDENT, SCHOOL_ADMIN) get 403 on CMS and schools via admin proxy.
	for _, email := range []string{"student@planetlogi.test", "schooladmin@planetlogi.test"} {
		c := newClient(adminProxy)
		r := doJSON(t, c, adminProxy.URL, http.MethodPost, "/api/v1/auth/login", adminOrigin, map[string]string{
			"identifier": email, "password": testPass,
		})
		if r.StatusCode != http.StatusOK {
			t.Fatalf("%s login = %d, want 200", email, r.StatusCode)
		}
		_ = r.Body.Close()

		for _, endpoint := range []string{"/api/v1/admin/cms/overview", "/api/v1/admin/schools"} {
			gr := doJSON(t, c, adminProxy.URL, http.MethodGet, endpoint, adminOrigin, nil)
			if gr.StatusCode != http.StatusForbidden {
				t.Fatalf("%s GET %s = %d, want 403", email, endpoint, gr.StatusCode)
			}
			_ = gr.Body.Close()
		}
	}

	// 3. CONTENT_EDITOR accesses CMS overview (200) and is forbidden from /admin/schools (403).
	editorClient := newClient(adminProxy)
	resp = doJSON(t, editorClient, adminProxy.URL, http.MethodPost, "/api/v1/auth/login", adminOrigin, map[string]string{
		"identifier": "editor@planetlogi.test", "password": testPass,
	})
	_ = resp.Body.Close()
	resp = doJSON(t, editorClient, adminProxy.URL, http.MethodGet, "/api/v1/admin/cms/overview", adminOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("editor GET /admin/cms/overview = %d, want 200", resp.StatusCode)
	}
	_ = resp.Body.Close()
	resp = doJSON(t, editorClient, adminProxy.URL, http.MethodGet, "/api/v1/admin/schools", adminOrigin, nil)
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("editor GET /admin/schools = %d, want 403", resp.StatusCode)
	}
	_ = resp.Body.Close()

	// 4. ADMIN signs in on admin proxy, writes succeed, disallowed origin gets 403.
	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/auth/login", adminOrigin, map[string]string{
		"identifier": "admin@planetlogi.test", "password": testPass,
	})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("admin login = %d, want 200", resp.StatusCode)
	}
	assertProdCookies(t, resp)
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/admin/schools", adminOrigin, map[string]any{
		"name": "SDN Prod Proxy Test", "countryCode": "ID", "timezone": "Asia/Jakarta",
		"rolloverMonth": 7, "rolloverDay": 1, "licenseSeats": 100,
	})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("admin create school = %d, want 201", resp.StatusCode)
	}
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/admin/schools", "https://evil.example", map[string]any{
		"name": "SDN Blocked", "countryCode": "ID", "timezone": "Asia/Jakarta",
		"rolloverMonth": 7, "rolloverDay": 1, "licenseSeats": 100,
	})
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("disallowed origin write = %d, want 403", resp.StatusCode)
	}
	_ = resp.Body.Close()

	// Direct upstream check with disallowed origin also returns 403.
	req, _ := http.NewRequest(http.MethodPost, apiSrv.URL+"/api/v1/admin/schools", bytes.NewBufferString(`{"name":"x"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Cookie", "pl_access=dummy")
	directResp, err := apiSrv.Client().Do(req)
	if err != nil {
		t.Fatalf("direct origin check: %v", err)
	}
	if directResp.StatusCode != http.StatusForbidden {
		t.Fatalf("direct upstream disallowed origin = %d, want 403", directResp.StatusCode)
	}
	_ = directResp.Body.Close()

	// 5. Refresh both sessions independently.
	resp = doJSON(t, webClient, webProxy.URL, http.MethodPost, "/api/v1/auth/refresh", webOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("web refresh = %d, want 200", resp.StatusCode)
	}
	assertProdCookies(t, resp)
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/auth/refresh", adminOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("admin refresh = %d, want 200", resp.StatusCode)
	}
	assertProdCookies(t, resp)
	_ = resp.Body.Close()

	assertLogoutCookiesExpired := func(t *testing.T, resp *http.Response, label string) {
		t.Helper()
		var accessExpired, refreshExpired bool
		for _, c := range resp.Cookies() {
			if c.Name != "pl_access" && c.Name != "pl_refresh" {
				continue
			}
			if !c.HttpOnly || !c.Secure || c.Domain != "" || c.SameSite != http.SameSiteLaxMode || c.MaxAge >= 0 {
				t.Errorf("%s cookie %s invalid: HttpOnly=%v Secure=%v Domain=%q SameSite=%v MaxAge=%d", label, c.Name, c.HttpOnly, c.Secure, c.Domain, c.SameSite, c.MaxAge)
			}
			if c.Name == "pl_access" && c.Path == "/" && c.MaxAge < 0 {
				accessExpired = true
			}
			if c.Name == "pl_refresh" && c.Path == "/api/v1/auth" && c.MaxAge < 0 {
				refreshExpired = true
			}
		}
		if !accessExpired || !refreshExpired {
			t.Fatalf("%s expected both expired pl_access (/) and pl_refresh (/api/v1/auth) cookies, got %v", label, summarizeCookies(resp.Cookies()))
		}
	}

	// 6. Logout admin leaves web student intact.
	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/auth/logout", adminOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("admin logout = %d, want 200", resp.StatusCode)
	}
	assertLogoutCookiesExpired(t, resp, "admin logout")
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodGet, "/api/v1/auth/me", adminOrigin, nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("admin /auth/me after admin logout = %d, want 401", resp.StatusCode)
	}
	_ = resp.Body.Close()

	resp = doJSON(t, webClient, webProxy.URL, http.MethodGet, "/api/v1/auth/me", webOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("web /auth/me after admin logout = %d, want 200", resp.StatusCode)
	}
	_ = resp.Body.Close()

	// 7. Re-login admin, logout web, verify admin stays authenticated.
	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodPost, "/api/v1/auth/login", adminOrigin, map[string]string{
		"identifier": "admin@planetlogi.test", "password": testPass,
	})
	_ = resp.Body.Close()

	resp = doJSON(t, webClient, webProxy.URL, http.MethodPost, "/api/v1/auth/logout", webOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("web logout = %d, want 200", resp.StatusCode)
	}
	assertLogoutCookiesExpired(t, resp, "web logout")
	_ = resp.Body.Close()

	resp = doJSON(t, webClient, webProxy.URL, http.MethodGet, "/api/v1/auth/me", webOrigin, nil)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("web /auth/me after web logout = %d, want 401", resp.StatusCode)
	}
	_ = resp.Body.Close()

	resp = doJSON(t, adminClient, adminProxy.URL, http.MethodGet, "/api/v1/auth/me", adminOrigin, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("admin /auth/me after web logout = %d, want 200", resp.StatusCode)
	}
	_ = resp.Body.Close()
}
