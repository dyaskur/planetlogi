package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

// The page shows the notice and the API decides which version counts, so both must agree.
func TestPrivacyNoticeVersionMatchesTheWebApp(t *testing.T) {
	raw, err := os.ReadFile("../../../../web/src/config/privacyNotice.ts")
	if err != nil {
		t.Fatal(err)
	}
	if want := `PRIVACY_NOTICE_VERSION = "` + PrivacyNoticeVersion + `"`; !strings.Contains(string(raw), want) {
		t.Fatalf("apps/web/src/config/privacyNotice.ts must contain %s", want)
	}
}

func TestRegisterRefusesAnUnknownNoticeVersion(t *testing.T) {
	store := &memoryStore{records: map[string]*CredentialRecord{}}
	cfg := config.Load()
	svc := NewService(cfg, store, nil, nil)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes},
	})
	for _, version := range []string{"", "2020-01-01"} {
		payload := map[string]any{
			"email": "notice@example.com", "password": "strongpass123", "displayName": "Ibu Rina",
			"parentalConsentAccepted": true,
		}
		if version != "" {
			payload["privacyNoticeVersion"] = version
		}
		raw, _ := json.Marshal(payload)
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != http.StatusPreconditionFailed {
			t.Fatalf("version %q: expected 412, got %d: %s", version, rec.Code, rec.Body.String())
		}
	}
	if len(store.records) != 0 {
		t.Fatal("a refused registration must not create an account")
	}
}

func consentTestStore(t *testing.T) (*PGStore, *pgxpool.Pool) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return NewPGStore(pool), pool
}

func consentTestParams(tag string, withChild bool) RegisterParentStoreParams {
	p := RegisterParentStoreParams{
		Email: tag + "@example.com", PasswordHash: "x", DisplayName: "Ibu Rina", PreferredLocale: "id", Timezone: "Asia/Jakarta",
	}
	if withChild {
		p.FirstChild = &CreateChildStoreParams{
			FirstName: "Bima", MaskedDisplayName: "Bima R.", LoginID: "c-" + tag[:20], PasswordHash: "x", Grade: 2,
			PreferredLocale: "id", Timezone: "Asia/Jakarta", NextPromotionDate: nextAcademicPromotionDate(time.Now()),
		}
	}
	return p
}

