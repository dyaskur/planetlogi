package reports

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/school"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/training"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

var (
	ErrForbidden     = errors.New("not authorized to access this report")
	ErrNoLinkedChild = errors.New("no linked child found for this parent")
)

type WeeklyDayEntry struct {
	Date           string `json:"date"`
	Status         string `json:"status"` // COMPLETED | FROZEN | MISSED | UNRECORDED
	OrbitCompleted bool   `json:"orbitCompleted"`
}

type WeeklyConsistency struct {
	WindowDays         int              `json:"windowDays"`
	ActiveDays         int              `json:"activeDays"`
	OrbitCompletedDays int              `json:"orbitCompletedDays"`
	FrozenDays         int              `json:"frozenDays"`
	HasRecordedHistory bool             `json:"hasRecordedHistory"`
	Days               []WeeklyDayEntry `json:"days"`
}

type StreakSnapshot struct {
	CurrentStreak        int  `json:"currentStreak"`
	LongestStreak        int  `json:"longestStreak"`
	CryoShields          int  `json:"cryoShields"`
	MaxCryoShields       int  `json:"maxCryoShields"`
	TodayCorrectCount    int  `json:"todayCorrectCount"`
	DailyMilestoneTarget int  `json:"dailyMilestoneTarget"`
	HasRecord            bool `json:"hasRecord"`
}

type RecommendedLesson struct {
	LessonCode      string `json:"lessonCode"`
	Title           string `json:"title"`
	TopicCode       string `json:"topicCode"`
	TopicTitle      string `json:"topicTitle"`
	Grade           int    `json:"grade"`
	SkillCode       string `json:"skillCode"`
	SkillName       string `json:"skillName"`
	ProficiencyTier string `json:"proficiencyTier"`
	ProficiencyPct  int    `json:"proficiencyPct"`
	CompletionPct   int    `json:"completionPct"`
	ScrollEarned    bool   `json:"scrollEarned"`
}

type StudentReportCard struct {
	GeneratedAt     string `json:"generatedAt"`
	Locale          string `json:"locale"`
	Curriculum      string `json:"curriculum"`
	Grade           int    `json:"grade"`
	StudentName     string `json:"studentName"`
	SchoolName      string `json:"schoolName,omitempty"`
	Timezone        string `json:"timezone"`
	LocalDate       string `json:"localDate"`
	MasteryCount    int    `json:"masteryCount"`
	CompetentCount  int    `json:"competentCount"`
	BeginningCount  int    `json:"beginningCount"`
	IncompleteCount int    `json:"incompleteCount"`
	TotalSkills     int    `json:"totalSkills"`
	AttemptedSkills int    `json:"attemptedSkills"`
	// OverallProficiencyPct is the plain average over practiced skills. Only web apps
	// from before #304 show it; remove it once they are gone.
	OverallProficiencyPct int `json:"overallProficiencyPct" doc:"Deprecated: average over practiced skills. Use overallCorrectPct"`
	// OverallCorrectPct is CorrectAnswers out of AnsweredQuestions, so a skill
	// with one answer counts for one answer. It is 0 while HasOverall is false.
	OverallCorrectPct   int                  `json:"overallCorrectPct"`
	HasOverall          bool                 `json:"hasOverall" doc:"False until there is enough practice for one overall figure"`
	AnsweredQuestions   int                  `json:"answeredQuestions" doc:"Latest answers counted over all practiced skills"`
	CorrectAnswers      int                  `json:"correctAnswers"`
	SkillsUntilOverall  int                  `json:"skillsUntilOverall"`
	AnswersUntilOverall int                  `json:"answersUntilOverall"`
	WeeklyConsistency   WeeklyConsistency    `json:"weeklyConsistency"`
	Streak              StreakSnapshot       `json:"streak"`
	Strengths           []training.SkillView `json:"strengths"`
	FocusAreas          []training.SkillView `json:"focusAreas"`
	RecommendedLessons  []RecommendedLesson  `json:"recommendedLessons"`
	Skills              []training.SkillView `json:"skills"`

	// openLessonTitles maps a skill code to the localized title of its Space Academy
	// lesson while that lesson is not finished yet. CSV export only, never serialized.
	openLessonTitles map[string]string
}

type ClassStudentReportRow struct {
	MaskedName       string `json:"maskedName"`
	Grade            int    `json:"grade"`
	Alumni           bool   `json:"alumni"`
	StarPoints       int64  `json:"starPoints"`
	CurrentStreak    int    `json:"currentStreak"`
	WeeklyActiveDays int    `json:"weeklyActiveDays"`
	AttemptedSkills  int    `json:"attemptedSkills"`
	MasteryCount     int    `json:"masteryCount"`
	CompetentCount   int    `json:"competentCount"`
	BeginningCount   int    `json:"beginningCount"`
	AvgMasteryPct    int    `json:"avgMasteryPct"`
}

