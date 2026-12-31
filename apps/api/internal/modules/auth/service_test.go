package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

type memoryStore struct {
	records           map[string]*CredentialRecord
	onFindByID        func()
	findByIDErr       error
	updatePasswordErr error
	seq               int
}

func (m *memoryStore) FindByIdentifier(_ context.Context, id string) (*CredentialRecord, error) {
	if r, ok := m.records[id]; ok {
		return r, nil
	}
	if r, ok := m.records[strings.ToLower(strings.TrimSpace(id))]; ok {
		return r, nil
	}
	return nil, ErrNotFound
}

func (m *memoryStore) RegisterParent(_ context.Context, params RegisterParentStoreParams) (*RegisterParentResult, error) {
	if m.records == nil {
		m.records = make(map[string]*CredentialRecord)
	}
	normEmail := strings.ToLower(strings.TrimSpace(params.Email))
	if _, exists := m.records[normEmail]; exists {
		return nil, ErrEmailAlreadyExists
	}
	if params.FirstChild != nil {
		normLogin := strings.ToLower(strings.TrimSpace(params.FirstChild.LoginID))
		if _, exists := m.records[normLogin]; exists {
			return nil, ErrLoginIDAlreadyExists
		}
	}
	m.seq++
	parent := Principal{
		ID:              fmt.Sprintf("par-%d", m.seq),
		Role:            RoleParent,
		DisplayName:     params.DisplayName,
		PreferredLocale: params.PreferredLocale,
		Timezone:        params.Timezone,
	}
	m.records[normEmail] = &CredentialRecord{Principal: parent, PasswordHash: params.PasswordHash}

	res := &RegisterParentResult{Parent: parent}
	if params.FirstChild != nil {
		m.seq++
		child := Principal{
			ID:              fmt.Sprintf("stu-%d", m.seq),
			Role:            RoleStudent,
			DisplayName:     params.FirstChild.FirstName,
			Grade:           params.FirstChild.Grade,
			PreferredLocale: params.FirstChild.PreferredLocale,
			Timezone:        params.FirstChild.Timezone,
			AvatarItemID:    params.FirstChild.AvatarItemID,
			PilotLevel:      1,
		}
		m.records[strings.ToLower(strings.TrimSpace(params.FirstChild.LoginID))] = &CredentialRecord{
			Principal:    child,
			PasswordHash: params.FirstChild.PasswordHash,
		}
		res.Child = &child
	}
	return res, nil
}

func (m *memoryStore) UpdateUserPassword(_ context.Context, userID string, passwordHash string) error {
	if m.updatePasswordErr != nil {
		return m.updatePasswordErr
	}
	for _, rec := range m.records {
		if rec.Principal.ID == userID {
			rec.PasswordHash = passwordHash
			return nil
		}
	}
	return ErrNotFound
}

func (m *memoryStore) FindPasswordHashByID(_ context.Context, id string, role Role) (string, error) {
	for _, rec := range m.records {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			return rec.PasswordHash, nil
		}
	}
	return "", ErrNotFound
}

