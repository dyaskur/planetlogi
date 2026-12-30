package admincms_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestHelpFeedbackHandlerEndToEnd(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-feedback-test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	cmsSvc := admincms.NewService()
	handler := admincms.NewHandler(cmsSvc, authSvc)

	now := time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC)
	handler.SetHelpFeedbackClockForTest(func() time.Time { return now })

	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{handler.RegisterRoutes},
	})

	do := func(method, path, body, token string, useCookie bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if token != "" {
			if useCookie {
				req.AddCookie(&http.Cookie{Name: "pl_access", Value: token})
			} else {
				req.Header.Set("Authorization", "Bearer "+token)
			}
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	makeTok := func(subject string, role auth.Role) string {
		t.Helper()
		claims := auth.TokenClaims{
			Role:      role,
			TokenType: "access",
			RegisteredClaims: jwt.RegisteredClaims{
				Subject:   subject,
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}

	// 1. Unauthenticated / invalid tokens rejected with 401 (no guest/demo fallback).
	for name, authHdr := range map[string]string{
		"missing":      "",
		"invalid":      "Bearer not-a-jwt",
		"wrong scheme": "Basic dXNlcjpwYXNz",
	} {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Need help"}`))
		req.Header.Set("Content-Type", "application/json")
		if authHdr != "" {
			req.Header.Set("Authorization", authHdr)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s auth: got %d, want 401: %s", name, rec.Code, rec.Body.String())
		}
	}

	// 2. Unknown role rejected with 403.
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"hi"}`, makeTok("u-weird", auth.Role("GUEST")), false); rec.Code != http.StatusForbidden {
		t.Fatalf("unknown role: got %d, want 403: %s", rec.Code, rec.Body.String())
	}

	// 3. Every valid authenticated role can submit and receives ONLY minimal { id, status } receipt.
	roles := []auth.Role{
		auth.RoleStudent,
		auth.RoleParent,
		auth.RoleTeacher,
		auth.RoleSchoolAdmin,
		auth.RoleContentEditor,
		auth.RoleAdmin,
	}
	createdIDs := make(map[string]auth.Role, len(roles))
	for i, role := range roles {
		subject := "actor-" + string(role)
		loc := "en"
		if i%2 == 1 {
			loc = "id"
		}
		rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"`+loc+`","message":"Audio stalled on tablet."}`, makeTok(subject, role), i == 0)
		if rec.Code != http.StatusCreated {
			t.Fatalf("role %s: got %d, want 201: %s", role, rec.Code, rec.Body.String())
		}
		var raw map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
			t.Fatalf("decode receipt: %v", err)
		}
		for k := range raw {
			if k != "$schema" && k != "id" && k != "status" {
				t.Fatalf("unexpected field %q in minimal receipt: %+v", k, raw)
			}
		}
		id, _ := raw["id"].(string)
		status, _ := raw["status"].(string)
		if id == "" || status != "OPEN" {
			t.Fatalf("role %s invalid receipt: %+v", role, raw)
		}
		createdIDs[id] = role
	}

	// 4. Verify tickets land in Admin CMS queue with fixed source code and real actor audit logs.
	overviewRec := do(http.MethodGet, "/api/v1/admin/cms/overview", "", makeTok("admin-reader", auth.RoleAdmin), false)
	if overviewRec.Code != http.StatusOK {
		t.Fatalf("admin overview: got %d, want 200: %s", overviewRec.Code, overviewRec.Body.String())
	}
	var overview struct {
		Feedback  []admincms.FeedbackTicket `json:"feedback"`
		AuditLogs []admincms.AuditLogEntry  `json:"auditLogs"`
	}
	if err := json.Unmarshal(overviewRec.Body.Bytes(), &overview); err != nil {
		t.Fatalf("decode overview: %v", err)
	}
	for id, role := range createdIDs {
		foundTicket := false
		for _, fb := range overview.Feedback {
			if fb.ID == id {
				foundTicket = true
				if fb.QuestionCode != admincms.HelpFeedbackQuestionCode {
					t.Fatalf("ticket %s questionCode = %q, want %q", id, fb.QuestionCode, admincms.HelpFeedbackQuestionCode)
				}
				if fb.Status != "OPEN" {
					t.Fatalf("ticket %s status = %q, want OPEN", id, fb.Status)
				}
			}
		}
		if !foundTicket {
			t.Fatalf("ticket %s for role %s missing from CMS feedback queue", id, role)
		}
		foundAudit := false
		for _, entry := range overview.AuditLogs {
			if entry.Action == "CREATE_FEEDBACK" && entry.TargetID == id {
				foundAudit = true
				wantActorID := admincms.HelpFeedbackNonStaffAuditActorID
				if role == auth.RoleAdmin || role == auth.RoleContentEditor {
					wantActorID = "actor-" + string(role)
				}
				if entry.ActorID != wantActorID || entry.ActorRole != string(role) {
					t.Fatalf("audit for %s has actor=(%q,%q), want (%q,%q)", id, entry.ActorID, entry.ActorRole, wantActorID, role)
				}
				if role != auth.RoleAdmin && role != auth.RoleContentEditor {
					rawID := "actor-" + string(role)
					detailsBytes, _ := json.Marshal(entry.Details)
					if strings.Contains(entry.ActorID, rawID) || strings.Contains(entry.Summary, rawID) || strings.Contains(string(detailsBytes), rawID) {
						t.Fatalf("raw non-staff actor ID %q leaked into audit log: %+v", rawID, entry)
					}
				}
			}
		}
		if !foundAudit {
			t.Fatalf("audit entry for ticket %s missing", id)
		}
	}

	// 5. Non-staff remain strictly blocked (403) from Admin CMS queue, create, triage, and audit logs.
	nonStaff := []auth.Role{auth.RoleStudent, auth.RoleParent, auth.RoleTeacher, auth.RoleSchoolAdmin}
	adminEndpoints := []struct{ method, path, body string }{
		{http.MethodGet, "/api/v1/admin/cms/overview", ""},
		{http.MethodPost, "/api/v1/admin/cms/feedback", `{"questionCode":"q1","locale":"en","message":"direct"}`},
		{http.MethodPatch, "/api/v1/admin/cms/feedback/fb-1", `{"status":"IN_REVIEW"}`},
		{http.MethodGet, "/api/v1/admin/cms/audit-logs", ""},
	}
	for _, role := range nonStaff {
		tok := makeTok("nonstaff-"+string(role), role)
		for _, ep := range adminEndpoints {
			if rec := do(ep.method, ep.path, ep.body, tok, false); rec.Code != http.StatusForbidden {
				t.Fatalf("nonstaff %s %s %s = %d, want 403", role, ep.method, ep.path, rec.Code)
			}
		}
	}

	// 6. Forged client-supplied actor/status/source/PII fields are rejected (422).
	stuTok := makeTok("stu-validate", auth.RoleStudent)
	forgedPayloads := []string{
		`{"locale":"en","message":"hi","actorId":"admin-1"}`,
		`{"locale":"en","message":"hi","actorRole":"ADMIN"}`,
		`{"locale":"en","message":"hi","status":"RESOLVED"}`,
		`{"locale":"en","message":"hi","questionCode":"custom-spoof"}`,
		`{"locale":"en","message":"hi","email":"kid@example.com"}`,
	}
	for _, body := range forgedPayloads {
		if rec := do(http.MethodPost, "/api/v1/help/feedback", body, stuTok, false); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("forged payload %s = %d, want 422: %s", body, rec.Code, rec.Body.String())
		}
	}

	// 7. Bounded validation rejects blank, NUL byte, >1000 runes, invalid locale, and oversized body.
	invalidCases := []struct {
		name string
		body string
		want int
	}{
		{"whitespace only", `{"locale":"en","message":"   \t\n  "}`, http.StatusBadRequest},
		{"nul byte", `{"locale":"en","message":"bad\u0000text"}`, http.StatusBadRequest},
		{"invalid locale", `{"locale":"fr","message":"bonjour"}`, http.StatusUnprocessableEntity},
		{"too long runes", `{"locale":"en","message":"` + strings.Repeat("a", admincms.MaxHelpFeedbackMessageRunes+1) + `"}`, http.StatusUnprocessableEntity},
		{"oversized body", `{"locale":"en","message":"` + strings.Repeat("b", admincms.MaxHelpFeedbackBodyBytes+100) + `"}`, http.StatusRequestEntityTooLarge},
	}
	for _, tc := range invalidCases {
		if rec := do(http.MethodPost, "/api/v1/help/feedback", tc.body, stuTok, false); rec.Code != tc.want {
			t.Fatalf("%s: got %d, want %d: %s", tc.name, rec.Code, tc.want, rec.Body.String())
		}
	}

	// 8. Per-actor rate limit: invalid requests above did not consume quota; 5 valid succeed, 6th gets 429.
	for i := 0; i < admincms.MaxHelpFeedbackPerWindow; i++ {
		if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Valid report"}`, stuTok, false); rec.Code != http.StatusCreated {
			t.Fatalf("rate-limit request %d: got %d, want 201: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"One too many"}`, stuTok, false); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate-limit overflow: got %d, want 429: %s", rec.Code, rec.Body.String())
	}

	// Different actor is isolated from the first actor's rate limit.
	otherTok := makeTok("stu-other", auth.RoleStudent)
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"id","message":"Laporan lain"}`, otherTok, false); rec.Code != http.StatusCreated {
		t.Fatalf("other actor should not be limited: got %d: %s", rec.Code, rec.Body.String())
	}

	// Advancing clock past window allows submission again.
	now = now.Add(admincms.HelpFeedbackWindow + time.Second)
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"After window"}`, stuTok, false); rec.Code != http.StatusCreated {
		t.Fatalf("after window reset: got %d, want 201: %s", rec.Code, rec.Body.String())
	}
}