type ClassReportSummary struct {
	ActiveStudents      int     `json:"activeStudents"`
	AlumniStudents      int     `json:"alumniStudents"`
	AttemptedStudents   int     `json:"attemptedStudents"`
	TotalSkillCells     int     `json:"totalSkillCells"`
	AttemptedSkillCells int     `json:"attemptedSkillCells"`
	AvgMasteryPct       int     `json:"avgMasteryPct"`
	AvgWeeklyActiveDays float64 `json:"avgWeeklyActiveDays"`
	HasWeeklyHistory    bool    `json:"hasWeeklyHistory"`
	TotalFocusTopics    int     `json:"totalFocusTopics"`
}

type ClassReportCard struct {
	GeneratedAt        string                    `json:"generatedAt"`
	Locale             string                    `json:"locale"`
	SchoolName         string                    `json:"schoolName"`
	ClassName          string                    `json:"className"`
	Grade              int                       `json:"grade"`
	AcademicYear       int                       `json:"academicYear"`
	Timezone           string                    `json:"timezone"`
	LocalDate          string                    `json:"localDate"`
	Summary            ClassReportSummary        `json:"summary"`
	Students           []ClassStudentReportRow   `json:"students"`
	Heatmap            []school.TopicHeatmapCell `json:"heatmap"`
	StrengthTopics     []school.TopicHeatmapCell `json:"strengthTopics"`
	FocusTopics        []school.TopicHeatmapCell `json:"focusTopics"`
	RecommendedLessons []RecommendedLesson       `json:"recommendedLessons"`
}

type studentMeta struct {
	maskedName string
	schoolName string
	grade      int
	timezone   string
}

func normalizeLocale(loc string) string {
	if loc == "id" {
		return "id"
	}
	return "en"
}

func normalizeCurriculum(c string) string {
	c = strings.TrimSpace(c)
	if c == "" {
		return "ALL"
	}
	return c
}

func maskFallback(name string) string {
	parts := strings.Fields(strings.TrimSpace(name))
	if len(parts) == 0 {
		return "Pilot"
	}
	if len(parts) == 1 {
		return parts[0]
	}
	last := []rune(parts[len(parts)-1])
	return parts[0] + " " + strings.ToUpper(string(last[0])) + "."
}

func (h *Handler) nowTime() time.Time {
	if h.nowFn != nil {
		return h.nowFn()
	}
	return time.Now()
}

// authorizePersonalReport enforces strict server-side scoping for student and
// parent report endpoints. Never falls back to demo-pilot1 for unauthenticated
// or unauthorized callers.
func (h *Handler) authorizePersonalReport(ctx context.Context, actor auth.Principal, requestedChildID string) (string, error) {
	requestedChildID = strings.TrimSpace(requestedChildID)
	switch actor.Role {
	case auth.RoleStudent:
		if requestedChildID != "" && !strings.EqualFold(requestedChildID, actor.ID) {
			return "", ErrForbidden
		}
		return actor.ID, nil
	case auth.RoleParent:
		if h.pool != nil {
			if !reqguard.IsUUID(actor.ID) {
				return "", ErrForbidden
			}
			if requestedChildID != "" {
				if !reqguard.IsUUID(requestedChildID) {
					return "", ErrForbidden
				}
				var linked bool
				err := h.pool.QueryRow(ctx, `
					SELECT EXISTS (
						SELECT 1 FROM student_profiles
						WHERE id = $1::uuid AND parent_account_id = $2::uuid
					)
				`, requestedChildID, actor.ID).Scan(&linked)
				if err != nil {
					return "", err
				}
				if !linked {
					return "", ErrForbidden
				}
				return requestedChildID, nil
			}
			var firstChild string
			err := h.pool.QueryRow(ctx, `
				SELECT id::text FROM student_profiles
				WHERE parent_account_id = $1::uuid
				ORDER BY created_at, id
				LIMIT 1
			`, actor.ID).Scan(&firstChild)
			if errors.Is(err, pgx.ErrNoRows) {
				return "", ErrNoLinkedChild
			}
			if err != nil {
				return "", err
			}
			return firstChild, nil
		}
		// Non-PG fallback uses trainingSvc.IsParentLinked strictly.
		if requestedChildID == "" {
			if ok, err := h.trainingSvc.IsParentLinked(ctx, actor.ID, "demo-pilot1"); err == nil && ok {
				return "demo-pilot1", nil
			}
			return "", ErrNoLinkedChild
		}
		ok, err := h.trainingSvc.IsParentLinked(ctx, actor.ID, requestedChildID)
		if err != nil {
			return "", err
		}
		if !ok {
			return "", ErrForbidden
		}
		return requestedChildID, nil
	default:
		return "", ErrForbidden
	}
}