func (m *memoryStore) FindByIDAndRole(_ context.Context, id string, role Role) (*Principal, error) {
	if m.onFindByID != nil {
		m.onFindByID()
	}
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
	return []LiveFeedItem{}, nil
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

	// 2. Refresh token rotates once and rejects replay of consumed token after the overlap
	refReq1 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refReq1.AddCookie(refreshCookie)
	refRec1 := httptest.NewRecorder()
	app.Router.ServeHTTP(refRec1, refReq1)
	if refRec1.Code != http.StatusOK {
		t.Fatalf("expected first refresh to return 200, got %d", refRec1.Code)
	}
	svc.nowClock = func() time.Time { return time.Now().Add(refreshOverlapTTL) }
	refReq2 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refReq2.AddCookie(refreshCookie)
	refRec2 := httptest.NewRecorder()
	app.Router.ServeHTTP(refRec2, refReq2)
	if refRec2.Code != http.StatusUnauthorized {
		t.Fatalf("expected replay of consumed refresh token to return 401, got %d", refRec2.Code)
	}
	svc.nowClock = time.Now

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

func TestRefreshOverlap(t *testing.T) {
	ctx := context.Background()

	run := func(t *testing.T, rdb *redis.Client) {
		// expire ends the overlap of a used token.
		setup := func(t *testing.T) (svc *Service, p Principal, first string, expire func(token string)) {
			t.Helper()
			id, err := randomHexID(8)
			if err != nil {
				t.Fatal(err)
			}
			p = Principal{ID: "stu-overlap-" + id, Role: RoleStudent}
			svc = NewService(config.Load(), &memoryStore{records: map[string]*CredentialRecord{"pilot": {Principal: p}}}, rdb, nil)
			pair, err := svc.issueTokens(ctx, p)
			if err != nil {
				t.Fatal(err)
			}
			return svc, p, pair.RefreshToken, func(token string) {
				if rdb == nil {
					svc.nowClock = func() time.Time { return time.Now().Add(refreshOverlapTTL) }
					return
				}
				key := "auth:rt_replaced:" + refreshID(t, svc, token)
				if ttl := rdb.PTTL(ctx, key).Val(); ttl <= 0 || ttl > refreshOverlapTTL {
					t.Fatalf("expected the overlap to end within %s, got %s", refreshOverlapTTL, ttl)
				}
				rdb.Del(ctx, key)
			}
		}
		refresh := func(t *testing.T, svc *Service, token string) TokenPair {
			t.Helper()
			_, pair, err := svc.Refresh(ctx, token)
			if err != nil {
				t.Fatalf("expected refresh to succeed: %v", err)
			}
			return pair
		}
		refuse := func(t *testing.T, svc *Service, token string) {
			t.Helper()
			if _, _, err := svc.Refresh(ctx, token); !errors.Is(err, ErrInvalidCredentials) {
				t.Fatalf("expected refresh to be refused, got %v", err)
			}
		}

		t.Run("second use leads to the same live token", func(t *testing.T) {
			svc, p, first, expire := setup(t)
			second := refresh(t, svc, first)
			again := refresh(t, svc, first)
			if a, b := refreshID(t, svc, second.RefreshToken), refreshID(t, svc, again.RefreshToken); a != b {
				t.Fatalf("a second use created another refresh token: %s and %s", a, b)
			}
			if got, err := svc.ResolvePrincipal(ctx, again.AccessToken); err != nil || got.ID != p.ID {
				t.Fatalf("expected a working access token, got %+v, %v", got, err)
			}
			expire(first)
			refuse(t, svc, first)
			// Refusing a late use does not end the session.
			refresh(t, svc, again.RefreshToken)
		})

		t.Run("ends when the replacement is used", func(t *testing.T) {
			svc, _, first, _ := setup(t)
			second := refresh(t, svc, first)
			refresh(t, svc, second.RefreshToken)
			refuse(t, svc, first)
		})

		t.Run("ends with sign-out", func(t *testing.T) {
			svc, _, first, _ := setup(t)
			second := refresh(t, svc, first)
			if err := svc.RevokeSession(ctx, second.RefreshToken, second.AccessToken, ""); err != nil {
				t.Fatal(err)
			}
			refuse(t, svc, first)
			refuse(t, svc, second.RefreshToken)
		})

		t.Run("ends with a password change", func(t *testing.T) {
			svc, p, first, _ := setup(t)
			second := refresh(t, svc, first)
			if err := svc.RevokeAllSessionsForPrincipal(ctx, p.ID); err != nil {
				t.Fatal(err)
			}
			refuse(t, svc, first)
			refuse(t, svc, second.RefreshToken)
		})

		t.Run("a password change during a refresh covers its new pair", func(t *testing.T) {
			for _, replaced := range []bool{false, true} {
				svc, p, token, _ := setup(t)
				if replaced {
					refresh(t, svc, token)
				}
				store := svc.store.(*memoryStore)
				store.onFindByID = func() {
					if err := svc.RevokeAllSessionsForPrincipal(ctx, p.ID); err != nil {
						t.Fatal(err)
					}
				}
				pair := refresh(t, svc, token)
				store.onFindByID = nil
				refuse(t, svc, pair.RefreshToken)
				if _, err := svc.ResolvePrincipal(ctx, pair.AccessToken); !errors.Is(err, ErrInvalidCredentials) {
					t.Fatalf("replaced=%v: expected the access token to be refused, got %v", replaced, err)
				}
			}
		})

		t.Run("simultaneous uses all succeed", func(t *testing.T) {
			svc, _, first, _ := setup(t)
			const tabs = 8
			pairs := make([]TokenPair, tabs)
			errs := make([]error, tabs)
			var wg sync.WaitGroup
			for i := range tabs {
				wg.Go(func() { _, pairs[i], errs[i] = svc.Refresh(ctx, first) })
			}
			wg.Wait()
			if err := errors.Join(errs...); err != nil {
				t.Fatal(err)
			}
			for _, pair := range pairs {
				if refreshID(t, svc, pair.RefreshToken) != refreshID(t, svc, pairs[0].RefreshToken) {
					t.Fatal("simultaneous uses created several live refresh tokens")
				}
			}
		})
	}

	t.Run("memory", func(t *testing.T) { run(t, nil) })
	t.Run("redis", func(t *testing.T) {
		addr := os.Getenv("TEST_REDIS_ADDR")
		if addr == "" {
			t.Skip("TEST_REDIS_ADDR not set")
		}
		rdb := redis.NewClient(&redis.Options{Addr: addr})
		defer rdb.Close()
		run(t, rdb)
	})
}

func refreshID(t *testing.T, svc *Service, token string) string {
	t.Helper()
	claims, err := svc.ParseToken(token, "refresh")
	if err != nil {
		t.Fatal(err)
	}
	return claims.ID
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

func TestRegisterParentConflictsRateLimitAndConsent(t *testing.T) {
	store := &memoryStore{records: map[string]*CredentialRecord{}}
	cfg := config.Load()
	cfg.AppEnv = "development"
	svc := NewService(cfg, store, nil, nil)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})

	postJSON := func(path string, payload any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(payload)
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Missing parental consent -> 400
	rec := postJSON("/api/v1/auth/register", map[string]any{
		"email":                   "newparent@example.com",
		"password":                "strongpass123",
		"displayName":             "Ibu Rina",
		"locale":                  "id",
		"parentalConsentAccepted": false,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 without parental consent, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Valid parent + first child -> 200 with cookies
	rec = postJSON("/api/v1/auth/register", map[string]any{
		"email":                   "newparent@example.com",
		"password":                "strongpass123",
		"displayName":             "Ibu Rina",
		"locale":                  "id",
		"parentalConsentAccepted": true, "privacyNoticeVersion": PrivacyNoticeVersion,
		"firstChild": map[string]any{
			"firstName": "Bima",
			"loginId":   "bima2026",
			"password":  "kidpass12",
			"grade":     3,
		},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on register, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(rec.Result().Cookies()) < 2 {
		t.Fatalf("expected auth cookies on register, got %d", len(rec.Result().Cookies()))
	}
	if strings.Contains(rec.Body.String(), "strongpass123") || strings.Contains(rec.Body.String(), "kidpass12") {
		t.Fatalf("plaintext password leaked in register response")
	}

	// 3. Duplicate email -> 409
	rec = postJSON("/api/v1/auth/register", map[string]any{
		"email":                   "NEWPARENT@example.com",
		"password":                "strongpass123",
		"displayName":             "Another Parent",
		"parentalConsentAccepted": true, "privacyNoticeVersion": PrivacyNoticeVersion,
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on duplicate email, got %d: %s", rec.Code, rec.Body.String())
	}

	// 4. Duplicate child login_id -> 409
	rec = postJSON("/api/v1/auth/register", map[string]any{
		"email":                   "secondparent@example.com",
		"password":                "strongpass123",
		"displayName":             "Pak Andi",
		"parentalConsentAccepted": true, "privacyNoticeVersion": PrivacyNoticeVersion,
		"firstChild": map[string]any{
			"firstName": "Bima Two",
			"loginId":   "BIMA2026",
			"password":  "kidpass12",
			"grade":     4,
		},
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on duplicate child login_id, got %d: %s", rec.Code, rec.Body.String())
	}

	// 5. Newly registered child can log in immediately
	loginRec := postJSON("/api/v1/auth/login", map[string]string{
		"identifier": "bima2026",
		"password":   "kidpass12",
	})
	if loginRec.Code != http.StatusOK {
		t.Fatalf("expected newly registered child to log in, got %d: %s", loginRec.Code, loginRec.Body.String())
	}

	// 6. Rate limiting after maxRegisterAttempts (5) on same email -> 429
	for i := 0; i < 4; i++ {
		_ = postJSON("/api/v1/auth/register", map[string]any{
			"email":                   "newparent@example.com",
			"password":                "strongpass123",
			"displayName":             "Spammer",
			"parentalConsentAccepted": true, "privacyNoticeVersion": PrivacyNoticeVersion,
		})
	}
	rateRec := postJSON("/api/v1/auth/register", map[string]any{
		"email":                   "newparent@example.com",
		"password":                "strongpass123",
		"displayName":             "Spammer",
		"parentalConsentAccepted": true, "privacyNoticeVersion": PrivacyNoticeVersion,
	})
	if rateRec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after register rate limit, got %d: %s", rateRec.Code, rateRec.Body.String())
	}
}

func TestPasswordResetFlowAndRateLimiting(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("oldpass123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &memoryStore{
		records: map[string]*CredentialRecord{
			"parent@example.com": {
				PasswordHash: string(hash),
				Principal: Principal{
					ID: "par-reset-1", Role: RoleParent, DisplayName: "Parent One", PreferredLocale: "en", Timezone: "Asia/Jakarta",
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

	postJSON := func(path string, payload any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(payload)
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Unknown email still returns 200 sent:true without devCode (no account enumeration)
	unknownRec := postJSON("/api/v1/auth/password-reset/request", map[string]string{"email": "nobody@example.com"})
	if unknownRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for unknown email, got %d", unknownRec.Code)
	}
	var unknownResp struct {
		Sent    bool   `json:"sent"`
		DevCode string `json:"devCode"`
	}
	_ = json.Unmarshal(unknownRec.Body.Bytes(), &unknownResp)
	if !unknownResp.Sent || unknownResp.DevCode != "" {
		t.Fatalf("unexpected unknown email reset response: %+v", unknownResp)
	}

	// 2. Registered parent gets devCode in dev mode; capture pre-reset tokens first
	preResetLogin := postJSON("/api/v1/auth/login", map[string]string{"identifier": "parent@example.com", "password": "oldpass123"})
	if preResetLogin.Code != http.StatusOK {
		t.Fatalf("expected pre-reset login to succeed, got %d", preResetLogin.Code)
	}
	var preAccess, preRefresh *http.Cookie
	for _, c := range preResetLogin.Result().Cookies() {
		if c.Name == AccessCookieName {
			preAccess = c
		}
		if c.Name == RefreshCookieName {
			preRefresh = c
		}
	}

	reqRec := postJSON("/api/v1/auth/password-reset/request", map[string]string{"email": "parent@example.com"})
	if reqRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on reset request, got %d: %s", reqRec.Code, reqRec.Body.String())
	}
	var reqResp struct {
		Sent    bool   `json:"sent"`
		DevCode string `json:"devCode"`
	}
	_ = json.Unmarshal(reqRec.Body.Bytes(), &reqResp)
	if !reqResp.Sent || len(reqResp.DevCode) != 6 {
		t.Fatalf("expected 6-digit devCode in dev mode, got %+v", reqResp)
	}

	// 3. Wrong code (guaranteed distinct from DevCode) rejected with 400
	wrongCode := "000000"
	if reqResp.DevCode == wrongCode {
		wrongCode = "111111"
	}
	badRec := postJSON("/api/v1/auth/password-reset/confirm", map[string]string{
		"email":       "parent@example.com",
		"code":        wrongCode,
		"newPassword": "newpassword456",
	})
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for wrong reset code, got %d", badRec.Code)
	}

	// 3b. Too-short password returns 400 without echoing the password value
	shortRec := postJSON("/api/v1/auth/password-reset/confirm", map[string]string{
		"email":       "parent@example.com",
		"code":        reqResp.DevCode,
		"newPassword": "sec1",
	})
	if shortRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for short password, got %d: %s", shortRec.Code, shortRec.Body.String())
	}
	if strings.Contains(shortRec.Body.String(), "sec1") {
		t.Fatalf("short password leaked in validation error response: %s", shortRec.Body.String())
	}

	// 3c. Transient DB write failure preserves the valid reset code for retry
	store.updatePasswordErr = errors.New("db write timeout")
	failRec := postJSON("/api/v1/auth/password-reset/confirm", map[string]string{
		"email":       "parent@example.com",
		"code":        reqResp.DevCode,
		"newPassword": "newpassword456",
	})
	if failRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on transient DB failure, got %d: %s", failRec.Code, failRec.Body.String())
	}
	store.updatePasswordErr = nil

	// 4. Valid code succeeds on retry after DB recovers and does not echo password
	okRec := postJSON("/api/v1/auth/password-reset/confirm", map[string]string{
		"email":       "parent@example.com",
		"code":        reqResp.DevCode,
		"newPassword": "newpassword456",
	})
	if okRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid reset confirm, got %d: %s", okRec.Code, okRec.Body.String())
	}
	if strings.Contains(okRec.Body.String(), "newpassword456") {
		t.Fatalf("new password leaked in confirm response")
	}

	// 4b. Pre-reset access and refresh tokens are immediately invalidated
	meReq := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	meReq.AddCookie(preAccess)
	meRec := httptest.NewRecorder()
	app.Router.ServeHTTP(meRec, meReq)
	if meRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected pre-reset access token to be revoked, got %d", meRec.Code)
	}
	refReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refReq.AddCookie(preRefresh)
	refRec := httptest.NewRecorder()
	app.Router.ServeHTTP(refRec, refReq)
	if refRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected pre-reset refresh token to be revoked, got %d", refRec.Code)
	}

	// 5. Replay of consumed code fails with 400
	replayRec := postJSON("/api/v1/auth/password-reset/confirm", map[string]string{
		"email":       "parent@example.com",
		"code":        reqResp.DevCode,
		"newPassword": "anotherpassword789",
	})
	if replayRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on reset code replay, got %d", replayRec.Code)
	}

	// 6. Old password fails, new password succeeds and new session works
	oldLogin := postJSON("/api/v1/auth/login", map[string]string{"identifier": "parent@example.com", "password": "oldpass123"})
	if oldLogin.Code != http.StatusUnauthorized {
		t.Fatalf("expected old password to be rejected, got %d", oldLogin.Code)
	}
	newLogin := postJSON("/api/v1/auth/login", map[string]string{"identifier": "parent@example.com", "password": "newpassword456"})
	if newLogin.Code != http.StatusOK {
		t.Fatalf("expected new password to succeed, got %d: %s", newLogin.Code, newLogin.Body.String())
	}
	for _, c := range newLogin.Result().Cookies() {
		if c.Name == AccessCookieName {
			meReq2 := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
			meReq2.AddCookie(c)
			meRec2 := httptest.NewRecorder()
			app.Router.ServeHTTP(meRec2, meReq2)
			if meRec2.Code != http.StatusOK {
				t.Fatalf("expected post-reset access token to work, got %d", meRec2.Code)
			}
		}
	}
}

func TestParentSessionLockAndReauthentication(t *testing.T) {
	parentHash, _ := bcrypt.GenerateFromPassword([]byte("parentpw123"), bcrypt.MinCost)
	studentHash, _ := bcrypt.GenerateFromPassword([]byte("kidpw123"), bcrypt.MinCost)
	store := &memoryStore{
		records: map[string]*CredentialRecord{
			"parent@example.com": {
				Principal:    Principal{ID: "par-lock", Role: RoleParent, DisplayName: "Parent", PreferredLocale: "en", Timezone: "Asia/Jakarta"},
				PasswordHash: string(parentHash),
			},
			"kid1": {
				Principal:    Principal{ID: "stu-lock", Role: RoleStudent, DisplayName: "Kid", Grade: 3, PreferredLocale: "en", Timezone: "Asia/Jakarta"},
				PasswordHash: string(studentHash),
			},
		},
	}

	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	cfg.AllowedOrigins = []string{"http://localhost:5173"}
	svc := NewService(cfg, store, nil, nil)
	now := time.Now().UTC().Truncate(time.Second)
	svc.nowClock = func() time.Time { return now }

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})

	doJSON := func(method, path string, payload any, cookies ...*http.Cookie) *httptest.ResponseRecorder {
		var body *bytes.Reader
		if payload != nil {
			b, _ := json.Marshal(payload)
			body = bytes.NewReader(b)
		} else {
			body = bytes.NewReader(nil)
		}
		req := httptest.NewRequest(method, path, body)
		req.Header.Set("Content-Type", "application/json")
		for _, c := range cookies {
			req.AddCookie(c)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Parent login stamps a 15-minute reauth window.
	pLogin := doJSON(http.MethodPost, "/api/v1/auth/login", map[string]string{"identifier": "parent@example.com", "password": "parentpw123"})
	if pLogin.Code != http.StatusOK {
		t.Fatalf("parent login failed: %d %s", pLogin.Code, pLogin.Body.String())
	}
	var pAccess, pRefresh *http.Cookie
	for _, c := range pLogin.Result().Cookies() {
		if c.Name == AccessCookieName {
			pAccess = c
		}
		if c.Name == RefreshCookieName {
			pRefresh = c
		}
	}
	var loginBody struct {
		User Principal `json:"user"`
	}
	_ = json.Unmarshal(pLogin.Body.Bytes(), &loginBody)
	if loginBody.User.ReauthExpiresAt == nil || loginBody.User.SessionLocked {
		t.Fatalf("expected unlocked parent with reauthExpiresAt on login, got %+v", loginBody.User)
	}

	// 2. Student cannot call /lock or /reauthenticate (403).
	sLogin := doJSON(http.MethodPost, "/api/v1/auth/login", map[string]string{"identifier": "kid1", "password": "kidpw123"})
	var sAccess *http.Cookie
	for _, c := range sLogin.Result().Cookies() {
		if c.Name == AccessCookieName {
			sAccess = c
		}
	}
	if rec := doJSON(http.MethodPost, "/api/v1/auth/lock", nil, sAccess); rec.Code != http.StatusForbidden {
		t.Fatalf("student /lock expected 403, got %d", rec.Code)
	}
	if rec := doJSON(http.MethodPost, "/api/v1/auth/reauthenticate", map[string]string{"password": "kidpw123"}, sAccess); rec.Code != http.StatusForbidden {
		t.Fatalf("student /reauthenticate expected 403, got %d", rec.Code)
	}

	// 3. Parent locks session; /me reports sessionLocked=true and /refresh preserves lock.
	// Issue an active OTP while unlocked first so we can verify locked OTP calls leave state intact.
	otpInit := doJSON(http.MethodPost, "/api/v1/auth/otp/request", nil, pAccess)
	if otpInit.Code != http.StatusOK {
		t.Fatalf("initial otp request expected 200, got %d %s", otpInit.Code, otpInit.Body.String())
	}
	var otpInitBody struct {
		DevCode string `json:"devCode"`
	}
	_ = json.Unmarshal(otpInit.Body.Bytes(), &otpInitBody)
	if otpInitBody.DevCode == "" {
		t.Fatalf("expected devCode from initial otp request")
	}

	if rec := doJSON(http.MethodPost, "/api/v1/auth/lock", nil, pAccess); rec.Code != http.StatusOK {
		t.Fatalf("parent /lock failed: %d %s", rec.Code, rec.Body.String())
	}
	// Locked parent cannot request or verify OTPs, nor mutate existing OTP code/attempts.
	if rec := doJSON(http.MethodPost, "/api/v1/auth/otp/request", nil, pAccess); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent otp/request expected 403, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(http.MethodPost, "/api/v1/auth/otp/verify", map[string]string{"code": "000000"}, pAccess); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent otp/verify expected 403, got %d %s", rec.Code, rec.Body.String())
	}
	svc.mu.Lock()
	otpEntry := svc.memOTPs["par-lock"]
	gotCode, gotAttempts := otpEntry.code, otpEntry.attempts
	svc.mu.Unlock()
	if gotCode != otpInitBody.DevCode || gotAttempts != 0 {
		t.Fatalf("locked otp calls mutated state: code=%q (want %q), attempts=%d", gotCode, otpInitBody.DevCode, gotAttempts)
	}
	meLocked := doJSON(http.MethodGet, "/api/v1/auth/me", nil, pAccess)
	var meBody struct {
		User Principal `json:"user"`
	}
	_ = json.Unmarshal(meLocked.Body.Bytes(), &meBody)
	if !meBody.User.SessionLocked || meBody.User.ReauthExpiresAt != nil {
		t.Fatalf("expected locked parent without reauthExpiresAt, got %+v", meBody.User)
	}
	refLocked := doJSON(http.MethodPost, "/api/v1/auth/refresh", nil, pRefresh)
	if refLocked.Code != http.StatusOK {
		t.Fatalf("refresh while locked failed: %d %s", refLocked.Code, refLocked.Body.String())
	}
	var refBody struct {
		User Principal `json:"user"`
	}
	_ = json.Unmarshal(refLocked.Body.Bytes(), &refBody)
	if !refBody.User.SessionLocked || refBody.User.ReauthExpiresAt != nil {
		t.Fatalf("refresh MUST preserve locked state, got %+v", refBody.User)
	}
	for _, c := range refLocked.Result().Cookies() {
		if c.Name == AccessCookieName {
			pAccess = c
		}
		if c.Name == RefreshCookieName {
			pRefresh = c
		}
	}

	// 4. Wrong password returns 401 and rate limits after 10 attempts (429).
	for i := 0; i < maxLoginAttempts; i++ {
		bad := doJSON(http.MethodPost, "/api/v1/auth/reauthenticate", map[string]string{"password": "wrong"}, pAccess)
		if bad.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d expected 401, got %d", i+1, bad.Code)
		}
	}
	limited := doJSON(http.MethodPost, "/api/v1/auth/reauthenticate", map[string]string{"password": "parentpw123"}, pAccess)
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on rate-limited reauth, got %d", limited.Code)
	}

	// 5. After rate-limit window expires, valid password unlocks and stamps fresh reauth window.
	now = now.Add(loginWindow + time.Second)
	ok := doJSON(http.MethodPost, "/api/v1/auth/reauthenticate", map[string]string{"password": "parentpw123"}, pAccess)
	if ok.Code != http.StatusOK {
		t.Fatalf("expected reauth unlock 200, got %d %s", ok.Code, ok.Body.String())
	}
	p, err := svc.ResolvePrincipal(context.Background(), pAccess.Value)
	if err != nil || p.SessionLocked || p.ReauthExpiresAt == nil {
		t.Fatalf("expected unlocked parent after reauth: p=%+v err=%v", p, err)
	}
	if err := svc.RequireParentReauth(context.Background(), *p); err != nil {
		t.Fatalf("expected RequireParentReauth nil, got %v", err)
	}
	// Re-issuing and verifying OTP succeeds again once unlocked (the earlier OTP expired during the rate-limit window advance).
	otpAfter := doJSON(http.MethodPost, "/api/v1/auth/otp/request", nil, pAccess)
	if otpAfter.Code != http.StatusOK {
		t.Fatalf("otp/request after reauth expected 200, got %d %s", otpAfter.Code, otpAfter.Body.String())
	}
	var otpAfterBody struct {
		DevCode string `json:"devCode"`
	}
	_ = json.Unmarshal(otpAfter.Body.Bytes(), &otpAfterBody)
	if otpAfterBody.DevCode == "" {
		t.Fatalf("expected devCode from otp/request after reauth")
	}
	if rec := doJSON(http.MethodPost, "/api/v1/auth/otp/verify", map[string]string{"code": otpAfterBody.DevCode}, pAccess); rec.Code != http.StatusOK {
		t.Fatalf("otp/verify after reauth expected 200, got %d %s", rec.Code, rec.Body.String())
	}

	// 6. Advancing past ParentReauthTTL (16m) requires reauthentication without unlocking via refresh.
	now = now.Add(ParentReauthTTL + time.Minute)
	pExpired, err := svc.ResolvePrincipal(context.Background(), pAccess.Value)
	if err != nil {
		t.Fatalf("ResolvePrincipal after reauth expiry failed: %v", err)
	}
	if err := svc.RequireParentReauth(context.Background(), *pExpired); !errors.Is(err, ErrParentReauthRequired) {
		t.Fatalf("expected ErrParentReauthRequired after 16m, got %v", err)
	}

	// 7. Refreshing a locked parent session extends its lock TTL so the session cannot outlive the lock.
	if err := svc.LockParentSession(context.Background(), *pExpired); err != nil {
		t.Fatalf("re-lock failed: %v", err)
	}
	key := parentSessionKey(pExpired.ID, pExpired.SessionID)
	svc.mu.Lock()
	initialLockExp := svc.memLockedSIDs[key]
	svc.mu.Unlock()
	now = now.Add(time.Hour)
	if _, _, err := svc.Refresh(context.Background(), pRefresh.Value); err != nil {
		t.Fatalf("refresh while re-locked failed: %v", err)
	}
	svc.mu.Lock()
	renewedLockExp := svc.memLockedSIDs[key]
	svc.mu.Unlock()
	if !renewedLockExp.After(initialLockExp) {
		t.Fatalf("expected lock TTL renewal on refresh: initial=%v renewed=%v", initialLockExp, renewedLockExp)
	}

	// 8. attachParentSessionState MUST fail closed (SessionLocked=true) on backing-store errors.
	badRdb := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", DialTimeout: 50 * time.Millisecond, ReadTimeout: 50 * time.Millisecond, MaxRetries: 0})
	defer badRdb.Close()
	failSvc := NewService(cfg, store, badRdb, nil)
	principal := Principal{ID: "par-lock", Role: RoleParent}
	failSvc.attachParentSessionState(context.Background(), &principal, "sid-redis-down")
	if !principal.SessionLocked || principal.ReauthExpiresAt != nil {
		t.Fatalf("expected fail-closed locked state on Redis error, got %+v", principal)
	}

	// 9. Successful RevokeSession clears in-memory lock keys; failed Redis RevokeSession returns an error.
	if err := svc.LockParentSession(context.Background(), *pExpired); err != nil {
		t.Fatalf("re-lock before revoke failed: %v", err)
	}
	if err := svc.RevokeSession(context.Background(), pRefresh.Value, pAccess.Value, ""); err != nil {
		t.Fatalf("expected RevokeSession nil error in-memory, got %v", err)
	}
	svc.mu.Lock()
	_, stillLocked := svc.memLockedSIDs[key]
	_, stillReauth := svc.memReauthUntil[key]
	svc.mu.Unlock()
	if stillLocked || stillReauth {
		t.Fatalf("expected successful RevokeSession to clear lock/reauth keys")
	}
	if err := failSvc.RevokeSession(context.Background(), pRefresh.Value, pAccess.Value, ""); err == nil {
		t.Fatalf("expected RevokeSession to return error when Redis is unreachable")
	}
}

