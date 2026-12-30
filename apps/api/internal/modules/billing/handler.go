package billing

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
)

const maxWebhookBodyBytes = 1 << 20 // 1 MiB

var parentAuthSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

// HandlerOptions gates HTTP enablement independently of BILLING_ENABLED.
// Both flags default to false until separate security (#24) and privacy/legal (#25) sign-off.
type HandlerOptions struct {
	BillingHTTPReviewed bool
	PrivacyHTTPReviewed bool
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
	opts    HandlerOptions
}

// NewHandler creates a fail-closed HTTP handler where billing mutations and privacy
// endpoints always return 503 Service Unavailable pending external review.
func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return NewHandlerWithOptions(svc, authSvc, HandlerOptions{})
}

// NewHandlerWithOptions creates a billing/privacy handler with explicit review flags.
func NewHandlerWithOptions(svc *Service, authSvc *auth.Service, opts HandlerOptions) *Handler {
	if svc != nil && authSvc != nil {
		svc.SetAuthService(authSvc)
	}
	return &Handler{svc: svc, authSvc: authSvc, opts: opts}
}

type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

func (h *Handler) resolveParentPrincipal(ctx context.Context, in AuthIn) (auth.Principal, string, error) {
	tok := in.CookieAccess
	if tok == "" && strings.HasPrefix(strings.ToLower(in.Authorization), "bearer ") {
		tok = strings.TrimSpace(in.Authorization[7:])
	}
	if h.authSvc == nil || tok == "" {
		return auth.Principal{}, "", huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return auth.Principal{}, "", huma.Error401Unauthorized("authentication required")
		}
		return auth.Principal{}, "", huma.Error503ServiceUnavailable("authentication store unavailable")
	}
	if p.Role != auth.RoleParent {
		return auth.Principal{}, "", huma.Error403Forbidden("parent account required")
	}
	if p.SessionLocked {
		return auth.Principal{}, "", huma.Error403Forbidden("parent session locked; reauthentication required")
	}
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	return *p, locale, nil
}

