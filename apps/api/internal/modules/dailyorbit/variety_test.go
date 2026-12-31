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
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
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

					band := bandFor(grade, tier)
					missing := map[string]bool{}
					for _, tmpl := range templatesForPrefs(&prefs) {
						if tmpl.Difficulty >= band.min && tmpl.Difficulty <= band.max {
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

// A small curriculum never shows the same question twice in a day.
func TestSmallCurriculumDoesNotRepeatAQuestion(t *testing.T) {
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
	for grade := 1; grade <= 6; grade++ {
		for _, tier := range allTiers {
			for _, mode := range []string{"easier", "harder", "topic"} {
				for slot := 1; slot <= 10; slot++ {
					studentID := fmt.Sprintf("change-%d-%s-%s-%d", grade, tier, mode, slot)
					prefs := studentPrefs{grade: grade, tier: tier, activeCurricula: []string{"KURIKULUM_MERDEKA"}}
					svc, _ := varietyService(studentID, prefs)
					before, err := svc.GetToday(ctx, studentID, grade, "Asia/Jakarta", "en")
					if err != nil {
						t.Fatal(err)
					}
					current := templateMeta(t, before.Slots[slot-1].Question.TemplateCode)
					preview, available := before.Slots[slot-1].ReplacementOptions[mode]
					view, after, err := svc.ChangeQuestion(ctx, studentID, grade, "Asia/Jakarta", "en", slot, mode, before.Slots[slot-1].ReplacementTokens[mode])
					if !available {
						if err != ErrNoReplacementAvailable {
							t.Fatalf("%s: expected unavailable, got %v", studentID, err)
						}
						after, err = svc.GetToday(ctx, studentID, grade, "Asia/Jakarta", "en")
						if err != nil || after.ChangeQuestionUsed != before.ChangeQuestionUsed {
							t.Fatalf("%s: failed swap consumed a change", studentID)
						}
						continue
					}
					if err != nil {
						t.Fatalf("%s: %v", studentID, err)
					}
					selected := templateMeta(t, view.Question.TemplateCode)
					if !slices.ContainsFunc(templatesForPrefs(&prefs), func(m mathengine.TemplateMeta) bool { return m.Code == selected.Code }) {
						t.Fatalf("%s: outside curriculum", studentID)
					}
					for _, old := range before.Slots {
						if old.Question.TemplateCode == selected.Code {
							t.Fatalf("%s: duplicate %s", studentID, selected.Code)
						}
					}
					if (mode == "easier" && selected.Difficulty >= current.Difficulty) || (mode == "harder" && selected.Difficulty <= current.Difficulty) || (mode == "topic" && (selected.Difficulty != current.Difficulty || selected.TopicCode == current.TopicCode)) {
						t.Fatalf("%s: incorrect relation", studentID)
					}
					if view.RewardSP != preview || view.RewardSP != replacementReward(svc.sessions[studentID+":"+after.LocalDate].slots[slot-1], selected.Difficulty) || after.ChangeQuestionUsed != before.ChangeQuestionUsed+1 {
						t.Fatalf("%s: wrong reward or count", studentID)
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
	old, err := NewService(nil, nil).newSessionLocked(studentID, &studentPrefs{grade: 1, tier: TierElementary}, "2099-03-01", nil)
	if err != nil {
		t.Fatal(err)
	}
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
	if _, _, err := service().ChangeQuestion(ctx, studentID, 1, "Asia/Jakarta", "en", 3, "topic", started.Slots[2].ReplacementTokens["topic"]); err != nil {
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
		repeated := 0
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
				repeated++
			}
		}
		// Grade 1 has twelve kinds of level 1 in four topics, so one of them may
		// come back the next day.
		if repeated > 1 {
			t.Fatalf("day %d repeats %d questions from the day before", day, repeated)
		}
		stored, err := service().recentTemplatesPG(ctx, studentID, now.Format("2006-01-02"))
		if err != nil || fmt.Sprint(stored) != fmt.Sprint(recent) {
			t.Fatalf("day %d: stored history %v, want %v (%v)", day, stored, recent, err)
		}
		recent = append([][]string{codes}, recent...)
	}
	for _, tmpl := range mathengine.TemplatesForGrade(1) {
		if tmpl.Difficulty <= bandFor(1, TierElementary).max && !seen[tmpl.Code] {
			t.Errorf("%s did not come up in 12 days", tmpl.Code)
		}
	}
}

func TestReplacementRewardIsAwardedByServer(t *testing.T) {
	ctx := context.Background()
	prefs := studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"KURIKULUM_MERDEKA"}}
	for n := 0; n < 30; n++ {
		id := fmt.Sprintf("reward-%d", n)
		svc, _ := varietyService(id, prefs)
		ledger := economy.NewMemoryLedger()
		svc.ledger = ledger
		before, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
		if err != nil {
			t.Fatal(err)
		}
		for _, slot := range before.Slots[8:] {
			reward, ok := slot.ReplacementOptions["easier"]
			if !ok || reward >= slot.RewardSP {
				continue
			}
			replacement, _, err := svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", slot.Index, "easier", slot.ReplacementTokens["easier"])
			if err != nil {
				t.Fatal(err)
			}
			prob, ok := mathengine.GenerateByCode(replacement.Question.TemplateCode, replacement.Question.Seed, "en")
			if !ok {
				t.Fatal("replacement could not be generated")
			}
			answered, _, err := svc.SubmitAnswer(ctx, id, 1, "Asia/Jakarta", "en", slot.Index, prob.Solution.CorrectAnswers, replacement.Question.TemplateCode, replacement.Question.Seed)
			if err != nil {
				t.Fatal(err)
			}
			if answered.EarnedSP != reward {
				t.Fatalf("earned %d, previewed %d", answered.EarnedSP, reward)
			}
			receipt, err := ledger.Apply(ctx, economy.MutationRequest{StudentID: id, Currency: economy.CurrencySP, Delta: int64(reward), SourceType: "DAILY_ORBIT", SourceID: fmt.Sprintf("%s:q%d", before.LocalDate, slot.Index), IdempotencyKey: fmt.Sprintf("daily_orbit:%s:%s:q%d:sp", before.LocalDate, id, slot.Index)})
			if err != nil || !receipt.WasDuplicate || receipt.BalanceAfter != int64(reward) {
				t.Fatalf("ledger receipt: %+v %v", receipt, err)
			}
			return
		}
	}
	t.Fatal("no easier replacement with lower reward found")
}

func TestConcurrentChangeUsesPreviewOnce(t *testing.T) {
	ctx := context.Background()
	svc, _ := varietyService("concurrent-preview", studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"KURIKULUM_MERDEKA"}})
	before, err := svc.GetToday(ctx, "concurrent-preview", 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	var slot int
	var mode, token string
	for _, sl := range before.Slots {
		for m, v := range sl.ReplacementTokens {
			slot, mode, token = sl.Index, m, v
			break
		}
		if token != "" {
			break
		}
	}
	if token == "" {
		t.Fatal("no replacement available")
	}
	const n = 12
	results := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, err := svc.ChangeQuestion(ctx, "concurrent-preview", 1, "Asia/Jakarta", "en", slot, mode, token)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		} else if err != ErrQuestionReplaced && err != ErrNoReplacementAvailable {
			t.Fatalf("unexpected error: %v", err)
		}
	}
	after, err := svc.GetToday(ctx, "concurrent-preview", 1, "Asia/Jakarta", "en")
	if err != nil || successes != 1 || after.ChangeQuestionUsed != 1 {
		t.Fatalf("successes=%d changes=%d err=%v", successes, after.ChangeQuestionUsed, err)
	}
	if after.Slots[slot-1].RewardSP != before.Slots[slot-1].ReplacementOptions[mode] {
		t.Fatal("reward differs from preview")
	}
}

