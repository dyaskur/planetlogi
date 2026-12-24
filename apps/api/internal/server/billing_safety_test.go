package server_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/AICSbench/planetlogi/apps/api/internal/config"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/billing"
	"github.com/AICSbench/planetlogi/apps/api/internal/server"
)

type openAPIDoc struct {
	Components struct {
		SecuritySchemes map[string]json.RawMessage `json:"securitySchemes"`
	} `json:"components"`
	Paths map[string]map[string]struct {
		OperationID string                     `json:"operationId"`
		Security    []map[string][]string      `json:"security"`
		Parameters  []struct {
			Name string `json:"name"`
			In   string `json:"in"`
		} `json:"parameters"`
		Responses map[string]json.RawMessage `json:"responses"`
	} `json:"paths"`
}

func assertNo2xxAndRequires503(t *testing.T, label string, doc openAPIDoc) {
	t.Helper()
	disabledOps := []struct{ path, method string }{
		{"/api/v1/billing/checkout", "post"},
		{"/api/v1/billing/webhooks/{provider}", "post"},
		{"/api/v1/billing/subscription/renew", "patch"},
		{"/api/v1/privacy/export", "get"},
		{"/api/v1/privacy/erasure", "delete"},
	}
	for _, op := range disabledOps {
		pathItem, ok := doc.Paths[op.path]
		if !ok {
			t.Fatalf("%s: missing path %s", label, op.path)
		}
		specOp, ok := pathItem[op.method]
		if !ok {
			t.Fatalf("%s: missing operation %s %s", label, op.method, op.path)
		}
		if specOp.Responses["503"] == nil {
			t.Fatalf("%s: %s %s must document 503 response, got %v", label, op.method, op.path, specOp.Responses)
		}
		for code := range specOp.Responses {
			if strings.HasPrefix(code, "2") {
				t.Fatalf("%s: disabled endpoint %s %s MUST NOT document 2xx response %q (all responses: %v)", label, op.method, op.path, code, specOp.Responses)
			}
		}
	}
}

func hasSecurityScheme(reqs []map[string][]string, name string) bool {
	for _, req := range reqs {
		if _, ok := req[name]; ok {
			return true
		}
	}
	return false
}

