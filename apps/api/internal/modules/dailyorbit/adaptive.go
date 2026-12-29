package dailyorbit

import (
	"context"
	"strings"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type skillEvidence struct {
	attempts, pct int
	due           bool
}

// Only read evidence when building a path. Reloading a saved path must never
// reroll its questions after a training attempt.
func (s *Service) loadSkills(ctx context.Context, id, date string, p *studentPrefs) error {
	if s.tx == nil {
		return nil
	}
	rows, err := s.tx.Query(ctx, `
 SELECT skill_code, recent_window_count, proficiency_pct, COALESCE(next_review_date <= $2::date, false)
 FROM training_skill_stats LEFT JOIN training_review_schedules USING(student_id,skill_code)
 WHERE student_id=$1::uuid AND recent_window_count > 0`, id, date)
	if err != nil {
		return err
	}
	defer rows.Close()
	p.skills = make(map[string]skillEvidence)
	for rows.Next() {
		var skill string
		var e skillEvidence
		if err := rows.Scan(&skill, &e.attempts, &e.pct, &e.due); err != nil {
			return err
		}
		p.skills[skill] = e
	}
	return rows.Err()
}

func skillPriority(stats map[string]skillEvidence) func(int, string) int {
	if len(stats) == 0 {
		return nil
	}
	const (
		weak = iota
		newSkill
		competent
		mastered
	)
	// Curriculum §4.3. Interleave draws so scarce topics are shared across groups.
	plan := [10]int{mastered, weak, newSkill, competent, weak, newSkill, weak, competent, newSkill, weak}
	return func(draw int, skill string) int {
		e := stats[skill]
		group := mastered
		switch {
		case e.attempts < 10:
			group = newSkill
		case e.pct < 60:
			group = weak
		case e.pct < 80:
			group = competent
		}
		// Reserve the review draw for a due skill, including one below mastery.
		if plan[draw] == mastered && e.due {
			return 0
		}
		if group != plan[draw] {
			return 2
		}
		if e.due {
			return 0
		}
		return 1
	}
}

func orbitHints(q mathengine.RenderedQuestion, locale string) []string {
	hints := make([]string, 0, 2)
	for _, h := range q.StagedHints {
		if h = strings.TrimSpace(h); h != "" && (len(hints) == 0 || h != hints[0]) {
			hints = append(hints, h)
		}
		if len(hints) == 2 {
			return hints
		}
	}
	if len(hints) == 0 {
		hints = append(hints, mathengine.LocaleText{EN: "What do you need to find? Look for the numbers or shapes that can help.", ID: "Apa yang perlu kamu cari? Temukan angka atau bentuk yang bisa membantumu."}.For(locale))
	}
	for _, h := range q.Hints {
		if h = strings.TrimSpace(h); h != "" && h != hints[0] {
			return append(hints, h)
		}
	}
	return append(hints, mathengine.LocaleText{EN: "Use the scratchpad to draw what you know. Mark the missing part with a question mark.", ID: "Gunakan papan coret untuk menggambar yang kamu ketahui. Tandai bagian yang belum diketahui dengan tanda tanya."}.For(locale))
}
