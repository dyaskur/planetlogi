package dailyorbit

import (
	"context"
	"errors"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

// A signed-out request must never be served as the demo student when an auth service is wired.
func TestResolveUserRejectsGuestWhenAuthWired(t *testing.T) {
	h := NewHandler(nil, auth.NewService(config.Config{}, nil, nil, nil))
	if _, _, _, _, err := h.resolveUser(context.Background(), CommonIn{}); !errors.Is(err, auth.ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for guest, got %v", err)
	}
}
