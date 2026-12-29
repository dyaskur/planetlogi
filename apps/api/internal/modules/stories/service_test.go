package stories

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard/reqguardtest"
)

func TestPlanetStoriesOpeningFreeAndAtomic20ACUnlock(t *testing.T) {
	ledger := economy.NewMemoryLedger(economy.Wallet{StudentID: "stu-1", AstroCoins: 25, PilotLevel: 1})
	svc := NewService(ledger)

	planets := svc.ListPlanets(context.Background(), "stu-1", "en")
	if len(planets) != 6 {
		t.Fatalf("expected 6 Grade Planets, got %d", len(planets))
	}

	// Opening chapter is free, has 20 pages, and matches the embedded authored catalog
	_, chapters, err := parseStoryCatalog(embeddedStoryCatalog)
	if err != nil {
		t.Fatal(err)
	}
	var wantCh0, wantCh1 chapterDef
	for _, ch := range chapters {
		if ch.code == "terra_pebble-ch0" {
			wantCh0 = ch
		}
		if ch.code == "terra_pebble-ch1" {
			wantCh1 = ch
		}
	}

	openEN, err := svc.OpenChapter(context.Background(), "stu-1", "terra_pebble-ch0", "en")
	if err != nil || len(openEN.Pages) != 20 {
		t.Fatalf("expected 20-page free opening chapter, err=%v pages=%d", err, len(openEN.Pages))
	}
	openID, err := svc.OpenChapter(context.Background(), "stu-1", "terra_pebble-ch0", "id")
	if err != nil || len(openID.Pages) != 20 {
		t.Fatalf("expected 20-page ID opening chapter, err=%v pages=%d", err, len(openID.Pages))
	}
	if openEN.Pages[0].Text != wantCh0.pages[0].text.EN || openID.Pages[0].Text != wantCh0.pages[0].text.ID {
		t.Fatalf("opening page 1 does not match authored catalog: en=%q id=%q", openEN.Pages[0].Text, openID.Pages[0].Text)
	}
	if openEN.Pages[0].Text == openID.Pages[0].Text || strings.Contains(openEN.Pages[0].Text, "Page 1/20") {
		t.Fatalf("expected distinct localized authored prose, got en=%q id=%q", openEN.Pages[0].Text, openID.Pages[0].Text)
	}

	// Unlock Chapter 1 deducts 20 AC (25 -> 5), serves authored content, and is idempotent
	unlockedEN, err := svc.UnlockChapter(context.Background(), "stu-1", "terra_pebble-ch1", "en")
	if err != nil {
		t.Fatalf("unlock ch1 failed: %v", err)
	}
	if len(unlockedEN.Pages) != 20 || unlockedEN.Pages[0].Text != wantCh1.pages[0].text.EN {
		t.Fatalf("unlocked ch1 did not return authored EN content: len=%d p1=%q", len(unlockedEN.Pages), unlockedEN.Pages[0].Text)
	}
	unlockedID, err := svc.UnlockChapter(context.Background(), "stu-1", "terra_pebble-ch1", "id")
	if err != nil {
		t.Fatalf("idempotent unlock ch1 failed: %v", err)
	}
	if unlockedID.Pages[0].Text != wantCh1.pages[0].text.ID {
		t.Fatalf("unlocked ch1 did not return authored ID content: p1=%q", unlockedID.Pages[0].Text)
	}

	// Chapter 2 requires 20 AC but only 5 AC remains -> ErrInsufficientFunds
	if _, err := svc.UnlockChapter(context.Background(), "stu-1", "terra_pebble-ch2", "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("expected ErrInsufficientFunds for ch2, got %v", err)
	}
}

