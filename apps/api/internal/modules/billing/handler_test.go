package billing

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/golang-jwt/jwt/v5"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
)

type unavailableAuthStore struct{}

func (unavailableAuthStore) FindByIdentifier(context.Context, string) (*auth.CredentialRecord, error) {
	return nil, errors.New("postgres connection refused at 10.0.0.42: unexpected internal detail")
}

func (unavailableAuthStore) FindByIDAndRole(context.Context, string, auth.Role) (*auth.Principal, error) {
	return nil, errors.New("postgres connection refused at 10.0.0.42: unexpected internal detail")
}

func (unavailableAuthStore) RecentStarPointsFeed(context.Context, int) ([]auth.LiveFeedItem, error) {
	return nil, errors.New("postgres connection refused at 10.0.0.42: unexpected internal detail")
}

func TestResolveParentPrincipalMapsAuthStoreErrorsToStatic503(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "handler-test-secret"}
	authSvc := auth.NewService(cfg, unavailableAuthStore{}, nil, nil)
	svc := NewService(false)
	_, api := humatest.New(t)
	NewHandler(svc, authSvc).RegisterRoutes(nil, api)

	claims := auth.TokenClaims{
		Role:      auth.RoleParent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "parent-1",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}
	resp := api.Get("/api/v1/billing/subscription", "Authorization: Bearer "+raw)
	if resp.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 for unavailable auth store, got %d: %s", resp.Code, resp.Body.String())
	}
	body := resp.Body.String()
	if !strings.Contains(body, "authentication store unavailable") {
		t.Fatalf("expected static auth store error, got %s", body)
	}
	if strings.Contains(body, "postgres") || strings.Contains(body, "10.0.0.42") || strings.Contains(body, "unexpected internal detail") {
		t.Fatalf("response leaked internal auth store details: %s", body)
	}
	resp = api.Get("/api/v1/billing/subscription")
	if resp.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without credentials, got %d", resp.Code)
	}
}

func TestCheckoutOmittedPaymentMethodDefaultsByCurrency(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "handler-checkout-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := NewService(true)
	_, api := humatest.New(t)
	NewHandlerWithOptions(svc, authSvc, HandlerOptions{BillingHTTPReviewed: true}).RegisterRoutes(nil, api)

	claims := auth.TokenClaims{
		Role:      auth.RoleParent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "parent-1",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		currency       string
		wantProvider   string
		wantPaymentWay string
	}{
		{"USD", ProviderStripe, "STRIPE_CARD"},
		{"IDR", ProviderMidtrans, "QRIS"},
	}
	for _, tc := range cases {
		resp := api.Post("/api/v1/billing/checkout", "Authorization: Bearer "+raw, map[string]any{
			"planCode": PlanGalaxyPremiumMonthly,
			"currency": tc.currency,
		})
		if resp.Code != http.StatusOK {
			t.Fatalf("%s omitted paymentMethod: got %d: %s", tc.currency, resp.Code, resp.Body.String())
		}
		var chk CheckoutSession
		if err := json.Unmarshal(resp.Body.Bytes(), &chk); err != nil {
			t.Fatalf("decode %s checkout response: %v", tc.currency, err)
		}
		if chk.Provider != tc.wantProvider || chk.PaymentMethod != tc.wantPaymentWay {
			t.Fatalf("%s omitted paymentMethod selected provider=%q method=%q; want provider=%q method=%q",
				tc.currency, chk.Provider, chk.PaymentMethod, tc.wantProvider, tc.wantPaymentWay)
		}
	}
}
