package dailyorbit

import (
	"context"
	"fmt"
	"os"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

var allTiers = []Tier{TierElementary, TierIntermediate, TierAdvanced, TierMaster}

var metaByCode = sync.OnceValue(func() map[string]mathengine.TemplateMeta {
	metas := map[string]mathengine.TemplateMeta{}
	for _, tmpl := range mathengine.Registry() {
		metas[tmpl.Code] = tmpl
	}
	return metas
})

func templateMeta(t *testing.T, code string) mathengine.TemplateMeta {
	t.Helper()
	tmpl, ok := metaByCode()[code]
	if !ok {
		t.Fatalf("unknown template %q", code)
	}
	return tmpl
}

// varietyService returns a service with a movable clock and one student.
func varietyService(studentID string, prefs studentPrefs) (*Service, *time.Time) {
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, timewindow.LoadLocationSafe("Asia/Jakarta"))
	svc := NewService(nil, nil)
	svc.nowClock = func() time.Time { return now }
	svc.prefs[studentID] = &prefs
	return svc, &now
}

func todayMetas(t *testing.T, svc *Service, studentID string, grade int) []mathengine.TemplateMeta {
	t.Helper()
	view, err := svc.GetToday(context.Background(), studentID, grade, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	out := make([]mathengine.TemplateMeta, len(view.Slots))
	for i, sl := range view.Slots {
		out[i] = templateMeta(t, sl.Question.TemplateCode)
	}
	return out
}

func TestDailyOrbitShowsEverySkillWithinTwoWeeks(t *testing.T) {
	for _, curricula := range [][]string{{"SINGAPORE_MOE", "HOTS_WHEEL"}, {"KURIKULUM_MERDEKA"}, {"CAMBRIDGE_0096"}} {
		for grade := 1; grade <= 6; grade++ {
			for _, tier := range allTiers {
				for n := 0; n < 3; n++ {
					studentID := fmt.Sprintf("two-weeks-%d", n)
					label := fmt.Sprintf("%v grade %d %s %s", curricula, grade, tier, studentID)
					prefs := studentPrefs{grade: grade, tier: tier, activeCurricula: curricula}
					svc := NewService(nil, nil)

					minLevel, maxLevel := tierLevels(tier)
					missing := map[string]bool{}
					for _, tmpl := range templatesForPrefs(&prefs) {
						if tmpl.Difficulty >= minLevel && tmpl.Difficulty <= maxLevel {
							missing[tmpl.SkillCode] = true
						}
					}
					for day := 0; day < 14; day++ {
						skills, topics := map[string]bool{}, map[string]int{}
						date := fmt.Sprintf("2026-12-%02d", day+1)
						sess, err := svc.getOrCreateSessionLocked(context.Background(), studentID, &prefs, date)
						if err != nil {
							t.Fatal(err)
						}
						previous := 0
						for i, code := range slotTemplates(sess.slots) {
							tmpl := templateMeta(t, code)
							if skills[tmpl.SkillCode] {
								t.Fatalf("%s day %d: skill %s comes twice", label, day, tmpl.SkillCode)
							}
							skills[tmpl.SkillCode] = true
							delete(missing, tmpl.SkillCode)
							if topics[tmpl.TopicCode]++; topics[tmpl.TopicCode] > 3 {
								t.Fatalf("%s day %d: more than 3 questions from %s", label, day, tmpl.TopicCode)
							}
							if previous > tmpl.Difficulty {
								t.Fatalf("%s day %d: level goes down at slot %d", label, day, i+1)
							}
							previous = tmpl.Difficulty
						}
					}
					if len(missing) > 0 {
						t.Errorf("%s: skills not seen in 14 days: %v", label, missing)
					}
				}
			}
		}
	}
}

// With the default settings of a new student a day has two questions per topic
// at most, nothing from the day before, and a harder end than start.
func TestDailyOrbitDefaultDays(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		studentID := fmt.Sprintf("default-%d", grade)
		svc, now := varietyService(studentID, studentPrefs{
			grade: grade, tier: TierIntermediate, activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"},
		})
		var yesterday []string
		repeated := 0
		for day := 0; day < 21; day++ {
			topics := map[string]int{}
			metas := todayMetas(t, svc, studentID, grade)
			var codes []string
			for _, tmpl := range metas {
				codes = append(codes, tmpl.Code)
				if slices.Contains(yesterday, tmpl.Code) {
					repeated++
				}
				if topics[tmpl.TopicCode]++; topics[tmpl.TopicCode] > 2 {
					t.Fatalf("grade %d day %d: more than 2 questions from %s", grade, day, tmpl.TopicCode)
				}
			}
			if metas[9].Difficulty <= metas[0].Difficulty {
				t.Errorf("grade %d day %d: slot 10 (level %d) is not harder than slot 1 (level %d)", grade, day, metas[9].Difficulty, metas[0].Difficulty)
			}
			yesterday = codes
			*now = now.AddDate(0, 0, 1)
		}
		// Grade 1 has few question types above level 1, so about one a day
		// returns there. All other grades have enough.
		if limit := map[int]int{1: 30}[grade]; repeated > limit {
			t.Errorf("grade %d: %d questions repeat the day before in 21 days, want at most %d", grade, repeated, limit)
		}
	}
}

