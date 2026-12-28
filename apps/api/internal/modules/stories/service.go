package stories

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sync"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
)

const ChapterUnlockCostAC = 20

var ErrChapterNotFound = errors.New("chapter not found")

type StoryPage struct {
	Page       int    `json:"page"`
	SceneTheme string `json:"sceneTheme"`
	Text       string `json:"text"`
}

type ChapterSummary struct {
	Code         string `json:"code"`
	Index        int    `json:"index"`
	Title        string `json:"title"`
	UnlockCostAC int    `json:"unlockCostAc"`
	Unlocked     bool   `json:"unlocked"`
	LastPageRead int    `json:"lastPageRead"`
	PageCount    int    `json:"pageCount"`
	Completed    bool   `json:"completed"`
}

type PlanetWorld struct {
	Grade       int              `json:"grade"`
	Code        string           `json:"code"`
	Name        string           `json:"name"`
	AccentColor string           `json:"accentColor"`
	Chapters    []ChapterSummary `json:"chapters"`
}

type ChapterViewer struct {
	PlanetCode   string      `json:"planetCode"`
	PlanetName   string      `json:"planetName"`
	ChapterCode  string      `json:"chapterCode"`
	Title        string      `json:"title"`
	AccentColor  string      `json:"accentColor"`
	LastPageRead int         `json:"lastPageRead"`
	Completed    bool        `json:"completed"`
	Pages        []StoryPage `json:"pages"`
}

type chapterDef struct {
	code         string
	planetCode   string
	index        int
	unlockCostAC int
	title        mathengine.LocaleText
	planetName   mathengine.LocaleText
	grade        int
	accentColor  string
	pages        []storyPageDef
}

type planetDef struct {
	grade       int
	code        string
	name        mathengine.LocaleText
	accentColor string
}

// storiesProgressDoc is the durable per-student entitlement document. It lives
// in the shared phase2_state store so unlocked chapters survive process
// restarts and are visible to every API instance.
type storiesProgressDoc struct {
	Unlocked  map[string]bool `json:"unlocked,omitempty"`  // chapterCode -> unlocked
	Bookmarks map[string]int  `json:"bookmarks,omitempty"` // chapterCode -> last page
	Completed map[string]bool `json:"completed,omitempty"`
}

const storiesProgressModule = "stories_progress_v1"

type Service struct {
	mu        sync.Mutex
	ledger    economy.Ledger
	pool      *pgxpool.Pool
	store     *state.PGStore // nil in in-memory (test) mode
	planets   []planetDef
	chapters  []chapterDef
	unlocked  map[string]map[string]bool // studentID -> chapterCode -> unlocked (memory mode only)
	bookmarks map[string]map[string]int  // studentID -> chapterCode -> page (memory mode only)
	completed map[string]map[string]bool
}

// NewService creates an in-memory service backed by the embedded authored story catalog.
func NewService(ledger economy.Ledger) *Service {
	p, c := loadStoryCatalog()
	return &Service{
		ledger:    ledger,
		planets:   p,
		chapters:  c,
		unlocked:  make(map[string]map[string]bool),
		bookmarks: make(map[string]map[string]int),
		completed: make(map[string]map[string]bool),
	}
}

// NewServiceWithPG creates a production service whose chapter entitlements and
// bookmarks are stored durably in PostgreSQL, shared across restarts and
// instances. Unlocks debit Astro Coins and persist the entitlement in one
// database transaction (CR-01).
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.pool = pool
	s.store = state.NewPGStore(pool)
	return s
}

func (s *Service) loadProgressPGErr(ctx context.Context, studentID string) (storiesProgressDoc, error) {
	var doc storiesProgressDoc
	if s.store == nil {
		return doc, nil
	}
	found, err := s.store.Load(ctx, studentID, storiesProgressModule, &doc)
	if err != nil {
		return storiesProgressDoc{}, err
	}
	if !found {
		return storiesProgressDoc{}, nil
	}
	return doc, nil
}

func (s *Service) isUnlockedLocked(studentID string, ch chapterDef) bool {
	if ch.unlockCostAC == 0 {
		return true
	}
	return s.unlocked[studentID] != nil && s.unlocked[studentID][ch.code]
}