func TestAuthoredCatalogRendersAllGradePlanetsInEnglishAndIndonesian(t *testing.T) {
	ctx := t.Context()
	ledger := economy.NewMemoryLedger(
		economy.Wallet{StudentID: "all-chapters", AstroCoins: 1000, PilotLevel: 1},
		economy.Wallet{StudentID: "free-reader", AstroCoins: 0, PilotLevel: 1},
	)
	svc := NewService(ledger)
	planets, chapters, err := parseStoryCatalog(embeddedStoryCatalog)
	if err != nil {
		t.Fatal(err)
	}

	// Before unlocking, only each planet's opening chapter is accessible.
	for _, locale := range []string{"en", "id"} {
		summaries := svc.ListPlanets(ctx, "all-chapters", locale)
		if len(summaries) != len(planets) {
			t.Fatalf("locale %s returned %d planets; want %d", locale, len(summaries), len(planets))
		}
		for i, planet := range planets {
			summary := summaries[i]
			wantName := planet.name.EN
			if locale == "id" {
				wantName = planet.name.ID
			}
			if summary.Grade != planet.grade || summary.Code != planet.code || summary.Name != wantName || summary.AccentColor != planet.accentColor {
				t.Fatalf("locale %s planet %d mismatch: got %+v want name=%q grade=%d code=%q", locale, i, summary, wantName, planet.grade, planet.code)
			}
			if len(summary.Chapters) != 3 {
				t.Fatalf("planet %s has %d chapter summaries; want 3", planet.code, len(summary.Chapters))
			}
			for j, chSummary := range summary.Chapters {
				var chapter chapterDef
				for _, ch := range chapters {
					if ch.code == chSummary.Code {
						chapter = ch
					}
				}
				wantTitle := chapter.title.EN
				if locale == "id" {
					wantTitle = chapter.title.ID
				}
				if chapter.code == "" || chSummary.Index != j || chSummary.Title != wantTitle || chSummary.PageCount != 20 ||
					chSummary.UnlockCostAC != chapter.unlockCostAC || chSummary.Unlocked != (chapter.unlockCostAC == 0) {
					t.Fatalf("locale %s chapter summary mismatch: got %+v want title=%q", locale, chSummary, wantTitle)
				}
			}
		}
	}

	// The free opening chapter unlocks without debiting a 0-AC wallet.
	if _, err := svc.UnlockChapter(ctx, "free-reader", "terra_pebble-ch0", "en"); err != nil {
		t.Fatalf("free opening unlock with 0 AC failed: %v", err)
	}

	paidChapters := 0
	for _, chapter := range chapters {
		var viewEN, viewID ChapterViewer
		if chapter.unlockCostAC == 0 {
			viewEN, err = svc.OpenChapter(ctx, "all-chapters", chapter.code, "en")
			if err != nil {
				t.Fatalf("open free chapter %s EN: %v", chapter.code, err)
			}
			viewID, err = svc.OpenChapter(ctx, "all-chapters", chapter.code, "id")
			if err != nil {
				t.Fatalf("open free chapter %s ID: %v", chapter.code, err)
			}
		} else {
			paidChapters++
			viewEN, err = svc.UnlockChapter(ctx, "all-chapters", chapter.code, "en")
			if err != nil {
				t.Fatalf("unlock chapter %s EN: %v", chapter.code, err)
			}
			viewID, err = svc.OpenChapter(ctx, "all-chapters", chapter.code, "id")
			if err != nil {
				t.Fatalf("open unlocked chapter %s ID: %v", chapter.code, err)
			}
		}
		for _, tc := range []struct {
			locale string
			view   ChapterViewer
		}{{"en", viewEN}, {"id", viewID}} {
			wantPlanetName := chapter.planetName.EN
			wantTitle := chapter.title.EN
			if tc.locale == "id" {
				wantPlanetName = chapter.planetName.ID
				wantTitle = chapter.title.ID
			}
			if tc.view.PlanetCode != chapter.planetCode || tc.view.PlanetName != wantPlanetName ||
				tc.view.ChapterCode != chapter.code || tc.view.Title != wantTitle ||
				tc.view.AccentColor != chapter.accentColor || len(tc.view.Pages) != len(chapter.pages) {
				t.Fatalf("chapter %s locale %s metadata mismatch: %+v", chapter.code, tc.locale, tc.view)
			}
			for i, page := range tc.view.Pages {
				wantText := chapter.pages[i].text.EN
				if tc.locale == "id" {
					wantText = chapter.pages[i].text.ID
				}
				if page.Page != i+1 || page.SceneTheme != chapter.pages[i].sceneTheme || page.Text != wantText {
					t.Fatalf("chapter %s locale %s page %d mismatch: %+v want text=%q", chapter.code, tc.locale, i+1, page, wantText)
				}
			}
		}
	}
	if paidChapters != 12 {
		t.Fatalf("unlocked %d paid chapters; want 12", paidChapters)
	}
}

