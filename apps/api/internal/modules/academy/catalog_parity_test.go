package academy

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type parityDoLearnRef struct {
	Stem         string `json:"stem"`
	Index        int    `json:"index"`
	QuestionID   string `json:"questionId"`
	TemplateCode string `json:"templateCode"`
	Seed         int64  `json:"seed"`
	Grade        int    `json:"grade"`
	SkillCode    string `json:"skillCode"`
}

type paritySelfCheck struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

type parityLessonDetail struct {
	Code              string             `json:"code"`
	TopicCode         string             `json:"topicCode"`
	Title             string             `json:"title"`
	AgeBand           string             `json:"ageBand"`
	SkillCode         string             `json:"skillCode"`
	StoryVideoTitle   string             `json:"storyVideoTitle"`
	ConceptVideoTitle string             `json:"conceptVideoTitle"`
	DoAndLearn        []parityDoLearnRef `json:"doAndLearn"`
	SelfCheck         []paritySelfCheck  `json:"selfCheck"`
}

type paritySnapshot struct {
	TopicsByLocale  map[string][]TopicSummary       `json:"topicsByLocale"`
	LessonsByLocale map[string][]parityLessonDetail `json:"lessonsByLocale"`
	SkillToLesson   map[string]string               `json:"skillToLesson"`
}

func captureParitySnapshot(t *testing.T, svc *Service, baselineSkills map[string]string) paritySnapshot {
	t.Helper()
	ctx := context.Background()

	snap := paritySnapshot{
		TopicsByLocale:  make(map[string][]TopicSummary, 2),
		LessonsByLocale: make(map[string][]parityLessonDetail, 2),
		SkillToLesson:   make(map[string]string, len(baselineSkills)),
	}

	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "parity-student", 0, locale)
		if err != nil {
			t.Fatalf("ListTopics(%s): %v", locale, err)
		}
		snap.TopicsByLocale[locale] = topics

		var details []parityLessonDetail
		for _, tp := range topics {
			for _, ls := range tp.Lessons {
				d, err := svc.GetLesson(ctx, "parity-student", ls.Code, locale)
				if err != nil {
					t.Fatalf("GetLesson(%s, %s): %v", ls.Code, locale, err)
				}
				refs := make([]parityDoLearnRef, len(d.DoAndLearn))
				for i, q := range d.DoAndLearn {
					refs[i] = parityDoLearnRef{
						Stem:         q.Question.Stem,
						Index:        q.Index,
						QuestionID:   q.Question.ID,
						TemplateCode: q.Question.TemplateCode,
						Seed:         q.Question.Seed,
						Grade:        q.Question.Grade,
						SkillCode:    q.Question.SkillCode,
					}
				}
				checks := make([]paritySelfCheck, len(d.SelfCheck))
				for i, sc := range d.SelfCheck {
					checks[i] = paritySelfCheck{Key: sc.Key, Label: sc.Label}
				}
				details = append(details, parityLessonDetail{
					Code:              d.Code,
					TopicCode:         d.TopicCode,
					Title:             d.Title,
					AgeBand:           d.AgeBand,
					SkillCode:         d.SkillCode,
					StoryVideoTitle:   d.StoryVideoTitle,
					ConceptVideoTitle: d.ConceptVideoTitle,
					DoAndLearn:        refs,
					SelfCheck:         checks,
				})
			}
		}
		snap.LessonsByLocale[locale] = details
	}

	for sk := range baselineSkills {
		snap.SkillToLesson[sk] = LessonCodeForSkill(sk)
	}

	return snap
}