func TestDailyOrbitDiffersBetweenStudentsAndStaysOnReload(t *testing.T) {
	prefs := studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"}}
	paths := map[string]bool{}
	for n := 0; n < 10; n++ {
		studentID := fmt.Sprintf("sibling-%d", n)
		svc, now := varietyService(studentID, prefs)
		first := getToday(t, svc, studentID)
		*now = now.Add(3 * time.Hour)
		again := getToday(t, svc, studentID)
		for i := range first.Slots {
			if first.Slots[i].Question.Stem != again.Slots[i].Question.Stem {
				t.Fatalf("slot %d changed on reload", i+1)
			}
		}
		paths[fmt.Sprint(slotTemplates(svc.sessions[studentID+":2026-12-01"].slots))] = true
	}
	if len(paths) < 9 {
		t.Fatalf("10 students share %d paths", len(paths))
	}
}

func TestSwitchingTierBackGivesTheSameQuestions(t *testing.T) {
	studentID := "switch"
	svc, _ := varietyService(studentID, studentPrefs{
		grade: 3, tier: TierElementary, activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"}, totalSP: 1000,
	})
	stems := func(view SessionView) (out []string) {
		for _, sl := range view.Slots {
			out = append(out, sl.Question.Stem)
		}
		return out
	}
	before := stems(getToday(t, svc, studentID))
	master, err := svc.SetTier(context.Background(), studentID, 3, "Asia/Jakarta", "en", TierMaster)
	if err != nil {
		t.Fatal(err)
	}
	if slices.Equal(before, stems(master)) {
		t.Fatal("Master shows the questions of Elementary")
	}
	back, err := svc.SetTier(context.Background(), studentID, 3, "Asia/Jakarta", "en", TierElementary)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(before, stems(back)) {
		t.Fatalf("switching back gave other questions:\n%q\n%q", before, stems(back))
	}
}

func TestSetTierKeepsAnsweredSlotsAndTheirSkills(t *testing.T) {
	studentID := "answered"
	svc, _ := varietyService(studentID, studentPrefs{
		grade: 4, tier: TierElementary, activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"}, totalSP: 1000,
	})
	ctx := context.Background()
	today := getToday(t, svc, studentID)
	for _, idx := range []int{1, 2, 7} {
		q := today.Slots[idx-1].Question
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if _, _, err := svc.SubmitAnswer(ctx, studentID, 4, "Asia/Jakarta", "en", idx, prob.Solution.CorrectAnswers, q.TemplateCode, q.Seed); err != nil {
			t.Fatal(err)
		}
	}
	view, err := svc.SetTier(ctx, studentID, 4, "Asia/Jakarta", "en", TierAdvanced)
	if err != nil {
		t.Fatal(err)
	}
	skills := map[string]bool{}
	for i, sl := range view.Slots {
		if slices.Contains([]int{1, 2, 7}, i+1) && sl.Question.Stem != today.Slots[i].Question.Stem {
			t.Fatalf("answered slot %d changed", i+1)
		}
		if skills[sl.Question.SkillCode] {
			t.Fatalf("skill %s comes twice after the tier change", sl.Question.SkillCode)
		}
		skills[sl.Question.SkillCode] = true
	}
}

// Three question types for ten slots: they repeat, but with other numbers.
func TestSmallCurriculumRepeatsWithOtherNumbers(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		for n := 0; n < 10; n++ {
			studentID := fmt.Sprintf("hots-%d", n)
			svc, _ := varietyService(studentID, studentPrefs{grade: grade, tier: TierElementary, activeCurricula: []string{"HOTS_WHEEL"}})
			seen := map[string]bool{}
			for _, sl := range getToday(t, svc, studentID).Slots {
				key := fmt.Sprint(sl.Question.TemplateCode, sl.Question.Stem)
				if seen[key] && sl.Question.Diagram == nil {
					t.Errorf("grade %d %s: slot %d repeats the question %q", grade, studentID, sl.Index, sl.Question.Stem)
				}
				seen[key] = true
			}
		}
	}
}

