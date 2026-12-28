package leaderboards

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"net/http"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	RefreshIntervalSec = 300 // 5 minutes
	DailyBonusGiftAC   = 2
	SundayMeteorCount  = 10
	SundayMeteorSPPerQ = 5
)

var (
	ErrAlreadyClaimedToday = errors.New("daily bonus gift already claimed today")
	ErrEventNotFound       = errors.New("sunday meteor session not found")
	ErrEventClosed         = errors.New("sunday meteor challenge is only open during its scheduled window (Sunday 06:00-22:00)")
	ErrMeteorAlreadyDone   = errors.New("sunday meteor challenge already completed today")
	ErrMeteorStaleSession  = errors.New("sunday meteor session was superseded by a newer daily session")
	// ErrLedgerUnavailable signals the ledger could not be reached, so the
	// reward or claim was not recorded; the client can safely retry.
	ErrLedgerUnavailable = errors.New("reward ledger temporarily unavailable; try again")
)

type ChallengeMeta struct {
	Code        string `json:"code"`
	Category    string `json:"category"` // OPEN | SEASONAL
	Title       string `json:"title"`
	Description string `json:"description"`
	MetricLabel string `json:"metricLabel"`
	Icon        string `json:"icon"`
	Active      bool   `json:"active"`
}

type LeaderboardEntry struct {
	Rank       int    `json:"rank"`
	StudentID  string `json:"studentId"`
	MaskedName string `json:"maskedName"`
	Grade      int    `json:"grade"`
	SchoolCode string `json:"schoolCode"`
	ClassCode  string `json:"classCode"`
	BuddyColor string `json:"buddyColor"`
	Score      int64  `json:"score"`
	IsCurrent  bool   `json:"isCurrent"`
}

type LeaderboardBoard struct {
	Challenge      ChallengeMeta      `json:"challenge"`
	Scope          string             `json:"scope"` // CLASS | SCHOOL | NATIONAL
	Grade          int                `json:"grade"`
	ViewMode       string             `json:"viewMode"` // TOP50 | NEARBY
	TotalPilots    int                `json:"totalPilots"`
	CurrentRank    int                `json:"currentRank"`
	RefreshedAt    time.Time          `json:"refreshedAt"`
	NextRefreshSec int                `json:"nextRefreshSec"`
	Entries        []LeaderboardEntry `json:"entries"`
	HallOfFame     []HallOfFameEntry  `json:"hallOfFame"`
}

type HallOfFameEntry struct {
	Season     string `json:"season"`
	Challenge  string `json:"challenge"`
	WinnerName string `json:"winnerName"`
	Grade      int    `json:"grade"`
	Score      int64  `json:"score"`
}

type NotificationItem struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	Category  string    `json:"category"` // DUEL | STREAK | EVENT | REWARD
	Read      bool      `json:"read"`
	CreatedAt time.Time `json:"createdAt"`
}

type BonusGiftStatus struct {
	LocalDate string `json:"localDate"`
	Claimed   bool   `json:"claimed"`
	RewardAC  int64  `json:"rewardAc"`
}

type CreatorSubmission struct {
	ID          string    `json:"id"`
	AuthorMask  string    `json:"authorMask"`
	Grade       int       `json:"grade"`
	Title       string    `json:"title"`
	Summary     string    `json:"summary"`
	Status      string    `json:"status"` // PENDING | APPROVED
	SubmittedAt time.Time `json:"submittedAt"`
}

type EventsHub struct {
	SundayMeteorOpen   bool                `json:"sundayMeteorOpen"`
	SundayWindowNotice string              `json:"sundayWindowNotice"`
	CreatorQuarter     string              `json:"creatorQuarter"`
	CreatorTheme       string              `json:"creatorTheme"`
	CreatorEntries     []CreatorSubmission `json:"creatorEntries"`
}

type SundayMeteorStart struct {
	SessionID string                        `json:"sessionId"`
	Questions []mathengine.RenderedQuestion `json:"questions"`
}

type SundayMeteorResult struct {
	SessionID string `json:"sessionId"`
	Correct   int    `json:"correct"`
	Total     int    `json:"total"`
	RewardSP  int64  `json:"rewardSp"`
}

type meteorSession struct {
	id               string
	studentID        string
	templates        []string
	templateVersions []int
	seeds            []int64
	done             bool
}

// meteorDailyDoc is the durable one-session-per-local-day record for the
// Sunday Meteor Challenge. Templates and seeds are stored so an interrupted
// session can be resumed after a restart.
type meteorDailyDoc struct {
	LocalDate        string   `json:"localDate"`
	Templates        []string `json:"templates"`
	TemplateVersions []int    `json:"templateVersions,omitempty"`
	Seeds            []int64  `json:"seeds"`
	Done             bool     `json:"done"`
}

// creatorQueueDoc is the durable moderation queue for a student's Creator
// Challenge submissions; nothing here is public until a moderator approves.
type creatorQueueDoc struct {
	Pending []CreatorSubmission `json:"pending"`
}

// bonusGiftDoc is the durable per-student daily bonus gift claim record, so
// the claimed status shown by GetBonusGift survives restarts and is shared by
// every API instance instead of living in a process-local map.
type bonusGiftDoc struct {
	Claimed map[string]bool `json:"claimed"` // YYYY-MM-DD -> claimed
}

const (
	meteorDailyModule  = "sunday_meteor_v1"
	creatorQueueModule = "creator_challenge_v1"
	bonusGiftModule    = "bonus_gift_claims_v1"
)