func TestBillingDemoEndpointsFailClosed(t *testing.T) {
	// Default config must keep BILLING_ENABLED=false and reject BILLING_ENABLED=true.
	t.Setenv("BILLING_ENABLED", "")
	defaultCfg := config.Load()
	if defaultCfg.BillingEnabled {
		t.Fatalf("expected BILLING_ENABLED=false by default")
	}
	if err := (config.Config{BillingEnabled: true}).ValidateForServer(); err == nil {
		t.Fatalf("expected ValidateForServer to reject BILLING_ENABLED=true")
	}

	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := billing.NewService(true)
	svc.SetWebhookSecrets(map[string]string{"STRIPE": "whsec_test_123"})

	app := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			billing.NewHandler(svc, authSvc).RegisterRoutes,
		},
	})

	// 1. Live Huma OpenAPI contract checks (no 2xx on disabled endpoints + parent-auth security metadata).
	rawSpec, err := json.Marshal(app.API.OpenAPI())
	if err != nil {
		t.Fatal(err)
	}
	var liveDoc openAPIDoc
	if err := json.Unmarshal(rawSpec, &liveDoc); err != nil {
		t.Fatal(err)
	}
	assertNo2xxAndRequires503(t, "live-openapi", liveDoc)

	for _, scheme := range []string{"accessCookie", "bearerAuth"} {
		if liveDoc.Components.SecuritySchemes[scheme] == nil {
			t.Fatalf("live-openapi: missing security scheme %q", scheme)
		}
	}
	hasHeaderParam := func(doc openAPIDoc, path, method, name string) bool {
		for _, p := range doc.Paths[path][method].Parameters {
			if p.Name == name && p.In == "header" {
				return true
			}
		}
		return false
	}
	for _, path := range []string{"/api/v1/privacy/export", "/api/v1/privacy/erasure"} {
		method := "get"
		if path == "/api/v1/privacy/erasure" {
			method = "delete"
		}
		if !hasHeaderParam(liveDoc, path, method, "X-Parent-OTP") {
			t.Fatalf("live-openapi: %s %s missing X-Parent-OTP header parameter", method, path)
		}
	}
	for _, op := range []struct{ path, method string }{
		{"/api/v1/billing/subscription", "get"},
		{"/api/v1/billing/checkout", "post"},
		{"/api/v1/billing/subscription/renew", "patch"},
		{"/api/v1/privacy/export", "get"},
		{"/api/v1/privacy/erasure", "delete"},
	} {
		sec := liveDoc.Paths[op.path][op.method].Security
		if !hasSecurityScheme(sec, "accessCookie") || !hasSecurityScheme(sec, "bearerAuth") {
			t.Fatalf("live-openapi: %s %s missing parent-auth security metadata (got %+v)", op.method, op.path, sec)
		}
	}
	for _, op := range []struct{ path, method string }{
		{"/api/v1/billing/plans", "get"},
		{"/api/v1/billing/webhooks/{provider}", "post"},
	} {
		if sec := liveDoc.Paths[op.path][op.method].Security; len(sec) != 0 {
			t.Fatalf("live-openapi: %s %s should not declare parent-auth security (got %+v)", op.method, op.path, sec)
		}
	}

	// 2. Checked-in generated OpenAPI artifact contract check.
	artifactPath := filepath.Join("..", "..", "..", "..", "packages", "api-client", "openapi.json")
	artifactBytes, err := os.ReadFile(artifactPath)
	if err != nil {
		t.Fatalf("read generated OpenAPI artifact %s: %v", artifactPath, err)
	}
	var artifactDoc openAPIDoc
	if err := json.Unmarshal(artifactBytes, &artifactDoc); err != nil {
		t.Fatalf("parse generated OpenAPI artifact: %v", err)
	}
	assertNo2xxAndRequires503(t, "generated-openapi", artifactDoc)
	for _, path := range []string{"/api/v1/privacy/export", "/api/v1/privacy/erasure"} {
		method := "get"
		if path == "/api/v1/privacy/erasure" {
			method = "delete"
		}
		if !hasHeaderParam(artifactDoc, path, method, "X-Parent-OTP") {
			t.Fatalf("generated-openapi: %s %s missing X-Parent-OTP header parameter", method, path)
		}
	}
	if artifactDoc.Paths["/api/v1/billing/plans"]["get"].Responses["200"] == nil {
		t.Fatalf("generated-openapi: /api/v1/billing/plans must document 200")
	}
	if artifactDoc.Paths["/api/v1/billing/subscription"]["get"].Responses["200"] == nil {
		t.Fatalf("generated-openapi: /api/v1/billing/subscription must document 200")
	}
	for _, scheme := range []string{"accessCookie", "bearerAuth"} {
		if artifactDoc.Components.SecuritySchemes[scheme] == nil {
			t.Fatalf("generated-openapi: missing security scheme %q", scheme)
		}
	}

	// 3. Runtime fail-closed checks.
	token := func(role auth.Role) string {
		claims := auth.TokenClaims{
			Role:      role,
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
		return raw
	}

	signedBody := `{"eventId":"signed-evt-1","checkoutId":"chk-fake","accountId":"parent-1","planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","amountMinor":999,"paymentMethod":"STRIPE_CARD","eventType":"PAYMENT_SUCCEEDED"}`
	signedHdr := billing.FormatStripeSignatureHeader("whsec_test_123", time.Now().Unix(), []byte(signedBody))

	for _, tc := range []struct {
		name, method, path, body, bearer, cookie, stripeSig string
		want                                                int
	}{
		{"sub-no-auth", "GET", "/api/v1/billing/subscription", "", "", "", "", 401},
		{"sub-invalid-bearer", "GET", "/api/v1/billing/subscription", "", "invalid", "", "", 401},
		{"sub-invalid-cookie", "GET", "/api/v1/billing/subscription", "", "", "invalid", "", 401},
		{"sub-student-forbidden", "GET", "/api/v1/billing/subscription", "", token(auth.RoleStudent), "", "", 403},
		{"sub-teacher-forbidden", "GET", "/api/v1/billing/subscription", "", token(auth.RoleTeacher), "", "", 403},
		{"sub-admin-forbidden", "GET", "/api/v1/billing/subscription", "", token(auth.RoleAdmin), "", "", 403},
		{"sub-parent-bearer", "GET", "/api/v1/billing/subscription", "", token(auth.RoleParent), "", "", 200},
		{"sub-parent-cookie", "GET", "/api/v1/billing/subscription", "", "", token(auth.RoleParent), "", 200},
		{"checkout-unauth-503", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, "", "", "", 503},
		{"checkout-student-503", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, token(auth.RoleStudent), "", "", 503},
		{"checkout-parent-503", "POST", "/api/v1/billing/checkout", `{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"IDR","paymentMethod":"QRIS"}`, token(auth.RoleParent), "", "", 503},
		{"webhook-unsigned-503", "POST", "/api/v1/billing/webhooks/stripe", signedBody, "", "", "", 503},
		{"webhook-signed-still-503", "POST", "/api/v1/billing/webhooks/stripe", signedBody, "", "", signedHdr, 503},
		{"webhook-malformed-still-503", "POST", "/api/v1/billing/webhooks/stripe", `{"eventId":`, "", "", "", 503},
		{"renew-unauth-503", "PATCH", "/api/v1/billing/subscription/renew", `{"autoRenew":true}`, "", "", "", 503},
		{"renew-parent-503", "PATCH", "/api/v1/billing/subscription/renew", `{"autoRenew":true}`, token(auth.RoleParent), "", "", 503},
		{"export-unauth-503", "GET", "/api/v1/privacy/export", "", "", "", "", 503},
		{"export-parent-503", "GET", "/api/v1/privacy/export", "", token(auth.RoleParent), "", "", 503},
		{"erasure-unauth-503", "DELETE", "/api/v1/privacy/erasure", "", "", "", "", 503},
		{"erasure-parent-503", "DELETE", "/api/v1/privacy/erasure", "", token(auth.RoleParent), "", "", 503},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			if tc.bearer != "" {
				req.Header.Set("Authorization", "Bearer "+tc.bearer)
			}
			if tc.cookie != "" {
				req.AddCookie(&http.Cookie{Name: "pl_access", Value: tc.cookie})
			}
			if tc.stripeSig != "" {
				req.Header.Set("Stripe-Signature", tc.stripeSig)
			}
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("got %d, want %d: %s", rec.Code, tc.want, rec.Body.String())
			}
			if tc.want == http.StatusOK {
				var body struct {
					Invoices []json.RawMessage `json:"invoices"`
				}
				if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body.Invoices == nil {
					t.Fatalf("expected non-null invoices array, got %s (%v)", rec.Body.String(), err)
				}
			}
		})
	}

	if sub := svc.GetSubscription("parent-1", "en"); sub.PlanCode != "FREE_EXPLORER" || len(sub.Invoices) != 0 {
		t.Fatalf("disabled operations mutated subscription: %+v", sub)
	}
}