type fakeRedisEntry struct {
	count       int64
	expiresAt   time.Time
	windowToken string
}

// fakeRedisScripter implements redis.Scripter in memory to verify shared fixed-window behavior,
// expiry, hashed keys, and fail-closed 503 error handling without requiring an external Redis daemon.
type fakeRedisScripter struct {
	mu      sync.Mutex
	now     time.Time
	entries map[string]fakeRedisEntry
	keys    []string
	err     error
}

func fakeRedisInt64(v interface{}) (int64, error) {
	switch n := v.(type) {
	case int64:
		return n, nil
	case string:
		return strconv.ParseInt(n, 10, 64)
	default:
		return 0, errors.New("unexpected integer type")
	}
}

func (f *fakeRedisScripter) Eval(ctx context.Context, _ string, keys []string, args ...interface{}) *redis.Cmd {
	cmd := redis.NewCmd(ctx)
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.err != nil {
		cmd.SetErr(f.err)
		return cmd
	}
	if len(keys) != 1 {
		cmd.SetErr(errors.New("unexpected script args"))
		return cmd
	}
	key := keys[0]
	f.keys = append(f.keys, key)
	switch len(args) {
	case 3:
		newToken, ok := args[0].(string)
		if !ok {
			cmd.SetErr(errors.New("unexpected window token type"))
			return cmd
		}
		ttlMS, err := fakeRedisInt64(args[1])
		if err != nil {
			cmd.SetErr(err)
			return cmd
		}
		limit, err := fakeRedisInt64(args[2])
		if err != nil {
			cmd.SetErr(err)
			return cmd
		}
		cur, exists := f.entries[key]
		if !exists || !f.now.Before(cur.expiresAt) {
			cur = fakeRedisEntry{
				count:       1,
				expiresAt:   f.now.Add(time.Duration(ttlMS) * time.Millisecond),
				windowToken: newToken,
			}
			f.entries[key] = cur
			cmd.SetVal([]interface{}{int64(1), newToken})
			return cmd
		}
		if cur.count >= limit {
			cmd.SetVal([]interface{}{int64(0), ""})
			return cmd
		}
		cur.count++
		f.entries[key] = cur
		cmd.SetVal([]interface{}{int64(1), cur.windowToken})
		return cmd
	case 1:
		winToken, ok := args[0].(string)
		if !ok {
			cmd.SetErr(errors.New("unexpected window token type"))
			return cmd
		}
		cur, exists := f.entries[key]
		if !exists || cur.windowToken != winToken || cur.count <= 0 {
			cmd.SetVal(int64(0))
			return cmd
		}
		if cur.count <= 1 {
			delete(f.entries, key)
			cmd.SetVal(int64(0))
			return cmd
		}
		cur.count--
		f.entries[key] = cur
		cmd.SetVal(cur.count)
		return cmd
	default:
		cmd.SetErr(errors.New("unexpected script args"))
		return cmd
	}
}