// checkCatalogPreservesBaseline verifies that every pre-change topic, lesson summary,
// lesson detail, and skill-to-lesson mapping remains present in the same relative order
// with unchanged captured fields and keys, allowing new topics, lessons and skills.
// Media URLs, caption URLs and YouTube IDs come from a separate overlay and
// are deliberately excluded from this catalog baseline.
func checkCatalogPreservesBaseline(got, want paritySnapshot) error {
	for _, locale := range []string{"en", "id"} {
		wantTopics, ok := want.TopicsByLocale[locale]
		if !ok {
			return fmt.Errorf("baseline missing locale %q topics", locale)
		}
		gotTopics, ok := got.TopicsByLocale[locale]
		if !ok {
			return fmt.Errorf("locale %s: missing topics", locale)
		}

		ti := 0
		for wi, wt := range wantTopics {
			found := -1
			for ti < len(gotTopics) {
				if gotTopics[ti].Code == wt.Code {
					found = ti
					ti++
					break
				}
				ti++
			}
			if found < 0 {
				return fmt.Errorf("locale %s: baseline topic[%d] %q missing or out of relative order", locale, wi, wt.Code)
			}
			gt := gotTopics[found]
			if gt.Grade != wt.Grade || gt.Title != wt.Title || gt.AgeBand != wt.AgeBand || gt.ScrollsEarned != wt.ScrollsEarned {
				return fmt.Errorf("locale %s: topic %q metadata changed:\ngot:  grade=%d title=%q ageBand=%q scrollsEarned=%d\nwant: grade=%d title=%q ageBand=%q scrollsEarned=%d",
					locale, wt.Code,
					gt.Grade, gt.Title, gt.AgeBand, gt.ScrollsEarned,
					wt.Grade, wt.Title, wt.AgeBand, wt.ScrollsEarned)
			}
			if gt.TotalScrolls < wt.TotalScrolls {
				return fmt.Errorf("locale %s: topic %q totalScrolls regressed: got=%d want>=%d", locale, wt.Code, gt.TotalScrolls, wt.TotalScrolls)
			}

			li := 0
			for wli, wl := range wt.Lessons {
				foundLesson := -1
				for li < len(gt.Lessons) {
					if gt.Lessons[li].Code == wl.Code {
						foundLesson = li
						li++
						break
					}
					li++
				}
				if foundLesson < 0 {
					return fmt.Errorf("locale %s: topic %q baseline lesson[%d] %q missing or out of relative order", locale, wt.Code, wli, wl.Code)
				}
				if !reflect.DeepEqual(gt.Lessons[foundLesson], wl) {
					return fmt.Errorf("locale %s: topic %q lesson %q summary changed:\ngot:  %+v\nwant: %+v",
						locale, wt.Code, wl.Code, gt.Lessons[foundLesson], wl)
				}
			}
		}

		wantLessons, ok := want.LessonsByLocale[locale]
		if !ok {
			return fmt.Errorf("baseline missing locale %q lessons", locale)
		}
		gotLessons, ok := got.LessonsByLocale[locale]
		if !ok {
			return fmt.Errorf("locale %s: missing lessons", locale)
		}
		di := 0
		for wi, wd := range wantLessons {
			found := -1
			for di < len(gotLessons) {
				if gotLessons[di].Code == wd.Code {
					found = di
					di++
					break
				}
				di++
			}
			if found < 0 {
				return fmt.Errorf("locale %s: baseline lesson detail[%d] %q missing or out of relative order", locale, wi, wd.Code)
			}
			if !reflect.DeepEqual(gotLessons[found], wd) {
				return fmt.Errorf("locale %s: lesson detail %q changed:\ngot:  %+v\nwant: %+v",
					locale, wd.Code, gotLessons[found], wd)
			}
		}
	}

	skills := make([]string, 0, len(want.SkillToLesson))
	for sk := range want.SkillToLesson {
		skills = append(skills, sk)
	}
	sort.Strings(skills)
	for _, sk := range skills {
		wantCode := want.SkillToLesson[sk]
		if gotCode, ok := got.SkillToLesson[sk]; !ok || gotCode != wantCode {
			return fmt.Errorf("LessonCodeForSkill(%q) changed: got=%q (present=%v) want=%q", sk, gotCode, ok, wantCode)
		}
	}
	return nil
}

func loadPrechangeSnapshot(t *testing.T) paritySnapshot {
	t.Helper()
	snapshotPath := filepath.Join("testdata", "prechange_parity_snapshot.json")
	raw, err := os.ReadFile(snapshotPath)
	if err != nil {
		t.Fatalf("read parity snapshot %s: %v", snapshotPath, err)
	}
	var want paritySnapshot
	if err := json.Unmarshal(raw, &want); err != nil {
		t.Fatalf("parse parity snapshot: %v", err)
	}
	return want
}

