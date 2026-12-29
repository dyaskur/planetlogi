package school_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
)

func newOnboardingTestServer(t *testing.T) (*chi.Mux, *school.Service, string) {
	t.Helper()
	const jwtSecret = "onboarding-test-jwt-secret-0123456789"
	authSvc := auth.NewService(config.Config{JWTAccessSecret: jwtSecret, JWTAccessTTL: time.Hour}, nil, nil, nil)
	svc := school.NewService()
	svc.SetBcryptCostForTest(bcrypt.MinCost)

	r := chi.NewRouter()
	cfg := huma.DefaultConfig("PlanetLogi Test API", "1.0.0")
	api := humachi.New(r, cfg)
	school.NewHandler(svc, authSvc).RegisterRoutes(r, api)
	return r, svc, jwtSecret
}

func mintRoleToken(t *testing.T, secret, userID string, role auth.Role) string {
	t.Helper()
	now := time.Now()
	claims := auth.TokenClaims{
		Role:      role,
		TokenType: "access",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour)),
		},
	}
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return tok
}

func doJSONReq(r *chi.Mux, method, path, token string, body any) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestAdminSchoolOnboardingRBAC(t *testing.T) {
	r, _, secret := newOnboardingTestServer(t)

	endpoints := []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/v1/admin/schools", nil},
		{http.MethodPost, "/api/v1/admin/schools", map[string]any{"name": "RBAC Test School"}},
		{http.MethodPost, "/api/v1/admin/schools/school-demo-1/members", map[string]any{
			"email": "rbac@school.edu", "displayName": "RBAC Staff", "role": "TEACHER",
		}},
		{http.MethodDelete, "/api/v1/admin/schools/school-demo-1/members/teacher-1", nil},
	}

	// Unauthenticated -> 401
	for _, ep := range endpoints {
		rec := doJSONReq(r, ep.method, ep.path, "", ep.body)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("unauthenticated %s %s: got %d, want 401 (body=%s)", ep.method, ep.path, rec.Code, rec.Body.String())
		}
	}

	// Non-ADMIN roles -> 403
	nonAdminRoles := []auth.Role{
		auth.RoleTeacher,
		auth.RoleSchoolAdmin,
		auth.RoleParent,
		auth.RoleStudent,
	}
	for _, role := range nonAdminRoles {
		tok := mintRoleToken(t, secret, "00000000-0000-0000-0000-000000000099", role)
		for _, ep := range endpoints {
			rec := doJSONReq(r, ep.method, ep.path, tok, ep.body)
			if rec.Code != http.StatusForbidden {
				t.Errorf("role %s %s %s: got %d, want 403 (body=%s)", role, ep.method, ep.path, rec.Code, rec.Body.String())
			}
		}
	}
}