// lockStoreDownHook answers Redis commands in-process, failing only parent lock lookups.
type lockStoreDownHook struct{ rotated bool }

func (h *lockStoreDownHook) DialHook(next redis.DialHook) redis.DialHook { return next }
func (h *lockStoreDownHook) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return next
}
func (h *lockStoreDownHook) ProcessHook(redis.ProcessHook) redis.ProcessHook {
	return func(_ context.Context, cmd redis.Cmder) error {
		switch c := cmd.(type) {
		case *redis.IntCmd: // EXISTS
			key := fmt.Sprint(c.Args()[1])
			if strings.HasPrefix(key, "auth:locked:") {
				err := errors.New("redis blip")
				c.SetErr(err)
				return err
			}
			if strings.HasPrefix(key, "auth:rt:") {
				c.SetVal(1)
			}
		case *redis.StringCmd: // GET
			c.SetErr(redis.Nil)
			return redis.Nil
		case *redis.Cmd: // rotation script
			h.rotated = true
			c.SetVal(int64(1))
		}
		return nil
	}
}

func TestRefreshKeepsTokenWhenParentLockRenewalFails(t *testing.T) {
	parent := Principal{ID: "par-blip", Role: RoleParent}
	store := &memoryStore{records: map[string]*CredentialRecord{"p@example.com": {Principal: parent}}}
	hook := &lockStoreDownHook{}
	rdb := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1"})
	defer rdb.Close()
	rdb.AddHook(hook)
	svc := NewService(config.Load(), store, rdb, nil)

	pair, _, _, err := svc.mintTokenPairWithSession(parent, "sid-blip")
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = svc.Refresh(context.Background(), pair.RefreshToken)
	if err == nil || !strings.Contains(err.Error(), "redis blip") {
		t.Fatalf("expected lock store error, got %v", err)
	}
	if hook.rotated {
		t.Fatal("refresh token was consumed although lock renewal failed")
	}
}

