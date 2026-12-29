package academy

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
)

type recordingLedger struct {
	mu       sync.Mutex
	applied  []economy.MutationRequest
	failNext bool
}

func (l *recordingLedger) Apply(_ context.Context, req economy.MutationRequest) (economy.MutationResult, error) {
	return l.apply(req)
}

func (l *recordingLedger) ApplyBatch(_ context.Context, reqs []economy.MutationRequest) ([]economy.MutationResult, error) {
	out := make([]economy.MutationResult, 0, len(reqs))
	for _, req := range reqs {
		res, err := l.apply(req)
		if err != nil {
			return nil, err
		}
		out = append(out, res)
	}
	return out, nil
}

func (l *recordingLedger) apply(req economy.MutationRequest) (economy.MutationResult, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.failNext {
		l.failNext = false
		return economy.MutationResult{}, errors.New("ledger temporarily unavailable")
	}
	l.applied = append(l.applied, req)
	return economy.MutationResult{BalanceAfter: req.Delta}, nil
}

func (l *recordingLedger) scrolls() int64 {
	l.mu.Lock()
	defer l.mu.Unlock()
	var total int64
	for _, req := range l.applied {
		if req.Currency == economy.CurrencyScroll {
			total += req.Delta
		}
	}
	return total
}

func TestSpaceAcademySaveTryAgainAndStarScroll(t *testing.T) {
	ledger := &recordingLedger{}
	svc := NewService(ledger)

	topics, err := svc.ListTopics(context.Background(), "stu-1", 0, "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(topics) < 30 {
		t.Fatalf("expected >=30 topics across G1-G6, got %d", len(topics))
	}
	byGrade := map[int]int{}
	for _, topic := range topics {
		byGrade[topic.Grade]++
	}
	for g := 1; g <= 6; g++ {
		if byGrade[g] < 5 {
			t.Fatalf("expected >=5 Space Academy topics for Grade %d, got %d", g, byGrade[g])
		}
	}

	// Save draft persists across reloads
	if _, err := svc.SaveDraft(context.Background(), "stu-1", "g1-wn-l1", "en", 1, map[string]string{"answer": "9"}); err != nil {
		t.Fatal(err)
	}
	reloaded, err := svc.GetLesson(context.Background(), "stu-1", "g1-wn-l1", "en")
	if err != nil || reloaded.DoAndLearn[0].DraftAnswer["answer"] != "9" {
		t.Fatalf("draft did not survive a reload: err=%v draft=%v", err, reloaded.DoAndLearn[0].DraftAnswer)
	}

	// Unknown self-check keys are rejected
	if _, err := svc.ToggleSelfCheck(context.Background(), "stu-1", "g1-wn-l1", "not-a-real-item", true, "en"); err == nil {
		t.Fatal("expected unknown self-check item to be rejected")
	}

	// Wrong check marks LastWrong=true and allows Try Again!
	wrongRes, afterWrong, err := svc.CheckAnswer(context.Background(), "stu-1", "g1-wn-l1", "en", 1, map[string]string{"answer": "-999"})
	if err != nil || wrongRes.IsCorrect || !afterWrong.DoAndLearn[0].LastWrong {
		t.Fatalf("expected wrong check to allow Try Again, got res=%+v", wrongRes)
	}

	// The fourth solved question hits a failing ledger; the answer stays
	// solved and a retry credits exactly one Star Scroll.
	for idx := 1; idx <= 4; idx++ {
		q := afterWrong.DoAndLearn[idx-1].Question
		prob, _ := mathengine.GenerateByCode(q.TemplateCode, q.Seed, "en")
		if idx == 4 {
			ledger.failNext = true
			if _, _, err = svc.CheckAnswer(context.Background(), "stu-1", "g1-wn-l1", "en", idx, prob.Solution.CorrectAnswers); err == nil {
				t.Fatal("expected the failed Star Scroll award to surface as an error")
			}
			if _, afterWrong, err = svc.CheckAnswer(context.Background(), "stu-1", "g1-wn-l1", "en", idx, prob.Solution.CorrectAnswers); err != nil {
				t.Fatalf("retry after ledger failure: %v", err)
			}
			continue
		}
		if _, afterWrong, err = svc.CheckAnswer(context.Background(), "stu-1", "g1-wn-l1", "en", idx, prob.Solution.CorrectAnswers); err != nil {
			t.Fatalf("check q%d failed: %v", idx, err)
		}
	}

	if !afterWrong.ScrollEarned {
		t.Fatalf("expected Star Scroll awarded after solving 4/4 Do & Learn questions")
	}
	if got := ledger.scrolls(); got != 1 {
		t.Fatalf("expected exactly 1 Star Scroll credited, got %d", got)
	}

	// Toggle Self-Check pushes completion to 100%
	_, _ = svc.ToggleSelfCheck(context.Background(), "stu-1", "g1-wn-l1", "count_20", true, "en")
	final, _ := svc.ToggleSelfCheck(context.Background(), "stu-1", "g1-wn-l1", "numline_add", true, "en")
	if final.CompletionPct != 100 {
		t.Fatalf("expected 100%% completion, got %d%%", final.CompletionPct)
	}
}