func (h *Handler) loadStudentMeta(ctx context.Context, actor auth.Principal, targetStudentID string, requestedGrade int) (studentMeta, error) {
	tz := strings.TrimSpace(actor.Timezone)
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	meta := studentMeta{
		maskedName: "Pilot P.",
		grade:      requestedGrade,
		timezone:   tz,
	}
	if actor.Role == auth.RoleStudent {
		meta.maskedName = maskFallback(actor.DisplayName)
	}
	if actor.Role == auth.RoleStudent && actor.Grade >= 1 && actor.Grade <= 6 && meta.grade <= 0 {
		meta.grade = actor.Grade
	}
	if h.pool == nil || !reqguard.IsUUID(targetStudentID) {
		if actor.Role == auth.RoleParent && actor.ID == "demo-parent" && targetStudentID == "demo-pilot1" {
			meta.maskedName = "Demo Pilot"
		}
		return meta, nil
	}
	var masked, schoolName, dbTZ string
	var dbGrade int
	err := h.pool.QueryRow(ctx, `
		SELECT COALESCE(sp.masked_display_name, ''),
		       sp.grade::int, COALESCE(sp.timezone, 'Asia/Jakarta'), COALESCE(sc.name, '')
		FROM student_profiles sp
		LEFT JOIN schools sc ON sc.id = sp.school_id
		WHERE sp.id = $1::uuid
	`, targetStudentID).Scan(&masked, &dbGrade, &dbTZ, &schoolName)
	if err != nil {
		return studentMeta{}, err
	}
	if strings.TrimSpace(masked) != "" {
		meta.maskedName = strings.TrimSpace(masked)
	} else {
		meta.maskedName = "Pilot P."
	}
	if meta.grade <= 0 {
		meta.grade = dbGrade
	}
	if strings.TrimSpace(dbTZ) != "" {
		meta.timezone = strings.TrimSpace(dbTZ)
	}
	meta.schoolName = strings.TrimSpace(schoolName)
	return meta, nil
}

// loadStreakAndWeeklyReadOnly reads real streak and 7-day consistency without
// auto-inserting synthetic default rows into PostgreSQL.
func (h *Handler) loadStreakAndWeeklyReadOnly(ctx context.Context, studentID, tz, localDate string) (StreakSnapshot, WeeklyConsistency, error) {
	st := StreakSnapshot{
		MaxCryoShields:       streak.MaxCryoShields,
		DailyMilestoneTarget: streak.DailyStreakMilestone,
	}
	endDate, err := time.Parse("2006-01-02", localDate)
	if err != nil {
		endDate = h.nowTime().UTC()
		localDate = endDate.Format("2006-01-02")
	}
	days := make([]WeeklyDayEntry, 7)
	for i := 0; i < 7; i++ {
		days[i] = WeeklyDayEntry{
			Date:   endDate.AddDate(0, 0, i-6).Format("2006-01-02"),
			Status: "UNRECORDED",
		}
	}
	weekly := WeeklyConsistency{
		WindowDays: 7,
		Days:       days,
	}

	if h.pool == nil || !reqguard.IsUUID(studentID) {
		if h.streakSvc != nil {
			if s, ok := h.streakSvc.PeekStatus(studentID, tz); ok {
				st.CurrentStreak = s.CurrentStreak
				st.LongestStreak = s.LongestStreak
				st.CryoShields = s.CryoShields
				st.MaxCryoShields = s.MaxCryoShields
				if s.TodayLocalDate == localDate {
					st.TodayCorrectCount = s.TodayCorrectCount
				}
				st.DailyMilestoneTarget = s.DailyMilestoneTarget
				st.HasRecord = true
			}
			cal := h.streakSvc.PeekCalendar(studentID)
			if len(cal) > 0 {
				byDate := make(map[string]string, len(cal))
				for _, entry := range cal {
					byDate[entry.Date] = string(entry.Status)
				}
				for i := range weekly.Days {
					if status, ok := byDate[weekly.Days[i].Date]; ok {
						weekly.HasRecordedHistory = true
						weekly.Days[i].Status = status
						if status == string(streak.DayCompleted) {
							weekly.ActiveDays++
						} else if status == string(streak.DayFrozen) {
							weekly.FrozenDays++
						}
					}
				}
			}
		}
		return st, weekly, nil
	}

	var cur, longest, shields, todayCorrect int
	err = h.pool.QueryRow(ctx, `
		SELECT ss.current_streak, ss.longest_streak, ss.cryo_shields::int,
		       CASE WHEN ss.today_local_date = $2::date THEN ss.today_correct_count ELSE 0 END
		FROM student_streaks ss
		JOIN subjects subj ON subj.id = ss.subject_id AND subj.code = 'math'
		WHERE ss.student_id = $1::uuid
	`, studentID, localDate).Scan(&cur, &longest, &shields, &todayCorrect)
	if err == nil {
		st.CurrentStreak = cur
		st.LongestStreak = longest
		st.CryoShields = shields
		st.TodayCorrectCount = todayCorrect
		st.HasRecord = true
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return StreakSnapshot{}, WeeklyConsistency{}, err
	}

	startDateStr := weekly.Days[0].Date
	calMap := make(map[string]string)
	cRows, err := h.pool.Query(ctx, `
		SELECT scd.local_date, scd.status
		FROM streak_calendar_days scd
		JOIN subjects subj ON subj.id = scd.subject_id AND subj.code = 'math'
		WHERE scd.student_id = $1::uuid
		  AND scd.local_date BETWEEN $2::date AND $3::date
	`, studentID, startDateStr, localDate)
	if err != nil {
		return StreakSnapshot{}, WeeklyConsistency{}, err
	}
	defer cRows.Close()
	for cRows.Next() {
		var dt time.Time
		var status string
		if err := cRows.Scan(&dt, &status); err != nil {
			return StreakSnapshot{}, WeeklyConsistency{}, err
		}
		calMap[dt.Format("2006-01-02")] = status
		weekly.HasRecordedHistory = true
	}
	if err := cRows.Err(); err != nil {
		return StreakSnapshot{}, WeeklyConsistency{}, err
	}

	orbitMap := make(map[string]bool)
	oRows, err := h.pool.Query(ctx, `
		SELECT dos.local_date
		FROM daily_orbit_sessions dos
		JOIN subjects subj ON subj.id = dos.subject_id AND subj.code = 'math'
		WHERE dos.student_id = $1::uuid
		  AND dos.completed_at IS NOT NULL
		  AND dos.local_date BETWEEN $2::date AND $3::date
	`, studentID, startDateStr, localDate)
	if err != nil {
		return StreakSnapshot{}, WeeklyConsistency{}, err
	}
	defer oRows.Close()
	for oRows.Next() {
		var dt time.Time
		if err := oRows.Scan(&dt); err != nil {
			return StreakSnapshot{}, WeeklyConsistency{}, err
		}
		orbitMap[dt.Format("2006-01-02")] = true
		weekly.HasRecordedHistory = true
	}
	if err := oRows.Err(); err != nil {
		return StreakSnapshot{}, WeeklyConsistency{}, err
	}

	summarizeWeeklyDays(&weekly, calMap, orbitMap)

	return st, weekly, nil
}

