package customization

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AICSbench/planetlogi/apps/api/internal/mathengine"
	"github.com/AICSbench/planetlogi/apps/api/internal/modules/auth"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/economy"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/state"
)

const MissedBadgeRecoverCostAC = 20

type AvatarPack struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Items []string `json:"items"`
}

type AstroBuddyConfig struct {
	BodyShape    string `json:"bodyShape"` // round | star | pear | cube
	ColorHex     string `json:"colorHex"`
	HornsStyle   string `json:"hornsStyle"` // antennae | cat_ears | comet_horns | halo
	EyesStyle    string `json:"eyesStyle"`  // bright | starry | cyclops | visor
	MouthStyle   string `json:"mouthStyle"` // smile | grin | cat | whistle
	Adjective    string `json:"adjective"`
	FullName     string `json:"fullName"`
	AvatarPackID string `json:"avatarPackId"`
	AvatarItemID string `json:"avatarItemId"`
}

type ShowcaseEntry struct {
	Rank       int              `json:"rank"`
	MaskedName string           `json:"maskedName"`
	Grade      int              `json:"grade"`
	StarPoints int64            `json:"starPoints"`
	Buddy      AstroBuddyConfig `json:"buddy"`
}

// persistedShowcaseEntry carries the durable student linkage in shared_state
// while remaining hidden from public API responses (GetShowcase returns the
// public ShowcaseEntry shape without studentId).
type persistedShowcaseEntry struct {
	ShowcaseEntry
	StudentID string `json:"studentId,omitempty"`
}

type DailyBadgeCard struct {
	Date        string `json:"date"`
	DayOfMonth  int    `json:"dayOfMonth"`
	Tier        int    `json:"tier"` // 0=locked, 1=Bronze, 2=Silver, 3=Gold, 4=Holographic
	TierName    string `json:"tierName"`
	Category    string `json:"category"`
	TriviaTitle string `json:"triviaTitle"`
	TriviaFact  string `json:"triviaFact"`
	RecoverCost int    `json:"recoverCostAc"`
}

// customizationProgressDoc is the durable per-student document (Astro Buddy
// config + earned Daily Star Badge tiers + recovery markers). Stored in the
// shared phase2_state store so it survives restarts and is visible to every API instance.
type customizationProgressDoc struct {
	Buddy     *AstroBuddyConfig `json:"buddy,omitempty"`
	Badges    map[string]int    `json:"badges,omitempty"`    // YYYY-MM-DD -> tier (1..4)
	Recovered map[string]bool   `json:"recovered,omitempty"` // YYYY-MM-DD -> true if unlocked via 20 AC recovery
}

const customizationProgressModule = "customization_progress_v1"

type Service struct {
	mu        sync.Mutex
	ledger    economy.Ledger
	pool      *pgxpool.Pool
	store     *state.PGStore // nil in in-memory (test) mode
	buddies   map[string]AstroBuddyConfig
	badges    map[string]map[string]int  // studentID -> YYYY-MM-DD -> tier (1..4) (memory mode only)
	recovered map[string]map[string]bool // studentID -> YYYY-MM-DD -> recovered via AC (memory mode only)
	showcase  []ShowcaseEntry
	nowClock  func() time.Time
}

var CosmicColors = []string{
	"#6366F1", "#22D3EE", "#10B981", "#FBBF24", "#F97316",
	"#EC4899", "#A855F7", "#3B82F6", "#14B8A6", "#84CC16",
	"#EF4444", "#F43F5E", "#8B5CF6", "#06B6D4", "#F59E0B",
}

var CosmicAdjectives = []string{
	"Starry", "Cosmic", "Turbo", "Nebula", "Bouncy", "Solar", "Lunar", "Sparkling",
	"Comet", "Quasar", "Meteor", "Aurora", "Galactic", "Rocket", "Orbit", "Nova",
	"Crystal", "Velvet", "Sunny", "Swift", "Clever", "Mighty", "Zippy", "Dazzling",
	"Astro", "Plucky", "Radiant", "Bright", "Jolly", "Hyper", "Prism", "Stellar",
	"Glowing", "Breezy", "Cheery", "Zesty", "Nimble", "Brave", "Happy", "Lucky",
	"Super", "Mega", "Ultra", "Pixel", "Flash", "Cloudy", "Misty", "Dreamy",
	"Snappy", "Spunky",
}