func cloneParitySnapshot(t *testing.T, src paritySnapshot) paritySnapshot {
	t.Helper()
	raw, err := json.Marshal(src)
	if err != nil {
		t.Fatal(err)
	}
	var dst paritySnapshot
	if err := json.Unmarshal(raw, &dst); err != nil {
		t.Fatal(err)
	}
	return dst
}

var pr149WidenedTemplates = map[string]bool{
	"g2_3d_shapes_faces":         true,
	"g3_parallel_perp_mcq":       true,
	"g5_quad_properties_mcq":     true,
	"g6_3d_nets_mcq":             true,
	"g6_quarter_circle_area":     true,
	"g2_unit_fraction_mcq":       true,
	"g3_compare_unlike_frac_mcq": true,
	"g4_symmetry_lines_mcq":      true,
	"g4_hots_make_list":          true,
	"g6_circle_area":             true,
	"g6_semicircle_perimeter":    true,
	"g1_shapes_identify":         true,
	"g1_shapes_sides_corners":    true,
	"g3_hots_simplify":           true,
	"g6_circle_circumference":    true,
	"g6_speed_average_trip":      true,
	"g6_pie_chart_read":          true,
	"g5_sub_unlike_fractions":    true,
	"g6_ratio_age_diff":          true,
	"g4_lcm_gcf":                 true,
	"g4_common_factors_count":    true,
	"g4_prime_composite_mcq":     true,
	"g5_fraction_add_unlike":     true,
	"g5_hots_simplify":           true,
	"g6_fraction_divide":         true,
	"g6_composite_angles":        true,
	"g6_percent_change":          true,
	"g5_three_part_ratio":        true,
	"g5_cube_volume":             true,
	"g6_ratio_before_after":      true,
	"g1_equal_groups_mul":        true,
	"g2_hots_make_list":          true,
	"g3_area_square":             true,
	"g1_skip_count_5":            true,
	"g1_doubles_within_20":       true,
	"g1_number_bonds_10":         true,
	"g1_money_coins_total":       true,
	"g1_pictograph_read":         true,
	"g2_scaled_pictograph":       true,
	"g3_bar_chart_read":          true,
}

func seedLegacyStudentProgress(svc *Service, studentID string) {
	progMap := make(map[string]*lessonProgress, len(svc.lessons))
	for _, l := range svc.lessons {
		gv := mathengine.CurrentTemplateVersion(l.templateCode)
		if pr149WidenedTemplates[l.templateCode] {
			gv--
		}
		if l.templateCode == "g3_bar_chart_read" {
			gv = 1 // widened twice since the snapshot
		}
		progMap[l.code] = &lessonProgress{
			generatorVersion:   gv,
			seedVersion:        0,
			drafts:             make(map[int]map[string]string),
			draftUpdatedAt:     make(map[int]int64),
			solved:             make(map[int]bool),
			lastWrong:          make(map[int]bool),
			selfChecked:        make(map[string]bool),
			selfCheckUpdatedAt: make(map[string]int64),
		}
	}
	svc.progress[studentID] = progMap
}

func newLegacyParityService(t *testing.T, studentID string) *Service {
	t.Helper()
	svc := NewService(nil)
	seedLegacyStudentProgress(svc, studentID)
	return svc
}

