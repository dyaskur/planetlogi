package leaderboards

import (
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

func TestEventsHubCreatorGallerySamplesLocalized(t *testing.T) {
	svc := NewService(economy.NewMemoryLedger())
	en := svc.GetEventsHub("Asia/Jakarta", "en")
	id := svc.GetEventsHub("Asia/Jakarta", "id")

	wantEN := []struct {
		id, title, summary string
	}{
		{"cr-1", "Rocket Fuel Fraction Relay", "Combine 1/4 and 3/4 fuel canisters to launch the PlanetLogi shuttle!"},
		{"cr-2", "Crater Perimeter Adventure", "Measure rectangular moon bases to shield Astro Buddies from meteor showers."},
	}
	wantID := []struct {
		id, title, summary string
	}{
		{"cr-1", "Estafet Pecahan Bahan Bakar Roket", "Gabungkan tabung bahan bakar 1/4 dan 3/4 untuk meluncurkan pesawat ulang-alik PlanetLogi!"},
		{"cr-2", "Petualangan Keliling Kawah", "Ukur pangkalan bulan berbentuk persegi panjang untuk melindungi Astro Buddy dari hujan meteor."},
	}
	if len(en.CreatorEntries) < len(wantEN) || len(id.CreatorEntries) < len(wantID) {
		t.Fatalf("expected sample creator entries in both locales, got en=%d id=%d", len(en.CreatorEntries), len(id.CreatorEntries))
	}
	for i, want := range wantEN {
		got := en.CreatorEntries[i]
		if got.ID != want.id || got.Title != want.title || got.Summary != want.summary || got.Status != "APPROVED" {
			t.Fatalf("en creator sample %d = %+v, want %+v", i, got, want)
		}
	}
	englishSamples := map[string]bool{}
	for _, want := range wantEN {
		englishSamples[want.title] = true
		englishSamples[want.summary] = true
	}
	for i, want := range wantID {
		got := id.CreatorEntries[i]
		if got.ID != want.id || got.Title != want.title || got.Summary != want.summary || got.Status != "APPROVED" {
			t.Fatalf("id creator sample %d = %+v, want %+v", i, got, want)
		}
		if englishSamples[got.Title] || englishSamples[got.Summary] {
			t.Fatalf("id creator sample %d still shows English copy: %+v", i, got)
		}
	}

	// Approved user-authored entries keep their own language even in id.
	svc.creatorList = append(svc.creatorList, CreatorSubmission{
		ID: "user-1", AuthorMask: "Siti R.", Grade: 5,
		Title: "My Moon Base Idea", Summary: "This was written by a student in English.",
		Status: "APPROVED",
	})
	idWithUser := svc.GetEventsHub("Asia/Jakarta", "id")
	foundUser := false
	for _, entry := range idWithUser.CreatorEntries {
		if entry.ID == "user-1" {
			foundUser = true
			if entry.Title != "My Moon Base Idea" || entry.Summary != "This was written by a student in English." {
				t.Fatalf("user-written entry was altered: %+v", entry)
			}
		}
	}
	if !foundUser {
		t.Fatal("approved user-written creator entry missing from hub")
	}
}