func (f *fakeRedisScripter) EvalSha(ctx context.Context, sha string, keys []string, args ...interface{}) *redis.Cmd {
	return f.Eval(ctx, sha, keys, args...)
}

func (f *fakeRedisScripter) EvalRO(ctx context.Context, script string, keys []string, args ...interface{}) *redis.Cmd {
	return f.Eval(ctx, script, keys, args...)
}

func (f *fakeRedisScripter) EvalShaRO(ctx context.Context, sha string, keys []string, args ...interface{}) *redis.Cmd {
	return f.Eval(ctx, sha, keys, args...)
}

func (f *fakeRedisScripter) ScriptExists(ctx context.Context, hashes ...string) *redis.BoolSliceCmd {
	res := make([]bool, len(hashes))
	for i := range hashes {
		res[i] = true
	}
	return redis.NewBoolSliceResult(res, nil)
}

func (f *fakeRedisScripter) ScriptLoad(ctx context.Context, _ string) *redis.StringCmd {
	return redis.NewStringResult("fake-sha", nil)
}

func TestHelpFeedbackRedisLimiterAcrossReplicas(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-redis-test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	fake := &fakeRedisScripter{
		now:     time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC),
		entries: make(map[string]fakeRedisEntry),
	}
	sharedLimiter := admincms.NewRedisHelpFeedbackLimiter(fake, admincms.MaxHelpFeedbackPerWindow, admincms.HelpFeedbackWindow)

	h1 := admincms.NewHandlerWithRedis(admincms.NewService(), authSvc, nil)
	h1.SetHelpFeedbackLimiter(sharedLimiter)
	app1 := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{h1.RegisterRoutes}})

	h2 := admincms.NewHandlerWithRedis(admincms.NewService(), authSvc, nil)
	h2.SetHelpFeedbackLimiter(sharedLimiter)
	app2 := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{h2.RegisterRoutes}})

	makeTok := func(subject string, role auth.Role) string {
		claims := auth.TokenClaims{
			Role:      role,
			TokenType: "access",
			RegisteredClaims: jwt.RegisteredClaims{
				Subject:   subject,
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}

	post := func(app *server.App, tok string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Help report"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	rawStudentID := "stu-private-uuid-1234"
	rawOtherID := "stu-other-uuid-5678"
	tokA := makeTok(rawStudentID, auth.RoleStudent)
	tokB := makeTok(rawOtherID, auth.RoleStudent)
	hashActor := func(id string) string {
		sum := sha256.Sum256([]byte(id))
		return hex.EncodeToString(sum[:])
	}

	// 3 requests on replica 1 + 2 requests on replica 2 hit the shared limit of 5.
	for i := 0; i < 3; i++ {
		if rec := post(app1, tokA); rec.Code != http.StatusCreated {
			t.Fatalf("app1 req %d = %d, want 201: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	for i := 0; i < 2; i++ {
		if rec := post(app2, tokA); rec.Code != http.StatusCreated {
			t.Fatalf("app2 req %d = %d, want 201: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	// 6th request on replica 1 is rejected across replicas with 429.
	if rec := post(app1, tokA); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("6th req across replicas = %d, want 429: %s", rec.Code, rec.Body.String())
	}

	// Keys stored in Redis must use the versioned v2 prefix with the hashed actor ID and never raw IDs.
	fake.mu.Lock()
	recordedKeys := append([]string(nil), fake.keys...)
	fake.mu.Unlock()
	if len(recordedKeys) == 0 {
		t.Fatal("expected Redis limiter to record rate-limit keys")
	}
	expectedKeys := map[string]bool{
		"help:feedback:rl:v2:" + hashActor(rawStudentID): true,
		"help:feedback:rl:v2:" + hashActor(rawOtherID):   true,
	}
	for _, k := range recordedKeys {
		if strings.Contains(k, rawStudentID) || strings.Contains(k, rawOtherID) {
			t.Fatalf("redis rate-limit key leaked raw actor ID: %q", k)
		}
		if !strings.HasPrefix(k, "help:feedback:rl:v2:") || !expectedKeys[k] {
			t.Fatalf("unexpected redis rate-limit key %q; want help:feedback:rl:v2: + hashed actor ID", k)
		}
	}

	// Independent actor is unaffected.
	if rec := post(app2, tokB); rec.Code != http.StatusCreated {
		t.Fatalf("independent actor = %d, want 201: %s", rec.Code, rec.Body.String())
	}

	// Expiry reset allows actor A again.
	fake.mu.Lock()
	fake.now = fake.now.Add(admincms.HelpFeedbackWindow + time.Second)
	fake.mu.Unlock()
	if rec := post(app1, tokA); rec.Code != http.StatusCreated {
		t.Fatalf("after expiry reset = %d, want 201: %s", rec.Code, rec.Body.String())
	}

	// Redis failure fails closed with sanitized 503 and zero error leakage.
	fake.mu.Lock()
	fake.err = errors.New("redis secret://internal:6379 timeout")
	fake.mu.Unlock()
	errRec := post(app1, tokA)
	if errRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("redis outage = %d, want 503: %s", errRec.Code, errRec.Body.String())
	}
	if !strings.Contains(errRec.Body.String(), "unable to submit feedback") ||
		strings.Contains(errRec.Body.String(), "secret://") ||
		strings.Contains(errRec.Body.String(), "6379") {
		t.Fatalf("redis error response not sanitized: %s", errRec.Body.String())
	}
}

func TestHelpFeedbackAcceptsEscapedJSONMessage(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-escaped-test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	handler := admincms.NewHandler(admincms.NewService(), authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})

	claims := auth.TokenClaims{
		Role:      auth.RoleStudent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "stu-escaped",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}

	body := `{"locale":"en","message":"` + strings.Repeat(`\u00e9`, 700) + `"}`
	if len(body) <= 4096 {
		t.Fatalf("expected escaped payload (%d bytes) to exceed the old 4096-byte cap", len(body))
	}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("escaped 700-code-point message = %d, want 201: %s", rec.Code, rec.Body.String())
	}
}

func TestHelpFeedbackRefundsRateLimitSlotOnInsertFailure(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-refund-memory-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	cmsSvc := admincms.NewService()
	attempts := 0
	cmsSvc.SetFeedbackCreateHookForTest(func(context.Context, string, string, admincms.FeedbackCreateInput) (admincms.FeedbackTicket, error) {
		attempts++
		if attempts <= admincms.MaxHelpFeedbackPerWindow {
			return admincms.FeedbackTicket{}, errors.New("feedback insert failed")
		}
		return admincms.FeedbackTicket{ID: "fb-after-refund", Status: "OPEN"}, nil
	})
	handler := admincms.NewHandler(cmsSvc, authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})

	claims := auth.TokenClaims{
		Role:      auth.RoleStudent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "stu-refund",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}
	post := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Valid report"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	for i := 0; i < admincms.MaxHelpFeedbackPerWindow; i++ {
		if rec := post(); rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("insert failure %d = %d, want 503: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	if rec := post(); rec.Code != http.StatusCreated {
		t.Fatalf("submission after refunded insert failures = %d, want 201 (not 429): %s", rec.Code, rec.Body.String())
	}
}

func TestHelpFeedbackRedisLimiterRefundsOnInsertFailure(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-refund-redis-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	fake := &fakeRedisScripter{
		now:     time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC),
		entries: make(map[string]fakeRedisEntry),
	}
	cmsSvc := admincms.NewService()
	attempts := 0
	cmsSvc.SetFeedbackCreateHookForTest(func(context.Context, string, string, admincms.FeedbackCreateInput) (admincms.FeedbackTicket, error) {
		attempts++
		if attempts <= admincms.MaxHelpFeedbackPerWindow {
			return admincms.FeedbackTicket{}, errors.New("feedback insert failed")
		}
		return admincms.FeedbackTicket{ID: "fb-redis-refund", Status: "OPEN"}, nil
	})
	handler := admincms.NewHandlerWithRedis(cmsSvc, authSvc, nil)
	handler.SetHelpFeedbackLimiter(admincms.NewRedisHelpFeedbackLimiter(fake, admincms.MaxHelpFeedbackPerWindow, admincms.HelpFeedbackWindow))
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})

	claims := auth.TokenClaims{
		Role:      auth.RoleStudent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "stu-redis-refund",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}
	post := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Valid report"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	for i := 0; i < admincms.MaxHelpFeedbackPerWindow; i++ {
		if rec := post(); rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("redis insert failure %d = %d, want 503: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	fake.mu.Lock()
	remaining := len(fake.entries)
	fake.mu.Unlock()
	if remaining != 0 {
		t.Fatalf("expected refunded redis limiter keys to be cleared, got %d entries", remaining)
	}
	if rec := post(); rec.Code != http.StatusCreated {
		t.Fatalf("submission after refunded redis failures = %d, want 201 (not 429): %s", rec.Code, rec.Body.String())
	}
}

