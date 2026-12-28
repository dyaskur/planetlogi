package training

import (
	"context"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	ReviewIntervalMinDays                  = 1
	ReviewIntervalMaxDays                  = 14
	SpacedReviewSessionSuccessThresholdPct = 60
)

var spacedReviewIntervalDays = [...]int{1, 3, 7, 14}

// ReviewSchedule is the server-authoritative spaced-review state for one student skill.
type ReviewSchedule struct {
	StudentID          string
	SkillCode          string
	NextReviewDate     string
	IntervalDays       int
	SuccessStreak      int
	LastReviewedDate   string
	LastOutcomeCorrect bool
}

// OpenMistakeReference is an optional reference to an open mistake that should be
// merged into the due skill instead of copying question payloads into the queue.
type OpenMistakeReference struct {
	ID            string `json:"id"`
	WrongCount    int    `json:"wrongCount,omitempty"`
	LastAttemptAt string `json:"lastAttemptAt,omitempty"`
}

// MistakeReferenceSource allows future Mistake Bank storage (#99) to supply open
// mistake references grouped by skill without coupling the review queue to its schema.
type MistakeReferenceSource interface {
	OpenMistakeReferencesBySkill(ctx context.Context, studentID string) (map[string][]OpenMistakeReference, error)
}

// DueReviewSkill is one skill in the student's due-today review queue.
type DueReviewSkill struct {
	SkillCode       string                 `json:"skillCode"`
	SkillName       string                 `json:"skillName"`
	Grade           int                    `json:"grade"`
	TopicCode       string                 `json:"topicCode"`
	TopicName       string                 `json:"topicName"`
	NextReviewDate  string                 `json:"nextReviewDate"`
	IntervalDays    int                    `json:"intervalDays"`
	SuccessStreak   int                    `json:"successStreak"`
	OverdueDays     int                    `json:"overdueDays"`
	LessonCode      string                 `json:"lessonCode,omitempty"`
	OpenMistakeRefs []OpenMistakeReference `json:"openMistakeRefs"`
}

// ReviewQueueView is the response body for GET /api/v1/training/review-queue.
type ReviewQueueView struct {
	LocalDate string           `json:"localDate"`
	Timezone  string           `json:"timezone"`
	DueCount  int              `json:"dueCount"`
	Skills    []DueReviewSkill `json:"skills"`
}

// SpacedReviewIntervals returns a copy of the success interval sequence (days).
func SpacedReviewIntervals() []int {
	out := make([]int, len(spacedReviewIntervalDays))
	copy(out, spacedReviewIntervalDays[:])
	return out
}

func nextReviewState(isCorrect bool, previousSuccessStreak int) (nextStreak, intervalDays int) {
	if !isCorrect {
		return 0, ReviewIntervalMinDays
	}
	nextStreak = previousSuccessStreak + 1
	if nextStreak < 1 {
		nextStreak = 1
	}
	if nextStreak > len(spacedReviewIntervalDays) {
		nextStreak = len(spacedReviewIntervalDays)
	}
	return nextStreak, spacedReviewIntervalDays[nextStreak-1]
}

func addLocalCalendarDays(localDate string, days int) (string, error) {
	d, err := time.Parse("2006-01-02", localDate)
	if err != nil {
		return "", err
	}
	return d.AddDate(0, 0, days).Format("2006-01-02"), nil
}

// ComputeNextReviewForLocalDate advances the spaced-review schedule for an outcome
// on the student's local calendar date (YYYY-MM-DD).
func ComputeNextReviewForLocalDate(localDate string, isCorrect bool, previousSuccessStreak int) (nextReviewDate string, nextSuccessStreak, intervalDays int, err error) {
	nextSuccessStreak, intervalDays = nextReviewState(isCorrect, previousSuccessStreak)
	nextReviewDate, err = addLocalCalendarDays(localDate, intervalDays)
	return nextReviewDate, nextSuccessStreak, intervalDays, err
}

// ComputeNextReview advances the spaced-review schedule using the student's
// configured server-side timezone, never a client clock.
func ComputeNextReview(now time.Time, tz string, isCorrect bool, previousSuccessStreak int) (nextReviewDate string, nextSuccessStreak, intervalDays int) {
	localDate := timewindow.LocalDateString(now, tz)
	nextReviewDate, nextSuccessStreak, intervalDays, err := ComputeNextReviewForLocalDate(localDate, isCorrect, previousSuccessStreak)
	if err != nil {
		return localDate, nextSuccessStreak, intervalDays
	}
	return nextReviewDate, nextSuccessStreak, intervalDays
}

// IsReviewDue is the reusable calendar-date due check for Daily Orbit (#61) and
// other student learning loops. ISO YYYY-MM-DD dates compare chronologically.
func IsReviewDue(nextReviewDate, localDate string) bool {
	if nextReviewDate == "" || localDate == "" {
		return false
	}
	return nextReviewDate <= localDate
}

