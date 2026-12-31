package braingalaxy

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	DefaultDailyCapSec = 25 * 60 // 25 minutes = 1500s
	GameEntryCostAC    = 1
	IdleTimeoutSec     = 120 // 2 minutes explicit idle policy
)

var (
	ErrBrainGalaxyClosed = errors.New("brain galaxy is outside operating hours")
	ErrDailyLimitReached = errors.New("daily 25-minute healthy play limit reached")
	ErrGameNotFound      = errors.New("brain galaxy mini-game not found")
	ErrEntryNotPaid      = errors.New("game entry not unlocked for today")
	ErrInvalidSession    = errors.New("valid brain galaxy session is required")
	ErrSessionNotFound   = errors.New("brain galaxy session not found")
	ErrInvalidScoreProof = errors.New("invalid or unverifiable score proof")
	ErrInvalidStudentID  = errors.New("invalid student identifier")
)

type MiniGameZone struct {
	GameID          string `json:"gameId"`
	Zone            string `json:"zone"` // MEMORY | FLEXIBILITY | SPEED | PROBLEM_SOLVING | ADVENTURE
	Title           string `json:"title"`
	Description     string `json:"description"`
	Icon            string `json:"icon"`
	AccentColor     string `json:"accentColor"`
	EntryCostAC     int64  `json:"entryCostAc"`
	UnlockedToday   bool   `json:"unlockedToday"`
	BestScore       int    `json:"bestScore"`
	LegacyBestScore int    `json:"legacyBestScore,omitempty"`
}

type ActiveSessionSummary struct {
	SessionID   string    `json:"sessionId"`
	GameID      string    `json:"gameId"`
	SessionDate string    `json:"sessionDate"`
	Seed        int64     `json:"seed"`
	StartedAt   time.Time `json:"startedAt"`
	LastSeenAt  time.Time `json:"lastSeenAt"`
	WindowEndAt time.Time `json:"windowEndAt"`
}

type HubStatus struct {
	LocalDate       string                `json:"localDate"`
	IsOpen          bool                  `json:"isOpen"`
	WindowNotice    string                `json:"windowNotice"`
	AccountType     string                `json:"accountType"` // SCHOOL | INDIVIDUAL
	WindowStart     string                `json:"windowStart,omitempty"`
	WindowEnd       string                `json:"windowEnd,omitempty"`
	NextOpenAt      *time.Time            `json:"nextOpenAt,omitempty"`
	NextOpenDate    string                `json:"nextOpenDate,omitempty" doc:"Local date of nextOpenAt in the student's timezone"`
	IdleTimeoutSec  int                   `json:"idleTimeoutSec"`
	DailyCapSec     int                   `json:"dailyCapSec"`
	UsedSec         int                   `json:"usedSec"`
	RemainingSec    int                   `json:"remainingSec"`
	IsLockedByTimer bool                  `json:"isLockedByTimer"`
	ActiveSession   *ActiveSessionSummary `json:"activeSession,omitempty"`
	Zones           []MiniGameZone        `json:"zones"`
}

type HeartbeatResult struct {
	UsedSec              int    `json:"usedSec"`
	RemainingSec         int    `json:"remainingSec"`
	IsLockedByTimer      bool   `json:"isLockedByTimer"`
	SessionID            string `json:"sessionId,omitempty"`
	SessionDate          string `json:"sessionDate,omitempty"`
	SessionClosed        bool   `json:"sessionClosed,omitempty"`
	CloseReason          string `json:"closeReason,omitempty"`
	CurrentLocalDate     string `json:"currentLocalDate,omitempty"`
	CurrentIsOpen        bool   `json:"currentIsOpen"`
	CurrentUsedSec       int    `json:"currentUsedSec"`
	CurrentRemainingSec  int    `json:"currentRemainingSec"`
	CurrentLockedByTimer bool   `json:"currentLockedByTimer"`
}

type EnterGameResponse struct {
	Zone           MiniGameZone    `json:"zone"`
	Heartbeat      HeartbeatResult `json:"heartbeat"`
	SessionID      string          `json:"sessionId"`
	SessionDate    string          `json:"sessionDate"`
	Seed           int64           `json:"seed"`
	IdleTimeoutSec int             `json:"idleTimeoutSec"`
	WindowEndAt    time.Time       `json:"windowEndAt"`
}

type ScoreSubmitResult struct {
	GameID           string `json:"gameId"`
	Score            int    `json:"score"`
	BestScore        int    `json:"bestScore"`
	IsNewRecord      bool   `json:"isNewRecord"`
	RemainingSec     int    `json:"remainingSec"`
	AlreadyFinalized bool   `json:"alreadyFinalized,omitempty"`
}

type ParentLimitConfig struct {
	AccountType string // SCHOOL (08-18) | INDIVIDUAL (08-20)
	DailyCapMin int    // 0..25
	StartHour   int
	StartMinute int
	EndHour     int
	EndMinute   int
	HasWindow   bool
}

type gameMeta struct {
	id          string
	zone        string
	title       mathengine.LocaleText
	description mathengine.LocaleText
	icon        string
	accentColor string
}

type resolvedPolicy struct {
	AccountType   string
	CapSec        int
	WindowStart   string
	WindowEnd     string
	StartMinutes  int
	EndMinutes    int
	IsEmptyWindow bool
	LocalDate     string
	Timezone      string
	IsOpen        bool
	WindowEndAt   time.Time
	NextOpenAt    *time.Time // nil while open, and when the schedule leaves no hours
}