// The content manifest is the authoring contract for the compiled catalog.
// This test loads it so the two copies cannot drift silently.
func TestCatalogMatchesContentManifest(t *testing.T) {
	raw, err := os.ReadFile("../../../../../content/academy/g1-g6-lessons.json")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("content manifest not present in this checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Topics []struct {
			Code         string            `json:"code"`
			Grade        int               `json:"grade"`
			AgeBand      string            `json:"ageBand"`
			Translations map[string]string `json:"translations"`
			Lessons      []struct {
				Code         string            `json:"code"`
				AgeBand      string            `json:"ageBand"`
				TemplateCode string            `json:"templateCode"`
				TemplatePool []string          `json:"templatePool"`
				SkillCode    string            `json:"skillCode"`
				Translations map[string]string `json:"translations"`
				StoryVideo   map[string]string `json:"storyVideo"`
				ConceptVideo map[string]string `json:"conceptVideo"`
				SelfCheck    []struct {
					Key string `json:"key"`
					EN  string `json:"en"`
					ID  string `json:"id"`
				} `json:"selfCheck"`
			} `json:"lessons"`
		} `json:"topics"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}

	topics, lessons := buildCatalog()
	if len(topics) != len(manifest.Topics) {
		t.Fatalf("topic count drift: catalog=%d manifest=%d", len(topics), len(manifest.Topics))
	}
	lessonByCode := make(map[string]lessonDef, len(lessons))
	for _, l := range lessons {
		lessonByCode[l.code] = l
	}
	for _, mt := range manifest.Topics {
		var topic *topicDef
		for i := range topics {
			if topics[i].code == mt.Code {
				topic = &topics[i]
				break
			}
		}
		if topic == nil {
			t.Fatalf("topic %s missing from catalog", mt.Code)
		}
		if topic.grade != mt.Grade || topic.ageBand != mt.AgeBand ||
			topic.title.EN != mt.Translations["en"] || topic.title.ID != mt.Translations["id"] {
			t.Fatalf("topic %s metadata drift: %+v vs %+v", mt.Code, topic, mt)
		}
		for _, ml := range mt.Lessons {
			l, ok := lessonByCode[ml.Code]
			if !ok {
				t.Fatalf("lesson %s missing from catalog", ml.Code)
			}
			if l.grade != mt.Grade || l.ageBand != ml.AgeBand ||
				l.templateCode != ml.TemplateCode || l.skillCode != ml.SkillCode ||
				!reflect.DeepEqual(l.templatePool, ml.TemplatePool) ||
				l.title.EN != ml.Translations["en"] || l.title.ID != ml.Translations["id"] ||
				l.storyVideo.EN != ml.StoryVideo["en"] || l.storyVideo.ID != ml.StoryVideo["id"] ||
				l.conceptVideo.EN != ml.ConceptVideo["en"] || l.conceptVideo.ID != ml.ConceptVideo["id"] {
				t.Fatalf("lesson %s metadata drift", ml.Code)
			}
			if len(l.selfCheck) != len(ml.SelfCheck) {
				t.Fatalf("lesson %s self-check count drift", ml.Code)
			}
			for i, mc := range ml.SelfCheck {
				if l.selfCheck[i].key != mc.Key || l.selfCheck[i].text.EN != mc.EN || l.selfCheck[i].text.ID != mc.ID {
					t.Fatalf("lesson %s self-check %d drift", ml.Code, i)
				}
			}
			// Every lesson must expose the guided Do & Learn template.
			if l.templateCode == "" {
				t.Fatalf("lesson %s has no Do & Learn template", ml.Code)
			}
		}
	}
}

type memoryStore struct {
	mu       sync.Mutex
	data     map[string][]byte
	failNext bool
	loads    int
	saves    int
}

func (m *memoryStore) counts() (loads, saves int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.loads, m.saves
}

func (m *memoryStore) resetCounts() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.loads = 0
	m.saves = 0
}

func newMemoryStore() *memoryStore {
	return &memoryStore{data: make(map[string][]byte)}
}

func (m *memoryStore) key(studentID, module string) string { return studentID + ":" + module }

func (m *memoryStore) Load(_ context.Context, studentID, module string, dest any) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.loads++
	raw, ok := m.data[m.key(studentID, module)]
	if !ok {
		return false, nil
	}
	return true, json.Unmarshal(raw, dest)
}

func (m *memoryStore) Save(_ context.Context, studentID, module string, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	m.mu.Lock()
	m.saves++
	m.data[m.key(studentID, module)] = raw
	m.mu.Unlock()
	return nil
}

func (m *memoryStore) SaveMerged(_ context.Context, studentID, module string, merge func([]byte) (any, error)) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.saves++
	if m.failNext {
		m.failNext = false
		return errors.New("store temporarily unavailable")
	}
	key := m.key(studentID, module)
	merged, err := merge(m.data[key])
	if err != nil {
		return err
	}
	raw, err := json.Marshal(merged)
	if err != nil {
		return err
	}
	m.data[key] = raw
	return nil
}

func TestRetryScrollPersistsProgressBeforeCredit(t *testing.T) {
	const studentID = "88888888-8888-8888-8888-888888888888"
	store := newMemoryStore()
	ledger := &recordingLedger{}
	svc := NewServiceWithStore(store, ledger)
	ctx := context.Background()

	lesson, err := svc.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range lesson.DoAndLearn {
		prob, _ := mathengine.GenerateByCode(item.Question.TemplateCode, item.Question.Seed, "en")
		if item.Index == 4 {
			store.failNext = true
		}
		_, _, err := svc.CheckAnswer(ctx, studentID, "g1-wn-l1", "en", item.Index, prob.Solution.CorrectAnswers)
		if item.Index == 4 {
			if err == nil {
				t.Fatal("expected the pre-credit save to fail")
			}
		} else if err != nil {
			t.Fatalf("check q%d: %v", item.Index, err)
		}
	}
	if got := ledger.scrolls(); got != 0 {
		t.Fatalf("credit applied before progress was durable: %d", got)
	}

	// Storage is still down: the retry must not credit the scroll.
	store.failNext = true
	if _, err := svc.RetryScrollAward(ctx, studentID, "g1-wn-l1", "en"); err == nil {
		t.Fatal("expected retry to fail while storage is unavailable")
	}
	if got := ledger.scrolls(); got != 0 {
		t.Fatalf("retry credited before progress was durable: %d", got)
	}

	detail, err := svc.RetryScrollAward(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if !detail.ScrollEarned {
		t.Fatal("expected scroll after storage recovered")
	}
	if got := ledger.scrolls(); got != 1 {
		t.Fatalf("expected exactly one credit, got %d", got)
	}
}

func TestAcademyRetryScrollAfterReload(t *testing.T) {
	store := newMemoryStore()
	ledger := &recordingLedger{}
	svc := NewServiceWithStore(store, ledger)

	lesson, err := svc.GetLesson(context.Background(), "11111111-1111-1111-1111-111111111111", "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range lesson.DoAndLearn {
		prob, _ := mathengine.GenerateByCode(item.Question.TemplateCode, item.Question.Seed, "en")
		if item.Index == 4 {
			ledger.failNext = true
		}
		if _, _, err := svc.CheckAnswer(context.Background(), "11111111-1111-1111-1111-111111111111", "g1-wn-l1", "en", item.Index, prob.Solution.CorrectAnswers); err != nil && item.Index != 4 {
			t.Fatalf("check q%d: %v", item.Index, err)
		}
	}

	// A fresh service reloads all four solved answers and retries the award.
	reloaded := NewServiceWithStore(store, ledger)
	before, _ := reloaded.GetLesson(context.Background(), "11111111-1111-1111-1111-111111111111", "g1-wn-l1", "en")
	for _, q := range before.DoAndLearn {
		if !q.Solved {
			t.Fatalf("expected Q%d to stay solved after reload", q.Index)
		}
	}
	detail, err := reloaded.RetryScrollAward(context.Background(), "11111111-1111-1111-1111-111111111111", "g1-wn-l1", "en")
	if err != nil {
		t.Fatalf("retry scroll after reload: %v", err)
	}
	if !detail.ScrollEarned {
		t.Fatal("expected Star Scroll to be earned after retry")
	}
	if got := ledger.scrolls(); got != 1 {
		t.Fatalf("expected exactly one Star Scroll credit, got %d", got)
	}
}

func TestApplyLessonMediaSelectsLocale(t *testing.T) {
	original := lessonMediaJSON
	t.Cleanup(func() { lessonMediaJSON = original })
	lessonMediaJSON = []byte(`{
		"lessons": {
			"media-test": {
				"storyVideoUrls": {"en": "https://cdn.example/story-en.mp4", "id": "https://cdn.example/story-id.mp4"},
				"conceptVideoUrls": {"en": "https://cdn.example/concept-en.mp4", "id": "https://cdn.example/concept-id.mp4"},
				"storyCaptionUrls": {"en": "https://cdn.example/story-en.vtt", "id": "https://cdn.example/story-id.vtt"},
				"conceptCaptionUrls": {"en": "https://cdn.example/concept-en.vtt", "id": "https://cdn.example/concept-id.vtt"}
			}
		}
	}`)
	lessons := applyLessonMedia([]lessonDef{{code: "media-test"}})
	got := lessons[0]
	if got.storyVideoURL.EN != "https://cdn.example/story-en.mp4" || got.storyVideoURL.ID != "https://cdn.example/story-id.mp4" {
		t.Fatalf("story media locale selection failed: %+v", got.storyVideoURL)
	}
	if got.conceptVideoURL.EN == "" || got.conceptCaptionsURL.ID == "" {
		t.Fatalf("concept media/captions missing: %+v", got)
	}

	// Lessons without media keep empty URLs so the UI falls back to the placeholder.
	plain := applyLessonMedia([]lessonDef{{code: "no-media"}})
	if plain[0].storyVideoURL.EN != "" || plain[0].conceptVideoURL.ID != "" {
		t.Fatalf("unexpected media for lesson without an entry: %+v", plain[0])
	}

	// A missing Indonesian caption must not be labelled as Indonesian while
	// serving the English track.
	englishOnly := mathengine.LocaleText{EN: "https://cdn.example/story-en.vtt"}
	if got := captionURLFor(englishOnly, "id"); got != "" {
		t.Fatalf("missing Indonesian captions fell back to English: %q", got)
	}
	if got := captionURLFor(englishOnly, "en"); got != englishOnly.EN {
		t.Fatalf("English captions missing: %q", got)
	}
}

func TestMergeLessonProgressKeepsCompletedSelfCheck(t *testing.T) {
	current := lessonProgressDTO{
		SelfChecked: map[string]bool{"count_20": true},
		Solved:      map[int]bool{1: true},
	}
	stale := lessonProgressDTO{
		SelfChecked: map[string]bool{"count_20": false},
		Solved:      map[int]bool{},
		Drafts:      map[int]map[string]string{1: {"answer": "9"}},
	}
	merged := mergeLessonProgress(current, stale)
	if !merged.SelfChecked["count_20"] {
		t.Fatal("stale snapshot erased a completed self-check")
	}
	if !merged.Solved[1] {
		t.Fatal("stale snapshot erased a solved question")
	}
	if merged.Drafts[1]["answer"] != "9" {
		t.Fatal("snapshot draft was not merged")
	}
}

func TestMergeLessonProgressTimestampedUncheckClearsLegacyCheck(t *testing.T) {
	current := lessonProgressDTO{
		SelfChecked: map[string]bool{"count_20": true},
	}
	snapshot := lessonProgressDTO{
		SelfChecked:        map[string]bool{"count_20": false},
		SelfCheckUpdatedAt: map[string]int64{"count_20": 100},
	}
	merged := mergeLessonProgress(current, snapshot)
	if merged.SelfChecked["count_20"] {
		t.Fatal("timestamped uncheck did not clear the legacy checkmark")
	}
	if merged.SelfCheckUpdatedAt["count_20"] != 100 {
		t.Fatalf("unexpected self-check timestamp: %d", merged.SelfCheckUpdatedAt["count_20"])
	}
}

func TestMergeLessonProgressIgnoresStaleLegacyCheck(t *testing.T) {
	current := lessonProgressDTO{
		SelfChecked:        map[string]bool{"count_20": false},
		SelfCheckUpdatedAt: map[string]int64{"count_20": 200},
	}
	snapshot := lessonProgressDTO{
		SelfChecked: map[string]bool{"count_20": true},
	}
	merged := mergeLessonProgress(current, snapshot)
	if merged.SelfChecked["count_20"] {
		t.Fatal("stale legacy checkmark overwrote a newer timestamped uncheck")
	}
	if merged.SelfCheckUpdatedAt["count_20"] != 200 {
		t.Fatalf("newer timestamp was replaced: %d", merged.SelfCheckUpdatedAt["count_20"])
	}
}

func TestMergeLessonProgressKeepsNewerDraft(t *testing.T) {
	current := lessonProgressDTO{
		Drafts:         map[int]map[string]string{1: {"answer": "new"}},
		DraftUpdatedAt: map[int]int64{1: 200},
	}
	stale := lessonProgressDTO{
		Drafts:         map[int]map[string]string{1: {"answer": "old"}},
		DraftUpdatedAt: map[int]int64{1: 100},
	}
	merged := mergeLessonProgress(current, stale)
	if merged.Drafts[1]["answer"] != "new" {
		t.Fatalf("older snapshot overwrote a newer draft: %+v", merged.Drafts)
	}
}

func TestAcademyTwoInstanceDraftMerge(t *testing.T) {
	const studentID = "66666666-6666-6666-6666-666666666666"
	store := newMemoryStore()
	a := NewServiceWithStore(store, nil)
	b := NewServiceWithStore(store, nil)
	ctx := context.Background()

	if _, err := a.SaveDraft(ctx, studentID, "g1-wn-l1", "en", 1, map[string]string{"answer": "old"}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.GetLesson(ctx, studentID, "g1-wn-l1", "en"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SaveDraft(ctx, studentID, "g1-wn-l1", "en", 1, map[string]string{"answer": "new"}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.SaveDraft(ctx, studentID, "g1-wn-l1", "en", 2, map[string]string{"answer": "q2"}); err != nil {
		t.Fatal(err)
	}

	reloaded := NewServiceWithStore(store, nil)
	lesson, err := reloaded.GetLesson(ctx, studentID, "g1-wn-l1", "en")
	if err != nil {
		t.Fatal(err)
	}
	if lesson.DoAndLearn[0].DraftAnswer["answer"] != "new" {
		t.Fatalf("stale instance overwrote the newer Q1 draft: %+v", lesson.DoAndLearn[0].DraftAnswer)
	}
	if lesson.DoAndLearn[1].DraftAnswer["answer"] != "q2" {
		t.Fatalf("second instance's Q2 draft was lost: %+v", lesson.DoAndLearn[1].DraftAnswer)
	}
}

func TestGrade6AcademyCoversAllGrade6Skills(t *testing.T) {
	raw, err := os.ReadFile("../../../../../content/curricula/g1-g6-curricula.json")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("curriculum manifest not present in this checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Skills []struct {
			Code  string `json:"code"`
			Grade int    `json:"grade"`
		} `json:"skills"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	g6Count := 0
	for _, sk := range doc.Skills {
		if sk.Grade != 6 {
			continue
		}
		g6Count++
		if lc := LessonCodeForSkill(sk.Code); lc == "" {
			t.Errorf("Grade 6 skill %q has no Space Academy lesson", sk.Code)
		}
	}
	if g6Count != 36 {
		t.Fatalf("expected 36 Grade 6 skills, got %d", g6Count)
	}

	_, lessons := buildCatalog()
	for _, l := range lessons {
		if l.grade != 6 {
			continue
		}
		for _, locale := range []string{"en", "id"} {
			prob, ok := mathengine.GenerateByCode(l.templateCode, 1001, locale)
			if !ok {
				t.Errorf("lesson %s template %s (%s) not found or failed", l.code, l.templateCode, locale)
			}
			if prob.Question.Stem == "" {
				t.Errorf("lesson %s template %s (%s) produced empty stem", l.code, l.templateCode, locale)
			}
		}
	}
}

