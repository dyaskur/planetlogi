package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/config"
	"github.com/dyaskur/planetlogi/apps/api/internal/server"
)

func TestPublicInitialsNeverShowAWholeWord(t *testing.T) {
	for in, want := range map[string]string{
		"Raka S.": "R. S.", "Budi R.": "B. R.", "Budi": "B. P.", "maya@space.io R.": "M. R.",
		"081234567890 R.": "P. R.", "+62812 R.": "P. R.", "": "P. P.", "Élan 李": "É. 李.",
	} {
		if got := PublicInitials(in); got != want {
			t.Errorf("PublicInitials(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestMaskedNameKeepsNoContactDetails(t *testing.T) {
	for in, want := range map[string]string{
		"Raka Putra": "Raka S.", "raka@example.com": "R. S.", "081234567890": "P. S.",
		"+62 812 3456 789": "P. S.",
	} {
		if got := BuildMaskedDisplayName(in, "Ibu Sari"); got != want {
			t.Errorf("BuildMaskedDisplayName(%q) = %q, want %q", in, got, want)
		}
	}
}

type feedStore struct {
	memoryStore
	items []LiveFeedItem
}

func (f *feedStore) RecentStarPointsFeed(context.Context, int) ([]LiveFeedItem, error) {
	return append([]LiveFeedItem{}, f.items...), nil
}

func TestLiveFeedEndpointHidesFewPilotsAndNames(t *testing.T) {
	store := &feedStore{}
	cfg := config.Load()
	app := server.New(server.Dependencies{Config: cfg, Registrars: []server.ModuleRegistrar{NewHandler(NewService(cfg, store, nil, nil), cfg).RegisterRoutes}})
	names := []string{"Raka S.", "maya@space.io R.", "Budi"}
	for n := range len(names) + 1 {
		store.items = nil
		for _, name := range names[:n] {
			store.items = append(store.items, LiveFeedItem{MaskedName: name})
		}
		rec := httptest.NewRecorder()
		app.Router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/live-feed", nil))
		var body struct {
			Items []LiveFeedItem `json:"items"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || rec.Code != http.StatusOK || body.Items == nil {
			t.Fatalf("%d pilots: %d %s", n, rec.Code, rec.Body.String())
		}
		if n < 3 {
			if len(body.Items) != 0 {
				t.Fatalf("%d pilots must not be listed", n)
			}
			continue
		}
		if len(body.Items) != 3 || body.Items[0].MaskedName != "R. S." || body.Items[1].MaskedName != "M. R." || body.Items[2].MaskedName != "B. P." {
			t.Fatalf("unexpected list %+v", body.Items)
		}
	}
}