type helpFeedbackGate struct {
	started chan struct{}
	finish  chan error
}

func newHelpFeedbackGate() *helpFeedbackGate {
	return &helpFeedbackGate{
		started: make(chan struct{}),
		finish:  make(chan error, 1),
	}
}

func gatedFeedbackCreateHook(gates chan<- *helpFeedbackGate) func(context.Context, string, string, admincms.FeedbackCreateInput) (admincms.FeedbackTicket, error) {
	return func(context.Context, string, string, admincms.FeedbackCreateInput) (admincms.FeedbackTicket, error) {
		gate := newHelpFeedbackGate()
		gates <- gate
		close(gate.started)
		if err := <-gate.finish; err != nil {
			return admincms.FeedbackTicket{}, err
		}
		return admincms.FeedbackTicket{ID: "fb-gated", Status: "OPEN"}, nil
	}
}

func awaitHelpFeedbackGate(t *testing.T, gates <-chan *helpFeedbackGate) *helpFeedbackGate {
	t.Helper()
	select {
	case gate := <-gates:
		<-gate.started
		return gate
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for feedback insert hook")
		return nil
	}
}

func awaitHelpFeedbackResponse(t *testing.T, ch <-chan *httptest.ResponseRecorder) *httptest.ResponseRecorder {
	t.Helper()
	select {
	case rec := <-ch:
		return rec
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for feedback response")
		return nil
	}
}