type HeartbeatOptions struct {
	SessionID string
	IsFinal   bool
	ForceExit bool
}

type Service struct {
	mu           sync.Mutex
	ledger       economy.Ledger
	pool         *pgxpool.Pool
	store        bgStore
	mem          *memStore
	games        []gameMeta
	parentLimits map[string]ParentLimitConfig
	nowClock     func() time.Time
	enforceHours bool
}

func NewService(ledger economy.Ledger) *Service {
	mem := newMemStore()
	return &Service{
		ledger:       ledger,
		store:        mem,
		mem:          mem,
		games:        defaultGames(),
		parentLimits: make(map[string]ParentLimitConfig),
		nowClock:     time.Now,
		enforceHours: true,
	}
}

// NewServiceWithPG creates a production Brain Galaxy service whose daily timers,
// game sessions, daily paid entries, high scores, and parent/school policies are
// persisted authoritatively in PostgreSQL across instances and restarts.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := &Service{
		ledger:       ledger,
		pool:         pool,
		store:        newPGStore(pool),
		games:        defaultGames(),
		parentLimits: make(map[string]ParentLimitConfig),
		nowClock:     time.Now,
		enforceHours: true,
	}
	return s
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

func (s *Service) findGame(gameID string) *gameMeta {
	for i := range s.games {
		if s.games[i].id == gameID {
			return &s.games[i]
		}
	}
	return nil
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

func (s *Service) nowAndEnforce() (time.Time, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.nowClock().UTC(), s.enforceHours
}

func (s *Service) memParentLimit(studentID string) (ParentLimitConfig, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cfg, ok := s.parentLimits[studentID]
	return cfg, ok
}

func (s *Service) validateStudentID(studentID string) error {
	if s.pool != nil && !reqguard.IsUUID(studentID) {
		return ErrInvalidStudentID
	}
	return nil
}

func parseClockHHMM(raw string) (int, int, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) < 2 {
		return 0, 0, false
	}
	h, err := strconv.Atoi(parts[0])
	if err != nil || h < 0 || h > 23 {
		return 0, 0, false
	}
	m, err := strconv.Atoi(parts[1])
	if err != nil || m < 0 || m > 59 {
		return 0, 0, false
	}
	return h, m, true
}

func localDateBoundaryUTC(localDate, tz string, hour, minute, addDays int) time.Time {
	loc := timewindow.LoadLocationSafe(tz)
	d, err := time.ParseInLocation("2006-01-02", localDate, loc)
	if err != nil {
		return time.Time{}
	}
	return time.Date(d.Year(), d.Month(), d.Day()+addDays, hour, minute, 0, 0, loc).UTC()
}

func formatHHMM(totalMinutes int) string {
	return fmt.Sprintf("%02d:%02d", totalMinutes/60, totalMinutes%60)
}

func computeResolvedPolicy(cfg ParentLimitConfig, hasCfg bool, now time.Time, tz string, enforceHours bool) resolvedPolicy {
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	acct := "INDIVIDUAL"
	capSec := DefaultDailyCapSec
	school := hasCfg && strings.EqualFold(cfg.AccountType, "SCHOOL")
	base := timewindow.BrainGalaxyDefaultWindow
	if school {
		acct = "SCHOOL"
		base = timewindow.BrainGalaxySchoolWindow
	}

	hasExplicitWindow := false
	if hasCfg {
		if cfg.DailyCapMin < 0 {
			capSec = 0
		} else if cfg.DailyCapMin > 25 {
			capSec = DefaultDailyCapSec
		} else {
			capSec = cfg.DailyCapMin * 60
		}
		hasExplicitWindow = cfg.HasWindow || cfg.StartHour != 0 || cfg.StartMinute != 0 || cfg.EndHour != 0 || cfg.EndMinute != 0
	}
	hours := timewindow.EffectiveBrainGalaxyHours(school, hasExplicitWindow,
		cfg.StartHour*60+cfg.StartMinute, cfg.EndHour*60+cfg.EndMinute)
	effStart, effEnd := hours.StartMinutes, hours.EndMinutes

	isEmpty := hours.IsEmpty()
	var eval timewindow.Evaluation
	var nextOpenAt *time.Time
	if isEmpty {
		eval = timewindow.Evaluate(now, tz, base)
		eval.IsOpen = false
	} else {
		eval = timewindow.Evaluate(now, tz, hours.Window())
		if !eval.IsOpen && enforceHours {
			next := timewindow.NextOpenTime(now, tz, hours.Window())
			nextOpenAt = &next
		}
	}

	isOpen := eval.IsOpen || !enforceHours
	var windowEndAt time.Time
	if !enforceHours {
		windowEndAt = localDateBoundaryUTC(eval.LocalDate, tz, 0, 0, 1)
	} else if isEmpty {
		windowEndAt = now
	} else {
		windowEndAt = localDateBoundaryUTC(eval.LocalDate, tz, effEnd/60, effEnd%60, 0)
	}

	return resolvedPolicy{
		AccountType:   acct,
		CapSec:        capSec,
		WindowStart:   formatHHMM(effStart),
		WindowEnd:     formatHHMM(effEnd),
		StartMinutes:  effStart,
		EndMinutes:    effEnd,
		IsEmptyWindow: isEmpty,
		LocalDate:     eval.LocalDate,
		Timezone:      tz,
		IsOpen:        isOpen,
		WindowEndAt:   windowEndAt,
		NextOpenAt:    nextOpenAt,
	}
}