// summarizeWeeklyDays combines calendar statuses with completed Orbit sessions.
// ActiveDays counts the union while preserving explicit FROZEN/MISSED statuses.
func summarizeWeeklyDays(weekly *WeeklyConsistency, calMap map[string]string, orbitMap map[string]bool) {
	for i := range weekly.Days {
		dt := weekly.Days[i].Date
		orbitDone := orbitMap[dt]
		weekly.Days[i].OrbitCompleted = orbitDone
		status := calMap[dt]
		if status != "" {
			weekly.Days[i].Status = status
			weekly.HasRecordedHistory = true
		} else if orbitDone {
			weekly.Days[i].Status = string(streak.DayCompleted)
		}
		if orbitDone {
			weekly.HasRecordedHistory = true
			weekly.OrbitCompletedDays++
		}
		if status == string(streak.DayCompleted) || orbitDone {
			weekly.ActiveDays++
		}
		if status == string(streak.DayFrozen) {
			weekly.FrozenDays++
		}
	}
}

type academyLessonMeta struct {
	code          string
	title         string
	topicCode     string
	topicTitle    string
	grade         int
	completionPct int
	scrollEarned  bool
}

func (h *Handler) loadAcademyLookup(ctx context.Context, studentID, locale string) (map[string]academyLessonMeta, error) {
	lookup := make(map[string]academyLessonMeta)
	if h.academySvc == nil {
		return lookup, nil
	}
	topics, err := h.academySvc.ListTopics(ctx, studentID, 0, locale)
	if err != nil {
		return nil, err
	}
	for _, topic := range topics {
		for _, l := range topic.Lessons {
			lookup[l.Code] = academyLessonMeta{
				code:          l.Code,
				title:         l.Title,
				topicCode:     topic.Code,
				topicTitle:    topic.Title,
				grade:         topic.Grade,
				completionPct: l.CompletionPct,
				scrollEarned:  l.ScrollEarned,
			}
		}
	}
	return lookup, nil
}

// A report needs this much practice before it shows one figure for everything.
const (
	overallMinSkills  = 5
	overallMinAnswers = 30
)

// EarlyDataAnswers is the number of answers below which a skill is early data:
// too little to call it a strength or a focus area.
const EarlyDataAnswers = 5

// Order in which skills need advice.
const (
	adviceBeginning  = iota // 10+ answers, below 60%
	adviceEarlyWeak         // fewer than 10 answers, at least 2, below 60%
	adviceCompetent         // 60-79%
	adviceCurriculum        // the rest, in curriculum order
)

func adviceRank(sk training.SkillView) int {
	switch {
	case sk.ProficiencyTier == training.TierBeginning:
		return adviceBeginning
	case sk.ProficiencyTier == training.TierCompetent:
		return adviceCompetent
	case sk.ProficiencyTier == training.TierIncomplete && sk.AttemptsCount >= 2 && sk.ProficiencyPct < 60:
		return adviceEarlyWeak
	default:
		return adviceCurriculum
	}
}

// sortByAdvice puts skills with wrong answers first, lowest result first. Ties and
// the remaining skills keep the catalog order (grade, topic, position in the topic).
func sortByAdvice(skills []training.SkillView) {
	sort.SliceStable(skills, func(i, j int) bool {
		ri, rj := adviceRank(skills[i]), adviceRank(skills[j])
		if ri != rj {
			return ri < rj
		}
		return ri != adviceCurriculum && skills[i].ProficiencyPct < skills[j].ProficiencyPct
	})
}

