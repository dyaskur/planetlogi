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
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
)

const (
	maxOTPAttempts           = 5
	maxLoginAttempts         = 10
	maxRegisterAttempts      = 5
	maxPasswordResetRequests = 5
	otpTTL                   = 5 * time.Minute
	passwordResetTTL         = 10 * time.Minute
	otpWindow                = 15 * time.Minute
	loginWindow              = 15 * time.Minute
	registerWindow           = 15 * time.Minute
	passwordResetWindow      = 15 * time.Minute
	// ParentReauthTTL governs how long a freshly authenticated or reauthenticated
	// parent session may perform sensitive mutations without entering their password again.
	ParentReauthTTL = 15 * time.Minute
	// refreshOverlapTTL is how long a replaced refresh token still answers, so that a second
	// tab or a lost reply does not end the session. It only leads to the token that replaced
	// it, and only while that one is unused.
	refreshOverlapTTL = 60 * time.Second
)

var studentLoginIDPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$`)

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
	// Returns the ID of the refresh token that now holds the session, or "" to refuse.
	rotateRefreshScript = redis.NewScript(`
if #KEYS >= 4 and redis.call("EXISTS", KEYS[4]) == 1 then
	return ""
end
local cur = redis.call("GET", KEYS[1])
if cur and cur ~= "" then
	redis.call("DEL", KEYS[1])
	redis.call("PSETEX", KEYS[2], ARGV[1], ARGV[2])
	redis.call("PSETEX", KEYS[3], ARGV[4], ARGV[3])
	return ARGV[3]
end
local successor = redis.call("GET", KEYS[3])
if successor and redis.call("EXISTS", "auth:rt:" .. successor) == 1 then
	return successor
end
return ""
`)
	setMaxWithTTLScript = redis.NewScript(`
local cur = tonumber(redis.call("GET", KEYS[1]))
local nextVal = tonumber(ARGV[1])
if not cur or nextVal > cur then
	redis.call("PSETEX", KEYS[1], ARGV[2], ARGV[1])
	return nextVal
end
redis.call("PEXPIRE", KEYS[1], ARGV[2])
return cur
`)
	// Unlocks only when no newer lock replaced the one seen before the password check.
	commitParentReauthScript = redis.NewScript(`
local cur = redis.call("GET", KEYS[1])
if cur and cur ~= ARGV[1] then
	return 0
