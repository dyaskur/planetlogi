package streak

import (
	"context"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	DailyStreakMilestone = 5
	MaxCryoShields       = 3
	StartingCryoShields  = 1
)

type DayStatus string

const (
	DayCompleted DayStatus = "COMPLETED"
	DayFrozen    DayStatus = "FROZEN"
	DayMissed    DayStatus = "MISSED"
)

type Status struct {
	CurrentStreak        int    `json:"currentStreak"`
	LongestStreak        int    `json:"longestStreak"`
	CryoShields          int    `json:"cryoShields"`
	MaxCryoShields       int    `json:"maxCryoShields"`
	NovaPetStage         int    `json:"novaPetStage"`
	TodayCorrectCount    int    `json:"todayCorrectCount"`
	DailyMilestoneTarget int    `json:"dailyMilestoneTarget"`
	LastCompletedDate    string `json:"lastCompletedDate,omitempty"`
	ReminderEnabled      bool   `json:"reminderEnabled"`
	ReminderTimeLocal    string `json:"reminderTimeLocal,omitempty"`
	// TodayLocalDate is the local date that TodayCorrectCount belongs to.
	// It is internal only and never serialized to API responses.
	TodayLocalDate string `json:"-"`
}

type CalendarEntry struct {
	Date   string    `json:"date"`
	Status DayStatus `json:"status"`
}

type record struct {
	status    Status
	calendar  map[string]DayStatus
	todayDate string
	exists    bool
}

type Service struct {
	mu        sync.Mutex // guards records only; never held during database calls
	subjectMu sync.Mutex
	records   map[string]*record
	pool      *pgxpool.Pool
	subjectID string
	nowClock  func() time.Time
}

func NewService() *Service {
	return &Service{
		records:  make(map[string]*record),
		nowClock: time.Now,
	}
}

func NewServiceWithPG(pool *pgxpool.Pool) *Service {
	return &Service{
		records:  make(map[string]*record),
		pool:     pool,
		nowClock: time.Now,
	}
}

func (s *Service) isPG(studentID string) bool {
	return s.pool != nil && isUUID(studentID)
}

func defaultStatus() Status {
	return Status{
		CurrentStreak:        0,
		LongestStreak:        0,
		CryoShields:          StartingCryoShields,
		MaxCryoShields:       MaxCryoShields,
		NovaPetStage:         NovaPetStageForStreak(0),
		DailyMilestoneTarget: DailyStreakMilestone,
		ReminderTimeLocal:    "19:00",
	}
}

// getOrCreateMemoryLocked requires s.mu and only serves in-memory students.
func (s *Service) getOrCreateMemoryLocked(studentID string) *record {
	r, ok := s.records[studentID]
	if !ok || r == nil {
		r = &record{
			status:   defaultStatus(),
			calendar: map[string]DayStatus{},
			exists:   true,
		}
		s.records[studentID] = r
	}
	return r
}

// peekMemoryLocked requires s.mu and returns a default status without storing
// a new record when the student has not been recorded yet.
func (s *Service) peekMemoryLocked(studentID string) *record {
	if r, ok := s.records[studentID]; ok && r != nil {
		return r
	}
	return &record{
		status:   defaultStatus(),
		calendar: map[string]DayStatus{},
	}
}

func NovaPetStageForStreak(streak int) int {
	switch {
	case streak >= 30:
		return 5
	case streak >= 14:
		return 4
	case streak >= 7:
		return 3
	case streak >= 3:
		return 2
	default:
		return 1
	}
}

func (s *Service) GetStatus(studentID, tz string) (Status, error) {
	var out Status
	if s.isPG(studentID) {
		r, err := s.loadRecordPG(context.Background(), s.pool, studentID)
		if err != nil {
			return Status{}, err
		}
		out = r.status
	} else {
		s.mu.Lock()
		out = s.peekMemoryLocked(studentID).status
		s.mu.Unlock()
	}
	out.MaxCryoShields = MaxCryoShields
	out.DailyMilestoneTarget = DailyStreakMilestone
	_ = tz
	return out, nil
}