func (s *Service) resolvePolicyTx(ctx context.Context, tx storeTx, studentID string, now time.Time, tz string, enforceHours bool) (resolvedPolicy, error) {
	if s.pool != nil {
		row, found, err := tx.LoadPolicy(ctx, studentID)
		if err != nil {
			return resolvedPolicy{}, err
		}
		if !found {
			return computeResolvedPolicy(ParentLimitConfig{}, false, now, tz, enforceHours), nil
		}
		acct := "INDIVIDUAL"
		if row.HasSchool {
			acct = "SCHOOL"
		}
		capMin := row.CapSec / 60
		if capMin < 0 {
			capMin = 0
		}
		if capMin > 25 {
			capMin = 25
		}
		sh, sm, okS := parseClockHHMM(row.WindowStart)
		eh, em, okE := parseClockHHMM(row.WindowEnd)
		effectiveTZ := tz
		if effectiveTZ == "" {
			effectiveTZ = row.Timezone
		}
		return computeResolvedPolicy(ParentLimitConfig{
			AccountType: acct,
			DailyCapMin: capMin,
			StartHour:   sh,
			StartMinute: sm,
			EndHour:     eh,
			EndMinute:   em,
			HasWindow:   okS && okE,
		}, true, now, effectiveTZ, enforceHours), nil
	}

	cfg, hasCfg := s.memParentLimit(studentID)
	return computeResolvedPolicy(cfg, hasCfg, now, tz, enforceHours), nil
}

func windowNotice(policy resolvedPolicy, locale string) string {
	if policy.IsEmptyWindow {
		return mathengine.LocaleText{
			EN: fmt.Sprintf("Closed by family/school schedule • Healthy cap: %d min/day", policy.CapSec/60),
			ID: fmt.Sprintf("Ditutup oleh jadwal keluarga/sekolah • Batas sehat: %d menit/hari", policy.CapSec/60),
		}.For(locale)
	}
	return mathengine.LocaleText{
		EN: fmt.Sprintf("Open %s–%s local time • Healthy cap: %d min/day", policy.WindowStart, policy.WindowEnd, policy.CapSec/60),
		ID: fmt.Sprintf("Buka %s–%s waktu lokal • Batas sehat: %d menit/hari", strings.ReplaceAll(policy.WindowStart, ":", "."), strings.ReplaceAll(policy.WindowEnd, ":", "."), policy.CapSec/60),
	}.For(locale)
}

func usedAndRemaining(usedMs int64, capSec int) (usedSec int, remainingSec int, locked bool) {
	if usedMs < 0 {
		usedMs = 0
	}
	capMs := int64(capSec) * 1000
	usedSec = int(usedMs / 1000)
	if usedMs >= capMs {
		return usedSec, 0, true
	}
	remMs := capMs - usedMs
	remainingSec = int((remMs + 999) / 1000)
	return usedSec, remainingSec, false
}