func TestBillingReviewedHandlerDefenseInDepth(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)

	token := func(role auth.Role, sub string) string {
		claims := auth.TokenClaims{
			Role:      role,
			TokenType: "access",
			RegisteredClaims: jwt.RegisteredClaims{
				Subject:   sub,
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}

	// Even when BillingHTTPReviewed=true, BILLING_ENABLED=false MUST keep mutation endpoints 503.
	disabledSvc := billing.NewService(false)
	disabledApp := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			billing.NewHandlerWithOptions(disabledSvc, authSvc, billing.HandlerOptions{BillingHTTPReviewed: true}).RegisterRoutes,
		},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/billing/checkout", strings.NewReader(`{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","paymentMethod":"STRIPE_CARD"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token(auth.RoleParent, "parent-1"))
	rec := httptest.NewRecorder()
	disabledApp.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when BILLING_ENABLED=false even with review flag, got %d: %s", rec.Code, rec.Body.String())
	}

	// When both reviewed and BILLING_ENABLED=true, enforce parent auth and HMAC signatures.
	enabledSvc := billing.NewService(true)
	enabledSvc.SetClockForTest(func() time.Time { return now })
	enabledSvc.SetWebhookSecrets(map[string]string{"STRIPE": "whsec_review_test"})
	enabledApp := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			billing.NewHandlerWithOptions(enabledSvc, authSvc, billing.HandlerOptions{BillingHTTPReviewed: true}).RegisterRoutes,
		},
	})

	// Student checkout blocked with 403.
	stuReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/checkout", strings.NewReader(`{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","paymentMethod":"STRIPE_CARD"}`))
	stuReq.Header.Set("Content-Type", "application/json")
	stuReq.Header.Set("Authorization", "Bearer "+token(auth.RoleStudent, "stu-1"))
	stuRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(stuRec, stuReq)
	if stuRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for student checkout, got %d: %s", stuRec.Code, stuRec.Body.String())
	}

	// Parent creates checkout.
	chkReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/checkout", strings.NewReader(`{"planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","paymentMethod":"STRIPE_CARD"}`))
	chkReq.Header.Set("Content-Type", "application/json")
	chkReq.Header.Set("Authorization", "Bearer "+token(auth.RoleParent, "parent-1"))
	chkRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(chkRec, chkReq)
	if chkRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for parent checkout, got %d: %s", chkRec.Code, chkRec.Body.String())
	}
	var chk billing.CheckoutSession
	if err := json.Unmarshal(chkRec.Body.Bytes(), &chk); err != nil {
		t.Fatal(err)
	}

	// Unsigned webhook rejected with 401.
	body := `{"eventId":"evt-http-1","checkoutId":"` + chk.CheckoutID + `","accountId":"parent-1","planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","amountMinor":999,"paymentMethod":"STRIPE_CARD","eventType":"PAYMENT_SUCCEEDED"}`
	unsignedReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/webhooks/stripe", strings.NewReader(body))
	unsignedReq.Header.Set("Content-Type", "application/json")
	unsignedRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(unsignedRec, unsignedReq)
	if unsignedRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unsigned webhook, got %d: %s", unsignedRec.Code, unsignedRec.Body.String())
	}

	// Signed webhook succeeds and activates subscription.
	signedReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/webhooks/stripe", strings.NewReader(body))
	signedReq.Header.Set("Content-Type", "application/json")
	signedReq.Header.Set("Stripe-Signature", billing.FormatStripeSignatureHeader("whsec_review_test", now.Unix(), []byte(body)))
	signedRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(signedRec, signedReq)
	if signedRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for signed webhook, got %d: %s", signedRec.Code, signedRec.Body.String())
	}
	if sub := enabledSvc.GetSubscription("parent-1", "en"); sub.Status != billing.StatusActive || len(sub.Invoices) != 1 {
		t.Fatalf("expected active subscription with 1 invoice, got %+v", sub)
	}

	// Exact signed replay is idempotent and does not issue another invoice.
	replayReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/webhooks/stripe", strings.NewReader(body))
	replayReq.Header.Set("Content-Type", "application/json")
	replayReq.Header.Set("Stripe-Signature", billing.FormatStripeSignatureHeader("whsec_review_test", now.Unix(), []byte(body)))
	replayRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(replayRec, replayReq)
	if replayRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for signed replay, got %d: %s", replayRec.Code, replayRec.Body.String())
	}
	var replayBody struct {
		WasDuplicate bool                     `json:"wasDuplicate"`
		Subscription billing.SubscriptionView `json:"subscription"`
	}
	if err := json.Unmarshal(replayRec.Body.Bytes(), &replayBody); err != nil || !replayBody.WasDuplicate || len(replayBody.Subscription.Invoices) != 1 {
		t.Fatalf("expected idempotent duplicate response, got %s (%v)", replayRec.Body.String(), err)
	}

	// Tampered signed replay with the same event ID is a conflict.
	tamperedBody := strings.Replace(body, `"amountMinor":999`, `"amountMinor":100`, 1)
	tamperedReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/webhooks/stripe", strings.NewReader(tamperedBody))
	tamperedReq.Header.Set("Content-Type", "application/json")
	tamperedReq.Header.Set("Stripe-Signature", billing.FormatStripeSignatureHeader("whsec_review_test", now.Unix(), []byte(tamperedBody)))
	tamperedRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(tamperedRec, tamperedReq)
	if tamperedRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for tampered signed replay, got %d: %s", tamperedRec.Code, tamperedRec.Body.String())
	}

	// Signed malformed JSON is rejected by handler-level parsing.
	badJSON := `{"eventId":"evt-bad-json"`
	badReq := httptest.NewRequest(http.MethodPost, "/api/v1/billing/webhooks/stripe", strings.NewReader(badJSON))
	badReq.Header.Set("Content-Type", "application/json")
	badReq.Header.Set("Stripe-Signature", billing.FormatStripeSignatureHeader("whsec_review_test", now.Unix(), []byte(badJSON)))
	badRec := httptest.NewRecorder()
	enabledApp.Router.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for malformed signed webhook, got %d: %s", badRec.Code, badRec.Body.String())
	}
}

func TestPrivacyReviewedHandlerStillRequiresParentAndStore(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	svc := billing.NewService(true)
	app := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			auth.NewHandler(authSvc, cfg).RegisterRoutes,
			billing.NewHandlerWithOptions(svc, authSvc, billing.HandlerOptions{PrivacyHTTPReviewed: true}).RegisterRoutes,
		},
	})

	token := func(role auth.Role, sub string) string {
		claims := auth.TokenClaims{
			Role:      role,
			TokenType: "access",
			RegisteredClaims: jwt.RegisteredClaims{
				Subject:   sub,
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}

	for _, tc := range []struct {
		name, method, path, bearer string
		want                       int
	}{
		{"export-unauth", "GET", "/api/v1/privacy/export", "", 401},
		{"export-student", "GET", "/api/v1/privacy/export", token(auth.RoleStudent, "stu-1"), 403},
		{"erasure-unauth", "DELETE", "/api/v1/privacy/erasure", "", 401},
		{"erasure-student", "DELETE", "/api/v1/privacy/erasure", token(auth.RoleStudent, "stu-1"), 403},
		// Even with the review flag set, a misconfigured handler without PostgreSQL fails closed.
		{"export-parent-no-store", "GET", "/api/v1/privacy/export", token(auth.RoleParent, "parent-1"), 503},
		{"erasure-parent-no-store", "DELETE", "/api/v1/privacy/erasure", token(auth.RoleParent, "parent-1"), 503},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.bearer != "" {
				req.Header.Set("Authorization", "Bearer "+tc.bearer)
			}
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("got %d, want %d: %s", rec.Code, tc.want, rec.Body.String())
			}
		})
	}
}
