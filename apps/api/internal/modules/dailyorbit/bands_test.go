package dailyorbit

import (
	"bytes"
	"context"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

var defaultCurricula = []string{"SINGAPORE_MOE", "HOTS_WHEEL"}

func TestTierBandsAddUp(t *testing.T) {
	for grade := 1; grade <= 6; grade++ {
		for _, tier := range allTiers {
			band, ok := tierBands[grade][tier]
			total := 0
			for _, n := range band.mix {
				total += n
			}
			if !ok || total != slotsPerDay || band.min > band.max {
				t.Errorf("grade %d %s: %+v", grade, tier, band)
			}
		}
	}
}

// The promise of the tiers, for a new student's curricula and for all of them:
// most questions are of the tier's levels and every tier is harder on average.
func TestTiersDeliverTheirLevels(t *testing.T) {
	const days, students = 30, 3
	for _, curricula := range [][]string{defaultCurricula, nil, {"SINGAPORE_MOE"}, {"KURIKULUM_MERDEKA"}, {"CAMBRIDGE_0096"}, {"HOTS_WHEEL"}, {"CHALLENGING_MATHS"}, {"EXPLORER_SERIES"}} {
		t.Run(fmt.Sprint(curricula), func(t *testing.T) {
			t.Parallel()
			for grade := 1; grade <= 6; grade++ {
				previous := 0.0
				for _, tier := range allTiers {
					band := bandFor(grade, tier)
					inside, sum, total := 0, 0, 0
					for n := range students {
						svc := NewService(nil, nil)
						prefs := studentPrefs{grade: grade, tier: tier, activeCurricula: curricula}
						for day := range days {
							sess, err := svc.getOrCreateSessionLocked(context.Background(), fmt.Sprintf("band-%d", n), &prefs, fmt.Sprintf("2026-12-%02d", day+1))
							if err != nil {
								t.Fatal(err)
							}
							for _, code := range slotTemplates(sess.slots) {
								level := templateMeta(t, code).Difficulty
								total++
								sum += level
								if level >= band.min && level <= band.max {
									inside++
								}
							}
						}
					}
					share, average := float64(inside)/float64(total), float64(sum)/float64(total)
					t.Logf("%v grade %d %-12s inside %.2f average %.2f", curricula, grade, tier, share, average)
					if share < 0.7 {
						t.Errorf("%v grade %d %s: only %.0f%% of the questions are of level %d-%d", curricula, grade, tier, share*100, band.min, band.max)
					}
					// Topic and history rules move the average of a small curriculum a
					// little, so its steps can be smaller.
					step := 0.1
					if len(curricula) == 1 {
						step = 0.02
					}
					if average < previous+step-1e-9 {
						t.Errorf("%v grade %d %s: average level %.2f is not above the tier before (%.2f)", curricula, grade, tier, average, previous)
					}
					previous = average
				}
			}
		})
	}
}

func TestSmallCurriculumIsFilledFromTheGrade(t *testing.T) {
	for _, curriculum := range []string{"HOTS_WHEEL", "CHALLENGING_MATHS", "EXPLORER_SERIES", "KURIKULUM_MERDEKA"} {
		for grade := 1; grade <= 6; grade++ {
			for _, tier := range allTiers {
				label := fmt.Sprintf("%s grade %d %s", curriculum, grade, tier)
				prefs := studentPrefs{grade: grade, tier: tier, activeCurricula: []string{curriculum}}
				svc, _ := varietyService("small", prefs)
				view, err := svc.GetToday(context.Background(), "small", grade, "Asia/Jakarta", "en")
				if err != nil {
					t.Fatal(err)
				}
				own := map[string]bool{}
				ownSkills := map[string]bool{}
				for _, tmpl := range templatesForPrefs(&prefs) {
					own[tmpl.Code] = true
					if tmpl.Difficulty >= bandFor(grade, tier).min {
						ownSkills[tmpl.SkillCode] = true
					}
				}
				kinds, ownShown := map[string]bool{}, 0
				for _, sl := range view.Slots {
					kinds[sl.Question.TemplateCode] = true
					if own[sl.Question.TemplateCode] {
						ownShown++
					}
				}
				if len(kinds) != slotsPerDay {
					t.Errorf("%s: %d kinds of question", label, len(kinds))
				}
				if view.CurriculaFilled != (ownShown < slotsPerDay) {
					t.Errorf("%s: curriculaFilled = %v with %d own questions", label, view.CurriculaFilled, ownShown)
				}
				// One place fewer where a third would make two tiers equally hard.
				if want := min(maxOwnExtra-1, len(ownSkills)); ownShown < want {
					t.Errorf("%s: shows %d questions of the curriculum, want at least %d", label, ownShown, want)
				}
			}
		}
	}
}

func TestElementaryAndMasterDifferInGrade1(t *testing.T) {
	day := func(tier Tier) (codes []string) {
		svc, _ := varietyService("twin", studentPrefs{grade: 1, tier: tier, activeCurricula: defaultCurricula})
		for _, tmpl := range todayMetas(t, svc, "twin", 1) {
			codes = append(codes, tmpl.Code)
		}
		return codes
	}
	master, same := day(TierMaster), 0
	for _, code := range day(TierElementary) {
		if slices.Contains(master, code) {
			same++
		}
	}
	if same > 2 {
		t.Fatalf("%d of 10 questions are the same", same)
	}
}

func TestPlacementStopsAtWhatItAsked(t *testing.T) {
	for _, tc := range []struct {
		correct, hardest int
		want             Tier
	}{{5, 3, TierAdvanced}, {5, 4, TierMaster}, {4, 5, TierAdvanced}, {3, 5, TierIntermediate}, {2, 5, TierElementary}} {
		if got := placementTier(tc.correct, tc.hardest); got != tc.want {
			t.Errorf("%d right, hardest level %d: %s, want %s", tc.correct, tc.hardest, got, tc.want)
		}
	}
	for grade, master := range map[int]bool{1: false, 3: true, 4: true, 5: true, 6: true} {
		for n := range 20 {
			_, hardest := placementProblems(fmt.Sprint("p", n), "en", &studentPrefs{grade: grade, tier: TierElementary, activeCurricula: defaultCurricula})
			if (placementTier(placementSize, hardest) == TierMaster) != master {
				t.Errorf("grade %d student %d: hardest question is level %d", grade, n, hardest)
			}
		}
	}
}

func TestFillingFromBelowIsLogged(t *testing.T) {
	var out bytes.Buffer
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&out, nil)))
	defer slog.SetDefault(before)
	picked := []mathengine.TemplateMeta{{Code: "a", Difficulty: 2}, {Code: "b", Difficulty: 3}, {}}
	logFilledFromBelow(&studentPrefs{grade: 2, tier: TierMaster}, bandFor(2, TierMaster), picked)
	if !strings.Contains(out.String(), "grade=2 tier=MASTER count=1") {
		t.Fatalf("log: %q", out.String())
	}
	out.Reset()
	logFilledFromBelow(&studentPrefs{grade: 2, tier: TierMaster}, bandFor(2, TierMaster), picked[1:])
	if out.Len() > 0 {
		t.Fatalf("logged without a reason: %q", out.String())
	}
}

func TestReplacementKeepsTheTopicLimit(t *testing.T) {
	for _, curriculum := range []string{"SINGAPORE_MOE", "HOTS_WHEEL"} {
		for grade := 1; grade <= 6; grade++ {
			for n := range 5 {
				id := fmt.Sprint(n)
				prefs := studentPrefs{grade: grade, tier: TierMaster, activeCurricula: []string{curriculum}}
				sess, err := NewService(nil, nil).getOrCreateSessionLocked(context.Background(), id, &prefs, "2026-12-31")
				if err != nil {
					t.Fatal(err)
				}
				for pos := range sess.slots {
					for _, mode := range []string{"easier", "harder", "topic"} {
						candidate, ok := pickReplacement(id, &prefs, sess, pos, mode)
						if !ok {
							continue
						}
						same := 1
						for i, sl := range sess.slots {
							if i != pos && templateMeta(t, sl.templateCode).TopicCode == candidate.TopicCode {
								same++
							}
						}
						if same > maxPerTopic {
							t.Errorf("%s grade %d student %s slot %d %s: %d questions from %s", curriculum, grade, id, pos+1, mode, same, candidate.TopicCode)
						}
					}
				}
			}
		}
	}
}
