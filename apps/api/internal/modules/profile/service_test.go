package profile

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/reports"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestProfileSettingsOTPGateAndScreenTimeCap(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	authSvc := auth.NewService(cfg, nil, nil, nil)
	trn := training.NewService(nil)
	rep := reports.NewHandler(trn, nil)
	str := streak.NewService()
	svc := NewService(rep, str, authSvc, false)

	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Budi"}

	// Enabling OTP without a verified code is refused, so a parent who cannot receive codes
	// can never lock themselves out of their settings.
	enable := true
	overCap := 60
	if _, err := svc.UpdateSettings(context.Background(), parent, UpdateSettingsInput{OTPEnabled: &enable}); err != ErrOTPRequired {
		t.Fatalf("enabling OTP without a code: expected ErrOTPRequired, got %v", err)
	}

	// Enable OTP with a verified code and test Brain Galaxy cap clamped to max 25 min
	enrollCode, err := authSvc.RequestParentOTP(context.Background(), parent)
	if err != nil {
		t.Fatal(err)
	}
	updated, err := svc.UpdateSettings(context.Background(), parent, UpdateSettingsInput{
		OTPEnabled:             &enable,
		OTPCode:                enrollCode,
		Language:               "id",
		BrainGalaxyDailyCapMin: &overCap,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !updated.Settings.OTPEnabled || updated.Settings.Language != "id" || updated.Settings.BrainGalaxyDailyCapMin != 25 {
		t.Fatalf("unexpected settings after update: %+v", updated.Settings)
	}

	// Subsequent update WITHOUT OTP MUST fail with ErrOTPRequired
	if _, err := svc.UpdateSettings(context.Background(), parent, UpdateSettingsInput{Language: "en"}); err != ErrOTPRequired {
		t.Fatalf("expected ErrOTPRequired, got %v", err)
	}

	// Request real Parent OTP and submit it -> update succeeds
	code, err := authSvc.RequestParentOTP(context.Background(), parent)
	if err != nil {
		t.Fatal(err)
	}
	afterOTP, err := svc.UpdateSettings(context.Background(), parent, UpdateSettingsInput{
		OTPCode:  code,
		Language: "en",
	})
	if err != nil || afterOTP.Settings.Language != "en" {
		t.Fatalf("expected OTP-verified update to succeed: err=%v lang=%s", err, afterOTP.Settings.Language)
	}
}

func TestUpdateSettingsPreservesIndependentPatches(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent}
	ctx := context.Background()

	if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{Language: "id"}); err != nil {
		t.Fatal(err)
	}
	capMin := 10
	if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{BrainGalaxyDailyCapMin: &capMin}); err != nil {
		t.Fatal(err)
	}
	bundle, err := svc.GetBundle(ctx, parent, "")
	if err != nil {
		t.Fatal(err)
	}
	if bundle.Settings.Language != "id" || bundle.Settings.BrainGalaxyDailyCapMin != 10 {
		t.Fatalf("concurrent patches overwrote each other: %+v", bundle.Settings)
	}
}

func TestUpdateSettingsRejectsStudentRole(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	student := auth.Principal{ID: "stu-1", Role: auth.RoleStudent}
	if _, err := svc.UpdateSettings(context.Background(), student, UpdateSettingsInput{Language: "id"}); err != ErrParentOnly {
		t.Fatalf("expected ErrParentOnly, got %v", err)
	}
}

func TestUpdateSettingsOverlappingPatches(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent}
	ctx := context.Background()
	capMin := 10

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{Language: "id"}); err != nil {
			t.Errorf("language patch: %v", err)
		}
	}()
	go func() {
		defer wg.Done()
		if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{BrainGalaxyDailyCapMin: &capMin}); err != nil {
			t.Errorf("cap patch: %v", err)
		}
	}()
	wg.Wait()

	bundle, err := svc.GetBundle(ctx, parent, "")
	if err != nil {
		t.Fatal(err)
	}
	if bundle.Settings.Language != "id" || bundle.Settings.BrainGalaxyDailyCapMin != 10 {
		t.Fatalf("overlapping patches overwrote each other: %+v", bundle.Settings)
	}
}

func TestListChildrenDemoFallbackIsRestricted(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	children, err := svc.ListChildren(context.Background(), auth.Principal{ID: "demo-parent", Role: auth.RoleParent})
	if err != nil || len(children) != 1 || children[0].StudentID != "demo-pilot1" {
		t.Fatalf("demo parent children: %+v err=%v", children, err)
	}
	if _, err := svc.ListChildren(context.Background(), auth.Principal{ID: "other-parent", Role: auth.RoleParent}); !errors.Is(err, ErrNoLinkedChild) {
		t.Fatalf("unrelated parent should have no children, got %v", err)
	}
}

