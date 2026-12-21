package braingalaxy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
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
	"github.com/AICSbench/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	DefaultDailyCapSec = 25 * 60 // 25 minutes = 1500s
	GameEntryCostAC    = 1
)

var (
	ErrBrainGalaxyClosed = errors.New("brain galaxy is outside operating hours")
	ErrDailyLimitReached = errors.New("daily 25-minute healthy play limit reached")
	ErrGameNotFound      = errors.New("brain galaxy mini-game not found")
	ErrEntryNotPaid      = errors.New("game entry not unlocked for today")
)

type MiniGameZone struct {
	GameID        string `json:"gameId"`
	Zone          string `json:"zone"` // MEMORY | FLEXIBILITY | SPEED | PROBLEM_SOLVING | ADVENTURE
	Title         string `json:"title"`
	Description   string `json:"description"`
	Icon          string `json:"icon"`
	AccentColor   string `json:"accentColor"`
	EntryCostAC   int64  `json:"entryCostAc"`
	UnlockedToday bool   `json:"unlockedToday"`
	BestScore     int    `json:"bestScore"`
}

type HubStatus struct {
	LocalDate       string         `json:"localDate"`
	IsOpen          bool           `json:"isOpen"`
	WindowNotice    string         `json:"windowNotice"`
	AccountType     string         `json:"accountType"` // SCHOOL | INDIVIDUAL
	DailyCapSec     int            `json:"dailyCapSec"`
	UsedSec         int            `json:"usedSec"`
	RemainingSec    int            `json:"remainingSec"`
	IsLockedByTimer bool           `json:"isLockedByTimer"`
	Zones           []MiniGameZone `json:"zones"`
}

type HeartbeatResult struct {
	UsedSec         int  `json:"usedSec"`
	RemainingSec    int  `json:"remainingSec"`
	IsLockedByTimer bool `json:"isLockedByTimer"`
}

type ScoreSubmitResult struct {
	GameID       string `json:"gameId"`
	Score        int    `json:"score"`
	BestScore    int    `json:"bestScore"`
	IsNewRecord  bool   `json:"isNewRecord"`
	RemainingSec int    `json:"remainingSec"`
}

type ParentLimitConfig struct {
	AccountType string // SCHOOL (08-18) | INDIVIDUAL (08-20)
	DailyCapMin int    // 0..25
	StartHour   int
	EndHour     int
}

type sessionTracker struct {
	usedSec      int
	lastBeatAt   time.Time
	activeGameID string
}

type trackerDoc struct {
	UsedSec      int       `json:"usedSec"`
	LastBeatAt   time.Time `json:"lastBeatAt,omitempty"`
	ActiveGameID string    `json:"activeGameId,omitempty"`
}

type brainGalaxyDoc struct {
	DailyTrack   map[string]trackerDoc `json:"dailyTrack,omitempty"`   // localDate -> tracker
	EnteredGames map[string]bool       `json:"enteredGames,omitempty"` // localDate:gameID -> true
	HighScores   map[string]int        `json:"highScores,omitempty"`   // gameID -> best
}

const brainGalaxyStateModule = "brain_galaxy_v1"

type gameMeta struct {
	id          string
	zone        string
	title       mathengine.LocaleText
	description mathengine.LocaleText
	icon        string
	accentColor string
}

type Service struct {
	mu           sync.Mutex
	ledger       economy.Ledger
	pool         *pgxpool.Pool
	store        *state.PGStore
	games        []gameMeta
	parentLimits map[string]ParentLimitConfig
	dailyTrack   map[string]*sessionTracker // studentID:YYYY-MM-DD -> tracker
	enteredGames map[string]bool            // studentID:YYYY-MM-DD:gameID -> true
	highScores   map[string]int             // studentID:gameID -> best
	nowClock     func() time.Time
	enforceHours bool
}

func NewService(ledger economy.Ledger) *Service {
	return &Service{
		ledger:       ledger,
		games:        defaultGames(),
		parentLimits: make(map[string]ParentLimitConfig),
		dailyTrack:   make(map[string]*sessionTracker),
		enteredGames: make(map[string]bool),
		highScores:   make(map[string]int),
		nowClock:     time.Now,
		enforceHours: true,
	}
}

// NewServiceWithPG creates a production Brain Galaxy service whose daily timers,
// daily paid entries, high scores, and parent/school policies are persisted in PostgreSQL.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.pool = pool
	s.store = state.NewPGStore(pool)
	return s
}

