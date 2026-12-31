package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
)

const (
	AccessCookieName  = "pl_access"
	RefreshCookieName = "pl_refresh"
)

type ctxKey struct{}

type Handler struct {
	svc *Service
	cfg config.Config
}

func NewHandler(svc *Service, cfg config.Config) *Handler {
	return &Handler{svc: svc, cfg: cfg}
}

type loginInput struct {
	Body struct {
		Identifier string `json:"identifier" minLength:"1" doc:"Student Login ID, Parent Email, or Parent Phone"`
		Password   string `json:"password" minLength:"1" doc:"Account password"`
	}
}

type authOutput struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
	Body      struct {
		User Principal `json:"user"`
	}
}

type meInput struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}

type refreshInput struct {
	CookieRefresh string `cookie:"pl_refresh"`
}

type logoutInput struct {
	CookieRefresh string `cookie:"pl_refresh"`
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}

type logoutOutput struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
	Body      struct {
		OK bool `json:"ok"`
	}
}

type otpRequestOutput struct {
	Body struct {
		Sent    bool   `json:"sent"`
		DevCode string `json:"devCode,omitempty" doc:"Populated only when OTP_DEV_ECHO=true in non-production environments"`
	}
}

type otpVerifyInput struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Body          struct {
		Code string `json:"code" minLength:"6" maxLength:"6"`
	}
}

type otpVerifyOutput struct {
	Body struct {
		Verified bool `json:"verified"`
	}
}

type liveFeedOutput struct {
	Body struct {
		Items []LiveFeedItem `json:"items"`
	}
}

type registerInput struct {
	Body RegisterParentInput
}

type registerOutput struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
	Body      struct {
		User          Principal  `json:"user"`
		Child         *Principal `json:"child,omitempty"`
		SessionIssued bool       `json:"sessionIssued"`
	}
}

type privacyConsentInput struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Body          struct {
		ParentID             string `json:"parentId" maxLength:"64" doc:"Parent the form was shown to; refused with 409 when another account is signed in"`
		PrivacyNoticeVersion string `json:"privacyNoticeVersion,omitempty" maxLength:"32" doc:"Version of the notice the parent has read; anything but the current one is refused with 412"`
		Locale               string `json:"locale" enum:"en,id" doc:"Language the notice was read in"`
	}
}

type passwordResetRequestInput struct {
	Body struct {
		Email string `json:"email" minLength:"3" maxLength:"254" doc:"Registered account email"`
	}
}

type passwordResetRequestOutput struct {
	Body struct {
		Sent    bool   `json:"sent"`
		DevCode string `json:"devCode,omitempty" doc:"Populated only when OTP_DEV_ECHO=true in non-production environments"`
	}
}

type passwordResetConfirmInput struct {
	Body struct {
		Email       string `json:"email" minLength:"3" maxLength:"254"`
		Code        string `json:"code" minLength:"6" maxLength:"6"`
		NewPassword string `json:"newPassword" doc:"New password (8-72 bytes; validated server-side without echoing)"`
	}
}

type okOutput struct {
	Body struct {
		OK bool `json:"ok"`
	}
}

type lockOutput struct {
	Body struct {
		Locked bool `json:"locked"`
	}
}

type reauthInput struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Body          struct {
		Password string `json:"password" minLength:"1" doc:"Parent account password"`
	}
}