func clampPage(page, pageCount int) int {
	if pageCount < 1 {
		return 1
	}
	if page < 1 {
		return 1
	}
	if page > pageCount {
		return pageCount
	}
	return page
}

func (s *Service) listPlanetsWithErr(ctx context.Context, studentID, locale string) ([]PlanetWorld, error) {
	var doc storiesProgressDoc
	if s.store != nil {
		var err error
		doc, err = s.loadProgressPGErr(ctx, studentID)
		if err != nil {
			return nil, err
		}
	} else {
		s.mu.Lock()
		defer s.mu.Unlock()
	}

	out := make([]PlanetWorld, 0, len(s.planets))
	for _, p := range s.planets {
		chs := make([]ChapterSummary, 0)
		for _, ch := range s.chapters {
			if ch.planetCode != p.code {
				continue
			}
			var lastPage int
			var unlocked, completed bool
			if s.store != nil {
				lastPage = clampPage(doc.Bookmarks[ch.code], len(ch.pages))
				unlocked = ch.unlockCostAC == 0 || doc.Unlocked[ch.code]
				completed = doc.Completed[ch.code] || doc.Bookmarks[ch.code] >= len(ch.pages)
			} else {
				lastPage = clampPage(s.bookmarks[studentID][ch.code], len(ch.pages))
				unlocked = s.isUnlockedLocked(studentID, ch)
				completed = s.completed[studentID][ch.code] || s.bookmarks[studentID][ch.code] >= len(ch.pages)
			}
			chs = append(chs, ChapterSummary{
				Code:         ch.code,
				Index:        ch.index,
				Title:        ch.title.For(locale),
				UnlockCostAC: ch.unlockCostAC,
				Unlocked:     unlocked,
				LastPageRead: lastPage,
				PageCount:    len(ch.pages),
				Completed:    completed,
			})
		}
		out = append(out, PlanetWorld{
			Grade:       p.grade,
			Code:        p.code,
			Name:        p.name.For(locale),
			AccentColor: p.accentColor,
			Chapters:    chs,
		})
	}
	return out, nil
}

func (s *Service) ListPlanets(ctx context.Context, studentID, locale string) []PlanetWorld {
	planets, err := s.listPlanetsWithErr(ctx, studentID, locale)
	if err != nil {
		return make([]PlanetWorld, 0)
	}
	return planets
}

func (s *Service) findChapter(code string) (chapterDef, bool) {
	for _, ch := range s.chapters {
		if ch.code == code {
			return ch, true
		}
	}
	return chapterDef{}, false
}

// UnlockChapter deducts 20 Astro Coins and persists the entitlement in the
// same database transaction, so a crash after the debit can never leave the
// chapter locked (and the idempotency key prevents double charges on retries).
func (s *Service) UnlockChapter(ctx context.Context, studentID, chapterCode, locale string) (ChapterViewer, error) {
	ch, ok := s.findChapter(chapterCode)
	if !ok {
		return ChapterViewer{}, fmt.Errorf("%w: %q", ErrChapterNotFound, chapterCode)
	}
	if s.store != nil {
		if ch.unlockCostAC == 0 {
			doc, err := s.loadProgressPGErr(ctx, studentID)
			if err != nil {
				return ChapterViewer{}, err
			}
			return buildViewer(ch, doc.Bookmarks[ch.code], doc.Completed[ch.code], locale), nil
		}

		var bookmark int
		var completed bool
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			needCharge := false
			if err := s.store.SaveMergedTx(ctx, tx, studentID, storiesProgressModule, func(current []byte) (any, error) {
				var doc storiesProgressDoc
				if len(current) > 0 {
					if err := json.Unmarshal(current, &doc); err != nil {
						return nil, err
					}
				}
				bookmark = doc.Bookmarks[ch.code]
				completed = doc.Completed[ch.code]
				if doc.Unlocked[ch.code] {
					return doc, nil
				}
				if doc.Unlocked == nil {
					doc.Unlocked = make(map[string]bool)
				}
				doc.Unlocked[ch.code] = true
				needCharge = true
				return doc, nil
			}); err != nil {
				return err
			}
			if needCharge && s.ledger != nil {
				if _, err := economy.ApplyBatchInTx(ctx, tx, s.ledger, []economy.MutationRequest{
					{
						StudentID:      studentID,
						Currency:       economy.CurrencyAC,
						Delta:          -int64(ch.unlockCostAC),
						SourceType:     "STORY_UNLOCK",
						SourceID:       ch.code,
						IdempotencyKey: fmt.Sprintf("story_unlock:%s:%s", studentID, ch.code),
					},
				}); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return ChapterViewer{}, err
		}
		return buildViewer(ch, bookmark, completed, locale), nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.isUnlockedLocked(studentID, ch) {
		if s.ledger != nil {
			if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyAC,
				Delta:          -int64(ch.unlockCostAC),
				SourceType:     "STORY_UNLOCK",
				SourceID:       ch.code,
				IdempotencyKey: fmt.Sprintf("story_unlock:%s:%s", studentID, ch.code),
			}); err != nil {
				return ChapterViewer{}, err
			}
		}
		if s.unlocked[studentID] == nil {
			s.unlocked[studentID] = make(map[string]bool)
		}
		s.unlocked[studentID][ch.code] = true
	}
	return buildViewer(ch, s.bookmarks[studentID][ch.code], s.completed[studentID][ch.code], locale), nil
}