func parseHourHHMM(raw string) (int, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) < 2 {
		return 0, false
	}
	h, err := strconv.Atoi(parts[0])
	if err != nil || h < 0 || h > 23 {
		return 0, false
	}
	return h, true
}

func (s *Service) loadParentLimitPG(ctx context.Context, studentID string) (ParentLimitConfig, bool) {
	if s.pool == nil || !reqguard.IsUUID(studentID) {
		return ParentLimitConfig{}, false
	}
	var capSec int
	var winStart, winEnd string
	var hasSchool bool
	err := s.pool.QueryRow(ctx, `
		SELECT brain_galaxy_daily_cap_sec,
		       brain_galaxy_window_start::text,
		       brain_galaxy_window_end::text,
		       (school_id IS NOT NULL)
		FROM student_profiles
		WHERE id = $1::uuid
	`, studentID).Scan(&capSec, &winStart, &winEnd, &hasSchool)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			return ParentLimitConfig{}, false
		}
		return ParentLimitConfig{}, false
	}
	acct := "INDIVIDUAL"
	if hasSchool {
		acct = "SCHOOL"
	}
	capMin := capSec / 60
	if capMin < 0 {
		capMin = 0
	}
	if capMin > 25 {
		capMin = 25
	}
	sh, _ := parseHourHHMM(winStart)
	eh, _ := parseHourHHMM(winEnd)
	return ParentLimitConfig{
		AccountType: acct,
		DailyCapMin: capMin,
		StartHour:   sh,
		EndHour:     eh,
	}, true
}

func (s *Service) hydrateStudentPG(ctx context.Context, studentID string) {
	if s.store == nil || !reqguard.IsUUID(studentID) {
		return
	}
	var doc brainGalaxyDoc
	found, err := s.store.Load(ctx, studentID, brainGalaxyStateModule, &doc)
	if err != nil || !found {
		return
	}
	for date, tr := range doc.DailyTrack {
		s.dailyTrack[studentID+":"+date] = &sessionTracker{
			usedSec:      tr.UsedSec,
			lastBeatAt:   tr.LastBeatAt,
			activeGameID: tr.ActiveGameID,
		}
	}
	for k, v := range doc.EnteredGames {
		if v {
			s.enteredGames[studentID+":"+k] = true
		}
	}
	for gameID, score := range doc.HighScores {
		if score > s.highScores[studentID+":"+gameID] {
			s.highScores[studentID+":"+gameID] = score
		}
	}
}

func (s *Service) persistStudentPG(ctx context.Context, studentID, localDate string, tr *sessionTracker, enteredGameID string, scoreGameID string, bestScore int) {
	if s.store == nil || !reqguard.IsUUID(studentID) {
		return
	}
	_ = s.store.SaveMerged(ctx, studentID, brainGalaxyStateModule, func(current []byte) (any, error) {
		var doc brainGalaxyDoc
		_ = json.Unmarshal(current, &doc)
		if doc.DailyTrack == nil {
			doc.DailyTrack = make(map[string]trackerDoc)
		}
		if doc.EnteredGames == nil {
			doc.EnteredGames = make(map[string]bool)
		}
		if doc.HighScores == nil {
			doc.HighScores = make(map[string]int)
		}
		if tr != nil && localDate != "" {
			prev := doc.DailyTrack[localDate]
			used := tr.usedSec
			if prev.UsedSec > used {
				used = prev.UsedSec
			}
			lastBeat := tr.lastBeatAt
			if prev.LastBeatAt.After(lastBeat) {
				lastBeat = prev.LastBeatAt
			}
			activeGame := tr.activeGameID
			if activeGame == "" {
				activeGame = prev.ActiveGameID
			}
			doc.DailyTrack[localDate] = trackerDoc{
				UsedSec:      used,
				LastBeatAt:   lastBeat,
				ActiveGameID: activeGame,
			}
		}
		if enteredGameID != "" && localDate != "" {
			doc.EnteredGames[localDate+":"+enteredGameID] = true
		}
		if scoreGameID != "" && bestScore > doc.HighScores[scoreGameID] {
			doc.HighScores[scoreGameID] = bestScore
		}
		return doc, nil
	})
}