func removeAccount(t *testing.T, pool *pgxpool.Pool, email string) {
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM user_accounts WHERE email = $1`, email)
	})
}

func TestRegistrationStoresOneConsentWithTheAccountPG(t *testing.T) {
	store, pool := consentTestStore(t)
	ctx := context.Background()
	params := consentTestParams("t"+strings.ReplaceAll(uuid.NewString(), "-", ""), true)
	removeAccount(t, pool, params.Email)
	res, err := store.RegisterParent(ctx, params)
	if err != nil {
		t.Fatal(err)
	}
	var rows int
	var version, locale, child string
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) OVER (), notice_version, locale, student_id::text
		FROM parental_consents WHERE parent_account_id = $1::uuid
	`, res.Parent.ID).Scan(&rows, &version, &locale, &child); err != nil {
		t.Fatal(err)
	}
	if rows != 1 || version != PrivacyNoticeVersion || locale != "id" || child != res.Child.ID {
		t.Fatalf("unexpected consent: rows=%d version=%s locale=%s child=%s", rows, version, locale, child)
	}
	p, err := store.FindByIDAndRole(ctx, res.Parent.ID, RoleParent)
	if err != nil || p.PrivacyConsentRequired {
		t.Fatalf("a new parent has just agreed and must not be asked again: %+v %v", p, err)
	}

	// The login ID is taken, so the second registration fails after its account row was written.
	failed := consentTestParams("f"+strings.ReplaceAll(uuid.NewString(), "-", ""), true)
	failed.FirstChild.LoginID = params.FirstChild.LoginID
	removeAccount(t, pool, failed.Email)
	if _, err := store.RegisterParent(ctx, failed); !errors.Is(err, ErrLoginIDAlreadyExists) {
		t.Fatalf("expected a login id conflict, got %v", err)
	}
	var left int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM user_accounts u LEFT JOIN parental_consents c ON c.parent_account_id = u.id WHERE u.email = $1
	`, failed.Email).Scan(&left); err != nil || left != 0 {
		t.Fatalf("a failed registration must leave nothing behind: %d %v", left, err)
	}
}

func TestExistingParentIsAskedOncePG(t *testing.T) {
	store, pool := consentTestStore(t)
	ctx := context.Background()
	params := consentTestParams("o"+strings.ReplaceAll(uuid.NewString(), "-", ""), false)
	removeAccount(t, pool, params.Email)
	res, err := store.RegisterParent(ctx, params)
	if err != nil {
		t.Fatal(err)
	}
	// An account that agreed to an earlier notice.
	if _, err := pool.Exec(ctx, `UPDATE parental_consents SET notice_version = 'old' WHERE parent_account_id = $1::uuid`, res.Parent.ID); err != nil {
		t.Fatal(err)
	}
	rec, err := store.FindByIdentifier(ctx, params.Email)
	if err != nil || !rec.Principal.PrivacyConsentRequired {
		t.Fatalf("signing in must ask for consent to the new notice: %+v %v", rec, err)
	}

	svc := NewService(config.Load(), store, nil, nil)
	if err := svc.AcceptPrivacyNotice(ctx, rec.Principal, res.Parent.ID, "old", "id"); !errors.Is(err, ErrPrivacyNoticeOutdated) {
		t.Fatalf("expected the old version to be refused, got %v", err)
	}
	locked := rec.Principal
	locked.SessionLocked = true
	if err := svc.AcceptPrivacyNotice(ctx, locked, res.Parent.ID, PrivacyNoticeVersion, "id"); !errors.Is(err, ErrSessionLocked) {
		t.Fatalf("expected a locked session to be refused, got %v", err)
	}
	if err := svc.AcceptPrivacyNotice(ctx, Principal{ID: res.Parent.ID, Role: RoleTeacher}, res.Parent.ID, PrivacyNoticeVersion, "id"); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected a teacher to be refused, got %v", err)
	}
	for range 2 { // the second click comes from a page that already knows
		p, err := store.FindByIDAndRole(ctx, res.Parent.ID, RoleParent)
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.AcceptPrivacyNotice(ctx, *p, res.Parent.ID, PrivacyNoticeVersion, "id"); err != nil {
			t.Fatal(err)
		}
	}
	var rows int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM parental_consents WHERE parent_account_id = $1::uuid`, res.Parent.ID).Scan(&rows); err != nil || rows != 2 {
		t.Fatalf("expected the old and one new consent, got %d %v", rows, err)
	}
}

func TestLiveFeedShowsEachPilotOnceAndOnlyTheLastDayPG(t *testing.T) {
	store, pool := consentTestStore(t)
	ctx := context.Background()
	add := func(sp int, source, age string) string {
		params := consentTestParams("l"+strings.ReplaceAll(uuid.NewString(), "-", ""), true)
		removeAccount(t, pool, params.Email)
		res, err := store.RegisterParent(ctx, params)
		if err != nil {
			t.Fatal(err)
		}
		for i := range sp {
			if _, err := pool.Exec(ctx, `
				INSERT INTO currency_transactions (student_id, currency, delta, balance_after, source_type, source_id, idempotency_key, created_at)
				VALUES ($1::uuid, 'SP', $2, 9, $3, 't', $4, NOW() - $5::interval)
			`, res.Child.ID, i+1, source, uuid.NewString(), age); err != nil {
				t.Fatal(err)
			}
		}
		var masked string
		name := "P" + uuid.NewString()[:8]
		if err := pool.QueryRow(ctx, `UPDATE student_profiles SET masked_display_name = $2 WHERE id = $1::uuid RETURNING masked_display_name`, res.Child.ID, name).Scan(&masked); err != nil {
			t.Fatal(err)
		}
		return masked
	}
	busy, old := add(3, "STAR_DUEL_WIN", "1 second"), add(1, "DAILY_ORBIT", "25 hours")
	items, err := store.RecentStarPointsFeed(ctx, 25)
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, item := range items {
		if item.MaskedName == old {
			t.Fatal("points older than a day must not be listed")
		}
		if item.MaskedName == busy {
			seen++
			if item.Source != "STAR_DUELS" {
				t.Fatalf("unexpected source code %q", item.Source)
			}
		}
	}
	if seen != 1 {
		t.Fatalf("expected one line for the pilot, got %d", seen)
	}
}

