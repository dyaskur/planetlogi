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
	if err := svc.AcceptPrivacyNotice(ctx, rec.Principal, "old", "id"); !errors.Is(err, ErrPrivacyNoticeOutdated) {
		t.Fatalf("expected the old version to be refused, got %v", err)
	}
	locked := rec.Principal
	locked.SessionLocked = true
	if err := svc.AcceptPrivacyNotice(ctx, locked, PrivacyNoticeVersion, "id"); !errors.Is(err, ErrSessionLocked) {
		t.Fatalf("expected a locked session to be refused, got %v", err)
	}
	if err := svc.AcceptPrivacyNotice(ctx, Principal{ID: res.Parent.ID, Role: RoleTeacher}, PrivacyNoticeVersion, "id"); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected a teacher to be refused, got %v", err)
	}
	for range 2 { // the second click comes from a page that already knows
		p, err := store.FindByIDAndRole(ctx, res.Parent.ID, RoleParent)
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.AcceptPrivacyNotice(ctx, *p, PrivacyNoticeVersion, "id"); err != nil {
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