// reconcileSessionTx reconciles elapsed play time for a single session strictly onto
// session.LocalDate, enforcing the explicit 120s idle policy, operating-window boundary,
// midnight rollover, and daily cap.
func reconcileSessionTx(
	ctx context.Context,
	tx storeTx,
	sess *gameSessionRow,
	policy resolvedPolicy,
	now time.Time,
	enforceHours bool,
	extendLastSeen bool,
	forceCloseReason string,
) (int64, bool, error) {
	dayUsedMs, err := tx.GetUsedMs(ctx, sess.StudentID, sess.LocalDate)
	if err != nil {
		return 0, false, err
	}
	if sess.Status != "ACTIVE" {
		return dayUsedMs, false, nil
	}

	dateMidnightEnd := localDateBoundaryUTC(sess.LocalDate, sess.Timezone, 0, 0, 1)
	boundaryEnd := dateMidnightEnd
	if enforceHours {
		if !sess.WindowEndAt.IsZero() && (boundaryEnd.IsZero() || sess.WindowEndAt.Before(boundaryEnd)) {
			boundaryEnd = sess.WindowEndAt
		}
		if sess.LocalDate == policy.LocalDate {
			if policy.IsEmptyWindow {
				if boundaryEnd.IsZero() || sess.LastAccountedAt.Before(boundaryEnd) {
					boundaryEnd = sess.LastAccountedAt
				}
			} else if !policy.WindowEndAt.IsZero() && (boundaryEnd.IsZero() || policy.WindowEndAt.Before(boundaryEnd)) {
				boundaryEnd = policy.WindowEndAt
			}
			if !policy.IsOpen && (boundaryEnd.IsZero() || now.Before(boundaryEnd)) {
				boundaryEnd = now
			}
		}
	}

	idleEnd := sess.LastSeenAt.Add(IdleTimeoutSec * time.Second)
	effectiveEnd := now
	if idleEnd.Before(effectiveEnd) {
		effectiveEnd = idleEnd
	}
	if !boundaryEnd.IsZero() && boundaryEnd.Before(effectiveEnd) {
		effectiveEnd = boundaryEnd
	}
	if effectiveEnd.Before(sess.LastAccountedAt) {
		effectiveEnd = sess.LastAccountedAt
	}

	deltaMs := int64(effectiveEnd.Sub(sess.LastAccountedAt) / time.Millisecond)
	dayCapMs := int64(policy.CapSec) * 1000
	effectiveCapMs := dayCapMs
	if dayUsedMs > effectiveCapMs {
		// Monotonic guard: if cap was lowered below already-recorded time, never decrease used_ms.
		effectiveCapMs = dayUsedMs
	}
	creditMs := deltaMs
	headroom := effectiveCapMs - dayUsedMs
	if headroom < 0 {
		headroom = 0
	}
	if creditMs > headroom {
		creditMs = headroom
	}

	if creditMs > 0 {
		dayUsedMs += creditMs
		if err := tx.SetUsedMs(ctx, sess.StudentID, sess.LocalDate, dayUsedMs); err != nil {
			return 0, false, err
		}
		sess.AccountedMs += creditMs
	}
	if deltaMs > 0 {
		sess.LastAccountedAt = sess.LastAccountedAt.Add(time.Duration(deltaMs) * time.Millisecond)
	}

	hitCap := dayUsedMs >= dayCapMs
	isDayRollover := policy.LocalDate != sess.LocalDate
	isWindowClosed := enforceHours && ((!boundaryEnd.IsZero() && !effectiveEnd.Before(boundaryEnd) && !now.Before(boundaryEnd)) ||
		(sess.LocalDate == policy.LocalDate && (!policy.IsOpen || policy.IsEmptyWindow)))
	isIdleExceeded := now.After(idleEnd)

	changed := deltaMs > 0 || creditMs > 0
	if hitCap || isDayRollover || isWindowClosed || isIdleExceeded || forceCloseReason != "" {
		reason := forceCloseReason
		switch {
		case hitCap:
			reason = "TIMER_EXPIRED"
		case isDayRollover:
			reason = "DAY_ROLLOVER"
		case isWindowClosed:
			reason = "WINDOW_CLOSED"
		case isIdleExceeded:
			reason = "IDLE_TIMEOUT"
		}
		sess.Status = "CLOSED"
		sess.CloseReason = reason
		closedAt := effectiveEnd
		sess.ClosedAt = &closedAt
		if effectiveEnd.After(sess.LastSeenAt) && !isIdleExceeded {
			sess.LastSeenAt = effectiveEnd
		}
		changed = true
	} else if extendLastSeen && effectiveEnd.After(sess.LastSeenAt) {
		sess.LastSeenAt = effectiveEnd
		changed = true
	}

	if changed {
		if err := tx.UpsertSession(ctx, *sess); err != nil {
			return 0, false, err
		}
	}
	return dayUsedMs, changed, nil
}

func buildHeartbeatResult(sess *gameSessionRow, sessUsedMs int64, curUsedMs int64, policy resolvedPolicy) HeartbeatResult {
	curUsedSec, curRemSec, curLocked := usedAndRemaining(curUsedMs, policy.CapSec)
	res := HeartbeatResult{
		CurrentLocalDate:     policy.LocalDate,
		CurrentIsOpen:        policy.IsOpen,
		CurrentUsedSec:       curUsedSec,
		CurrentRemainingSec:  curRemSec,
		CurrentLockedByTimer: curLocked,
	}
	if sess == nil {
		res.UsedSec = curUsedSec
		res.RemainingSec = curRemSec
		res.IsLockedByTimer = curLocked
		return res
	}
	sessUsedSec, sessRemSec, sessLocked := usedAndRemaining(sessUsedMs, policy.CapSec)
	res.UsedSec = sessUsedSec
	res.RemainingSec = sessRemSec
	res.IsLockedByTimer = sessLocked
	res.SessionID = sess.ID
	res.SessionDate = sess.LocalDate
	res.SessionClosed = sess.Status == "CLOSED"
	res.CloseReason = sess.CloseReason
	return res
}

func (s *Service) reconcileAllActiveTx(ctx context.Context, tx storeTx, studentID string, policy resolvedPolicy, now time.Time, enforceHours bool, extendLastSeen bool, forceCloseReason string) (*gameSessionRow, error) {
	sessions, err := tx.ListActiveSessions(ctx, studentID)
	if err != nil {
		return nil, err
	}
	var active *gameSessionRow
	for i := range sessions {
		sess := sessions[i]
		if _, _, err := reconcileSessionTx(ctx, tx, &sess, policy, now, enforceHours, extendLastSeen, forceCloseReason); err != nil {
			return nil, err
		}
		if sess.Status == "ACTIVE" {
			cp := sess
			active = &cp
		}
	}
	return active, nil
}

func (s *Service) GetHub(studentID, tz, locale string) HubStatus {
	hub, _ := s.GetHubContext(context.Background(), studentID, tz, locale)
	return hub
}