// NewService creates an in-memory service for unit tests.
func NewService(ledger economy.Ledger) *Service {
	s := &Service{
		ledger:    ledger,
		buddies:   make(map[string]AstroBuddyConfig),
		badges:    make(map[string]map[string]int),
		recovered: make(map[string]map[string]bool),
		nowClock:  time.Now,
	}
	s.showcase = []ShowcaseEntry{
		{MaskedName: "Maya K.", Grade: 1, StarPoints: 68, Buddy: AstroBuddyConfig{BodyShape: "star", ColorHex: "#22D3EE", HornsStyle: "halo", EyesStyle: "starry", MouthStyle: "smile", Adjective: "Cosmic", FullName: "Cosmic Maya"}},
		{MaskedName: "Ethan L.", Grade: 1, StarPoints: 52, Buddy: AstroBuddyConfig{BodyShape: "round", ColorHex: "#FBBF24", HornsStyle: "antennae", EyesStyle: "visor", MouthStyle: "grin", Adjective: "Turbo", FullName: "Turbo Ethan"}},
		{MaskedName: "Raka S.", Grade: 1, StarPoints: 29, Buddy: AstroBuddyConfig{BodyShape: "round", ColorHex: "#6366F1", HornsStyle: "cat_ears", EyesStyle: "bright", MouthStyle: "smile", Adjective: "Starry", FullName: "Starry Raka"}},
		{MaskedName: "Siti R.", Grade: 2, StarPoints: 44, Buddy: AstroBuddyConfig{BodyShape: "pear", ColorHex: "#EC4899", HornsStyle: "comet_horns", EyesStyle: "bright", MouthStyle: "cat", Adjective: "Nova", FullName: "Nova Siti"}},
		{MaskedName: "Zero S.", Grade: 1, StarPoints: 0, Buddy: AstroBuddyConfig{BodyShape: "cube", ColorHex: "#10B981", FullName: "Hidden Zero"}}, // MUST be filtered out (<1 SP)
	}
	return s
}

// NewServiceWithPG creates a production service whose Astro Buddy config and
// earned Daily Star Badge tiers are stored durably in PostgreSQL.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.pool = pool
	s.store = state.NewPGStore(pool)
	return s
}

func (s *Service) now() time.Time {
	s.mu.Lock()
	fn := s.nowClock
	s.mu.Unlock()
	if fn == nil {
		return time.Now()
	}
	return fn()
}

// SetClockForTest overrides the clock used for date validation and monthly defaults.
func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	s.nowClock = fn
	s.mu.Unlock()
}

func (s *Service) loadProgressPGErr(ctx context.Context, studentID string) (customizationProgressDoc, error) {
	var doc customizationProgressDoc
	if s.store == nil {
		return doc, nil
	}
	found, err := s.store.Load(ctx, studentID, customizationProgressModule, &doc)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	if !found {
		return customizationProgressDoc{}, nil
	}
	return doc, nil
}

func (s *Service) loadProgressPG(ctx context.Context, studentID string) customizationProgressDoc {
	doc, err := s.loadProgressPGErr(ctx, studentID)
	if err != nil {
		return customizationProgressDoc{}
	}
	return doc
}

func AvatarPacks(locale string) []AvatarPack {
	return []AvatarPack{
		{ID: "space_pets", Name: mathengine.LocaleText{EN: "Space Pets", ID: "Hewan Antariksa"}.For(locale), Items: []string{"astro_fox", "orbit_pup", "lunar_cat"}},
		{ID: "sea_creatures", Name: mathengine.LocaleText{EN: "Cosmic Sea Creatures", ID: "Makhluk Laut Kosmik"}.For(locale), Items: []string{"star_whale", "nebula_octo", "coral_turtle"}},
		{ID: "frost_explorers", Name: mathengine.LocaleText{EN: "Frost Explorers", ID: "Penjelajah Es"}.For(locale), Items: []string{"cryo_penguin", "polar_bear", "snow_owl"}},
		{ID: "star_royals", Name: mathengine.LocaleText{EN: "Star Royals", ID: "Bangsawan Bintang"}.For(locale), Items: []string{"comet_princess", "solar_prince", "aurora_knight"}},
		{ID: "astro_dinos", Name: mathengine.LocaleText{EN: "Astro Dinos", ID: "Dino Astro"}.For(locale), Items: []string{"cosmic_rex", "tri_star", "stego_nova"}},
		{ID: "logi_crew", Name: mathengine.LocaleText{EN: "Logi Crew", ID: "Kru Logi"}.For(locale), Items: []string{"captain_logi", "engineer_miko", "scout_zara"}},
		{ID: "mini_bots", Name: mathengine.LocaleText{EN: "Mini Bots", ID: "Robot Mini"}.For(locale), Items: []string{"beep_bot", "spark_drone", "cube_ai"}},
		{ID: "mecha_pilots", Name: mathengine.LocaleText{EN: "Mecha Pilots", ID: "Pilot Mecha"}.For(locale), Items: []string{"mecha_alpha", "mecha_nova", "mecha_solaris"}},
	}
}

