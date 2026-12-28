package auth

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
)

const (
	maxOTPAttempts   = 5
	maxLoginAttempts = 10
	otpTTL           = 5 * time.Minute
	otpWindow        = 15 * time.Minute
	loginWindow      = 15 * time.Minute
)

var (
	otpVerifyScript = redis.NewScript(`
if redis.call("GET", KEYS[1]) == ARGV[1] then
	redis.call("DEL", KEYS[1], KEYS[2])
	return 1
end
return 0
`)
	incrWithWindowScript = redis.NewScript(`
local c = redis.call("INCR", KEYS[1])
if c == 1 then
	redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
return c
`)
	rotateRefreshScript = redis.NewScript(`
if #KEYS >= 3 and redis.call("EXISTS", KEYS[3]) == 1 then
	return 0
end
local cur = redis.call("GET", KEYS[1])
if not cur or cur == "" then
	return 0
end
redis.call("DEL", KEYS[1])
redis.call("PSETEX", KEYS[2], ARGV[1], ARGV[2])
return 1
`)
)

// OTPDeliverer dispatches 6-digit Parent OTP challenges via email/SMS/WhatsApp in production.
type OTPDeliverer interface {
	SendOTP(ctx context.Context, principal Principal, code string) error
}

type TokenClaims struct {
	Role      Role   `json:"role"`
	TokenType string `json:"typ"`
	SessionID string `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

type TokenPair struct {
	AccessToken  string
	RefreshToken string
}

type otpMemoryEntry struct {
	code        string
	expiresAt   time.Time
	attempts    int
	windowEnds  time.Time
	lockedUntil time.Time
}

type loginAttemptEntry struct {
	count      int
	windowEnds time.Time
}

type Service struct {
	cfg       config.Config
	store     Store
	rdb       *redis.Client
	logger    *slog.Logger
	deliverer OTPDeliverer

	mu             sync.Mutex
	memOTPs        map[string]*otpMemoryEntry
	memRefreshJTIs map[string]time.Time
	memRevokedSIDs map[string]time.Time
	memLoginTries  map[string]*loginAttemptEntry
	nowClock       func() time.Time
}

func NewService(cfg config.Config, store Store, rdb *redis.Client, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{
		cfg:            cfg,
		store:          store,
		rdb:            rdb,
		logger:         logger,
		memOTPs:        make(map[string]*otpMemoryEntry),
		memRefreshJTIs: make(map[string]time.Time),
		memRevokedSIDs: make(map[string]time.Time),
		memLoginTries:  make(map[string]*loginAttemptEntry),
		nowClock:       time.Now,
	}
}

func (s *Service) SetOTPDeliverer(d OTPDeliverer) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deliverer = d
}

func randomHexID(numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func (s *Service) checkAndRecordLoginAttempt(ctx context.Context, key string) error {
	if s.rdb != nil {
		rKey := "auth:login_attempts:" + key
		count, err := incrWithWindowScript.Run(ctx, s.rdb, []string{rKey}, loginWindow.Milliseconds()).Int64()
		if err != nil {
			return err
		}
		if count > maxLoginAttempts {
			return ErrLoginRateLimited
		}
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	e, ok := s.memLoginTries[key]
	if !ok || now.After(e.windowEnds) {
		e = &loginAttemptEntry{count: 0, windowEnds: now.Add(loginWindow)}
		s.memLoginTries[key] = e
	}
	e.count++
	if e.count > maxLoginAttempts {
		return ErrLoginRateLimited
	}
	return nil
}

func (s *Service) clearLoginAttempts(ctx context.Context, key string) {
	if s.rdb != nil {
		_ = s.rdb.Del(ctx, "auth:login_attempts:"+key).Err()
		return
	}
	s.mu.Lock()
	delete(s.memLoginTries, key)
	s.mu.Unlock()
}

func (s *Service) Login(ctx context.Context, identifier, password string) (*Principal, TokenPair, error) {
	normID := strings.ToLower(strings.TrimSpace(identifier))
	if normID == "" || s.store == nil {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	if err := s.checkAndRecordLoginAttempt(ctx, normID); err != nil {
		if errors.Is(err, ErrLoginRateLimited) {
			return nil, TokenPair{}, ErrLoginRateLimited
		}
		return nil, TokenPair{}, err
	}

	rec, err := s.store.FindByIdentifier(ctx, identifier)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, TokenPair{}, ErrInvalidCredentials
		}
		return nil, TokenPair{}, err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(rec.PasswordHash), []byte(password)); err != nil {
		return nil, TokenPair{}, ErrInvalidCredentials
	}

	s.clearLoginAttempts(ctx, normID)
	pair, err := s.issueTokens(ctx, rec.Principal)
	if err != nil {
		return nil, TokenPair{}, err
	}
	return &rec.Principal, pair, nil
}

func effectiveSessionID(claims *TokenClaims) string {
	if claims == nil {
		return ""
	}
	if claims.SessionID != "" {
		return claims.SessionID
	}
	if claims.TokenType == "refresh" && claims.ID != "" {
		return "legacy:" + claims.ID
	}
	return ""
}

func (s *Service) Refresh(ctx context.Context, refreshToken string) (*Principal, TokenPair, error) {
	claims, err := s.ParseToken(refreshToken, "refresh")
	if err != nil || claims.ID == "" {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	if s.store == nil {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	sid := effectiveSessionID(claims)
	if revoked, err := s.isSessionRevoked(ctx, sid); err != nil {
		return nil, TokenPair{}, err
	} else if revoked {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	if err := s.hasRefreshJTI(ctx, claims.ID); err != nil {
		return nil, TokenPair{}, err
	}
	p, err := s.store.FindByIDAndRole(ctx, claims.Subject, claims.Role)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, TokenPair{}, ErrInvalidCredentials
		}
		return nil, TokenPair{}, err
	}
	pair, newJTI, refreshExp, err := s.mintTokenPairWithSession(*p, sid)
	if err != nil {
		return nil, TokenPair{}, err
	}
	if err := s.rotateRefreshJTI(ctx, claims.ID, newJTI, sid, p.ID, refreshExp); err != nil {
		return nil, TokenPair{}, err
	}
	return p, pair, nil
}

// RevokeRefreshToken revokes the refresh JTI and its session family.
func (s *Service) RevokeRefreshToken(ctx context.Context, refreshToken string) {
	_ = s.RevokeSession(ctx, refreshToken, "", "")
}

// RevokeSession revokes the supplied refresh JTI and marks the session ID (sid)
// extracted from any valid-signature refresh/access/bearer token as revoked so
// an in-flight refresh that already rotated on the server cannot leave behind
// usable credentials after logout (CWE-362). Legacy refresh tokens without sid
// derive a deterministic family id ("legacy:<jti>"). Durable store failures are
// returned so callers can fail closed with HTTP 503.
func (s *Service) RevokeSession(ctx context.Context, refreshToken, accessToken, authHeader string) error {
	var errs []error
	seenSIDs := make(map[string]bool)
	revokeSID := func(sid string) {
		if sid == "" || seenSIDs[sid] {
			return
		}
		seenSIDs[sid] = true
		if err := s.revokeSessionID(ctx, sid); err != nil {
			errs = append(errs, err)
		}
	}

	if refreshToken != "" {
		if claims, err := s.parseTokenAllowExpired(refreshToken, "refresh"); err == nil {
			if claims.ID != "" {
				if s.rdb != nil {
					if err := s.rdb.Del(ctx, "auth:rt:"+claims.ID).Err(); err != nil {
						errs = append(errs, fmt.Errorf("delete refresh jti: %w", err))
					}
				} else {
					s.mu.Lock()
					delete(s.memRefreshJTIs, claims.ID)
					s.mu.Unlock()
				}
			}
			revokeSID(effectiveSessionID(claims))
		}
	}
	if accessToken != "" {
		if claims, err := s.parseTokenAllowExpired(accessToken, "access"); err == nil {
			revokeSID(claims.SessionID)
		}
	}
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(authHeader)), "bearer ") {
		bearer := strings.TrimSpace(strings.TrimSpace(authHeader)[7:])
		if bearer != "" {
			if claims, err := s.parseTokenAllowExpired(bearer, "access"); err == nil {
				revokeSID(claims.SessionID)
			}
		}
	}
	return errors.Join(errs...)
}

func (s *Service) revokeSessionID(ctx context.Context, sid string) error {
	ttl := s.cfg.JWTRefreshTTL
	if s.cfg.JWTAccessTTL > ttl {
		ttl = s.cfg.JWTAccessTTL
	}
	if ttl < time.Minute {
		ttl = time.Minute
	}
	if s.rdb != nil {
		if err := s.rdb.Set(ctx, "auth:revoked_sid:"+sid, "1", ttl).Err(); err != nil {
			return fmt.Errorf("revoke session id: %w", err)
		}
		return nil
	}
	s.mu.Lock()
	s.memRevokedSIDs[sid] = s.nowClock().Add(ttl)
	s.mu.Unlock()
	return nil
}

func (s *Service) isSessionRevoked(ctx context.Context, sid string) (bool, error) {
	if sid == "" {
		return false, nil
	}
	if s.rdb != nil {
		exists, err := s.rdb.Exists(ctx, "auth:revoked_sid:"+sid).Result()
		if err != nil {
			return false, err
		}
		return exists > 0, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	exp, ok := s.memRevokedSIDs[sid]
	if !ok {
		return false, nil
	}
	if s.nowClock().After(exp) {
		delete(s.memRevokedSIDs, sid)
		return false, nil
	}
	return true, nil
}

func (s *Service) hasRefreshJTI(ctx context.Context, jti string) error {
	if s.rdb != nil {
		exists, err := s.rdb.Exists(ctx, "auth:rt:"+jti).Result()
		if err != nil {
			return err
		}
		if exists == 0 {
			return ErrInvalidCredentials
		}
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	exp, ok := s.memRefreshJTIs[jti]
	if !ok {
		return ErrInvalidCredentials
	}
	if s.nowClock().After(exp) {
		delete(s.memRefreshJTIs, jti)
		return ErrInvalidCredentials
	}
	return nil
}

func (s *Service) rotateRefreshJTI(ctx context.Context, oldJTI, newJTI, sid, principalID string, refreshExp time.Time) error {
	if s.rdb != nil {
		keys := []string{"auth:rt:" + oldJTI, "auth:rt:" + newJTI}
		if sid != "" {
			keys = append(keys, "auth:revoked_sid:"+sid)
		}
		swapped, err := rotateRefreshScript.Run(
			ctx,
			s.rdb,
			keys,
			s.cfg.JWTRefreshTTL.Milliseconds(),
			principalID,
		).Int64()
		if err != nil {
			return fmt.Errorf("rotate refresh token: %w", err)
		}
		if swapped != 1 {
			return ErrInvalidCredentials
		}
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if sid != "" {
		if exp, revoked := s.memRevokedSIDs[sid]; revoked {
			if !s.nowClock().After(exp) {
				return ErrInvalidCredentials
			}
			delete(s.memRevokedSIDs, sid)
		}
	}
	exp, ok := s.memRefreshJTIs[oldJTI]
	if !ok || s.nowClock().After(exp) {
		delete(s.memRefreshJTIs, oldJTI)
		return ErrInvalidCredentials
	}
	delete(s.memRefreshJTIs, oldJTI)
	s.memRefreshJTIs[newJTI] = refreshExp
	return nil
}

func (s *Service) ResolvePrincipal(ctx context.Context, accessToken string) (*Principal, error) {
	claims, err := s.ParseToken(accessToken, "access")
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	if revoked, err := s.isSessionRevoked(ctx, claims.SessionID); err != nil {
		return nil, err
	} else if revoked {
		return nil, ErrInvalidCredentials
	}
	if s.store == nil {
		return &Principal{ID: claims.Subject, Role: claims.Role}, nil
	}
	p, err := s.store.FindByIDAndRole(ctx, claims.Subject, claims.Role)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}
	return p, nil
}

// LookupStudentTimezone returns the authoritative configured timezone for a student,
// or an empty string if the store is unconfigured or the student cannot be found.
func (s *Service) LookupStudentTimezone(ctx context.Context, studentID string) string {
	if s == nil || s.store == nil || strings.TrimSpace(studentID) == "" {
		return ""
	}
	p, err := s.store.FindByIDAndRole(ctx, studentID, RoleStudent)
	if err != nil || p == nil {
		return ""
	}
	return strings.TrimSpace(p.Timezone)
}

func (s *Service) mintTokenPair(p Principal) (TokenPair, string, time.Time, error) {
	return s.mintTokenPairWithSession(p, "")
}

func (s *Service) mintTokenPairWithSession(p Principal, sid string) (TokenPair, string, time.Time, error) {
	now := s.nowClock().UTC()
	if sid == "" {
		var err error
		sid, err = randomHexID(16)
		if err != nil {
			return TokenPair{}, "", time.Time{}, fmt.Errorf("generate session id: %w", err)
		}
	}
	jti, err := randomHexID(16)
	if err != nil {
		return TokenPair{}, "", time.Time{}, fmt.Errorf("generate refresh jti: %w", err)
	}
	refreshExp := now.Add(s.cfg.JWTRefreshTTL)

	accessClaims := TokenClaims{
		Role:      p.Role,
		TokenType: "access",
		SessionID: sid,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   p.ID,
			Issuer:    "planetlogi-api",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.cfg.JWTAccessTTL)),
		},
	}
	refreshClaims := TokenClaims{
		Role:      p.Role,
		TokenType: "refresh",
		SessionID: sid,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			Subject:   p.ID,
			Issuer:    "planetlogi-api",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(refreshExp),
		},
	}

	accessTok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, accessClaims).SignedString([]byte(s.cfg.JWTAccessSecret))
	if err != nil {
		return TokenPair{}, "", time.Time{}, fmt.Errorf("sign access token: %w", err)
	}
	refreshTok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims).SignedString([]byte(s.cfg.JWTRefreshSecret))
	if err != nil {
		return TokenPair{}, "", time.Time{}, fmt.Errorf("sign refresh token: %w", err)
	}
	return TokenPair{AccessToken: accessTok, RefreshToken: refreshTok}, jti, refreshExp, nil
}

func (s *Service) issueTokens(ctx context.Context, p Principal) (TokenPair, error) {
	pair, jti, refreshExp, err := s.mintTokenPair(p)
	if err != nil {
		return TokenPair{}, err
	}
	if s.rdb != nil {
		if err := s.rdb.Set(ctx, "auth:rt:"+jti, p.ID, s.cfg.JWTRefreshTTL).Err(); err != nil {
			return TokenPair{}, fmt.Errorf("persist refresh token: %w", err)
		}
	} else {
		s.mu.Lock()
		s.memRefreshJTIs[jti] = refreshExp
		s.mu.Unlock()
	}
	return pair, nil
}

func (s *Service) ParseToken(raw, expectedType string) (*TokenClaims, error) {
	return s.parseToken(raw, expectedType, false)
}

func (s *Service) parseTokenAllowExpired(raw, expectedType string) (*TokenClaims, error) {
	return s.parseToken(raw, expectedType, true)
}

func (s *Service) parseToken(raw, expectedType string, allowExpired bool) (*TokenClaims, error) {
	secret := s.cfg.JWTAccessSecret
	if expectedType == "refresh" {
		secret = s.cfg.JWTRefreshSecret
	}
	opts := make([]jwt.ParserOption, 0, 1)
	if allowExpired {
		opts = append(opts, jwt.WithoutClaimsValidation())
	}
	parsed, err := jwt.ParseWithClaims(raw, &TokenClaims{}, func(token *jwt.Token) (any, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return []byte(secret), nil
	}, opts...)
	if err != nil || !parsed.Valid {
		return nil, ErrInvalidCredentials
	}
	claims, ok := parsed.Claims.(*TokenClaims)
	if !ok || claims.TokenType != expectedType || claims.Subject == "" {
		return nil, ErrInvalidCredentials
	}
	return claims, nil
}

// RequestParentOTP issues a 6-digit OTP restricted strictly to non-student adult roles.
// Re-issuing a code NEVER resets the 15-minute failed-attempt counter.
func (s *Service) RequestParentOTP(ctx context.Context, p Principal) (string, error) {
	if !HasAllowedRole(p.Role, RoleParent, RoleTeacher, RoleSchoolAdmin, RoleAdmin) {
		return "", ErrForbidden
	}

	s.mu.Lock()
	deliverer := s.deliverer
	s.mu.Unlock()

	isDevEchoAllowed := s.cfg.OTPDevEcho && !strings.EqualFold(s.cfg.AppEnv, "production")
	if deliverer == nil && !isDevEchoAllowed {
		return "", ErrOTPDeliveryUnavailable
	}

	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", fmt.Errorf("generate otp: %w", err)
	}
	code := fmt.Sprintf("%06d", n.Int64())

	if s.rdb != nil {
		key := "otp:code:" + p.ID
		if err := s.rdb.Set(ctx, key, code, otpTTL).Err(); err != nil {
			return "", fmt.Errorf("store otp in redis: %w", err)
		}
	} else {
		s.mu.Lock()
		now := s.nowClock()
		existing, ok := s.memOTPs[p.ID]
		if !ok {
			existing = &otpMemoryEntry{}
			s.memOTPs[p.ID] = existing
		}
		existing.code = code
		existing.expiresAt = now.Add(otpTTL)
		s.mu.Unlock()
	}

	if deliverer != nil {
		if err := deliverer.SendOTP(ctx, p, code); err != nil {
			return "", fmt.Errorf("deliver otp: %w", err)
		}
	}
	return code, nil
}

// VerifyParentOTP checks a 6-digit OTP and enforces max 5 attempts per 15-minute window.
func (s *Service) VerifyParentOTP(ctx context.Context, p Principal, submittedCode string) error {
	if !HasAllowedRole(p.Role, RoleParent, RoleTeacher, RoleSchoolAdmin, RoleAdmin) {
		return ErrForbidden
	}

	if s.rdb != nil {
		attemptKey := "otp:attempts:" + p.ID
		codeKey := "otp:code:" + p.ID
		attempts, err := incrWithWindowScript.Run(ctx, s.rdb, []string{attemptKey}, otpWindow.Milliseconds()).Int64()
		if err != nil {
			return fmt.Errorf("check otp attempts: %w", err)
		}
		if attempts > maxOTPAttempts {
			return ErrOTPRateLimited
		}
		matched, err := otpVerifyScript.Run(ctx, s.rdb, []string{codeKey, attemptKey}, submittedCode).Int64()
		if err != nil {
			return fmt.Errorf("verify otp in redis: %w", err)
		}
		if matched != 1 {
			return ErrOTPInvalid
		}
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	entry, ok := s.memOTPs[p.ID]
	now := s.nowClock()
	if !ok {
		return ErrOTPInvalid
	}
	// Reset expired lockout / attempt window before checking code expiry
	if !entry.lockedUntil.IsZero() {
		if now.Before(entry.lockedUntil) {
			return ErrOTPRateLimited
		}
		entry.lockedUntil = time.Time{}
		entry.attempts = 0
		entry.windowEnds = time.Time{}
	}
	if !entry.windowEnds.IsZero() && now.After(entry.windowEnds) {
		entry.attempts = 0
		entry.windowEnds = time.Time{}
	}
	if entry.code == "" || now.After(entry.expiresAt) {
		return ErrOTPInvalid
	}
	if entry.windowEnds.IsZero() {
		entry.windowEnds = now.Add(otpWindow)
	}
	entry.attempts++
	if entry.attempts > maxOTPAttempts {
		entry.lockedUntil = now.Add(otpWindow)
		return ErrOTPRateLimited
	}
	if subtle.ConstantTimeCompare([]byte(entry.code), []byte(submittedCode)) != 1 {
		return ErrOTPInvalid
	}
	delete(s.memOTPs, p.ID)
	return nil
}

func (s *Service) LiveFeed(ctx context.Context, limit int) ([]LiveFeedItem, error) {
	if s.store == nil {
		return defaultLiveFeed(), nil
	}
	return s.store.RecentStarPointsFeed(ctx, limit)
}

func HasAllowedRole(actual Role, allowed ...Role) bool {
	for _, r := range allowed {
		if actual == r {
			return true
		}
	}
	return false
}