func TestRepickResetsChangedSlotReward(t *testing.T) {
	for _, kind := range []string{"tier", "curricula"} {
		t.Run(kind, func(t *testing.T) {
			ctx := context.Background()
			found := false
			for n := 0; n < 50 && !found; n++ {
				id := fmt.Sprintf("repick-%s-%d", kind, n)
				svc, _ := varietyService(id, studentPrefs{grade: 1, tier: TierElementary, totalSP: 100, activeCurricula: []string{"KURIKULUM_MERDEKA"}})
				before, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
				if err != nil {
					t.Fatal(err)
				}
				for _, slot := range before.Slots[8:] {
					token := slot.ReplacementTokens["easier"]
					if token == "" || slot.ReplacementOptions["easier"] >= slot.RewardSP {
						continue
					}
					swapped, _, err := svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", slot.Index, "easier", token)
					if err != nil {
						t.Fatal(err)
					}
					var after SessionView
					if kind == "tier" {
						after, err = svc.SetTier(ctx, id, 1, "Asia/Jakarta", "en", TierAdvanced)
					} else {
						after, err = svc.SetCurricula(ctx, id, 1, "Asia/Jakarta", "en", []string{"CAMBRIDGE_0096"})
					}
					if err != nil {
						t.Fatal(err)
					}
					repicked := after.Slots[slot.Index-1]
					if repicked.Question.TemplateCode == swapped.Question.TemplateCode {
						break
					}
					_, _, want := stageForIndex(slot.Index)
					if repicked.RewardSP != want {
						t.Fatalf("repicked reward %d, want %d", repicked.RewardSP, want)
					}
					found = true
					break
				}
			}
			if !found {
				t.Fatal("no suitable changed slot found")
			}
		})
	}
}