func newHelpFeedbackTestToken(t *testing.T, cfg config.Config, subject string, role auth.Role) string {
	t.Helper()
	claims := auth.TokenClaims{
		Role:      role,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   subject,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func newHelpFeedbackTestApp(cfg config.Config, handler *admincms.Handler) *server.App {
	return server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})
}

func postHelpFeedbackTest(app *server.App, token string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Valid report"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)
	return rec
}

type helpFeedbackRefundHarness struct {
	name  string
	setup func(config.Config, *auth.Service, *admincms.Service) (*admincms.Handler, func())
}

func helpFeedbackRefundHarnesses() []helpFeedbackRefundHarness {
	return []helpFeedbackRefundHarness{
		{
			name: "memory",
			setup: func(cfg config.Config, authSvc *auth.Service, cmsSvc *admincms.Service) (*admincms.Handler, func()) {
				handler := admincms.NewHandler(cmsSvc, authSvc)
				now := time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC)
				handler.SetHelpFeedbackClockForTest(func() time.Time { return now })
				return handler, func() { now = now.Add(admincms.HelpFeedbackWindow + time.Second) }
			},
		},
		{
			name: "redis",
			setup: func(cfg config.Config, authSvc *auth.Service, cmsSvc *admincms.Service) (*admincms.Handler, func()) {
				fake := &fakeRedisScripter{
					now:     time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC),
					entries: make(map[string]fakeRedisEntry),
				}
				handler := admincms.NewHandlerWithRedis(cmsSvc, authSvc, nil)
				handler.SetHelpFeedbackLimiter(admincms.NewRedisHelpFeedbackLimiter(fake, admincms.MaxHelpFeedbackPerWindow, admincms.HelpFeedbackWindow))
				return handler, func() {
					fake.mu.Lock()
					fake.now = fake.now.Add(admincms.HelpFeedbackWindow + time.Second)
					fake.mu.Unlock()
				}
			},
		},
	}
}

func TestHelpFeedbackLateRefundDoesNotAffectNextWindow(t *testing.T) {
	for _, harness := range helpFeedbackRefundHarnesses() {
		t.Run(harness.name, func(t *testing.T) {
			cfg := config.Config{JWTAccessSecret: "help-late-refund-secret"}
			authSvc := auth.NewService(cfg, nil, nil, nil)
			cmsSvc := admincms.NewService()
			handler, advanceClock := harness.setup(cfg, authSvc, cmsSvc)
			app := newHelpFeedbackTestApp(cfg, handler)
			tok := newHelpFeedbackTestToken(t, cfg, "stu-late-refund", auth.RoleStudent)

			gates := make(chan *helpFeedbackGate, 16)
			cmsSvc.SetFeedbackCreateHookForTest(gatedFeedbackCreateHook(gates))

			// Window A reservation stays in flight while the window rolls over.
			recA := make(chan *httptest.ResponseRecorder, 1)
			go func() { recA <- postHelpFeedbackTest(app, tok) }()
			gateA := awaitHelpFeedbackGate(t, gates)

			advanceClock()

			// Fill window B to the limit with successful submissions.
			for i := 0; i < admincms.MaxHelpFeedbackPerWindow; i++ {
				recCh := make(chan *httptest.ResponseRecorder, 1)
				go func() { recCh <- postHelpFeedbackTest(app, tok) }()
				gate := awaitHelpFeedbackGate(t, gates)
				gate.finish <- nil
				rec := awaitHelpFeedbackResponse(t, recCh)
				if rec.Code != http.StatusCreated {
					t.Fatalf("window B request %d = %d, want 201: %s", i+1, rec.Code, rec.Body.String())
				}
			}

			// The late window A refund must not decrement window B's counter.
			gateA.finish <- errors.New("insert failed")
			recAOut := awaitHelpFeedbackResponse(t, recA)
			if recAOut.Code != http.StatusServiceUnavailable {
				t.Fatalf("window A failure = %d, want 503: %s", recAOut.Code, recAOut.Body.String())
			}

			nextRec := make(chan *httptest.ResponseRecorder, 1)
			go func() { nextRec <- postHelpFeedbackTest(app, tok) }()
			select {
			case rec := <-nextRec:
				if rec.Code != http.StatusTooManyRequests {
					t.Fatalf("window B after late refund = %d, want 429: %s", rec.Code, rec.Body.String())
				}
			case gate := <-gates:
				<-gate.started
				gate.finish <- nil
				<-nextRec
				t.Fatal("late refund from window A freed a slot in window B")
			case <-time.After(5 * time.Second):
				t.Fatal("timed out waiting for late-refund rate-limit response")
			}
		})
	}
}

