package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/server"
)

type memoryStore struct {
	records     map[string]*CredentialRecord
	findByIDErr error
}

func (m *memoryStore) FindByIdentifier(_ context.Context, id string) (*CredentialRecord, error) {
	r, ok := m.records[id]
	if !ok {
		return nil, ErrNotFound
	}
	return r, nil
}

func (m *memoryStore) FindByIDAndRole(_ context.Context, id string, role Role) (*Principal, error) {
	if m.findByIDErr != nil {
		return nil, m.findByIDErr
	}
	for _, r := range m.records {
		if r.Principal.ID == id && r.Principal.Role == role {
			p := r.Principal
			return &p, nil
		}
	}
	return nil, ErrNotFound
}

func (m *memoryStore) RecentStarPointsFeed(_ context.Context, _ int) ([]LiveFeedItem, error) {
	return defaultLiveFeed(), nil
}

func TestAuthLoginRBACRefreshRotationAndOTP(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("planet123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &memoryStore{
		records: map[string]*CredentialRecord{
			"pilot1": {
				PasswordHash: string(hash),
				Principal: Principal{
					ID: "stu-1", Role: RoleStudent, DisplayName: "Raka", Grade: 1, PreferredLocale: "id", Timezone: "Asia/Jakarta",
				},
			},
			"parent@planetlogi.local": {
				PasswordHash: string(hash),
				Principal: Principal{
					ID: "par-1", Role: RoleParent, DisplayName: "Budi", PreferredLocale: "id", Timezone: "Asia/Jakarta", OTPEnabled: true,
				},
			},
		},
	}

	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true

	svc := NewService(cfg, store, nil, nil)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})

	// 1. Student login succeeds and sets HttpOnly cookies
	body, _ := json.Marshal(map[string]string{"identifier": "pilot1", "password": "planet123"})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on student login, got %d: %s", rec.Code, rec.Body.String())
	}
	studentCookies := rec.Result().Cookies()
	if len(studentCookies) < 2 {
		t.Fatalf("expected access + refresh cookies, got %d", len(studentCookies))
	}
	var refreshCookie *http.Cookie
	for _, c := range studentCookies {
		if !c.HttpOnly {
			t.Fatalf("expected cookie %s to be HttpOnly", c.Name)
		}
		if c.Name == RefreshCookieName {
			refreshCookie = c
		}
	}
	if refreshCookie == nil {
		t.Fatalf("missing refresh cookie")
	}

	// 2. Refresh token rotates once and rejects replay of consumed token
	refReq1 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refReq1.AddCookie(refreshCookie)
	refRec1 := httptest.NewRecorder()
	app.Router.ServeHTTP(refRec1, refReq1)
	if refRec1.Code != http.StatusOK {
		t.Fatalf("expected first refresh to return 200, got %d", refRec1.Code)
	}
	refReq2 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refReq2.AddCookie(refreshCookie)
	refRec2 := httptest.NewRecorder()
	app.Router.ServeHTTP(refRec2, refReq2)
	if refRec2.Code != http.StatusUnauthorized {
		t.Fatalf("expected replay of consumed refresh token to return 401, got %d", refRec2.Code)
	}

	// 3. Cross-Origin CSRF cookie POST is rejected with 403
	csrfReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/otp/request", nil)
	csrfReq.Header.Set("Origin", "https://evil.example.com")
	for _, c := range studentCookies {
		csrfReq.AddCookie(c)
	}
	csrfRec := httptest.NewRecorder()
	app.Router.ServeHTTP(csrfRec, csrfReq)
	if csrfRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for untrusted Origin cookie POST, got %d", csrfRec.Code)
	}

	// 4. Student MUST be blocked (403) from requesting Parent OTP
	otpReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/otp/request", nil)
	for _, c := range studentCookies {
		otpReq.AddCookie(c)
	}
	otpRec := httptest.NewRecorder()
	app.Router.ServeHTTP(otpRec, otpReq)
	if otpRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for student calling parent OTP, got %d", otpRec.Code)
	}

	// 5. Parent login + OTP request + valid verification
	pBody, _ := json.Marshal(map[string]string{"identifier": "parent@planetlogi.local", "password": "planet123"})
	pReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(pBody))
	pReq.Header.Set("Content-Type", "application/json")
	pRec := httptest.NewRecorder()
	app.Router.ServeHTTP(pRec, pReq)
	if pRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on parent login, got %d", pRec.Code)
	}
	parentCookies := pRec.Result().Cookies()

	pOtpReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/otp/request", nil)
	for _, c := range parentCookies {
		pOtpReq.AddCookie(c)
	}
	pOtpRec := httptest.NewRecorder()
	app.Router.ServeHTTP(pOtpRec, pOtpReq)
	if pOtpRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on parent OTP request, got %d: %s", pOtpRec.Code, pOtpRec.Body.String())
	}
	var otpPayload struct {
		Sent    bool   `json:"sent"`
		DevCode string `json:"devCode"`
	}
	_ = json.Unmarshal(pOtpRec.Body.Bytes(), &otpPayload)
	if len(otpPayload.DevCode) != 6 {
		t.Fatalf("expected 6-digit devCode, got %q", otpPayload.DevCode)
	}

	vBody, _ := json.Marshal(map[string]string{"code": otpPayload.DevCode})
	vReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/otp/verify", bytes.NewReader(vBody))
	vReq.Header.Set("Content-Type", "application/json")
	for _, c := range parentCookies {
		vReq.AddCookie(c)
	}
	vRec := httptest.NewRecorder()
	app.Router.ServeHTTP(vRec, vReq)
	if vRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid OTP verify, got %d: %s", vRec.Code, vRec.Body.String())
	}

	// 6. Rate limit after 5 failed attempts — AND re-requesting OTP does NOT reset lockout!
	parentPrincipal := store.records["parent@planetlogi.local"].Principal
	_, _ = svc.RequestParentOTP(context.Background(), parentPrincipal)
	for i := 0; i < 5; i++ {
		if err := svc.VerifyParentOTP(context.Background(), parentPrincipal, "000000"); err == nil {
			t.Fatalf("expected error on wrong otp")
		}
	}
	// Re-issue a fresh OTP — attempt budget MUST remain exhausted
	freshCode, _ := svc.RequestParentOTP(context.Background(), parentPrincipal)
	if err := svc.VerifyParentOTP(context.Background(), parentPrincipal, freshCode); err != ErrOTPRateLimited {
		t.Fatalf("expected ErrOTPRateLimited even after OTP reissue, got %v", err)
	}

	// 7. Transient store error during Refresh returns 503 WITHOUT burning the refresh JTI
	store.findByIDErr = errors.New("temporary db outage")
	transientRefReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	for _, c := range parentCookies {
		transientRefReq.AddCookie(c)
	}
	transientRefRec := httptest.NewRecorder()
	app.Router.ServeHTTP(transientRefRec, transientRefReq)
	if transientRefRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on transient DB failure during refresh, got %d", transientRefRec.Code)
	}

	// Once DB recovers, retrying with the SAME refresh cookie succeeds (200)
	store.findByIDErr = nil
	recoveredRefReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	for _, c := range parentCookies {
		recoveredRefReq.AddCookie(c)
	}
	recoveredRefRec := httptest.NewRecorder()
	app.Router.ServeHTTP(recoveredRefRec, recoveredRefReq)
	if recoveredRefRec.Code != http.StatusOK {
		t.Fatalf("expected 200 when retrying refresh after transient DB outage, got %d", recoveredRefRec.Code)
	}
}