// StrengthsAndFocusAreas picks at most limit skills for each list. The report card
// and the parent page share it, so they never disagree about a skill.
func StrengthsAndFocusAreas(skills []training.SkillView, limit int) (strengths, focusAreas []training.SkillView) {
	strengths, focusAreas = []training.SkillView{}, []training.SkillView{}
	for _, sk := range skills {
		switch {
		case sk.AttemptsCount < EarlyDataAnswers:
			// Too few answers to say either.
		case sk.ProficiencyTier == training.TierMastery:
			strengths = append(strengths, sk)
		case adviceRank(sk) != adviceCurriculum:
			focusAreas = append(focusAreas, sk)
		}
	}
	sort.SliceStable(strengths, func(i, j int) bool {
		if strengths[i].ProficiencyPct != strengths[j].ProficiencyPct {
			return strengths[i].ProficiencyPct > strengths[j].ProficiencyPct
		}
		return strengths[i].Name < strengths[j].Name
	})
	sortByAdvice(focusAreas)
	return strengths[:min(limit, len(strengths))], focusAreas[:min(limit, len(focusAreas))]
}

func (h *Handler) recommendLessonsForSkills(lookup map[string]academyLessonMeta, skills []training.SkillView, limit int) []RecommendedLesson {
	if limit <= 0 {
		return []RecommendedLesson{}
	}

	ranked := make([]training.SkillView, 0, len(skills))
	for _, sk := range skills {
		if sk.ProficiencyTier != training.TierMastery {
			ranked = append(ranked, sk)
		}
	}
	sortByAdvice(ranked)

	out := make([]RecommendedLesson, 0, limit)
	seen := make(map[string]bool)
	for _, sk := range ranked {
		lessonCode := academy.LessonCodeForSkill(sk.Code)
		if lessonCode == "" || seen[lessonCode] {
			continue
		}
		meta, hasMeta := lookup[lessonCode]
		if hasMeta && meta.scrollEarned {
			continue
		}
		seen[lessonCode] = true
		rec := RecommendedLesson{
			LessonCode:      lessonCode,
			Title:           lessonCode,
			Grade:           sk.Grade,
			SkillCode:       sk.Code,
			SkillName:       sk.Name,
			ProficiencyTier: string(sk.ProficiencyTier),
			ProficiencyPct:  sk.ProficiencyPct,
		}
		if hasMeta {
			rec.Title = meta.title
			rec.TopicCode = meta.topicCode
			rec.TopicTitle = meta.topicTitle
			rec.Grade = meta.grade
			rec.CompletionPct = meta.completionPct
			rec.ScrollEarned = meta.scrollEarned
		}
		out = append(out, rec)
		if len(out) >= limit {
			break
		}
	}
	return out
}

func (h *Handler) recommendLessonsForClass(ctx context.Context, locale string, cells []school.TopicHeatmapCell, grade, limit int) []RecommendedLesson {
	if limit <= 0 {
		return []RecommendedLesson{}
	}
	// Class reports have no student identity: use the catalog-only lookup path
	// so staff UUIDs never load or allocate per-user academy progress state.
	lookup, err := h.loadAcademyLookup(ctx, "", locale)
	if err != nil {
		slog.WarnContext(ctx, "load academy catalog for class report failed", "err", err)
		return []RecommendedLesson{}
	}
	ranked := make([]school.TopicHeatmapCell, len(cells))
	copy(ranked, cells)
	sort.SliceStable(ranked, func(i, j int) bool {
		// Prioritize skills with real weak students (>40% needing support), then lowest attempted avg, then unattempted.
		fi := ranked[i].AttemptedCount > 0 && float64(ranked[i].WeakCount)/float64(ranked[i].AttemptedCount) > 0.4
		fj := ranked[j].AttemptedCount > 0 && float64(ranked[j].WeakCount)/float64(ranked[j].AttemptedCount) > 0.4
		if fi != fj {
			return fi
		}
		ai := ranked[i].AttemptedCount > 0
		aj := ranked[j].AttemptedCount > 0
		if ai != aj {
			return ai
		}
		if ai && ranked[i].AvgMasteryPct != ranked[j].AvgMasteryPct {
			return ranked[i].AvgMasteryPct < ranked[j].AvgMasteryPct
		}
		return ranked[i].SkillCode < ranked[j].SkillCode
	})

	out := make([]RecommendedLesson, 0, limit)
	seen := make(map[string]bool)
	for _, cell := range ranked {
		if cell.AttemptedCount > 0 && cell.AvgMasteryPct >= 80 && cell.WeakCount == 0 {
			continue
		}
		lessonCode := academy.LessonCodeForSkill(cell.SkillCode)
		if lessonCode == "" || seen[lessonCode] {
			continue
		}
		seen[lessonCode] = true
		tier := string(training.TierIncomplete)
		if cell.AttemptedCount > 0 {
			switch {
			case cell.AvgMasteryPct >= 80:
				tier = string(training.TierMastery)
			case cell.AvgMasteryPct >= 60:
				tier = string(training.TierCompetent)
			default:
				tier = string(training.TierBeginning)
			}
		}
		rec := RecommendedLesson{
			LessonCode:      lessonCode,
			Title:           lessonCode,
			Grade:           grade,
			SkillCode:       cell.SkillCode,
			SkillName:       cell.SkillName,
			ProficiencyTier: tier,
			ProficiencyPct:  cell.AvgMasteryPct,
		}
		if meta, ok := lookup[lessonCode]; ok {
			rec.Title = meta.title
			rec.TopicCode = meta.topicCode
			rec.TopicTitle = meta.topicTitle
			rec.Grade = meta.grade
		}
		out = append(out, rec)
		if len(out) >= limit {
			break
		}
	}
	return out
}