type Service struct {
	mu              sync.Mutex
	ledger          economy.Ledger
	pool            *pgxpool.Pool
	store           *state.PGStore
	pilots          []LeaderboardEntry
	bonusClaimed    map[string]bool // studentID:YYYY-MM-DD
	notifications   map[string][]NotificationItem
	creatorList     []CreatorSubmission            // approved user-authored entries only (public, kept in their own language)
	pendingCreators map[string][]CreatorSubmission // studentID -> moderation queue
	meteorSess      map[string]*meteorSession
	meteorDaily     map[string]string // studentID:YYYY-MM-DD -> active sessionID
	seq             int
	nowClock        func() time.Time
}

func NewService(ledger economy.Ledger) *Service {
	s := &Service{
		ledger: ledger,

		bonusClaimed:    make(map[string]bool),
		notifications:   make(map[string][]NotificationItem),
		pendingCreators: make(map[string][]CreatorSubmission),
		meteorSess:      make(map[string]*meteorSession),
		meteorDaily:     make(map[string]string),
		nowClock:        time.Now,
	}
	return s
}

// NewServiceWithPG wires the durable phase2_state store, so the daily
// bonus-gift flag, Sunday Meteor session limit, and Creator moderation queue
// survive restarts. The ledger stays as before.
func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger) *Service {
	s := NewService(ledger)
	s.pool = pool
	s.store = state.NewPGStore(pool)
	return s
}

func (s *Service) SetClockForTest(fn func() time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nowClock = fn
}

func (s *Service) ListChallenges(locale string) []ChallengeMeta {
	return []ChallengeMeta{
		{Code: "HERO_OF_DAY", Category: "OPEN", Title: mathengine.LocaleText{EN: "Hero of the Day", ID: "Pahlawan Hari Ini"}.For(locale), Description: mathengine.LocaleText{EN: "Top daily Star Points earners across the galaxy", ID: "Peraih Star Points harian tertinggi di galaksi"}.For(locale), MetricLabel: "SP", Icon: "🌟", Active: true},
		{Code: "TOP_BRAIN", Category: "OPEN", Title: mathengine.LocaleText{EN: "Top Brain", ID: "Otak Terbaik"}.For(locale), Description: mathengine.LocaleText{EN: "Highest weekly total Star Points", ID: "Total Star Points mingguan tertinggi"}.For(locale), MetricLabel: "SP", Icon: "🧠", Active: true},
		{Code: "CHAMPION_CLASS", Category: "OPEN", Title: mathengine.LocaleText{EN: "Champion Class", ID: "Kelas Juara"}.For(locale), Description: mathengine.LocaleText{EN: "Combined Star Points for your classroom squad", ID: "Gabungan Star Points untuk regu kelasmu"}.For(locale), MetricLabel: "Class SP", Icon: "🏫", Active: true},
		{Code: "STAR_CREW", Category: "OPEN", Title: mathengine.LocaleText{EN: "Star Crew", ID: "Kru Bintang"}.For(locale), Description: mathengine.LocaleText{EN: "Best-friend crew weekly points race", ID: "Balapan poin mingguan kru sahabat"}.For(locale), MetricLabel: "Crew SP", Icon: "🤝", Active: true},
		{Code: "SUPER_NOVA", Category: "OPEN", Title: mathengine.LocaleText{EN: "Super Nova", ID: "Super Nova"}.For(locale), Description: mathengine.LocaleText{EN: "Weekly Super Sight & Super Warp diamond S score", ID: "Skor berlian S mingguan Super Sight & Super Warp"}.For(locale), MetricLabel: "S", Icon: "💎", Active: true},
		{Code: "ORBIT_STREAK", Category: "OPEN", Title: mathengine.LocaleText{EN: "Orbit Streak", ID: "Streak Orbit"}.For(locale), Description: mathengine.LocaleText{EN: "Longest unbroken daily learning streaks", ID: "Rekor hari belajar beruntun terpanjang"}.For(locale), MetricLabel: "Days", Icon: "🔥", Active: true},
		{Code: "ZODIAC_WARP", Category: "SEASONAL", Title: mathengine.LocaleText{EN: "Zodiac Warp", ID: "Warp Zodiak"}.For(locale), Description: mathengine.LocaleText{EN: "Lunar New Year cosmic constellation marathon", ID: "Maraton rasi bintang Tahun Baru Imlek"}.For(locale), MetricLabel: "Stars", Icon: "🐉", Active: true},
		{Code: "COMET_VS_METEOR", Category: "SEASONAL", Title: mathengine.LocaleText{EN: "Comet vs Meteor", ID: "Komet vs Meteor"}.For(locale), Description: mathengine.LocaleText{EN: "Two-team galaxy faction showdown!", ID: "Pertarungan dua tim faksi galaksi!"}.For(locale), MetricLabel: "Faction SP", Icon: "☄️", Active: true},
		{Code: "STAR_ACADEMY_CUP", Category: "SEASONAL", Title: mathengine.LocaleText{EN: "Star Academy Cup", ID: "Piala Akademi Bintang"}.For(locale), Description: mathengine.LocaleText{EN: "Inter-school seasonal mastery tournament", ID: "Turnamen penguasaan antarsekolah musiman"}.For(locale), MetricLabel: "Cup SP", Icon: "🏆", Active: true},
		{Code: "GALACTIC_CITY_RACE", Category: "SEASONAL", Title: mathengine.LocaleText{EN: "Galactic City Race", ID: "Balapan Kota Galaksi"}.For(locale), Description: mathengine.LocaleText{EN: "Regional city vs city math relay", ID: "Estafet matematika antar kota regional"}.For(locale), MetricLabel: "City SP", Icon: "🌆", Active: true},
	}
}