func (h *Handler) requireParentReauth(ctx context.Context, p auth.Principal) error {
	if h.authSvc == nil {
		return nil
	}
	if err := h.authSvc.RequireParentReauth(ctx, p); err != nil {
		switch {
		case errors.Is(err, auth.ErrSessionLocked):
			return huma.Error403Forbidden("parent session locked; reauthentication required")
		case errors.Is(err, auth.ErrParentReauthRequired):
			return huma.Error403Forbidden("parent reauthentication required")
		default:
			return huma.Error503ServiceUnavailable("unable to verify parent reauthentication")
		}
	}
	return nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {

	huma.Register(api, huma.Operation{
		OperationID: "billing-plans",
		Method:      http.MethodGet,
		Path:        "/api/v1/billing/plans",
		Summary:     "List localized IDR & USD plans and BILLING_ENABLED feature flag status",
		Tags:        []string{"Billing"},
	}, func(_ context.Context, in *struct {
		Locale string `query:"locale" default:"en"`
	}) (*struct {
		Body struct {
			BillingEnabled bool       `json:"billingEnabled"`
			Plans          []PlanTier `json:"plans"`
		}
	}, error) {
		out := &struct {
			Body struct {
				BillingEnabled bool       `json:"billingEnabled"`
				Plans          []PlanTier `json:"plans"`
			}
		}{}
		out.Body.BillingEnabled = h.svc.IsBillingEnabled()
		out.Body.Plans = h.svc.ListPlans(in.Locale)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "billing-subscription",
		Method:      http.MethodGet,
		Path:        "/api/v1/billing/subscription",
		Summary:     "Get live subscription status, entitlements, and invoice receipts",
		Security:    parentAuthSecurity,
		Tags:        []string{"Billing"},
	}, func(ctx context.Context, in *AuthIn) (*struct{ Body SubscriptionView }, error) {
		p, locale, err := h.resolveParentPrincipal(ctx, *in)
		if err != nil {
			return nil, err
		}
		view, err := h.svc.GetSubscriptionCtx(ctx, p.ID, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("subscription store unavailable")
		}
		return &struct{ Body SubscriptionView }{Body: view}, nil
	})

	checkoutOp := huma.Operation{
		OperationID: "billing-checkout",
		Method:      http.MethodPost,
		Path:        "/api/v1/billing/checkout",
		Summary:     "Checkout unavailable until payment integration is verified",
		Security:    parentAuthSecurity,
		Tags:        []string{"Billing"},
	}
	if !h.opts.BillingHTTPReviewed {
		checkoutOp.DefaultStatus = http.StatusServiceUnavailable
		checkoutOp.Errors = []int{http.StatusServiceUnavailable}
	}
	huma.Register(api, checkoutOp, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			PlanCode      string `json:"planCode"`
			Currency      string `json:"currency" default:"IDR"`
			PaymentMethod string `json:"paymentMethod,omitempty"`
		}
	}) (*struct{ Body CheckoutSession }, error) {
		if !h.opts.BillingHTTPReviewed || !h.svc.IsBillingEnabled() {
			return nil, huma.Error503ServiceUnavailable("checkout is unavailable")
		}
		p, _, err := h.resolveParentPrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.requireParentReauth(ctx, p); err != nil {
			return nil, err
		}
		chk, err := h.svc.CreateCheckoutCtx(ctx, p.ID, string(p.Role), in.Body.PlanCode, in.Body.Currency, in.Body.PaymentMethod)
		if err != nil {
			switch {
			case errors.Is(err, ErrParentGateRequired):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrPlanNotFound), errors.Is(err, ErrInvalidCheckoutPlan), errors.Is(err, ErrInvalidCurrency), errors.Is(err, ErrInvalidPaymentMethod):
				return nil, huma.Error422UnprocessableEntity(err.Error())
			case errors.Is(err, ErrPlanChangeUnsupported):
				return nil, huma.Error409Conflict(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("checkout store unavailable")
			}
		}
		return &struct{ Body CheckoutSession }{Body: chk}, nil
	})

	webhookOp := huma.Operation{
		OperationID:      "billing-webhook",
		MaxBodyBytes:     maxWebhookBodyBytes,
		SkipValidateBody: true,
		Method:           http.MethodPost,
		Path:             "/api/v1/billing/webhooks/{provider}",
		Summary:          "Signed provider payment webhook (gated; unavailable pending security review)",
		Tags:             []string{"Billing"},
	}
	if !h.opts.BillingHTTPReviewed {
		webhookOp.DefaultStatus = http.StatusServiceUnavailable
		webhookOp.Errors = []int{http.StatusServiceUnavailable}
	}
	huma.Register(api, webhookOp, func(ctx context.Context, in *struct {
		Provider        string `path:"provider"`
		TimestampHeader string `header:"X-Webhook-Timestamp"`
		SignatureHeader string `header:"X-Webhook-Signature"`
		StripeSignature string `header:"Stripe-Signature"`
		RawBody         []byte `contentType:"application/json"`
	}) (*struct {
		Body struct {
			WasDuplicate bool             `json:"wasDuplicate"`
			Subscription SubscriptionView `json:"subscription"`
		}
	}, error) {
		if !h.opts.BillingHTTPReviewed || !h.svc.IsBillingEnabled() {
			return nil, huma.Error503ServiceUnavailable("payment webhooks are unavailable")
		}
		raw := in.RawBody
		if len(raw) == 0 {
			return nil, huma.Error400BadRequest("raw webhook body unavailable")
		}
		sub, dup, err := h.svc.VerifyAndHandleWebhook(ctx, VerifiedWebhookInput{
			Provider:        in.Provider,
			TimestampHeader: in.TimestampHeader,
			SignatureHeader: in.SignatureHeader,
			StripeSignature: in.StripeSignature,
			RawBody:         raw,
		})
		if err != nil {
			switch {
			case errors.Is(err, ErrWebhookSecretNotConfigured):
				return nil, huma.Error503ServiceUnavailable("webhook verification is not configured")
			case errors.Is(err, ErrInvalidWebhookSignature), errors.Is(err, ErrWebhookTimestampExpired):
				return nil, huma.Error401Unauthorized(err.Error())
			case errors.Is(err, ErrWebhookReplayConflict), errors.Is(err, ErrCheckoutAlreadySettled), errors.Is(err, ErrPaidPeriodActive):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrUnsupportedProvider), errors.Is(err, ErrInvalidWebhook), errors.Is(err, ErrUnknownWebhookEvent),
				errors.Is(err, ErrUnknownCheckout), errors.Is(err, ErrWebhookMismatch), errors.Is(err, ErrCheckoutExpired),
				errors.Is(err, ErrSubscriptionNotFound), errors.Is(err, ErrSubscriptionNotRenewable):
				return nil, huma.Error422UnprocessableEntity(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("billing webhook store unavailable")
			}
		}
		out := &struct {
			Body struct {
				WasDuplicate bool             `json:"wasDuplicate"`
				Subscription SubscriptionView `json:"subscription"`
			}
		}{}
		out.Body.WasDuplicate = dup
		out.Body.Subscription = sub
		return out, nil
	})

	renewOp := huma.Operation{
		OperationID: "billing-toggle-renew",
		Method:      http.MethodPatch,
		Path:        "/api/v1/billing/subscription/renew",
		Summary:     "Subscription changes are unavailable",
		Security:    parentAuthSecurity,
		Tags:        []string{"Billing"},
	}
	if !h.opts.BillingHTTPReviewed {
		renewOp.DefaultStatus = http.StatusServiceUnavailable
		renewOp.Errors = []int{http.StatusServiceUnavailable}
	}
	huma.Register(api, renewOp, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			AutoRenew bool `json:"autoRenew"`
		}
	}) (*struct{ Body SubscriptionView }, error) {
		if !h.opts.BillingHTTPReviewed || !h.svc.IsBillingEnabled() {
			return nil, huma.Error503ServiceUnavailable("subscription changes are unavailable")
		}
		p, _, err := h.resolveParentPrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.requireParentReauth(ctx, p); err != nil {
			return nil, err
		}
		sub, err := h.svc.SetAutoRenewCtx(ctx, p.ID, string(p.Role), in.Body.AutoRenew)
		if err != nil {
			switch {
			case errors.Is(err, ErrParentGateRequired):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrSubscriptionNotRenewable):
				return nil, huma.Error422UnprocessableEntity(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("subscription store unavailable")
			}
		}
		return &struct{ Body SubscriptionView }{Body: sub}, nil
	})

	exportOp := huma.Operation{
		OperationID: "privacy-export",
		Method:      http.MethodGet,
		Path:        "/api/v1/privacy/export",
		Summary:     "Privacy export is unavailable",
		Security:    parentAuthSecurity,
		Tags:        []string{"Privacy"},
	}
	if !h.opts.PrivacyHTTPReviewed {
		exportOp.DefaultStatus = http.StatusServiceUnavailable
		exportOp.Errors = []int{http.StatusServiceUnavailable}
	}
	huma.Register(api, exportOp, func(ctx context.Context, in *struct {
		AuthIn
		OTPCode string `header:"X-Parent-OTP"`
	}) (*struct{ Body PrivacyExportBundle }, error) {
		if !h.opts.PrivacyHTTPReviewed {
			return nil, huma.Error503ServiceUnavailable("privacy export is unavailable")
		}
		p, _, err := h.resolveParentPrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.requireParentReauth(ctx, p); err != nil {
			return nil, err
		}
		bundle, err := h.svc.ExportPrivacyDataCtx(ctx, p, PrivacyExportRequest{OTPCode: in.OTPCode})
		if err != nil {
			switch {
			case errors.Is(err, ErrParentGateRequired), errors.Is(err, ErrUnauthorizedPrivacyAction), errors.Is(err, ErrOTPRequired):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrAccountNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("privacy export store unavailable")
			}
		}
		return &struct{ Body PrivacyExportBundle }{Body: bundle}, nil
	})

	erasureOp := huma.Operation{
		OperationID: "privacy-erasure",
		Method:      http.MethodDelete,
		Path:        "/api/v1/privacy/erasure",
		Summary:     "Account erasure is unavailable",
		Security:    parentAuthSecurity,
		Tags:        []string{"Privacy"},
	}
	if !h.opts.PrivacyHTTPReviewed {
		erasureOp.DefaultStatus = http.StatusServiceUnavailable
		erasureOp.Errors = []int{http.StatusServiceUnavailable}
	}
	huma.Register(api, erasureOp, func(ctx context.Context, in *struct {
		AuthIn
		OTPCode string `header:"X-Parent-OTP"`
	}) (*struct{ Body ErasureReceipt }, error) {
		if !h.opts.PrivacyHTTPReviewed {
			return nil, huma.Error503ServiceUnavailable("account erasure is unavailable")
		}
		p, _, err := h.resolveParentPrincipal(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.requireParentReauth(ctx, p); err != nil {
			return nil, err
		}
		rec, err := h.svc.EraseAccountDataCtx(ctx, p, ErasureRequest{OTPCode: in.OTPCode})
		if err != nil {
			switch {
			case errors.Is(err, ErrParentGateRequired), errors.Is(err, ErrUnauthorizedPrivacyAction), errors.Is(err, ErrOTPRequired):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrAccountNotFound):
				return nil, huma.Error404NotFound(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("account erasure store unavailable")
			}
		}
		return &struct{ Body ErasureReceipt }{Body: rec}, nil
	})
}