func TestThreeRealChangesThenLimit(t *testing.T) {
	ctx := context.Background()
	id := "three-changes"
	svc, _ := varietyService(id, studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"KURIKULUM_MERDEKA"}})
	for n := 0; n < 3; n++ {
		view, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
		if err != nil {
			t.Fatal(err)
		}
		changed := false
		for _, sl := range view.Slots {
			for mode, token := range sl.ReplacementTokens {
				_, _, err = svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", sl.Index, mode, token)
				if err != nil {
					t.Fatal(err)
				}
				changed = true
				break
			}
			if changed {
				break
			}
		}
		if !changed {
			t.Fatalf("no choice for change %d", n+1)
		}
	}
	if _, _, err := svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", 1, "topic", "stale"); err != ErrChangeLimitReached {
		t.Fatalf("got %v", err)
	}
}

func TestRepickExcludesReplacedTemplates(t *testing.T) {
	ctx := context.Background()
	id := "repick-excludes"
	svc, _ := varietyService(id, studentPrefs{grade: 1, tier: TierElementary, totalSP: 100, activeCurricula: []string{"KURIKULUM_MERDEKA"}})
	before, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	var old string
	for _, sl := range before.Slots {
		for mode, token := range sl.ReplacementTokens {
			old = sl.Question.TemplateCode
			_, _, err = svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", sl.Index, mode, token)
			if err != nil {
				t.Fatal(err)
			}
			break
		}
		if old != "" {
			break
		}
	}
	if old == "" {
		t.Fatal("no replacement")
	}
	for _, action := range []string{"tier", "curricula"} {
		var view SessionView
		if action == "tier" {
			view, err = svc.SetTier(ctx, id, 1, "Asia/Jakarta", "en", TierAdvanced)
		} else {
			view, err = svc.SetCurricula(ctx, id, 1, "Asia/Jakarta", "en", []string{"CAMBRIDGE_0096"})
		}
		if err != nil {
			t.Fatal(err)
		}
		for _, sl := range view.Slots {
			if sl.Question.TemplateCode == old {
				t.Fatalf("%s restored %s", action, old)
			}
		}
	}
}