func TestHelpFeedbackRefundFreesSlotAfterConcurrentReservations(t *testing.T) {
	for _, harness := range helpFeedbackRefundHarnesses() {
		t.Run(harness.name, func(t *testing.T) {
			cfg := config.Config{JWTAccessSecret: "help-inflight-refund-secret"}
			authSvc := auth.NewService(cfg, nil, nil, nil)
			cmsSvc := admincms.NewService()
			handler, _ := harness.setup(cfg, authSvc, cmsSvc)
			app := newHelpFeedbackTestApp(cfg, handler)
			tok := newHelpFeedbackTestToken(t, cfg, "stu-inflight-refund", auth.RoleStudent)

			gates := make(chan *helpFeedbackGate, 16)
			cmsSvc.SetFeedbackCreateHookForTest(gatedFeedbackCreateHook(gates))

			type pendingRequest struct {
				gate  *helpFeedbackGate
				recCh chan *httptest.ResponseRecorder
			}
			pending := make([]pendingRequest, 0, admincms.MaxHelpFeedbackPerWindow)
			for i := 0; i < admincms.MaxHelpFeedbackPerWindow; i++ {
				recCh := make(chan *httptest.ResponseRecorder, 1)
				go func() { recCh <- postHelpFeedbackTest(app, tok) }()
				gate := awaitHelpFeedbackGate(t, gates)
				pending = append(pending, pendingRequest{gate: gate, recCh: recCh})
			}

			// The 6th concurrent request is rejected without incrementing the counter.
			recSixthCh := make(chan *httptest.ResponseRecorder, 1)
			go func() { recSixthCh <- postHelpFeedbackTest(app, tok) }()
			select {
			case rec := <-recSixthCh:
				if rec.Code != http.StatusTooManyRequests {
					t.Fatalf("6th in-flight request = %d, want 429: %s", rec.Code, rec.Body.String())
				}
			case gate := <-gates:
				<-gate.started
				gate.finish <- nil
				<-recSixthCh
				t.Fatal("6th in-flight request was allowed past the limit")
			case <-time.After(5 * time.Second):
				t.Fatal("timed out waiting for 6th in-flight response")
			}

			// Refund one of the five reserved slots after its insert fails.
			pending[0].gate.finish <- errors.New("insert failed")
			recFailed := awaitHelpFeedbackResponse(t, pending[0].recCh)
			if recFailed.Code != http.StatusServiceUnavailable {
				t.Fatalf("failed insert = %d, want 503: %s", recFailed.Code, recFailed.Body.String())
			}

			recNextCh := make(chan *httptest.ResponseRecorder, 1)
			go func() { recNextCh <- postHelpFeedbackTest(app, tok) }()
			var gateNext *helpFeedbackGate
			select {
			case gateNext = <-gates:
				<-gateNext.started
			case rec := <-recNextCh:
				t.Fatalf("submission after refunded in-flight failure = %d, want allowed 201: %s", rec.Code, rec.Body.String())
			case <-time.After(5 * time.Second):
				t.Fatal("timed out waiting for submission after refund")
			}
			gateNext.finish <- nil
			recNext := awaitHelpFeedbackResponse(t, recNextCh)
			if recNext.Code != http.StatusCreated {
				t.Fatalf("submission after refunded in-flight failure = %d, want 201: %s", recNext.Code, recNext.Body.String())
			}

			// Release the remaining four in-flight submissions.
			for i := 1; i < len(pending); i++ {
				pending[i].gate.finish <- nil
				rec := awaitHelpFeedbackResponse(t, pending[i].recCh)
				if rec.Code != http.StatusCreated {
					t.Fatalf("remaining in-flight submission %d = %d, want 201: %s", i, rec.Code, rec.Body.String())
				}
			}
		})
	}
}

func TestHelpFeedbackReservationReleaseIsIdempotent(t *testing.T) {
	ctx := context.Background()
	cases := []struct {
		name       string
		newLimiter func() admincms.HelpFeedbackRateLimiter
	}{
		{
			name: "memory",
			newLimiter: func() admincms.HelpFeedbackRateLimiter {
				return admincms.NewMemoryHelpFeedbackLimiterForTest(2, admincms.HelpFeedbackWindow)
			},
		},
		{
			name: "redis",
			newLimiter: func() admincms.HelpFeedbackRateLimiter {
				fake := &fakeRedisScripter{
					now:     time.Date(2026, 12, 26, 22, 0, 0, 0, time.UTC),
					entries: make(map[string]fakeRedisEntry),
				}
				return admincms.NewRedisHelpFeedbackLimiter(fake, 2, admincms.HelpFeedbackWindow)
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			limiter := tc.newLimiter()
			const actorID = "stu-repeat-release"

			res1, err := limiter.Allow(ctx, actorID)
			if err != nil {
				t.Fatalf("first Allow: %v", err)
			}
			res2, err := limiter.Allow(ctx, actorID)
			if err != nil {
				t.Fatalf("second Allow: %v", err)
			}
			if !res1.Allowed || !res2.Allowed {
				t.Fatalf("first two reservations allowed = (%v, %v), want (true, true)", res1.Allowed, res2.Allowed)
			}

			// Release res1 twice (original + copied value, concurrently) and ensure only one slot is refunded.
			copied := res1
			var wg sync.WaitGroup
			wg.Add(2)
			go func() {
				defer wg.Done()
				if err := res1.Release(ctx); err != nil {
					t.Errorf("res1 Release: %v", err)
				}
			}()
			go func() {
				defer wg.Done()
				if err := copied.Release(ctx); err != nil {
					t.Errorf("copied res1 Release: %v", err)
				}
			}()
			wg.Wait()

			res3, err := limiter.Allow(ctx, actorID)
			if err != nil {
				t.Fatalf("third Allow: %v", err)
			}
			if !res3.Allowed {
				t.Fatal("third Allow was rejected; repeated Release should refund exactly one slot")
			}
			res4, err := limiter.Allow(ctx, actorID)
			if err != nil {
				t.Fatalf("fourth Allow: %v", err)
			}
			if res4.Allowed {
				t.Fatal("fourth Allow succeeded; repeated Release refunded more than one slot")
			}
		})
	}
}