func (s *Service) GetBoard(studentID, displayName string, studentGrade int, challengeCode, scope string, filterGrade int, viewMode, locale string) LeaderboardBoard {
	board, _ := s.getBoard(context.Background(), studentID, studentGrade, challengeCode, scope, filterGrade, viewMode, locale)
	return board
}

func (s *Service) getBoard(ctx context.Context, studentID string, studentGrade int, challengeCode, scope string, filterGrade int, viewMode, locale string) (LeaderboardBoard, error) {
	s.mu.Lock()
	pilotsCopy := make([]LeaderboardEntry, len(s.pilots))
	copy(pilotsCopy, s.pilots)
	now := s.nowClock()
	s.mu.Unlock()

	challenges := s.ListChallenges(locale)
	meta := challenges[0]
	for _, c := range challenges {
		if strings.EqualFold(c.Code, challengeCode) {
			meta = c
			break
		}
	}

	scope = strings.ToUpper(strings.TrimSpace(scope))
	if scope != "CLASS" && scope != "SCHOOL" && scope != "NATIONAL" {
		scope = "NATIONAL"
	}
	viewMode = strings.ToUpper(strings.TrimSpace(viewMode))
	if viewMode != "NEARBY" {
		viewMode = "TOP50"
	}

	filtered := make([]LeaderboardEntry, 0)
	if filterGrade == 0 || filterGrade == studentGrade {
		if s.pool != nil {
			var err error
			filtered, err = s.results(ctx, studentID, studentGrade, meta.Code, scope, now)
			if err != nil {
				return LeaderboardBoard{}, err
			}
		} else {
			for _, p := range pilotsCopy {
				if p.Grade == studentGrade {
					filtered = append(filtered, p)
				}
			}
		}
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Score == filtered[j].Score {
			return filtered[i].StudentID < filtered[j].StudentID
		}
		return filtered[i].Score > filtered[j].Score
	})

	currentIdx := -1
	for i := range filtered {
		filtered[i].Rank = i + 1
		if filtered[i].IsCurrent {
			currentIdx = i
		}
	}

	var entries []LeaderboardEntry
	if viewMode == "NEARBY" && currentIdx >= 0 {
		start := currentIdx - 5
		if start < 0 {
			start = 0
		}
		end := currentIdx + 6
		if end > len(filtered) {
			end = len(filtered)
		}
		entries = filtered[start:end]
	} else {
		limit := 50
		if len(filtered) < limit {
			limit = len(filtered)
		}
		entries = filtered[:limit]
	}

	secInBucket := now.Unix() % RefreshIntervalSec
	nextRefresh := int(RefreshIntervalSec - secInBucket)
	refreshedAt := now.Add(-time.Duration(secInBucket) * time.Second).Truncate(time.Second)

	currentRank := 0
	if currentIdx >= 0 {
		currentRank = currentIdx + 1
	}

	return LeaderboardBoard{
		Challenge:      meta,
		Scope:          scope,
		Grade:          filterGrade,
		ViewMode:       viewMode,
		TotalPilots:    len(filtered),
		CurrentRank:    currentRank,
		RefreshedAt:    refreshedAt,
		NextRefreshSec: nextRefresh,
		Entries:        entries,
		HallOfFame:     []HallOfFameEntry{},
	}, nil
}

func nameInitial(token string) string {
	for _, r := range strings.TrimSpace(token) {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return strings.ToUpper(string(r))
		}
	}
	return ""
}

func maskName(full string) string {
	parts := strings.Fields(full)
	if len(parts) == 0 {
		return "Pilot P."
	}
	first := nameInitial(parts[0])
	if first == "" {
		return "Pilot P."
	}
	if len(parts) == 1 {
		return first + ". P."
	}
	last := nameInitial(parts[len(parts)-1])
	if last == "" {
		last = "P"
	}
	if strings.ContainsAny(parts[0], "@") {
		return first + ". " + last + "."
	}
	return parts[0] + " " + last + "."
}

// durableBonusClaimed reads the student's durable daily-gift claim record
// (PG mode). The in-memory map stays the source of truth for test mode.
func (s *Service) durableBonusClaimed(ctx context.Context, studentID, localDate string) (bool, error) {
	if s.store == nil {
		return false, nil
	}
	var doc bonusGiftDoc
	found, err := s.store.Load(ctx, studentID, bonusGiftModule, &doc)
	if err != nil {
		return false, fmt.Errorf("%w: %v", ErrLedgerUnavailable, err)
	}
	return found && doc.Claimed[localDate], nil
}

// GetBonusGift reports today's daily bonus gift status; the claimed flag is
// read from durable state so it stays correct across restarts and instances.
func (s *Service) GetBonusGift(ctx context.Context, studentID, tz string) (BonusGiftStatus, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	localDate := timewindow.LocalDateString(s.nowClock(), tz)
	key := studentID + ":" + localDate
	claimed := s.bonusClaimed[key]
	durable, err := s.durableBonusClaimed(ctx, studentID, localDate)
	if err != nil {
		return BonusGiftStatus{}, err
	}
	claimed = claimed || durable
	return BonusGiftStatus{
		LocalDate: localDate,
		Claimed:   claimed,
		RewardAC:  DailyBonusGiftAC,
	}, nil
}