end
redis.call("DEL", KEYS[1])
redis.call("SET", KEYS[2], ARGV[2], "PX", ARGV[3])
return 1
`)
)

// OTPDeliverer dispatches 6-digit Parent OTP challenges via email/SMS/WhatsApp in production.
type OTPDeliverer interface {
	SendOTP(ctx context.Context, principal Principal, code string) error
}

type TokenClaims struct {
	Role         Role   `json:"role"`
	TokenType    string `json:"typ"`
	SessionID    string `json:"sid,omitempty"`
	IssuedAtNano int64  `json:"iat_ns,omitempty"`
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

// replacedRefresh remembers which refresh token took over from a used one.
type replacedRefresh struct {
	successor string
	expiresAt time.Time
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

	mu                sync.Mutex
	memOTPs           map[string]*otpMemoryEntry
	memPasswordResets map[string]*otpMemoryEntry
	memPwdResetLocks  map[string]bool
	memRefreshJTIs    map[string]time.Time
	memReplacedJTIs   map[string]replacedRefresh
	memRevokedSIDs    map[string]time.Time
	memRevokedBefore  map[string]int64
	memLockedSIDs     map[string]time.Time
	memLockIDs        map[string]string
	memReauthUntil    map[string]time.Time
	memLoginTries      map[string]*loginAttemptEntry
	memRegisterTries   map[string]*loginAttemptEntry
	memPwdResetReqs    map[string]*loginAttemptEntry
	memPreferredThemes map[string]string
	nowClock          func() time.Time
}

func NewService(cfg config.Config, store Store, rdb *redis.Client, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{
		cfg:               cfg,
		store:             store,
		rdb:               rdb,
		logger:            logger,
		memOTPs:           make(map[string]*otpMemoryEntry),
		memPasswordResets: make(map[string]*otpMemoryEntry),
		memPwdResetLocks:  make(map[string]bool),
		memRefreshJTIs:    make(map[string]time.Time),
		memReplacedJTIs:   make(map[string]replacedRefresh),
		memRevokedSIDs:    make(map[string]time.Time),
		memRevokedBefore:  make(map[string]int64),
		memLockedSIDs:     make(map[string]time.Time),
		memLockIDs:        make(map[string]string),
		memReauthUntil:    make(map[string]time.Time),
		memLoginTries:     make(map[string]*loginAttemptEntry),
		memRegisterTries:  make(map[string]*loginAttemptEntry),
		memPwdResetReqs:   make(map[string]*loginAttemptEntry),
		nowClock:          time.Now,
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
	pair, sid, err := s.issueTokensWithSession(ctx, rec.Principal)
	if err != nil {
		return nil, TokenPair{}, err
	}
	s.attachParentSessionState(ctx, &rec.Principal, sid)
	s.applyInMemoryPreferredTheme(&rec.Principal)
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

// Refresh replaces a refresh token with a new pair for the same session. A token works once.
// Within refreshOverlapTTL a second use gets the pair that replaced it, never another live
// refresh token. Any later use is refused but does not end the session, because it is far more
// often an old tab than a thief.
func (s *Service) Refresh(ctx context.Context, refreshToken string) (*Principal, TokenPair, error) {
	claims, err := s.ParseToken(refreshToken, "refresh")
	if err != nil || claims.ID == "" {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	if s.store == nil {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	sid := effectiveSessionID(claims)
	// Taken before the checks below, so that a password reset during this call also covers the
	// new pair.
	issuedAt := s.nowClock().UTC()
	if revoked, err := s.isSessionRevoked(ctx, sid); err != nil {
		return nil, TokenPair{}, err
	} else if revoked {
		return nil, TokenPair{}, ErrInvalidCredentials
	}
	if revoked, err := s.isPrincipalRevokedAt(ctx, claims.Subject, tokenIssuedAtNano(claims)); err != nil {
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
	newJTI, err := randomHexID(16)
	if err != nil {
		return nil, TokenPair{}, fmt.Errorf("generate refresh jti: %w", err)
	}
	// Refresh must NEVER unlock a locked parent session or extend reauthentication.
	// If already locked, extend the lock TTL so the session cannot outlive its lock.
	// Runs before rotation: a store error here must not consume the client's refresh token.
	if p.Role == RoleParent {
		if err := s.renewParentLockIfLocked(ctx, p.ID, sid); err != nil {
			return nil, TokenPair{}, err
		}
	}
	liveJTI, err := s.rotateRefreshJTI(ctx, claims.ID, newJTI, sid, p.ID, issuedAt.Add(s.cfg.JWTRefreshTTL))
	if err != nil {
		return nil, TokenPair{}, err
	}
	pair, _, err := s.mintTokenPairWithJTI(*p, sid, liveJTI, issuedAt)
	if err != nil {
		return nil, TokenPair{}, err
	}
	s.attachParentSessionState(ctx, p, sid)
	s.applyInMemoryPreferredTheme(p)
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
	type parentKeyTarget struct{ userID, sid string }
	var parentKeys []parentKeyTarget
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
			sid := effectiveSessionID(claims)
			revokeSID(sid)
			parentKeys = append(parentKeys, parentKeyTarget{userID: claims.Subject, sid: sid})
		}
	}
	if accessToken != "" {
		if claims, err := s.parseTokenAllowExpired(accessToken, "access"); err == nil {
			revokeSID(claims.SessionID)
			parentKeys = append(parentKeys, parentKeyTarget{userID: claims.Subject, sid: claims.SessionID})
		}
	}
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(authHeader)), "bearer ") {
		bearer := strings.TrimSpace(strings.TrimSpace(authHeader)[7:])
		if bearer != "" {
			if claims, err := s.parseTokenAllowExpired(bearer, "access"); err == nil {
				revokeSID(claims.SessionID)
				parentKeys = append(parentKeys, parentKeyTarget{userID: claims.Subject, sid: claims.SessionID})
			}
		}
	}
	if len(errs) == 0 {
		for _, target := range parentKeys {
			s.clearParentSessionKeys(ctx, target.userID, target.sid)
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

func tokenIssuedAtNano(claims *TokenClaims) int64 {
	if claims == nil {
		return 0
	}
	if claims.IssuedAtNano > 0 {
		return claims.IssuedAtNano
	}
	if claims.IssuedAt != nil {
		return claims.IssuedAt.UnixNano()
	}
	return 0
}

// RevokeAllSessionsForPrincipal invalidates all access and refresh tokens minted for
// principalID at or before the current instant (e.g. after a password reset).
func (s *Service) RevokeAllSessionsForPrincipal(ctx context.Context, principalID string) error {
	if strings.TrimSpace(principalID) == "" {
		return nil
	}
	ttl := s.cfg.JWTRefreshTTL
	if s.cfg.JWTAccessTTL > ttl {
		ttl = s.cfg.JWTAccessTTL
	}
	if ttl < time.Minute {
		ttl = time.Minute
	}
	cutoff := s.nowClock().UTC().UnixNano()
	if s.rdb != nil {
		if err := setMaxWithTTLScript.Run(ctx, s.rdb, []string{"auth:revoked_before:" + principalID}, strconv.FormatInt(cutoff, 10), ttl.Milliseconds()).Err(); err != nil {
			return fmt.Errorf("revoke principal sessions: %w", err)
		}
		return nil
	}
	s.mu.Lock()
	if prev, ok := s.memRevokedBefore[principalID]; !ok || cutoff > prev {
		s.memRevokedBefore[principalID] = cutoff
	}
	s.mu.Unlock()
	return nil
}

func (s *Service) isPrincipalRevokedAt(ctx context.Context, principalID string, issuedAtNano int64) (bool, error) {
	if strings.TrimSpace(principalID) == "" {
		return false, nil
	}
	if s.rdb != nil {
		raw, err := s.rdb.Get(ctx, "auth:revoked_before:"+principalID).Result()
		if errors.Is(err, redis.Nil) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		cutoff, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
		if err != nil {
			return false, nil
		}
		return issuedAtNano <= cutoff, nil
	}
	s.mu.Lock()
	cutoff, ok := s.memRevokedBefore[principalID]
	s.mu.Unlock()
	if !ok {
		return false, nil
	}
	return issuedAtNano <= cutoff, nil
}

// hasRefreshJTI turns down unknown tokens early. rotateRefreshJTI makes the final decision.
func (s *Service) hasRefreshJTI(ctx context.Context, jti string) error {
	if s.rdb != nil {
		exists, err := s.rdb.Exists(ctx, "auth:rt:"+jti, "auth:rt_replaced:"+jti).Result()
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
		if _, replaced := s.memReplacedJTIs[jti]; replaced {
			return nil
		}
		return ErrInvalidCredentials
	}
	if s.nowClock().After(exp) {
		delete(s.memRefreshJTIs, jti)
		return ErrInvalidCredentials
	}
	return nil
}

// rotateRefreshJTI replaces oldJTI with newJTI and returns the token ID that now holds the
// session: newJTI, or the earlier replacement when oldJTI is used again within the overlap.
func (s *Service) rotateRefreshJTI(ctx context.Context, oldJTI, newJTI, sid, principalID string, refreshExp time.Time) (string, error) {
	if s.rdb != nil {
		keys := []string{"auth:rt:" + oldJTI, "auth:rt:" + newJTI, "auth:rt_replaced:" + oldJTI}
		if sid != "" {
			keys = append(keys, "auth:revoked_sid:"+sid)
		}
		liveJTI, err := rotateRefreshScript.Run(
			ctx,
			s.rdb,
			keys,
			s.cfg.JWTRefreshTTL.Milliseconds(),
			principalID,
			newJTI,
			refreshOverlapTTL.Milliseconds(),
		).Text()
		if err != nil {
			return "", fmt.Errorf("rotate refresh token: %w", err)
		}
		if liveJTI == "" {
			return "", ErrInvalidCredentials
		}
		return liveJTI, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	if sid != "" {
		if exp, revoked := s.memRevokedSIDs[sid]; revoked {
			if !now.After(exp) {
				return "", ErrInvalidCredentials
			}
			delete(s.memRevokedSIDs, sid)
		}
	}
	for jti, replaced := range s.memReplacedJTIs {
		if !now.Before(replaced.expiresAt) {
			delete(s.memReplacedJTIs, jti)
		}
	}
	if exp, ok := s.memRefreshJTIs[oldJTI]; ok {
		delete(s.memRefreshJTIs, oldJTI)
		if now.After(exp) {
			return "", ErrInvalidCredentials
		}
		s.memRefreshJTIs[newJTI] = refreshExp
		s.memReplacedJTIs[oldJTI] = replacedRefresh{successor: newJTI, expiresAt: now.Add(refreshOverlapTTL)}
		return newJTI, nil
	}
	if replaced, ok := s.memReplacedJTIs[oldJTI]; ok {
		if _, unused := s.memRefreshJTIs[replaced.successor]; unused {
			return replaced.successor, nil
		}
	}
	return "", ErrInvalidCredentials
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
	if revoked, err := s.isPrincipalRevokedAt(ctx, claims.Subject, tokenIssuedAtNano(claims)); err != nil {
		return nil, err
	} else if revoked {
		return nil, ErrInvalidCredentials
	}
	if s.store == nil {
		p := &Principal{ID: claims.Subject, Role: claims.Role}
		s.attachParentSessionState(ctx, p, claims.SessionID)
		s.applyInMemoryPreferredTheme(p)
		return p, nil
	}
	p, err := s.store.FindByIDAndRole(ctx, claims.Subject, claims.Role)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}
	s.attachParentSessionState(ctx, p, claims.SessionID)
	s.applyInMemoryPreferredTheme(p)
	return p, nil
}

// SetInMemoryPreferredTheme records a theme choice for demo/in-memory accounts
// so subsequent Login, Refresh, and ResolvePrincipal calls restore it.
func (s *Service) SetInMemoryPreferredTheme(principalID, theme string) {
	if s == nil || strings.TrimSpace(principalID) == "" || strings.TrimSpace(theme) == "" {
		return
	}
	s.mu.Lock()
	if s.memPreferredThemes == nil {
		s.memPreferredThemes = make(map[string]string)
	}
	s.memPreferredThemes[principalID] = theme
	s.mu.Unlock()
}

func (s *Service) applyInMemoryPreferredTheme(p *Principal) {
	if s == nil || p == nil || p.ID == "" {
		return
	}
	s.mu.Lock()
	theme := s.memPreferredThemes[p.ID]
	s.mu.Unlock()
	if theme != "" {
		p.PreferredTheme = theme
	}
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
	pair, refreshExp, err := s.mintTokenPairWithJTI(p, sid, jti, s.nowClock().UTC())
	return pair, jti, refreshExp, err
}

func (s *Service) mintTokenPairWithJTI(p Principal, sid, jti string, now time.Time) (TokenPair, time.Time, error) {
	refreshExp := now.Add(s.cfg.JWTRefreshTTL)
	nowNano := now.UnixNano()
	accessClaims := TokenClaims{
		Role:         p.Role,
		TokenType:    "access",
		SessionID:    sid,
		IssuedAtNano: nowNano,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   p.ID,
			Issuer:    "planetlogi-api",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.cfg.JWTAccessTTL)),
		},
	}
	refreshClaims := TokenClaims{
		Role:         p.Role,
		TokenType:    "refresh",
		SessionID:    sid,
		IssuedAtNano: nowNano,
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
		return TokenPair{}, time.Time{}, fmt.Errorf("sign access token: %w", err)
	}
	refreshTok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims).SignedString([]byte(s.cfg.JWTRefreshSecret))
	if err != nil {
		return TokenPair{}, time.Time{}, fmt.Errorf("sign refresh token: %w", err)
	}
	return TokenPair{AccessToken: accessTok, RefreshToken: refreshTok}, refreshExp, nil
}

func parentSessionKey(userID, sid string) string {
	return userID + ":" + sid
}

func (s *Service) parentLockTTL() time.Duration {
	ttl := s.cfg.JWTRefreshTTL
	if ttl < 24*time.Hour {
		ttl = 24 * time.Hour
	}
	return ttl
}

// parentLockID returns the ID of the session's current lock, or "" when unlocked.
func (s *Service) parentLockID(ctx context.Context, userID, sid string) (string, error) {
	key := parentSessionKey(userID, sid)
	if s.rdb != nil {
		id, err := s.rdb.Get(ctx, "auth:locked:"+key).Result()
		if errors.Is(err, redis.Nil) {
			return "", nil
		}
		return id, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.memLockIDs[key], nil
}

// recordParentReauth unlocks the session and opens a fresh reauth window, unless a lock
// other than seenLockID is active, in which case it returns ErrSessionLocked.
func (s *Service) recordParentReauth(ctx context.Context, userID, sid, seenLockID string) (time.Time, error) {
	now := s.nowClock().UTC()
	exp := now.Add(ParentReauthTTL)
	if userID == "" || sid == "" {
		return exp, nil
	}
	key := parentSessionKey(userID, sid)
	if s.rdb != nil {
		committed, err := commitParentReauthScript.Run(ctx, s.rdb,
			[]string{"auth:locked:" + key, "auth:reauth:" + key},
			seenLockID, strconv.FormatInt(exp.UnixNano(), 10), ParentReauthTTL.Milliseconds(),
		).Int64()
		if err != nil {
			return time.Time{}, fmt.Errorf("record parent reauth: %w", err)
		}
		if committed != 1 {
			return time.Time{}, ErrSessionLocked
		}
		return exp, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if lockExp, ok := s.memLockedSIDs[key]; ok && now.Before(lockExp) && s.memLockIDs[key] != seenLockID {
		return time.Time{}, ErrSessionLocked
	}
	delete(s.memLockedSIDs, key)
	delete(s.memLockIDs, key)
	s.memReauthUntil[key] = exp
	return exp, nil
}

func (s *Service) clearParentSessionKeys(ctx context.Context, userID, sid string) {
	if userID == "" || sid == "" {
		return
	}
	key := parentSessionKey(userID, sid)
	if s.rdb != nil {
		_ = s.rdb.Del(ctx, "auth:locked:"+key, "auth:reauth:"+key).Err()
		return
	}
	s.mu.Lock()
	delete(s.memLockedSIDs, key)
	delete(s.memLockIDs, key)
	delete(s.memReauthUntil, key)
	s.mu.Unlock()
}

func (s *Service) parentSessionState(ctx context.Context, userID, sid string) (locked bool, reauthExp *time.Time, err error) {
	if userID == "" || sid == "" {
		return false, nil, nil
	}
	key := parentSessionKey(userID, sid)
	now := s.nowClock().UTC()
	if s.rdb != nil {
		lockCount, err := s.rdb.Exists(ctx, "auth:locked:"+key).Result()
		if err != nil {
			return false, nil, err
		}
		if lockCount > 0 {
			return true, nil, nil
		}
		raw, err := s.rdb.Get(ctx, "auth:reauth:"+key).Result()
		if errors.Is(err, redis.Nil) {
			return false, nil, nil
		}
		if err != nil {
			return false, nil, err
		}
		ns, parseErr := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
		if parseErr != nil {
			return false, nil, nil
		}
		exp := time.Unix(0, ns).UTC()
		if !exp.After(now) {
			return false, nil, nil
		}
		return false, &exp, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if lockExp, ok := s.memLockedSIDs[key]; ok {
		if now.Before(lockExp) {
			return true, nil, nil
		}
		delete(s.memLockedSIDs, key)
	}
	if exp, ok := s.memReauthUntil[key]; ok {
		if exp.After(now) {
			e := exp
			return false, &e, nil
		}
		delete(s.memReauthUntil, key)
	}
	return false, nil, nil
}

func (s *Service) renewParentLockIfLocked(ctx context.Context, userID, sid string) error {
	if userID == "" || sid == "" {
		return nil
	}
	key := parentSessionKey(userID, sid)
	ttl := s.parentLockTTL()
	if s.rdb != nil {
		lockCount, err := s.rdb.Exists(ctx, "auth:locked:"+key).Result()
		if err != nil {
			return err
		}
		if lockCount > 0 {
			return s.rdb.Expire(ctx, "auth:locked:"+key, ttl).Err()
		}
		return nil
	}
	now := s.nowClock().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	if lockExp, ok := s.memLockedSIDs[key]; ok {
		if now.Before(lockExp) {
			s.memLockedSIDs[key] = now.Add(ttl)
		} else {
			delete(s.memLockedSIDs, key)
		}
	}
	return nil
}

func (s *Service) attachParentSessionState(ctx context.Context, p *Principal, sid string) {
	if p == nil {
		return
	}
	p.SessionID = sid
	if p.Role != RoleParent || sid == "" {
		p.SessionLocked = false
		p.ReauthExpiresAt = nil
		return
	}
	locked, exp, err := s.parentSessionState(ctx, p.ID, sid)
	if err != nil {
		// Fail closed on backing-store errors when evaluating parent lock/reauth state.
		p.SessionLocked = true
		p.ReauthExpiresAt = nil
		return
	}
	p.SessionLocked = locked
	p.ReauthExpiresAt = exp
}

// LockParentSession explicitly locks one parent browser session server-side
// without terminating the sibling student's session on another host.
func (s *Service) LockParentSession(ctx context.Context, p Principal) error {
	if p.Role != RoleParent {
		return ErrForbidden
	}
	if p.ID == "" || p.SessionID == "" {
		return ErrInvalidCredentials
	}
	key := parentSessionKey(p.ID, p.SessionID)
	ttl := s.parentLockTTL()
	lockID, err := randomHexID(16)
	if err != nil {
		return fmt.Errorf("generate parent lock id: %w", err)
	}
	if s.rdb != nil {
		if err := s.rdb.Del(ctx, "auth:reauth:"+key).Err(); err != nil {
			return fmt.Errorf("clear parent reauth: %w", err)
		}
		if err := s.rdb.Set(ctx, "auth:locked:"+key, lockID, ttl).Err(); err != nil {
			return fmt.Errorf("lock parent session: %w", err)
		}
		return nil
	}
	s.mu.Lock()
	delete(s.memReauthUntil, key)
	s.memLockedSIDs[key] = s.nowClock().UTC().Add(ttl)
	s.memLockIDs[key] = lockID
	s.mu.Unlock()
	return nil
}

// ReauthenticateParent verifies the authenticated parent's password server-side,
// unlocks the current session, and stamps a fresh ParentReauthTTL window.
func (s *Service) ReauthenticateParent(ctx context.Context, p Principal, password string) (time.Time, error) {
	if p.Role != RoleParent {
		return time.Time{}, ErrForbidden
	}
	if p.ID == "" || p.SessionID == "" || password == "" {
		return time.Time{}, ErrInvalidCredentials
	}
	rateKey := "reauth:" + p.ID
	if err := s.checkAndRecordLoginAttempt(ctx, rateKey); err != nil {
		if errors.Is(err, ErrLoginRateLimited) {
			return time.Time{}, ErrLoginRateLimited
		}
		return time.Time{}, err
	}
	lookupStore, ok := s.store.(PasswordLookupStore)
	if !ok || s.store == nil {
		return time.Time{}, ErrAccountStoreUnavailable
	}
	seenLockID, err := s.parentLockID(ctx, p.ID, p.SessionID)
	if err != nil {
		return time.Time{}, fmt.Errorf("read parent lock: %w", err)
	}
	hash, err := lookupStore.FindPasswordHashByID(ctx, p.ID, p.Role)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return time.Time{}, ErrInvalidCredentials
		}
		return time.Time{}, err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		return time.Time{}, ErrInvalidCredentials
	}
	exp, err := s.recordParentReauth(ctx, p.ID, p.SessionID, seenLockID)
	if err != nil {
		return time.Time{}, err
	}
	s.clearLoginAttempts(ctx, rateKey)
	return exp, nil
}

// RequireParentReauth enforces that an HTTP/JWT-authenticated parent session is
// neither locked nor past its server-verified reauthentication window.
// Synthetic principals created in direct unit tests without SessionID are allowed.
func (s *Service) RequireParentReauth(ctx context.Context, p Principal) error {
	if p.Role != RoleParent || p.SessionID == "" {
		return nil
	}
	locked, exp, err := s.parentSessionState(ctx, p.ID, p.SessionID)
	if err != nil {
		return err
	}
	if locked {
		return ErrSessionLocked
	}
	if exp == nil {
		return ErrParentReauthRequired
	}
	return nil
}

func (s *Service) issueTokens(ctx context.Context, p Principal) (TokenPair, error) {
	pair, _, err := s.issueTokensWithSession(ctx, p)
	return pair, err
}

func (s *Service) issueTokensWithSession(ctx context.Context, p Principal) (TokenPair, string, error) {
	pair, jti, refreshExp, err := s.mintTokenPair(p)
	if err != nil {
		return TokenPair{}, "", err
	}
	sid := ""
	if claims, parseErr := s.parseTokenAllowExpired(pair.AccessToken, "access"); parseErr == nil {
		sid = claims.SessionID
	}
	if s.rdb != nil {
		if err := s.rdb.Set(ctx, "auth:rt:"+jti, p.ID, s.cfg.JWTRefreshTTL).Err(); err != nil {
			return TokenPair{}, "", fmt.Errorf("persist refresh token: %w", err)
		}
	} else {
		s.mu.Lock()
		s.memRefreshJTIs[jti] = refreshExp
		s.mu.Unlock()
	}
	if p.Role == RoleParent && sid != "" {
		if _, err := s.recordParentReauth(ctx, p.ID, sid, ""); err != nil {
			return TokenPair{}, "", err
		}
	}
	return pair, sid, nil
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
	if p.Role == RoleParent && p.SessionLocked {
		return "", ErrSessionLocked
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
	if p.Role == RoleParent && p.SessionLocked {
		return ErrSessionLocked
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

// minFeedPilots keeps one or two active children from being singled out.
const minFeedPilots = 3

// LiveFeed is public, so it names pilots by their initials only.
func (s *Service) LiveFeed(ctx context.Context, limit int) ([]LiveFeedItem, error) {
	if s.store == nil {
		return []LiveFeedItem{}, nil
	}
	items, err := s.store.RecentStarPointsFeed(ctx, limit)
	if err != nil {
		return nil, err
	}
	if len(items) < minFeedPilots {
		return []LiveFeedItem{}, nil
	}
	for i := range items {
		items[i].MaskedName = PublicInitials(items[i].MaskedName)
	}
	return items, nil
}

func HasAllowedRole(actual Role, allowed ...Role) bool {
	for _, r := range allowed {
		if actual == r {
			return true
		}
	}
	return false
}

func normalizeEmail(raw string) (string, error) {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" || len(trimmed) > 254 {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	addr, err := mail.ParseAddress(trimmed)
	if err != nil || strings.ToLower(addr.Address) != trimmed || !strings.Contains(trimmed, "@") {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	parts := strings.Split(trimmed, "@")
	if len(parts) != 2 || parts[0] == "" || !strings.Contains(parts[1], ".") {
		return "", fmt.Errorf("%w: valid email is required", ErrInvalidInput)
	}
	return trimmed, nil
}

func validatePassword(pw string, minLen int) error {
	if len(pw) < minLen {
		return fmt.Errorf("%w: password must be at least %d characters", ErrInvalidInput, minLen)
	}
	if len([]byte(pw)) > 72 {
		return fmt.Errorf("%w: password must be at most 72 bytes", ErrInvalidInput)
	}
	return nil
}

func nextAcademicPromotionDate(now time.Time) time.Time {
	year := now.Year()
	if now.Month() >= time.July {
		year++
	}
	return time.Date(year, time.July, 1, 0, 0, 0, 0, time.UTC)
}

func (s *Service) checkRateLimit(
	ctx context.Context,
	redisPrefix string,
	memMap map[string]*loginAttemptEntry,
	key string,
	maxAttempts int,
	window time.Duration,
	limitErr error,
) error {
	if s.rdb != nil {
		count, err := incrWithWindowScript.Run(ctx, s.rdb, []string{redisPrefix + key}, window.Milliseconds()).Int64()
		if err != nil {
			return err
		}
		if count > int64(maxAttempts) {
			return limitErr
		}
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	e, ok := memMap[key]
	if !ok || now.After(e.windowEnds) {
		e = &loginAttemptEntry{count: 0, windowEnds: now.Add(window)}
		memMap[key] = e
	}
	e.count++
	if e.count > maxAttempts {
		return limitErr
	}
	return nil
}

// RegisterParent creates a new B2C parent account (and optional first child profile),
// persists initial student_wallets and student_streaks rows, and signs the parent in.
func (s *Service) RegisterParent(ctx context.Context, in RegisterParentInput) (*RegisterParentResult, TokenPair, error) {
	if err := CheckParentalConsent(in.ParentalConsentAccepted, in.PrivacyNoticeVersion); err != nil {
		return nil, TokenPair{}, err
	}
	email, err := normalizeEmail(in.Email)
	if err != nil {
		return nil, TokenPair{}, err
	}
	if err := validatePassword(in.Password, 8); err != nil {
		return nil, TokenPair{}, err
	}
	displayName := strings.TrimSpace(in.DisplayName)
	if displayName == "" || len([]rune(displayName)) > 80 {
		return nil, TokenPair{}, fmt.Errorf("%w: display name is required", ErrInvalidInput)
	}

	locale := strings.ToLower(strings.TrimSpace(in.Locale))
	if locale == "" {
		locale = "en"
	}
	if locale != "en" && locale != "id" {
		return nil, TokenPair{}, fmt.Errorf("%w: locale must be en or id", ErrInvalidInput)
	}

	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	if _, err := time.LoadLocation(tz); err != nil {
		return nil, TokenPair{}, fmt.Errorf("%w: invalid timezone", ErrInvalidInput)
	}

	if err := s.checkRateLimit(ctx, "auth:register_attempts:", s.memRegisterTries, email, maxRegisterAttempts, registerWindow, ErrRegisterRateLimited); err != nil {
		return nil, TokenPair{}, err
	}

	accountStore, ok := s.store.(AccountStore)
	if !ok || s.store == nil {
		return nil, TokenPair{}, ErrAccountStoreUnavailable
	}

	parentHash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, TokenPair{}, fmt.Errorf("hash parent password: %w", err)
	}

	params := RegisterParentStoreParams{
		Email:           email,
		PasswordHash:    string(parentHash),
		DisplayName:     displayName,
		PreferredLocale: locale,
		Timezone:        tz,
	}

	if in.FirstChild != nil {
		firstName := strings.TrimSpace(in.FirstChild.FirstName)
		if firstName == "" || len([]rune(firstName)) > 60 {
			return nil, TokenPair{}, fmt.Errorf("%w: child first name is required", ErrInvalidInput)
		}
		loginID := strings.TrimSpace(in.FirstChild.LoginID)
		if !studentLoginIDPattern.MatchString(loginID) {
			return nil, TokenPair{}, fmt.Errorf("%w: child loginId must be 3-32 letters, numbers, dots, underscores, or hyphens", ErrInvalidInput)
		}
		if err := validatePassword(in.FirstChild.Password, 6); err != nil {
			return nil, TokenPair{}, err
		}
		if in.FirstChild.Grade < 1 || in.FirstChild.Grade > 6 {
			return nil, TokenPair{}, fmt.Errorf("%w: child grade must be between 1 and 6", ErrInvalidInput)
		}
		childHash, err := bcrypt.GenerateFromPassword([]byte(in.FirstChild.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, TokenPair{}, fmt.Errorf("hash child password: %w", err)
		}
		params.FirstChild = &CreateChildStoreParams{
			FirstName:         firstName,
			MaskedDisplayName: BuildMaskedDisplayName(firstName, displayName),
			LoginID:           loginID,
			PasswordHash:      string(childHash),
			Grade:             in.FirstChild.Grade,
			PreferredLocale:   locale,
			Timezone:          tz,
			AvatarItemID:      "astro_fox",
			NextPromotionDate: nextAcademicPromotionDate(s.nowClock().UTC()),
		}
	}

	result, err := accountStore.RegisterParent(ctx, params)
	if err != nil {
		return nil, TokenPair{}, err
	}

	pair, sid, err := s.issueTokensWithSession(ctx, result.Parent)
	if err != nil {
		s.logger.ErrorContext(ctx, "parent registered but session issuance failed", "parentId", result.Parent.ID, "err", err)
		return result, TokenPair{}, ErrSessionIssueFailed
	}
	s.attachParentSessionState(ctx, &result.Parent, sid)
	return result, pair, nil
}

// RequestPasswordReset issues a 6-digit password reset code for a non-student account
// associated with the given email. Missing emails return ("", nil) to avoid enumeration.
func (s *Service) RequestPasswordReset(ctx context.Context, rawEmail string) (string, error) {
	email, err := normalizeEmail(rawEmail)
	if err != nil {
		return "", err
	}

	if err := s.checkRateLimit(ctx, "auth:pwdreset_req:", s.memPwdResetReqs, email, maxPasswordResetRequests, passwordResetWindow, ErrPasswordResetRateLimited); err != nil {
		return "", err
	}

	s.mu.Lock()
	deliverer := s.deliverer
	s.mu.Unlock()

	isDevEchoAllowed := s.cfg.OTPDevEcho && !strings.EqualFold(s.cfg.AppEnv, "production")
	if deliverer == nil && !isDevEchoAllowed {
		return "", ErrOTPDeliveryUnavailable
	}

	if s.store == nil {
		return "", nil
	}
	rec, err := s.store.FindByIdentifier(ctx, email)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return "", nil
		}
		return "", err
	}
	// Students reset passwords through their parent account, never via unauthenticated email reset.
	if rec.Principal.Role == RoleStudent {
		return "", nil
	}

	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", fmt.Errorf("generate reset code: %w", err)
	}
	code := fmt.Sprintf("%06d", n.Int64())

	if s.rdb != nil {
		if err := s.rdb.Set(ctx, "pwdreset:code:"+email, code, passwordResetTTL).Err(); err != nil {
			// Log internally and return generic success to avoid enumerating registered emails.
			s.logger.ErrorContext(ctx, "failed to store password reset code", "err", err)
			return "", nil
		}
	} else {
		s.mu.Lock()
		now := s.nowClock()
		entry, ok := s.memPasswordResets[email]
		if !ok {
			entry = &otpMemoryEntry{}
			s.memPasswordResets[email] = entry
		}
		entry.code = code
		entry.expiresAt = now.Add(passwordResetTTL)
		s.mu.Unlock()
	}

	if deliverer != nil {
		if err := deliverer.SendOTP(ctx, rec.Principal, code); err != nil {
			// Log internally and return generic success to avoid enumerating registered emails.
			s.logger.ErrorContext(ctx, "failed to deliver password reset code", "err", err)
			return "", nil
		}
	}
	return code, nil
}

// ConfirmPasswordReset verifies the 6-digit reset code, updates the parent/adult account password,
// consumes the code only after the write commits, and revokes all existing sessions for that account.
func (s *Service) ConfirmPasswordReset(ctx context.Context, rawEmail, submittedCode, newPassword string) error {
	email, err := normalizeEmail(rawEmail)
	if err != nil {
		return err
	}
	if len(submittedCode) != 6 {
		return ErrPasswordResetInvalid
	}
	if err := validatePassword(newPassword, 8); err != nil {
		return err
	}

	accountStore, ok := s.store.(AccountStore)
	if !ok || s.store == nil {
		return ErrAccountStoreUnavailable
	}

	if s.rdb != nil {
		lockKey := "pwdreset:lock:" + email
		acquired, err := s.rdb.SetNX(ctx, lockKey, "1", 10*time.Second).Result()
		if err != nil {
			return fmt.Errorf("acquire password reset lock: %w", err)
		}
		if !acquired {
			return ErrPasswordResetRateLimited
		}
		defer func() { _ = s.rdb.Del(ctx, lockKey).Err() }()

		attemptKey := "pwdreset:attempts:" + email
		codeKey := "pwdreset:code:" + email
		attempts, err := incrWithWindowScript.Run(ctx, s.rdb, []string{attemptKey}, passwordResetWindow.Milliseconds()).Int64()
		if err != nil {
			return fmt.Errorf("check password reset attempts: %w", err)
		}
		if attempts > maxOTPAttempts {
			return ErrPasswordResetRateLimited
		}
		storedCode, err := s.rdb.Get(ctx, codeKey).Result()
		if errors.Is(err, redis.Nil) {
			return ErrPasswordResetInvalid
		}
		if err != nil {
			return fmt.Errorf("read password reset code: %w", err)
		}
		if subtle.ConstantTimeCompare([]byte(storedCode), []byte(submittedCode)) != 1 {
			return ErrPasswordResetInvalid
		}
	} else {
		s.mu.Lock()
		if s.memPwdResetLocks[email] {
			s.mu.Unlock()
			return ErrPasswordResetRateLimited
		}
		s.memPwdResetLocks[email] = true
		defer func() {
			s.mu.Lock()
			delete(s.memPwdResetLocks, email)
			s.mu.Unlock()
		}()

		entry, ok := s.memPasswordResets[email]
		now := s.nowClock()
		if !ok {
			s.mu.Unlock()
			return ErrPasswordResetInvalid
		}
		if !entry.lockedUntil.IsZero() {
			if now.Before(entry.lockedUntil) {
				s.mu.Unlock()
				return ErrPasswordResetRateLimited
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
			s.mu.Unlock()
			return ErrPasswordResetInvalid
		}
		if entry.windowEnds.IsZero() {
			entry.windowEnds = now.Add(passwordResetWindow)
		}
		entry.attempts++
		if entry.attempts > maxOTPAttempts {
			entry.lockedUntil = now.Add(passwordResetWindow)
			s.mu.Unlock()
			return ErrPasswordResetRateLimited
		}
		if subtle.ConstantTimeCompare([]byte(entry.code), []byte(submittedCode)) != 1 {
			s.mu.Unlock()
			return ErrPasswordResetInvalid
		}
		s.mu.Unlock()
	}

	rec, err := s.store.FindByIdentifier(ctx, email)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return ErrPasswordResetInvalid
		}
		return err
	}
	if rec.Principal.Role == RoleStudent {
		return ErrPasswordResetInvalid
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("hash new password: %w", err)
	}
	if err := accountStore.UpdateUserPassword(ctx, rec.Principal.ID, string(hash)); err != nil {
		return err
	}

	// Consume only the reset code this confirmation verified, after the password write has committed.
	if s.rdb != nil {
		_ = otpVerifyScript.Run(ctx, s.rdb, []string{"pwdreset:code:" + email, "pwdreset:attempts:" + email}, submittedCode).Err()
	} else {
		s.mu.Lock()
		if entry, ok := s.memPasswordResets[email]; ok && subtle.ConstantTimeCompare([]byte(entry.code), []byte(submittedCode)) == 1 {
			delete(s.memPasswordResets, email)
		}
		s.mu.Unlock()
	}

	if err := s.RevokeAllSessionsForPrincipal(ctx, rec.Principal.ID); err != nil {
		s.logger.ErrorContext(ctx, "failed to revoke sessions after password reset", "userId", rec.Principal.ID, "err", err)
	}
	s.clearLoginAttempts(ctx, email)
	return nil
}