func TestParentOverviewFallbackUsesZeroStreakDefaults(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent, Timezone: "Asia/Jakarta"}
	ov, err := svc.GetParentOverview(context.Background(), parent, "en", "")
	if err != nil {
		t.Fatal(err)
	}
	if ov.StreakDays != 0 || ov.CryoShields != streak.StartingCryoShields {
		t.Fatalf("parent overview fallback = streak %d shields %d, want 0 and %d", ov.StreakDays, ov.CryoShields, streak.StartingCryoShields)
	}
}

func TestCreateChildAndResetChildPassword(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := NewService(nil, nil, authSvc, false)
	ctx := context.Background()

	parent := auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Budi Santoso", PreferredLocale: "id"}
	otherParent := auth.Principal{ID: "other-parent", Role: auth.RoleParent, DisplayName: "Other"}
	student := auth.Principal{ID: "demo-pilot1", Role: auth.RoleStudent}

	// Student cannot create child
	if _, err := svc.CreateChild(ctx, student, CreateChildInput{
		FirstName: "Luna", LoginID: "luna2026", Password: "kidpassword", Grade: 2,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	}); !errors.Is(err, ErrParentOnly) {
		t.Fatalf("expected ErrParentOnly for student, got %v", err)
	}

	// Grade outside 1-6 rejected
	if _, err := svc.CreateChild(ctx, parent, CreateChildInput{
		FirstName: "Luna", LoginID: "luna2026", Password: "kidpassword", Grade: 7,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for grade 7, got %v", err)
	}

	// Valid child creation succeeds
	created, err := svc.CreateChild(ctx, parent, CreateChildInput{
		FirstName: "Luna", LoginID: "luna2026", Password: "kidpassword", Grade: 4,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	})
	if err != nil {
		t.Fatalf("CreateChild failed: %v", err)
	}
	if created.FirstName != "Luna" || created.Grade != 4 || created.LoginID != "luna2026" {
		t.Fatalf("unexpected child profile: %+v", created)
	}

	// Duplicate loginId rejected with ErrLoginIDConflict
	if _, err := svc.CreateChild(ctx, parent, CreateChildInput{
		FirstName: "Luna 2", LoginID: "LUNA2026", Password: "kidpassword", Grade: 5,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	}); !errors.Is(err, ErrLoginIDConflict) {
		t.Fatalf("expected ErrLoginIDConflict, got %v", err)
	}

	// Parent sees new child in ListChildren
	children, err := svc.ListChildren(ctx, parent)
	if err != nil || len(children) != 2 {
		t.Fatalf("expected 2 children for demo-parent, got %d err=%v", len(children), err)
	}

	// Unrelated parent cannot reset this child's password
	if err := svc.ResetChildPassword(ctx, otherParent, created.StudentID, ResetChildPasswordInput{
		NewPassword: "newkidpassword",
	}); !errors.Is(err, ErrNoLinkedChild) {
		t.Fatalf("expected ErrNoLinkedChild for unrelated parent, got %v", err)
	}

	// Linked parent can reset child password and revokes child's prior sessions
	if err := svc.ResetChildPassword(ctx, parent, created.StudentID, ResetChildPasswordInput{
		NewPassword: "newkidpassword",
	}); err != nil {
		t.Fatalf("ResetChildPassword failed: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(svc.memChildHashes[created.StudentID]), []byte("newkidpassword")); err != nil {
		t.Fatalf("expected bcrypt hash to match new child password: %v", err)
	}

	// When OTP is enabled on the parent, resetting child password requires valid OTP
	enable := true
	enrollCode, err := authSvc.RequestParentOTP(ctx, parent)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateSettings(ctx, parent, UpdateSettingsInput{
		ChildID:    created.StudentID,
		OTPEnabled: &enable,
		OTPCode:    enrollCode,
	}); err != nil {
		t.Fatal(err)
	}
	if err := svc.ResetChildPassword(ctx, parent, created.StudentID, ResetChildPasswordInput{
		NewPassword: "anotherkidpw",
	}); !errors.Is(err, ErrOTPRequired) {
		t.Fatalf("expected ErrOTPRequired when OTP is enabled, got %v", err)
	}
	resetOTP, err := authSvc.RequestParentOTP(ctx, parent)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ResetChildPassword(ctx, parent, created.StudentID, ResetChildPasswordInput{
		NewPassword: "anotherkidpw",
		OTPCode:     resetOTP,
	}); err != nil {
		t.Fatalf("expected OTP-verified ResetChildPassword to succeed, got %v", err)
	}
}

type lockTestAuthStore struct {
	records map[string]*auth.CredentialRecord
}

func (s *lockTestAuthStore) FindByIdentifier(_ context.Context, identifier string) (*auth.CredentialRecord, error) {
	if r, ok := s.records[identifier]; ok {
		return r, nil
	}
	return nil, auth.ErrNotFound
}

func (s *lockTestAuthStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	for _, r := range s.records {
		if r.Principal.ID == id && r.Principal.Role == role {
			p := r.Principal
			return &p, nil
		}
	}
	return nil, auth.ErrNotFound
}

func (s *lockTestAuthStore) RecentStarPointsFeed(_ context.Context, _ int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func (s *lockTestAuthStore) FindPasswordHashByID(_ context.Context, id string, role auth.Role) (string, error) {
	for _, r := range s.records {
		if r.Principal.ID == id && r.Principal.Role == role {
			return r.PasswordHash, nil
		}
	}
	return "", auth.ErrNotFound
}

func TestProfileHandlersEnforceParentLockReauthAndChildOwnership(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("secretpw123"), bcrypt.MinCost)
	authStore := &lockTestAuthStore{
		records: map[string]*auth.CredentialRecord{
			"parentA@example.com": {
				Principal:    auth.Principal{ID: "parent-a", Role: auth.RoleParent, DisplayName: "Parent A", PreferredLocale: "en", Timezone: "Asia/Jakarta"},
				PasswordHash: string(hash),
			},
			"parentB@example.com": {
				Principal:    auth.Principal{ID: "parent-b", Role: auth.RoleParent, DisplayName: "Parent B", PreferredLocale: "en", Timezone: "Asia/Jakarta"},
				PasswordHash: string(hash),
			},
		},
	}

	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.OTPDevEcho = true
	authSvc := auth.NewService(cfg, authStore, nil, nil)
	svc := NewService(nil, nil, authSvc, false)
	app := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			NewHandler(svc, authSvc).RegisterRoutes,
		},
	})

	parentA := auth.Principal{ID: "parent-a", Role: auth.RoleParent}
	parentB := auth.Principal{ID: "parent-b", Role: auth.RoleParent}
	childA, err := svc.CreateChild(context.Background(), parentA, CreateChildInput{
		FirstName: "Alya", LoginID: "alya-lock", Password: "kidpassword", Grade: 2,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	})
	if err != nil {
		t.Fatal(err)
	}
	childB, err := svc.CreateChild(context.Background(), parentB, CreateChildInput{
		FirstName: "Bima", LoginID: "bima-lock", Password: "kidpassword", Grade: 4,
		ParentalConsentAccepted: true, PrivacyNoticeVersion: auth.PrivacyNoticeVersion,
	})
	if err != nil {
		t.Fatal(err)
	}

	_, pairA, err := authSvc.Login(context.Background(), "parentA@example.com", "secretpw123")
	if err != nil {
		t.Fatal(err)
	}
	req := func(method, path string, body any) *httptest.ResponseRecorder {
		var r *bytes.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			r = bytes.NewReader(b)
		} else {
			r = bytes.NewReader(nil)
		}
		httpReq := httptest.NewRequest(method, path, r)
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("Authorization", "Bearer "+pairA.AccessToken)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, httpReq)
		return rec
	}

	// Cross-family isolation: Parent A cannot read or mutate Parent B's child.
	if rec := req(http.MethodGet, "/api/v1/parent/overview?childId="+childB.StudentID, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 reading unlinked child, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := req(http.MethodPatch, "/api/v1/profile/settings", map[string]any{"childId": childB.StudentID, "language": "id"}); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 mutating unlinked child, got %d %s", rec.Code, rec.Body.String())
	}

	// Locking Parent A blocks reads and sensitive writes server-side (403).
	if rec := req(http.MethodPost, "/api/v1/auth/lock", nil); rec.Code != http.StatusOK {
		t.Fatalf("lock failed: %d %s", rec.Code, rec.Body.String())
	}
	for _, tc := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/v1/parent/overview?childId=" + childA.StudentID, nil},
		{http.MethodGet, "/api/v1/profile/bundle?childId=" + childA.StudentID, nil},
		{http.MethodGet, "/api/v1/profile/children", nil},
		{http.MethodPatch, "/api/v1/profile/settings", map[string]any{"childId": childA.StudentID, "language": "id"}},
		{http.MethodPost, "/api/v1/profile/children/" + childA.StudentID + "/reset-password", map[string]any{"newPassword": "newkidpassword"}},
	} {
		if rec := req(tc.method, tc.path, tc.body); rec.Code != http.StatusForbidden {
			t.Fatalf("locked %s %s expected 403, got %d %s", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Reauthentication unlocks access and preserves existing OTP checks.
	if rec := req(http.MethodPost, "/api/v1/auth/reauthenticate", map[string]any{"password": "secretpw123"}); rec.Code != http.StatusOK {
		t.Fatalf("reauth failed: %d %s", rec.Code, rec.Body.String())
	}
	if rec := req(http.MethodGet, "/api/v1/parent/overview?childId="+childA.StudentID, nil); rec.Code != http.StatusOK {
		t.Fatalf("expected unlocked overview 200, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := req(http.MethodPatch, "/api/v1/profile/settings", map[string]any{"childId": childA.StudentID, "otpEnabled": true}); rec.Code != http.StatusForbidden {
		t.Fatalf("expected OTP enforcement to remain active after reauth, got %d %s", rec.Code, rec.Body.String())
	}
}