func defaultGames() []gameMeta {
	return []gameMeta{
		{
			id:          "orbit-pairs",
			zone:        "MEMORY",
			title:       mathengine.LocaleText{EN: "Orbit Pairs", ID: "Pasangan Orbit"},
			description: mathengine.LocaleText{EN: "Flip cosmic cards to match equivalent math pairs!", ID: "Balik kartu kosmik untuk mencocokkan pasangan matematika!"},
			icon:        "🧠",
			accentColor: "#6366F1",
		},
		{
			id:          "rule-switcher",
			zone:        "FLEXIBILITY",
			title:       mathengine.LocaleText{EN: "Rule Switcher", ID: "Pengubah Aturan"},
			description: mathengine.LocaleText{EN: "Adapt quickly as target sorting rules switch between color and parity!", ID: "Beradaptasi cepat saat aturan penyortiran berganti warna dan angka!"},
			icon:        "🔀",
			accentColor: "#22D3EE",
		},
		{
			id:          "comet-blitz",
			zone:        "SPEED",
			title:       mathengine.LocaleText{EN: "Comet Blitz", ID: "Kilat Komet"},
			description: mathengine.LocaleText{EN: "Tap the larger cosmic value before comets cross the shield!", ID: "Ketuk nilai kosmik terbesar sebelum komet melewati perisai!"},
			icon:        "⚡",
			accentColor: "#FBBF24",
		},
		{
			id:          "balance-scale",
			zone:        "PROBLEM_SOLVING",
			title:       mathengine.LocaleText{EN: "Star Balance", ID: "Timbangan Bintang"},
			description: mathengine.LocaleText{EN: "Place asteroid weights to balance both sides of the cosmic scale!", ID: "Letakkan beban asteroid agar kedua sisi timbangan seimbang!"},
			icon:        "⚖️",
			accentColor: "#10B981",
		},
		{
			id:          "star-pathfinder",
			zone:        "ADVENTURE",
			title:       mathengine.LocaleText{EN: "Star Pathfinder", ID: "Penjelajah Bintang"},
			description: mathengine.LocaleText{EN: "Navigate your rover across numbered tiles to hit the exact target sum!", ID: "Arahkan rover melintasi petak angka untuk mencapai jumlah target!"},
			icon:        "🚀",
			accentColor: "#EC4899",
		},
	}
}

func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nowClock = fn
}

func (s *Service) SetEnforceHours(enforce bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.enforceHours = enforce
}

func (s *Service) SetParentLimit(studentID string, cfg ParentLimitConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if cfg.DailyCapMin < 0 {
		cfg.DailyCapMin = 0
	}
	if cfg.DailyCapMin > 25 {
		cfg.DailyCapMin = 25
	}
	s.parentLimits[studentID] = cfg
}

func (s *Service) effectiveWindowLocked(studentID string) (timewindow.Window, int, string) {
	cfg, ok := s.parentLimits[studentID]
	acct := "INDIVIDUAL"
	capSec := DefaultDailyCapSec
	w := timewindow.BrainGalaxyDefaultWindow
	if ok {
		if strings.EqualFold(cfg.AccountType, "SCHOOL") {
			acct = "SCHOOL"
			w = timewindow.BrainGalaxySchoolWindow
		}
		if cfg.DailyCapMin >= 0 && cfg.DailyCapMin <= 25 {
			capSec = cfg.DailyCapMin * 60
		}
		if cfg.StartHour > w.StartHour && cfg.StartHour < 23 {
			w.StartHour = cfg.StartHour
		}
		if cfg.EndHour > w.StartHour && cfg.EndHour < w.EndHour {
			w.EndHour = cfg.EndHour
		}
	}
	return w, capSec, acct
}

func (s *Service) getTrackerLocked(studentID, localDate string) *sessionTracker {
	key := studentID + ":" + localDate
	tr, ok := s.dailyTrack[key]
	if !ok {
		tr = &sessionTracker{}
		s.dailyTrack[key] = tr
	}
	return tr
}

func (s *Service) GetHub(studentID, tz, locale string) HubStatus {
	return s.GetHubContext(context.Background(), studentID, tz, locale)
}