func TestAuthCookiesSupportSameSiteNoneForCrossOriginPages(t *testing.T) {
	cfg := config.Load()
	cfg.CookieSecure = true
	cfg.CookieSameSite = "none"
	h := NewHandler(NewService(cfg, nil, nil, nil), cfg)
	cookies := h.buildAuthCookies(TokenPair{AccessToken: "a", RefreshToken: "r"})
	for _, c := range cookies {
		if c.SameSite != http.SameSiteNoneMode || !c.Secure {
			t.Fatalf("expected SameSite=None and Secure=true on cookie %s, got sameSite=%v secure=%v", c.Name, c.SameSite, c.Secure)
		}
	}
}

func TestLogoutRevokesInFlightRotatedSessionFamily(t *testing.T) {
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("planet123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &memoryStore{
		records: map[string]*CredentialRecord{
			"pilotA": {
				PasswordHash: string(hash),
				Principal: Principal{
					ID: "stu-a", Role: RoleStudent, DisplayName: "Pilot A", Grade: 2, PreferredLocale: "en", Timezone: "UTC",
				},
			},
			"pilotB": {
				PasswordHash: string(hash),
				Principal: Principal{
					ID: "stu-b", Role: RoleStudent, DisplayName: "Pilot B", Grade: 4, PreferredLocale: "id", Timezone: "UTC",
				},
			},
		},
	}

	cfg := config.Load()
	cfg.AppEnv = "development"
	svc := NewService(cfg, store, nil, nil)

	// 1. Account A logs in -> pairA1.
	_, pairA1, err := svc.Login(ctx, "pilotA", "planet123")
	if err != nil {
		t.Fatalf("login A failed: %v", err)
	}

	// 2. Simulate an in-flight refresh that rotates A's token server-side -> pairA2.
	_, pairA2, err := svc.Refresh(ctx, pairA1.RefreshToken)
	if err != nil {
		t.Fatalf("refresh A failed: %v", err)
	}

	// 3. Logout arrives carrying A's PRE-rotation cookies (pairA1).
	if err := svc.RevokeSession(ctx, pairA1.RefreshToken, pairA1.AccessToken, ""); err != nil {
		t.Fatalf("revoke session A1 failed: %v", err)
	}

	// 4. Account B logs in -> pairB.
	_, pairB, err := svc.Login(ctx, "pilotB", "planet123")
	if err != nil {
		t.Fatalf("login B failed: %v", err)
	}

	// 5. Even A's rotated credentials (pairA2) MUST now be unusable.
	if _, err := svc.ResolvePrincipal(ctx, pairA2.AccessToken); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected rotated access token A2 to be revoked, got %v", err)
	}
	if _, _, err := svc.Refresh(ctx, pairA2.RefreshToken); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected rotated refresh token A2 to be revoked, got %v", err)
	}

	// 6. Account B's session MUST remain completely valid.
	pB, err := svc.ResolvePrincipal(ctx, pairB.AccessToken)
	if err != nil || pB.ID != "stu-b" {
		t.Fatalf("expected account B to remain valid, got principal=%+v err=%v", pB, err)
	}

	// 7. Also verify via HTTP handler: logout with pre-rotation cookies revokes rotated family.
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})
	loginBody, _ := json.Marshal(map[string]string{"identifier": "pilotA", "password": "planet123"})
	lReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(loginBody))
	lReq.Header.Set("Content-Type", "application/json")
	lRec := httptest.NewRecorder()
	app.Router.ServeHTTP(lRec, lReq)
	if lRec.Code != http.StatusOK {
		t.Fatalf("http login A failed: %d", lRec.Code)
	}
	preCookies := lRec.Result().Cookies()
	var preRefresh *http.Cookie
	for _, c := range preCookies {
		if c.Name == RefreshCookieName {
			preRefresh = c
		}
	}
	rReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	rReq.AddCookie(preRefresh)
	rRec := httptest.NewRecorder()
	app.Router.ServeHTTP(rRec, rReq)
	if rRec.Code != http.StatusOK {
		t.Fatalf("http refresh A failed: %d", rRec.Code)
	}
	rotatedCookies := rRec.Result().Cookies()

	// Logout sends the OLD pre-rotation cookies.
	outReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	for _, c := range preCookies {
		outReq.AddCookie(c)
	}
	outRec := httptest.NewRecorder()
	app.Router.ServeHTTP(outRec, outReq)
	if outRec.Code != http.StatusOK {
		t.Fatalf("http logout A failed: %d", outRec.Code)
	}

	// Rotated access cookie MUST fail /api/v1/auth/me with 401.
	meA := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	for _, c := range rotatedCookies {
		meA.AddCookie(c)
	}
	meARec := httptest.NewRecorder()
	app.Router.ServeHTTP(meARec, meA)
	if meARec.Code != http.StatusUnauthorized {
		t.Fatalf("expected rotated access cookie A to return 401 after logout, got %d", meARec.Code)
	}

	// Rotated refresh cookie MUST fail /api/v1/auth/refresh with 401.
	refA := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	for _, c := range rotatedCookies {
		refA.AddCookie(c)
	}
	refARec := httptest.NewRecorder()
	app.Router.ServeHTTP(refARec, refA)
	if refARec.Code != http.StatusUnauthorized {
		t.Fatalf("expected rotated refresh cookie A to return 401 after logout, got %d", refARec.Code)
	}
}

