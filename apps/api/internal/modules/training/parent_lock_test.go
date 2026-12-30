package training

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

type lockedParentMemoryStore struct {
	records map[string]*auth.CredentialRecord
}

func (m *lockedParentMemoryStore) FindByIdentifier(_ context.Context, id string) (*auth.CredentialRecord, error) {
	if rec, ok := m.records[id]; ok {
		return rec, nil
	}
	return nil, auth.ErrNotFound
}

func (m *lockedParentMemoryStore) FindByIDAndRole(_ context.Context, id string, role auth.Role) (*auth.Principal, error) {
	for _, rec := range m.records {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			p := rec.Principal
			return &p, nil
		}
	}
	return nil, auth.ErrNotFound
}

func (m *lockedParentMemoryStore) RecentStarPointsFeed(_ context.Context, _ int) ([]auth.LiveFeedItem, error) {
	return nil, nil
}

func (m *lockedParentMemoryStore) FindPasswordHashByID(_ context.Context, id string, role auth.Role) (string, error) {
	for _, rec := range m.records {
		if rec.Principal.ID == id && rec.Principal.Role == role {
			return rec.PasswordHash, nil
		}
	}
	return "", auth.ErrNotFound
}

func TestTrainingEndpointsRejectLockedParentSessions(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("parentpw123"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &lockedParentMemoryStore{
		records: map[string]*auth.CredentialRecord{
			"parent@lock.test": {
				Principal: auth.Principal{
					ID:              "demo-parent",
					Role:            auth.RoleParent,
					DisplayName:     "Parent Lock",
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
	svc := NewService(nil)
	app := server.New(server.Dependencies{
		Config: cfg,
		Registrars: []server.ModuleRegistrar{
			NewHandler(svc, authSvc).RegisterRoutes,
		},
	})

	p, pair, err := authSvc.Login(context.Background(), "parent@lock.test", "parentpw123")
	if err != nil {
		t.Fatalf("login failed: %v", err)
	}
	if err := authSvc.LockParentSession(context.Background(), *p); err != nil {
		t.Fatalf("lock failed: %v", err)
	}

	do := func(method, path string, body []byte) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+pair.AccessToken)
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, req)
		return rec
	}

	const childID = "demo-pilot1"
	putBody := []byte(`{"studentId":"` + childID + `","goalType":"QUESTIONS","targetValue":20}`)

	if rec := do(http.MethodGet, "/api/v1/training/skills?curriculum=ALL&grade=1&studentId="+childID, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent GET /skills expected 403, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodGet, "/api/v1/training/weekly-goal?studentId="+childID, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent GET /weekly-goal expected 403, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPut, "/api/v1/training/weekly-goal", putBody); rec.Code != http.StatusForbidden {
		t.Fatalf("locked parent PUT /weekly-goal expected 403, got %d: %s", rec.Code, rec.Body.String())
	}

	if _, err := authSvc.ReauthenticateParent(context.Background(), *p, "parentpw123"); err != nil {
		t.Fatalf("reauthenticate failed: %v", err)
	}
	if rec := do(http.MethodGet, "/api/v1/training/skills?curriculum=ALL&grade=1&studentId="+childID, nil); rec.Code != http.StatusOK {
		t.Fatalf("unlocked parent GET /skills expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodGet, "/api/v1/training/weekly-goal?studentId="+childID, nil); rec.Code != http.StatusOK {
		t.Fatalf("unlocked parent GET /weekly-goal expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := do(http.MethodPut, "/api/v1/training/weekly-goal", putBody); rec.Code != http.StatusOK {
		t.Fatalf("unlocked parent PUT /weekly-goal expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}
