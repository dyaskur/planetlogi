package profile

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func intPtr(v int) *int { return &v }

func TestConfirmProfileCheckPersistenceAndRepeatCompletion(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	student := auth.Principal{ID: "stu-indep", Role: auth.RoleStudent, Grade: 1}
	ctx := context.Background()

	first, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		SchoolName:      "SD Harapan Mandiri",
		Grade:           intPtr(3),
		PreferredLocale: "id",
		ActiveCurricula: []string{"KURIKULUM_MERDEKA", "SINGAPORE_MOE", "KURIKULUM_MERDEKA"},
	})
	if err != nil {
		t.Fatalf("first profile check failed: %v", err)
	}
	if first.ProfileCheckedAt == nil {
		t.Fatal("expected profileCheckedAt to be populated on first check")
	}
	if first.OnboardingCompletedAt != nil {
		t.Fatal("expected onboardingCompletedAt to remain nil when CompleteOnboarding=false")
	}
	if first.Grade != 3 || first.PreferredLocale != "id" || first.SchoolName != "SD Harapan Mandiri" {
		t.Fatalf("unexpected profile check result: %+v", first)
	}
	if len(first.ActiveCurricula) != 2 || first.ActiveCurricula[0] != "KURIKULUM_MERDEKA" || first.ActiveCurricula[1] != "SINGAPORE_MOE" {
		t.Fatalf("expected deduplicated curricula, got %v", first.ActiveCurricula)
	}

	firstCheckedAt := *first.ProfileCheckedAt
	time.Sleep(5 * time.Millisecond)

	// Changing grade or school after initial confirmation must be rejected (parent/OTP required).
	if _, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		Grade: intPtr(5),
	}); !errors.Is(err, ErrProfileAlreadyChecked) {
		t.Fatalf("expected ErrProfileAlreadyChecked for repeat grade change, got %v", err)
	}
	if _, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		SchoolName: "Another School",
	}); !errors.Is(err, ErrProfileAlreadyChecked) {
		t.Fatalf("expected ErrProfileAlreadyChecked for repeat school change, got %v", err)
	}

	// Repeat confirmation with CompleteOnboarding=true preserves original profileCheckedAt
	// and persists onboardingCompletedAt.
	second, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		PreferredLocale:    "en",
		ActiveCurricula:    []string{"CAMBRIDGE_0096", "HOTS_WHEEL"},
		CompleteOnboarding: true,
	})
	if err != nil {
		t.Fatalf("second profile check failed: %v", err)
	}
	if second.ProfileCheckedAt == nil || !second.ProfileCheckedAt.Equal(firstCheckedAt) {
		t.Fatalf("expected profileCheckedAt %v to be preserved, got %v", firstCheckedAt, second.ProfileCheckedAt)
	}
	if second.OnboardingCompletedAt == nil {
		t.Fatal("expected onboardingCompletedAt to be set")
	}
	if second.PreferredLocale != "en" || second.Grade != 3 {
		t.Fatalf("unexpected state after repeat check: %+v", second)
	}

	firstCompletedAt := *second.OnboardingCompletedAt
	time.Sleep(5 * time.Millisecond)

	// Third completion must preserve original onboardingCompletedAt as well.
	third, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		CompleteOnboarding: true,
	})
	if err != nil {
		t.Fatalf("third profile check failed: %v", err)
	}
	if third.OnboardingCompletedAt == nil || !third.OnboardingCompletedAt.Equal(firstCompletedAt) {
		t.Fatalf("expected onboardingCompletedAt %v to be preserved, got %v", firstCompletedAt, third.OnboardingCompletedAt)
	}
}