func (s *Service) GetHubContext(ctx context.Context, studentID, tz, locale string) HubStatus {
	if cfg, ok := s.loadParentLimitPG(ctx, studentID); ok {
		s.SetParentLimit(studentID, cfg)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hydrateStudentPG(ctx, studentID)

	now := s.nowClock()
	w, capSec, acct := s.effectiveWindowLocked(studentID)
	eval := timewindow.Evaluate(now, tz, w)
	isOpen := eval.IsOpen || !s.enforceHours
	tr := s.getTrackerLocked(studentID, eval.LocalDate)

	remaining := capSec - tr.usedSec
	if remaining < 0 {
		remaining = 0
	}
	locked := remaining <= 0

	zones := make([]MiniGameZone, 0, len(s.games))
	for _, g := range s.games {
		entryKey := fmt.Sprintf("%s:%s:%s", studentID, eval.LocalDate, g.id)
		zones = append(zones, MiniGameZone{
			GameID:        g.id,
			Zone:          g.zone,
			Title:         g.title.For(locale),
			Description:   g.description.For(locale),
			Icon:          g.icon,
			AccentColor:   g.accentColor,
			EntryCostAC:   GameEntryCostAC,
			UnlockedToday: s.enteredGames[entryKey],
			BestScore:     s.highScores[studentID+":"+g.id],
		})
	}

	notice := mathengine.LocaleText{
		EN: fmt.Sprintf("Open %02d:00–%02d:00 local time • Healthy cap: %d min/day", w.StartHour, w.EndHour, capSec/60),
		ID: fmt.Sprintf("Buka %02d:00–%02d:00 waktu lokal • Batas sehat: %d menit/hari", w.StartHour, w.EndHour, capSec/60),
	}.For(locale)

	return HubStatus{
		LocalDate:       eval.LocalDate,
		IsOpen:          isOpen,
		WindowNotice:    notice,
		AccountType:     acct,
		DailyCapSec:     capSec,
		UsedSec:         tr.usedSec,
		RemainingSec:    remaining,
		IsLockedByTimer: locked,
		Zones:           zones,
	}
}

func (s *Service) EnterGame(ctx context.Context, studentID, tz, gameID, locale string) (MiniGameZone, HeartbeatResult, error) {
	if cfg, ok := s.loadParentLimitPG(ctx, studentID); ok {
		s.SetParentLimit(studentID, cfg)
	}
	s.mu.Lock()
	s.hydrateStudentPG(ctx, studentID)
	var found *gameMeta
	for i := range s.games {
		if s.games[i].id == gameID {
			found = &s.games[i]
			break
		}
	}
	if found == nil {
		s.mu.Unlock()
		return MiniGameZone{}, HeartbeatResult{}, ErrGameNotFound
	}

	now := s.nowClock()
	w, capSec, _ := s.effectiveWindowLocked(studentID)
	eval := timewindow.Evaluate(now, tz, w)
	if s.enforceHours && !eval.IsOpen {
		s.mu.Unlock()
		return MiniGameZone{}, HeartbeatResult{}, ErrBrainGalaxyClosed
	}

	tr := s.getTrackerLocked(studentID, eval.LocalDate)
	if tr.usedSec >= capSec {
		s.mu.Unlock()
		return MiniGameZone{}, HeartbeatResult{UsedSec: tr.usedSec, RemainingSec: 0, IsLockedByTimer: true}, ErrDailyLimitReached
	}

	entryKey := fmt.Sprintf("%s:%s:%s", studentID, eval.LocalDate, gameID)
	alreadyPaid := s.enteredGames[entryKey]
	s.mu.Unlock()

	// Deduct 1 AC ONLY ONCE per game per local day (re-entering same day is free!)
	if !alreadyPaid && s.ledger != nil {
		_, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyAC,
			Delta:          -GameEntryCostAC,
			SourceType:     "BRAIN_GALAXY_ENTRY",
			SourceID:       gameID,
			IdempotencyKey: fmt.Sprintf("brain-galaxy:entry:%s:%s:%s", studentID, eval.LocalDate, gameID),
		})
		if err != nil {
			return MiniGameZone{}, HeartbeatResult{}, err
		}
	}

	s.mu.Lock()
	s.enteredGames[entryKey] = true
	tr = s.getTrackerLocked(studentID, eval.LocalDate)
	tr.activeGameID = gameID
	tr.lastBeatAt = now
	trSnap := *tr
	bestScore := s.highScores[studentID+":"+found.id]
	s.mu.Unlock()

	s.persistStudentPG(ctx, studentID, eval.LocalDate, &trSnap, gameID, "", 0)

	rem := capSec - trSnap.usedSec
	if rem < 0 {
		rem = 0
	}
	zone := MiniGameZone{
		GameID:        found.id,
		Zone:          found.zone,
		Title:         found.title.For(locale),
		Description:   found.description.For(locale),
		Icon:          found.icon,
		AccentColor:   found.accentColor,
		EntryCostAC:   GameEntryCostAC,
		UnlockedToday: true,
		BestScore:     bestScore,
	}
	return zone, HeartbeatResult{UsedSec: trSnap.usedSec, RemainingSec: rem, IsLockedByTimer: rem <= 0}, nil
}

