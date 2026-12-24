package stories

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
)

//go:generate cp ../../../../../content/stories/g1-g6-planet-stories.json .
//go:embed g1-g6-planet-stories.json
var embeddedStoryCatalog []byte

type storyPageDef struct {
	page       int
	sceneTheme string
	text       mathengine.LocaleText
}

type storyCatalogDoc struct {
	Version string `json:"version"`
	Planets []struct {
		Grade        int               `json:"grade"`
		Code         string            `json:"code"`
		AccentColor  string            `json:"accentColor"`
		Translations map[string]string `json:"translations"`
		Chapters     []struct {
			Index        int               `json:"index"`
			Code         string            `json:"code"`
			UnlockCostAC int               `json:"unlockCostAc"`
			Translations map[string]string `json:"translations"`
			Pages        []struct {
				Page       int               `json:"page"`
				SceneTheme string            `json:"sceneTheme"`
				Text       map[string]string `json:"text"`
			} `json:"pages"`
		} `json:"chapters"`
	} `json:"planets"`
}

// Every API instance serves the same validated content for this release.
var loadStoryCatalog = sync.OnceValues(func() ([]planetDef, []chapterDef) {
	planets, chapters, err := parseStoryCatalog(embeddedStoryCatalog)
	if err != nil {
		panic(fmt.Sprintf("invalid embedded Planet Stories catalog: %v", err))
	}
	return planets, chapters
})

func parseStoryCatalog(raw []byte) ([]planetDef, []chapterDef, error) {
	var doc storyCatalogDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, nil, fmt.Errorf("decode story catalog: %w", err)
	}
	if len(doc.Planets) != 6 {
		return nil, nil, fmt.Errorf("expected 6 planets, got %d", len(doc.Planets))
	}

	rawPlanets := make([]struct {
		def      planetDef
		chapters []chapterDef
	}, 0, len(doc.Planets))
	seenGrades := make(map[int]bool, 6)
	seenPlanetCodes := make(map[string]bool, 6)
	seenChapterCodes := make(map[string]bool)

	for _, p := range doc.Planets {
		if p.Grade < 1 || p.Grade > 6 || seenGrades[p.Grade] {
			return nil, nil, fmt.Errorf("invalid or duplicate planet grade %d", p.Grade)
		}
		code := strings.TrimSpace(p.Code)
		accent := strings.TrimSpace(p.AccentColor)
		enName := strings.TrimSpace(p.Translations["en"])
		idName := strings.TrimSpace(p.Translations["id"])
		if code == "" || seenPlanetCodes[code] || accent == "" || enName == "" || idName == "" {
			return nil, nil, fmt.Errorf("invalid planet metadata for grade %d (%q)", p.Grade, p.Code)
		}
		seenGrades[p.Grade] = true
		seenPlanetCodes[code] = true

		seenIndexes := make(map[int]bool)
		chs := make([]chapterDef, 0, len(p.Chapters))
		for _, ch := range p.Chapters {
			chCode := strings.TrimSpace(ch.Code)
			enTitle := strings.TrimSpace(ch.Translations["en"])
			idTitle := strings.TrimSpace(ch.Translations["id"])
			if chCode == "" || seenChapterCodes[chCode] || enTitle == "" || idTitle == "" {
				return nil, nil, fmt.Errorf("invalid chapter metadata for %q in planet %q", ch.Code, code)
			}
			if ch.Index < 0 || seenIndexes[ch.Index] || chCode != fmt.Sprintf("%s-ch%d", code, ch.Index) {
				return nil, nil, fmt.Errorf("invalid chapter index or code %q", chCode)
			}
			seenIndexes[ch.Index] = true
			if ch.Index == 0 {
				if ch.UnlockCostAC != 0 || len(ch.Pages) != 20 {
					return nil, nil, fmt.Errorf("opening chapter %q must cost 0 AC and have 20 pages", chCode)
				}
			} else {
				if ch.UnlockCostAC != ChapterUnlockCostAC || len(ch.Pages) != 20 {
					return nil, nil, fmt.Errorf("chapter %q must cost %d AC and have 20 pages", chCode, ChapterUnlockCostAC)
				}
			}

			pages := make([]storyPageDef, len(ch.Pages))
			for i, pg := range ch.Pages {
				theme := strings.TrimSpace(pg.SceneTheme)
				enText := strings.TrimSpace(pg.Text["en"])
				idText := strings.TrimSpace(pg.Text["id"])
				if pg.Page != i+1 || theme == "" || enText == "" || idText == "" {
					return nil, nil, fmt.Errorf("invalid page %d in chapter %q", i+1, chCode)
				}
				pages[i] = storyPageDef{
					page:       pg.Page,
					sceneTheme: theme,
					text:       mathengine.LocaleText{EN: enText, ID: idText},
				}
			}

			seenChapterCodes[chCode] = true
			chs = append(chs, chapterDef{
				code:         chCode,
				planetCode:   code,
				index:        ch.Index,
				unlockCostAC: ch.UnlockCostAC,
				title:        mathengine.LocaleText{EN: enTitle, ID: idTitle},
				planetName:   mathengine.LocaleText{EN: enName, ID: idName},
				grade:        p.Grade,
				accentColor:  accent,
				pages:        pages,
			})
		}
		if len(chs) != 3 || !seenIndexes[0] || !seenIndexes[1] || !seenIndexes[2] {
			return nil, nil, fmt.Errorf("planet %q must have chapters 0, 1 and 2", code)
		}
		sort.Slice(chs, func(i, j int) bool { return chs[i].index < chs[j].index })
		rawPlanets = append(rawPlanets, struct {
			def      planetDef
			chapters []chapterDef
		}{
			def: planetDef{
				grade:       p.Grade,
				code:        code,
				name:        mathengine.LocaleText{EN: enName, ID: idName},
				accentColor: accent,
			},
			chapters: chs,
		})
	}

	sort.Slice(rawPlanets, func(i, j int) bool { return rawPlanets[i].def.grade < rawPlanets[j].def.grade })
	planets := make([]planetDef, 0, len(rawPlanets))
	chapters := make([]chapterDef, 0, len(seenChapterCodes))
	for _, rp := range rawPlanets {
		planets = append(planets, rp.def)
		chapters = append(chapters, rp.chapters...)
	}
	return planets, chapters, nil
}