func TestConfirmProfileCheckSchoolManagedReadOnlyLock(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	student := auth.Principal{ID: "stu-school", Role: auth.RoleStudent, Grade: 2}
	ctx := context.Background()

	svc.mu.Lock()
	b := svc.getOrCreateLocked(student.ID)
	b.Child.SchoolID = "11111111-1111-1111-1111-111111111111"
	b.Child.SchoolName = "SDN Bintang Galaksi 01"
	b.Child.SchoolManaged = true
	b.Child.Grade = 2
	svc.mu.Unlock()

	// Attempting to change grade must be rejected.
	if _, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		Grade: intPtr(4),
	}); !errors.Is(err, ErrSchoolManagedLock) {
		t.Fatalf("expected ErrSchoolManagedLock for grade change, got %v", err)
	}

	// Attempting to change school name must be rejected.
	if _, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		SchoolName: "Other School",
	}); !errors.Is(err, ErrSchoolManagedLock) {
		t.Fatalf("expected ErrSchoolManagedLock for school change, got %v", err)
	}

	// Confirming existing school/grade while updating locale and curricula is allowed.
	res, err := svc.ConfirmProfileCheck(ctx, student, ProfileCheckInput{
		SchoolName:         "sdn bintang galaksi 01",
		Grade:              intPtr(2),
		PreferredLocale:    "id",
		ActiveCurricula:    []string{"KURIKULUM_MERDEKA"},
		CompleteOnboarding: true,
	})
	if err != nil {
		t.Fatalf("expected confirm with matching school/grade to succeed, got %v", err)
	}
	if !res.SchoolManaged || res.Grade != 2 || res.PreferredLocale != "id" || res.ProfileCheckedAt == nil || res.OnboardingCompletedAt == nil {
		t.Fatalf("unexpected response for school-managed student: %+v", res)
	}
}

func TestConfirmProfileCheckValidation(t *testing.T) {
	svc := NewService(nil, nil, nil, false)
	student := auth.Principal{ID: "stu-val", Role: auth.RoleStudent, Grade: 1}
	ctx := context.Background()

	cases := map[string]ProfileCheckInput{
		"grade too low":        {Grade: intPtr(0)},
		"grade too high":       {Grade: intPtr(7)},
		"invalid locale":       {PreferredLocale: "fr"},
		"empty curricula list": {ActiveCurricula: []string{}},
		"unknown curriculum":   {ActiveCurricula: []string{"UNKNOWN_TRACK"}},
	}
	for name, in := range cases {
		if _, err := svc.ConfirmProfileCheck(ctx, student, in); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: expected ErrInvalidInput, got %v", name, err)
		}
	}
}

func TestHTTPProfileCheckEndpoint(t *testing.T) {
	fx := reqguardtest.New(t,
		auth.Principal{ID: "stu-http", Role: auth.RoleStudent, Grade: 2},
		auth.Principal{ID: "par-http", Role: auth.RoleParent, DisplayName: "Budi"},
	)
	svc := NewService(nil, nil, fx.Service, false)
	svc.mu.Lock()
	b := svc.getOrCreateLocked("stu-http")
	b.Child.SchoolManaged = true
	b.Child.SchoolName = "SDN Nusantara"
	b.Child.Grade = 2
	svc.mu.Unlock()

	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	student := fx.BearerHeader(t, "stu-http")
	parent := fx.BearerHeader(t, "par-http")

	if resp := api.Post("/api/v1/profile/check", map[string]any{}); resp.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous: expected 401, got %d", resp.Code)
	}
	if resp := api.Post("/api/v1/profile/check", parent, map[string]any{}); resp.Code != http.StatusForbidden {
		t.Fatalf("parent: expected 403, got %d", resp.Code)
	}
	if resp := api.Post("/api/v1/profile/check", student, map[string]any{"grade": 5}); resp.Code != http.StatusForbidden {
		t.Fatalf("school-managed grade change: expected 403, got %d %s", resp.Code, resp.Body.String())
	}
	resp := api.Post("/api/v1/profile/check", student, map[string]any{
		"preferredLocale":    "id",
		"activeCurricula":    []string{"KURIKULUM_MERDEKA", "EXPLORER_SERIES"},
		"completeOnboarding": true,
	})
	if resp.Code != http.StatusOK {
		t.Fatalf("student confirm: expected 200, got %d %s", resp.Code, resp.Body.String())
	}
	var decoded ProfileCheckResponse
	if err := json.Unmarshal(resp.Body.Bytes(), &decoded); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if decoded.ProfileCheckedAt == nil || decoded.OnboardingCompletedAt == nil || !decoded.SchoolManaged {
		t.Fatalf("unexpected HTTP response body: %+v", decoded)
	}
}