// Heartbeat advances the authoritative server-side 25-minute daily timer using the SERVER clock only.
// Client-submitted elapsed seconds are ignored; only server time advances the timer.
func (s *Service) Heartbeat(studentID, tz, gameID string, elapsed int) (HeartbeatResult, error) {
	return s.HeartbeatContext(context.Background(), studentID, tz, gameID, elapsed)
}

func (s *Service) HeartbeatContext(ctx context.Context, studentID, tz, gameID string, _ int) (HeartbeatResult, error) {
	if cfg, ok := s.loadParentLimitPG(ctx, studentID); ok {
		s.SetParentLimit(studentID, cfg)
	}
	s.mu.Lock()
	s.hydrateStudentPG(ctx, studentID)

	now := s.nowClock()
	w, capSec, _ := s.effectiveWindowLocked(studentID)
	eval := timewindow.Evaluate(now, tz, w)
	if s.enforceHours && !eval.IsOpen {
		s.mu.Unlock()
		return HeartbeatResult{IsLockedByTimer: true}, ErrBrainGalaxyClosed
	}

	tr := s.getTrackerLocked(studentID, eval.LocalDate)
	deltaSec := 0
	if !tr.lastBeatAt.IsZero() && now.After(tr.lastBeatAt) {
		elapsed := now.Sub(tr.lastBeatAt)
		deltaSec = int(elapsed / time.Second)
		if elapsed > 120*time.Second {
			// Cap idle gaps to 120s per heartbeat burst if tab slept
			deltaSec = 120
			tr.lastBeatAt = now
		} else {
			tr.lastBeatAt = tr.lastBeatAt.Add(time.Duration(deltaSec) * time.Second)
		}
	} else if tr.lastBeatAt.IsZero() {
		tr.lastBeatAt = now
	}
	tr.usedSec += deltaSec
	if tr.usedSec > capSec {
		tr.usedSec = capSec
	}
	tr.activeGameID = gameID
	trSnap := *tr
	s.mu.Unlock()

	s.persistStudentPG(ctx, studentID, eval.LocalDate, &trSnap, "", "", 0)

	rem := capSec - trSnap.usedSec
	if rem < 0 {
		rem = 0
	}
	locked := rem <= 0
	if locked {
		return HeartbeatResult{UsedSec: trSnap.usedSec, RemainingSec: 0, IsLockedByTimer: true}, ErrDailyLimitReached
	}
	return HeartbeatResult{UsedSec: trSnap.usedSec, RemainingSec: rem, IsLockedByTimer: false}, nil
}

func (s *Service) SubmitScore(studentID, tz, gameID string, score int) (ScoreSubmitResult, error) {
	return s.SubmitScoreContext(context.Background(), studentID, tz, gameID, score)
}

func (s *Service) SubmitScoreContext(ctx context.Context, studentID, tz, gameID string, score int) (ScoreSubmitResult, error) {
	if cfg, ok := s.loadParentLimitPG(ctx, studentID); ok {
		s.SetParentLimit(studentID, cfg)
	}
	s.mu.Lock()
	s.hydrateStudentPG(ctx, studentID)
	if score < 0 {
		score = 0
	}
	now := s.nowClock()
	w, capSec, _ := s.effectiveWindowLocked(studentID)
	eval := timewindow.Evaluate(now, tz, w)
	entryKey := fmt.Sprintf("%s:%s:%s", studentID, eval.LocalDate, gameID)
	if !s.enteredGames[entryKey] {
		s.mu.Unlock()
		return ScoreSubmitResult{}, ErrEntryNotPaid
	}
	key := studentID + ":" + gameID
	prev := s.highScores[key]
	isNew := false
	if score > prev {
		s.highScores[key] = score
		prev = score
		isNew = true
	}
	tr := s.getTrackerLocked(studentID, eval.LocalDate)
	rem := capSec - tr.usedSec
	if rem < 0 {
		rem = 0
	}
	s.mu.Unlock()

	if isNew {
		s.persistStudentPG(ctx, studentID, eval.LocalDate, nil, "", gameID, prev)
	}

	return ScoreSubmitResult{
		GameID:       gameID,
		Score:        score,
		BestScore:    prev,
		IsNewRecord:  isNew,
		RemainingSec: rem,
	}, nil
}