func (s *Service) GetHubContext(ctx context.Context, studentID, tz, locale string) (HubStatus, error) {
	if err := s.validateStudentID(studentID); err != nil {
		return HubStatus{}, err
	}
	now, enforceHours := s.nowAndEnforce()
	var hub HubStatus
	err := s.store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		policy, err := s.resolvePolicyTx(ctx, tx, studentID, now, tz, enforceHours)
		if err != nil {
			return err
		}
		// Never extend last_seen_at during hub polls so idle sessions still expire at 120s.
		active, err := s.reconcileAllActiveTx(ctx, tx, studentID, policy, now, enforceHours, false, "")
		if err != nil {
			return err
		}
		usedMs, err := tx.GetUsedMs(ctx, studentID, policy.LocalDate)
		if err != nil {
			return err
		}
		usedSec, remSec, locked := usedAndRemaining(usedMs, policy.CapSec)
		unlocks, err := tx.ListUnlocks(ctx, studentID, policy.LocalDate)
		if err != nil {
			return err
		}
		highScores, err := tx.GetHighScores(ctx, studentID)
		if err != nil {
			return err
		}
		legacyHighScores, err := tx.GetLegacyHighScores(ctx, studentID)
		if err != nil {
			return err
		}
		zones := make([]MiniGameZone, 0, len(s.games))
		for _, g := range s.games {
			zones = append(zones, MiniGameZone{
				GameID:          g.id,
				Zone:            g.zone,
				Title:           g.title.For(locale),
				Description:     g.description.For(locale),
				Icon:            g.icon,
				AccentColor:     g.accentColor,
				EntryCostAC:     GameEntryCostAC,
				UnlockedToday:   unlocks[g.id],
				BestScore:       highScores[g.id],
				LegacyBestScore: legacyHighScores[g.id],
			})
		}
		var activeSummary *ActiveSessionSummary
		if active != nil {
			activeSummary = &ActiveSessionSummary{
				SessionID:   active.ID,
				GameID:      active.GameID,
				SessionDate: active.LocalDate,
				Seed:        active.Seed,
				StartedAt:   active.StartedAt,
				LastSeenAt:  active.LastSeenAt,
				WindowEndAt: active.WindowEndAt,
			}
		}
		nextOpenDate := ""
		if policy.NextOpenAt != nil {
			nextOpenDate = policy.NextOpenAt.Format("2006-01-02")
		}
		hub = HubStatus{
			LocalDate:       policy.LocalDate,
			IsOpen:          policy.IsOpen,
			WindowNotice:    windowNotice(policy, locale),
			AccountType:     policy.AccountType,
			WindowStart:     policy.WindowStart,
			WindowEnd:       policy.WindowEnd,
			NextOpenAt:      policy.NextOpenAt,
			NextOpenDate:    nextOpenDate,
			IdleTimeoutSec:  IdleTimeoutSec,
			DailyCapSec:     policy.CapSec,
			UsedSec:         usedSec,
			RemainingSec:    remSec,
			IsLockedByTimer: locked,
			ActiveSession:   activeSummary,
			Zones:           zones,
		}
		return nil
	})
	if err != nil {
		return HubStatus{}, err
	}
	return hub, nil
}

func (s *Service) EnterGame(ctx context.Context, studentID, tz, gameID, locale string) (MiniGameZone, HeartbeatResult, error) {
	resp, err := s.EnterGameWithSession(ctx, studentID, tz, gameID, locale)
	if err != nil {
		return MiniGameZone{}, resp.Heartbeat, err
	}
	return resp.Zone, resp.Heartbeat, nil
}