func (s *Service) ClaimBonusGift(ctx context.Context, studentID, tz string) (BonusGiftStatus, error) {
	s.mu.Lock()
	localDate := timewindow.LocalDateString(s.nowClock(), tz)
	key := studentID + ":" + localDate
	claimed := s.bonusClaimed[key]
	s.mu.Unlock()
	durable, err := s.durableBonusClaimed(ctx, studentID, localDate)
	if err != nil {
		return BonusGiftStatus{}, err
	}
	claimed = claimed || durable
	if claimed {
		return BonusGiftStatus{LocalDate: localDate, Claimed: true, RewardAC: DailyBonusGiftAC}, ErrAlreadyClaimedToday
	}

	// Apply the ledger BEFORE marking the gift claimed: if the ledger fails,
	// the flag stays unset so the student can retry and still receive the
	// reward (the idempotency key prevents double-awarding on success).
	if s.ledger != nil {
		res, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyAC,
			Delta:          DailyBonusGiftAC,
			SourceType:     "DAILY_BONUS_GIFT",
			SourceID:       localDate,
			IdempotencyKey: fmt.Sprintf("bonus-gift:%s:%s", studentID, localDate),
		})
		if err != nil && !res.WasDuplicate {
			return BonusGiftStatus{LocalDate: localDate, RewardAC: DailyBonusGiftAC}, fmt.Errorf("%w: %v", ErrLedgerUnavailable, err)
		}
	}

	// Persist the claim durably so the claimed status survives restarts (the
	// in-memory map is a fast-path mirror).
	if s.store != nil {
		if err := s.store.SaveMerged(ctx, studentID, bonusGiftModule, func(current []byte) (any, error) {
			var doc bonusGiftDoc
			_ = json.Unmarshal(current, &doc)
			if doc.Claimed == nil {
				doc.Claimed = map[string]bool{}
			}
			doc.Claimed[localDate] = true
			return doc, nil
		}); err != nil {
			return BonusGiftStatus{LocalDate: localDate, RewardAC: DailyBonusGiftAC}, err
		}
	}

	s.mu.Lock()
	s.bonusClaimed[key] = true
	s.mu.Unlock()
	return BonusGiftStatus{LocalDate: localDate, Claimed: true, RewardAC: DailyBonusGiftAC}, nil
}

func (s *Service) ListNotifications(studentID, locale string) []NotificationItem {
	s.mu.Lock()
	defer s.mu.Unlock()
	if items, ok := s.notifications[studentID]; ok {
		out := make([]NotificationItem, len(items))
		copy(out, items)
		return out
	}
	now := s.nowClock()
	seed := []NotificationItem{
		{
			ID:        "notif-1",
			Category:  "DUEL",
			Title:     mathengine.LocaleText{EN: "New Star Duel Challenge!", ID: "Tantangan Duel Bintang Baru!"}.For(locale),
			Body:      mathengine.LocaleText{EN: "Maya K. challenged you to a 5-question math duel.", ID: "Maya K. menantangmu dalam duel matematika 5 soal."}.For(locale),
			Read:      false,
			CreatedAt: now.Add(-15 * time.Minute),
		},
		{
			ID:        "notif-2",
			Category:  "REWARD",
			Title:     mathengine.LocaleText{EN: "Daily Bonus Gift Ready!", ID: "Hadiah Bonus Harian Siap!"}.For(locale),
			Body:      mathengine.LocaleText{EN: "Tap the gift box in the top bar to claim +2 Astro Coins.", ID: "Ketuk kotak hadiah di bilah atas untuk klaim +2 Astro Coins."}.For(locale),
			Read:      false,
			CreatedAt: now.Add(-1 * time.Hour),
		},
		{
			ID:        "notif-3",
			Category:  "EVENT",
			Title:     mathengine.LocaleText{EN: "Sunday Meteor Challenge", ID: "Tantangan Meteor Minggu"}.For(locale),
			Body:      mathengine.LocaleText{EN: "Every Sunday 06:00-22:00: solve 10 bonus meteor questions for extra SP!", ID: "Setiap Minggu 06:00-22:00: jawab 10 soal meteor bonus untuk SP ekstra!"}.For(locale),
			Read:      true,
			CreatedAt: now.Add(-6 * time.Hour),
		},
	}
	s.notifications[studentID] = seed
	return seed
}

func (s *Service) MarkAllNotificationsRead(studentID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.notifications[studentID] {
		s.notifications[studentID][i].Read = true
	}
}