// --- Huma HTTP Handler ---

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type authIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}
type AuthIn = authIn

func (h *Handler) resolve(ctx context.Context, in authIn) (string, string, string, error) {
	tok := in.CookieAccess
	if tok == "" && strings.HasPrefix(strings.ToLower(in.Authorization), "bearer ") {
		tok = strings.TrimSpace(in.Authorization[7:])
	}
	if h.authSvc == nil || tok == "" {
		return "", "", "", huma.Error401Unauthorized("authentication required")
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			return "", "", "", huma.Error401Unauthorized("authentication required")
		}
		return "", "", "", err
	}
	if p.Role != auth.RoleStudent {
		return "", "", "", huma.Error403Forbidden("student account required")
	}
	tz := p.Timezone
	if tz == "" {
		tz = auth.DefaultTimezone
	}
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	return p.ID, tz, locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-hub",
		Method:      http.MethodGet,
		Path:        "/api/v1/brain-galaxy/hub",
		Summary:     "Get Brain Galaxy 5-zone map, operating window, and authoritative 25-min timer status",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body HubStatus }, error) {
		id, tz, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		return &struct{ Body HubStatus }{Body: h.svc.GetHubContext(ctx, id, tz, locale)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-enter",
		Method:      http.MethodPost,
		Path:        "/api/v1/brain-galaxy/games/{gameId}/enter",
		Summary:     "Enter a Brain Galaxy mini-game (deducts 1 AC once per game per day)",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		GameID string `path:"gameId"`
	}) (*struct {
		Body struct {
			Zone      MiniGameZone    `json:"zone"`
			Heartbeat HeartbeatResult `json:"heartbeat"`
		}
	}, error) {
		id, tz, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		zone, hb, err := h.svc.EnterGame(ctx, id, tz, in.GameID, locale)
		if err != nil {
			if errors.Is(err, ErrBrainGalaxyClosed) || errors.Is(err, ErrDailyLimitReached) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, economy.ErrInsufficientFunds) {
				return nil, huma.Error400BadRequest("insufficient Astro Coins (1 AC required)")
			}
			if errors.Is(err, ErrGameNotFound) {
				return nil, huma.Error404NotFound("brain galaxy mini-game not found")
			}
			return nil, huma.Error500InternalServerError("unable to enter game")
		}
		out := &struct {
			Body struct {
				Zone      MiniGameZone    `json:"zone"`
				Heartbeat HeartbeatResult `json:"heartbeat"`
			}
		}{}
		out.Body.Zone = zone
		out.Body.Heartbeat = hb
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-heartbeat",
		Method:      http.MethodPost,
		Path:        "/api/v1/brain-galaxy/heartbeat",
		Summary:     "Server-authoritative 25-minute healthy play timer heartbeat",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			GameID     string `json:"gameId"`
			ElapsedSec int    `json:"elapsedSec"`
		}
	}) (*struct{ Body HeartbeatResult }, error) {
		id, tz, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		hb, err := h.svc.HeartbeatContext(ctx, id, tz, in.Body.GameID, in.Body.ElapsedSec)
		if err != nil && !errors.Is(err, ErrDailyLimitReached) {
			return nil, huma.Error403Forbidden(err.Error())
		}
		return &struct{ Body HeartbeatResult }{Body: hb}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-score",
		Method:      http.MethodPost,
		Path:        "/api/v1/brain-galaxy/games/{gameId}/score",
		Summary:     "Submit Brain Galaxy mini-game high score",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		GameID string `path:"gameId"`
		Body   struct {
			Score int `json:"score"`
		}
	}) (*struct{ Body ScoreSubmitResult }, error) {
		id, tz, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		res, err := h.svc.SubmitScoreContext(ctx, id, tz, in.GameID, in.Body.Score)
		if err != nil {
			return nil, huma.Error403Forbidden(err.Error())
		}
		return &struct{ Body ScoreSubmitResult }{Body: res}, nil
	})
}