func TestChapterBookmarksStayWithinChapterAndEnforceAccess(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	const chapter = "terra_pebble-ch0"

	for _, tc := range []struct{ page, want int }{{10, 10}, {21, 20}, {0, 1}} {
		if err := svc.BookmarkPage(ctx, "reader", chapter, tc.page); err != nil {
			t.Fatal(err)
		}
		viewer, err := svc.OpenChapter(ctx, "reader", chapter, "id")
		if err != nil || viewer.LastPageRead != tc.want {
			t.Fatalf("bookmark %d: viewer page = %d, error = %v; want %d", tc.page, viewer.LastPageRead, err, tc.want)
		}
		other, err := svc.OpenChapter(ctx, "other-reader", chapter, "en")
		if err != nil || other.LastPageRead != 1 {
			t.Fatalf("other reader page = %d, error = %v; want 1", other.LastPageRead, err)
		}
		for _, planet := range svc.ListPlanets(ctx, "reader", "en") {
			for _, summary := range planet.Chapters {
				if summary.Code == chapter && summary.LastPageRead != tc.want {
					t.Fatalf("summary page = %d; want %d", summary.LastPageRead, tc.want)
				}
			}
		}
	}
	if err := svc.BookmarkPage(ctx, "reader", "unknown-chapter", 3); !errors.Is(err, ErrChapterNotFound) {
		t.Fatalf("bookmark unknown chapter err = %v; want ErrChapterNotFound", err)
	}
	if err := svc.BookmarkPage(ctx, "reader", "terra_pebble-ch1", 5); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("bookmark locked chapter err = %v; want ErrInsufficientFunds", err)
	}

	// Verify HTTP 403 on locked chapter bookmark and 404 on unknown chapter via handler
	fx := reqguardtest.New(t, auth.Principal{ID: "stu-locked", Role: auth.RoleStudent, Grade: 1, Timezone: "Asia/Jakarta"})
	_, api := humatest.New(t)
	NewHandler(svc, fx.Service).RegisterRoutes(nil, api)
	hdr := fx.BearerHeader(t, "stu-locked")
	body := bytes.NewBufferString(`{"page":4}`)
	if resp := api.Do(http.MethodPatch, "/api/v1/stories/chapters/terra_pebble-ch1/bookmark", hdr, body); resp.Code != http.StatusForbidden {
		t.Fatalf("locked bookmark HTTP status = %d; want 403 (%s)", resp.Code, resp.Body.String())
	}
	if resp := api.Do(http.MethodPatch, "/api/v1/stories/chapters/missing-ch/bookmark", hdr, bytes.NewBufferString(`{"page":2}`)); resp.Code != http.StatusNotFound {
		t.Fatalf("unknown bookmark HTTP status = %d; want 404 (%s)", resp.Code, resp.Body.String())
	}
}