// sampleCreatorEntries returns the curated showcase samples in the active
// locale. User-submitted entries in creatorList are never rewritten here; they
// remain in the language the student wrote them in once approved.
func sampleCreatorEntries(locale string, now time.Time) []CreatorSubmission {
	return []CreatorSubmission{
		{
			ID:         "cr-1",
			AuthorMask: "Maya K.",
			Grade:      3,
			Title: mathengine.LocaleText{
				EN: "Rocket Fuel Fraction Relay",
				ID: "Estafet Pecahan Bahan Bakar Roket",
			}.For(locale),
			Summary: mathengine.LocaleText{
				EN: "Combine 1/4 and 3/4 fuel canisters to launch the PlanetLogi shuttle!",
				ID: "Gabungkan tabung bahan bakar 1/4 dan 3/4 untuk meluncurkan pesawat ulang-alik PlanetLogi!",
			}.For(locale),
			Status:      "APPROVED",
			SubmittedAt: now.Add(-48 * time.Hour),
		},
		{
			ID:         "cr-2",
			AuthorMask: "Budi P.",
			Grade:      4,
			Title: mathengine.LocaleText{
				EN: "Crater Perimeter Adventure",
				ID: "Petualangan Keliling Kawah",
			}.For(locale),
			Summary: mathengine.LocaleText{
				EN: "Measure rectangular moon bases to shield Astro Buddies from meteor showers.",
				ID: "Ukur pangkalan bulan berbentuk persegi panjang untuk melindungi Astro Buddy dari hujan meteor.",
			}.For(locale),
			Status:      "APPROVED",
			SubmittedAt: now.Add(-24 * time.Hour),
		},
	}
}

func (s *Service) GetEventsHub(tz, locale string) EventsHub {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.SundayMeteorWindow)

	notice := mathengine.LocaleText{
		EN: "Open every Sunday 06:00–22:00 local time.",
		ID: "Buka setiap Minggu 06:00–22:00 waktu lokal.",
	}.For(locale)
	entries := append(sampleCreatorEntries(locale, now), s.creatorList...)
	return EventsHub{
		SundayMeteorOpen:   eval.IsOpen,
		SundayWindowNotice: notice,
		CreatorQuarter:     "2026-Q4",
		CreatorTheme: mathengine.LocaleText{
			EN: "Design a Space Station Word Problem using Fractions or Area!",
			ID: "Buat Soal Cerita Stasiun Luar Angkasa menggunakan Pecahan atau Luas!",
		}.For(locale),
		CreatorEntries: entries,
	}
}

// StartSundayMeteor enforces the scheduled window and a one-session-per-local-
// day limit server-side, using the user's configured timezone. The session ID
// and question seeds are derived from student+date, so the reward ledger key
// stays stable across restarts and an interrupted session resumes in place.
func (s *Service) StartSundayMeteor(ctx context.Context, studentID string, grade int, tz, locale string) (SundayMeteorStart, error) {
	if eval := timewindow.Evaluate(s.nowClock(), tz, timewindow.SundayMeteorWindow); !eval.IsOpen {
		return SundayMeteorStart{}, ErrEventClosed
	}
	if grade < 1 || grade > 6 {
		grade = 1
	}
	localDate := timewindow.LocalDateString(s.nowClock(), tz)
	sid := fmt.Sprintf("meteor-%s-%s", studentID, localDate)
	dailyKey := studentID + ":" + localDate

	s.mu.Lock()
	if prev, ok := s.meteorDaily[dailyKey]; ok && prev == sid {
		if sess := s.meteorSess[prev]; sess != nil {
			if sess.done {
				s.mu.Unlock()
				return SundayMeteorStart{}, ErrMeteorAlreadyDone
			}
			qs := regenerateMeteorQuestions(sess.templates, sess.templateVersions, sess.seeds, locale)
			s.mu.Unlock()
			return SundayMeteorStart{SessionID: prev, Questions: qs}, nil
		}
	}
	s.mu.Unlock()

	// PG mode: the per-day limit and session survive restarts.
	var lastTemplates []string
	if s.store != nil {
		var doc meteorDailyDoc
		found, err := s.store.Load(ctx, studentID, meteorDailyModule, &doc)
		if err != nil {
			return SundayMeteorStart{}, err
		}
		if found && doc.LocalDate == localDate {
			if doc.Done {
				return SundayMeteorStart{}, ErrMeteorAlreadyDone
			}
			sess := &meteorSession{id: sid, studentID: studentID, templates: doc.Templates, templateVersions: doc.TemplateVersions, seeds: doc.Seeds}
			s.mu.Lock()
			s.meteorSess[sid] = sess
			s.meteorDaily[dailyKey] = sid
			s.mu.Unlock()
			return SundayMeteorStart{SessionID: sid, Questions: regenerateMeteorQuestions(doc.Templates, doc.TemplateVersions, doc.Seeds, locale)}, nil
		}
		lastTemplates = doc.Templates
	}

	tpls, versions, seeds, qs := buildMeteorQuestions(sid, grade, locale, lastTemplates)
	// Publish to the in-memory cache ONLY after the durable create succeeds,
	// so a failed save is retried on the next start instead of being masked
	// by the cache.
	if s.store != nil {
		if err := s.store.Save(ctx, studentID, meteorDailyModule, meteorDailyDoc{
			LocalDate:        localDate,
			Templates:        tpls,
			TemplateVersions: versions,
			Seeds:            seeds,
		}); err != nil {
			return SundayMeteorStart{}, err
		}
	}
	s.mu.Lock()
	s.meteorSess[sid] = &meteorSession{id: sid, studentID: studentID, templates: tpls, templateVersions: versions, seeds: seeds}
	s.meteorDaily[dailyKey] = sid
	s.mu.Unlock()
	return SundayMeteorStart{SessionID: sid, Questions: qs}, nil
}