func TestLogoutRevokesInFlightRotatedLegacyTokenWithoutSID(t *testing.T) {
	ctx := context.Background()
	store := &memoryStore{
		records: map[string]*CredentialRecord{
			"legacy": {
				Principal: Principal{
					ID: "stu-legacy", Role: RoleStudent, DisplayName: "Legacy Pilot", Grade: 3, PreferredLocale: "en", Timezone: "UTC",
				},
			},
		},
	}

	cfg := config.Load()
	cfg.AppEnv = "development"
	svc := NewService(cfg, store, nil, nil)

	// Mint a legacy refresh JWT with NO sid claim (pre-PR33 format).
	now := svc.nowClock().UTC()
	legacyJTI := "legacy-jti-123456"
	legacyClaims := TokenClaims{
		Role:      RoleStudent,
		TokenType: "refresh",
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        legacyJTI,
			Subject:   "stu-legacy",
			Issuer:    "planetlogi-api",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(cfg.JWTRefreshTTL)),
		},
	}
	legacyRefresh, err := jwt.NewWithClaims(jwt.SigningMethodHS256, legacyClaims).SignedString([]byte(cfg.JWTRefreshSecret))
	if err != nil {
		t.Fatalf("sign legacy token: %v", err)
	}
	svc.mu.Lock()
	svc.memRefreshJTIs[legacyJTI] = now.Add(cfg.JWTRefreshTTL)
	svc.mu.Unlock()

	// Rotate the legacy refresh token server-side before logout arrives.
	_, rotated, err := svc.Refresh(ctx, legacyRefresh)
	if err != nil {
		t.Fatalf("refresh legacy token: %v", err)
	}

	// Logout arrives carrying the pre-rotation legacy refresh token.
	if err := svc.RevokeSession(ctx, legacyRefresh, "", ""); err != nil {
		t.Fatalf("revoke legacy session: %v", err)
	}

	if _, err := svc.ResolvePrincipal(ctx, rotated.AccessToken); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected rotated legacy access token to be revoked, got %v", err)
	}
	if _, _, err := svc.Refresh(ctx, rotated.RefreshToken); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected rotated legacy refresh token to be revoked, got %v", err)
	}
}

func TestLogoutReturns503OnRedisRevocationFailure(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "development"
	unreachableRDB := redis.NewClient(&redis.Options{
		Addr:        "127.0.0.1:1",
		MaxRetries:  0,
		DialTimeout: 50 * time.Millisecond,
	})
	t.Cleanup(func() { _ = unreachableRDB.Close() })

	svc := NewService(cfg, nil, unreachableRDB, nil)
	pair, _, _, err := svc.mintTokenPair(Principal{ID: "stu-1", Role: RoleStudent})
	if err != nil {
		t.Fatalf("mint token pair: %v", err)
	}

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	req.AddCookie(&http.Cookie{Name: RefreshCookieName, Value: pair.RefreshToken})
	req.AddCookie(&http.Cookie{Name: AccessCookieName, Value: pair.AccessToken})
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when Redis revocation fails, got %d: %s", rec.Code, rec.Body.String())
	}
}
