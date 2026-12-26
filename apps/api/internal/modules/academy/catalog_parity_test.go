package academy

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

type parityDoLearnRef struct {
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

func captureParitySnapshot(t *testing.T) paritySnapshot {
	t.Helper()
	ctx := context.Background()
	svc := NewService(nil)

	snap := paritySnapshot{
		TopicsByLocale:  make(map[string][]TopicSummary, 2),
		LessonsByLocale: make(map[string][]parityLessonDetail, 2),
		SkillToLesson:   make(map[string]string),
	}

	skills := make(map[string]struct{})
	for _, locale := range []string{"en", "id"} {
		topics, err := svc.ListTopics(ctx, "parity-student", 0, locale)
		if err != nil {
			t.Fatalf("ListTopics(%s): %v", locale, err)
		}
		snap.TopicsByLocale[locale] = topics

		var details []parityLessonDetail
		for _, tp := range topics {
			for _, ls := range tp.Lessons {
				if ls.SkillCode != "" {
					skills[ls.SkillCode] = struct{}{}
				}
				d, err := svc.GetLesson(ctx, "parity-student", ls.Code, locale)
				if err != nil {
					t.Fatalf("GetLesson(%s, %s): %v", ls.Code, locale, err)
				}
				refs := make([]parityDoLearnRef, len(d.DoAndLearn))
				for i, q := range d.DoAndLearn {
					refs[i] = parityDoLearnRef{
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

	// Include every skill in the curricula manifest when present.
	if raw, err := os.ReadFile("../../../../../content/curricula/g1-g6-curricula.json"); err == nil {
		var doc struct {
			Skills []struct {
				Code string `json:"code"`
			} `json:"skills"`
		}
		if err := json.Unmarshal(raw, &doc); err != nil {
			t.Fatalf("parse curricula manifest: %v", err)
		}
		for _, sk := range doc.Skills {
			skills[sk.Code] = struct{}{}
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("read curricula manifest: %v", err)
	}

	skillList := make([]string, 0, len(skills))
	for sk := range skills {
		skillList = append(skillList, sk)
	}
	sort.Strings(skillList)
	for _, sk := range skillList {
		snap.SkillToLesson[sk] = LessonCodeForSkill(sk)
	}

	return snap
}

func TestCatalogMatchesPrechangeParitySnapshot(t *testing.T) {
	snapshotPath := filepath.Join("testdata", "prechange_parity_snapshot.json")
	got := captureParitySnapshot(t)

	raw, err := os.ReadFile(snapshotPath)
	if err != nil {
		t.Fatalf("read parity snapshot %s: %v", snapshotPath, err)
	}
	var want paritySnapshot
	if err := json.Unmarshal(raw, &want); err != nil {
		t.Fatalf("parse parity snapshot: %v", err)
	}

	for _, locale := range []string{"en", "id"} {
		if !reflect.DeepEqual(got.TopicsByLocale[locale], want.TopicsByLocale[locale]) {
			gotTopics := got.TopicsByLocale[locale]
			wantTopics := want.TopicsByLocale[locale]
			if len(gotTopics) != len(wantTopics) {
				t.Fatalf("locale %s topic count mismatch: got=%d want=%d", locale, len(gotTopics), len(wantTopics))
			}
			for i := range wantTopics {
				if !reflect.DeepEqual(gotTopics[i], wantTopics[i]) {
					t.Fatalf("locale %s topic[%d] mismatch:\ngot:  %+v\nwant: %+v", locale, i, gotTopics[i], wantTopics[i])
				}
			}
		}

		gotLessons := got.LessonsByLocale[locale]
		wantLessons := want.LessonsByLocale[locale]
		if len(gotLessons) != len(wantLessons) {
			t.Fatalf("locale %s lesson count mismatch: got=%d want=%d", locale, len(gotLessons), len(wantLessons))
		}
		for i := range wantLessons {
			if !reflect.DeepEqual(gotLessons[i], wantLessons[i]) {
				t.Fatalf("locale %s lesson[%d] (%s) mismatch:\ngot:  %+v\nwant: %+v", locale, i, wantLessons[i].Code, gotLessons[i], wantLessons[i])
			}
		}
	}

	if !reflect.DeepEqual(got.SkillToLesson, want.SkillToLesson) {
		for sk, wantCode := range want.SkillToLesson {
			if gotCode := got.SkillToLesson[sk]; gotCode != wantCode {
				t.Fatalf("LessonCodeForSkill(%q) mismatch: got=%q want=%q", sk, gotCode, wantCode)
			}
		}
		t.Fatalf("SkillToLesson keys mismatch: got=%d want=%d", len(got.SkillToLesson), len(want.SkillToLesson))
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