// ReviewOverdueDays returns how many local calendar days past due the review is.
func ReviewOverdueDays(nextReviewDate, localDate string) int {
	next, errNext := time.Parse("2006-01-02", nextReviewDate)
	local, errLocal := time.Parse("2006-01-02", localDate)
	if errNext != nil || errLocal != nil || !IsReviewDue(nextReviewDate, localDate) {
		return 0
	}
	days := int(local.Sub(next).Hours() / 24)
	if days < 0 {
		return 0
	}
	return days
}

// DueReviewSchedules filters schedules due on localDate and orders them oldest due
// date first with a stable skillCode ascending tie-breaker.
func DueReviewSchedules(schedules []ReviewSchedule, localDate string) []ReviewSchedule {
	out := make([]ReviewSchedule, 0, len(schedules))
	for _, sch := range schedules {
		if sch.SkillCode == "" || !IsReviewDue(sch.NextReviewDate, localDate) {
			continue
		}
		out = append(out, sch)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].NextReviewDate != out[j].NextReviewDate {
			return out[i].NextReviewDate < out[j].NextReviewDate
		}
		if out[i].SkillCode != out[j].SkillCode {
			return out[i].SkillCode < out[j].SkillCode
		}
		return out[i].StudentID < out[j].StudentID
	})
	return out
}

func practiceSessionReviewSuccess(correct, total int) bool {
	if total <= 0 {
		return false
	}
	return correct*100 >= total*SpacedReviewSessionSuccessThresholdPct
}

func (s *Service) resolveStudentTimezoneMemoryLocked(ctx context.Context, studentID, fallbackTZ string) string {
	if tz := strings.TrimSpace(fallbackTZ); isValidIANATZ(tz) {
		return tz
	}
	if s.studentTZLookup != nil {
		if tz := strings.TrimSpace(s.studentTZLookup(ctx, studentID)); isValidIANATZ(tz) {
			return tz
		}
	}
	if tz := strings.TrimSpace(s.studentTimezones[studentID]); isValidIANATZ(tz) {
		return tz
	}
	return "Asia/Jakarta"
}

// SetMistakeReferenceSource installs an optional open-mistake provider for the queue.
func (s *Service) SetMistakeReferenceSource(src MistakeReferenceSource) {
	s.mu.Lock()
	s.mistakeRefs = src
	s.mu.Unlock()
}

// ApplySpacedReviewOutcome updates one skill review schedule idempotently per
// applicationID (session ID or attempt ID).
func (s *Service) ApplySpacedReviewOutcome(ctx context.Context, studentID, applicationID, skillCode, tz string, isCorrect bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	studentID = strings.TrimSpace(studentID)
	skillCode = strings.TrimSpace(skillCode)
	if studentID == "" || skillCode == "" {
		return nil
	}
	applicationID = strings.TrimSpace(applicationID)
	if s.pool != nil && isUUID(studentID) {
		return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			return s.applySpacedReviewOutcomeTx(ctx, tx, studentID, applicationID, skillCode, tz, isCorrect)
		})
	}
	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return err
	}
	defer s.mu.Unlock()
	return s.applySpacedReviewOutcomeMemoryLocked(studentID, applicationID, skillCode, resolvedTZ, isCorrect)
}

func (s *Service) applySpacedReviewOutcomeMemoryLocked(studentID, applicationID, skillCode, resolvedTZ string, isCorrect bool) error {
	if applicationID != "" {
		if s.reviewReceipts == nil {
			s.reviewReceipts = make(map[[2]string]struct{})
		}
		key := [2]string{studentID, applicationID}
		if _, seen := s.reviewReceipts[key]; seen {
			return nil
		}
		s.reviewReceipts[key] = struct{}{}
	}
	if s.reviewSchedules == nil {
		s.reviewSchedules = make(map[string]map[string]*ReviewSchedule)
	}
	studentSchedules := s.reviewSchedules[studentID]
	if studentSchedules == nil {
		studentSchedules = make(map[string]*ReviewSchedule)
		s.reviewSchedules[studentID] = studentSchedules
	}
	prevStreak := 0
	if prev := studentSchedules[skillCode]; prev != nil {
		prevStreak = prev.SuccessStreak
	}
	localDate := timewindow.LocalDateString(s.nowTime(), resolvedTZ)
	nextDate, nextStreak, intervalDays, err := ComputeNextReviewForLocalDate(localDate, isCorrect, prevStreak)
	if err != nil {
		return err
	}
	studentSchedules[skillCode] = &ReviewSchedule{
		StudentID:          studentID,
		SkillCode:          skillCode,
		NextReviewDate:     nextDate,
		IntervalDays:       intervalDays,
		SuccessStreak:      nextStreak,
		LastReviewedDate:   localDate,
		LastOutcomeCorrect: isCorrect,
	}
	return nil
}