func (s *Service) OpenChapter(ctx context.Context, studentID, chapterCode, locale string) (ChapterViewer, error) {
	ch, ok := s.findChapter(chapterCode)
	if !ok {
		return ChapterViewer{}, fmt.Errorf("%w: %q", ErrChapterNotFound, chapterCode)
	}
	if s.store != nil {
		doc, err := s.loadProgressPGErr(ctx, studentID)
		if err != nil {
			return ChapterViewer{}, err
		}
		if ch.unlockCostAC > 0 && !doc.Unlocked[ch.code] {
			return ChapterViewer{}, economy.ErrInsufficientFunds
		}
		return buildViewer(ch, doc.Bookmarks[ch.code], doc.Completed[ch.code], locale), nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.isUnlockedLocked(studentID, ch) {
		return ChapterViewer{}, economy.ErrInsufficientFunds
	}
	return buildViewer(ch, s.bookmarks[studentID][ch.code], s.completed[studentID][ch.code], locale), nil
}

func (s *Service) BookmarkPage(ctx context.Context, studentID, chapterCode string, page int) error {
	ch, ok := s.findChapter(chapterCode)
	if !ok {
		return ErrChapterNotFound
	}
	page = clampPage(page, len(ch.pages))
	if s.store != nil {
		return s.store.SaveMerged(ctx, studentID, storiesProgressModule, func(current []byte) (any, error) {
			var doc storiesProgressDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			if ch.unlockCostAC > 0 && !doc.Unlocked[ch.code] {
				return nil, economy.ErrInsufficientFunds
			}
			if doc.Bookmarks == nil {
				doc.Bookmarks = make(map[string]int)
			}
			if doc.Completed == nil {
				doc.Completed = make(map[string]bool)
			}
			if doc.Bookmarks[chapterCode] >= len(ch.pages) || page >= len(ch.pages) {
				doc.Completed[chapterCode] = true
			}
			doc.Bookmarks[chapterCode] = page
			return doc, nil
		})
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.isUnlockedLocked(studentID, ch) {
		return economy.ErrInsufficientFunds
	}
	if s.bookmarks[studentID] == nil {
		s.bookmarks[studentID] = make(map[string]int)
	}
	if s.completed[studentID] == nil {
		s.completed[studentID] = make(map[string]bool)
	}
	if s.bookmarks[studentID][chapterCode] >= len(ch.pages) || page >= len(ch.pages) {
		s.completed[studentID][chapterCode] = true
	}
	s.bookmarks[studentID][chapterCode] = page
	return nil
}

func buildViewer(ch chapterDef, rawBookmark int, completed bool, locale string) ChapterViewer {
	pages := make([]StoryPage, len(ch.pages))
	for i, pg := range ch.pages {
		pages[i] = StoryPage{
			Page:       pg.page,
			SceneTheme: pg.sceneTheme,
			Text:       pg.text.For(locale),
		}
	}
	return ChapterViewer{
		PlanetCode:   ch.planetCode,
		PlanetName:   ch.planetName.For(locale),
		ChapterCode:  ch.code,
		Title:        ch.title.For(locale),
		AccentColor:  ch.accentColor,
		LastPageRead: clampPage(rawBookmark, len(ch.pages)),
		Completed:    completed || rawBookmark >= len(ch.pages),
		Pages:        pages,
	}
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

// resolve returns the authenticated student ID and locale. Missing or invalid
// credentials map to HTTP 401 and non-student principals to HTTP 403; there is
// no shared demo identity in production routes.
func (h *Handler) resolve(ctx context.Context, in AuthIn) (string, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	ident, err := h.authSvc.ResolveStudent(ctx, tok)
	if err != nil {
		return "", locale, auth.StudentAuthHTTPError(err)
	}
	return ident.ID, locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "stories-list-planets",
		Method:      http.MethodGet,
		Path:        "/api/v1/stories/planets",
		Summary:     "List all 6 Planet Stories worlds and chapter unlock statuses",
		Tags:        []string{"Stories"},
	}, func(ctx context.Context, in *AuthIn) (*struct {
		Body struct {
			Planets []PlanetWorld `json:"planets"`
		}
	}, error) {
		id, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		planets, err := h.svc.listPlanetsWithErr(ctx, id, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("could not load Planet Stories; try again")
		}
		out := &struct {
			Body struct {
				Planets []PlanetWorld `json:"planets"`
			}
		}{}
		out.Body.Planets = planets
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "stories-open-chapter",
		Method:      http.MethodGet,
		Path:        "/api/v1/stories/chapters/{code}",
		Summary:     "Open an unlocked 20-page Planet Stories digital storybook",
		Tags:        []string{"Stories"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
	}) (*struct{ Body ChapterViewer }, error) {
		id, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		viewer, err := h.svc.OpenChapter(ctx, id, in.Code, locale)
		if err != nil {
			if errors.Is(err, economy.ErrInsufficientFunds) {
				return nil, huma.Error403Forbidden("chapter locked; unlock for 20 Astro Coins")
			}
			if errors.Is(err, ErrChapterNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("could not open story chapter; try again")
		}
		return &struct{ Body ChapterViewer }{Body: viewer}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "stories-unlock-chapter",
		Method:      http.MethodPost,
		Path:        "/api/v1/stories/chapters/{code}/unlock",
		Summary:     "Atomically deduct 20 Astro Coins to unlock a Planet Stories chapter",
		Tags:        []string{"Stories"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
	}) (*struct{ Body ChapterViewer }, error) {
		id, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		viewer, err := h.svc.UnlockChapter(ctx, id, in.Code, locale)
		if err != nil {
			if errors.Is(err, economy.ErrInsufficientFunds) {
				return nil, huma.Error400BadRequest("insufficient Astro Coins (20 AC required)")
			}
			if errors.Is(err, ErrChapterNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("could not unlock story chapter; try again")
		}
		return &struct{ Body ChapterViewer }{Body: viewer}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "stories-bookmark",
		Method:      http.MethodPatch,
		Path:        "/api/v1/stories/chapters/{code}/bookmark",
		Summary:     "Bookmark current storybook page number",
		Tags:        []string{"Stories"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
		Body struct {
			Page int `json:"page" minimum:"1" maximum:"20"`
		}
	}) (*struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}, error) {
		id, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		if err := h.svc.BookmarkPage(ctx, id, in.Code, in.Body.Page); err != nil {
			if errors.Is(err, economy.ErrInsufficientFunds) {
				return nil, huma.Error403Forbidden("chapter locked; unlock for 20 Astro Coins")
			}
			if errors.Is(err, ErrChapterNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("could not save bookmark; try again")
		}
		out := &struct {
			Body struct {
				OK bool `json:"ok"`
			}
		}{}
		out.Body.OK = true
		return out, nil
	})
}