func checkFreshCatalogPreservesMetadata(got, want paritySnapshot) error {
	for _, locale := range []string{"en", "id"} {
		wantTopics, ok := want.TopicsByLocale[locale]
		if !ok {
			return fmt.Errorf("baseline missing locale %q topics", locale)
		}
		gotTopics, ok := got.TopicsByLocale[locale]
		if !ok {
			return fmt.Errorf("locale %s: missing topics", locale)
		}

		ti := 0
		for wi, wt := range wantTopics {
			found := -1
			for ti < len(gotTopics) {
				if gotTopics[ti].Code == wt.Code {
					found = ti
					ti++
					break
				}
				ti++
			}
			if found < 0 {
				return fmt.Errorf("locale %s: baseline topic[%d] %q missing or out of relative order", locale, wi, wt.Code)
			}
			gt := gotTopics[found]
			if gt.Grade != wt.Grade || gt.Title != wt.Title || gt.AgeBand != wt.AgeBand || gt.ScrollsEarned != wt.ScrollsEarned {
				return fmt.Errorf("locale %s: topic %q metadata changed", locale, wt.Code)
			}
			if gt.TotalScrolls < wt.TotalScrolls {
				return fmt.Errorf("locale %s: topic %q totalScrolls regressed: got=%d want>=%d", locale, wt.Code, gt.TotalScrolls, wt.TotalScrolls)
			}
			li := 0
			for wli, wl := range wt.Lessons {
				foundLesson := -1
				for li < len(gt.Lessons) {
					if gt.Lessons[li].Code == wl.Code {
						foundLesson = li
						li++
						break
					}
					li++
				}
				if foundLesson < 0 {
					return fmt.Errorf("locale %s: topic %q baseline lesson[%d] %q missing or out of relative order", locale, wt.Code, wli, wl.Code)
				}
				if !reflect.DeepEqual(gt.Lessons[foundLesson], wl) {
					return fmt.Errorf("locale %s: topic %q lesson %q summary changed", locale, wt.Code, wl.Code)
				}
			}
		}

		wantLessons := want.LessonsByLocale[locale]
		gotLessons := got.LessonsByLocale[locale]
		di := 0
		for wi, wd := range wantLessons {
			found := -1
			for di < len(gotLessons) {
				if gotLessons[di].Code == wd.Code {
					found = di
					di++
					break
				}
				di++
			}
			if found < 0 {
				return fmt.Errorf("locale %s: baseline lesson detail[%d] %q missing or out of relative order", locale, wi, wd.Code)
			}
			gd := gotLessons[found]
			if gd.Code != wd.Code || gd.TopicCode != wd.TopicCode || gd.Title != wd.Title ||
				gd.AgeBand != wd.AgeBand || gd.SkillCode != wd.SkillCode ||
				gd.StoryVideoTitle != wd.StoryVideoTitle || gd.ConceptVideoTitle != wd.ConceptVideoTitle ||
				!reflect.DeepEqual(gd.SelfCheck, wd.SelfCheck) {
				return fmt.Errorf("locale %s: lesson %q metadata changed:\ngot:  %+v\nwant: %+v", locale, wd.Code, gd, wd)
			}
			if len(gd.DoAndLearn) != 4 {
				return fmt.Errorf("locale %s: lesson %q has %d Do & Learn questions, want 4", locale, wd.Code, len(gd.DoAndLearn))
			}
			seenIDs := make(map[string]bool, len(gd.DoAndLearn))
			for _, q := range gd.DoAndLearn {
				if seenIDs[q.QuestionID] {
					return fmt.Errorf("locale %s: lesson %q has duplicate Do & Learn question ID %q", locale, wd.Code, q.QuestionID)
				}
				seenIDs[q.QuestionID] = true
			}
		}
	}

	for sk, wantCode := range want.SkillToLesson {
		if gotCode, ok := got.SkillToLesson[sk]; !ok || gotCode != wantCode {
			return fmt.Errorf("LessonCodeForSkill(%q) changed: got=%q (present=%v) want=%q", sk, gotCode, ok, wantCode)
		}
	}
	return nil
}

func TestCatalogMatchesPrechangeParitySnapshot(t *testing.T) {
	want := loadPrechangeSnapshot(t)

	t.Run("legacy student preserves original baseline verbatim", func(t *testing.T) {
		gotLegacy := captureParitySnapshot(t, newLegacyParityService(t, "parity-student"), want.SkillToLesson)
		if err := checkCatalogPreservesBaseline(gotLegacy, want); err != nil {
			t.Fatal(err)
		}
	})

	t.Run("fresh student preserves metadata and yields 4 distinct Do & Learn questions", func(t *testing.T) {
		svc := NewService(nil)
		gotFresh := captureParitySnapshot(t, svc, want.SkillToLesson)
		if err := checkFreshCatalogPreservesMetadata(gotFresh, want); err != nil {
			t.Fatal(err)
		}
		for _, l := range svc.lessons {
			if p := svc.progress["parity-student"][l.code]; p == nil || p.seedVersion != currentLessonSeedVersion {
				t.Fatalf("fresh student lesson %q seedVersion mismatch: %+v", l.code, p)
			}
		}
	})
}