func (s *Service) applySpacedReviewOutcomeTx(ctx context.Context, tx pgx.Tx, studentID, applicationID, skillCode, tz string, isCorrect bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if tx == nil {
		return nil
	}
	resolvedTZ, err := s.resolveStudentTimezonePG(ctx, tx, studentID, tz)
	if err != nil {
		return err
	}
	localDate := timewindow.LocalDateString(s.nowTime(), resolvedTZ)

	if _, err := tx.Exec(ctx, `SAVEPOINT sp_review_schedule`); err != nil {
		return err
	}
	release := func() error {
		_, err := tx.Exec(ctx, `RELEASE SAVEPOINT sp_review_schedule`)
		return err
	}
	fail := func(err error) error {
		_, _ = tx.Exec(ctx, `ROLLBACK TO SAVEPOINT sp_review_schedule`)
		if isUndefinedTableErr(err) && ctx.Err() == nil {
			_ = release()
			slog.WarnContext(ctx, "training spaced review tables unavailable; skipping schedule update", "err", err)
			return nil
		}
		return err
	}

	if applicationID != "" {
		tag, err := tx.Exec(ctx, `
			INSERT INTO training_review_receipts (student_id, application_id, skill_code)
			VALUES ($1::uuid, $2, $3)
			ON CONFLICT (student_id, application_id) DO NOTHING
		`, studentID, applicationID, skillCode)
		if err != nil {
			return fail(err)
		}
		if tag.RowsAffected() == 0 {
			return release()
		}
	}

	initialDate, initialStreak, initialInterval, err := ComputeNextReviewForLocalDate(localDate, isCorrect, 0)
	if err != nil {
		return fail(err)
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO training_review_schedules (
			student_id, skill_code, next_review_date, interval_days,
			success_streak, last_reviewed_date, last_outcome_correct, updated_at
		) VALUES ($1::uuid, $2, $3::date, $4, $5, $6::date, $7, NOW())
		ON CONFLICT (student_id, skill_code) DO NOTHING
	`, studentID, skillCode, initialDate, initialInterval, initialStreak, localDate, isCorrect)
	if err != nil {
		return fail(err)
	}
	if tag.RowsAffected() == 1 {
		return release()
	}

	var prevStreak int
	if err := tx.QueryRow(ctx, `
		SELECT success_streak
		FROM training_review_schedules
		WHERE student_id = $1::uuid AND skill_code = $2
		FOR UPDATE
	`, studentID, skillCode).Scan(&prevStreak); err != nil {
		return fail(err)
	}
	nextDate, nextStreak, intervalDays, err := ComputeNextReviewForLocalDate(localDate, isCorrect, prevStreak)
	if err != nil {
		return fail(err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE training_review_schedules SET
			next_review_date = $3::date,
			interval_days = $4,
			success_streak = $5,
			last_reviewed_date = $6::date,
			last_outcome_correct = $7,
			updated_at = NOW()
		WHERE student_id = $1::uuid AND skill_code = $2
	`, studentID, skillCode, nextDate, intervalDays, nextStreak, localDate, isCorrect); err != nil {
		return fail(err)
	}
	return release()
}