func (s *Service) GetBuddy(ctx context.Context, studentID, firstName string) AstroBuddyConfig {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store != nil {
		if b := s.loadProgressPG(ctx, studentID).Buddy; b != nil {
			return *b
		}
	} else if b, ok := s.buddies[studentID]; ok {
		return b
	}
	if firstName == "" {
		firstName = "Raka"
	}
	return AstroBuddyConfig{
		BodyShape:    "round",
		ColorHex:     "#6366F1",
		HornsStyle:   "antennae",
		EyesStyle:    "bright",
		MouthStyle:   "smile",
		Adjective:    "Starry",
		FullName:     "Starry " + firstName,
		AvatarPackID: "space_pets",
		AvatarItemID: "astro_fox",
	}
}

// SaveBuddy persists the Astro Buddy config durably (PG mode); a persistence
// failure is propagated so the client knows the save did not stick instead of
// receiving a false success.
func (s *Service) SaveBuddy(ctx context.Context, studentID, firstName string, cfg AstroBuddyConfig) (AstroBuddyConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if firstName == "" {
		firstName = "Raka"
	}
	// Strictly construct 2-part name from safe cosmic adjective list + first name (zero free-text risk!)
	adj := "Starry"
	for _, a := range CosmicAdjectives {
		if a == cfg.Adjective {
			adj = a
			break
		}
	}
	cfg.Adjective = adj
	cfg.FullName = adj + " " + firstName
	if s.store != nil {
		if err := s.store.SaveMerged(ctx, studentID, customizationProgressModule, func(current []byte) (any, error) {
			var doc customizationProgressDoc
			_ = json.Unmarshal(current, &doc)
			doc.Buddy = &cfg
			return doc, nil
		}); err != nil {
			return AstroBuddyConfig{}, err
		}
		if err := s.linkShowcaseEntry(ctx, studentID, firstName, cfg); err != nil {
			return AstroBuddyConfig{}, err
		}
		return cfg, nil
	}
	s.buddies[studentID] = cfg
	return cfg, nil
}