// Every request below starts from a parent who still has to agree.
func TestConsentEndpointPG(t *testing.T) {
	store, pool := consentTestStore(t)
	ctx := context.Background()
	cfg := config.Load()
	svc := NewService(cfg, store, nil, nil)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{NewHandler(svc, cfg).RegisterRoutes}})
	newParent := func() Principal {
		params := consentTestParams("e"+strings.ReplaceAll(uuid.NewString(), "-", ""), false)
		removeAccount(t, pool, params.Email)
		res, err := store.RegisterParent(ctx, params)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM parental_consents WHERE parent_account_id = $1::uuid`, res.Parent.ID); err != nil {
			t.Fatal(err)
		}
		return res.Parent
	}
	token := func(p Principal) string {
		pair, err := svc.issueTokens(ctx, p)
		if err != nil {
			t.Fatal(err)
		}
		return pair.AccessToken
	}
	post := func(tok, parentID, version string) int {
		body := map[string]any{"parentId": parentID, "locale": "id"}
		if version != "" {
			body["privacyNoticeVersion"] = version
		}
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/privacy-consent", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		if tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec.Code
	}
	rows := func(p Principal) (n int) {
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM parental_consents WHERE parent_account_id = $1::uuid`, p.ID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	a, b := newParent(), newParent()
	tokA, tokB := token(a), token(b)
	if got := post("", a.ID, PrivacyNoticeVersion); got != http.StatusUnauthorized {
		t.Fatalf("guest: %d", got)
	}
	for _, version := range []string{"", "2020-01-01"} {
		if got := post(tokA, a.ID, version); got != http.StatusPreconditionFailed {
			t.Fatalf("version %q: %d, want 412", version, got)
		}
	}
	// A's form is still open when another tab signs in as B.
	if got := post(tokB, a.ID, PrivacyNoticeVersion); got != http.StatusConflict {
		t.Fatalf("form of another parent: %d, want 409", got)
	}
	if rows(a) != 0 || rows(b) != 0 {
		t.Fatal("a refused request must not store consent")
	}

	teacher := newParent()
	if _, err := pool.Exec(ctx, `UPDATE user_accounts SET role = 'TEACHER' WHERE id = $1::uuid`, teacher.ID); err != nil {
		t.Fatal(err)
	}
	teacher.Role = RoleTeacher
	if got := post(token(teacher), teacher.ID, PrivacyNoticeVersion); got != http.StatusForbidden {
		t.Fatalf("teacher: %d, want 403", got)
	}

	if got := post(tokA, a.ID, PrivacyNoticeVersion); got != http.StatusOK || rows(a) != 1 {
		t.Fatalf("current version: %d with %d rows, want 200 and one row", got, rows(a))
	}

	resolved, err := svc.ResolvePrincipal(ctx, tokB)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.LockParentSession(ctx, *resolved); err != nil {
		t.Fatal(err)
	}
	if got := post(tokB, b.ID, PrivacyNoticeVersion); got != http.StatusForbidden || rows(b) != 0 {
		t.Fatalf("locked session: %d, want 403", got)
	}
}

func TestSimultaneousConsentIsStoredOncePG(t *testing.T) {
	store, pool := consentTestStore(t)
	ctx := context.Background()
	params := consentTestParams("s"+strings.ReplaceAll(uuid.NewString(), "-", ""), true)
	removeAccount(t, pool, params.Email)
	res, err := store.RegisterParent(ctx, params)
	if err != nil {
		t.Fatal(err)
	}
	stale := Principal{ID: res.Parent.ID, Role: RoleParent, PrivacyConsentRequired: true}
	svc := NewService(config.Load(), store, nil, nil)
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := svc.AcceptPrivacyNotice(ctx, stale, stale.ID, PrivacyNoticeVersion, "id"); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	// Deleting the child must keep its consent next to the one for the account.
	if _, err := pool.Exec(ctx, `DELETE FROM student_profiles WHERE id = $1::uuid`, res.Child.ID); err != nil {
		t.Fatal(err)
	}
	var account, child int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FILTER (WHERE scope = 'ACCOUNT'), COUNT(*) FILTER (WHERE scope = 'CHILD' AND student_id IS NULL)
		FROM parental_consents WHERE parent_account_id = $1::uuid`, res.Parent.ID).Scan(&account, &child); err != nil {
		t.Fatal(err)
	}
	if account != 1 || child != 1 {
		t.Fatalf("account rows = %d, child rows = %d, want one each", account, child)
	}
}
