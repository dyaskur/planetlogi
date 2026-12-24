package stories

import (
	"bytes"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestStoryPackParityAndAuthoredBilingualContent(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "..", "content", "stories", "g1-g6-planet-stories.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(raw, embeddedStoryCatalog) {
		t.Fatal("embedded g1-g6-planet-stories.json does not match content/stories/g1-g6-planet-stories.json; run go generate ./internal/modules/stories")
	}

	planets, chapters, err := parseStoryCatalog(embeddedStoryCatalog)
	if err != nil {
		t.Fatalf("parseStoryCatalog(embeddedStoryCatalog): %v", err)
	}
	if len(planets) != 6 {
		t.Fatalf("found %d planets; want 6", len(planets))
	}
	if len(chapters) != 18 {
		t.Fatalf("found %d chapters; want 18 (3 per planet)", len(chapters))
	}

	placeholderRE := regexp.MustCompile(`(?i)page \d+/20|halaman \d+/20|discovers clue #|solves star clue #|menemukan petunjuk #|memecahkan petunjuk bintang #|using grade |memakai matematika kelas `)
	seenEN := make(map[string]string, 360)
	seenID := make(map[string]string, 360)
	grades := make(map[int]bool, 6)

	for _, planet := range planets {
		if planet.grade < 1 || planet.grade > 6 || grades[planet.grade] {
			t.Errorf("invalid or duplicate grade %d", planet.grade)
		}
		grades[planet.grade] = true

		t.Run(planet.code, func(t *testing.T) {
			if strings.TrimSpace(planet.name.EN) == "" || strings.TrimSpace(planet.name.ID) == "" {
				t.Errorf("missing bilingual planet name for %s", planet.code)
			}
			chCount := 0
			openings := 0
			for _, chapter := range chapters {
				if chapter.planetCode != planet.code {
					continue
				}
				chCount++
				if chapter.index == 0 {
					openings++
					if chapter.unlockCostAC != 0 {
						t.Errorf("opening chapter %s costs %d AC; want 0", chapter.code, chapter.unlockCostAC)
					}
				} else if chapter.unlockCostAC != ChapterUnlockCostAC {
					t.Errorf("chapter %s costs %d AC; want %d", chapter.code, chapter.unlockCostAC, ChapterUnlockCostAC)
				}
				if len(chapter.pages) != 20 {
					t.Errorf("chapter %s has %d pages; want 20", chapter.code, len(chapter.pages))
				}
				for i, page := range chapter.pages {
					if page.page != i+1 || strings.TrimSpace(page.sceneTheme) == "" {
						t.Errorf("chapter %s page %d has invalid page number or missing scene", chapter.code, i+1)
					}
					en := strings.TrimSpace(page.text.EN)
					id := strings.TrimSpace(page.text.ID)
					if en == "" || id == "" {
						t.Errorf("chapter %s page %d missing en/id text", chapter.code, i+1)
					}
					if en == id {
						t.Errorf("chapter %s page %d has identical en and id text: %q", chapter.code, i+1, en)
					}
					if placeholderRE.MatchString(en) || placeholderRE.MatchString(id) {
						t.Errorf("chapter %s page %d contains placeholder boilerplate: en=%q id=%q", chapter.code, i+1, en, id)
					}
					if prev, dup := seenEN[en]; dup {
						t.Errorf("duplicate EN text between %s and %s page %d: %q", prev, chapter.code, i+1, en)
					}
					seenEN[en] = chapter.code
					if prev, dup := seenID[id]; dup {
						t.Errorf("duplicate ID text between %s and %s page %d: %q", prev, chapter.code, i+1, id)
					}
					seenID[id] = chapter.code
				}
			}
			if chCount != 3 || openings != 1 {
				t.Errorf("planet %s has %d chapters and %d openings; want 3 and 1", planet.code, chCount, openings)
			}
		})
	}
}