func (h *Handler) BuildStudentReportCard(ctx context.Context, actor auth.Principal, targetStudentID, curriculum string, grade int, locale string) (StudentReportCard, error) {
	locale = normalizeLocale(locale)
	curriculum = normalizeCurriculum(curriculum)

	meta, err := h.loadStudentMeta(ctx, actor, targetStudentID, grade)
	if err != nil {
		return StudentReportCard{}, err
	}
	// When parent/student didn't pass grade filter, keep 0 (all) or default to child's grade for cleaner report card?
	// Use requested grade directly (0 shows all grades matching ReportPage, 1..6 filters).
	// For filename/header display, keep meta.grade when grade==0? Store filtered grade, fall back on display.
	queryGrade := grade
	if queryGrade < 0 || queryGrade > 6 {
		queryGrade = 0
	}
	prof, err := h.BuildProficiencyContext(ctx, targetStudentID, curriculum, queryGrade, locale)
	if err != nil {
		return StudentReportCard{}, err
	}

	now := h.nowTime().UTC()
	localDate := timewindow.LocalDateString(now, meta.timezone)
	st, weekly, err := h.loadStreakAndWeeklyReadOnly(ctx, targetStudentID, meta.timezone, localDate)
	if err != nil {
		return StudentReportCard{}, err
	}

	strengths, focusAreas := StrengthsAndFocusAreas(prof.Skills, 5)
	attemptedSkills, sumPct := 0, 0
	answered, correct := 0, 0
	for _, sk := range prof.Skills {
		if sk.AttemptsCount > 0 {
			attemptedSkills++
			answered += sk.AttemptsCount
			correct += sk.CorrectCount
			sumPct += sk.ProficiencyPct
		}
	}

	averagePct := 0
	if attemptedSkills > 0 {
		averagePct = (sumPct + attemptedSkills/2) / attemptedSkills
	}
	overallPct := 0
	skillsUntilOverall := max(0, overallMinSkills-attemptedSkills)
	answersUntilOverall := max(0, overallMinAnswers-answered)
	hasOverall := skillsUntilOverall == 0 && answersUntilOverall == 0
	if hasOverall {
		overallPct = (correct*100 + answered/2) / answered
	}

	recSkills := prof.Skills
	if queryGrade == 0 && meta.grade >= 1 && meta.grade <= 6 {
		gradeFiltered := make([]training.SkillView, 0)
		for _, sk := range prof.Skills {
			if sk.Grade == meta.grade {
				gradeFiltered = append(gradeFiltered, sk)
			}
		}
		if len(gradeFiltered) > 0 {
			recSkills = gradeFiltered
		}
	}
	lookup, lookupErr := h.loadAcademyLookup(ctx, targetStudentID, locale)
	recs := []RecommendedLesson{}
	openLessonTitles := make(map[string]string)
	if lookupErr != nil {
		slog.WarnContext(ctx, "load academy progress for student report failed", "studentId", targetStudentID, "err", lookupErr)
	} else {
		recs = h.recommendLessonsForSkills(lookup, recSkills, 5)
		for _, sk := range prof.Skills {
			if meta, ok := lookup[academy.LessonCodeForSkill(sk.Code)]; ok && !meta.scrollEarned {
				openLessonTitles[sk.Code] = meta.title
			}
		}
	}

	return StudentReportCard{
		GeneratedAt:           now.Format(time.RFC3339),
		Locale:                locale,
		Curriculum:            curriculum,
		Grade:                 queryGrade,
		StudentName:           meta.maskedName,
		SchoolName:            meta.schoolName,
		Timezone:              meta.timezone,
		LocalDate:             localDate,
		MasteryCount:          prof.MasteryCount,
		CompetentCount:        prof.CompetentCount,
		BeginningCount:        prof.BeginningCount,
		IncompleteCount:       prof.IncompleteCount,
		TotalSkills:           len(prof.Skills),
		AttemptedSkills:       attemptedSkills,
		OverallProficiencyPct: averagePct,
		OverallCorrectPct:     overallPct,
		HasOverall:            hasOverall,
		AnsweredQuestions:     answered,
		CorrectAnswers:        correct,
		SkillsUntilOverall:    skillsUntilOverall,
		AnswersUntilOverall:   answersUntilOverall,
		WeeklyConsistency:     weekly,
		Streak:                st,
		Strengths:             strengths,
		FocusAreas:            focusAreas,
		RecommendedLessons:    recs,
		Skills:                prof.Skills,
		openLessonTitles:      openLessonTitles,
	}, nil
}