func TestParityBaselineAllowsAdditiveChangesAndRejectsRegressions(t *testing.T) {
	want := loadPrechangeSnapshot(t)

	t.Run("positive additive topic lesson and future skill", func(t *testing.T) {
		got := cloneParitySnapshot(t, want)
		for _, locale := range []string{"en", "id"} {
			// Append a new lesson to an existing topic.
			got.TopicsByLocale[locale][0].TotalScrolls++
			got.TopicsByLocale[locale][0].Lessons = append(got.TopicsByLocale[locale][0].Lessons, LessonSummary{
				Code:      "g1-wn-l99",
				Title:     "Additive Lesson",
				AgeBand:   "6-8",
				SkillCode: "num-add-within-20",
			})
			// Append a 7th Grade 1 topic.
			got.TopicsByLocale[locale] = append(got.TopicsByLocale[locale], TopicSummary{
				Code:         "g1-bonus-review",
				Grade:        1,
				Title:        "Bonus Review",
				AgeBand:      "6-8",
				TotalScrolls: 1,
				Lessons: []LessonSummary{{
					Code:      "g1-br-l1",
					Title:     "Extra Bonds",
					AgeBand:   "6-8",
					SkillCode: "num-add-within-20",
				}},
			})
			got.LessonsByLocale[locale] = append(got.LessonsByLocale[locale], parityLessonDetail{
				Code:      "g1-br-l1",
				TopicCode: "g1-bonus-review",
				Title:     "Extra Bonds",
				AgeBand:   "6-8",
				SkillCode: "num-add-within-20",
			})
		}
		// Add a future skill not present in the frozen baseline.
		got.SkillToLesson["num-future-skill-g1"] = "g1-br-l1"

		if err := checkCatalogPreservesBaseline(got, want); err != nil {
			t.Fatalf("expected additive changes to pass baseline check, got: %v", err)
		}
	})

	cases := []struct {
		name    string
		mutate  func(got *paritySnapshot)
		wantSub string
	}{
		{
			name: "changed Indonesian question prompt",
			mutate: func(got *paritySnapshot) {
				got.LessonsByLocale["id"][0].DoAndLearn[0].Stem = "Berapa jumlah bintang?"
			},
			wantSub: "lesson detail",
		},
		{
			name: "missing legacy topic",
			mutate: func(got *paritySnapshot) {
				got.TopicsByLocale["en"] = got.TopicsByLocale["en"][1:]
			},
			wantSub: "missing or out of relative order",
		},
		{
			name: "reordered legacy topics",
			mutate: func(got *paritySnapshot) {
				ts := got.TopicsByLocale["en"]
				ts[0], ts[1] = ts[1], ts[0]
			},
			wantSub: "out of relative order",
		},
		{
			name: "changed legacy topic title",
			mutate: func(got *paritySnapshot) {
				got.TopicsByLocale["id"][0].Title = "Changed Title"
			},
			wantSub: "metadata changed",
		},
		{
			name: "regressed topic totalScrolls",
			mutate: func(got *paritySnapshot) {
				got.TopicsByLocale["en"][0].TotalScrolls--
			},
			wantSub: "totalScrolls regressed",
		},
		{
			name: "missing legacy lesson summary",
			mutate: func(got *paritySnapshot) {
				got.TopicsByLocale["en"][0].Lessons = got.TopicsByLocale["en"][0].Lessons[1:]
			},
			wantSub: "baseline lesson[0]",
		},
		{
			name: "reordered legacy lesson summaries",
			mutate: func(got *paritySnapshot) {
				ls := got.TopicsByLocale["en"][0].Lessons
				ls[0], ls[1] = ls[1], ls[0]
			},
			wantSub: "out of relative order",
		},
		{
			name: "changed legacy lesson summary",
			mutate: func(got *paritySnapshot) {
				got.TopicsByLocale["en"][0].Lessons[0].SkillCode = "other-skill"
			},
			wantSub: "summary changed",
		},
		{
			name: "missing legacy lesson detail",
			mutate: func(got *paritySnapshot) {
				got.LessonsByLocale["id"] = got.LessonsByLocale["id"][1:]
			},
			wantSub: "lesson detail[0]",
		},
		{
			name: "reordered legacy lesson details",
			mutate: func(got *paritySnapshot) {
				ds := got.LessonsByLocale["en"]
				ds[0], ds[1] = ds[1], ds[0]
			},
			wantSub: "out of relative order",
		},
		{
			name: "changed legacy lesson self-check key",
			mutate: func(got *paritySnapshot) {
				got.LessonsByLocale["en"][0].SelfCheck[0].Key = "renamed_key"
			},
			wantSub: "lesson detail",
		},
		{
			name: "changed legacy skill mapping",
			mutate: func(got *paritySnapshot) {
				got.SkillToLesson["num-add-within-20"] = "g1-other-l1"
			},
			wantSub: "num-add-within-20",
		},
		{
			name: "missing locale",
			mutate: func(got *paritySnapshot) {
				delete(got.TopicsByLocale, "id")
			},
			wantSub: "missing topics",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := cloneParitySnapshot(t, want)
			tc.mutate(&got)
			err := checkCatalogPreservesBaseline(got, want)
			if err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
			if !strings.Contains(err.Error(), tc.wantSub) {
				t.Fatalf("error %q missing expected substring %q", err.Error(), tc.wantSub)
			}
		})
	}
}

