package customization

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	BadgeTierLocked      = 0
	BadgeTierBronze      = 1
	BadgeTierSilver      = 2
	BadgeTierGold        = 3
	BadgeTierHolographic = 4
)

// Day states tell the client what a Daily Star Badge card offers. They are
// computed only on the server, in the student's timezone, because the device
// clock can be wrong.
const (
	BadgeStateEarned      = "EARNED"      // unlocked through activity or recovery
	BadgeStateRecoverable = "RECOVERABLE" // missed, and RecoverMissedBadge accepts it
	BadgeStateExpired     = "EXPIRED"     // missed, before the recovery window
	BadgeStateToday       = "TODAY"       // today, not earned yet
	BadgeStateUpcoming    = "UPCOMING"    // has not started yet
	BadgeStateNotStarted  = "NOT_STARTED" // before the student's first day on PlanetLogi
)

var (
	ErrInvalidBadgeDate   = errors.New("invalid badge date; expected YYYY-MM-DD")
	ErrInvalidBadgeMonth  = errors.New("invalid badge month; expected YYYY-MM")
	ErrInvalidBadgeTier   = errors.New("invalid badge tier; must be between 1 and 4")
	ErrBadgeDateFuture    = errors.New("cannot recover a future badge date")
	ErrBadgeDateNotMissed = errors.New("cannot recover today's badge; complete Daily Orbit to earn it")
	ErrBadgeDateTooOld    = errors.New("badge date is outside the recovery window (current or previous calendar month)")
	ErrBadgeBeforeStart   = errors.New("cannot recover a badge from before the student started")
	ErrBadgeAlreadyEarned = errors.New("badge already earned for this date")
)

// DailyActivity summarizes a student's completed learning and challenge
// activity for a single local calendar date (YYYY-MM-DD).
type DailyActivity struct {
	DailyOrbitCompletedQuestions int
	DailyOrbitCorrectCount       int
	DailyOrbitCompleted          bool
	CompletedSuperNova           bool
	CompletedAstroQuiz           bool
	CompletedStarDuel            bool
}

// EvaluateDailyBadgeTier computes the Daily Star Badge rarity tier (0..4) for
// a day's completed activity following docs/05-gamification-social-and-safety.md §2.2.
func EvaluateDailyBadgeTier(a DailyActivity) int {
	dailyOrbitBase := a.DailyOrbitCompleted || a.DailyOrbitCompletedQuestions >= 10 || a.DailyOrbitCorrectCount >= 5
	if !dailyOrbitBase {
		return BadgeTierLocked
	}
	if a.CompletedStarDuel && a.CompletedSuperNova {
		return BadgeTierHolographic
	}
	if a.DailyOrbitCorrectCount >= 10 || a.CompletedSuperNova || a.CompletedAstroQuiz {
		return BadgeTierGold
	}
	if a.DailyOrbitCorrectCount >= 8 {
		return BadgeTierSilver
	}
	return BadgeTierBronze
}

type badgeTriviaEntry struct {
	Category mathengine.LocaleText
	Title    mathengine.LocaleText
	Fact     mathengine.LocaleText
}

var (
	badgeCatalogOnce sync.Once
	badgeCatalog     map[int]badgeTriviaEntry
)

//go:generate cp ../../../../../content/badges/daily-star-badges-365.json .
//go:embed daily-star-badges-365.json
var embeddedBadgeCatalog []byte

func loadBadgeCatalog() map[int]badgeTriviaEntry {
	badgeCatalogOnce.Do(func() {
		if dir := os.Getenv("CONTENT_DIR"); dir != "" {
			for _, sub := range []string{"content/badges", "badges"} {
				raw, err := os.ReadFile(filepath.Join(dir, sub, "daily-star-badges-365.json"))
				if err == nil {
					if catalog := parseBadgeCatalog(raw); catalog != nil {
						badgeCatalog = catalog
						return
					}
				}
			}
		}
		badgeCatalog = parseBadgeCatalog(embeddedBadgeCatalog)
		if badgeCatalog == nil {
			panic("invalid embedded Daily Star Badge catalog")
		}
	})
	return badgeCatalog
}