func (h *Handler) BuildClassReportCard(ctx context.Context, actor auth.Principal, classID, locale string) (ClassReportCard, error) {
	locale = normalizeLocale(locale)
	if h.schoolSvc == nil {
		return ClassReportCard{}, errors.New("school reporting service unavailable")
	}
	src, err := h.schoolSvc.AuthorizedClassReport(ctx, actor.ID, string(actor.Role), classID, locale)
	if err != nil {
		return ClassReportCard{}, err
	}

	students := make([]ClassStudentReportRow, len(src.Students))
	var sumMastery, attemptedStudents, sumWeekly int
	for i, s := range src.Students {
		students[i] = ClassStudentReportRow{
			MaskedName:       s.MaskedName,
			Grade:            s.Grade,
			Alumni:           s.Alumni,
			StarPoints:       s.StarPoints,
			CurrentStreak:    s.CurrentStreak,
			WeeklyActiveDays: s.WeeklyActiveDays,
			AttemptedSkills:  s.AttemptedSkills,
			MasteryCount:     s.MasteryCount,
			CompetentCount:   s.CompetentCount,
			BeginningCount:   s.BeginningCount,
			AvgMasteryPct:    s.AvgMasteryPct,
		}
		if !s.Alumni {
			sumWeekly += s.WeeklyActiveDays
			if s.AttemptedSkills > 0 {
				attemptedStudents++
				sumMastery += s.AvgMasteryPct
			}
		}
	}

	strengthTopics := make([]school.TopicHeatmapCell, 0)
	focusTopics := make([]school.TopicHeatmapCell, 0)
	attemptedCells := 0
	for _, cell := range src.Heatmap {
		if cell.AttemptedCount > 0 {
			attemptedCells++
			if cell.AvgMasteryPct >= 80 && cell.WeakCount == 0 {
				strengthTopics = append(strengthTopics, cell)
			}
			if float64(cell.WeakCount)/float64(cell.AttemptedCount) > 0.4 || cell.AvgMasteryPct < 60 {
				focusTopics = append(focusTopics, cell)
			}
		}
	}
	sort.SliceStable(strengthTopics, func(i, j int) bool {
		return strengthTopics[i].AvgMasteryPct > strengthTopics[j].AvgMasteryPct
	})
	sort.SliceStable(focusTopics, func(i, j int) bool {
		return focusTopics[i].AvgMasteryPct < focusTopics[j].AvgMasteryPct
	})

	avgMastery := 0
	if attemptedStudents > 0 {
		avgMastery = (sumMastery + attemptedStudents/2) / attemptedStudents
	}
	avgWeekly := 0.0
	if src.ActiveStudents > 0 {
		avgWeekly = float64(sumWeekly) / float64(src.ActiveStudents)
	}

	recs := h.recommendLessonsForClass(ctx, locale, src.Heatmap, src.Grade, 5)

	return ClassReportCard{
		GeneratedAt:  h.nowTime().UTC().Format(time.RFC3339),
		Locale:       locale,
		SchoolName:   src.SchoolName,
		ClassName:    src.ClassName,
		Grade:        src.Grade,
		AcademicYear: src.AcademicYear,
		Timezone:     src.Timezone,
		LocalDate:    src.LocalDate,
		Summary: ClassReportSummary{
			ActiveStudents:      src.ActiveStudents,
			AlumniStudents:      src.AlumniStudents,
			AttemptedStudents:   attemptedStudents,
			TotalSkillCells:     len(src.Heatmap),
			AttemptedSkillCells: attemptedCells,
			AvgMasteryPct:       avgMastery,
			AvgWeeklyActiveDays: avgWeekly,
			HasWeeklyHistory:    src.HasWeeklyHistory,
			TotalFocusTopics:    len(focusTopics),
		},
		Students:           students,
		Heatmap:            src.Heatmap,
		StrengthTopics:     strengthTopics,
		FocusTopics:        focusTopics,
		RecommendedLessons: recs,
	}, nil
}

func tierLabel(tier, locale string) string {
	if locale == "id" {
		switch tier {
		case string(training.TierMastery):
			return "Mahir"
		case string(training.TierCompetent):
			return "Cakap"
		case string(training.TierBeginning):
			return "Pemula"
		default:
			return "Belum Lengkap"
		}
	}
	switch tier {
	case string(training.TierMastery):
		return "Mastery"
	case string(training.TierCompetent):
		return "Competent"
	case string(training.TierBeginning):
		return "Beginning"
	default:
		return "Incomplete"
	}
}