func (s *Service) linkShowcaseEntry(ctx context.Context, studentID, firstName string, cfg AstroBuddyConfig) error {
	if s.store == nil || s.pool == nil {
		return nil
	}
	var maskedName string
	var grade int
	if err := s.pool.QueryRow(ctx, `
		SELECT masked_display_name, grade FROM student_profiles WHERE id = $1::uuid
	`, studentID).Scan(&maskedName, &grade); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	}
	var starPoints int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COALESCE((SELECT total_sp FROM student_wallets WHERE student_id = $1::uuid), 0)
	`, studentID).Scan(&starPoints); err != nil {
		return err
	}
	maskedName = strings.TrimSpace(maskedName)
	if maskedName == "" {
		maskedName = strings.TrimSpace(firstName)
		if maskedName == "" {
			maskedName = "Pilot"
		}
	}
	return s.store.SaveSharedMerged(ctx, showcaseScope, showcaseKey, func(current []byte) (any, error) {
		var entries []persistedShowcaseEntry
		if len(current) > 0 && json.Unmarshal(current, &entries) == nil {
			// Keep the persisted list, including an intentionally empty showcase.
		} else {
			entries = make([]persistedShowcaseEntry, 0, len(s.showcase))
			for _, e := range s.showcase {
				entries = append(entries, persistedShowcaseEntry{ShowcaseEntry: e})
			}
		}
		updated := false
		for i := range entries {
			if entries[i].StudentID == studentID {
				entries[i].ShowcaseEntry = ShowcaseEntry{
					MaskedName: maskedName,
					Grade:      grade,
					StarPoints: starPoints,
					Buddy:      cfg,
				}
				updated = true
				break
			}
		}
		if !updated {
			entries = append(entries, persistedShowcaseEntry{
				ShowcaseEntry: ShowcaseEntry{
					MaskedName: maskedName,
					Grade:      grade,
					StarPoints: starPoints,
					Buddy:      cfg,
				},
				StudentID: studentID,
			})
		}
		return entries, nil
	})
}

// showcaseScope stores the Galaxy Showcase entry list in the shared
// shared_state store, so the entry set is consistent across restarts and API
// instances and future writes (e.g. moderation-approved entries) persist.
// Wiring real students' buddies and SP into the showcase (CR-13) is a
// deferred product decision — this only makes the entry store durable.
const (
	showcaseScope = "showcase"
	showcaseKey   = "entries"
)

// GetShowcase returns buddies ranked by SP for the selected grade (requires >=1 SP, masked names only).
// In durable (PG) mode the entries are loaded from the shared store; the demo
// seed list is written once on first use, and read errors fall back to the
// in-memory seed so the endpoint keeps working.
func (s *Service) GetShowcase(ctx context.Context, grade int) []ShowcaseEntry {
	entries := s.showcase
	if s.store != nil {
		var durable []persistedShowcaseEntry
		found, err := s.store.LoadShared(ctx, showcaseScope, showcaseKey, &durable)
		if err == nil && found {
			entries = make([]ShowcaseEntry, 0, len(durable))
			for _, p := range durable {
				entries = append(entries, p.ShowcaseEntry)
			}
		} else if err == nil {
			// Seed missing showcase atomically under row lock so concurrent readers
			// or writers cannot clobber each other's showcase entries (#15).
			var seeded []persistedShowcaseEntry
			hasSeeded := false
			if mergeErr := s.store.SaveSharedMerged(ctx, showcaseScope, showcaseKey, func(current []byte) (any, error) {
				var existing []persistedShowcaseEntry
				if len(current) > 0 && json.Unmarshal(current, &existing) == nil {
					seeded = existing
					hasSeeded = true
					return existing, nil
				}
				seeded = make([]persistedShowcaseEntry, 0, len(s.showcase))
				for _, e := range s.showcase {
					seeded = append(seeded, persistedShowcaseEntry{ShowcaseEntry: e})
				}
				hasSeeded = true
				return seeded, nil
			}); mergeErr == nil && hasSeeded {
				entries = make([]ShowcaseEntry, 0, len(seeded))
				for _, p := range seeded {
					entries = append(entries, p.ShowcaseEntry)
				}
			}
		}
	}
	filtered := make([]ShowcaseEntry, 0, len(entries))
	for _, e := range entries {
		if e.StarPoints < 1 {
			continue
		}
		if grade > 0 && e.Grade != grade {
			continue
		}
		filtered = append(filtered, e)
	}
	sort.Slice(filtered, func(i, j int) bool { return filtered[i].StarPoints > filtered[j].StarPoints })
	for i := range filtered {
		filtered[i].Rank = i + 1
	}
	return filtered
}

func tierName(tier int) string {
	switch tier {
	case 4:
		return "Holographic"
	case 3:
		return "Gold"
	case 2:
		return "Silver"
	case 1:
		return "Bronze"
	default:
		return "Locked"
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

// resolve returns the authenticated student identity, first name, and locale.
// Missing or invalid credentials map to HTTP 401 and non-students to HTTP 403.
func (h *Handler) resolve(ctx context.Context, in AuthIn) (auth.StudentIdentity, string, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	ident, err := h.authSvc.ResolveStudent(ctx, tok)
	if err != nil {
		return auth.StudentIdentity{}, "", locale, auth.StudentAuthHTTPError(err)
	}
	firstName := ident.DisplayName
	if fields := strings.Fields(firstName); len(fields) > 0 {
		firstName = fields[0]
	}
	return ident, firstName, locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "customization-options",
		Method:      http.MethodGet,
		Path:        "/api/v1/customization/options",
		Summary:     "Get 8 Avatar theme packs, 15 cosmic colors, 50 adjectives, and current Astro Buddy",
		Tags:        []string{"Customization"},
	}, func(ctx context.Context, in *AuthIn) (*struct {
		Body struct {
			Buddy       AstroBuddyConfig `json:"buddy"`
			AvatarPacks []AvatarPack     `json:"avatarPacks"`
			Colors      []string         `json:"colors"`
			Adjectives  []string         `json:"adjectives"`
		}
	}, error) {
		ident, name, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Buddy       AstroBuddyConfig `json:"buddy"`
				AvatarPacks []AvatarPack     `json:"avatarPacks"`
				Colors      []string         `json:"colors"`
				Adjectives  []string         `json:"adjectives"`
			}
		}{}
		out.Body.Buddy = h.svc.GetBuddy(ctx, ident.ID, name)
		out.Body.AvatarPacks = AvatarPacks(locale)
		out.Body.Colors = CosmicColors
		out.Body.Adjectives = CosmicAdjectives
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "customization-save-buddy",
		Method:      http.MethodPut,
		Path:        "/api/v1/customization/buddy",
		Summary:     "Save My Astro Buddy customization and Avatar choice",
		Tags:        []string{"Customization"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body AstroBuddyConfig
	}) (*struct{ Body AstroBuddyConfig }, error) {
		ident, name, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		cfg, err := h.svc.SaveBuddy(ctx, ident.ID, name, in.Body)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("could not save Astro Buddy; try again")
		}
		return &struct{ Body AstroBuddyConfig }{Body: cfg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "showcase-list",
		Method:      http.MethodGet,
		Path:        "/api/v1/showcase",
		Summary:     "Galaxy Showcase ranked by Star Points across Grades 1-6 (requires >=1 SP)",
		Tags:        []string{"Customization"},
	}, func(ctx context.Context, in *struct {
		Grade int `query:"grade" default:"1"`
	}) (*struct {
		Body struct {
			Entries []ShowcaseEntry `json:"entries"`
		}
	}, error) {
		out := &struct {
			Body struct {
				Entries []ShowcaseEntry `json:"entries"`
			}
		}{}
		out.Body.Entries = h.svc.GetShowcase(ctx, in.Grade)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "badges-calendar",
		Method:      http.MethodGet,
		Path:        "/api/v1/badges/calendar",
		Summary:     "Monthly Daily Star Badges trivia card calendar (Bronze/Silver/Gold/Holographic)",
		Tags:        []string{"Badges"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Month string `query:"month"`
	}) (*struct {
		Body struct {
			Cards []DailyBadgeCard `json:"cards"`
		}
	}, error) {
		ident, _, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		cards, err := h.svc.GetMonthlyBadges(ctx, ident.ID, ident.Timezone, in.Month, locale)
		if err != nil {
			if errors.Is(err, ErrInvalidBadgeMonth) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("could not load Daily Star Badges; try again")
		}
		out := &struct {
			Body struct {
				Cards []DailyBadgeCard `json:"cards"`
			}
		}{}
		out.Body.Cards = cards
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "badges-recover",
		Method:      http.MethodPost,
		Path:        "/api/v1/badges/recover",
		Summary:     "Unlock a missed Daily Star Badge for 20 Astro Coins",
		Tags:        []string{"Badges"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			Date string `json:"date"`
		}
	}) (*struct{ Body DailyBadgeCard }, error) {
		ident, _, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		card, err := h.svc.RecoverMissedBadge(ctx, ident.ID, ident.Timezone, in.Body.Date, locale)
		if err != nil {
			switch {
			case errors.Is(err, economy.ErrInsufficientFunds):
				return nil, huma.Error400BadRequest("insufficient Astro Coins (20 AC required)")
			case errors.Is(err, ErrBadgeAlreadyEarned):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrInvalidBadgeDate),
				errors.Is(err, ErrBadgeDateFuture),
				errors.Is(err, ErrBadgeDateNotMissed),
				errors.Is(err, ErrBadgeDateTooOld):
				return nil, huma.Error400BadRequest(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("could not recover Daily Star Badge; try again")
			}
		}
		return &struct{ Body DailyBadgeCard }{Body: card}, nil
	})
}