// lockDuringLookupStore runs onLookup while a reauthentication is reading the password hash.
type lockDuringLookupStore struct {
	*memoryStore
	onLookup func()
}

func (s *lockDuringLookupStore) FindPasswordHashByID(ctx context.Context, id string, role Role) (string, error) {
	if s.onLookup != nil {
		s.onLookup()
	}
	return s.memoryStore.FindPasswordHashByID(ctx, id, role)
}

func TestReauthenticateDoesNotClearNewerLock(t *testing.T) {
	ctx := context.Background()
	hash, _ := bcrypt.GenerateFromPassword([]byte("parentpw123"), bcrypt.MinCost)

	run := func(t *testing.T, rdb *redis.Client) {
		sid, err := randomHexID(8)
		if err != nil {
			t.Fatal(err)
		}
		p := Principal{ID: "par-race-" + sid, Role: RoleParent, SessionID: sid}
		store := &lockDuringLookupStore{memoryStore: &memoryStore{records: map[string]*CredentialRecord{
			"race@example.com": {Principal: p, PasswordHash: string(hash)},
		}}}
		svc := NewService(config.Load(), store, rdb, nil)
		lock := func() {
			if err := svc.LockParentSession(ctx, p); err != nil {
				t.Fatal(err)
			}
		}

		for _, startLocked := range []bool{false, true} {
			if startLocked {
				lock()
			}
			store.onLookup = lock
			if _, err := svc.ReauthenticateParent(ctx, p, "parentpw123"); !errors.Is(err, ErrSessionLocked) {
				t.Fatalf("startLocked=%v: expected ErrSessionLocked, got %v", startLocked, err)
			}
			if err := svc.RequireParentReauth(ctx, p); !errors.Is(err, ErrSessionLocked) {
				t.Fatalf("startLocked=%v: newer lock was cleared: %v", startLocked, err)
			}
			// A refresh renews the lock without replacing it, so the next password still unlocks.
			store.onLookup = func() {
				if err := svc.renewParentLockIfLocked(ctx, p.ID, sid); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := svc.ReauthenticateParent(ctx, p, "parentpw123"); err != nil {
				t.Fatalf("startLocked=%v: later password should unlock: %v", startLocked, err)
			}
			if err := svc.RequireParentReauth(ctx, p); err != nil {
				t.Fatalf("startLocked=%v: expected unlocked session: %v", startLocked, err)
			}
		}
	}

	t.Run("memory", func(t *testing.T) { run(t, nil) })
	t.Run("redis", func(t *testing.T) {
		addr := os.Getenv("TEST_REDIS_ADDR")
		if addr == "" {
			t.Skip("TEST_REDIS_ADDR not set")
		}
		rdb := redis.NewClient(&redis.Options{Addr: addr})
		defer rdb.Close()
		run(t, rdb)
	})
}