// isSingleAnswerMeteorTemplate reports whether the template can be graded from
// the single "answer" field submitted by the Sunday Meteor web client. Multi-part
// templates (such as tens/ones place value) stay in the content catalog for
// practice, quizzes, and assignments, but are excluded from Sunday Meteor.
func isSingleAnswerMeteorTemplate(t mathengine.TemplateMeta) bool {
	prob, ok := mathengine.GenerateByCode(t.Code, 0, "en")
	if !ok || len(prob.Solution.CorrectAnswers) != 1 {
		return false
	}
	if _, ok := prob.Solution.CorrectAnswers["answer"]; !ok {
		return false
	}
	if prob.GradingStrategy == "fraction_equiv" {
		return false
	}
	for _, part := range prob.Question.Parts {
		if part.Key != "answer" {
			return false
		}
	}
	return true
}

func versionAt(versions []int, i int) int {
	if i < 0 || i >= len(versions) {
		return 0
	}
	return versions[i]
}

// buildMeteorQuestions chooses the ten questions of one Sunday. lastTemplates
// are those of the student's previous event, whose skills are avoided.
func buildMeteorQuestions(sid string, grade int, locale string, lastTemplates []string) ([]string, []int, []int64, []mathengine.RenderedQuestion) {
	notSingle := func(t mathengine.TemplateMeta) bool { return !isSingleAnswerMeteorTemplate(t) }
	pool := slices.DeleteFunc(mathengine.TemplatesForGrade(grade), notSingle)
	if len(pool) == 0 {
		pool = slices.DeleteFunc(mathengine.Registry(), notSingle)
	}
	var recent [][]string
	if len(lastTemplates) > 0 {
		recent = [][]string{lastTemplates}
	}
	picked := mathengine.PickTemplates(pool, mathengine.PickRules{
		Count:  SundayMeteorCount,
		Seed:   meteorSeed(sid, -1),
		Recent: recent,
	})
	tpls := make([]string, len(picked))
	versions := make([]int, len(picked))
	seeds := make([]int64, len(picked))
	for i, t := range picked {
		tpls[i] = t.Code
		versions[i] = mathengine.CurrentTemplateVersion(t.Code)
		seeds[i] = meteorSeed(sid, i)
	}
	return tpls, versions, seeds, regenerateMeteorQuestions(tpls, versions, seeds, locale)
}

func regenerateMeteorQuestions(tpls []string, versions []int, seeds []int64, locale string) []mathengine.RenderedQuestion {
	qs := make([]mathengine.RenderedQuestion, 0, len(tpls))
	for i := range tpls {
		if prob, ok := mathengine.GenerateByCodeVersion(tpls[i], versionAt(versions, i), seeds[i], locale); ok {
			qs = append(qs, prob.Question)
		}
	}
	return qs
}

func meteorSeed(sid string, i int) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(fmt.Sprintf("%s:%d", sid, i)))
	return int64(h.Sum64() % 1_000_000)
}

func (s *Service) SubmitSundayMeteor(ctx context.Context, studentID, sessionID, tz, locale string, answers map[int]map[string]string) (SundayMeteorResult, error) {
	sess := s.findMeteorSession(ctx, studentID, sessionID)
	if sess == nil {
		return SundayMeteorResult{}, ErrEventNotFound
	}
	s.mu.Lock()
	if sess.done {
		s.mu.Unlock()
		return SundayMeteorResult{}, ErrMeteorAlreadyDone
	}
	correct := 0
	for i, tpl := range sess.templates {
		if ans := answers[i]; len(ans) > 0 {
			if prob, ok := mathengine.GenerateByCodeVersion(tpl, versionAt(sess.templateVersions, i), sess.seeds[i], locale); ok {
				if mathengine.Grade(prob, ans).IsCorrect {
					correct++
				}
			}
		}
	}
	rewardSP := int64(correct * SundayMeteorSPPerQ)
	out := SundayMeteorResult{
		SessionID: sessionID,
		Correct:   correct,
		Total:     len(sess.templates),
		RewardSP:  rewardSP,
	}
	templates := sess.templates
	templateVersions := sess.templateVersions
	seeds := sess.seeds
	s.mu.Unlock()

	// Bind completion to the session's ORIGINAL local date (embedded in the
	// session ID), never to NOW: a session started at Sunday 23:50 and
	// submitted after midnight still completes for Sunday, so the
	// one-session-per-day limit cannot leak across midnight.
	sessDate := strings.TrimPrefix(sessionID, "meteor-"+studentID+"-")

	if s.store != nil {
		// Durable mode: the ledger award and the done flag commit in ONE
		// transaction — the reward never exists without the durable flag,
		// and a failure rolls back both so the retry regrades cleanly.
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SundayMeteorResult{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		if rewardSP > 0 {
			if _, err := economy.ApplyBatchInTx(ctx, tx, s.ledger, []economy.MutationRequest{
				{
					StudentID:      studentID,
					Currency:       economy.CurrencySP,
					Delta:          rewardSP,
					SourceType:     "SUNDAY_METEOR",
					SourceID:       sessionID,
					IdempotencyKey: fmt.Sprintf("sunday-meteor:%s:%s", sessionID, studentID),
				},
			}); err != nil {
				return SundayMeteorResult{}, fmt.Errorf("%w: %v", ErrLedgerUnavailable, err)
			}
		}
		if err := s.store.SaveMergedTx(ctx, tx, studentID, meteorDailyModule, func(current []byte) (any, error) {
			var doc meteorDailyDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			if doc.Done {
				return nil, ErrMeteorAlreadyDone
			}
			// A late submission from an older Sunday must never clobber a newer
			// day's durable session or mark it complete. Same-day late completion
			// (and legacy documents without a LocalDate) still works.
			if doc.LocalDate != "" && doc.LocalDate != sessDate {
				return nil, ErrMeteorStaleSession
			}
			doc.LocalDate = sessDate
			doc.Templates = templates
			doc.TemplateVersions = templateVersions
			doc.Seeds = seeds
			doc.Done = true
			return doc, nil
		}); err != nil {
			return SundayMeteorResult{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return SundayMeteorResult{}, err
		}
		s.mu.Lock()
		sess.done = true
		s.mu.Unlock()
		return out, nil
	}

	// In-memory (test) mode: apply the ledger BEFORE recording completion;
	// on ledger failure the session stays open so the student can retry.
	if s.ledger != nil && rewardSP > 0 {
		if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencySP,
			Delta:          rewardSP,
			SourceType:     "SUNDAY_METEOR",
			SourceID:       sessionID,
			IdempotencyKey: fmt.Sprintf("sunday-meteor:%s:%s", sessionID, studentID),
		}); err != nil {
			return SundayMeteorResult{}, fmt.Errorf("%w: %v", ErrLedgerUnavailable, err)
		}
	}
	s.mu.Lock()
	sess.done = true
	s.mu.Unlock()
	return out, nil
}