func (s *Service) loadReviewSchedulesPG(ctx context.Context, studentID string) ([]ReviewSchedule, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT student_id::text, skill_code, next_review_date::text, interval_days,
		       success_streak, COALESCE(last_reviewed_date::text, ''),
		       COALESCE(last_outcome_correct, false)
		FROM training_review_schedules
		WHERE student_id = $1::uuid
		ORDER BY next_review_date ASC, skill_code ASC
	`, studentID)
	if err != nil {
		if isUndefinedTableErr(err) && ctx.Err() == nil {
			slog.WarnContext(ctx, "training_review_schedules table unavailable; returning empty review queue", "err", err)
			return []ReviewSchedule{}, nil
		}
		return nil, err
	}
	defer rows.Close()
	out := make([]ReviewSchedule, 0)
	for rows.Next() {
		var sch ReviewSchedule
		if err := rows.Scan(&sch.StudentID, &sch.SkillCode, &sch.NextReviewDate, &sch.IntervalDays, &sch.SuccessStreak, &sch.LastReviewedDate, &sch.LastOutcomeCorrect); err != nil {
			if isUndefinedTableErr(err) && ctx.Err() == nil {
				slog.WarnContext(ctx, "training_review_schedules table unavailable; returning empty review queue", "err", err)
				return []ReviewSchedule{}, nil
			}
			return nil, err
		}
		out = append(out, sch)
	}
	if err := rows.Err(); err != nil {
		if isUndefinedTableErr(err) && ctx.Err() == nil {
			slog.WarnContext(ctx, "training_review_schedules table unavailable; returning empty review queue", "err", err)
			return []ReviewSchedule{}, nil
		}
		return nil, err
	}
	return out, nil
}

func (s *Service) loadReviewSchedulesMemory(studentID string) []ReviewSchedule {
	s.mu.Lock()
	defer s.mu.Unlock()
	bySkill := s.reviewSchedules[studentID]
	out := make([]ReviewSchedule, 0, len(bySkill))
	for _, sch := range bySkill {
		if sch != nil {
			out = append(out, *sch)
		}
	}
	return out
}

func mergeOpenMistakeRefs(refs []OpenMistakeReference) []OpenMistakeReference {
	if len(refs) == 0 {
		return []OpenMistakeReference{}
	}
	byID := make(map[string]int, len(refs))
	out := make([]OpenMistakeReference, 0, len(refs))
	for _, ref := range refs {
		id := strings.TrimSpace(ref.ID)
		if id == "" {
			continue
		}
		ref.ID = id
		if idx, ok := byID[id]; ok {
			if ref.WrongCount > out[idx].WrongCount {
				out[idx].WrongCount = ref.WrongCount
			}
			if ref.LastAttemptAt > out[idx].LastAttemptAt {
				out[idx].LastAttemptAt = ref.LastAttemptAt
			}
			continue
		}
		byID[id] = len(out)
		out = append(out, ref)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

// GetReviewQueue returns due skills for the authenticated student without mutating
// any review dates.
func (s *Service) GetReviewQueue(ctx context.Context, studentID, tz, locale string) (ReviewQueueView, error) {
	if err := ctx.Err(); err != nil {
		return ReviewQueueView{}, err
	}
	studentID = strings.TrimSpace(studentID)
	if studentID == "" {
		return ReviewQueueView{
			LocalDate: timewindow.LocalDateString(s.nowTime(), tz),
			Timezone:  timewindow.LoadLocationSafe(tz).String(),
			DueCount:  0,
			Skills:    []DueReviewSkill{},
		}, nil
	}

	var schedules []ReviewSchedule
	var resolvedTZ string
	var err error
	if s.pool != nil && isUUID(studentID) {
		resolvedTZ, err = s.resolveStudentTimezonePG(ctx, s.pool, studentID, tz)
		if err != nil {
			return ReviewQueueView{}, err
		}
		schedules, err = s.loadReviewSchedulesPG(ctx, studentID)
		if err != nil {
			return ReviewQueueView{}, err
		}
	} else {
		resolvedTZ = s.resolveStudentTimezoneMemory(ctx, studentID, tz)
		schedules = s.loadReviewSchedulesMemory(studentID)
	}
	if err := ctx.Err(); err != nil {
		return ReviewQueueView{}, err
	}

	localDate := timewindow.LocalDateString(s.nowTime(), resolvedTZ)
	due := DueReviewSchedules(schedules, localDate)

	s.mu.Lock()
	source := s.mistakeRefs
	s.mu.Unlock()
	refsBySkill := map[string][]OpenMistakeReference(nil)
	if source != nil {
		refs, err := source.OpenMistakeReferencesBySkill(ctx, studentID)
		if err != nil {
			if ctx.Err() != nil {
				return ReviewQueueView{}, ctx.Err()
			}
			slog.WarnContext(ctx, "training review queue mistake references unavailable", "err", err)
		} else {
			refsBySkill = refs
		}
	}

	catalog := make(map[string]skillCatalogEntry, len(s.catalog))
	for _, entry := range s.catalog {
		catalog[entry.code] = entry
	}
	skills := make([]DueReviewSkill, 0, len(due))
	for _, sch := range due {
		entry, ok := catalog[sch.SkillCode]
		skillName := sch.SkillCode
		grade := 0
		topicCode := ""
		topicName := ""
		if ok {
			skillName = entry.name.For(locale)
			grade = entry.grade
			topicCode = entry.topicCode
			topicName = entry.topicName.For(locale)
		}
		item := DueReviewSkill{
			SkillCode:       sch.SkillCode,
			SkillName:       skillName,
			Grade:           grade,
			TopicCode:       topicCode,
			TopicName:       topicName,
			NextReviewDate:  sch.NextReviewDate,
			IntervalDays:    sch.IntervalDays,
			SuccessStreak:   sch.SuccessStreak,
			OverdueDays:     ReviewOverdueDays(sch.NextReviewDate, localDate),
			OpenMistakeRefs: mergeOpenMistakeRefs(refsBySkill[sch.SkillCode]),
		}
		if lc := academy.LessonCodeForSkill(sch.SkillCode); lc != "" {
			item.LessonCode = lc
		}
		skills = append(skills, item)
	}

	return ReviewQueueView{
		LocalDate: localDate,
		Timezone:  resolvedTZ,
		DueCount:  len(skills),
		Skills:    skills,
	}, nil
}