func (s *Service) GetCalendar(studentID, monthPrefix string) ([]CalendarEntry, error) {
	var cal map[string]DayStatus
	if s.isPG(studentID) {
		r, err := s.loadRecordPG(context.Background(), s.pool, studentID)
		if err != nil {
			return nil, err
		}
		cal = r.calendar
	} else {
		s.mu.Lock()
		records := s.peekMemoryLocked(studentID).calendar
		cal = make(map[string]DayStatus, len(records))
		for dt, st := range records {
			cal[dt] = st
		}
		s.mu.Unlock()
	}
	return calendarEntries(cal, monthPrefix), nil
}

func calendarEntries(cal map[string]DayStatus, monthPrefix string) []CalendarEntry {
	entries := make([]CalendarEntry, 0, len(cal))
	for dt, st := range cal {
		if monthPrefix == "" || (len(dt) >= len(monthPrefix) && dt[:len(monthPrefix)] == monthPrefix) {
			entries = append(entries, CalendarEntry{Date: dt, Status: st})
		}
	}
	sort.Slice(entries, func(i, j int) bool {
		return entries[i].Date < entries[j].Date
	})
	return entries
}

// PeekStatus returns the stored status without creating default in-memory
// records or mutating PostgreSQL. The bool reports whether a record exists.
// PG callers must use their own read-only SQL projections.
func (s *Service) PeekStatus(studentID, tz string) (Status, bool) {
	out := Status{
		MaxCryoShields:       MaxCryoShields,
		DailyMilestoneTarget: DailyStreakMilestone,
	}
	_ = tz
	if s.isPG(studentID) {
		return out, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.records[studentID]
	if !ok || r == nil {
		return out, false
	}
	out = r.status
	out.MaxCryoShields = MaxCryoShields
	out.DailyMilestoneTarget = DailyStreakMilestone
	out.TodayLocalDate = r.todayDate
	return out, true
}

// PeekCalendar returns recorded calendar entries without creating default
// in-memory records or mutating PostgreSQL. PG callers must use read-only SQL.
func (s *Service) PeekCalendar(studentID string) []CalendarEntry {
	if s.isPG(studentID) {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.records[studentID]
	if !ok || r == nil || len(r.calendar) == 0 {
		return nil
	}
	return calendarEntries(r.calendar, "")
}

// RecordDailyOrbitProgress updates today's correct count and advances the Orbit Streak
// once the student reaches 5 correct answers on localDate.
func (s *Service) RecordDailyOrbitProgress(studentID, tz string, now time.Time, correctCount int) (Status, error) {
	return s.mutateRecord(context.Background(), studentID, func(r *record) ([]string, error) {
		return applyDailyProgress(r, tz, now, correctCount), nil
	})
}

// RecordDailyOrbitProgressTx writes the streak inside the caller's transaction.
func (s *Service) RecordDailyOrbitProgressTx(ctx context.Context, tx pgx.Tx, studentID, tz string, now time.Time, correctCount int) (Status, error) {
	if tx == nil || !s.isPG(studentID) {
		return s.RecordDailyOrbitProgress(studentID, tz, now, correctCount)
	}
	r, err := s.lockRecordPG(ctx, tx, studentID)
	if err != nil {
		return Status{}, err
	}
	changedDates := applyDailyProgress(r, tz, now, correctCount)
	if err := s.writeRecordPG(ctx, tx, studentID, r, changedDates); err != nil {
		return Status{}, err
	}
	return r.status, nil
}

// applyDailyProgress returns the calendar dates it wrote. Missed days are settled
// first, so a completion never extends a streak across a day the worker skipped.
func applyDailyProgress(r *record, tz string, now time.Time, correctCount int) []string {
	localDate, yesterday := reconcileDates(tz, now)
	changedDates := settleMissedDays(r, yesterday)
	r.todayDate = localDate
	r.status.TodayCorrectCount = correctCount

	if correctCount >= DailyStreakMilestone && r.status.LastCompletedDate != localDate {
		r.status.CurrentStreak++
		if r.status.CurrentStreak > r.status.LongestStreak {
			r.status.LongestStreak = r.status.CurrentStreak
		}
		r.status.NovaPetStage = NovaPetStageForStreak(r.status.CurrentStreak)
		r.status.LastCompletedDate = localDate
		r.calendar[localDate] = DayCompleted
		changedDates = append(changedDates, localDate)
	}
	return changedDates
}

// mutateRecord never holds s.mu across a database call, so a transaction can
// never wait for the mutex while it holds a pool connection.
func (s *Service) mutateRecord(ctx context.Context, studentID string, fn func(*record) ([]string, error)) (Status, error) {
	if s.isPG(studentID) {
		return s.updateRecordPG(ctx, studentID, fn)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.getOrCreateMemoryLocked(studentID)
	if _, err := fn(r); err != nil {
		return Status{}, err
	}
	return r.status, nil
}

// ReconcileMidnight settles the missed days up to yesterday (D-1) in the
// student's timezone. It is safe to run at any hour and any number of times.
func (s *Service) ReconcileMidnight(studentID, tz string, now time.Time) Status {
	st, _ := s.reconcileMidnightErr(context.Background(), studentID, tz, now)
	return st
}

func (s *Service) reconcileMidnightErr(ctx context.Context, studentID, tz string, now time.Time) (Status, error) {
	localToday, yesterday := reconcileDates(tz, now)
	settle := func(r *record) ([]string, error) {
		applyTodayReset(r, localToday)
		return settleMissedDays(r, yesterday), nil
	}
	if s.isPG(studentID) {
		// Most hourly runs have nothing to settle, so look before locking the row.
		r, err := s.loadRecordPG(ctx, s.pool, studentID)
		if err != nil {
			return Status{}, err
		}
		if !r.exists {
			return r.status, nil
		}
		// Also clears a partial yesterday when there is no streak to settle, so
		// it never shows as today's progress.
		resetToday := applyTodayReset(r, localToday)
		if len(settleMissedDays(r, yesterday)) > 0 {
			return s.updateRecordPG(ctx, studentID, settle)
		}
		if resetToday {
			if err := s.resetTodayPG(ctx, s.pool, studentID, localToday); err != nil {
				return Status{}, err
			}
		}
		return r.status, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.records[studentID]
	if !ok || r == nil {
		return defaultStatus(), nil
	}
	if _, err := settle(r); err != nil {
		return Status{}, err
	}
	return r.status, nil
}

func reconcileDates(tz string, now time.Time) (string, string) {
	localToday := timewindow.LocalDateString(now, tz)
	return localToday, addDays(localToday, -1)
}

const dateLayout = "2006-01-02"

// addDays works on the calendar date alone, so daylight saving cannot shift it.
func addDays(date string, days int) string {
	d, err := time.Parse(dateLayout, date)
	if err != nil {
		return ""
	}
	return d.AddDate(0, 0, days).Format(dateLayout)
}

func applyTodayReset(r *record, localToday string) bool {
	if r.todayDate == localToday {
		return false
	}
	// A genuinely fresh zero row (no dated counter yet) stays untouched,
	// so the hourly job never writes to never-active students.
	if r.todayDate == "" && r.status.TodayCorrectCount == 0 {
		return false
	}
	r.status.TodayCorrectCount = 0
	r.todayDate = localToday
	return true
}

// lastSettledDate is the newest day that already has an outcome, or "" when the
// student has no history yet.
func lastSettledDate(r *record) string {
	last := r.status.LastCompletedDate
	for date := range r.calendar {
		if date > last {
			last = date
		}
	}
	return last
}

// settleMissedDays gives every day after the last settled one, up to yesterday,
// its outcome and returns the dates it wrote. A running streak spends one Cryo
// Shield per missed day, or resets. Without a running streak only yesterday is
// marked and nothing is spent. Once today is completed there is nothing left to
// settle, so a streak that started today is never charged for earlier days.
func settleMissedDays(r *record, yesterday string) []string {
	last := lastSettledDate(r)
	if last == "" || last >= yesterday {
		return nil // no history to break, or already settled
	}
	first := yesterday
	if r.status.CurrentStreak > 0 {
		first = addDays(last, 1)
	}

	var changed []string
	for date := first; date != "" && date <= yesterday; date = addDays(date, 1) {
		switch {
		case r.status.CurrentStreak <= 0:
			r.calendar[date] = DayMissed
		case r.status.CryoShields > 0:
			r.status.CryoShields--
			r.calendar[date] = DayFrozen
		default:
			r.status.CurrentStreak = 0
			r.status.NovaPetStage = NovaPetStageForStreak(0)
			r.calendar[date] = DayMissed
		}
		changed = append(changed, date)
	}
	return changed
}

// GrantCryoShield adds shields up to the strict cap of 3.
func (s *Service) GrantCryoShield(studentID string, count int) (Status, error) {
	return s.mutateRecord(context.Background(), studentID, func(r *record) ([]string, error) {
		r.status.CryoShields += count
		if r.status.CryoShields > MaxCryoShields {
			r.status.CryoShields = MaxCryoShields
		}
		if r.status.CryoShields < 0 {
			r.status.CryoShields = 0
		}
		return nil, nil
	})
}

func (s *Service) SetReminder(studentID string, enabled bool, timeLocal string) (Status, error) {
	return s.mutateRecord(context.Background(), studentID, func(r *record) ([]string, error) {
		r.status.ReminderEnabled = enabled
		if timeLocal != "" {
			r.status.ReminderTimeLocal = timeLocal
		}
		return nil, nil
	})
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthHeaders struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
}

func (h *Handler) resolveStudent(ctx context.Context, in AuthHeaders) (string, string, error) {
	tok := in.CookieAccess
	if tok == "" && len(in.Authorization) > 7 {
		tok = in.Authorization[7:]
	}
	if h.authSvc != nil {
		if tok != "" {
			p, err := h.authSvc.ResolvePrincipal(ctx, tok)
			if err != nil {
				return "", "", auth.ErrInvalidCredentials
			}
			return p.ID, p.Timezone, nil
		}
		return "", "", auth.ErrInvalidCredentials
	}
	return "demo-pilot1", "Asia/Jakarta", nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "streak-status",
		Method:      http.MethodGet,
		Path:        "/api/v1/streak/status",
		Summary:     "Get student's Orbit Streak, Nova Pet stage, and Cryo Shields",
		Tags:        []string{"Streak"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *AuthHeaders) (*struct{ Body Status }, error) {
		studentID, tz, err := h.resolveStudent(ctx, *in)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		status, err := h.svc.GetStatus(studentID, tz)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("streak unavailable")
		}
		return &struct{ Body Status }{Body: status}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "streak-calendar",
		Method:      http.MethodGet,
		Path:        "/api/v1/streak/calendar",
		Summary:     "Get monthly Orbit Streak calendar days",
		Tags:        []string{"Streak"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *struct {
		AuthHeaders
		Month string `query:"month" doc:"YYYY-MM filter"`
	}) (*struct {
		Body struct {
			Days []CalendarEntry `json:"days"`
		}
	}, error) {
		studentID, _, err := h.resolveStudent(ctx, in.AuthHeaders)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		out := &struct {
			Body struct {
				Days []CalendarEntry `json:"days"`
			}
		}{}
		out.Body.Days, err = h.svc.GetCalendar(studentID, in.Month)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("streak calendar unavailable")
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "streak-reminder",
		Method:      http.MethodPost,
		Path:        "/api/v1/streak/reminder",
		Summary:     "Update Orbit Streak daily push reminder preference",
		Tags:        []string{"Streak"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		AuthHeaders
		Body struct {
			Enabled   bool   `json:"enabled"`
			TimeLocal string `json:"timeLocal,omitempty"`
		}
	}) (*struct{ Body Status }, error) {
		studentID, _, err := h.resolveStudent(ctx, in.AuthHeaders)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		status, err := h.svc.SetReminder(studentID, in.Body.Enabled, in.Body.TimeLocal)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("streak reminder unavailable")
		}
		return &struct{ Body Status }{Body: status}, nil
	})
}