func TestChangeQuestionFollowsTheRequest(t *testing.T) {
	ctx := context.Background()
	curricula := []string{"KURIKULUM_MERDEKA"}
	for grade := 1; grade <= 6; grade++ {
		for _, tier := range allTiers {
			for _, mode := range []string{"easier", "harder", "topic"} {
				for _, slot := range []int{1, 7, 10} {
					studentID := fmt.Sprintf("change-%s-%d", mode, slot)
					label := fmt.Sprintf("grade %d %s %s slot %d", grade, tier, mode, slot)
					prefs := studentPrefs{grade: grade, tier: tier, activeCurricula: curricula}
					svc, _ := varietyService(studentID, prefs)
					pool := templatesForPrefs(&prefs)

					seen := map[string]bool{}
					for _, tmpl := range todayMetas(t, svc, studentID, grade) {
						seen[tmpl.SkillCode] = true
					}
					for change := 1; change <= MaxChangeQuestionsPerDay; change++ {
						before := todayMetas(t, svc, studentID, grade)[slot-1]
						view, _, err := svc.ChangeQuestion(ctx, studentID, grade, "Asia/Jakarta", "en", slot, mode)
						if err != nil {
							t.Fatalf("%s: %v", label, err)
						}
						after := templateMeta(t, view.Question.TemplateCode)
						if !slices.ContainsFunc(pool, func(m mathengine.TemplateMeta) bool { return m.Code == after.Code }) {
							t.Fatalf("%s: %s is outside the chosen curriculum", label, after.Code)
						}
						exists := func(ok func(mathengine.TemplateMeta) bool) bool { return slices.ContainsFunc(pool, ok) }
						switch mode {
						case "easier":
							if after.Difficulty > before.Difficulty ||
								(after.Difficulty == before.Difficulty && exists(func(m mathengine.TemplateMeta) bool { return m.Difficulty < before.Difficulty })) {
								t.Fatalf("%s: level %d became %d", label, before.Difficulty, after.Difficulty)
							}
						case "harder":
							if after.Difficulty < before.Difficulty ||
								(after.Difficulty == before.Difficulty && exists(func(m mathengine.TemplateMeta) bool { return m.Difficulty > before.Difficulty })) {
								t.Fatalf("%s: level %d became %d", label, before.Difficulty, after.Difficulty)
							}
						case "topic":
							if after.TopicCode == before.TopicCode {
								t.Fatalf("%s: topic %s did not change", label, before.TopicCode)
							}
						}
						// The pools of this curriculum have unused skills on
						// every level except the very small ones.
						unused := exists(func(m mathengine.TemplateMeta) bool {
							return m.Difficulty == after.Difficulty && !seen[m.SkillCode] && (mode != "topic" || m.TopicCode != before.TopicCode)
						})
						if seen[after.SkillCode] && unused {
							t.Fatalf("%s change %d: %s was already shown today", label, change, after.SkillCode)
						}
						seen[after.SkillCode] = true
					}
				}
			}
		}
	}
}

func TestDailyOrbitPGVariesAcrossDaysAndKeepsStartedPath(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	studentID := newTestStudent(t, pool)
	now := time.Date(2099, 3, 1, 10, 0, 0, 0, timewindow.LoadLocationSafe("Asia/Jakarta"))
	service := func() *Service { // a new instance each time, like after a restart
		svc := NewServiceWithPG(pool, nil, nil)
		svc.nowClock = func() time.Time { return now }
		return svc
	}

	// A path as the version before this one stored it: the first templates of
	// the grade, no "replaced" field.
	old := NewService(nil, nil).newSessionLocked(studentID, &studentPrefs{grade: 1, tier: TierElementary}, "2099-03-01", nil)
	for i, sl := range old.slots {
		sl.templateCode = mathengine.TemplatesForGrade(1)[i].Code
		sl.generatorVersion = mathengine.CurrentTemplateVersion(sl.templateCode)
	}
	if err := service().saveSessionPG(ctx, studentID, old); err != nil {
		t.Fatal(err)
	}
	started := getToday(t, service(), studentID)
	for i, sl := range started.Slots {
		if sl.Question.TemplateCode != old.slots[i].templateCode {
			t.Fatalf("slot %d of a started path changed to %s", i+1, sl.Question.TemplateCode)
		}
	}
	if _, _, err := service().ChangeQuestion(ctx, studentID, 1, "Asia/Jakarta", "en", 3, "topic"); err != nil {
		t.Fatal(err)
	}
	reloaded, err := service().loadSessionPG(ctx, studentID, "2099-03-01")
	if err != nil || !slices.Equal(reloaded.replaced, []string{old.slots[2].templateCode}) {
		t.Fatalf("swapped-out question not stored: %+v, %v", reloaded.replaced, err)
	}

	recent := [][]string{slotTemplates(reloaded.slots)}
	seen := map[string]bool{}
	for day := 1; day <= 12; day++ {
		now = now.AddDate(0, 0, 1)
		first := getToday(t, service(), studentID)
		var codes []string
		for i, sl := range getToday(t, service(), studentID).Slots {
			if sl.Question.Stem != first.Slots[i].Question.Stem {
				t.Fatalf("day %d slot %d changed on reload", day, i+1)
			}
			current, err := service().loadSessionPG(ctx, studentID, now.Format("2006-01-02"))
			if err != nil {
				t.Fatal(err)
			}
			code := current.slots[i].templateCode
			codes = append(codes, code)
			seen[code] = true
			if slices.Contains(recent[0], code) {
				t.Fatalf("day %d repeats %s from the day before", day, sl.Question.TemplateCode)
			}
		}
		stored, err := service().recentTemplatesPG(ctx, studentID, now.Format("2006-01-02"))
		if err != nil || fmt.Sprint(stored) != fmt.Sprint(recent) {
			t.Fatalf("day %d: stored history %v, want %v (%v)", day, stored, recent, err)
		}
		recent = append([][]string{codes}, recent...)
	}
	if want := len(mathengine.TemplatesForGrade(1)); len(seen) != want {
		t.Fatalf("saw %d of %d question types in 12 days", len(seen), want)
	}
}