func (s *Service) EnterGameWithSession(ctx context.Context, studentID, tz, gameID, locale string) (EnterGameResponse, error) {
	if err := s.validateStudentID(studentID); err != nil {
		return EnterGameResponse{}, err
	}
	found := s.findGame(gameID)
	if found == nil {
		return EnterGameResponse{}, ErrGameNotFound
	}
	var resp EnterGameResponse
	var rejectErr error
	err := s.store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		// Sample the authoritative clock only after acquiring the per-student lock so
		// overlapping entry requests cannot reconcile against stale timestamps.
		now, enforceHours := s.nowAndEnforce()
		policy, err := s.resolvePolicyTx(ctx, tx, studentID, now, tz, enforceHours)
		if err != nil {
			return err
		}
		// Always reconcile & close any prior active sessions first (committing their elapsed time).
		if _, err := s.reconcileAllActiveTx(ctx, tx, studentID, policy, now, enforceHours, false, "SUPERSEDED"); err != nil {
			return err
		}

		usedMs, err := tx.GetUsedMs(ctx, studentID, policy.LocalDate)
		if err != nil {
			return err
		}
		usedSec, remSec, locked := usedAndRemaining(usedMs, policy.CapSec)

		if !policy.IsOpen {
			rejectErr = ErrBrainGalaxyClosed
			resp.Heartbeat = HeartbeatResult{
				UsedSec:              usedSec,
				RemainingSec:         remSec,
				IsLockedByTimer:      true,
				CurrentLocalDate:     policy.LocalDate,
				CurrentIsOpen:        false,
				CurrentUsedSec:       usedSec,
				CurrentRemainingSec:  remSec,
				CurrentLockedByTimer: locked,
			}
			return nil // commit reconciliation without charging AC
		}
		if locked {
			rejectErr = ErrDailyLimitReached
			resp.Heartbeat = HeartbeatResult{
				UsedSec:              usedSec,
				RemainingSec:         0,
				IsLockedByTimer:      true,
				CurrentLocalDate:     policy.LocalDate,
				CurrentIsOpen:        policy.IsOpen,
				CurrentUsedSec:       usedSec,
				CurrentRemainingSec:  0,
				CurrentLockedByTimer: true,
			}
			return nil // commit reconciliation without charging AC
		}

		alreadyUnlocked, err := tx.IsUnlocked(ctx, studentID, policy.LocalDate, gameID)
		if err != nil {
			return err
		}
		sessionID, err := newUUID()
		if err != nil {
			return err
		}
		seed, err := newSeed()
		if err != nil {
			return err
		}
		sess := gameSessionRow{
			ID:              sessionID,
			StudentID:       studentID,
			GameID:          gameID,
			LocalDate:       policy.LocalDate,
			Timezone:        policy.Timezone,
			Seed:            seed,
			Status:          "ACTIVE",
			WindowEndAt:     policy.WindowEndAt,
			StartedAt:       now,
			LastSeenAt:      now,
			LastAccountedAt: now,
		}
		debitReq := economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyAC,
			Delta:          -GameEntryCostAC,
			SourceType:     "BRAIN_GALAXY_ENTRY",
			SourceID:       gameID,
			IdempotencyKey: fmt.Sprintf("brain-galaxy:entry:%s:%s:%s", studentID, policy.LocalDate, gameID),
		}
		if err := tx.DebitAndUnlock(ctx, s.ledger, debitReq, !alreadyUnlocked, policy.LocalDate, gameID, sess); err != nil {
			if errors.Is(err, economy.ErrInsufficientFunds) {
				rejectErr = economy.ErrInsufficientFunds
				return nil // savepoint rolled back; outer tx commits prior session reconciliation
			}
			return err
		}
		bestScore, err := tx.GetHighScore(ctx, studentID, gameID)
		if err != nil {
			return err
		}
		legacyBestScore, err := tx.GetLegacyHighScore(ctx, studentID, gameID)
		if err != nil {
			return err
		}
		resp = EnterGameResponse{
			Zone: MiniGameZone{
				GameID:          found.id,
				Zone:            found.zone,
				Title:           found.title.For(locale),
				Description:     found.description.For(locale),
				Icon:            found.icon,
				AccentColor:     found.accentColor,
				EntryCostAC:     GameEntryCostAC,
				UnlockedToday:   true,
				BestScore:       bestScore,
				LegacyBestScore: legacyBestScore,
			},
			Heartbeat:      buildHeartbeatResult(&sess, usedMs, usedMs, policy),
			SessionID:      sess.ID,
			SessionDate:    sess.LocalDate,
			Seed:           sess.Seed,
			IdleTimeoutSec: IdleTimeoutSec,
			WindowEndAt:    sess.WindowEndAt,
		}
		return nil
	})
	if err != nil {
		return EnterGameResponse{}, err
	}
	if rejectErr != nil {
		return resp, rejectErr
	}
	return resp, nil
}

// Heartbeat advances the authoritative server-side daily timer using the SERVER clock only.
// Client-submitted elapsed seconds are ignored.
func (s *Service) Heartbeat(studentID, tz, gameID string, elapsed int) (HeartbeatResult, error) {
	return s.HeartbeatContext(context.Background(), studentID, tz, gameID, elapsed)
}

func (s *Service) HeartbeatContext(ctx context.Context, studentID, tz, gameID string, _ int) (HeartbeatResult, error) {
	return s.HeartbeatSessionContext(ctx, studentID, tz, gameID, HeartbeatOptions{})
}

func (s *Service) ExitSessionContext(ctx context.Context, studentID, tz, sessionID string) (HeartbeatResult, error) {
	if strings.TrimSpace(sessionID) == "" {
		return HeartbeatResult{}, ErrInvalidSession
	}
	return s.HeartbeatSessionContext(ctx, studentID, tz, "", HeartbeatOptions{
		SessionID: sessionID,
		IsFinal:   true,
		ForceExit: true,
	})
}