// findMeteorSession returns the student's in-memory session, rebuilding it
// from the durable document when the process lost it (restart).
func (s *Service) findMeteorSession(ctx context.Context, studentID, sessionID string) *meteorSession {
	s.mu.Lock()
	if sess, ok := s.meteorSess[sessionID]; ok && sess.studentID == studentID {
		s.mu.Unlock()
		return sess
	}
	s.mu.Unlock()

	if s.store == nil {
		return nil
	}
	var doc meteorDailyDoc
	found, err := s.store.Load(ctx, studentID, meteorDailyModule, &doc)
	if err != nil || !found || doc.Done {
		return nil
	}
	expected := fmt.Sprintf("meteor-%s-%s", studentID, doc.LocalDate)
	if sessionID != expected {
		return nil
	}
	sess := &meteorSession{id: sessionID, studentID: studentID, templates: doc.Templates, templateVersions: doc.TemplateVersions, seeds: doc.Seeds}
	s.mu.Lock()
	s.meteorSess[sessionID] = sess
	s.mu.Unlock()
	return sess
}

// newSubmissionID returns a random submission ID so durable queue entries
// never collide after a restart (the old "cr-<seq>" IDs reset with the
// process — same bug class as the duel ID fix).
func newSubmissionID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("cr-%d", time.Now().UnixNano())
	}
	return "cr-" + hex.EncodeToString(b[:])
}

// SubmitCreatorChallenge stores a child's submission in a private moderation
// queue with status PENDING. Nothing is added to the public Creator Entries
// list until a moderator approves it, so raw child-submitted text (phone
// numbers, emails, unsafe content) never reaches other readers unreviewed.
func (s *Service) SubmitCreatorChallenge(ctx context.Context, studentID, displayName string, grade int, title, summary string) (CreatorSubmission, error) {
	s.mu.Lock()
	entry := CreatorSubmission{
		ID:          newSubmissionID(),
		AuthorMask:  maskName(displayName),
		Grade:       grade,
		Title:       strings.TrimSpace(title),
		Summary:     strings.TrimSpace(summary),
		Status:      "PENDING",
		SubmittedAt: s.nowClock(),
	}
	s.pendingCreators[studentID] = append(s.pendingCreators[studentID], entry)
	s.mu.Unlock()

	// Persist the moderation queue so submissions survive restarts (PG mode).
	// The queue is never public: only approved entries reach GetEventsHub.
	if s.store != nil {
		if err := s.store.SaveMerged(ctx, studentID, creatorQueueModule, func(current []byte) (any, error) {
			var doc creatorQueueDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			doc.Pending = append(doc.Pending, entry)
			return doc, nil
		}); err != nil {
			return entry, err
		}
	}
	return entry, nil
}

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

// AuthIn exports the auth query/cookie/header fields so Huma binds them on
// routes that embed it in an anonymous input struct.
type AuthIn = authIn