func TestSetCurriculaAndSetTierRejectEmptyEligiblePool(t *testing.T) {
	ctx := context.Background()
	id := "empty-pool"
	start := []string{"SINGAPORE_MOE", "HOTS_WHEEL"}
	svc, _ := varietyService(id, studentPrefs{grade: 2, tier: TierElementary, totalSP: 100, activeCurricula: start})
	before, err := svc.GetToday(ctx, id, 2, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	sess := svc.sessions[id+":"+before.LocalDate]
	hots := &studentPrefs{grade: 2, tier: TierElementary, activeCurricula: []string{"HOTS_WHEEL"}}
	for _, tmpl := range allOf(orbitPool(hots)) {
		sess.replaced = append(sess.replaced, tmpl.Code)
	}
	questions := slotTemplates(sess.slots)
	if _, err := svc.SetCurricula(ctx, id, 2, "Asia/Jakarta", "en", []string{"HOTS_WHEEL"}); err != ErrNoEligibleQuestions {
		t.Fatalf("SetCurricula error = %v, want %v", err, ErrNoEligibleQuestions)
	}
	if !sameCurricula(svc.prefs[id].activeCurricula, start) {
		t.Fatalf("active curricula changed to %v", svc.prefs[id].activeCurricula)
	}
	if after := slotTemplates(sess.slots); !slices.Equal(after, questions) {
		t.Fatalf("questions changed from %v to %v", questions, after)
	}
	for _, tmpl := range templatesForPrefs(&studentPrefs{grade: 2, tier: TierElementary, activeCurricula: start}) {
		if !slices.Contains(sess.replaced, tmpl.Code) {
			sess.replaced = append(sess.replaced, tmpl.Code)
		}
	}
	questions = slotTemplates(sess.slots)
	if _, err := svc.SetTier(ctx, id, 2, "Asia/Jakarta", "en", TierAdvanced); err != ErrNoEligibleQuestions {
		t.Fatalf("SetTier error = %v, want %v", err, ErrNoEligibleQuestions)
	}
	if svc.prefs[id].tier != TierElementary || sess.tier != TierElementary {
		t.Fatalf("tier changed to %s/%s", svc.prefs[id].tier, sess.tier)
	}
	if after := slotTemplates(sess.slots); !slices.Equal(after, questions) {
		t.Fatalf("questions changed after SetTier from %v to %v", questions, after)
	}
}

func TestSettingsAllowExhaustedPoolWhenAllSlotsComplete(t *testing.T) {
	ctx := context.Background()
	id := "complete-empty-pool"
	start := []string{"SINGAPORE_MOE", "HOTS_WHEEL"}
	svc, _ := varietyService(id, studentPrefs{grade: 2, tier: TierElementary, totalSP: 100, activeCurricula: start})
	before, err := svc.GetToday(ctx, id, 2, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	sess := svc.sessions[id+":"+before.LocalDate]
	for _, tmpl := range templatesForPrefs(&studentPrefs{grade: 2, tier: TierElementary, activeCurricula: start}) {
		sess.replaced = append(sess.replaced, tmpl.Code)
	}
	for _, sl := range sess.slots {
		sl.status = SlotCorrect
	}
	questions := slotTemplates(sess.slots)
	view, err := svc.SetCurricula(ctx, id, 2, "Asia/Jakarta", "en", []string{"HOTS_WHEEL"})
	if err != nil {
		t.Fatalf("SetCurricula: %v", err)
	}
	if !sameCurricula(svc.prefs[id].activeCurricula, []string{"HOTS_WHEEL"}) {
		t.Fatalf("active curricula = %v", svc.prefs[id].activeCurricula)
	}
	if !slices.Equal(slotTemplates(sess.slots), questions) {
		t.Fatal("questions changed on curricula update after completion")
	}
	view, err = svc.SetTier(ctx, id, 2, "Asia/Jakarta", "en", TierAdvanced)
	if err != nil {
		t.Fatalf("SetTier: %v", err)
	}
	if svc.prefs[id].tier != TierAdvanced || sess.tier != TierAdvanced {
		t.Fatalf("tier = %s/%s", svc.prefs[id].tier, sess.tier)
	}
	if !slices.Equal(slotTemplates(sess.slots), questions) {
		t.Fatal("questions changed on tier update after completion")
	}
	for i, sl := range view.Slots {
		if sl.Question.TemplateCode != questions[i] {
			t.Fatalf("slot %d rendered %s, want %s", i+1, sl.Question.TemplateCode, questions[i])
		}
	}
}

func TestOtherSwapInvalidatesPreview(t *testing.T) {
	ctx := context.Background()
	id := "stale-other-slot"
	svc, _ := varietyService(id, studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"KURIKULUM_MERDEKA"}})
	before, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
	if err != nil {
		t.Fatal(err)
	}
	var first, second SlotView
	var firstMode, secondMode string
	for _, sl := range before.Slots {
		for mode := range sl.ReplacementTokens {
			if firstMode == "" {
				first, firstMode = sl, mode
			} else if sl.Index != first.Index {
				second, secondMode = sl, mode
			}
			break
		}
		if secondMode != "" {
			break
		}
	}
	if secondMode == "" {
		t.Fatal("need two choices")
	}
	_, _, err = svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", first.Index, firstMode, first.ReplacementTokens[firstMode])
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", second.Index, secondMode, second.ReplacementTokens[secondMode])
	if err != ErrQuestionReplaced && err != ErrNoReplacementAvailable {
		t.Fatalf("stale preview accepted: %v", err)
	}
	after, err := svc.GetToday(ctx, id, 1, "Asia/Jakarta", "en")
	if err != nil || after.ChangeQuestionUsed != 1 {
		t.Fatalf("changes=%d err=%v", after.ChangeQuestionUsed, err)
	}
}