type reauthOutput struct {
	Body struct {
		Verified        bool   `json:"verified"`
		ReauthExpiresAt string `json:"reauthExpiresAt"`
	}
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	// Register OpenAPI 3.1 Security Schemes
	oapi := api.OpenAPI()
	if oapi.Components == nil {
		oapi.Components = &huma.Components{}
	}
	if oapi.Components.SecuritySchemes == nil {
		oapi.Components.SecuritySchemes = map[string]*huma.SecurityScheme{}
	}
	oapi.Components.SecuritySchemes["bearerAuth"] = &huma.SecurityScheme{
		Type:         "http",
		Scheme:       "bearer",
		BearerFormat: "JWT",
	}
	oapi.Components.SecuritySchemes["accessCookie"] = &huma.SecurityScheme{
		Type: "apiKey",
		In:   "cookie",
		Name: AccessCookieName,
	}
	oapi.Components.SecuritySchemes["refreshCookie"] = &huma.SecurityScheme{
		Type: "apiKey",
		In:   "cookie",
		Name: RefreshCookieName,
	}

	huma.Register(api, huma.Operation{
		OperationID: "auth-login",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/login",
		Summary:     "Authenticate a Student, Parent, Teacher, or Admin account",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, in *loginInput) (*authOutput, error) {
		principal, pair, err := h.svc.Login(ctx, in.Body.Identifier, in.Body.Password)
		if err != nil {
			switch {
			case errors.Is(err, ErrLoginRateLimited):
				return nil, huma.Error429TooManyRequests("too many login attempts; please try again later")
			case errors.Is(err, ErrInvalidCredentials):
				return nil, huma.Error401Unauthorized("invalid login credentials")
			default:
				return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
			}
		}
		out := &authOutput{SetCookie: h.buildAuthCookies(pair)}
		out.Body.User = *principal
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-refresh",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/refresh",
		Summary:     "Rotate access and refresh cookies (one-time refresh token consumption)",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"refreshCookie": {}}},
	}, func(ctx context.Context, in *refreshInput) (*authOutput, error) {
		if in.CookieRefresh == "" {
			return nil, huma.Error401Unauthorized("missing refresh cookie")
		}
		principal, pair, err := h.svc.Refresh(ctx, in.CookieRefresh)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("invalid or already-consumed refresh token")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		out := &authOutput{SetCookie: h.buildAuthCookies(pair)}
		out.Body.User = *principal
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-logout",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/logout",
		Summary:     "Revoke refresh token and clear session cookies",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, in *logoutInput) (*logoutOutput, error) {
		if err := h.svc.RevokeSession(ctx, in.CookieRefresh, in.CookieAccess, in.Authorization); err != nil {
			return nil, huma.Error503ServiceUnavailable("unable to revoke session; please try again")
		}
		out := &logoutOutput{SetCookie: h.clearAuthCookies()}
		out.Body.OK = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-me",
		Method:      http.MethodGet,
		Path:        "/api/v1/auth/me",
		Summary:     "Return current authenticated profile",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *meInput) (*authOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		out := &authOutput{}
		out.Body.User = *p
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-lock",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/lock",
		Summary:     "Lock the current parent browser session server-side until password reauthentication",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *meInput) (*lockOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		if err := h.svc.LockParentSession(ctx, *p); err != nil {
			switch {
			case errors.Is(err, ErrForbidden):
				return nil, huma.Error403Forbidden("parent role required")
			case errors.Is(err, ErrInvalidCredentials):
				return nil, huma.Error401Unauthorized("unauthenticated")
			default:
				return nil, huma.Error503ServiceUnavailable("unable to lock session")
			}
		}
		out := &lockOutput{}
		out.Body.Locked = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-reauthenticate",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/reauthenticate",
		Summary:     "Reauthenticate the current parent session with their password to unlock and renew sensitive action access",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *reauthInput) (*reauthOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		exp, err := h.svc.ReauthenticateParent(ctx, *p, in.Body.Password)
		if err != nil {
			switch {
			case errors.Is(err, ErrForbidden):
				return nil, huma.Error403Forbidden("parent role required")
			case errors.Is(err, ErrLoginRateLimited):
				return nil, huma.Error429TooManyRequests("too many reauthentication attempts; please try again later")
			case errors.Is(err, ErrInvalidCredentials):
				return nil, huma.Error401Unauthorized("invalid password")
			case errors.Is(err, ErrSessionLocked):
				return nil, huma.Error403Forbidden("parent session was locked again; please retry")
			default:
				return nil, huma.Error503ServiceUnavailable("reauthentication service temporarily unavailable")
			}
		}
		out := &reauthOutput{}
		out.Body.Verified = true
		out.Body.ReauthExpiresAt = exp.UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-otp-request",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/otp/request",
		Summary:     "Request a 6-digit Parent OTP security code",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *meInput) (*otpRequestOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		code, err := h.svc.RequestParentOTP(ctx, *p)
		if err != nil {
			switch {
			case errors.Is(err, ErrForbidden):
				return nil, huma.Error403Forbidden("parent or staff role required")
			case errors.Is(err, ErrSessionLocked):
				return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
			case errors.Is(err, ErrOTPDeliveryUnavailable):
				return nil, huma.Error503ServiceUnavailable("otp delivery service is not configured")
			default:
				return nil, huma.Error503ServiceUnavailable("otp service temporarily unavailable")
			}
		}
		out := &otpRequestOutput{}
		out.Body.Sent = true
		if h.cfg.OTPDevEcho && !strings.EqualFold(h.cfg.AppEnv, "production") {
			out.Body.DevCode = code
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-otp-verify",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/otp/verify",
		Summary:     "Verify a 6-digit Parent OTP code (rate limited)",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *otpVerifyInput) (*otpVerifyOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		if err := h.svc.VerifyParentOTP(ctx, *p, in.Body.Code); err != nil {
			switch {
			case errors.Is(err, ErrForbidden):
				return nil, huma.Error403Forbidden("parent or staff role required")
			case errors.Is(err, ErrSessionLocked):
				return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
			case errors.Is(err, ErrOTPRateLimited):
				return nil, huma.Error429TooManyRequests("too many otp attempts; try again in 15 minutes")
			case errors.Is(err, ErrOTPInvalid):
				return nil, huma.Error400BadRequest("invalid or expired otp code")
			default:
				return nil, huma.Error503ServiceUnavailable("otp verification service temporarily unavailable")
			}
		}
		out := &otpVerifyOutput{}
		out.Body.Verified = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-live-feed",
		Method:      http.MethodGet,
		Path:        "/api/v1/auth/live-feed",
		Summary:     "Anonymized recent Star Points submissions for the login page ticker",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, _ *struct{}) (*liveFeedOutput, error) {
		items, err := h.svc.LiveFeed(ctx, 10)
		if err != nil {
			return nil, huma.Error500InternalServerError("failed to load live feed")
		}
		out := &liveFeedOutput{}
		out.Body.Items = items
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-register",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/register",
		Summary:     "Register a new Parent account (with optional first child profile) and sign in",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, in *registerInput) (*registerOutput, error) {
		result, pair, err := h.svc.RegisterParent(ctx, in.Body)
		if err != nil {
			if errors.Is(err, ErrSessionIssueFailed) && result != nil {
				out := &registerOutput{}
				out.Body.User = result.Parent
				out.Body.Child = result.Child
				out.Body.SessionIssued = false
				return out, nil
			}
			switch {
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrPrivacyNoticeOutdated):
				return nil, huma.Error412PreconditionFailed(err.Error())
			case errors.Is(err, ErrEmailAlreadyExists):
				return nil, huma.Error409Conflict("email is already registered")
			case errors.Is(err, ErrLoginIDAlreadyExists):
				return nil, huma.Error409Conflict("student login id is already taken")
			case errors.Is(err, ErrRegisterRateLimited):
				return nil, huma.Error429TooManyRequests("too many registration attempts; please try again later")
			default:
				return nil, huma.Error503ServiceUnavailable("registration service temporarily unavailable")
			}
		}
		out := &registerOutput{SetCookie: h.buildAuthCookies(pair)}
		out.Body.User = result.Parent
		out.Body.Child = result.Child
		out.Body.SessionIssued = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-privacy-consent",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/privacy-consent",
		Summary:     "Record that the signed-in parent agrees to the current privacy notice",
		Tags:        []string{"Auth"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *privacyConsentInput) (*okOutput, error) {
		p, err := h.authenticateToken(ctx, in.CookieAccess, in.Authorization)
		if err != nil {
			if errors.Is(err, ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("unauthenticated")
			}
			return nil, huma.Error503ServiceUnavailable("authentication service temporarily unavailable")
		}
		if err := h.svc.AcceptPrivacyNotice(ctx, *p, in.Body.ParentID, in.Body.PrivacyNoticeVersion, in.Body.Locale); err != nil {
			switch {
			case errors.Is(err, ErrForbidden):
				return nil, huma.Error403Forbidden("parent role required")
			case errors.Is(err, ErrSessionLocked):
				return nil, huma.Error403Forbidden("parent session locked; password reauthentication required")
			case errors.Is(err, ErrConsentAccountChanged):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrPrivacyNoticeOutdated):
				return nil, huma.Error412PreconditionFailed(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("consent could not be saved; please try again")
			}
		}
		out := &okOutput{}
		out.Body.OK = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-password-reset-request",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/password-reset/request",
		Summary:     "Request a 6-digit password reset code sent to the account's registered email",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, in *passwordResetRequestInput) (*passwordResetRequestOutput, error) {
		code, err := h.svc.RequestPasswordReset(ctx, in.Body.Email)
		if err != nil {
			switch {
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrPasswordResetRateLimited):
				return nil, huma.Error429TooManyRequests("too many password reset requests; please try again later")
			case errors.Is(err, ErrOTPDeliveryUnavailable):
				return nil, huma.Error503ServiceUnavailable("password reset delivery service is not configured")
			default:
				return nil, huma.Error503ServiceUnavailable("password reset service temporarily unavailable")
			}
		}
		out := &passwordResetRequestOutput{}
		out.Body.Sent = true
		if code != "" && h.cfg.OTPDevEcho && !strings.EqualFold(h.cfg.AppEnv, "production") {
			out.Body.DevCode = code
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "auth-password-reset-confirm",
		Method:      http.MethodPost,
		Path:        "/api/v1/auth/password-reset/confirm",
		Summary:     "Confirm a 6-digit password reset code and set a new account password",
		Tags:        []string{"Auth"},
	}, func(ctx context.Context, in *passwordResetConfirmInput) (*okOutput, error) {
		if err := h.svc.ConfirmPasswordReset(ctx, in.Body.Email, in.Body.Code, in.Body.NewPassword); err != nil {
			switch {
			case errors.Is(err, ErrInvalidInput):
				return nil, huma.Error400BadRequest(err.Error())
			case errors.Is(err, ErrPasswordResetInvalid):
				return nil, huma.Error400BadRequest("invalid or expired password reset code")
			case errors.Is(err, ErrPasswordResetRateLimited):
				return nil, huma.Error429TooManyRequests("too many password reset attempts; try again in 15 minutes")
			default:
				return nil, huma.Error503ServiceUnavailable("password reset service temporarily unavailable")
			}
		}
		out := &okOutput{}
		out.Body.OK = true
		return out, nil
	})
}