func (s *Service) HeartbeatSessionContext(ctx context.Context, studentID, tz, gameID string, opts HeartbeatOptions) (HeartbeatResult, error) {
	if err := s.validateStudentID(studentID); err != nil {
		return HeartbeatResult{}, err
	}
	if opts.SessionID != "" && s.pool != nil && !reqguard.IsUUID(opts.SessionID) {
		return HeartbeatResult{}, ErrInvalidSession
	}
	now, enforceHours := s.nowAndEnforce()
	isFinalOrExit := opts.IsFinal || opts.ForceExit

	var result HeartbeatResult
	var rejectErr error

	err := s.store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		policy, err := s.resolvePolicyTx(ctx, tx, studentID, now, tz, enforceHours)
		if err != nil {
			return err
		}

		if opts.SessionID != "" {
			sess, found, err := tx.GetSession(ctx, studentID, opts.SessionID)
			if err != nil {
				return err
			}
			if !found {
				rejectErr = ErrSessionNotFound
				return nil
			}
			forceReason := ""
			if isFinalOrExit {
				forceReason = "EXIT"
			}
			sessUsedMs, _, err := reconcileSessionTx(ctx, tx, &sess, policy, now, enforceHours, !isFinalOrExit, forceReason)
			if err != nil {
				return err
			}
			curUsedMs, err := tx.GetUsedMs(ctx, studentID, policy.LocalDate)
			if err != nil {
				return err
			}
			result = buildHeartbeatResult(&sess, sessUsedMs, curUsedMs, policy)
			if !isFinalOrExit {
				if sess.Status == "CLOSED" && sess.CloseReason == "WINDOW_CLOSED" {
					rejectErr = ErrBrainGalaxyClosed
					return nil
				}
				if sess.Status == "CLOSED" && sess.CloseReason == "TIMER_EXPIRED" {
					rejectErr = ErrDailyLimitReached
					return nil
				}
				if sess.Status == "ACTIVE" && result.IsLockedByTimer {
					rejectErr = ErrDailyLimitReached
					return nil
				}
			}
			return nil
		}

		// Legacy caller without sessionId: always reconcile any active session onto its own date first.
		// Boundary: because the request carries no session identity, a stale tab can only be matched to
		// whichever active session currently exists for this student/game (documented in docs/05); it
		// cannot submit a transcript proof, and the modern client always sends sessionId.
		sess, found, err := tx.GetLatestSession(ctx, studentID, gameID, true)
		if err != nil {
			return err
		}
		if !found && isFinalOrExit {
			sess, found, err = tx.GetLatestSession(ctx, studentID, gameID, false)
			if err != nil {
				return err
			}
		}
		var sessPtr *gameSessionRow
		var sessUsedMs int64
		if found {
			forceReason := ""
			if isFinalOrExit {
				forceReason = "EXIT"
			}
			sessUsedMs, _, err = reconcileSessionTx(ctx, tx, &sess, policy, now, enforceHours, !isFinalOrExit, forceReason)
			if err != nil {
				return err
			}
			sessPtr = &sess
		} else {
			// Also reconcile any active session for another game if present.
			if _, err := s.reconcileAllActiveTx(ctx, tx, studentID, policy, now, enforceHours, false, ""); err != nil {
				return err
			}
		}
		curUsedMs, err := tx.GetUsedMs(ctx, studentID, policy.LocalDate)
		if err != nil {
			return err
		}
		result = buildHeartbeatResult(sessPtr, sessUsedMs, curUsedMs, policy)
		if !isFinalOrExit {
			if !policy.IsOpen {
				result.IsLockedByTimer = true
				rejectErr = ErrBrainGalaxyClosed
				return nil
			}
			if result.CurrentLockedByTimer || (sessPtr != nil && sessPtr.Status == "CLOSED" && sessPtr.CloseReason == "TIMER_EXPIRED") {
				rejectErr = ErrDailyLimitReached
				return nil
			}
		}
		return nil
	})
	if err != nil {
		return HeartbeatResult{}, err
	}
	if rejectErr != nil {
		return result, rejectErr
	}
	return result, nil
}

// SubmitScore and SubmitScoreContext fail closed without a verifiable session proof.
// Use SubmitScoreWithProof with the server-issued sessionId and player move transcript.
func (s *Service) SubmitScore(studentID, tz, gameID string, _ int) (ScoreSubmitResult, error) {
	return s.SubmitScoreWithProof(context.Background(), studentID, tz, gameID, "", nil)
}

func (s *Service) SubmitScoreContext(ctx context.Context, studentID, tz, gameID string, _ int) (ScoreSubmitResult, error) {
	return s.SubmitScoreWithProof(ctx, studentID, tz, gameID, "", nil)
}