func TestServiceSupportsSeventhTopicWithSecondaryTemplate(t *testing.T) {
	want := loadPrechangeSnapshot(t)
	topics, lessons := buildCatalog()
	beforeG1 := 0
	for _, tp := range topics {
		if tp.grade == 1 {
			beforeG1++
		}
	}
	topics = append(topics, topicDef{
		code:    "g1-test-seventh-topic",
		grade:   1,
		ageBand: "6-8",
		title:   mathengine.LocaleText{EN: "Bonus Number Review", ID: "Ulasan Bilangan Bonus"},
	})
	lessons = append(lessons, lessonDef{
		code:         "g1-tst-l1",
		topicCode:    "g1-test-seventh-topic",
		grade:        1,
		ageBand:      "6-8",
		templateCode: "g1_number_bonds_10",
		skillCode:    "num-add-within-20",
		title:        mathengine.LocaleText{EN: "Extra Number Bonds Practice", ID: "Latihan Pasangan Bilangan Tambahan"},
		storyVideo:   mathengine.LocaleText{EN: "Bonus Stars Story", ID: "Cerita Bintang Bonus"},
		conceptVideo: mathengine.LocaleText{EN: "Number Bonds Recap", ID: "Rangkuman Pasangan Bilangan"},
		selfCheck: []selfCheckDef{
			{key: "g1_tst_bonds", text: mathengine.LocaleText{EN: "I can review number bonds to 10.", ID: "Saya bisa mengulang pasangan bilangan 10."}},
		},
	})

	store := newMemoryStore()
	ledger := &recordingLedger{}
	svc := &Service{
		ledger:   ledger,
		store:    store,
		loaded:   make(map[string]bool),
		topics:   topics,
		lessons:  applyLessonMedia(lessons),
		progress: make(map[string]map[string]*lessonProgress),
	}

	// Fresh student preserves baseline metadata in order with 4 distinct Do & Learn questions;
	// legacy student (seedVersion=0, pre-PR-#149 generatorVersion) preserves the original baseline verbatim.
	got := captureParitySnapshot(t, svc, want.SkillToLesson)
	if err := checkFreshCatalogPreservesMetadata(got, want); err != nil {
		t.Fatalf("7th-topic catalog broke fresh metadata compatibility: %v", err)
	}
	legacySvc := &Service{
		ledger:   ledger,
		store:    newMemoryStore(),
		loaded:   make(map[string]bool),
		topics:   topics,
		lessons:  applyLessonMedia(lessons),
		progress: make(map[string]map[string]*lessonProgress),
	}
	seedLegacyStudentProgress(legacySvc, "parity-student")
	gotLegacy := captureParitySnapshot(t, legacySvc, want.SkillToLesson)
	if err := checkCatalogPreservesBaseline(gotLegacy, want); err != nil {
		t.Fatalf("7th-topic catalog broke legacy baseline compatibility: %v", err)
	}

	ctx := context.Background()
	const studentID = "99999999-9999-9999-9999-999999999999"

	g1Topics, err := svc.ListTopics(ctx, studentID, 1, "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(g1Topics) != beforeG1+1 {
		t.Fatalf("expected %d Grade 1 topics, got %d", beforeG1+1, len(g1Topics))
	}
	last := g1Topics[len(g1Topics)-1]
	if last.Code != "g1-test-seventh-topic" || last.TotalScrolls != 1 || len(last.Lessons) != 1 || last.Lessons[0].Code != "g1-tst-l1" {
		t.Fatalf("unexpected added topic summary: %+v", last)
	}

	// Canonical mapping for num-add-within-20 remains the first lesson.
	if gotCanonical := LessonCodeForSkill("num-add-within-20"); gotCanonical != "g1-wn-l1" {
		t.Fatalf("expected canonical LessonCodeForSkill(num-add-within-20)=g1-wn-l1, got %q", gotCanonical)
	}

	// Exercise SaveDraft, CheckAnswer (4/4 -> Star Scroll), and ToggleSelfCheck (100%).
	if _, err := svc.SaveDraft(ctx, studentID, "g1-tst-l1", "en", 1, map[string]string{"answer": "4"}); err != nil {
		t.Fatal(err)
	}
	detail, err := svc.GetLesson(ctx, studentID, "g1-tst-l1", "id")
	if err != nil {
		t.Fatal(err)
	}
	if detail.Title != "Latihan Pasangan Bilangan Tambahan" || detail.DoAndLearn[0].DraftAnswer["answer"] != "4" {
		t.Fatalf("unexpected added-topic lesson detail: title=%q draft=%v", detail.Title, detail.DoAndLearn[0].DraftAnswer)
	}
	for _, q := range detail.DoAndLearn {
		prob, ok := mathengine.GenerateByCode(q.Question.TemplateCode, q.Question.Seed, "en")
		if !ok {
			t.Fatalf("secondary template %s failed to generate", q.Question.TemplateCode)
		}
		if _, detail, err = svc.CheckAnswer(ctx, studentID, "g1-tst-l1", "en", q.Index, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("CheckAnswer q%d failed: %v", q.Index, err)
		}
	}
	if !detail.ScrollEarned || ledger.scrolls() != 1 {
		t.Fatalf("expected 1 Star Scroll on added-topic lesson, earned=%v ledger=%d", detail.ScrollEarned, ledger.scrolls())
	}
	detail, err = svc.ToggleSelfCheck(ctx, studentID, "g1-tst-l1", "g1_tst_bonds", true, "en")
	if err != nil || detail.CompletionPct != 100 {
		t.Fatalf("expected 100%% completion on added-topic lesson, pct=%d err=%v", detail.CompletionPct, err)
	}
}