func TestUnlockChapterDoesNotGrantAccessToAnotherReader(t *testing.T) {
	ctx := t.Context()
	ledger := economy.NewMemoryLedger(
		economy.Wallet{StudentID: "funded-reader", AstroCoins: 20},
		economy.Wallet{StudentID: "other-reader", AstroCoins: 19},
	)
	svc := NewService(ledger)
	const chapter = "terra_pebble-ch1"

	if _, err := svc.UnlockChapter(ctx, "funded-reader", chapter, "en"); err != nil {
		t.Fatalf("unlock with exactly 20 AC: %v", err)
	}
	if _, err := svc.OpenChapter(ctx, "funded-reader", chapter, "en"); err != nil {
		t.Fatalf("funded reader could not open unlocked chapter: %v", err)
	}
	if _, err := svc.UnlockChapter(ctx, "other-reader", chapter, "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("unlock with 19 AC = %v; want insufficient funds", err)
	}
	if _, err := svc.OpenChapter(ctx, "other-reader", chapter, "en"); !errors.Is(err, economy.ErrInsufficientFunds) {
		t.Fatalf("failed unlock granted access: %v", err)
	}
}

func TestParseStoryCatalogRejectsMalformedInput(t *testing.T) {
	if _, _, err := parseStoryCatalog([]byte(`{"planets":[]}`)); err == nil {
		t.Fatal("expected error for wrong planet count")
	}

	var doc storyCatalogDoc
	if err := json.Unmarshal(embeddedStoryCatalog, &doc); err != nil {
		t.Fatal(err)
	}
	// Missing Indonesian translation
	badLocale := doc
	badLocale.Planets[0].Chapters[0].Pages[0].Text["id"] = "  "
	raw, _ := json.Marshal(badLocale)
	if _, _, err := parseStoryCatalog(raw); err == nil {
		t.Fatal("expected error for empty Indonesian page text")
	}

	// Reload cleanly and break page numbering
	if err := json.Unmarshal(embeddedStoryCatalog, &doc); err != nil {
		t.Fatal(err)
	}
	doc.Planets[0].Chapters[0].Pages[2].Page = 99
	raw, _ = json.Marshal(doc)
	if _, _, err := parseStoryCatalog(raw); err == nil {
		t.Fatal("expected error for invalid page numbering")
	}

	// Reload cleanly and remove opening chapter
	if err := json.Unmarshal(embeddedStoryCatalog, &doc); err != nil {
		t.Fatal(err)
	}
	doc.Planets[0].Chapters[0].Index = 5
	raw, _ = json.Marshal(doc)
	if _, _, err := parseStoryCatalog(raw); err == nil {
		t.Fatal("expected error for missing opening chapter")
	}

	// Reload cleanly and drop a required follow-up chapter
	if err := json.Unmarshal(embeddedStoryCatalog, &doc); err != nil {
		t.Fatal(err)
	}
	doc.Planets[0].Chapters = doc.Planets[0].Chapters[:2]
	raw, _ = json.Marshal(doc)
	if _, _, err := parseStoryCatalog(raw); err == nil {
		t.Fatal("expected error for incomplete chapter sequence")
	}
}

func TestCompletionSurvivesReplay(t *testing.T) {
	ctx := t.Context()
	svc := NewService(nil)
	const chapter = "terra_pebble-ch0"
	for _, page := range []int{20, 1, 7} {
		if err := svc.BookmarkPage(ctx, "reader", chapter, page); err != nil {
			t.Fatal(err)
		}
	}
	view, err := svc.OpenChapter(ctx, "reader", chapter, "en")
	if err != nil || !view.Completed || view.LastPageRead != 7 {
		t.Fatalf("replay progress: %+v, %v", view, err)
	}
	worlds := svc.ListPlanets(ctx, "reader", "id")
	if !worlds[0].Chapters[0].Completed {
		t.Fatal("completion missing from chapter list")
	}
	other, err := svc.OpenChapter(ctx, "other", chapter, "en")
	if err != nil || other.Completed {
		t.Fatalf("completion leaked: %+v, %v", other, err)
	}
}