func (s *Service) SubmitScoreWithProof(ctx context.Context, studentID, tz, gameID, sessionID string, moves []GameMove) (ScoreSubmitResult, error) {
	if err := s.validateStudentID(studentID); err != nil {
		return ScoreSubmitResult{}, err
	}
	if s.findGame(gameID) == nil {
		return ScoreSubmitResult{}, ErrGameNotFound
	}
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return ScoreSubmitResult{}, ErrInvalidSession
	}
	if s.pool != nil && !reqguard.IsUUID(sessionID) {
		return ScoreSubmitResult{}, ErrInvalidSession
	}

	now, enforceHours := s.nowAndEnforce()
	var result ScoreSubmitResult
	var rejectErr error

	err := s.store.WithStudentTx(ctx, studentID, func(tx storeTx) error {
		policy, err := s.resolvePolicyTx(ctx, tx, studentID, now, tz, enforceHours)
		if err != nil {
			return err
		}
		sess, found, err := tx.GetSession(ctx, studentID, sessionID)
		if err != nil {
			return err
		}
		if !found {
			rejectErr = ErrSessionNotFound
			return nil
		}
		if sess.GameID != gameID {
			rejectErr = ErrInvalidSession
			return nil
		}
		if sess.Status == "ACTIVE" {
			if _, _, err := reconcileSessionTx(ctx, tx, &sess, policy, now, enforceHours, true, ""); err != nil {
				return err
			}
		}
		unlocked, err := tx.IsUnlocked(ctx, studentID, sess.LocalDate, gameID)
		if err != nil {
			return err
		}
		if !unlocked {
			rejectErr = ErrEntryNotPaid
			return nil
		}

		curUsedMs, err := tx.GetUsedMs(ctx, studentID, policy.LocalDate)
		if err != nil {
			return err
		}
		_, curRemSec, _ := usedAndRemaining(curUsedMs, policy.CapSec)

		if sess.ScoreFinalized {
			best, err := tx.GetHighScore(ctx, studentID, gameID)
			if err != nil {
				return err
			}
			result = ScoreSubmitResult{
				GameID:           gameID,
				Score:            sess.VerifiedScore,
				BestScore:        best,
				IsNewRecord:      false,
				RemainingSec:     curRemSec,
				AlreadyFinalized: true,
			}
			return nil
		}

		verifiedScore, err := VerifyGameMoves(gameID, sess.Seed, sess.AccountedMs, moves)
		if err != nil {
			rejectErr = err
			return nil
		}

		if verifiedScore > sess.VerifiedScore {
			sess.VerifiedScore = verifiedScore
		}
		wasClosed := sess.Status == "CLOSED"
		if wasClosed {
			sess.ScoreFinalized = true
		}
		if err := tx.UpsertSession(ctx, sess); err != nil {
			return err
		}
		// When a closed session already retained a verified score (for example
		// from an earlier proof) and is finalized by an empty transcript, keep and
		// return that stored score consistently with later finalized retries.
		finalScore := verifiedScore
		if wasClosed {
			finalScore = sess.VerifiedScore
		}

		prevBest, err := tx.GetHighScore(ctx, studentID, gameID)
		if err != nil {
			return err
		}
		isNew := false
		best := prevBest
		if finalScore > prevBest {
			best = finalScore
			isNew = true
			if err := tx.SetHighScore(ctx, studentID, gameID, best); err != nil {
				return err
			}
		}

		result = ScoreSubmitResult{
			GameID:       gameID,
			Score:        finalScore,
			BestScore:    best,
			IsNewRecord:  isNew,
			RemainingSec: curRemSec,
		}
		return nil
	})
	if err != nil {
		return ScoreSubmitResult{}, err
	}
	if rejectErr != nil {
		return ScoreSubmitResult{}, rejectErr
	}
	return result, nil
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
		hub, err := h.svc.GetHubContext(ctx, id, tz, locale)
		if err != nil {
			if errors.Is(err, ErrInvalidStudentID) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to load brain galaxy status")
		}
		return &struct{ Body HubStatus }{Body: hub}, nil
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
	}) (*struct{ Body EnterGameResponse }, error) {
		id, tz, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		resp, err := h.svc.EnterGameWithSession(ctx, id, tz, in.GameID, locale)
		if err != nil {
			if errors.Is(err, ErrBrainGalaxyClosed) || errors.Is(err, ErrDailyLimitReached) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, economy.ErrInsufficientFunds) {
				return nil, huma.Error400BadRequest("insufficient Astro Coins (1 AC required)")
			}
			if errors.Is(err, ErrInvalidStudentID) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			if errors.Is(err, ErrGameNotFound) {
				return nil, huma.Error404NotFound("brain galaxy mini-game not found")
			}
			return nil, huma.Error503ServiceUnavailable("unable to enter game")
		}
		return &struct{ Body EnterGameResponse }{Body: resp}, nil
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
			SessionID  string `json:"sessionId,omitempty"`
			Final      bool   `json:"final,omitempty"`
			Exit       bool   `json:"exit,omitempty"`
		}
	}) (*struct{ Body HeartbeatResult }, error) {
		id, tz, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		hb, err := h.svc.HeartbeatSessionContext(ctx, id, tz, in.Body.GameID, HeartbeatOptions{
			SessionID: in.Body.SessionID,
			IsFinal:   in.Body.Final,
			ForceExit: in.Body.Exit,
		})
		if err != nil && !errors.Is(err, ErrDailyLimitReached) {
			if errors.Is(err, ErrBrainGalaxyClosed) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, ErrSessionNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrInvalidSession) || errors.Is(err, ErrInvalidStudentID) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to record play time")
		}
		return &struct{ Body HeartbeatResult }{Body: hb}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-exit-session",
		Method:      http.MethodPost,
		Path:        "/api/v1/brain-galaxy/sessions/{sessionId}/exit",
		Summary:     "Close and reconcile a Brain Galaxy game session onto its original local date",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		SessionID string `path:"sessionId"`
	}) (*struct{ Body HeartbeatResult }, error) {
		id, tz, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		hb, err := h.svc.ExitSessionContext(ctx, id, tz, in.SessionID)
		if err != nil {
			if errors.Is(err, ErrSessionNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrInvalidSession) || errors.Is(err, ErrInvalidStudentID) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to exit session")
		}
		return &struct{ Body HeartbeatResult }{Body: hb}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "brain-galaxy-score",
		Method:      http.MethodPost,
		Path:        "/api/v1/brain-galaxy/games/{gameId}/score",
		Summary:     "Submit verifiable Brain Galaxy mini-game move transcript for authoritative scoring",
		Tags:        []string{"BrainGalaxy"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		GameID string `path:"gameId"`
		Body   struct {
			Score     int        `json:"score,omitempty"` // ignored: server computes authoritative score from moves
			SessionID string     `json:"sessionId,omitempty"`
			Moves     []GameMove `json:"moves,omitempty"`
		}
	}) (*struct{ Body ScoreSubmitResult }, error) {
		id, tz, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		res, err := h.svc.SubmitScoreWithProof(ctx, id, tz, in.GameID, in.Body.SessionID, in.Body.Moves)
		if err != nil {
			if errors.Is(err, ErrEntryNotPaid) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, ErrSessionNotFound) || errors.Is(err, ErrGameNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, ErrInvalidSession) || errors.Is(err, ErrInvalidScoreProof) || errors.Is(err, ErrInvalidStudentID) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("unable to save high score")
		}
		return &struct{ Body ScoreSubmitResult }{Body: res}, nil
	})
}