func TestPersistedDraftAndScrollLoadUnderOriginalKeys(t *testing.T) {
	const studentID = "77777777-7777-7777-7777-777777777777"
	ctx := context.Background()
	store := newMemoryStore()

	// Seed raw persisted state matching original keys produced before catalog generation.
	legacyState := academyState{
		Lessons: map[string]lessonProgressDTO{
			"g1-wn-l1": {
				Drafts:             map[int]map[string]string{1: {"answer": "12"}},
				DraftUpdatedAt:     map[int]int64{1: 1000},
				Solved:             map[int]bool{1: true, 2: true, 3: true, 4: true},
				SelfChecked:        map[string]bool{"count_20": true},
				SelfCheckUpdatedAt: map[string]int64{"count_20": 1000},
				ScrollEarned:       true,
			},
			"g2-bm-l1": {
				Drafts:         map[int]map[string]string{2: {"answer": "7"}},
				DraftUpdatedAt: map[int]int64{2: 2000},
			},
		},
	}
	if err := store.Save(ctx, studentID, "academy", legacyState); err != nil {
		t.Fatal(err)
	}

	svc := NewServiceWithStore(store, nil)

	// Verify earned scroll, solved state, draft, and self-check on g1-wn-l1 in both locales.
	for _, locale := range []string{"en", "id"} {
		detail, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", locale)
		if err != nil {
			t.Fatalf("GetLesson(g1-wn-l1, %s): %v", locale, err)
		}
		if !detail.ScrollEarned {
			t.Fatalf("locale %s: expected g1-wn-l1 scrollEarned=true", locale)
		}
		if detail.DoAndLearn[0].DraftAnswer["answer"] != "12" {
			t.Fatalf("locale %s: draft did not load: %+v", locale, detail.DoAndLearn[0].DraftAnswer)
		}
		if detail.CompletionPct != 83 { // 5 of 6 units (4 solved + 1 of 2 self-checks)
			t.Fatalf("locale %s: expected completionPct=83, got %d", locale, detail.CompletionPct)
		}
		if !detail.SelfCheck[0].Checked || detail.SelfCheck[1].Checked {
			t.Fatalf("locale %s: unexpected self-check state: %+v", locale, detail.SelfCheck)
		}

		// Verify topic summary reflects the earned scroll under g1-whole-numbers-1.
		topics, err := svc.ListTopics(ctx, studentID, 1, locale)
		if err != nil {
			t.Fatalf("ListTopics(grade=1, %s): %v", locale, err)
		}
		found := false
		for _, tp := range topics {
			if tp.Code == "g1-whole-numbers-1" {
				found = true
				if tp.ScrollsEarned != 1 {
					t.Fatalf("locale %s: expected scrollsEarned=1 for g1-whole-numbers-1, got %d", locale, tp.ScrollsEarned)
				}
			}
		}
		if !found {
			t.Fatalf("locale %s: g1-whole-numbers-1 not found", locale)
		}

		// Verify draft on g2-bm-l1 loads under original key.
		g2, err := svc.GetLesson(ctx, studentID, "g2-bm-l1", locale)
		if err != nil {
			t.Fatalf("GetLesson(g2-bm-l1, %s): %v", locale, err)
		}
		if g2.DoAndLearn[1].DraftAnswer["answer"] != "7" || g2.ScrollEarned {
			t.Fatalf("locale %s: unexpected g2-bm-l1 state: draft=%v scroll=%v", locale, g2.DoAndLearn[1].DraftAnswer, g2.ScrollEarned)
		}
	}

	// Ensure existing solved draft checks work with mathengine after reload.
	g1, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := mathengine.GenerateByCode(g1.DoAndLearn[0].Question.TemplateCode, g1.DoAndLearn[0].Question.Seed, "en"); !ok {
		t.Fatalf("template %s failed to generate", g1.DoAndLearn[0].Question.TemplateCode)
	}
}

func TestPrechangeMathengineJoins(t *testing.T) {
	reg := mathengine.Registry()
	byCode := make(map[string]mathengine.TemplateMeta, len(reg))
	for _, tm := range reg {
		byCode[tm.Code] = tm
	}
	_, lessons := buildCatalog()
	for _, l := range lessons {
		tm, ok := byCode[l.templateCode]
		if !ok {
			t.Errorf("lesson %s: template %q not in mathengine.Registry()", l.code, l.templateCode)
			continue
		}
		if tm.Grade != l.grade {
			t.Errorf("lesson %s: grade mismatch lesson=%d template(%s)=%d", l.code, l.grade, l.templateCode, tm.Grade)
		}
		if tm.SkillCode != l.skillCode {
			t.Errorf("lesson %s: skill mismatch lesson=%q template(%s)=%q", l.code, l.skillCode, l.templateCode, tm.SkillCode)
		}
	}
}