// skillStatus names the level of a skill. A skill without answers, or with only a
// few, gets its own words instead of a level.
func skillStatus(sk training.SkillView, locale string) string {
	switch {
	case sk.AttemptsCount == 0 && locale == "id":
		return "Belum dilatih"
	case sk.AttemptsCount == 0:
		return "Not practiced yet"
	case sk.AttemptsCount < EarlyDataAnswers && locale == "id":
		return "Data awal"
	case sk.AttemptsCount < EarlyDataAnswers:
		return "Early data"
	}
	return tierLabel(string(sk.ProficiencyTier), locale)
}

// noScoreCell stands in for the best score of a skill without a finished session.
const noScoreCell = "–"

func RenderStudentProgressCSV(card StudentReportCard) ([]byte, error) {
	headers := []string{
		"Date", "Student", "Grade", "Curriculum", "Topic", "Skill", "Skill Code",
		"Proficiency Tier", "Proficiency %", "Attempts", "Correct",
		"Best Score (/10)", "Best Stars", "Current Streak (days)",
		"Weekly Active Days (/7)", "Recommended Academy Lesson",
	}
	if card.Locale == "id" {
		headers = []string{
			"Tanggal", "Siswa", "Kelas", "Kurikulum", "Topik", "Keterampilan", "Kode Keterampilan",
			"Tingkat Penguasaan", "Penguasaan %", "Percobaan", "Benar",
			"Skor Terbaik (/10)", "Bintang Terbaik", "Runtutan Saat Ini (hari)",
			"Hari Aktif Mingguan (/7)", "Rekomendasi Pelajaran Academy",
		}
	}
	rows := make([][]string, 0, len(card.Skills))
	for _, sk := range card.Skills {
		recTitle := ""
		if sk.ProficiencyTier != training.TierMastery {
			recTitle = card.openLessonTitles[sk.Code]
		}
		bestScore, bestStars := noScoreCell, noScoreCell
		if hasSessionScore(sk) {
			bestScore, bestStars = strconv.Itoa(sk.BestSessionScore), strconv.Itoa(sk.BestStars)
		}
		proficiency := noScoreCell
		if sk.AttemptsCount > 0 {
			proficiency = strconv.Itoa(sk.ProficiencyPct)
		}
		rows = append(rows, []string{
			card.LocalDate,
			card.StudentName,
			strconv.Itoa(sk.Grade),
			strings.Join(sk.Curricula, "; "),
			sk.TopicName,
			sk.Name,
			sk.Code,
			skillStatus(sk, card.Locale),
			proficiency,
			strconv.Itoa(sk.AttemptsCount),
			strconv.Itoa(sk.CorrectCount),
			bestScore,
			bestStars,
			strconv.Itoa(card.Streak.CurrentStreak),
			strconv.Itoa(card.WeeklyConsistency.ActiveDays),
			recTitle,
		})
	}
	return writeCSV(headers, rows)
}

func RenderClassProgressCSV(card ClassReportCard) ([]byte, error) {
	headers := []string{
		"Date", "School", "Class", "Grade", "Academic Year",
		"Student (Masked)", "Student Grade", "Status", "Star Points",
		"Current Streak (days)", "Weekly Active Days (/7)", "Attempted Skills",
		"Mastery Skills", "Competent Skills", "Beginning Skills", "Average Mastery %",
	}
	activeLabel, alumniLabel := "Active", "Alumni"
	if card.Locale == "id" {
		headers = []string{
			"Tanggal", "Sekolah", "Kelas", "Tingkat", "Tahun Ajaran",
			"Siswa (Tersamar)", "Tingkat Siswa", "Status", "Poin Bintang",
			"Runtutan Saat Ini (hari)", "Hari Aktif Mingguan (/7)", "Keterampilan Dicoba",
			"Keterampilan Mahir", "Keterampilan Cakap", "Keterampilan Pemula", "Rata-rata Penguasaan %",
		}
		activeLabel, alumniLabel = "Aktif", "Alumni"
	}
	rows := make([][]string, 0, len(card.Students))
	for _, st := range card.Students {
		status := activeLabel
		if st.Alumni {
			status = alumniLabel
		}
		rows = append(rows, []string{
			card.LocalDate,
			card.SchoolName,
			card.ClassName,
			strconv.Itoa(card.Grade),
			strconv.Itoa(card.AcademicYear),
			st.MaskedName,
			strconv.Itoa(st.Grade),
			status,
			strconv.FormatInt(st.StarPoints, 10),
			strconv.Itoa(st.CurrentStreak),
			strconv.Itoa(st.WeeklyActiveDays),
			strconv.Itoa(st.AttemptedSkills),
			strconv.Itoa(st.MasteryCount),
			strconv.Itoa(st.CompetentCount),
			strconv.Itoa(st.BeginningCount),
			strconv.Itoa(st.AvgMasteryPct),
		})
	}
	return writeCSV(headers, rows)
}

func mapClassError(err error) error {
	switch {
	case errors.Is(err, school.ErrForbiddenClass), errors.Is(err, school.ErrForbiddenSchool):
		return fmt.Errorf("%w: %s", ErrForbidden, err.Error())
	default:
		return err
	}
}
