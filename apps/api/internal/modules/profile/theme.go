package profile

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

const DefaultPreferredTheme = "twilight"

var validPreferredThemes = map[string]bool{
	"twilight":     true,
	"berry":        true,
	"aurora":       true,
	"deep-space":   true,
	"cloud-sky":    true,
	"cotton-candy": true,
}

type UpdateThemeInput struct {
	PreferredTheme string `json:"preferredTheme" enum:"twilight,berry,aurora,deep-space,cloud-sky,cotton-candy"`
}

type ThemePreferenceResponse struct {
	PreferredTheme string `json:"preferredTheme"`
}

// UpdatePreferredTheme saves the signed-in user's chosen UI theme so it follows them across devices.
func (s *Service) UpdatePreferredTheme(ctx context.Context, actor auth.Principal, rawTheme string) (ThemePreferenceResponse, error) {
	theme := strings.TrimSpace(rawTheme)
	if !validPreferredThemes[theme] {
		return ThemePreferenceResponse{}, fmt.Errorf("%w: unsupported preferredTheme %q", ErrInvalidInput, rawTheme)
	}
	if actor.ID == "" {
		return ThemePreferenceResponse{}, ErrProfileNotFound
	}

	if s.pool != nil && isUUID(actor.ID) {
		var query string
		if actor.Role == auth.RoleStudent {
			query = `UPDATE student_profiles SET preferred_theme = $2, updated_at = NOW() WHERE id = $1::uuid`
		} else {
			query = `UPDATE user_accounts SET preferred_theme = $2, updated_at = NOW() WHERE id = $1::uuid`
		}
		tag, err := s.pool.Exec(ctx, query, actor.ID, theme)
		if err != nil {
			return ThemePreferenceResponse{}, fmt.Errorf("update preferred theme: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return ThemePreferenceResponse{}, ErrProfileNotFound
		}
		return ThemePreferenceResponse{PreferredTheme: theme}, nil
	}

	s.mu.Lock()
	if s.memThemes == nil {
		s.memThemes = make(map[string]string)
	}
	s.memThemes[actor.ID] = theme
	s.mu.Unlock()
	if s.authSvc != nil {
		s.authSvc.SetInMemoryPreferredTheme(actor.ID, theme)
	}
	return ThemePreferenceResponse{PreferredTheme: theme}, nil
}

func (h *Handler) registerThemeRoute(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "profile-update-theme",
		Method:      http.MethodPatch,
		Path:        "/api/v1/profile/theme",
		Summary:     "Save the authenticated user's preferred visual theme",
		Tags:        []string{"Profile"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body UpdateThemeInput
	}) (*struct{ Body ThemePreferenceResponse }, error) {
		actor, _, err := h.resolvePrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		if err := h.requireUnlockedParent(actor); err != nil {
			return nil, err
		}
		res, err := h.svc.UpdatePreferredTheme(ctx, actor, in.Body.PreferredTheme)
		if err != nil {
			switch {
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrProfileNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				slog.ErrorContext(ctx, "update preferred theme failed", "err", err)
				return nil, huma.Error500InternalServerError("internal error")
			}
		}
		return &struct{ Body ThemePreferenceResponse }{Body: res}, nil
	})
}