func parseBadgeCatalog(raw []byte) map[int]badgeTriviaEntry {
	catalog := make(map[int]badgeTriviaEntry, 365)
	var doc struct {
		Days []struct {
			DayOfYear int               `json:"dayOfYear"`
			Category  map[string]string `json:"category"`
			Title     map[string]string `json:"title"`
			Fact      map[string]string `json:"fact"`
		} `json:"days"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil || len(doc.Days) != 365 {
		return nil
	}
	for _, d := range doc.Days {
		if d.DayOfYear < 1 || d.DayOfYear > 365 ||
			d.Category["en"] == "" || d.Category["id"] == "" ||
			d.Title["en"] == "" || d.Title["id"] == "" ||
			d.Fact["en"] == "" || d.Fact["id"] == "" {
			return nil
		}
		catalog[d.DayOfYear] = badgeTriviaEntry{
			Category: mathengine.LocaleText{EN: d.Category["en"], ID: d.Category["id"]},
			Title:    mathengine.LocaleText{EN: d.Title["en"], ID: d.Title["id"]},
			Fact:     mathengine.LocaleText{EN: d.Fact["en"], ID: d.Fact["id"]},
		}
	}
	if len(catalog) != 365 {
		return nil
	}
	return catalog
}

func triviaForDate(dt time.Time, locale string) (category, title, fact string) {
	entry := loadBadgeCatalog()[((dt.YearDay()-1)%365)+1]
	return entry.Category.For(locale), entry.Title.For(locale), entry.Fact.For(locale)
}

func normalizeTier(tier int) int {
	if tier < BadgeTierBronze || tier > BadgeTierHolographic {
		return BadgeTierLocked
	}
	return tier
}

// checkRecoverableDate is the single rule for which local dates may be
// recovered: past days of the current or previous calendar month. date and
// today are both midnight UTC values of the student's local calendar dates.
// start is the student's first day (see firstBadgeDay). A zero start means no limit.
func checkRecoverableDate(date, today, start time.Time) error {
	if date.After(today) {
		return ErrBadgeDateFuture
	}
	if date.Equal(today) {
		return ErrBadgeDateNotMissed
	}
	if date.Before(start) {
		return ErrBadgeBeforeStart
	}
	if date.Before(time.Date(today.Year(), today.Month()-1, 1, 0, 0, 0, 0, time.UTC)) {
		return ErrBadgeDateTooOld
	}
	return nil
}

func badgeState(date, today, start time.Time, tier int) string {
	if normalizeTier(tier) > BadgeTierLocked {
		return BadgeStateEarned
	}
	switch err := checkRecoverableDate(date, today, start); {
	case err == nil:
		return BadgeStateRecoverable
	case errors.Is(err, ErrBadgeDateFuture):
		return BadgeStateUpcoming
	case errors.Is(err, ErrBadgeDateNotMissed):
		return BadgeStateToday
	case errors.Is(err, ErrBadgeBeforeStart):
		return BadgeStateNotStarted
	default:
		return BadgeStateExpired
	}
}

func buildBadgeCard(dt, today, start time.Time, tier int, locale string) DailyBadgeCard {
	tier = normalizeTier(tier)
	cat, title, fact := triviaForDate(dt, locale)
	return DailyBadgeCard{
		Date:        dt.Format("2006-01-02"),
		DayOfMonth:  dt.Day(),
		Tier:        tier,
		TierCode:    tierCode(tier),
		TierName:    tierName(tier, locale),
		State:       badgeState(dt, today, start, tier),
		Category:    cat,
		TriviaTitle: title,
		TriviaFact:  fact,
		RecoverCost: MissedBadgeRecoverCostAC,
	}
}

func parseStrictDate(dateStr string) (time.Time, error) {
	if len(dateStr) != 10 {
		return time.Time{}, ErrInvalidBadgeDate
	}
	parsed, err := time.ParseInLocation("2006-01-02", dateStr, time.UTC)
	if err != nil || parsed.Format("2006-01-02") != dateStr {
		return time.Time{}, ErrInvalidBadgeDate
	}
	return parsed, nil
}

func parseStrictMonth(monthPrefix string) (time.Time, error) {
	if len(monthPrefix) != 7 {
		return time.Time{}, ErrInvalidBadgeMonth
	}
	parsed, err := time.ParseInLocation("2006-01", monthPrefix, time.UTC)
	if err != nil || parsed.Year() < 1 || parsed.Format("2006-01") != monthPrefix {
		return time.Time{}, ErrInvalidBadgeMonth
	}
	return parsed, nil
}

func (s *Service) localToday(tz string) (time.Time, string, error) {
	localNow := timewindow.LocalDateString(s.now(), tz)
	today, err := time.ParseInLocation("2006-01-02", localNow, time.UTC)
	if err != nil {
		return time.Time{}, "", fmt.Errorf("invalid server timezone %q", tz)
	}
	return today, localNow, nil
}

// parseHistoryTime reads one stored moment. Entries are read one by one, so a bad
// date loses only its own entry and not the whole calendar.
func parseHistoryTime(raw string) (time.Time, bool) {
	at, err := time.Parse(time.RFC3339, raw)
	return at, err == nil && !at.IsZero()
}

// firstBadgeDay returns the local day on which the student first did something.
// Practice and games count too when they gave no reward and so left no transaction.
// Without any activity it is the day the account was made. Days before it were
// never missed, so they are not offered for Astro Coins.
func (s *Service) firstBadgeDay(ctx context.Context, studentID, tz string) (time.Time, error) {
	if s.pool == nil || !reqguard.IsUUID(studentID) {
		return time.Time{}, nil
	}
	var created time.Time
	var firstMoment, firstDate *time.Time
	var superNovaTimes []string
	err := s.pool.QueryRow(ctx, `
		SELECT sp.created_at,
		       (SELECT MIN(created_at) FROM currency_transactions WHERE student_id = sp.id),
		       ARRAY(SELECT h->>'recordedAt'
		             FROM phase2_state ps,
		                  jsonb_array_elements(CASE WHEN jsonb_typeof(ps.payload->'history') = 'array' THEN ps.payload->'history' ELSE '[]'::jsonb END) h
		             WHERE ps.student_id = sp.id AND ps.module = 'supernova_progress_v1'
		               AND h->>'recordedAt' IS NOT NULL),
		       LEAST(
		           (SELECT MIN(local_date) FROM daily_orbit_sessions WHERE student_id = sp.id),
		           (SELECT MIN(local_date) FROM student_weekly_progress WHERE student_id = sp.id),
		           (SELECT MIN(local_date) FROM brain_galaxy_game_sessions WHERE student_id = sp.id)
		       )
		FROM student_profiles sp
		WHERE sp.id = $1::uuid
	`, studentID).Scan(&created, &firstMoment, &superNovaTimes, &firstDate)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, nil
	}
	if err != nil {
		return time.Time{}, err
	}
	for _, raw := range superNovaTimes {
		if at, ok := parseHistoryTime(raw); ok && (firstMoment == nil || at.Before(*firstMoment)) {
			firstMoment = &at
		}
	}
	first := ""
	if firstMoment != nil {
		first = timewindow.LocalDateString(*firstMoment, tz)
	}
	if firstDate != nil {
		if day := firstDate.Format("2006-01-02"); first == "" || day < first {
			first = day
		}
	}
	if first == "" {
		first = timewindow.LocalDateString(created, tz)
	}
	return parseStrictDate(first)
}

// AwardBadge persists an earned Daily Star Badge tier (1..4) monotonically so
// higher earned tiers are never downgraded by later lower-tier awards.
func (s *Service) AwardBadge(ctx context.Context, studentID, tz, dateStr string, tier int, locale string) (DailyBadgeCard, error) {
	if tier < BadgeTierBronze || tier > BadgeTierHolographic {
		return DailyBadgeCard{}, ErrInvalidBadgeTier
	}
	parsed, err := parseStrictDate(dateStr)
	if err != nil {
		return DailyBadgeCard{}, err
	}
	today, _, err := s.localToday(tz)
	if err != nil {
		return DailyBadgeCard{}, err
	}
	if parsed.After(today) {
		return DailyBadgeCard{}, ErrBadgeDateFuture
	}

	if s.store != nil {
		var finalTier int
		if err := s.store.SaveMerged(ctx, studentID, customizationProgressModule, func(current []byte) (any, error) {
			var doc customizationProgressDoc
			if len(current) > 0 {
				if err := json.Unmarshal(current, &doc); err != nil {
					return nil, err
				}
			}
			if doc.Badges == nil {
				doc.Badges = make(map[string]int)
			}
			if tier > doc.Badges[dateStr] {
				doc.Badges[dateStr] = tier
				delete(doc.Recovered, dateStr)
			}
			finalTier = doc.Badges[dateStr]
			return doc, nil
		}); err != nil {
			return DailyBadgeCard{}, err
		}
		return buildBadgeCard(parsed, today, time.Time{}, finalTier, locale), nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.badges[studentID] == nil {
		s.badges[studentID] = make(map[string]int)
	}
	if tier > s.badges[studentID][dateStr] {
		s.badges[studentID][dateStr] = tier
		delete(s.recovered[studentID], dateStr)
	}
	return buildBadgeCard(parsed, today, time.Time{}, s.badges[studentID][dateStr], locale), nil
}

// AwardBadgeFromActivity evaluates the tier from activity signals and persists
// it when at least Bronze (1★) is earned.
func (s *Service) AwardBadgeFromActivity(ctx context.Context, studentID, tz, dateStr string, activity DailyActivity, locale string) (DailyBadgeCard, error) {
	tier := EvaluateDailyBadgeTier(activity)
	if tier == BadgeTierLocked {
		parsed, err := parseStrictDate(dateStr)
		if err != nil {
			return DailyBadgeCard{}, err
		}
		today, _, err := s.localToday(tz)
		if err != nil {
			return DailyBadgeCard{}, err
		}
		currentTier := 0
		if s.store != nil {
			doc, err := s.loadProgressPGErr(ctx, studentID)
			if err != nil {
				return DailyBadgeCard{}, err
			}
			currentTier = doc.Badges[dateStr]
		} else {
			s.mu.Lock()
			currentTier = s.badges[studentID][dateStr]
			s.mu.Unlock()
		}
		return buildBadgeCard(parsed, today, time.Time{}, currentTier, locale), nil
	}
	return s.AwardBadge(ctx, studentID, tz, dateStr, tier, locale)
}

func (s *Service) syncEarnedBadgesForRangePG(ctx context.Context, studentID, tz, startDate, endDate string) (customizationProgressDoc, error) {
	if !reqguard.IsUUID(studentID) {
		return customizationProgressDoc{}, nil
	}
	doc, err := s.loadProgressPGErr(ctx, studentID)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	_, todayStr, err := s.localToday(tz)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	if startDate > todayStr || s.pool == nil {
		return doc, nil
	}
	effectiveEnd := endDate
	if effectiveEnd > todayStr {
		effectiveEnd = todayStr
	}

	activityByDate := make(map[string]DailyActivity)
	inRange := func(dt string) bool {
		return dt >= startDate && dt <= effectiveEnd
	}

	// 1. Daily Orbit sessions (authoritative base requirement + accuracy tiers).
	orbitRows, err := s.pool.Query(ctx, `
		SELECT local_date,
		       correct_count,
		       completed_at IS NOT NULL,
		       CASE WHEN (questions_json->>'completedCount') ~ '^[0-9]+$'
		            THEN (questions_json->>'completedCount')::int
		            ELSE 0 END
		FROM daily_orbit_sessions
		WHERE student_id = $1::uuid
		  AND local_date >= $2::date
		  AND local_date <= $3::date
	`, studentID, startDate, effectiveEnd)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	for orbitRows.Next() {
		var dt time.Time
		var correctCount, completedQuestions int
		var completed bool
		if err := orbitRows.Scan(&dt, &correctCount, &completed, &completedQuestions); err != nil {
			orbitRows.Close()
			return customizationProgressDoc{}, err
		}
		ds := dt.Format("2006-01-02")
		act := activityByDate[ds]
		if correctCount > act.DailyOrbitCorrectCount {
			act.DailyOrbitCorrectCount = correctCount
		}
		if completedQuestions > act.DailyOrbitCompletedQuestions {
			act.DailyOrbitCompletedQuestions = completedQuestions
		}
		if completed {
			act.DailyOrbitCompleted = true
		}
		activityByDate[ds] = act
	}
	if err := orbitRows.Err(); err != nil {
		orbitRows.Close()
		return customizationProgressDoc{}, err
	}
	orbitRows.Close()

	// 2. Super Nova, Star Duels, and AstroQuiz state stored in phase2_state.
	stateRows, err := s.pool.Query(ctx, `
		SELECT module, payload
		FROM phase2_state
		WHERE student_id = $1::uuid
		  AND module IN ('supernova_progress_v1', 'star_duels_v1', 'astroquiz')
	`, studentID)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	for stateRows.Next() {
		var module string
		var raw []byte
		if err := stateRows.Scan(&module, &raw); err != nil {
			stateRows.Close()
			return customizationProgressDoc{}, err
		}
		switch module {
		case "supernova_progress_v1":
			var sn struct {
				History []struct {
					IsPractice bool   `json:"isPractice"`
					RecordedAt string `json:"recordedAt"`
				} `json:"history"`
			}
			if json.Unmarshal(raw, &sn) == nil {
				for _, h := range sn.History {
					at, ok := parseHistoryTime(h.RecordedAt)
					if h.IsPractice || !ok {
						continue
					}
					ds := timewindow.LocalDateString(at, tz)
					if inRange(ds) {
						act := activityByDate[ds]
						act.CompletedSuperNova = true
						activityByDate[ds] = act
					}
				}
			}
		case "star_duels_v1":
			var sd struct {
				Duels []struct {
					Record struct {
						Status      string     `json:"status"`
						CreatedAt   time.Time  `json:"createdAt"`
						CompletedAt *time.Time `json:"completedAt"`
					} `json:"record"`
				} `json:"duels"`
			}
			if json.Unmarshal(raw, &sd) == nil {
				for _, d := range sd.Duels {
					if d.Record.Status != "COMPLETED" {
						continue
					}
					ts := d.Record.CreatedAt
					if d.Record.CompletedAt != nil && !d.Record.CompletedAt.IsZero() {
						ts = *d.Record.CompletedAt
					}
					if ts.IsZero() {
						continue
					}
					ds := timewindow.LocalDateString(ts, tz)
					if inRange(ds) {
						act := activityByDate[ds]
						act.CompletedStarDuel = true
						activityByDate[ds] = act
					}
				}
			}
		case "astroquiz":
			var aq struct {
				Attempts map[string]struct {
					Status   string    `json:"status"`
					LastTick time.Time `json:"lastTick"`
				} `json:"attempts"`
			}
			if json.Unmarshal(raw, &aq) == nil {
				for _, att := range aq.Attempts {
					if att.Status != "SUBMITTED" || att.LastTick.IsZero() {
						continue
					}
					ds := timewindow.LocalDateString(att.LastTick, tz)
					if inRange(ds) {
						act := activityByDate[ds]
						act.CompletedAstroQuiz = true
						activityByDate[ds] = act
					}
				}
			}
		}
	}
	if err := stateRows.Err(); err != nil {
		stateRows.Close()
		return customizationProgressDoc{}, err
	}
	stateRows.Close()

	// 3. Ledger fallback for older entries evicted from capped history lists.
	txRows, err := s.pool.Query(ctx, `
		SELECT source_type, created_at
		FROM currency_transactions
		WHERE student_id = $1::uuid
		  AND source_type IN ('SUPER_SIGHT', 'SUPER_WARP', 'ASTRO_QUIZ_SUPPLY_POD', 'STAR_DUEL_WIN', 'STAR_DUEL_DRAW', 'STAR_DUEL_LOSS')
		  AND created_at >= (($2::date - 1)::timestamp AT TIME ZONE 'UTC')
		  AND created_at < (($3::date + 2)::timestamp AT TIME ZONE 'UTC')
	`, studentID, startDate, effectiveEnd)
	if err != nil {
		return customizationProgressDoc{}, err
	}
	for txRows.Next() {
		var sourceType string
		var createdAt time.Time
		if err := txRows.Scan(&sourceType, &createdAt); err != nil {
			txRows.Close()
			return customizationProgressDoc{}, err
		}
		ds := timewindow.LocalDateString(createdAt, tz)
		if !inRange(ds) {
			continue
		}
		act := activityByDate[ds]
		switch sourceType {
		case "SUPER_SIGHT", "SUPER_WARP":
			act.CompletedSuperNova = true
		case "ASTRO_QUIZ_SUPPLY_POD":
			act.CompletedAstroQuiz = true
		case "STAR_DUEL_WIN", "STAR_DUEL_DRAW", "STAR_DUEL_LOSS":
			act.CompletedStarDuel = true
		}
		activityByDate[ds] = act
	}
	if err := txRows.Err(); err != nil {
		txRows.Close()
		return customizationProgressDoc{}, err
	}
	txRows.Close()

	upgrades := make(map[string]int)
	for ds, act := range activityByDate {
		computed := EvaluateDailyBadgeTier(act)
		if computed > normalizeTier(doc.Badges[ds]) {
			upgrades[ds] = computed
		}
	}
	if len(upgrades) == 0 {
		return doc, nil
	}

	var updated customizationProgressDoc
	if err := s.store.SaveMerged(ctx, studentID, customizationProgressModule, func(current []byte) (any, error) {
		var d customizationProgressDoc
		if len(current) > 0 {
			if err := json.Unmarshal(current, &d); err != nil {
				return nil, err
			}
		}
		if d.Badges == nil {
			d.Badges = make(map[string]int)
		}
		for ds, tier := range upgrades {
			if tier > d.Badges[ds] {
				d.Badges[ds] = tier
				delete(d.Recovered, ds)
			}
		}
		updated = d
		return d, nil
	}); err != nil {
		return customizationProgressDoc{}, err
	}
	return updated, nil
}

// GetMonthlyBadges returns the student's actual Daily Star Badge calendar for
// monthPrefix (YYYY-MM), using exact calendar day counts (28/29/30/31) and the
// 365-day bilingual trivia catalog without simulated entries.
func (s *Service) GetMonthlyBadges(ctx context.Context, studentID, tz, monthPrefix, locale string) ([]DailyBadgeCard, error) {
	today, todayStr, err := s.localToday(tz)
	if err != nil {
		return nil, err
	}
	if monthPrefix == "" {
		monthPrefix = todayStr[:7]
	}
	monthStart, err := parseStrictMonth(monthPrefix)
	if err != nil {
		return nil, err
	}
	daysInMonth := monthStart.AddDate(0, 1, -1).Day()

	var badgeTiers map[string]int
	if s.store != nil {
		startDate := fmt.Sprintf("%s-01", monthPrefix)
		endDate := fmt.Sprintf("%s-%02d", monthPrefix, daysInMonth)
		doc, err := s.syncEarnedBadgesForRangePG(ctx, studentID, tz, startDate, endDate)
		if err != nil {
			return nil, err
		}
		badgeTiers = doc.Badges
	} else {
		s.mu.Lock()
		if stored := s.badges[studentID]; len(stored) > 0 {
			badgeTiers = make(map[string]int, len(stored))
			for k, v := range stored {
				badgeTiers[k] = v
			}
		}
		s.mu.Unlock()
	}

	start, err := s.firstBadgeDay(ctx, studentID, tz)
	if err != nil {
		return nil, err
	}
	cards := make([]DailyBadgeCard, daysInMonth)
	for d := 1; d <= daysInMonth; d++ {
		dt := time.Date(monthStart.Year(), monthStart.Month(), d, 0, 0, 0, 0, time.UTC)
		cards[d-1] = buildBadgeCard(dt, today, start, badgeTiers[dt.Format("2006-01-02")], locale)
	}
	return cards, nil
}

// RecoverMissedBadge deducts 20 AC and persists the recovered Bronze tier in
// the same database transaction (idempotent per student+date). Only missed days
// within the current or previous calendar month strictly before local today are
// eligible; already-earned days are rejected without debiting the wallet.
func (s *Service) RecoverMissedBadge(ctx context.Context, studentID, tz, dateStr, locale string) (DailyBadgeCard, error) {
	parsed, err := parseStrictDate(dateStr)
	if err != nil {
		return DailyBadgeCard{}, err
	}
	today, _, err := s.localToday(tz)
	if err != nil {
		return DailyBadgeCard{}, err
	}
	start, err := s.firstBadgeDay(ctx, studentID, tz)
	if err != nil {
		return DailyBadgeCard{}, err
	}
	if err := checkRecoverableDate(parsed, today, start); err != nil {
		return DailyBadgeCard{}, err
	}

	if s.store != nil {
		doc, err := s.syncEarnedBadgesForRangePG(ctx, studentID, tz, dateStr, dateStr)
		if err != nil {
			return DailyBadgeCard{}, err
		}
		if normalizeTier(doc.Badges[dateStr]) > 0 && !doc.Recovered[dateStr] {
			return DailyBadgeCard{}, ErrBadgeAlreadyEarned
		}

		var finalTier int
		if err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			needCharge := false
			if err := s.store.SaveMergedTx(ctx, tx, studentID, customizationProgressModule, func(current []byte) (any, error) {
				var d customizationProgressDoc
				if len(current) > 0 {
					if err := json.Unmarshal(current, &d); err != nil {
						return nil, err
					}
				}
				if d.Badges == nil {
					d.Badges = make(map[string]int)
				}
				if d.Recovered[dateStr] && normalizeTier(d.Badges[dateStr]) >= BadgeTierBronze {
					finalTier = normalizeTier(d.Badges[dateStr])
					return d, nil
				}
				if normalizeTier(d.Badges[dateStr]) > 0 {
					return nil, ErrBadgeAlreadyEarned
				}
				if d.Recovered == nil {
					d.Recovered = make(map[string]bool)
				}
				needCharge = true
				d.Badges[dateStr] = BadgeTierBronze
				d.Recovered[dateStr] = true
				finalTier = BadgeTierBronze
				return d, nil
			}); err != nil {
				return err
			}
			if needCharge && s.ledger != nil {
				if _, err := economy.ApplyBatchInTx(ctx, tx, s.ledger, []economy.MutationRequest{
					{
						StudentID:      studentID,
						Currency:       economy.CurrencyAC,
						Delta:          -MissedBadgeRecoverCostAC,
						SourceType:     "BADGE_RECOVERY",
						SourceID:       dateStr,
						IdempotencyKey: fmt.Sprintf("badge_recover:%s:%s", studentID, dateStr),
					},
				}); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return DailyBadgeCard{}, err
		}
		return buildBadgeCard(parsed, today, start, finalTier, locale), nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if s.badges[studentID] == nil {
		s.badges[studentID] = make(map[string]int)
	}
	if s.recovered[studentID] == nil {
		s.recovered[studentID] = make(map[string]bool)
	}
	if s.recovered[studentID][dateStr] && normalizeTier(s.badges[studentID][dateStr]) >= BadgeTierBronze {
		return buildBadgeCard(parsed, today, start, s.badges[studentID][dateStr], locale), nil
	}
	if normalizeTier(s.badges[studentID][dateStr]) > 0 {
		return DailyBadgeCard{}, ErrBadgeAlreadyEarned
	}
	if s.ledger != nil {
		if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyAC,
			Delta:          -MissedBadgeRecoverCostAC,
			SourceType:     "BADGE_RECOVERY",
			SourceID:       dateStr,
			IdempotencyKey: fmt.Sprintf("badge_recover:%s:%s", studentID, dateStr),
		}); err != nil {
			return DailyBadgeCard{}, err
		}
	}
	s.badges[studentID][dateStr] = BadgeTierBronze
	s.recovered[studentID][dateStr] = true
	return buildBadgeCard(parsed, today, start, BadgeTierBronze, locale), nil
}