type failingAuthStore struct {
	err error
}

func (f failingAuthStore) FindByIdentifier(_ context.Context, _ string) (*auth.CredentialRecord, error) {
	return nil, f.err
}

func (f failingAuthStore) FindByIDAndRole(_ context.Context, _ string, _ auth.Role) (*auth.Principal, error) {
	return nil, f.err
}

func (f failingAuthStore) RecentStarPointsFeed(_ context.Context, _ int) ([]auth.LiveFeedItem, error) {
	return nil, f.err
}

func TestHelpFeedbackSanitizesSessionError(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "help-session-err-secret"}
	sentinel := errors.New("pg_dsn=postgres://secret:pw@db/prod connection refused")
	authSvc := auth.NewService(cfg, failingAuthStore{err: sentinel}, nil, nil)
	handler := admincms.NewHandler(admincms.NewService(), authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})

	claims := auth.TokenClaims{
		Role:      auth.RoleStudent,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "stu-1",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
	if err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/help/feedback", strings.NewReader(`{"locale":"en","message":"Hello"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	app.Router.ServeHTTP(rec, req)

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("session infra error = %d, want 503: %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	if !strings.Contains(body, "unable to verify session") {
		t.Fatalf("expected sanitized message, got: %s", body)
	}
	for _, secret := range []string{"pg_dsn", "secret:pw", "connection refused"} {
		if strings.Contains(body, secret) {
			t.Fatalf("session error leaked %q: %s", secret, body)
		}
	}
}

func TestQuestionReportCreatesTicketWithExactQuestion(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "question-report-test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	handler := admincms.NewHandler(admincms.NewService(), authSvc)
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{handler.RegisterRoutes}})

	do := func(method, path, body, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}
	const path = "/api/v1/help/question-reports"
	student := testToken(t, cfg.JWTAccessSecret, "stu-report-private", auth.RoleStudent)
	admin := testToken(t, cfg.JWTAccessSecret, "admin-reader", auth.RoleAdmin)

	if rec := do(http.MethodPost, path, `{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR"}`, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("signed out: got %d, want 401: %s", rec.Code, rec.Body.String())
	}

	rejected := map[string]struct {
		body string
		want int
	}{
		"unknown template":  {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"no_such_template","seed":"42","reason":"UNCLEAR"}`, http.StatusBadRequest},
		"seed out of range": {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"9999999999999999999","reason":"UNCLEAR"}`, http.StatusBadRequest},
		"empty report":      {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","message":"  "}`, http.StatusBadRequest},
		"nul byte":          {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","message":"a\u0000b"}`, http.StatusBadRequest},
		"non-numeric seed":  {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"abc","reason":"UNCLEAR"}`, http.StatusUnprocessableEntity},
		"unknown mode":      {`{"locale":"en","mode":"OTHER","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR"}`, http.StatusUnprocessableEntity},
		"unknown reason":    {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","reason":"BORING"}`, http.StatusUnprocessableEntity},
		"spoofed source":    {`{"locale":"en","mode":"GALAXY_TRAINING","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR","questionCode":"x"}`, http.StatusUnprocessableEntity},
	}
	for name, tc := range rejected {
		if rec := do(http.MethodPost, path, tc.body, student); rec.Code != tc.want {
			t.Fatalf("%s: got %d, want %d: %s", name, rec.Code, tc.want, rec.Body.String())
		}
	}

	// One accepted report per mode. The last seed exceeds the integers JavaScript can represent.
	accepted := map[string]admincms.FeedbackTicket{}
	for _, want := range []struct {
		locale, message string
		ref             admincms.FeedbackQuestionRef
	}{
		{"en", "", admincms.FeedbackQuestionRef{TemplateCode: "g1_add_within_20", Seed: "42", Mode: "DAILY_ORBIT", Reason: "PICTURE"}},
		{"id", "Kuncinya salah", admincms.FeedbackQuestionRef{TemplateCode: "g1_add_within_20", Seed: "43", Mode: "SPACE_ACADEMY", Reason: "WRONG_ANSWER"}},
		{"en", "Typo in the story", admincms.FeedbackQuestionRef{TemplateCode: "g3_equiv_fraction", Seed: "44", Mode: "ASTRO_QUIZ"}},
		{"id", "", admincms.FeedbackQuestionRef{TemplateCode: "g3_equiv_fraction", Seed: "-1798412345678901235", Mode: "GALAXY_TRAINING", Reason: "SOUND"}},
	} {
		body, err := json.Marshal(admincms.QuestionReportInput{
			Locale: want.locale, Mode: want.ref.Mode, TemplateCode: want.ref.TemplateCode, Seed: want.ref.Seed,
			Reason: want.ref.Reason, Message: want.message,
		})
		if err != nil {
			t.Fatal(err)
		}
		rec := do(http.MethodPost, path, string(body), student)
		if rec.Code != http.StatusCreated {
			t.Fatalf("%s: got %d, want 201: %s", want.ref.Mode, rec.Code, rec.Body.String())
		}
		var receipt admincms.HelpFeedbackReceipt
		if err := json.Unmarshal(rec.Body.Bytes(), &receipt); err != nil || receipt.ID == "" || receipt.Status != "OPEN" {
			t.Fatalf("receipt = %+v, err %v", receipt, err)
		}
		ref := want.ref
		accepted[receipt.ID] = admincms.FeedbackTicket{Locale: want.locale, Message: want.message, Question: &ref}
	}

	rec := do(http.MethodGet, "/api/v1/admin/cms/overview", "", admin)
	var overview struct {
		Feedback  []admincms.FeedbackTicket `json:"feedback"`
		AuditLogs []admincms.AuditLogEntry  `json:"auditLogs"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &overview); err != nil {
		t.Fatalf("overview %d: %v", rec.Code, err)
	}
	found := 0
	for _, fb := range overview.Feedback {
		want, ok := accepted[fb.ID]
		if !ok {
			if fb.Question != nil {
				t.Fatalf("ticket %s should not carry a question reference", fb.ID)
			}
			continue
		}
		found++
		if fb.QuestionCode != admincms.QuestionReportCode || fb.Locale != want.Locale || fb.Message != want.Message ||
			fb.Question == nil || *fb.Question != *want.Question {
			t.Fatalf("ticket %+v (question %+v), want %+v (question %+v)", fb, fb.Question, want, want.Question)
		}
	}
	if found != len(accepted) {
		t.Fatalf("found %d report tickets, want %d", found, len(accepted))
	}
	if strings.Contains(rec.Body.String(), "stu-report-private") {
		t.Fatal("raw student ID leaked into the CMS overview")
	}

	// Question reports share the Help Center limit: one slot is left, then both routes answer 429.
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Fifth"}`, student); rec.Code != http.StatusCreated {
		t.Fatalf("fifth submission: got %d, want 201: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPost, path, `{"locale":"en","mode":"DAILY_ORBIT","templateCode":"g1_add_within_20","seed":"42","reason":"UNCLEAR"}`, student); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("sixth submission: got %d, want 429: %s", rec.Code, rec.Body.String())
	}
}

