package school

import (
	"context"
	"strings"
	"time"

	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

// ClassStudentReportSource holds privacy-safe, authorized student metrics for
// class progress exports and printable report cards.
type ClassStudentReportSource struct {
	MaskedName       string
	Grade            int
	Alumni           bool
	StarPoints       int64
	CurrentStreak    int
	WeeklyActiveDays int
	AttemptedSkills  int
	MasteryCount     int
	CompetentCount   int
	BeginningCount   int
	// AvgMasteryPct is the share of correct answers, as on the student's own report card.
	AvgMasteryPct int
}

// ClassReportSource is the authorized, PII-minimized snapshot for a single
// classroom's CSV export and printable PDF report card.
type ClassReportSource struct {
	SchoolName       string
	ClassName        string
	Grade            int
	AcademicYear     int
	Timezone         string
	LocalDate        string
	ActiveStudents   int
	AlumniStudents   int
	HasWeeklyHistory bool
	Students         []ClassStudentReportSource
	Heatmap          []TopicHeatmapCell
}

// AuthorizedClassReport returns a strictly authorized, PII-minimized snapshot
// of a classroom's real progress metrics. It reuses the exact same RBAC and
// school/classroom ownership checks as roster and heatmap endpoints.
func (s *Service) AuthorizedClassReport(ctx context.Context, actorID, role, classID, locale string) (ClassReportSource, error) {
	if locale != "id" {
		locale = "en"
	}
	if s.pool != nil {
		if err := s.ensureLegacySchoolCutover(ctx); err != nil {
			return ClassReportSource{}, err
		}
		return s.authorizedClassReportPG(ctx, actorID, role, classID, locale)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cls, ok := s.classes[classID]
	if !ok {
		return ClassReportSource{}, ErrClassNotFound
	}
	if err := s.canAccessLocked(actorID, role, cls); err != nil {
		return ClassReportSource{}, err
	}
	meta := s.schools[cls.SchoolID]
	tz := DefaultTimezone
	schoolName := cls.SchoolName
	if meta != nil {
		if strings.TrimSpace(meta.timezone) != "" {
			tz = meta.timezone
		}
		if strings.TrimSpace(meta.name) != "" {
			schoolName = meta.name
		}
	}
	now := s.currentTime()
	localDate := timewindow.LocalDateString(now, tz)

	activeIDs := make([]string, 0, len(cls.Students))
	alumniCount := 0
	rows := make([]ClassStudentReportSource, 0, len(cls.Students))
	for _, st := range cls.Students {
		if st.Alumni {
			alumniCount++
		} else {
			activeIDs = append(activeIDs, st.StudentID)
		}
		var attempted, mastery, competent, beginning, sumPct int
		if stats := s.progress[st.StudentID]; len(stats) > 0 {
			for _, pct := range stats {
				attempted++
				sumPct += pct
				switch {
				case pct >= 80:
					mastery++
				case pct >= 60:
					competent++
				default:
					beginning++
				}
			}
		}
		avg := 0
		if attempted > 0 {
			avg = (sumPct + attempted/2) / attempted
		}
		masked := strings.TrimSpace(st.MaskedName)
		if masked == "" {
			masked = maskName(st.DisplayName)
		}
		rows = append(rows, ClassStudentReportSource{
			MaskedName:      masked,
			Grade:           st.Grade,
			Alumni:          st.Alumni,
			StarPoints:      st.StarPoints,
			AttemptedSkills: attempted,
			MasteryCount:    mastery,
			CompetentCount:  competent,
			BeginningCount:  beginning,
			AvgMasteryPct:   avg,
		})
	}

	specs := SkillsForGrade(cls.Grade)
	cells := make([]TopicHeatmapCell, 0, len(specs))
	for _, spec := range specs {
		sumPct, attempted, weak, strong := 0, 0, 0, 0
		for _, sid := range activeIDs {
			if stats := s.progress[sid]; stats != nil {
				if pct, exists := stats[spec.SkillCode]; exists {
					attempted++
					sumPct += pct
					if pct >= 80 {
						strong++
					} else if pct < 60 {
						weak++
					}
				}
			}
		}
		avg := 0
		if attempted > 0 {
			avg = (sumPct + attempted/2) / attempted
		}
		cells = append(cells, TopicHeatmapCell{
			SkillCode:      spec.SkillCode,
			SkillName:      spec.SkillName.For(locale),
			AvgMasteryPct:  avg,
			WeakCount:      weak,
			StrongCount:    strong,
			AttemptedCount: attempted,
			StudentCount:   len(activeIDs),
		})
	}

	return ClassReportSource{
		SchoolName:       schoolName,
		ClassName:        cls.Name,
		Grade:            cls.Grade,
		AcademicYear:     cls.AcademicYear,
		Timezone:         tz,
		LocalDate:        localDate,
		ActiveStudents:   len(activeIDs),
		AlumniStudents:   alumniCount,
		HasWeeklyHistory: false,
		Students:         rows,
		Heatmap:          cells,
	}, nil
}

func (s *Service) authorizedClassReportPG(ctx context.Context, actorID, role, classID, locale string) (ClassReportSource, error) {
	cls, err := s.loadAndAuthorizeClassPG(ctx, s.pool, actorID, role, classID, false)
	if err != nil {
		return ClassReportSource{}, err
	}
	tz := strings.TrimSpace(cls.timezone)
	if tz == "" {
		tz = DefaultTimezone
	}
	now := s.currentTime()
	localDate := timewindow.LocalDateString(now, tz)
	endDate, err := time.Parse("2006-01-02", localDate)
	if err != nil {
		endDate = now.UTC()
		localDate = endDate.Format("2006-01-02")
	}
	startDateStr := endDate.AddDate(0, 0, -6).Format("2006-01-02")

	// Least-privilege projection: never select login_id, password_hash, email, or phone.
	sRows, err := s.pool.Query(ctx, `
		SELECT sp.id::text, sp.masked_display_name, sp.grade::int, sp.is_alumni,
		       COALESCE(w.total_sp, 0)::bigint,
		       COALESCE(st.current_streak, 0)::int,
		       COUNT(tss.skill_code) FILTER (WHERE tss.recent_window_count > 0)::int,
		       COUNT(tss.skill_code) FILTER (WHERE tss.recent_window_count > 0 AND tss.proficiency_tier = 'MASTERY')::int,
		       COUNT(tss.skill_code) FILTER (WHERE tss.recent_window_count > 0 AND tss.proficiency_tier = 'COMPETENT')::int,
		       COUNT(tss.skill_code) FILTER (WHERE tss.recent_window_count > 0 AND tss.proficiency_tier = 'BEGINNING')::int,
		       COALESCE(ROUND(100.0 * SUM(tss.recent_correct_count) / NULLIF(SUM(tss.recent_window_count), 0))::int, 0)
		FROM student_profiles sp
		LEFT JOIN student_wallets w ON w.student_id = sp.id
		LEFT JOIN subjects subj ON subj.code = 'math'
		LEFT JOIN student_streaks st ON st.student_id = sp.id AND st.subject_id = subj.id
		LEFT JOIN training_skill_stats tss ON tss.student_id = sp.id
		WHERE sp.classroom_id = $1::uuid AND sp.school_id = $2::uuid
		GROUP BY sp.id, sp.masked_display_name, sp.grade, sp.is_alumni, w.total_sp, st.current_streak
		ORDER BY sp.is_alumni ASC, sp.masked_display_name ASC, sp.id ASC
	`, cls.id, cls.schoolID)
	if err != nil {
		return ClassReportSource{}, err
	}
	defer sRows.Close()

	type rawStudent struct {
		id  string
		row ClassStudentReportSource
	}
	raw := make([]rawStudent, 0)
	studentIDs := make([]string, 0)
	activeCount := 0
	alumniCount := 0
	for sRows.Next() {
		var rs rawStudent
		if err := sRows.Scan(
			&rs.id, &rs.row.MaskedName, &rs.row.Grade, &rs.row.Alumni,
			&rs.row.StarPoints, &rs.row.CurrentStreak,
			&rs.row.AttemptedSkills, &rs.row.MasteryCount, &rs.row.CompetentCount,
			&rs.row.BeginningCount, &rs.row.AvgMasteryPct,
		); err != nil {
			return ClassReportSource{}, err
		}
		if rs.row.Alumni {
			alumniCount++
		} else {
			activeCount++
		}
		rs.row.MaskedName = maskNameOrFallback(rs.row.MaskedName)
		studentIDs = append(studentIDs, rs.id)
		raw = append(raw, rs)
	}
	if err := sRows.Err(); err != nil {
		return ClassReportSource{}, err
	}

	weeklyCounts := make(map[string]int, len(studentIDs))
	if len(studentIDs) > 0 {
		wRows, err := s.pool.Query(ctx, `
			SELECT d.student_id::text, COUNT(DISTINCT d.local_date)::int
			FROM (
				SELECT scd.student_id, scd.local_date
				FROM streak_calendar_days scd
				JOIN subjects subj ON subj.id = scd.subject_id AND subj.code = 'math'
				WHERE scd.student_id = ANY($1::uuid[])
				  AND scd.status = 'COMPLETED'
				  AND scd.local_date BETWEEN $2::date AND $3::date
				UNION
				SELECT dos.student_id, dos.local_date
				FROM daily_orbit_sessions dos
				JOIN subjects subj ON subj.id = dos.subject_id AND subj.code = 'math'
				WHERE dos.student_id = ANY($1::uuid[])
				  AND dos.completed_at IS NOT NULL
				  AND dos.local_date BETWEEN $2::date AND $3::date
			) d
			GROUP BY d.student_id
		`, studentIDs, startDateStr, localDate)
		if err != nil {
			return ClassReportSource{}, err
		}
		defer wRows.Close()
		for wRows.Next() {
			var sid string
			var cnt int
			if err := wRows.Scan(&sid, &cnt); err != nil {
				return ClassReportSource{}, err
			}
			weeklyCounts[sid] = cnt
		}
		if err := wRows.Err(); err != nil {
			return ClassReportSource{}, err
		}
	}

	students := make([]ClassStudentReportSource, 0, len(raw))
	for _, rs := range raw {
		rs.row.WeeklyActiveDays = weeklyCounts[rs.id]
		students = append(students, rs.row)
	}

	heatmap, err := s.getClassHeatmapPG(ctx, actorID, role, classID, locale)
	if err != nil {
		return ClassReportSource{}, err
	}

	return ClassReportSource{
		SchoolName:       cls.schoolName,
		ClassName:        cls.name,
		Grade:            cls.grade,
		AcademicYear:     cls.academicYear,
		Timezone:         tz,
		LocalDate:        localDate,
		ActiveStudents:   activeCount,
		AlumniStudents:   alumniCount,
		HasWeeklyHistory: true,
		Students:         students,
		Heatmap:          heatmap,
	}, nil
}

func maskNameOrFallback(masked string) string {
	trimmed := strings.TrimSpace(masked)
	if trimmed == "" {
		return "Pilot P."
	}
	return trimmed
}
