package profile

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func TestUpdatePreferredThemeRoutes(t *testing.T) {
	fx := reqguardtest.New(t,
		auth.Principal{ID: "demo-pilot1", Role: auth.RoleStudent, DisplayName: "Nadia", Grade: 3, PreferredLocale: "id", Timezone: "Asia/Jakarta"},
		auth.Principal{ID: "demo-parent", Role: auth.RoleParent, DisplayName: "Sari", PreferredLocale: "id", Timezone: "Asia/Jakarta"},
		auth.Principal{ID: "demo-parent-locked", Role: auth.RoleParent, DisplayName: "Locked Sari", PreferredLocale: "id", Timezone: "Asia/Jakarta"},
		auth.Principal{ID: "demo-teacher", Role: auth.RoleTeacher, DisplayName: "Pak Bima", PreferredLocale: "id", Timezone: "Asia/Jakarta"},
	)
	svc := NewService(nil, nil, fx.Service, false)
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)

	student := fx.BearerHeader(t, "demo-pilot1")
	parent := fx.BearerHeader(t, "demo-parent")
	lockedParent := fx.BearerHeader(t, "demo-parent-locked")
	teacher := fx.BearerHeader(t, "demo-teacher")

	// Lock the parent session server-side, just like POST /api/v1/auth/lock does.
	rawLockedToken := strings.TrimPrefix(lockedParent, "Authorization: Bearer ")
	resolvedLocked, err := fx.Service.ResolvePrincipal(context.Background(), rawLockedToken)
	if err != nil {
		t.Fatalf("resolve locked parent token: %v", err)
	}
	if err := fx.Service.LockParentSession(context.Background(), *resolvedLocked); err != nil {
		t.Fatalf("lock parent session: %v", err)
	}

	if resp := api.Patch("/api/v1/profile/theme", map[string]any{"preferredTheme": "cloud-sky"}); resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated theme update, got %d: %s", resp.Code, resp.Body.String())
	}

	if resp := api.Patch("/api/v1/profile/theme", student, map[string]any{"preferredTheme": "neon-hacker"}); resp.Code != http.StatusUnprocessableEntity && resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400/422 for invalid theme, got %d: %s", resp.Code, resp.Body.String())
	}

	if resp := api.Patch("/api/v1/profile/theme", lockedParent, map[string]any{"preferredTheme": "cotton-candy"}); resp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for locked parent, got %d: %s", resp.Code, resp.Body.String())
	}

	cases := []struct {
		name   string
		header string
		id     string
		theme  string
	}{
		{"student cloud-sky", student, "demo-pilot1", "cloud-sky"},
		{"student cotton-candy", student, "demo-pilot1", "cotton-candy"},
		{"parent berry", parent, "demo-parent", "berry"},
		{"teacher aurora", teacher, "demo-teacher", "aurora"},
		{"student twilight", student, "demo-pilot1", "twilight"},
		{"student deep-space", student, "demo-pilot1", "deep-space"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resp := api.Patch("/api/v1/profile/theme", tc.header, map[string]any{"preferredTheme": tc.theme})
			if resp.Code != http.StatusOK {
				t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
			}
			svc.mu.Lock()
			got := svc.memThemes[tc.id]
			svc.mu.Unlock()
			if got != tc.theme {
				t.Fatalf("expected stored theme %q, got %q", tc.theme, got)
			}
			rawTok := strings.TrimPrefix(tc.header, "Authorization: Bearer ")
			resolved, err := fx.Service.ResolvePrincipal(context.Background(), rawTok)
			if err != nil {
				t.Fatalf("resolve principal after theme update: %v", err)
			}
			if resolved.PreferredTheme != tc.theme {
				t.Fatalf("expected resolved principal theme %q, got %q", tc.theme, resolved.PreferredTheme)
			}
		})
	}
}