func TestReplacementPrefersUnseenSkillsAndRecentHistory(t *testing.T) {
	prefs := studentPrefs{grade: 1, tier: TierElementary, activeCurricula: []string{"KURIKULUM_MERDEKA"}}
	found := false
	for n := 0; n < 100 && !found; n++ {
		id := fmt.Sprintf("history-choice-%d", n)
		svc, _ := varietyService(id, prefs)
		view, err := svc.GetToday(context.Background(), id, 1, "Asia/Jakarta", "en")
		if err != nil {
			t.Fatal(err)
		}
		sess := svc.sessions[id+":"+view.LocalDate]
		for i := range sess.slots {
			for _, mode := range []string{"easier", "harder", "topic"} {
				initial, ok := pickReplacement(id, &prefs, sess, i, mode)
				if !ok {
					continue
				}
				sess.recent = [][]string{{initial.Code}}
				next, ok := pickReplacement(id, &prefs, sess, i, mode)
				sess.recent = nil
				if !ok || next.Code == initial.Code || next.SkillCode == initial.SkillCode {
					continue
				}
				for j, sl := range sess.slots {
					if j != i && templateMeta(t, sl.templateCode).SkillCode == next.SkillCode {
						t.Fatalf("selected existing skill %s", next.SkillCode)
					}
				}
				found = true
				break
			}
			if found {
				break
			}
		}
	}
	if !found {
		t.Fatal("no suitable equally eligible history tie")
	}
}

func TestConcurrentChangePreviewPostgresInstances(t *testing.T) {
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
	id := newTestStudent(t, pool)
	now := time.Date(2099, 3, 1, 10, 0, 0, 0, timewindow.LoadLocationSafe("Asia/Jakarta"))
	service := func() *Service {
		svc := NewServiceWithPG(pool, nil, nil)
		svc.nowClock = func() time.Time { return now }
		return svc
	}
	before := getToday(t, service(), id)
	var slot SlotView
	var mode, token string
	for _, sl := range before.Slots {
		for m, v := range sl.ReplacementTokens {
			slot, mode, token = sl, m, v
			break
		}
		if token != "" {
			break
		}
	}
	if token == "" {
		t.Fatal("no replacement available")
	}
	const n = 8
	results := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		svc := service()
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, err := svc.ChangeQuestion(ctx, id, 1, "Asia/Jakarta", "en", slot.Index, mode, token)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		} else if err != ErrQuestionReplaced && err != ErrNoReplacementAvailable {
			t.Fatalf("unexpected error: %v", err)
		}
	}
	after := getToday(t, service(), id)
	if successes != 1 || after.ChangeQuestionUsed != 1 || after.Slots[slot.Index-1].RewardSP != slot.ReplacementOptions[mode] {
		t.Fatalf("successes=%d changes=%d reward=%d preview=%d", successes, after.ChangeQuestionUsed, after.Slots[slot.Index-1].RewardSP, slot.ReplacementOptions[mode])
	}
}

func allOf(own, others []mathengine.TemplateMeta) []mathengine.TemplateMeta {
	return slices.Concat(own, others)
}