func TestAdminSchoolOnboardingLifecycleAndHygiene(t *testing.T) {
	r, svc, secret := newOnboardingTestServer(t)
	adminTok := mintRoleToken(t, secret, "00000000-0000-0000-0000-000000000020", auth.RoleAdmin)

	// 1. Invalid timezone rejected -> 400
	badTZ := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools", adminTok, map[string]any{
		"name":     "Invalid TZ School",
		"timezone": "Mars/Olympus_Mons",
	})
	if badTZ.Code != http.StatusBadRequest {
		t.Fatalf("invalid timezone: got %d, want 400 (%s)", badTZ.Code, badTZ.Body.String())
	}

	// 2. Create school -> 201
	createRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools", adminTok, map[string]any{
		"name":          "SDN Pelangi Nusantara",
		"countryCode":   "ID",
		"timezone":      "Asia/Makassar",
		"rolloverMonth": 7,
		"rolloverDay":   1,
		"licenseSeats":  250,
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create school: got %d, want 201 (%s)", createRec.Code, createRec.Body.String())
	}
	var created school.AdminSchoolSummary
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal created school: %v", err)
	}
	if created.ID == "" || created.Timezone != "Asia/Makassar" || created.LicenseSeats != 250 {
		t.Fatalf("unexpected created school: %+v", created)
	}

	// 3. Case-insensitive duplicate name -> 409 Conflict
	dupRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools", adminTok, map[string]any{
		"name": "sdn pelangi nusantara",
	})
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate school name: got %d, want 409 (%s)", dupRec.Code, dupRec.Body.String())
	}

	// 4. Add new SCHOOL_ADMIN -> 201 with one-time tempPassword
	addAdminRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools/"+created.ID+"/members", adminTok, map[string]any{
		"email":       "Principal@Pelangi.sch.id",
		"displayName": "Ibu Ratna",
		"role":        "SCHOOL_ADMIN",
	})
	if addAdminRec.Code != http.StatusCreated {
		t.Fatalf("add school admin: got %d, want 201 (%s)", addAdminRec.Code, addAdminRec.Body.String())
	}
	var addedAdmin school.SchoolMemberResult
	if err := json.Unmarshal(addAdminRec.Body.Bytes(), &addedAdmin); err != nil {
		t.Fatalf("unmarshal added admin: %v", err)
	}
	if !addedAdmin.CreatedNew || addedAdmin.TempPassword == "" || addedAdmin.Email != "principal@pelangi.sch.id" {
		t.Fatalf("unexpected added admin: %+v", addedAdmin)
	}

	// 5. Duplicate membership in same school -> 409 Conflict
	dupMemRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools/"+created.ID+"/members", adminTok, map[string]any{
		"email": "principal@pelangi.sch.id",
		"role":  "SCHOOL_ADMIN",
	})
	if dupMemRec.Code != http.StatusConflict {
		t.Fatalf("duplicate membership: got %d, want 409 (%s)", dupMemRec.Code, dupMemRec.Body.String())
	}

	// 6. Incompatible role for existing email -> 409 Conflict
	conflictRoleRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools/"+created.ID+"/members", adminTok, map[string]any{
		"email": "principal@pelangi.sch.id",
		"role":  "TEACHER",
	})
	if conflictRoleRec.Code != http.StatusConflict {
		t.Fatalf("incompatible role conflict: got %d, want 409 (%s)", conflictRoleRec.Code, conflictRoleRec.Body.String())
	}

	// 7. Attach existing compatible SCHOOL_ADMIN to another school -> 201, createdNew=false, NO tempPassword
	attachRec := doJSONReq(r, http.MethodPost, "/api/v1/admin/schools/school-demo-1/members", adminTok, map[string]any{
		"email": "principal@pelangi.sch.id",
		"role":  "SCHOOL_ADMIN",
	})
	if attachRec.Code != http.StatusCreated {
		t.Fatalf("attach existing school admin: got %d, want 201 (%s)", attachRec.Code, attachRec.Body.String())
	}
	var attached school.SchoolMemberResult
	if err := json.Unmarshal(attachRec.Body.Bytes(), &attached); err != nil {
		t.Fatalf("unmarshal attached: %v", err)
	}
	if attached.CreatedNew || attached.TempPassword != "" {
		t.Fatalf("attaching existing account must not return tempPassword: %+v", attached)
	}

	// 8. Subsequent GET /api/v1/admin/schools must NEVER leak tempPassword and reports counts accurately
	listRec := doJSONReq(r, http.MethodGet, "/api/v1/admin/schools", adminTok, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list schools: got %d, want 200 (%s)", listRec.Code, listRec.Body.String())
	}
	if strings.Contains(listRec.Body.String(), addedAdmin.TempPassword) {
		t.Fatalf("GET /api/v1/admin/schools leaked plaintext tempPassword!")
	}
	if strings.Contains(listRec.Body.String(), "tempPassword") {
		t.Fatalf("GET /api/v1/admin/schools must not include tempPassword field")
	}
	var listResp struct {
		Schools []school.AdminSchoolSummary `json:"schools"`
	}
	if err := json.Unmarshal(listRec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("unmarshal list schools: %v", err)
	}
	var found bool
	for _, sc := range listResp.Schools {
		if sc.ID == created.ID {
			found = true
			if sc.StaffCount != 1 || len(sc.Staff) != 1 {
				t.Fatalf("expected 1 staff member for created school, got count=%d len=%d", sc.StaffCount, len(sc.Staff))
			}
		}
	}
	if !found {
		t.Fatalf("created school %s not found in GET /api/v1/admin/schools", created.ID)
	}

	// 9. Revoke membership -> 204, second revoke -> 404
	delRec := doJSONReq(r, http.MethodDelete, "/api/v1/admin/schools/"+created.ID+"/members/"+addedAdmin.UserID, adminTok, nil)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("revoke member: got %d, want 204 (%s)", delRec.Code, delRec.Body.String())
	}
	delAgain := doJSONReq(r, http.MethodDelete, "/api/v1/admin/schools/"+created.ID+"/members/"+addedAdmin.UserID, adminTok, nil)
	if delAgain.Code != http.StatusNotFound {
		t.Fatalf("revoke missing member: got %d, want 404 (%s)", delAgain.Code, delAgain.Body.String())
	}

	// 10. Audit log hygiene: actions recorded, zero plaintext passwords
	logs := svc.AuditLogsForTest()
	if len(logs) != 4 {
		t.Fatalf("expected 4 audit log entries (create school, add admin, attach admin, revoke admin), got %d: %+v", len(logs), logs)
	}
	rawLogs, _ := json.Marshal(logs)
	if strings.Contains(string(rawLogs), addedAdmin.TempPassword) {
		t.Fatalf("audit logs leaked plaintext tempPassword!")
	}
	if strings.Contains(strings.ToLower(string(rawLogs)), "password") {
		t.Fatalf("audit logs must not contain password fields: %s", string(rawLogs))
	}
	_ = context.Background()
}
