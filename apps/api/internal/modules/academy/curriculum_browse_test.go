package academy

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
)

func loadCurriculaManifestForTest(t *testing.T) (topicOrders map[string]int, topicTitles map[string]mathengine.LocaleText, skillCurricula map[string][]string, skillTopic map[string]string, skillGrade map[string]int) {
	t.Helper()
	raw, err := os.ReadFile("../../../../../content/curricula/g1-g6-curricula.json")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("curriculum manifest not present in this checkout")
	}
	if err != nil {
		t.Fatalf("read curricula manifest: %v", err)
	}
	var doc struct {
		Topics []struct {
			Code         string            `json:"code"`
			Grade        int               `json:"grade"`
			Order        int               `json:"order"`
			Translations map[string]string `json:"translations"`
		} `json:"topics"`
		Skills []struct {
			Code      string   `json:"code"`
			Grade     int      `json:"grade"`
			TopicCode string   `json:"topicCode"`
			Curricula []string `json:"curricula"`
		} `json:"skills"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("decode curricula manifest: %v", err)
	}
	topicOrders = make(map[string]int, len(doc.Topics))
	topicTitles = make(map[string]mathengine.LocaleText, len(doc.Topics))
	for _, tp := range doc.Topics {
		topicOrders[tp.Code] = tp.Order
		topicTitles[tp.Code] = mathengine.LocaleText{EN: tp.Translations["en"], ID: tp.Translations["id"]}
	}
	skillCurricula = make(map[string][]string, len(doc.Skills))
	skillTopic = make(map[string]string, len(doc.Skills))
	skillGrade = make(map[string]int, len(doc.Skills))
	for _, sk := range doc.Skills {
		skillCurricula[sk.Code] = append([]string(nil), sk.Curricula...)
		skillTopic[sk.Code] = sk.TopicCode
		skillGrade[sk.Code] = sk.Grade
	}
	return topicOrders, topicTitles, skillCurricula, skillTopic, skillGrade
}

func TestCurriculumBrowseMatchesManifestAndTopicOrderAllGrades(t *testing.T) {
	topicOrders, topicTitles, skillCurricula, skillTopic, skillGrade := loadCurriculaManifestForTest(t)
	svc := NewService(nil)
	ctx := context.Background()

	// Compare Academy skill codes and topic ordering against curricula manifest
	// (same authoritative source used by Training's ListSkills) across overlapping
	// tracks and HOTS for every grade 1..6 in both EN and ID.
	tracks := []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "CAMBRIDGE_0096", "HOTS_WHEEL"}
	for _, track := range tracks {
		for grade := 1; grade <= 6; grade++ {
			wantSkills := make([]string, 0)
			for code, g := range skillGrade {
				if g != grade {
					continue
				}
				for _, c := range skillCurricula[code] {
					if c == track {
						wantSkills = append(wantSkills, code)
						break
					}
				}
			}
			sort.Strings(wantSkills)

			var enTopicCodes []string
			var enSkillCodes []string
			for _, locale := range []string{"en", "id"} {
				topics, err := svc.ListTopicsForCurriculum(ctx, "browse-stu", grade, track, locale)
				if err != nil {
					t.Fatalf("ListTopicsForCurriculum(%s, g%d, %s): %v", track, grade, locale, err)
				}
				gotSkills := make([]string, 0)
				gotTopicCodes := make([]string, 0, len(topics))
				prevOrder := -1
				for _, tp := range topics {
					if len(tp.Lessons) == 0 {
						t.Errorf("track=%s g%d locale=%s topic=%s: empty topic group must be dropped", track, grade, locale, tp.Code)
					}
					if tp.Grade != grade {
						t.Errorf("track=%s g%d locale=%s topic=%s: got grade %d", track, grade, locale, tp.Code, tp.Grade)
					}
					if tp.TotalScrolls != len(tp.Lessons) {
						t.Errorf("track=%s g%d locale=%s topic=%s: totalScrolls=%d want visible count=%d", track, grade, locale, tp.Code, tp.TotalScrolls, len(tp.Lessons))
					}
					order, ok := topicOrders[tp.Code]
					if !ok {
						t.Errorf("track=%s g%d locale=%s topic=%s: missing from curriculum topics", track, grade, locale, tp.Code)
					} else {
						if order <= prevOrder {
							t.Errorf("track=%s g%d locale=%s: topic order not strictly ascending at %s (order=%d prev=%d)", track, grade, locale, tp.Code, order, prevOrder)
						}
						prevOrder = order
					}
					if wantTitle := topicTitles[tp.Code].For(locale); tp.Title != wantTitle {
						t.Errorf("track=%s g%d locale=%s topic=%s: title=%q want=%q", track, grade, locale, tp.Code, tp.Title, wantTitle)
					}
					gotTopicCodes = append(gotTopicCodes, tp.Code)
					for _, l := range tp.Lessons {
						if skillTopic[l.SkillCode] != tp.Code {
							t.Errorf("track=%s g%d locale=%s lesson=%s skill=%s placed in %s, want %s", track, grade, locale, l.Code, l.SkillCode, tp.Code, skillTopic[l.SkillCode])
						}
						gotSkills = append(gotSkills, l.SkillCode)
					}
				}
				sort.Strings(gotSkills)
				if !reflect.DeepEqual(gotSkills, wantSkills) {
					t.Errorf("track=%s g%d locale=%s: skill codes mismatch\ngot:  %v\nwant: %v", track, grade, locale, gotSkills, wantSkills)
				}
				if locale == "en" {
					enTopicCodes = gotTopicCodes
					enSkillCodes = gotSkills
				} else {
					// Curriculum membership and topic ordering must never be inferred from language.
					if !reflect.DeepEqual(gotTopicCodes, enTopicCodes) {
						t.Errorf("track=%s g%d: topic order differs between en=%v and id=%v", track, grade, enTopicCodes, gotTopicCodes)
					}
					if !reflect.DeepEqual(gotSkills, enSkillCodes) {
						t.Errorf("track=%s g%d: skills differ between en and id", track, grade)
					}
				}
			}
		}
	}

	// Cambridge G4 now includes g4-data-hots (tables & line graphs) -> all 6 topics populated.
	camG4, err := svc.ListTopicsForCurriculum(ctx, "browse-stu", 4, "CAMBRIDGE_0096", "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(camG4) != 6 {
		t.Fatalf("expected CAMBRIDGE_0096 Grade 4 to have 6 populated topics, got %d", len(camG4))
	}
	// Verify HOTS_WHEEL Grade 4 keeps only its single populated topic group.
	hotsG4, err := svc.ListTopicsForCurriculum(ctx, "browse-stu", 4, "HOTS_WHEEL", "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(hotsG4) != 1 || len(hotsG4[0].Lessons) != 3 {
		t.Fatalf("expected HOTS_WHEEL Grade 4 to have 1 topic with 3 lessons, got %+v", hotsG4)
	}
}

func TestCurriculumBrowseMatchesMathenginePrimarySkills(t *testing.T) {
	// Cross-check the generated academy curriculum index against mathengine.Registry()
	// (primary/first registered template per skill, matching training.buildDefaultCatalog).
	primaryBySkill := make(map[string]mathengine.TemplateMeta)
	for _, tm := range mathengine.Registry() {
		if _, exists := primaryBySkill[tm.SkillCode]; !exists {
			primaryBySkill[tm.SkillCode] = tm
		}
	}

	svc := NewService(nil)
	for skillCode, meta := range svc.skillCurriculum {
		tm, ok := primaryBySkill[skillCode]
		if !ok {
			t.Errorf("skill %q missing from mathengine registry", skillCode)
			continue
		}
		if meta.topicCode != tm.TopicCode {
			t.Errorf("skill %q topicCode=%q, mathengine primary=%q", skillCode, meta.topicCode, tm.TopicCode)
		}
		gotCur := append([]string(nil), meta.curricula...)
		wantCur := append([]string(nil), tm.Curricula...)
		sort.Strings(gotCur)
		sort.Strings(wantCur)
		if !reflect.DeepEqual(gotCur, wantCur) {
			t.Errorf("skill %q curricula=%v, mathengine primary=%v", skillCode, gotCur, wantCur)
		}
	}
}

func TestCurriculumBrowseSharedExclusiveAndUniqueScroll(t *testing.T) {
	ledger := &recordingLedger{}
	svc := NewService(ledger)
	ctx := context.Background()

	// Find a shared skill (both SINGAPORE_MOE and KURIKULUM_MERDEKA) and an
	// exclusive skill (only in SINGAPORE_MOE, not in KURIKULUM_MERDEKA).
	var sharedLesson, exclusiveLesson LessonSummary
	var sharedGrade, exclusiveGrade int
	var sharedTopicCode, exclusiveTopicCode string

	for g := 1; g <= 6; g++ {
		sg, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", g, "SINGAPORE_MOE", "en")
		if err != nil {
			t.Fatal(err)
		}
		km, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", g, "KURIKULUM_MERDEKA", "en")
		if err != nil {
			t.Fatal(err)
		}
		kmLessons := make(map[string]bool)
		for _, tp := range km {
			for _, l := range tp.Lessons {
				kmLessons[l.Code] = true
			}
		}
		for _, tp := range sg {
			for _, l := range tp.Lessons {
				if sharedLesson.Code == "" && kmLessons[l.Code] {
					sharedLesson = l
					sharedGrade = g
					sharedTopicCode = tp.Code
				}
				if exclusiveLesson.Code == "" && !kmLessons[l.Code] {
					exclusiveLesson = l
					exclusiveGrade = g
					exclusiveTopicCode = tp.Code
				}
			}
		}
	}
	if sharedLesson.Code == "" {
		t.Fatal("expected at least one shared lesson across SINGAPORE_MOE and KURIKULUM_MERDEKA")
	}
	if exclusiveLesson.Code == "" {
		t.Fatal("expected at least one SINGAPORE_MOE-exclusive lesson")
	}

	// Verify exclusive lesson appears only in SINGAPORE_MOE.
	kmExclTopics, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", exclusiveGrade, "KURIKULUM_MERDEKA", "en")
	if err != nil {
		t.Fatal(err)
	}
	for _, tp := range kmExclTopics {
		for _, l := range tp.Lessons {
			if l.Code == exclusiveLesson.Code {
				t.Fatalf("exclusive lesson %s unexpectedly appeared in KURIKULUM_MERDEKA", exclusiveLesson.Code)
			}
		}
	}

	// Earn 1 Star Scroll on the shared lesson once.
	detail, err := svc.GetLesson(ctx, "stu-shared", sharedLesson.Code, "en")
	if err != nil {
		t.Fatal(err)
	}
	for idx := 1; idx <= 4; idx++ {
		q := detail.DoAndLearn[idx-1].Question
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if _, detail, err = svc.CheckAnswer(ctx, "stu-shared", sharedLesson.Code, "en", idx, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("CheckAnswer q%d: %v", idx, err)
		}
	}
	if !detail.ScrollEarned || ledger.scrolls() != 1 {
		t.Fatalf("expected 1 scroll earned after solving shared lesson, scrollEarned=%v ledger=%d", detail.ScrollEarned, ledger.scrolls())
	}

	// Re-checking already solved question must not grant duplicate rewards.
	q1 := detail.DoAndLearn[0].Question
	prob1, _ := mathengine.GenerateByCode(q1.TemplateCode, q1.Seed, "en")
	if _, _, err := svc.CheckAnswer(ctx, "stu-shared", sharedLesson.Code, "en", 1, prob1.Solution.CorrectAnswers); err != nil {
		t.Fatal(err)
	}
	if ledger.scrolls() != 1 {
		t.Fatalf("duplicate scroll credited after repeat check: %d", ledger.scrolls())
	}

	// Switch between SINGAPORE_MOE, KURIKULUM_MERDEKA, and grade-only ALL.
	// Earned scroll must remain unique and visible counts must reflect only visible lessons.
	uniqueEarned := make(map[string]bool)
	for _, track := range []string{"SINGAPORE_MOE", "KURIKULUM_MERDEKA", "ALL"} {
		topics, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", sharedGrade, track, "en")
		if err != nil {
			t.Fatal(err)
		}
		foundShared := false
		for _, tp := range topics {
			visibleEarned := 0
			for _, l := range tp.Lessons {
				if l.ScrollEarned {
					visibleEarned++
					uniqueEarned[l.Code] = true
				}
				if l.Code == sharedLesson.Code {
					foundShared = true
					if !l.ScrollEarned {
						t.Errorf("track=%s: shared lesson %s lost earned scroll", track, sharedLesson.Code)
					}
				}
			}
			if tp.ScrollsEarned != visibleEarned {
				t.Errorf("track=%s topic=%s: scrollsEarned=%d want visibleEarned=%d", track, tp.Code, tp.ScrollsEarned, visibleEarned)
			}
		}
		if !foundShared {
			t.Errorf("track=%s: shared lesson %s missing", track, sharedLesson.Code)
		}
	}
	if len(uniqueEarned) != 1 || !uniqueEarned[sharedLesson.Code] {
		t.Fatalf("expected exactly 1 unique earned scroll (%s), got %v", sharedLesson.Code, uniqueEarned)
	}

	// Earning a scroll on the exclusive lesson must NOT count in KURIKULUM_MERDEKA.
	exclDetail, err := svc.GetLesson(ctx, "stu-shared", exclusiveLesson.Code, "en")
	if err != nil {
		t.Fatal(err)
	}
	for idx := 1; idx <= 4; idx++ {
		q := exclDetail.DoAndLearn[idx-1].Question
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if _, exclDetail, err = svc.CheckAnswer(ctx, "stu-shared", exclusiveLesson.Code, "en", idx, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("CheckAnswer exclusive q%d: %v", idx, err)
		}
	}
	sgAfter, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", exclusiveGrade, "SINGAPORE_MOE", "en")
	if err != nil {
		t.Fatal(err)
	}
	sgExclTopicEarned := 0
	for _, tp := range sgAfter {
		if tp.Code == exclusiveTopicCode {
			sgExclTopicEarned = tp.ScrollsEarned
		}
	}
	if sgExclTopicEarned < 1 {
		t.Fatalf("expected SINGAPORE_MOE topic %s to count exclusive scroll, got %d", exclusiveTopicCode, sgExclTopicEarned)
	}
	kmAfter, err := svc.ListTopicsForCurriculum(ctx, "stu-shared", exclusiveGrade, "KURIKULUM_MERDEKA", "en")
	if err != nil {
		t.Fatal(err)
	}
	kmEarnedSum := 0
	for _, tp := range kmAfter {
		kmEarnedSum += tp.ScrollsEarned
	}
	// If sharedGrade == exclusiveGrade, KURIKULUM_MERDEKA sees only the shared scroll (1), otherwise 0.
	wantKMEarned := 0
	if sharedGrade == exclusiveGrade {
		wantKMEarned = 1
	}
	if kmEarnedSum != wantKMEarned {
		t.Fatalf("KURIKULUM_MERDEKA grade %d earned sum=%d, want %d (must exclude %s in %s)", exclusiveGrade, kmEarnedSum, wantKMEarned, exclusiveLesson.Code, sharedTopicCode)
	}
}

func TestCurriculumBrowseGradeOnlyAndNoMatch(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()

	baseline, err := svc.ListTopics(ctx, "stu-all", 2, "en")
	if err != nil {
		t.Fatal(err)
	}
	emptyCurr, err := svc.ListTopicsForCurriculum(ctx, "stu-all", 2, "", "en")
	if err != nil {
		t.Fatal(err)
	}
	allCurr, err := svc.ListTopicsForCurriculum(ctx, "stu-all", 2, "ALL", "en")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(baseline, emptyCurr) || !reflect.DeepEqual(baseline, allCurr) {
		t.Fatal("empty and ALL curriculum filters must match grade-only ListTopics output")
	}

	none, err := svc.ListTopicsForCurriculum(ctx, "stu-all", 1, "NO_SUCH_TRACK", "en")
	if err != nil {
		t.Fatal(err)
	}
	if none == nil || len(none) != 0 {
		t.Fatalf("expected non-nil empty slice for no-match curriculum, got %#v", none)
	}
	raw, err := json.Marshal(none)
	if err != nil || string(raw) != "[]" {
		t.Fatalf("expected JSON [], got %s (err=%v)", string(raw), err)
	}
}

func TestHTTPAcademyTopicsCurriculumQueryParam(t *testing.T) {
	svc := NewService(nil)
	_, api := humatest.New(t)
	NewHandler(svc, nil).RegisterRoutes(nil, api)

	// Filtered valid track (Cambridge G4 now includes g4-data-hots with tables & line-graph skills -> 6 groups, Indonesian titles).
	rec := api.Get("/api/v1/academy/topics?grade=4&curriculum=CAMBRIDGE_0096&locale=id")
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Topics []TopicSummary `json:"topics"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Topics) != 6 {
		t.Fatalf("expected 6 topics for CAMBRIDGE_0096 G4, got %d", len(resp.Topics))
	}
	for _, tp := range resp.Topics {
		if tp.TotalScrolls != len(tp.Lessons) || len(tp.Lessons) == 0 {
			t.Fatalf("topic %s invalid visible counts: total=%d lessons=%d", tp.Code, tp.TotalScrolls, len(tp.Lessons))
		}
	}

	// No-match filter returns empty JSON array (never null).
	recNone := api.Get("/api/v1/academy/topics?grade=1&curriculum=NO_SUCH_TRACK&locale=en")
	if recNone.Code != http.StatusOK {
		t.Fatalf("no-match status=%d body=%s", recNone.Code, recNone.Body.String())
	}
	if !strings.Contains(recNone.Body.String(), `"topics":[]`) {
		t.Fatalf("expected empty JSON array for no-match filter, got %s", recNone.Body.String())
	}
}