type helpLockedParentStore struct {
	records map[string]*auth.CredentialRecord
}

func (m *helpLockedParentStore) FindByIdentifier(_ context.Context, id string) (*auth.CredentialRecord, error) {
	if rec, ok := m.records[id]; ok {
		return rec, nil
	}
	return nil, auth.ErrNotFound
}

func (m *helpLockedParentStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	for _, rec := range m.records {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			p := rec.Principal
			return &p, nil
		}
	}
	return nil, auth.ErrNotFound
}

func (m *helpLockedParentStore) RecentStarPointsFeed(_ context.Context, _ int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func (m *helpLockedParentStore) FindPasswordHashByID(_ context.Context, id string, role auth.Role) (string, error) {
	for _, rec := range m.records {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			return rec.PasswordHash, nil
		}
	}
	return "", auth.ErrNotFound
}

func TestHelpEndpointsRejectLockedParentSessions(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("parentpw123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &helpLockedParentStore{
		records: map[string]*auth.CredentialRecord{
			"parent@help.test": {
				Principal: auth.Principal{
					ID:              "par-help-lock",
					Role:            auth.RoleParent,
					DisplayName:     "Parent Help",
					PreferredLocale: "en",
					Timezone:        "Asia/Jakarta",
				},
				PasswordHash: string(hash),
			},
		},
	}
	cfg := config.Load()
	cfg.AppEnv = "development"
	cfg.AllowedOrigins = []string{"http://localhost:5173"}
	authSvc := auth.NewService(cfg, store, nil, nil)
	cmsSvc := admincms.NewService()
	handler := admincms.NewHandler(cmsSvc, authSvc)
	app := server.New(server.Dependencies{
		Config:     cfg,
		Registrars: []server.ModuleRegistrar{handler.RegisterRoutes},
	})

	p, pair, err := authSvc.Login(context.Background(), "parent@help.test", "parentpw123")
	if err != nil {
		t.Fatalf("login failed: %v", err)
	}
	if err := authSvc.LockParentSession(context.Background(), *p); err != nil {
		t.Fatalf("lock failed: %v", err)
	}

	do := func(method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set("Authorization", "Bearer "+pair.AccessToken)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Help while locked"}`); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent POST /help/feedback expected 403, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodGet, "/api/v1/help/tickets", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent GET /help/tickets expected 403, got %d: %s", rec.Code, rec.Body.String())
	}

	if _, err := authSvc.ReauthenticateParent(context.Background(), *p, "parentpw123"); err != nil {
		t.Fatalf("reauthenticate failed: %v", err)
	}
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Help after unlock"}`); rec.Code != http.StatusCreated {
		t.Fatalf("unlocked parent POST /help/feedback expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodGet, "/api/v1/help/tickets", ""); rec.Code != http.StatusOK {
		t.Fatalf("unlocked parent GET /help/tickets expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}