// resolve returns the authenticated student identity. Grade and timezone come
// from the trusted principal — never from client query strings — and missing,
// invalid, or non-student credentials are rejected.
func (h *Handler) resolve(ctx context.Context, in authIn) (auth.StudentIdentity, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	ident, err := h.authSvc.ResolveStudent(ctx, tok)
	if err != nil {
		return auth.StudentIdentity{}, locale, auth.StudentAuthHTTPError(err)
	}
	return ident, locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "leaderboards-challenges",
		Method:      http.MethodGet,
		Path:        "/api/v1/leaderboards/challenges",
		Summary:     "List 6 Open Challenges and 4 Seasonal Challenges",
		Tags:        []string{"Leaderboards"},
	}, func(_ context.Context, in *struct {
		Locale string `query:"locale" default:"en"`
	}) (*struct {
		Body struct {
			Challenges []ChallengeMeta `json:"challenges"`
		}
	}, error) {
		out := &struct {
			Body struct {
				Challenges []ChallengeMeta `json:"challenges"`
			}
		}{}
		out.Body.Challenges = h.svc.ListChallenges(in.Locale)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "leaderboards-board",
		Method:      http.MethodGet,
		Path:        "/api/v1/leaderboards/{challenge}",
		Summary:     "Get Galaxy Leaderboard (Class/School/National, Top 50 or Nearby +/-5, masked names)",
		Tags:        []string{"Leaderboards"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Challenge   string `path:"challenge"`
		Scope       string `query:"scope" default:"NATIONAL"`
		FilterGrade int    `query:"filterGrade" default:"0"`
		ViewMode    string `query:"viewMode" default:"TOP50"`
	}) (*struct{ Body LeaderboardBoard }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		board, err := h.svc.getBoard(ctx, ident.ID, ident.Grade, in.Challenge, in.Scope, in.FilterGrade, in.ViewMode, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("leaderboard unavailable")
		}
		return &struct{ Body LeaderboardBoard }{Body: board}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "notifications-list",
		Method:      http.MethodGet,
		Path:        "/api/v1/notifications",
		Summary:     "List student notifications",
		Tags:        []string{"Notifications"},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			Items []NotificationItem `json:"items"`
		}
	}, error) {
		ident, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Items []NotificationItem `json:"items"`
			}
		}{}
		out.Body.Items = h.svc.ListNotifications(ident.ID, locale)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "notifications-mark-read",
		Method:      http.MethodPost,
		Path:        "/api/v1/notifications/read",
		Summary:     "Mark all notifications as read",
		Tags:        []string{"Notifications"},
	}, func(ctx context.Context, in *authIn) (*struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}, error) {
		ident, _, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		h.svc.MarkAllNotificationsRead(ident.ID)
		out := &struct {
			Body struct {
				OK bool `json:"ok"`
			}
		}{}
		out.Body.OK = true
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "bonus-gift-status",
		Method:      http.MethodGet,
		Path:        "/api/v1/bonus-gift",
		Summary:     "Get Daily Bonus Gift status",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body BonusGiftStatus }, error) {
		ident, _, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		status, err := h.svc.GetBonusGift(ctx, ident.ID, ident.Timezone)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("bonus gift status unavailable")
		}
		return &struct{ Body BonusGiftStatus }{Body: status}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "bonus-gift-claim",
		Method:      http.MethodPost,
		Path:        "/api/v1/bonus-gift/claim",
		Summary:     "Claim Daily Bonus Gift (+2 Astro Coins, idempotent once per day)",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body BonusGiftStatus }, error) {
		ident, _, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		status, err := h.svc.ClaimBonusGift(ctx, ident.ID, ident.Timezone)
		if err != nil {
			if errors.Is(err, ErrAlreadyClaimedToday) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if errors.Is(err, ErrLedgerUnavailable) {
				return nil, huma.Error503ServiceUnavailable(err.Error())
			}
			return nil, err
		}
		return &struct{ Body BonusGiftStatus }{Body: status}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "events-hub",
		Method:      http.MethodGet,
		Path:        "/api/v1/events/hub",
		Summary:     "Get Cosmic Events hub (Sunday Meteor Challenge + Quarterly Creator Challenge)",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body EventsHub }, error) {
		ident, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		return &struct{ Body EventsHub }{Body: h.svc.GetEventsHub(ident.Timezone, locale)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "events-sunday-meteor-start",
		Method:      http.MethodPost,
		Path:        "/api/v1/events/sunday-meteor/start",
		Summary:     "Start a 10-question Sunday Meteor Challenge set",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *authIn) (*struct{ Body SundayMeteorStart }, error) {
		ident, locale, err := h.resolve(ctx, *in)
		if err != nil {
			return nil, err
		}
		start, err := h.svc.StartSundayMeteor(ctx, ident.ID, ident.Grade, ident.Timezone, locale)
		if err != nil {
			if errors.Is(err, ErrEventClosed) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, ErrMeteorAlreadyDone) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable(err.Error())
		}
		return &struct{ Body SundayMeteorStart }{Body: start}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "events-sunday-meteor-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/events/sunday-meteor/submit",
		Summary:     "Grade Sunday Meteor Challenge answers and award SP",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			SessionID string                    `json:"sessionId"`
			Answers   map[int]map[string]string `json:"answers"`
		}
	}) (*struct{ Body SundayMeteorResult }, error) {
		ident, locale, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		res, err := h.svc.SubmitSundayMeteor(ctx, ident.ID, in.Body.SessionID, ident.Timezone, locale, in.Body.Answers)
		if err != nil {
			if errors.Is(err, ErrMeteorAlreadyDone) || errors.Is(err, ErrMeteorStaleSession) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if errors.Is(err, ErrLedgerUnavailable) {
				return nil, huma.Error503ServiceUnavailable(err.Error())
			}
			return nil, huma.Error404NotFound(err.Error())
		}
		return &struct{ Body SundayMeteorResult }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "events-creator-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/events/creator-challenge/submit",
		Summary:     "Submit a Quarterly Creator Challenge entry (masked author name)",
		Tags:        []string{"Events"},
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			Title   string `json:"title" minLength:"3" maxLength:"100"`
			Summary string `json:"summary" minLength:"10" maxLength:"400"`
		}
	}) (*struct{ Body CreatorSubmission }, error) {
		ident, _, err := h.resolve(ctx, in.AuthIn)
		if err != nil {
			return nil, err
		}
		entry, err := h.svc.SubmitCreatorChallenge(ctx, ident.ID, ident.DisplayName, ident.Grade, in.Body.Title, in.Body.Summary)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable(err.Error())
		}
		return &struct{ Body CreatorSubmission }{Body: entry}, nil
	})
}