func (h *Handler) authenticateToken(ctx context.Context, cookieTok, authHeader string) (*Principal, error) {
	tok := cookieTok
	if tok == "" && strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		tok = strings.TrimSpace(authHeader[7:])
	}
	if tok == "" {
		return nil, ErrInvalidCredentials
	}
	return h.svc.ResolvePrincipal(ctx, tok)
}

func (h *Handler) cookieSameSite() http.SameSite {
	switch strings.ToLower(strings.TrimSpace(h.cfg.CookieSameSite)) {
	case "none":
		return http.SameSiteNoneMode
	case "strict":
		return http.SameSiteStrictMode
	default:
		return http.SameSiteLaxMode
	}
}

func (h *Handler) buildAuthCookies(pair TokenPair) []http.Cookie {
	sameSite := h.cookieSameSite()
	return []http.Cookie{
		{
			Name:     AccessCookieName,
			Value:    pair.AccessToken,
			Path:     "/",
			Domain:   h.cfg.CookieDomain,
			MaxAge:   int(h.cfg.JWTAccessTTL.Seconds()),
			HttpOnly: true,
			Secure:   h.cfg.CookieSecure,
			SameSite: sameSite,
		},
		{
			Name:     RefreshCookieName,
			Value:    pair.RefreshToken,
			Path:     "/api/v1/auth",
			Domain:   h.cfg.CookieDomain,
			MaxAge:   int(h.cfg.JWTRefreshTTL.Seconds()),
			HttpOnly: true,
			Secure:   h.cfg.CookieSecure,
			SameSite: sameSite,
		},
	}
}

func (h *Handler) clearAuthCookies() []http.Cookie {
	past := time.Unix(0, 0)
	sameSite := h.cookieSameSite()
	return []http.Cookie{
		{
			Name:     AccessCookieName,
			Value:    "",
			Path:     "/",
			Domain:   h.cfg.CookieDomain,
			Expires:  past,
			MaxAge:   -1,
			HttpOnly: true,
			Secure:   h.cfg.CookieSecure,
			SameSite: sameSite,
		},
		{
			Name:     RefreshCookieName,
			Value:    "",
			Path:     "/api/v1/auth",
			Domain:   h.cfg.CookieDomain,
			Expires:  past,
			MaxAge:   -1,
			HttpOnly: true,
			Secure:   h.cfg.CookieSecure,
			SameSite: sameSite,
		},
	}
}

func PrincipalFromContext(ctx context.Context) (*Principal, bool) {
	p, ok := ctx.Value(ctxKey{}).(*Principal)
	return p, ok
}
