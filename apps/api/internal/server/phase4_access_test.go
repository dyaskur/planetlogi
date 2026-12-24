package server_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/admincms"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/braingalaxy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestPhase4Access(t *testing.T) {
	cfg := config.Config{JWTAccessSecret: "test-secret"}
	authSvc := auth.NewService(cfg, nil, nil, nil)
	brainSvc := braingalaxy.NewService(nil)
	brainSvc.SetClockForTest(func() time.Time { return time.Date(2026, 11, 27, 13, 0, 0, 0, time.UTC) })
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{
		admincms.NewHandler(admincms.NewService(), authSvc).RegisterRoutes,
		school.NewHandler(school.NewService(), authSvc).RegisterRoutes,
		braingalaxy.NewHandler(brainSvc, authSvc).RegisterRoutes,
	}})
	token := func(role auth.Role) string {
		t.Helper()
		claims := auth.TokenClaims{Role: role, TokenType: "access", RegisteredClaims: jwt.RegisteredClaims{Subject: "teacher-1", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}
		raw, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(cfg.JWTAccessSecret))
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	tests := []struct {
		method, path, body string
		role               auth.Role
		status             int
	}{
		{"GET", "/api/v1/admin/cms/overview", "", "", 401},
		{"GET", "/api/v1/admin/cms/overview", "", auth.RoleStudent, 403},
		{"GET", "/api/v1/admin/cms/overview", "", auth.RoleContentEditor, 200},
		{"POST", "/api/v1/admin/cms/questions", `{"code":"test","grade":3,"skillCode":"test","difficulty":2,"stemEn":"one","stemId":"satu","hintEn":"","hintId":"","correctAnswer":"1","solutionStepEn":"","solutionStepId":""}`, auth.RoleContentEditor, 200},
		{"POST", "/api/v1/admin/cms/questions", `{"code":"test","grade":3,"skillCode":"test","difficulty":2,"stemEn":"one","stemId":"satu","hintEn":"","hintId":"","correctAnswer":"1","solutionStepEn":"","solutionStepId":""}`, auth.RoleContentEditor, 409},
		{"POST", "/api/v1/admin/cms/questions", `{"id":"cms-q-1","status":"PUBLISHED","updatedAt":"2026-01-01T00:00:00Z","code":"test","grade":3,"skillCode":"test","difficulty":2,"stemEn":"one","stemId":"satu","hintEn":"","hintId":"","correctAnswer":"1","solutionStepEn":"","solutionStepId":""}`, auth.RoleContentEditor, 422},
		{"GET", "/api/v1/admin/cms/generator/preview", "", auth.RoleTeacher, 403},
		{"PATCH", "/api/v1/admin/cms/feedback/fb-1", `{"status":"unknown"}`, auth.RoleContentEditor, 400},
		{"POST", "/api/v1/admin/cms/questions/cms-q-1/publish", "", auth.RoleStudent, 403},
		{"GET", "/api/v1/teacher/classes", "", "", 401},
		{"GET", "/api/v1/teacher/classes", "", auth.RoleStudent, 403},
		{"GET", "/api/v1/teacher/classes", "", auth.RoleSchoolAdmin, 403},
		{"GET", "/api/v1/teacher/classes", "", auth.RoleTeacher, 200},
		{"POST", "/api/v1/teacher/rollover", `{"academicYear":2027}`, auth.RoleTeacher, 403},
		{"POST", "/api/v1/teacher/rollover", `{"academicYear":2027}`, auth.RoleAdmin, 200},
		{"GET", "/api/v1/brain-galaxy/hub", "", "", 401},
		{"GET", "/api/v1/brain-galaxy/hub", "", auth.RoleTeacher, 403},
		{"GET", "/api/v1/brain-galaxy/hub", "", auth.RoleStudent, 200},
		{"POST", "/api/v1/brain-galaxy/heartbeat", `{"gameId":"orbit-pairs","elapsedSec":10}`, auth.RoleTeacher, 403},
	}
	t.Run("closed heartbeat identifies operating hours", func(t *testing.T) {
		req := httptest.NewRequest("POST", "/api/v1/brain-galaxy/heartbeat", strings.NewReader(`{"gameId":"orbit-pairs","elapsedSec":10}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token(auth.RoleStudent))
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		if rec.Code != 403 || !strings.Contains(rec.Body.String(), "brain galaxy is outside operating hours") {
			t.Fatalf("expected closed response, got %d %s", rec.Code, rec.Body.String())
		}
	})
	for _, tc := range tests {
		t.Run(tc.method+tc.path+string(tc.role), func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			if tc.role != "" {
				req.Header.Set("Authorization", "Bearer "+token(tc.role))
			}
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.status {
				t.Fatalf("got %d, want %d: %s", rec.Code, tc.status, rec.Body.String())
			}
		})
	}
	t.Run("cookie and invalid tokens", func(t *testing.T) {
		for _, tc := range []struct {
			value  string
			status int
		}{
			{token(auth.RoleTeacher), 200}, {"invalid", 401},
		} {
			req := httptest.NewRequest("GET", "/api/v1/teacher/classes", nil)
			req.AddCookie(&http.Cookie{Name: "pl_access", Value: tc.value})
			rec := httptest.NewRecorder()
			app.Router.ServeHTTP(rec, req)
			if rec.Code != tc.status {
				t.Fatalf("got %d, want %d", rec.Code, tc.status)
			}
		}
	})
}