func TestAllGradesAcademyCoversAllSkills(t *testing.T) {
	raw, err := os.ReadFile("../../../../../content/curricula/g1-g6-curricula.json")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("curriculum manifest not present in this checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Skills []struct {
			Code  string `json:"code"`
			Grade int    `json:"grade"`
		} `json:"skills"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}

	manifestRaw, err := os.ReadFile("../../../../../content/academy/g1-g6-lessons.json")
	if errors.Is(err, os.ErrNotExist) {
		t.Skip("academy manifest not present in this checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Topics []struct {
			Grade   int `json:"grade"`
			Lessons []struct {
				Code string `json:"code"`
			} `json:"lessons"`
		} `json:"topics"`
	}
	if err := json.Unmarshal(manifestRaw, &manifest); err != nil {
		t.Fatal(err)
	}
	manifestByGrade := make(map[int]int)
	manifestLessons := 0
	for _, tp := range manifest.Topics {
		manifestByGrade[tp.Grade]++
		manifestLessons += len(tp.Lessons)
	}

	topics, lessons := buildCatalog()
	if len(topics) != len(manifest.Topics) {
		t.Errorf("expected %d Space Academy topics matching manifest, got %d", len(manifest.Topics), len(topics))
	}
	if len(lessons) != manifestLessons {
		t.Errorf("expected %d Space Academy lessons matching manifest, got %d", manifestLessons, len(lessons))
	}
	topicsByGrade := make(map[int]int)
	for _, tp := range topics {
		topicsByGrade[tp.grade]++
	}
	for g := 1; g <= 6; g++ {
		if topicsByGrade[g] == 0 {
			t.Errorf("expected at least 1 Space Academy topic for Grade %d, got 0", g)
		}
		if topicsByGrade[g] != manifestByGrade[g] {
			t.Errorf("expected %d Space Academy topics for Grade %d (matching manifest), got %d", manifestByGrade[g], g, topicsByGrade[g])
		}
	}

	for _, sk := range doc.Skills {
		if lc := LessonCodeForSkill(sk.Code); lc == "" {
			t.Errorf("Grade %d skill %q has no Space Academy lesson", sk.Grade, sk.Code)
		}
	}

	seenCodes := make(map[string]bool, len(lessons))
	for _, l := range lessons {
		if seenCodes[l.code] {
			t.Errorf("duplicate lesson code %q", l.code)
		}
		seenCodes[l.code] = true
		for _, locale := range []string{"en", "id"} {
			prob, ok := mathengine.GenerateByCode(l.templateCode, 1001, locale)
			if !ok {
				t.Errorf("lesson %s template %s (%s) not found or failed", l.code, l.templateCode, locale)
			}
			if prob.Question.Stem == "" {
				t.Errorf("lesson %s template %s (%s) produced empty stem", l.code, l.templateCode, locale)
			}
		}
	}
}

func TestPR107ReviewedLessonsMatchGenerators(t *testing.T) {
	_, lessons := buildCatalog()
	byCode := make(map[string]lessonDef, len(lessons))
	for _, l := range lessons {
		byCode[l.code] = l
	}

	// g2-bm-l6: generator covers tables 2, 3, 4, 5, and 10.
	g2 := byCode["g2-bm-l6"]
	if g2.templateCode != "g2_mul_tables_2_5_10" || g2.selfCheck[0].key != "g2_mul_2510" {
		t.Fatalf("g2-bm-l6 IDs changed unexpectedly: %+v", g2)
	}
	seenTables := map[int]bool{}
	reG2 := regexp.MustCompile(`Each pod carries (\d+) astronauts`)
	for seed := int64(1); seed <= 100; seed++ {
		prob, ok := mathengine.GenerateByCode(g2.templateCode, seed, "en")
		if !ok {
			t.Fatalf("g2-bm-l6 seed %d failed", seed)
		}
		m := reG2.FindStringSubmatch(prob.Question.Stem)
		if len(m) != 2 {
			t.Fatalf("unexpected g2-bm-l6 stem: %q", prob.Question.Stem)
		}
		v, _ := strconv.Atoi(m[1])
		seenTables[v] = true
	}
	for _, want := range []int{2, 3, 4, 5, 10} {
		if !seenTables[want] {
			t.Errorf("expected g2_mul_tables_2_5_10 to generate table %d, got %v", want, seenTables)
		}
	}
	numbers := regexp.MustCompile(`[0-9]+`)
	for _, title := range []string{g2.title.EN, g2.title.ID} {
		expanded := strings.NewReplacer("2–5", "2, 3, 4, 5", "2-5", "2, 3, 4, 5").Replace(title)
		if strings.Join(numbers.FindAllString(expanded, -1), ",") != "2,3,4,5,10" {
			t.Errorf("g2-bm-l6 title must cover tables 2–5 and 10: %q", title)
		}
	}
	for _, check := range []string{g2.selfCheck[0].text.EN, g2.selfCheck[0].text.ID} {
		if strings.Join(numbers.FindAllString(check, -1), ",") != "2,3,4,5,10" {
			t.Errorf("g2-bm-l6 self-check must list all five tables: %q", check)
		}
	}

	// g3-fr-l3: generator adds like-denominator fractions with simplification, no conversion.
	g3fr := byCode["g3-fr-l3"]
	if g3fr.templateCode != "g3_equiv_fraction" || g3fr.selfCheck[0].key != "g3_add_rel" {
		t.Fatalf("g3-fr-l3 IDs changed unexpectedly: %+v", g3fr)
	}
	reG3Fr := regexp.MustCompile(`(\d+)/(\d+) \+ (\d+)/(\d+)`)
	for seed := int64(1); seed <= 60; seed++ {
		prob, ok := mathengine.GenerateByCode(g3fr.templateCode, seed, "en")
		if !ok {
			t.Fatalf("g3-fr-l3 seed %d failed", seed)
		}
		m := reG3Fr.FindStringSubmatch(prob.Question.Stem)
		if len(m) != 5 || m[2] != m[4] {
			t.Fatalf("expected like-denominator addition for g3-fr-l3, got %q", prob.Question.Stem)
		}
	}
	for _, forbidden := range []string{"related", "terkait", "common denominator", "menyamakan penyebut", "equivalent"} {
		for _, text := range []string{g3fr.title.EN, g3fr.title.ID, g3fr.conceptVideo.EN, g3fr.conceptVideo.ID, g3fr.selfCheck[0].text.EN, g3fr.selfCheck[0].text.ID} {
			if strings.Contains(strings.ToLower(text), forbidden) {
				t.Errorf("g3-fr-l3 text %q still mentions %q", text, forbidden)
			}
		}
	}

	// g3-mt-l5: generator only adds whole-number prices.
	g3mt := byCode["g3-mt-l5"]
	if g3mt.templateCode != "g3_money_add_sub" || g3mt.selfCheck[0].key != "g3_prices" {
		t.Fatalf("g3-mt-l5 IDs changed unexpectedly: %+v", g3mt)
	}
	for seed := int64(1); seed <= 60; seed++ {
		prob, ok := mathengine.GenerateByCode(g3mt.templateCode, seed, "en")
		if !ok {
			t.Fatalf("g3-mt-l5 seed %d failed", seed)
		}
		if len(prob.Solution.Steps) == 0 || !strings.Contains(prob.Solution.Steps[0].Text, "+") || strings.Contains(prob.Solution.Steps[0].Text, "−") {
			t.Fatalf("expected addition-only step for g3-mt-l5, got %+v", prob.Solution.Steps)
		}
	}
	for _, forbidden := range []string{"subtract", "mengurang", "cents"} {
		for _, text := range []string{g3mt.title.EN, g3mt.title.ID, g3mt.conceptVideo.EN, g3mt.conceptVideo.ID, g3mt.selfCheck[0].text.EN, g3mt.selfCheck[0].text.ID} {
			if strings.Contains(strings.ToLower(text), forbidden) {
				t.Errorf("g3-mt-l5 text %q still mentions %q", text, forbidden)
			}
		}
	}

	// g4-ga-l6: EN and ID concept rules explicitly exclude 12 noon and add 12 only for 1-11 PM.
	g4 := byCode["g4-ga-l6"]
	if g4.templateCode != "g4_24hour_clock" || g4.selfCheck[0].key != "g4_24h" {
		t.Fatalf("g4-ga-l6 IDs changed unexpectedly: %+v", g4)
	}
	if !strings.Contains(g4.conceptVideo.EN, "1–11 PM") || !strings.Contains(strings.ToLower(g4.conceptVideo.EN), "not 12 noon") {
		t.Errorf("g4-ga-l6 EN conceptVideo missing noon exclusion: %q", g4.conceptVideo.EN)
	}
	if !strings.Contains(g4.conceptVideo.ID, "1–11 PM") || !strings.Contains(strings.ToLower(g4.conceptVideo.ID), "bukan 12 siang") {
		t.Errorf("g4-ga-l6 ID conceptVideo missing noon exclusion: %q", g4.conceptVideo.ID)
	}
	reG4 := regexp.MustCompile(`Write (\d+):\d{2} PM`)
	for seed := int64(1); seed <= 60; seed++ {
		prob, ok := mathengine.GenerateByCode(g4.templateCode, seed, "en")
		if !ok {
			t.Fatalf("g4-ga-l6 seed %d failed", seed)
		}
		m := reG4.FindStringSubmatch(prob.Question.Stem)
		if len(m) != 2 {
			t.Fatalf("unexpected g4-ga-l6 stem: %q", prob.Question.Stem)
		}
		h, _ := strconv.Atoi(m[1])
		if h < 1 || h > 11 {
			t.Fatalf("expected 1..11 PM for g4-ga-l6, got %d", h)
		}
	}

	// g5-fo-l2: generator divides whole numbers by 10 or 100 to obtain decimal results.
	g5 := byCode["g5-fo-l2"]
	if g5.templateCode != "g5_dec_div_pow10" || g5.selfCheck[0].key != "g5_dec_div10" {
		t.Fatalf("g5-fo-l2 IDs changed unexpectedly: %+v", g5)
	}
	reG5 := regexp.MustCompile(`Calculate (\d+) ÷ (10|100) = \?`)
	for seed := int64(1); seed <= 60; seed++ {
		prob, ok := mathengine.GenerateByCode(g5.templateCode, seed, "en")
		if !ok {
			t.Fatalf("g5-fo-l2 seed %d failed", seed)
		}
		m := reG5.FindStringSubmatch(prob.Question.Stem)
		if m == nil {
			t.Fatalf("expected whole number divided by 10 or 100 for g5-fo-l2, got %q", prob.Question.Stem)
		}
		n, _ := strconv.Atoi(m[1])
		div, _ := strconv.Atoi(m[2])
		ans := prob.Solution.CorrectAnswers["answer"]
		if n%div == 0 {
			want := strconv.Itoa(n / div)
			if ans != want {
				t.Fatalf("expected %q for %d ÷ %d, got %q", want, n, div, ans)
			}
		} else if !strings.Contains(ans, ".") {
			t.Fatalf("expected decimal result for %d ÷ %d, got %q", n, div, ans)
		}
	}
	if !strings.Contains(strings.ToLower(g5.title.EN), "whole numbers") || !strings.Contains(strings.ToLower(g5.title.ID), "bilangan bulat") {
		t.Errorf("g5-fo-l2 titles should specify whole numbers: %+v", g5.title)
	}
	if !strings.Contains(strings.ToLower(g5.selfCheck[0].text.EN), "decimal") || !strings.Contains(strings.ToLower(g5.selfCheck[0].text.ID), "desimal") {
		t.Errorf("g5-fo-l2 self-check should specify decimal results: %+v", g5.selfCheck[0].text)
	}
}

func TestAllLessonsProduceFourDistinctDoAndLearnQuestions(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	topics, err := svc.ListTopics(ctx, "distinct-student", 0, "en")
	if err != nil {
		t.Fatalf("ListTopics: %v", err)
	}
	totalLessons := 0
	for _, tp := range topics {
		for _, ls := range tp.Lessons {
			totalLessons++
			det, err := svc.GetLesson(ctx, "distinct-student", ls.Code, "en")
			if err != nil {
				t.Fatalf("GetLesson(%s): %v", ls.Code, err)
			}
			if len(det.DoAndLearn) != 4 {
				t.Fatalf("lesson %s: got %d Do & Learn questions, want 4", ls.Code, len(det.DoAndLearn))
			}
			seen := make(map[string]int, 4)
			for _, q := range det.DoAndLearn {
				fp := questionFingerprint(q.Question)
				if prev, dup := seen[fp]; dup {
					t.Errorf("lesson %s (%s): Do & Learn question %d duplicates question %d", ls.Code, q.Question.TemplateCode, q.Index, prev)
				}
				seen[fp] = q.Index
			}
		}
	}
	if totalLessons != 193 {
		t.Fatalf("expected 193 Space Academy lessons, got %d", totalLessons)
	}
}

func TestAcademyLegacySeedVersionPreservesFixedSeeds(t *testing.T) {
	svc := NewService(nil)
	ctx := context.Background()
	// g1-wn-l4 collided across its 4 legacy fixed seeds. Legacy progress (seedVersion 0)
	// must continue serving the exact pre-deploy fixed seeds and generator version.
	const lessonCode = "g1-wn-l4"
	svc.progress["legacy-seed-student"] = map[string]*lessonProgress{
		lessonCode: {
			generatorVersion:   0,
			seedVersion:        0,
			drafts:             map[int]map[string]string{},
			draftUpdatedAt:     map[int]int64{},
			solved:             map[int]bool{},
			lastWrong:          map[int]bool{},
			selfChecked:        map[string]bool{},
			selfCheckUpdatedAt: map[string]int64{},
		},
	}
	det, err := svc.GetLesson(ctx, "legacy-seed-student", lessonCode, "en")
	if err != nil {
		t.Fatalf("GetLesson legacy: %v", err)
	}
	for i := 0; i < 4; i++ {
		wantSeed := seedForLessonQuestion(lessonCode, i+1)
		if det.DoAndLearn[i].Question.Seed != wantSeed {
			t.Fatalf("legacy %s q%d seed=%d, want fixed legacy seed %d", lessonCode, i+1, det.DoAndLearn[i].Question.Seed, wantSeed)
		}
	}
	if got := svc.progress["legacy-seed-student"][lessonCode].seedVersion; got != 0 {
		t.Fatalf("legacy seedVersion mutated to %d, want 0", got)
	}
	// Brand-new student gets seedVersion 1 and 4 distinct questions.
	freshDet, err := svc.GetLesson(ctx, "fresh-seed-student", lessonCode, "en")
	if err != nil {
		t.Fatalf("GetLesson fresh: %v", err)
	}
	if got := svc.progress["fresh-seed-student"][lessonCode].seedVersion; got != currentLessonSeedVersion {
		t.Fatalf("fresh seedVersion=%d, want %d", got, currentLessonSeedVersion)
	}
	seen := make(map[string]bool, 4)
	for _, q := range freshDet.DoAndLearn {
		seen[questionFingerprint(q.Question)] = true
	}
	if len(seen) != 4 {
		t.Fatalf("fresh %s got %d unique questions, want 4", lessonCode, len(seen))
	}
}
