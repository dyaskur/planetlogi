package admincms_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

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
		if rec.Code != http.StatusOK {
			t.Fatalf("role %s: got %d, want 200: %s", role, rec.Code, rec.Body.String())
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
				if entry.ActorID != "actor-"+string(role) || entry.ActorRole != string(role) {
					t.Fatalf("audit for %s has actor=(%q,%q), want (%q,%q)", id, entry.ActorID, entry.ActorRole, "actor-"+string(role), role)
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
		if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"Valid report"}`, stuTok, false); rec.Code != http.StatusOK {
			t.Fatalf("rate-limit request %d: got %d, want 200: %s", i+1, rec.Code, rec.Body.String())
		}
	}
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"One too many"}`, stuTok, false); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate-limit overflow: got %d, want 429: %s", rec.Code, rec.Body.String())
	}

	// Different actor is isolated from the first actor's rate limit.
	otherTok := makeTok("stu-other", auth.RoleStudent)
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"id","message":"Laporan lain"}`, otherTok, false); rec.Code != http.StatusOK {
		t.Fatalf("other actor should not be limited: got %d: %s", rec.Code, rec.Body.String())
	}

	// Advancing clock past window allows submission again.
	now = now.Add(admincms.HelpFeedbackWindow + time.Second)
	if rec := do(http.MethodPost, "/api/v1/help/feedback", `{"locale":"en","message":"After window"}`, stuTok, false); rec.Code != http.StatusOK {
		t.Fatalf("after window reset: got %d, want 200: %s", rec.Code, rec.Body.String())
	}
}
