package server

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/billing"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

func TestSecurityHeadersAndParentGateEnforcement(t *testing.T) {
	billingSvc := billing.NewService(true)
	app := New(Dependencies{
		Config: config.Load(),
		Registrars: []ModuleRegistrar{
			billing.NewHandler(billingSvc, nil).RegisterRoutes,
		},
	})

	// 1. Verify CSP, X-Frame-Options, X-Content-Type-Options headers on /healthz
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /healthz, got %d", rec.Code)
	}
	for _, hdr := range []string{"Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy"} {
		if rec.Header().Get(hdr) == "" {
			t.Fatalf("missing security header %s", hdr)
		}
	}

	// Checkout is disabled for every caller until the payment integration is safe.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/billing/checkout", bytes.NewBufferString(`{"planCode":"GALAXY_PREMIUM_ANNUAL","currency":"IDR","paymentMethod":"QRIS"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Role", "STUDENT")
	rec2 := httptest.NewRecorder()
	app.Router.ServeHTTP(rec2, req)
	if rec2.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected checkout unavailable, got %d: %s", rec2.Code, rec2.Body.String())
	}

	// 3. Verify Economy concurrent race-condition safety (50 parallel goroutines attempting to spend 20 AC with only 25 AC balance)
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "race-stu", AstroCoins: 25})
	var wg sync.WaitGroup
	var successCount int
	var mu sync.Mutex
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, err := ledger.Apply(context.Background(), economy.MutationRequest{
				StudentID:      "race-stu",
				Currency:       economy.CurrencyAC,
				Delta:          -20,
				SourceType:     "RACE_TEST",
				IdempotencyKey: "race-key-" + string(rune('a'+idx%26)) + "-" + string(rune('0'+idx/26)),
			})
			if err == nil {
				mu.Lock()
				successCount++
				mu.Unlock()
			}
		}(i)
	}
	wg.Wait()
	if successCount != 1 {
		t.Fatalf("economy race condition detected: expected exactly 1 successful 20 AC spend out of 25 AC, got %d", successCount)
	}
}
