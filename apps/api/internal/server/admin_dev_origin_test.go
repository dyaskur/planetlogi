package server

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

type devAdminAuthStore struct {
	email string
	cred  auth.CredentialRecord
}

func (s *devAdminAuthStore) FindByIdentifier(_ context.Context, identifier string) (*auth.CredentialRecord, error) {
	if strings.EqualFold(identifier, s.email) {
		cp := s.cred
		return &cp, nil
	}
	return nil, auth.ErrNotFound
}

func (s *devAdminAuthStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	if s.cred.Principal.ID == id && s.cred.Principal.Role == role {
		cp := s.cred.Principal
		return &cp, nil
	}
	return nil, auth.ErrNotFound
}

func (s *devAdminAuthStore) RecentStarPointsFeed(context.Context, int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func TestEnvExampleCompatibleWithAdminDev(t *testing.T) {
	path := filepath.Join("..", "..", "..", "..", ".env.example")
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("open .env.example: %v", err)
	}
	defer func() { _ = f.Close() }()

	values := map[string]string{}
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if ok {
			values[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("scan .env.example: %v", err)
	}
	if got := values["COOKIE_DOMAIN"]; got != "" {
		t.Fatalf(".env.example COOKIE_DOMAIN = %q, want empty for host-only cookies", got)
	}
	if got := values["ADMIN_ORIGIN"]; got != "http://127.0.0.1:5174" {
		t.Fatalf(".env.example ADMIN_ORIGIN = %q, want http://127.0.0.1:5174", got)
	}
	if got := values["VITE_API_BASE_URL"]; got != "" {
		t.Fatalf(".env.example VITE_API_BASE_URL = %q, want empty so local Vite proxies stay same-origin", got)
	}
}

func TestAdminDevOriginCookieLifecycle(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("WEB_ORIGIN", "http://localhost:5173")
	t.Setenv("ADMIN_ORIGIN", "http://127.0.0.1:5174")
	t.Setenv("ALLOWED_ORIGINS", "")
	t.Setenv("COOKIE_DOMAIN", "")
	t.Setenv("COOKIE_SECURE", "false")
	t.Setenv("COOKIE_SAME_SITE", "lax")

	cfg := config.Load()
	pwHash, err := bcrypt.GenerateFromPassword([]byte("admin-secret-123"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash password: %v", err)
	}
	store := &devAdminAuthStore{
		email: "admin@planetlogi.local",
		cred: auth.CredentialRecord{
			Principal: auth.Principal{
				ID:              "adm-dev-1",
				Role:            auth.RoleAdmin,
				DisplayName:     "Dev Admin",
				PreferredLocale: "en",
				Timezone:        "Asia/Jakarta",
			},
			PasswordHash: string(pwHash),
		},
	}
	authSvc := auth.NewService(cfg, store, nil, nil)
	schoolSvc := school.NewService()
	app := New(Dependencies{
		Config: cfg,
		Registrars: []ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			admincms.NewHandler(admincms.NewService(), authSvc).RegisterRoutes,
			school.NewHandler(schoolSvc, authSvc).RegisterRoutes,
		},
	})

	srv := httptest.NewServer(app.Router)
	defer srv.Close()

	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatalf("cookiejar: %v", err)
	}
	client := &http.Client{Jar: jar}
	const adminOrigin = "http://127.0.0.1:5174"

	doReq := func(method, path, origin string, body any) *http.Response {
		t.Helper()
		var reader io.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatalf("marshal %s %s: %v", method, path, err)
			}
			reader = bytes.NewReader(raw)
		}
		req, err := http.NewRequest(method, srv.URL+path, reader)
		if err != nil {
			t.Fatalf("new request %s %s: %v", method, path, err)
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

	assertHostOnlyCookies := func(t *testing.T, resp *http.Response) {
		t.Helper()
		cookies := resp.Cookies()
		var seenAccess, seenRefresh bool
		for _, c := range cookies {
			if c.Name == "pl_access" || c.Name == "pl_refresh" {
				if !c.HttpOnly {
					t.Errorf("cookie %s must be HttpOnly", c.Name)
				}
				if c.Domain != "" {
					t.Errorf("cookie %s Domain = %q, want empty (host-only)", c.Name, c.Domain)
				}
				if c.Name == "pl_access" {
					seenAccess = true
					if c.Path != "/" {
						t.Errorf("pl_access Path = %q, want /", c.Path)
					}
				}
				if c.Name == "pl_refresh" {
					seenRefresh = true
					if c.Path != "/api/v1/auth" {
						t.Errorf("pl_refresh Path = %q, want /api/v1/auth", c.Path)
					}
				}
			}
		}
		if !seenAccess || !seenRefresh {
			t.Fatalf("expected both pl_access and pl_refresh cookies, got %v", cookies)
		}
	}

	// 1. Login sets host-only HttpOnly cookies.
	loginResp := doReq(http.MethodPost, "/api/v1/auth/login", adminOrigin, map[string]string{
		"identifier": "admin@planetlogi.local",
		"password":   "admin-secret-123",
	})
	defer func() { _ = loginResp.Body.Close() }()
	if loginResp.StatusCode != http.StatusOK {
		t.Fatalf("login status = %d, want 200", loginResp.StatusCode)
	}
	assertHostOnlyCookies(t, loginResp)

	// 2. Reload (/auth/me) succeeds.
	meResp := doReq(http.MethodGet, "/api/v1/auth/me", adminOrigin, nil)
	defer func() { _ = meResp.Body.Close() }()
	if meResp.StatusCode != http.StatusOK {
		t.Fatalf("me status = %d, want 200", meResp.StatusCode)
	}

	// 3. Refresh from dev admin origin succeeds with rotated host-only cookies (not 403).
	refreshResp := doReq(http.MethodPost, "/api/v1/auth/refresh", adminOrigin, nil)
	defer func() { _ = refreshResp.Body.Close() }()
	if refreshResp.StatusCode != http.StatusOK {
		t.Fatalf("refresh status = %d, want 200", refreshResp.StatusCode)
	}
	assertHostOnlyCookies(t, refreshResp)

	// 4. Cookie-authenticated write from dev admin origin succeeds.
	schoolResp := doReq(http.MethodPost, "/api/v1/admin/schools", adminOrigin, map[string]any{
		"name":          "SDN Dev Origin",
		"countryCode":   "ID",
		"timezone":      "Asia/Jakarta",
		"rolloverMonth": 7,
		"rolloverDay":   1,
		"licenseSeats":  50,
	})
	defer func() { _ = schoolResp.Body.Close() }()
	if schoolResp.StatusCode != http.StatusCreated {
		t.Fatalf("create school status = %d, want 201", schoolResp.StatusCode)
	}

	// 5. Disallowed origin write is blocked with 403.
	evilResp := doReq(http.MethodPost, "/api/v1/admin/schools", "http://evil.example", map[string]any{
		"name":          "SDN Evil",
		"countryCode":   "ID",
		"timezone":      "Asia/Jakarta",
		"rolloverMonth": 7,
		"rolloverDay":   1,
		"licenseSeats":  50,
	})
	defer func() { _ = evilResp.Body.Close() }()
	if evilResp.StatusCode != http.StatusForbidden {
		t.Fatalf("disallowed origin status = %d, want 403", evilResp.StatusCode)
	}

	// 6. Logout expires cookies cleanly.
	logoutResp := doReq(http.MethodPost, "/api/v1/auth/logout", adminOrigin, nil)
	defer func() { _ = logoutResp.Body.Close() }()
	if logoutResp.StatusCode != http.StatusOK {
		t.Fatalf("logout status = %d, want 200", logoutResp.StatusCode)
	}
	for _, c := range logoutResp.Cookies() {
		if (c.Name == "pl_access" || c.Name == "pl_refresh") && c.MaxAge >= 0 {
			t.Errorf("logout cookie %s MaxAge = %d, want < 0", c.Name, c.MaxAge)
		}
	}

	// 7. Subsequent /auth/me returns 401.
	afterLogoutResp := doReq(http.MethodGet, "/api/v1/auth/me", adminOrigin, nil)
	defer func() { _ = afterLogoutResp.Body.Close() }()
	if afterLogoutResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("me after logout status = %d, want 401", afterLogoutResp.StatusCode)
	}
}
