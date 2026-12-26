package academy

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
)

var (
	ErrLessonNotFound = errors.New("lesson not found")
	ErrInvalidInput   = errors.New("invalid input")
	// ErrRewardUnavailable means the Star Scroll credit failed; it can be retried.
	ErrRewardUnavailable = errors.New("star scroll could not be credited; please retry")
)

type SelfCheckItem struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Checked bool   `json:"checked"`
}

type LessonSummary struct {
	Code          string `json:"code"`
	Title         string `json:"title"`
	AgeBand       string `json:"ageBand"`
	CompletionPct int    `json:"completionPct"`
	ScrollEarned  bool   `json:"scrollEarned"`
	SkillCode     string `json:"skillCode"`
}

type TopicSummary struct {
	Code          string          `json:"code"`
	Grade         int             `json:"grade"`
	Title         string          `json:"title"`
	AgeBand       string          `json:"ageBand"`
	ScrollsEarned int             `json:"scrollsEarned"`
	TotalScrolls  int             `json:"totalScrolls"`
	Lessons       []LessonSummary `json:"lessons"`
}

type DoLearnQuestion struct {
	Index          int                         `json:"index"`
	Question       mathengine.RenderedQuestion `json:"question"`
	DraftAnswer    map[string]string           `json:"draftAnswer,omitempty"`
	Solved         bool                        `json:"solved"`
	LastWrong      bool                        `json:"lastWrong"`
	WorkedSolution *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

type LessonDetail struct {
	Code               string `json:"code"`
	TopicCode          string `json:"topicCode"`
	Title              string `json:"title"`
	AgeBand            string `json:"ageBand"`
	SkillCode          string `json:"skillCode"`
	StoryVideoTitle    string `json:"storyVideoTitle"`
	ConceptVideoTitle  string `json:"conceptVideoTitle"`
	StoryVideoURL      string `json:"storyVideoUrl,omitempty"`
	ConceptVideoURL    string `json:"conceptVideoUrl,omitempty"`
	StoryCaptionsURL   string `json:"storyCaptionsUrl,omitempty"`
	ConceptCaptionsURL string `json:"conceptCaptionsUrl,omitempty"`
	// YouTube video IDs, played through the privacy-enhanced youtube-nocookie.com embed.
	// When set they take precedence over the self-hosted URLs.
	StoryYouTubeID   string            `json:"storyYoutubeId,omitempty"`
	ConceptYouTubeID string            `json:"conceptYoutubeId,omitempty"`
	CompletionPct    int               `json:"completionPct"`
	ScrollEarned     bool              `json:"scrollEarned"`
	DoAndLearn       []DoLearnQuestion `json:"doAndLearn"`
	SelfCheck        []SelfCheckItem   `json:"selfCheck"`
	// TeachingBody is present only for lessons with authored teaching
	// content; absent lessons keep the catalogue-only flow.
	TeachingBody *TeachingBodyDTO `json:"teachingBody,omitempty"`
}

//go:embed media.json
var lessonMediaJSON []byte

type lessonMedia struct {
	StoryVideoURLs     map[string]string `json:"storyVideoUrls"`
	ConceptVideoURLs   map[string]string `json:"conceptVideoUrls"`
	StoryCaptionURLs   map[string]string `json:"storyCaptionUrls"`
	ConceptCaptionURLs map[string]string `json:"conceptCaptionUrls"`
	// Per-locale YouTube video IDs (11 characters), e.g. {"en": "...", "id": "..."}.
	StoryYouTubeIDs   map[string]string `json:"storyYoutubeIds"`
	ConceptYouTubeIDs map[string]string `json:"conceptYoutubeIds"`
}

type lessonMediaFile struct {
	Lessons map[string]lessonMedia `json:"lessons"`
}

func localeTextFromMap(values map[string]string) mathengine.LocaleText {
	return mathengine.LocaleText{EN: values["en"], ID: values["id"]}
}

// applyLessonMedia connects the compiled catalog to the runtime media source.
// Content can add per-lesson URLs without changing the Go catalog.
func applyLessonMedia(lessons []lessonDef) []lessonDef {
	var file lessonMediaFile
	if err := json.Unmarshal(lessonMediaJSON, &file); err != nil {
		return lessons
	}
	for i := range lessons {
		media, ok := file.Lessons[lessons[i].code]
		if !ok {
			continue
		}
		lessons[i].storyVideoURL = localeTextFromMap(media.StoryVideoURLs)
		lessons[i].conceptVideoURL = localeTextFromMap(media.ConceptVideoURLs)
		lessons[i].storyCaptionsURL = localeTextFromMap(media.StoryCaptionURLs)
		lessons[i].conceptCaptionsURL = localeTextFromMap(media.ConceptCaptionURLs)
		lessons[i].storyYouTubeID = localeTextFromMap(media.StoryYouTubeIDs)
		lessons[i].conceptYouTubeID = localeTextFromMap(media.ConceptYouTubeIDs)
	}
	return lessons
}

type lessonDef struct {
	code         string
	topicCode    string
	grade        int
	ageBand      string
	templateCode string
	skillCode    string
	title        mathengine.LocaleText
	storyVideo   mathengine.LocaleText
	conceptVideo mathengine.LocaleText
	// Media URLs are optional per locale; lessons without media keep the
	// illustrated placeholder while the content team supplies assets.
	storyVideoURL      mathengine.LocaleText
	conceptVideoURL    mathengine.LocaleText
	storyCaptionsURL   mathengine.LocaleText
	conceptCaptionsURL mathengine.LocaleText
	storyYouTubeID     mathengine.LocaleText
	conceptYouTubeID   mathengine.LocaleText
	selfCheck          []struct {
		key  string
		text mathengine.LocaleText
	}
}

type topicDef struct {
	code    string
	grade   int
	ageBand string
	title   mathengine.LocaleText
}

type lessonProgress struct {
	drafts             map[int]map[string]string
	draftUpdatedAt     map[int]int64
	solved             map[int]bool
	lastWrong          map[int]bool
	selfChecked        map[string]bool
	selfCheckUpdatedAt map[string]int64
	scrollEarned       bool
}

type Service struct {
	mu       sync.Mutex
	ledger   economy.Ledger
	store    state.Store
	loaded   map[string]bool
	topics   []topicDef
	lessons  []lessonDef
	progress map[string]map[string]*lessonProgress // studentID -> lessonCode -> progress
}

var (
	lessonBySkillOnce sync.Once
	lessonBySkillMap  map[string]string
)

// LessonCodeForSkill returns the first Space Academy lesson code mapped to a
// skill, or "" when no lesson exists yet. Safe for concurrent callers.
func LessonCodeForSkill(skillCode string) string {
	lessonBySkillOnce.Do(func() {
		_, lessons := buildCatalog()
		m := make(map[string]string, len(lessons))
		for _, l := range lessons {
			if l.skillCode != "" {
				if _, exists := m[l.skillCode]; !exists {
					m[l.skillCode] = l.code
				}
			}
		}
		lessonBySkillMap = m
	})
	return lessonBySkillMap[skillCode]
}

func NewService(ledger economy.Ledger) *Service {
	t, l := buildCatalog()
	return &Service{
		ledger:   ledger,
		loaded:   make(map[string]bool),
		topics:   t,
		lessons:  l,
		progress: make(map[string]map[string]*lessonProgress),
	}
}

func NewServiceWithStore(store state.Store, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.store = store
	return svc
}

type academyState struct {
	Lessons map[string]lessonProgressDTO `json:"lessons"`
}

type lessonProgressDTO struct {
	Drafts             map[int]map[string]string `json:"drafts"`
	DraftUpdatedAt     map[int]int64             `json:"draftUpdatedAt,omitempty"`
	Solved             map[int]bool              `json:"solved"`
	LastWrong          map[int]bool              `json:"lastWrong"`
	SelfChecked        map[string]bool           `json:"selfChecked"`
	SelfCheckUpdatedAt map[string]int64          `json:"selfCheckUpdatedAt,omitempty"`
	ScrollEarned       bool                      `json:"scrollEarned"`
}

func (p *lessonProgress) toDTO() lessonProgressDTO {
	drafts := make(map[int]map[string]string, len(p.drafts))
	for idx, answers := range p.drafts {
		copied := make(map[string]string, len(answers))
		for key, value := range answers {
			copied[key] = value
		}
		drafts[idx] = copied
	}
	solved := make(map[int]bool, len(p.solved))
	for idx, ok := range p.solved {
		solved[idx] = ok
	}
	lastWrong := make(map[int]bool, len(p.lastWrong))
	for idx, wrong := range p.lastWrong {
		lastWrong[idx] = wrong
	}
	selfChecked := make(map[string]bool, len(p.selfChecked))
	for key, checked := range p.selfChecked {
		selfChecked[key] = checked
	}
	draftUpdatedAt := make(map[int]int64, len(p.draftUpdatedAt))
	for idx, at := range p.draftUpdatedAt {
		draftUpdatedAt[idx] = at
	}
	selfCheckUpdatedAt := make(map[string]int64, len(p.selfCheckUpdatedAt))
	for key, at := range p.selfCheckUpdatedAt {
		selfCheckUpdatedAt[key] = at
	}
	return lessonProgressDTO{
		Drafts: drafts, DraftUpdatedAt: draftUpdatedAt, Solved: solved, LastWrong: lastWrong,
		SelfChecked: selfChecked, SelfCheckUpdatedAt: selfCheckUpdatedAt, ScrollEarned: p.scrollEarned,
	}
}

func (d lessonProgressDTO) toProgress() *lessonProgress {
	p := &lessonProgress{
		drafts: d.Drafts, draftUpdatedAt: d.DraftUpdatedAt, solved: d.Solved, lastWrong: d.LastWrong,
		selfChecked: d.SelfChecked, selfCheckUpdatedAt: d.SelfCheckUpdatedAt, scrollEarned: d.ScrollEarned,
	}
	if p.drafts == nil {
		p.drafts = make(map[int]map[string]string)
	}
	if p.solved == nil {
		p.solved = make(map[int]bool)
	}
	if p.lastWrong == nil {
		p.lastWrong = make(map[int]bool)
	}
	if p.selfChecked == nil {
		p.selfChecked = make(map[string]bool)
	}
	if p.draftUpdatedAt == nil {
		p.draftUpdatedAt = make(map[int]int64)
	}
	if p.selfCheckUpdatedAt == nil {
		p.selfCheckUpdatedAt = make(map[string]int64)
	}
	return p
}

// isUUID reports whether studentID is a real (PostgreSQL-backed) ID.
func isUUID(s string) bool { return reqguard.IsUUID(s) }

func (s *Service) ensureStudentLoaded(ctx context.Context, studentID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	s.mu.Lock()
	if s.loaded[studentID] {
		s.mu.Unlock()
		return nil
	}
	s.mu.Unlock()
	var st academyState
	if _, err := s.store.Load(ctx, studentID, "academy", &st); err != nil {
		return err
	}
	s.mu.Lock()
	if s.loaded[studentID] {
		s.mu.Unlock()
		return nil
	}
	if s.progress[studentID] == nil {
		s.progress[studentID] = make(map[string]*lessonProgress)
	}
	for code, dto := range st.Lessons {
		s.progress[studentID][code] = dto.toProgress()
	}
	s.loaded[studentID] = true
	s.mu.Unlock()
	return nil
}

func mergeLessonProgress(current, snapshot lessonProgressDTO) lessonProgressDTO {
	out := current
	if out.Drafts == nil {
		out.Drafts = make(map[int]map[string]string)
	}
	if out.Solved == nil {
		out.Solved = make(map[int]bool)
	}
	if out.LastWrong == nil {
		out.LastWrong = make(map[int]bool)
	}
	if out.SelfChecked == nil {
		out.SelfChecked = make(map[string]bool)
	}
	if out.DraftUpdatedAt == nil {
		out.DraftUpdatedAt = make(map[int]int64)
	}
	if out.SelfCheckUpdatedAt == nil {
		out.SelfCheckUpdatedAt = make(map[string]int64)
	}
	for idx, answers := range snapshot.Drafts {
		at, ok := out.DraftUpdatedAt[idx]
		if !ok || snapshot.DraftUpdatedAt[idx] >= at {
			out.Drafts[idx] = answers
			out.DraftUpdatedAt[idx] = snapshot.DraftUpdatedAt[idx]
		}
	}
	for idx, ok := range snapshot.Solved {
		out.Solved[idx] = out.Solved[idx] || ok
	}
	for idx, wrong := range snapshot.LastWrong {
		out.LastWrong[idx] = wrong
	}
	for key, checked := range snapshot.SelfChecked {
		at, ok := out.SelfCheckUpdatedAt[key]
		snapAt := snapshot.SelfCheckUpdatedAt[key]
		switch {
		case !ok:
			if snapAt > 0 {
				// A timestamped explicit uncheck may clear a legacy checkmark
				// that predates per-item timestamps.
				out.SelfChecked[key] = checked
				out.SelfCheckUpdatedAt[key] = snapAt
			} else {
				// Timestamp-free legacy snapshots must not erase a checkmark.
				out.SelfChecked[key] = out.SelfChecked[key] || checked
				out.SelfCheckUpdatedAt[key] = snapAt
			}
		case snapAt > 0 && snapAt >= at:
			out.SelfChecked[key] = checked
			out.SelfCheckUpdatedAt[key] = snapAt
		case snapAt == 0:
			// A timestamp-free snapshot is legacy data. Only OR it into
			// another timestamp-free record; a newer timestamped value wins.
			if at == 0 {
				out.SelfChecked[key] = out.SelfChecked[key] || checked
			}
		}
	}
	out.ScrollEarned = out.ScrollEarned || snapshot.ScrollEarned
	return out
}

func mergeAcademyState(currentRaw []byte, snapshot academyState) (any, error) {
	current := academyState{Lessons: make(map[string]lessonProgressDTO)}
	if len(currentRaw) > 0 {
		if err := json.Unmarshal(currentRaw, &current); err != nil {
			return nil, err
		}
	}
	if current.Lessons == nil {
		current.Lessons = make(map[string]lessonProgressDTO)
	}
	for code, snap := range snapshot.Lessons {
		if existing, ok := current.Lessons[code]; ok {
			current.Lessons[code] = mergeLessonProgress(existing, snap)
		} else {
			current.Lessons[code] = snap
		}
	}
	return current, nil
}

func (s *Service) persistStudent(ctx context.Context, studentID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	s.mu.Lock()
	st := academyState{Lessons: make(map[string]lessonProgressDTO)}
	for code, p := range s.progress[studentID] {
		st.Lessons[code] = p.toDTO()
	}
	s.mu.Unlock()
	if ms, ok := s.store.(state.MergeStore); ok {
		return ms.SaveMerged(ctx, studentID, "academy", func(current []byte) (any, error) {
			return mergeAcademyState(current, st)
		})
	}
	return s.store.Save(ctx, studentID, "academy", st)
}

func (s *Service) getProgLocked(studentID, lessonCode string) *lessonProgress {
	if s.progress[studentID] == nil {
		s.progress[studentID] = make(map[string]*lessonProgress)
	}
	p := s.progress[studentID][lessonCode]
	if p == nil {
		p = &lessonProgress{
			drafts:             make(map[int]map[string]string),
			draftUpdatedAt:     make(map[int]int64),
			solved:             make(map[int]bool),
			lastWrong:          make(map[int]bool),
			selfChecked:        make(map[string]bool),
			selfCheckUpdatedAt: make(map[string]int64),
		}
		s.progress[studentID][lessonCode] = p
	}
	return p
}

func completionPctFor(l lessonDef, p *lessonProgress) int {
	solvedCount := len(p.solved)
	checkedCount := 0
	for _, sc := range l.selfCheck {
		if p.selfChecked[sc.key] {
			checkedCount++
		}
	}
	totalUnits := 4 + len(l.selfCheck)
	if totalUnits == 0 {
		return 0
	}
	pct := ((solvedCount + checkedCount) * 100) / totalUnits
	if pct > 100 {
		pct = 100
	}
	return pct
}

func (s *Service) ListTopics(ctx context.Context, studentID string, grade int, locale string) ([]TopicSummary, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]TopicSummary, 0)
	for _, t := range s.topics {
		if grade > 0 && t.grade != grade {
			continue
		}
		lessons := make([]LessonSummary, 0)
		earned := 0
		for _, l := range s.lessons {
			if l.topicCode != t.code {
				continue
			}
			p := s.getProgLocked(studentID, l.code)
			if p.scrollEarned {
				earned++
			}
			lessons = append(lessons, LessonSummary{
				Code:          l.code,
				Title:         l.title.For(locale),
				AgeBand:       l.ageBand,
				CompletionPct: completionPctFor(l, p),
				ScrollEarned:  p.scrollEarned,
				SkillCode:     l.skillCode,
			})
		}
		out = append(out, TopicSummary{
			Code:          t.code,
			Grade:         t.grade,
			Title:         t.title.For(locale),
			AgeBand:       t.ageBand,
			ScrollsEarned: earned,
			TotalScrolls:  len(lessons),
			Lessons:       lessons,
		})
	}
	return out, nil
}

func (s *Service) findLesson(code string) (lessonDef, bool) {
	for _, l := range s.lessons {
		if l.code == code {
			return l, true
		}
	}
	return lessonDef{}, false
}

func seedForLessonQuestion(lessonCode string, idx int) int64 {
	var h int64 = 500
	for _, ch := range lessonCode {
		h = h*31 + int64(ch)
	}
	if h < 0 {
		h = -h
	}
	return h%100000 + int64(idx*17)
}

func (s *Service) GetLesson(ctx context.Context, studentID, lessonCode, locale string) (LessonDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	l, ok := s.findLesson(lessonCode)
	if !ok {
		return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
	}
	p := s.getProgLocked(studentID, lessonCode)
	return s.buildLessonDetailLocked(l, p, locale), nil
}

func (s *Service) SaveDraft(ctx context.Context, studentID, lessonCode, locale string, questionIndex int, answers map[string]string) (LessonDetail, error) {
	if err := reqguard.ValidateAnswers(answers); err != nil {
		return LessonDetail{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	s.mu.Lock()
	detail, err := func() (LessonDetail, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		if questionIndex < 1 || questionIndex > 4 {
			return LessonDetail{}, fmt.Errorf("%w: questionIndex must be 1..4", ErrInvalidInput)
		}
		p := s.getProgLocked(studentID, lessonCode)
		copied := make(map[string]string, len(answers))
		for k, v := range answers {
			copied[k] = v
		}
		p.drafts[questionIndex] = copied
		p.draftUpdatedAt[questionIndex] = time.Now().UnixNano()
		return s.buildLessonDetailLocked(l, p, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return LessonDetail{}, err
	}
	if err := s.persistStudent(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	return detail, nil
}

// CheckAnswer evaluates a Do & Learn answer; wrong answers allow unlimited Try Again retries
// while solving all 4 questions atomically awards 1 Star Scroll.
func (s *Service) CheckAnswer(ctx context.Context, studentID, lessonCode, locale string, questionIndex int, answers map[string]string) (mathengine.GradeResult, LessonDetail, error) {
	if err := reqguard.ValidateAnswers(answers); err != nil {
		return mathengine.GradeResult{}, LessonDetail{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return mathengine.GradeResult{}, LessonDetail{}, err
	}
	s.mu.Lock()
	var shouldAward bool
	res, detail, err := func() (mathengine.GradeResult, LessonDetail, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		if questionIndex < 1 || questionIndex > 4 {
			return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: questionIndex must be 1..4", ErrInvalidInput)
		}
		p := s.getProgLocked(studentID, lessonCode)
		copied := make(map[string]string, len(answers))
		for k, v := range answers {
			copied[k] = v
		}
		p.drafts[questionIndex] = copied
		p.draftUpdatedAt[questionIndex] = time.Now().UnixNano()

		seed := seedForLessonQuestion(l.code, questionIndex)
		prob, _ := mathengine.GenerateByCode(l.templateCode, seed, locale)
		gradeRes := mathengine.Grade(prob, answers)

		if gradeRes.IsCorrect {
			p.solved[questionIndex] = true
			p.lastWrong[questionIndex] = false
		} else {
			p.lastWrong[questionIndex] = true
		}

		// Award 1 Star Scroll once all 4 guided Do & Learn questions are solved.
		if len(p.solved) == 4 && !p.scrollEarned {
			if s.ledger == nil {
				p.scrollEarned = true
			} else {
				shouldAward = true
			}
		}
		return gradeRes, s.buildLessonDetailLocked(l, p, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return res, detail, err
	}

	var awardErr error
	if shouldAward {
		// Make the four solved answers durable before crediting: a crash after the credit must
		// never lose the progress that earned it. The scroll-retry path then only re-attempts the
		// (idempotent) credit.
		if err := s.persistStudent(ctx, studentID); err != nil {
			return res, detail, err
		}
		// Keep the ledger outside the service lock; the idempotency key makes
		// a retry after a transient failure safe.
		if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyScroll,
			Delta:          1,
			SourceType:     "SPACE_ACADEMY",
			SourceID:       lessonCode,
			IdempotencyKey: fmt.Sprintf("academy_scroll:%s:%s", studentID, lessonCode),
		}); err != nil {
			awardErr = fmt.Errorf("%w: %v", ErrRewardUnavailable, err)
		} else {
			s.mu.Lock()
			p := s.getProgLocked(studentID, lessonCode)
			p.scrollEarned = true
			if l, ok := s.findLesson(lessonCode); ok {
				detail = s.buildLessonDetailLocked(l, p, locale)
			}
			s.mu.Unlock()
		}
	}

	// Persist solved answers even if the reward failed, so the retry can use
	// the existing idempotency key without re-answering.
	if err := s.persistStudent(ctx, studentID); err != nil {
		return res, detail, err
	}
	if awardErr != nil {
		return res, detail, awardErr
	}
	return res, detail, nil
}

// RetryScrollAward lets a learner retry a failed Star Scroll credit after a
// reload, without re-answering the four already-solved questions.
func (s *Service) RetryScrollAward(ctx context.Context, studentID, lessonCode, locale string) (LessonDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	s.mu.Lock()
	l, ok := s.findLesson(lessonCode)
	if !ok {
		s.mu.Unlock()
		return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
	}
	p := s.getProgLocked(studentID, lessonCode)
	if len(p.solved) != 4 {
		s.mu.Unlock()
		return LessonDetail{}, fmt.Errorf("%w: all four Do & Learn questions must be solved first", ErrInvalidInput)
	}
	if p.scrollEarned {
		detail := s.buildLessonDetailLocked(l, p, locale)
		s.mu.Unlock()
		// A prior retry may have credited the ledger but failed to persist;
		// flush before reporting success so a reload cannot lose the scroll.
		if err := s.persistStudent(ctx, studentID); err != nil {
			return detail, err
		}
		return detail, nil
	}
	detail := s.buildLessonDetailLocked(l, p, locale)
	s.mu.Unlock()

	var awardErr error
	if s.ledger == nil {
		s.mu.Lock()
		s.getProgLocked(studentID, lessonCode).scrollEarned = true
		detail = s.buildLessonDetailLocked(l, s.getProgLocked(studentID, lessonCode), locale)
		s.mu.Unlock()
	} else {
		// The four solved answers must be durable before the ledger credit;
		// otherwise a failed save leaves a credited scroll without progress.
		if err := s.persistStudent(ctx, studentID); err != nil {
			return detail, err
		}
		if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyScroll,
			Delta:          1,
			SourceType:     "SPACE_ACADEMY",
			SourceID:       lessonCode,
			IdempotencyKey: fmt.Sprintf("academy_scroll:%s:%s", studentID, lessonCode),
		}); err != nil {
			awardErr = fmt.Errorf("%w: %v", ErrRewardUnavailable, err)
		} else {
			s.mu.Lock()
			p = s.getProgLocked(studentID, lessonCode)
			p.scrollEarned = true
			detail = s.buildLessonDetailLocked(l, p, locale)
			s.mu.Unlock()
		}
	}
	if err := s.persistStudent(ctx, studentID); err != nil {
		return detail, err
	}
	if awardErr != nil {
		return detail, awardErr
	}
	return detail, nil
}

func (s *Service) ToggleSelfCheck(ctx context.Context, studentID, lessonCode, itemKey string, checked bool, locale string) (LessonDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	s.mu.Lock()
	detail, err := func() (LessonDetail, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		valid := false
		for _, item := range l.selfCheck {
			if item.key == itemKey {
				valid = true
				break
			}
		}
		if !valid {
			return LessonDetail{}, fmt.Errorf("%w: self-check item %q not found", ErrInvalidInput, itemKey)
		}
		p := s.getProgLocked(studentID, lessonCode)
		p.selfChecked[itemKey] = checked
		p.selfCheckUpdatedAt[itemKey] = time.Now().UnixNano()
		return s.buildLessonDetailLocked(l, p, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return LessonDetail{}, err
	}
	if err := s.persistStudent(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	return detail, nil
}

func (s *Service) buildLessonDetailLocked(l lessonDef, p *lessonProgress, locale string) LessonDetail {
	qs := make([]DoLearnQuestion, 4)
	for i := 0; i < 4; i++ {
		idx := i + 1
		seed := seedForLessonQuestion(l.code, idx)
		prob, _ := mathengine.GenerateByCode(l.templateCode, seed, locale)
		item := DoLearnQuestion{
			Index:       idx,
			Question:    prob.Question,
			DraftAnswer: p.drafts[idx],
			Solved:      p.solved[idx],
			LastWrong:   p.lastWrong[idx],
		}
		if p.solved[idx] {
			sol := prob.Solution
			item.WorkedSolution = &sol
		}
		qs[i] = item
	}

	checks := make([]SelfCheckItem, len(l.selfCheck))
	for i, sc := range l.selfCheck {
		checks[i] = SelfCheckItem{
			Key:     sc.key,
			Label:   sc.text.For(locale),
			Checked: p.selfChecked[sc.key],
		}
	}

	return LessonDetail{
		Code:               l.code,
		TopicCode:          l.topicCode,
		Title:              l.title.For(locale),
		AgeBand:            l.ageBand,
		SkillCode:          l.skillCode,
		StoryVideoTitle:    l.storyVideo.For(locale),
		ConceptVideoTitle:  l.conceptVideo.For(locale),
		StoryVideoURL:      l.storyVideoURL.For(locale),
		ConceptVideoURL:    l.conceptVideoURL.For(locale),
		StoryCaptionsURL:   captionURLFor(l.storyCaptionsURL, locale),
		ConceptCaptionsURL: captionURLFor(l.conceptCaptionsURL, locale),
		StoryYouTubeID:     l.storyYouTubeID.For(locale),
		ConceptYouTubeID:   l.conceptYouTubeID.For(locale),
		CompletionPct:      completionPctFor(l, p),
		ScrollEarned:       p.scrollEarned,
		DoAndLearn:         qs,
		SelfCheck:          checks,
		TeachingBody:       teachingBodies[l.code].toDTO(locale),
	}
}

// captionURLFor never falls back across languages, because the page labels
// the track with the requested locale.
func captionURLFor(text mathengine.LocaleText, locale string) string {
	if locale == "id" {
		return text.ID
	}
	return text.EN
}

func buildCatalog() ([]topicDef, []lessonDef) {
	topics := []topicDef{
		{code: "g1-whole-numbers-1", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "Whole Numbers & Place Value", ID: "Bilangan Cacah & Nilai Tempat"}},
		{code: "g1-sub-patterns", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "Subtraction & Star Patterns", ID: "Pengurangan & Pola Bintang"}},
		{code: "g2-add-1000", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Addition within 1,000", ID: "Penjumlahan sampai 1.000"}},
		{code: "g2-bar-models", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Multiplication & Comparison Models", ID: "Perkalian & Model Perbandingan"}},
		{code: "g2-time", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Telling Time", ID: "Membaca Jam"}},
		{code: "g3-mul-div", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Multiplication & Division with Remainders", ID: "Perkalian & Pembagian Bersisa"}},
		{code: "g3-area-perim", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Area & Perimeter", ID: "Luas & Keliling"}},
		{code: "g4-factors-multiples", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Factors & Multiples (LCM/GCF)", ID: "Faktor & Kelipatan (KPK/FPB)"}},
		{code: "g4-decimals", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Decimals & Fractions of a Set", ID: "Desimal & Pecahan Himpunan"}},
		{code: "g5-percentage", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Percentage & Discounts", ID: "Persentase & Diskon"}},
		{code: "g5-ratio-volume", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Ratio & Cuboid Volume", ID: "Rasio & Volume Balok"}},
		{code: "g6-algebra-speed", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Algebra & Speed", ID: "Aljabar & Kecepatan"}},
		{code: "g6-circles-hots", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Circles & Supposition HOTS", ID: "Lingkaran & HOTS Pengandaian"}},
		{code: "g1-numbers-10", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "Counting Objects & Zero", ID: "Menghitung Benda & Bilangan Nol"}},
		{code: "g1-shapes-patterns", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "2D Shapes & Sides", ID: "Bangun Datar & Sisi"}},
		{code: "g1-time-graphs", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "Clocks & Picture Graphs", ID: "Jam & Grafik Gambar"}},
		{code: "g2-fractions", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Introduction to Fractions", ID: "Pengenalan Pecahan"}},
		{code: "g2-money-graphs", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Coins & Scaled Graphs", ID: "Koin & Grafik Berskala"}},
		{code: "g3-numbers-10000", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Numbers to 10,000 & Rounding", ID: "Bilangan sampai 10.000 & Pembulatan"}},
		{code: "g3-fractions", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Equivalent & Related Fractions", ID: "Pecahan Senilai & Terkait"}},
		{code: "g3-angles-graphs", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Angles & Bar Graphs", ID: "Sudut & Diagram Batang"}},
		{code: "g4-whole-ops", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Multi-Digit Operations & Order", ID: "Operasi Bilangan Besar & Urutan Hitung"}},
		{code: "g4-fractions", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Mixed Numbers & Fractions of a Set", ID: "Bilangan Campuran & Pecahan Himpunan"}},
		{code: "g4-geometry-angles", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Straight-Line Angles & Symmetry", ID: "Sudut Berpelurus & Simetri Lipat"}},
		{code: "g5-whole-ops", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Millions & Bracket Expressions", ID: "Jutaan & Operasi Bertanda Kurung"}},
		{code: "g5-fractions-ops", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Fraction Multiplication", ID: "Perkalian Pecahan"}},
		{code: "g5-angles-average", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Angles at a Point & Average", ID: "Sudut di Satu Titik & Rata-rata"}},
		{code: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Fractions Division & % Change", ID: "Pembagian Pecahan & Persen Perubahan"}},
		{code: "g6-speed-motion", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Speed, Distance & Time", ID: "Kecepatan, Jarak & Waktu"}},
		{code: "g6-data-pie", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Pie Charts & Composite Angles", ID: "Diagram Lingkaran & Sudut Gabungan"}},
		{code: "g6-geo-vol-coord", grade: 6, ageBand: "11-13", title: mathengine.LocaleText{EN: "Angles, 3D Nets, Coordinates & Volume", ID: "Sudut, Jaring-Jaring 3D, Koordinat & Volume"}},
		{code: "g1-measurement-money", grade: 1, ageBand: "6-8", title: mathengine.LocaleText{EN: "Measurement, Time & Coins", ID: "Pengukuran, Waktu & Koin"}},
		{code: "g2-measurement-shapes", grade: 2, ageBand: "7-9", title: mathengine.LocaleText{EN: "Measurement & 3D Shapes", ID: "Pengukuran & Bangun Ruang"}},
		{code: "g3-measurement-time", grade: 3, ageBand: "8-10", title: mathengine.LocaleText{EN: "Measurement, Money & Time", ID: "Pengukuran, Uang & Waktu"}},
		{code: "g4-data-hots", grade: 4, ageBand: "9-11", title: mathengine.LocaleText{EN: "Bar Graphs & Problem Solving", ID: "Diagram Batang & Strategi Soal"}},
		{code: "g5-rates-heuristics", grade: 5, ageBand: "10-12", title: mathengine.LocaleText{EN: "Unit Rates & Problem Solving", ID: "Laju Satuan & Strategi Soal"}},
	}

	lessons := []lessonDef{
		{
			code: "g1-wn-l1", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_add_within_20", skillCode: "num-add-within-20",
			title:        mathengine.LocaleText{EN: "Counting On & Adding within 20", ID: "Hitung Maju & Penjumlahan sampai 20"},
			storyVideo:   mathengine.LocaleText{EN: "Counting Blue & Gold Stars on Terra Pebble", ID: "Menghitung Bintang Biru & Emas di Planet Kerikil"},
			conceptVideo: mathengine.LocaleText{EN: "Using a Number Line to Add", ID: "Menggunakan Garis Bilangan untuk Penjumlahan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "count_20", text: mathengine.LocaleText{EN: "I can count on from the larger number within 20.", ID: "Saya bisa menghitung maju dari bilangan lebih besar sampai 20."}},
				{key: "numline_add", text: mathengine.LocaleText{EN: "I can add two numbers using a number line.", ID: "Saya bisa menjumlahkan dua bilangan memakai garis bilangan."}},
			},
		},
		{
			code: "g1-wn-l2", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_place_value_tens_ones", skillCode: "num-place-value-100",
			title:        mathengine.LocaleText{EN: "Tens and Ones up to 100", ID: "Puluhan dan Satuan sampai 100"},
			storyVideo:   mathengine.LocaleText{EN: "Packing Star Rocks in Bundles of 10", ID: "Mengemas Batu Bintang per 10"},
			conceptVideo: mathengine.LocaleText{EN: "Breaking Numbers into Tens and Ones", ID: "Menguraikan Bilangan Menjadi Puluhan & Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "tens_ones", text: mathengine.LocaleText{EN: "I can split any 2-digit number into tens and ones.", ID: "Saya bisa menguraikan bilangan 2 angka menjadi puluhan dan satuan."}},
			},
		},
		{
			code: "g1-sp-l1", topicCode: "g1-sub-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_sub_within_20", skillCode: "num-sub-within-20",
			title:        mathengine.LocaleText{EN: "Taking Away within 20", ID: "Pengurangan sampai 20"},
			storyVideo:   mathengine.LocaleText{EN: "Sharing Space Stickers", ID: "Berbagi Stiker Antariksa"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Backwards to Subtract", ID: "Menghitung Mundur untuk Pengurangan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "sub_20", text: mathengine.LocaleText{EN: "I can subtract numbers within 20 accurately.", ID: "Saya bisa mengurangkan bilangan sampai 20 dengan tepat."}},
			},
		},
		{
			code: "g2-a1k-l1", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_add_within_1000", skillCode: "num-add-1000",
			title:        mathengine.LocaleText{EN: "Vertical Addition with Regrouping", ID: "Penjumlahan Bersusun dengan Menyimpan"},
			storyVideo:   mathengine.LocaleText{EN: "Moon Rock Delivery on Planet Tropica", ID: "Pengiriman Batu Bulan di Planet Tropika"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Ones, Tens, and Hundreds", ID: "Menjumlahkan Satuan, Puluhan, dan Ratusan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "add_1000", text: mathengine.LocaleText{EN: "I can regroup ones and tens when adding 3-digit numbers.", ID: "Saya bisa menyimpan satuan & puluhan saat menjumlahkan 3 angka."}},
			},
		},
		{
			code: "g2-bm-l1", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_bar_model_compare", skillCode: "wp-bar-model-compare",
			title:        mathengine.LocaleText{EN: "Solving 'More Than' with Bar Models", ID: "Menyelesaikan Soal 'Lebih Banyak' dengan Model Batang"},
			storyVideo:   mathengine.LocaleText{EN: "Comparing Cosmic Card Collections", ID: "Membandingkan Koleksi Kartu Kosmik"},
			conceptVideo: mathengine.LocaleText{EN: "Drawing Two Bars to Compare Quantities", ID: "Menggambar Dua Batang untuk Membandingkan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "draw_bar", text: mathengine.LocaleText{EN: "I can draw a comparison bar model for word problems.", ID: "Saya bisa menggambar model batang perbandingan untuk soal cerita."}},
			},
		},
		{
			code: "g2-tm-l1", topicCode: "g2-time", grade: 2, ageBand: "7-9",
			templateCode: "g2_clock_minutes", skillCode: "measure-elapsed-minutes",
			title:        mathengine.LocaleText{EN: "Reading a Clock & Counting Minutes", ID: "Membaca Jam & Menghitung Selisih Menit"},
			storyVideo:   mathengine.LocaleText{EN: "Countdown at the Tropica Launch Pad", ID: "Hitung Mundur di Landasan Tropika"},
			conceptVideo: mathengine.LocaleText{EN: "Turn the Hands, Count the Minutes", ID: "Putar Jarum, Hitung Menitnya"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "read_clock", text: mathengine.LocaleText{EN: "I can show a time by turning the minute hand.", ID: "Saya bisa menunjukkan waktu dengan memutar jarum menit."}},
				{key: "elapsed_minutes", text: mathengine.LocaleText{EN: "I can count how many minutes pass between two times.", ID: "Saya bisa menghitung selisih menit antara dua waktu."}},
			},
		},
		{
			code: "g3-md-l1", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_div_with_remainder", skillCode: "num-div-remainder",
			title:        mathengine.LocaleText{EN: "Packing Star Crystals with Remainders", ID: "Mengemas Kristal Bintang dengan Sisa"},
			storyVideo:   mathengine.LocaleText{EN: "Aquaris Cargo Boxes", ID: "Kotak Kargo Planet Akuaris"},
			conceptVideo: mathengine.LocaleText{EN: "Quotient and Remainder Explained", ID: "Penjelasan Hasil Bagi dan Sisa"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "div_rem", text: mathengine.LocaleText{EN: "I can find both quotient and remainder in division.", ID: "Saya bisa mencari hasil bagi dan sisa pembagian."}},
			},
		},
		{
			code: "g3-ap-l1", topicCode: "g3-area-perim", grade: 3, ageBand: "8-10",
			templateCode: "g3_area_perimeter_rect", skillCode: "geo-area-perimeter-rect",
			title:        mathengine.LocaleText{EN: "Solar Panel Area vs Perimeter", ID: "Luas vs Keliling Panel Surya"},
			storyVideo:   mathengine.LocaleText{EN: "Building Solar Wings on Aquaris", ID: "Membangun Sayap Surya di Akuaris"},
			conceptVideo: mathengine.LocaleText{EN: "Length × Width vs Walking Around the Edge", ID: "Panjang × Lebar vs Mengelilingi Sisi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "area_perim", text: mathengine.LocaleText{EN: "I can tell the difference between area (cm²) and perimeter (cm).", ID: "Saya bisa membedakan luas (cm²) dan keliling (cm)."}},
			},
		},
		{
			code: "g4-fm-l1", topicCode: "g4-factors-multiples", grade: 4, ageBand: "9-11",
			templateCode: "g4_lcm_gcf", skillCode: "num-factors-multiples",
			title:        mathengine.LocaleText{EN: "Syncing Space Beacons with LCM", ID: "Menyelaraskan Mercusuar Antariksa dengan KPK"},
			storyVideo:   mathengine.LocaleText{EN: "Flashing Crystals of Crystalia", ID: "Kristal Berkedip di Planet Kristalia"},
			conceptVideo: mathengine.LocaleText{EN: "Finding the Lowest Common Multiple", ID: "Menentukan Kelipatan Persekutuan Terkecil"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "lcm", text: mathengine.LocaleText{EN: "I can find the LCM of two whole numbers.", ID: "Saya bisa menentukan KPK dari dua bilangan."}},
			},
		},
		{
			code: "g4-dec-l1", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_add_sub", skillCode: "dec-add-sub",
			title:        mathengine.LocaleText{EN: "Adding Tenths & Hundredths", ID: "Menjumlahkan Persepuluhan & Perseratusan"},
			storyVideo:   mathengine.LocaleText{EN: "Rover Distance Log", ID: "Catatan Jarak Rover"},
			conceptVideo: mathengine.LocaleText{EN: "Aligning Decimal Points Correctly", ID: "Menyejajarkan Tanda Desimal dengan Benar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "dec_add", text: mathengine.LocaleText{EN: "I can add decimals accurately.", ID: "Saya bisa menjumlahkan bilangan desimal dengan tepat."}},
			},
		},
		{
			code: "g5-pct-l1", topicCode: "g5-percentage", grade: 5, ageBand: "10-12",
			templateCode: "g5_percentage_discount", skillCode: "pct-discount",
			title:        mathengine.LocaleText{EN: "Calculating Galaxy Week Discounts", ID: "Menghitung Diskon Pekan Galaksi"},
			storyVideo:   mathengine.LocaleText{EN: "Shopping in Lumina Star Market", ID: "Belanja di Pasar Bintang Lumina"},
			conceptVideo: mathengine.LocaleText{EN: "Finding Part of 100%", ID: "Menghitung Bagian dari 100%"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "pct_disc", text: mathengine.LocaleText{EN: "I can compute sale prices after a percentage discount.", ID: "Saya bisa menghitung harga akhir setelah diskon persen."}},
			},
		},
		{
			code: "g5-rv-l1", topicCode: "g5-ratio-volume", grade: 5, ageBand: "10-12",
			templateCode: "g5_ratio_word_problem", skillCode: "ratio-two-quantities",
			title:        mathengine.LocaleText{EN: "Solving Ratio Word Problems with Units", ID: "Menyelesaikan Soal Rasio dengan Unit"},
			storyVideo:   mathengine.LocaleText{EN: "Sorting Lumina Gems", ID: "Menyortir Permata Lumina"},
			conceptVideo: mathengine.LocaleText{EN: "Unit Method for Two-Quantity Ratios", ID: "Metode Unit untuk Rasio Dua Kuantitas"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "ratio_unit", text: mathengine.LocaleText{EN: "I can find 1 unit from a ratio and total.", ID: "Saya bisa mencari nilai 1 unit dari rasio dan total."}},
			},
		},
		{
			code: "g6-as-l1", topicCode: "g6-algebra-speed", grade: 6, ageBand: "11-13",
			templateCode: "g6_algebra_linear", skillCode: "alg-linear-eq",
			title:        mathengine.LocaleText{EN: "Balancing Simple Equations", ID: "Menyeimbangkan Persamaan Sederhana"},
			storyVideo:   mathengine.LocaleText{EN: "The Balance Vault of Solaris", ID: "Brankas Keseimbangan Planet Solaris"},
			conceptVideo: mathengine.LocaleText{EN: "Isolating the Unknown Variable x", ID: "Mencari Nilai Variabel x"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "alg_x", text: mathengine.LocaleText{EN: "I can solve simple linear equations for x.", ID: "Saya bisa menyelesaikan persamaan linear sederhana untuk x."}},
			},
		},
		{
			code: "g6-ch-l1", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_circle_circumference", skillCode: "geo-circles",
			title:        mathengine.LocaleText{EN: "Measuring Orbit Ring Circumference", ID: "Mengukur Keliling Cincin Orbit"},
			storyVideo:   mathengine.LocaleText{EN: "Solaris Ring Architects", ID: "Arsitek Cincin Solaris"},
			conceptVideo: mathengine.LocaleText{EN: "Using π = 22/7 to Find Circumference", ID: "Menggunakan π = 22/7 untuk Keliling Lingkaran"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "circle_c", text: mathengine.LocaleText{EN: "I can compute circumference from radius or diameter.", ID: "Saya bisa menghitung keliling dari jari-jari atau diameter."}},
			},
		},
		{
			code: "g1-n10-l1", topicCode: "g1-numbers-10", grade: 1, ageBand: "6-8",
			templateCode: "g1_count_objects_10", skillCode: "num-count-objects-10",
			title:        mathengine.LocaleText{EN: "Counting Cosmic Objects to 10", ID: "Menghitung Benda Kosmik sampai 10"},
			storyVideo:   mathengine.LocaleText{EN: "Stars on Terra Pebble's Launchpad", ID: "Bintang di Landasan Planet Kerikil"},
			conceptVideo: mathengine.LocaleText{EN: "One-to-One Counting up to 10", ID: "Menghitung Satu per Satu sampai 10"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "count_obj_10", text: mathengine.LocaleText{EN: "I can count up to 10 objects without skipping any.", ID: "Saya bisa menghitung sampai 10 benda tanpa terlewat."}},
			},
		},
		{
			code: "g1-sh-l1", topicCode: "g1-shapes-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_shapes_sides_corners", skillCode: "geo-2d-sides-corners",
			title:        mathengine.LocaleText{EN: "Exploring Sides of 2D Shapes", ID: "Mengenal Sisi Bangun Datar"},
			storyVideo:   mathengine.LocaleText{EN: "Building a Rover Hatch with Shapes", ID: "Membuat Pintu Rover dari Bangun Datar"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Straight Sides on Polygons", ID: "Menghitung Sisi Lurus pada Bangun Datar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "sides_2d", text: mathengine.LocaleText{EN: "I can count straight sides of triangles, squares, and hexagons.", ID: "Saya bisa menghitung sisi segitiga, persegi, dan segi enam."}},
			},
		},
		{
			code: "g1-tg-l1", topicCode: "g1-time-graphs", grade: 1, ageBand: "6-8",
			templateCode: "g1_pictograph_read", skillCode: "data-pictograph-read",
			title:        mathengine.LocaleText{EN: "Reading Star Picture Graphs", ID: "Membaca Grafik Gambar Bintang"},
			storyVideo:   mathengine.LocaleText{EN: "Sticker Chart at Cadet Camp", ID: "Tabel Stiker di Kemah Kadet"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Rows in a Picture Graph", ID: "Menjumlahkan Baris pada Grafik Gambar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "picto_g1", text: mathengine.LocaleText{EN: "I can read and total data from a picture graph.", ID: "Saya bisa membaca dan menjumlah data grafik gambar."}},
			},
		},
		{
			code: "g2-fr-l1", topicCode: "g2-fractions", grade: 2, ageBand: "7-9",
			templateCode: "g2_fraction_shaded", skillCode: "frac-read-shaded",
			title:        mathengine.LocaleText{EN: "Reading Shaded Fraction Bars", ID: "Membaca Batang Pecahan"},
			storyVideo:   mathengine.LocaleText{EN: "Sharing Energy Bars on Tropica", ID: "Berbagi Batang Energi di Planet Tropika"},
			conceptVideo: mathengine.LocaleText{EN: "Numerator & Denominator Basics", ID: "Dasar Pembilang & Penyebut"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "read_frac", text: mathengine.LocaleText{EN: "I can write the fraction for a shaded bar.", ID: "Saya bisa menuliskan pecahan dari bagian yang diarsir."}},
			},
		},
		{
			code: "g2-fr-l2", topicCode: "g2-fractions", grade: 2, ageBand: "7-9",
			templateCode: "g2_add_like_fractions", skillCode: "frac-add-like-g2",
			title:        mathengine.LocaleText{EN: "Adding Like Fractions", ID: "Menjumlahkan Pecahan Sama Penyebut"},
			storyVideo:   mathengine.LocaleText{EN: "Combining Rain Gauge Slices", ID: "Menggabungkan Bagian Penakar Hujan"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Numerators with Equal Parts", ID: "Menjumlahkan Pembilang pada Penyebut Sama"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "add_like_g2", text: mathengine.LocaleText{EN: "I can add two fractions with the same denominator.", ID: "Saya bisa menjumlahkan dua pecahan berpenyebut sama."}},
			},
		},
		{
			code: "g2-mg-l1", topicCode: "g2-money-graphs", grade: 2, ageBand: "7-9",
			templateCode: "g2_scaled_pictograph", skillCode: "data-pictograph-scaled",
			title:        mathengine.LocaleText{EN: "Multiplying in Scaled Picture Graphs", ID: "Perkalian pada Grafik Gambar Berskala"},
			storyVideo:   mathengine.LocaleText{EN: "Tallying Firefly Stars on Tropica", ID: "Menghitung Bintang Kunang-kunang"},
			conceptVideo: mathengine.LocaleText{EN: "Reading Graph Keys (Scale of 2 or 5)", ID: "Membaca Skala Simbol 2 atau 5"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "scaled_picto", text: mathengine.LocaleText{EN: "I can use the symbol key to find total values.", ID: "Saya bisa memakai kunci skala untuk menghitung total."}},
			},
		},
		{
			code: "g3-n10k-l1", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_round_nearest_100", skillCode: "num-round-100",
			title:        mathengine.LocaleText{EN: "Rounding to the Nearest 100", ID: "Membulatkan ke Ratusan Terdekat"},
			storyVideo:   mathengine.LocaleText{EN: "Estimating Coral Depth on Aquaris", ID: "Memperkirakan Kedalaman Karang Akuaris"},
			conceptVideo: mathengine.LocaleText{EN: "Checking the Tens Digit to Round", ID: "Mengecek Angka Puluhan saat Membulatkan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "round_100", text: mathengine.LocaleText{EN: "I can round 4-digit numbers to the nearest hundred.", ID: "Saya bisa membulatkan bilangan ke ratusan terdekat."}},
			},
		},
		{
			code: "g3-fr-l1", topicCode: "g3-fractions", grade: 3, ageBand: "8-10",
			templateCode: "g3_simplify_fraction", skillCode: "frac-simplify",
			title:        mathengine.LocaleText{EN: "Simplifying Fractions", ID: "Menyederhanakan Pecahan"},
			storyVideo:   mathengine.LocaleText{EN: "Cutting Reef Pie into Fewer Slices", ID: "Memotong Pai Karang Lebih Sederhana"},
			conceptVideo: mathengine.LocaleText{EN: "Dividing Top and Bottom Equally", ID: "Membagi Pembilang dan Penyebut Sama Besar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "simp_frac", text: mathengine.LocaleText{EN: "I can reduce fractions to simplest form.", ID: "Saya bisa menyederhanakan pecahan ke bentuk terkecil."}},
			},
		},
		{
			code: "g3-fr-l2", topicCode: "g3-fractions", grade: 3, ageBand: "8-10",
			templateCode: "g3_sub_related_fractions", skillCode: "frac-sub-related",
			title:        mathengine.LocaleText{EN: "Subtracting Related Fractions", ID: "Mengurangkan Pecahan Terkait"},
			storyVideo:   mathengine.LocaleText{EN: "Sharing Oxygen Cells Underwater", ID: "Berbagi Sel Oksigen di Bawah Laut"},
			conceptVideo: mathengine.LocaleText{EN: "Finding a Common Denominator", ID: "Menyamakan Penyebut Pecahan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "sub_rel_frac", text: mathengine.LocaleText{EN: "I can subtract fractions with related denominators.", ID: "Saya bisa mengurangkan pecahan dengan penyebut terkait."}},
			},
		},
		{
			code: "g3-ag-l1", topicCode: "g3-angles-graphs", grade: 3, ageBand: "8-10",
			templateCode: "g3_angle_types_mcq", skillCode: "geo-angle-types",
			title:        mathengine.LocaleText{EN: "Acute, Right & Obtuse Angles", ID: "Sudut Lancip, Siku-siku & Tumpul"},
			storyVideo:   mathengine.LocaleText{EN: "Submarine Periscope Turns", ID: "Putaran Periskop Kapal Selam"},
			conceptVideo: mathengine.LocaleText{EN: "Comparing Angles to 90°", ID: "Membandingkan Sudut terhadap 90°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "angle_type", text: mathengine.LocaleText{EN: "I can classify acute, right, and obtuse angles.", ID: "Saya bisa membedakan sudut lancip, siku-siku, dan tumpul."}},
			},
		},
		{
			code: "g4-wo-l1", topicCode: "g4-whole-ops", grade: 4, ageBand: "9-11",
			templateCode: "g4_order_ops_basic", skillCode: "num-order-ops-g4",
			title:        mathengine.LocaleText{EN: "Multiply Before Add & Subtract", ID: "Perkalian Sebelum Penjumlahan"},
			storyVideo:   mathengine.LocaleText{EN: "Sorting Prism Energy Crates", ID: "Menyortir Peti Energi Prisma"},
			conceptVideo: mathengine.LocaleText{EN: "Why Order of Operations Matters", ID: "Mengapa Urutan Operasi Penting"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "ops_order_g4", text: mathengine.LocaleText{EN: "I always multiply before adding or subtracting.", ID: "Saya selalu mengerjakan perkalian sebelum penjumlahan."}},
			},
		},
		{
			code: "g4-fr-l1", topicCode: "g4-fractions", grade: 4, ageBand: "9-11",
			templateCode: "g4_improper_to_mixed", skillCode: "frac-improper-to-mixed",
			title:        mathengine.LocaleText{EN: "Converting Improper to Mixed Numbers", ID: "Mengubah Pecahan Biasa ke Campuran"},
			storyVideo:   mathengine.LocaleText{EN: "Crystal Juice Jars of Crystalia", ID: "Stoples Jus Kristal Planet Kristalia"},
			conceptVideo: mathengine.LocaleText{EN: "Using Remainder to Build Mixed Numbers", ID: "Memakai Sisa Pembagian untuk Pecahan Campuran"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "imp_mix", text: mathengine.LocaleText{EN: "I can convert improper fractions into mixed numbers.", ID: "Saya bisa mengubah pecahan biasa ke bilangan campuran."}},
			},
		},
		{
			code: "g4-ga-l1", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_straight_line_angle", skillCode: "geo-straight-line-angle",
			title:        mathengine.LocaleText{EN: "Finding Angles on a Straight Line", ID: "Mencari Sudut pada Garis Lurus"},
			storyVideo:   mathengine.LocaleText{EN: "Laser Mirrors in Amethyst Caves", ID: "Cermin Laser di Gua Ametis"},
			conceptVideo: mathengine.LocaleText{EN: "Subtracting from 180°", ID: "Mengurangkan dari 180°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "line_180", text: mathengine.LocaleText{EN: "I can find unknown angles on a straight line.", ID: "Saya bisa mencari sudut yang hilang pada garis lurus."}},
			},
		},
		{
			code: "g4-ga-l2", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_symmetry_lines_mcq", skillCode: "geo-line-symmetry",
			title:        mathengine.LocaleText{EN: "Counting Lines of Symmetry", ID: "Menghitung Sumbu Simetri"},
			storyVideo:   mathengine.LocaleText{EN: "Balancing Prism Bridges", ID: "Menyeimbangkan Jembatan Prisma"},
			conceptVideo: mathengine.LocaleText{EN: "Folding Shapes to Check Symmetry", ID: "Melipat Bangun untuk Cek Simetri"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "sym_lines", text: mathengine.LocaleText{EN: "I can count lines of symmetry on common shapes.", ID: "Saya bisa menghitung sumbu simetri bangun datar."}},
			},
		},
		{
			code: "g5-wo-l1", topicCode: "g5-whole-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_order_ops_brackets", skillCode: "num-order-ops-brackets",
			title:        mathengine.LocaleText{EN: "BODMAS / Brackets First", ID: "Urutan Operasi dengan Kurung"},
			storyVideo:   mathengine.LocaleText{EN: "Lumina Rail Control Equations", ID: "Rumus Kendali Kereta Orbit Lumina"},
			conceptVideo: mathengine.LocaleText{EN: "Step-by-Step Bracket Evaluation", ID: "Langkah Evaluasi Tanda Kurung"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "bodmas_g5", text: mathengine.LocaleText{EN: "I solve brackets before multiplying, adding, or subtracting.", ID: "Saya mengerjakan tanda kurung lebih dulu."}},
			},
		},
		{
			code: "g5-fo-l1", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_mul_two_fractions", skillCode: "frac-mul-fractions",
			title:        mathengine.LocaleText{EN: "Multiplying Two Fractions", ID: "Mengalikan Dua Pecahan"},
			storyVideo:   mathengine.LocaleText{EN: "Half of a Neon Solar Garden", ID: "Setengah dari Taman Surya Neon"},
			conceptVideo: mathengine.LocaleText{EN: "Multiply Across & Simplify", ID: "Kalikan Lurus lalu Sederhanakan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "mul_frac_g5", text: mathengine.LocaleText{EN: "I can multiply two fractions and simplify.", ID: "Saya bisa mengalikan dua pecahan dan menyederhanakannya."}},
			},
		},
		{
			code: "g5-aa-l1", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_angles_at_point", skillCode: "geo-angles-at-point",
			title:        mathengine.LocaleText{EN: "360° Around a Point", ID: "Sudut 360° di Satu Titik"},
			storyVideo:   mathengine.LocaleText{EN: "Star Junction Compass Hub", ID: "Kompas Persimpangan Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Subtracting Known Angles from 360°", ID: "Mengurangkan Sudut Diketahui dari 360°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "point_360", text: mathengine.LocaleText{EN: "I can find a missing angle around a point.", ID: "Saya bisa mencari sudut yang hilang di satu titik."}},
			},
		},
		{
			code: "g5-aa-l2", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_average_mean", skillCode: "data-average",
			title:        mathengine.LocaleText{EN: "Finding the Average (Mean)", ID: "Menghitung Rata-rata (Mean)"},
			storyVideo:   mathengine.LocaleText{EN: "Daily Power Scores in Lumina", ID: "Skor Energi Harian di Lumina"},
			conceptVideo: mathengine.LocaleText{EN: "Total Sum Divided by Count", ID: "Jumlah Total Dibagi Banyak Data"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "avg_mean", text: mathengine.LocaleText{EN: "I can compute the mean of a list of numbers.", ID: "Saya bisa menghitung rata-rata dari sekumpulan data."}},
			},
		},
		{
			code: "g6-fpr-l1", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_fraction_divide", skillCode: "frac-divide",
			title:        mathengine.LocaleText{EN: "Dividing Fractions by Fractions", ID: "Membagi Pecahan dengan Pecahan"},
			storyVideo:   mathengine.LocaleText{EN: "Solaris Energy Partitioning", ID: "Membagi Paket Energi Solaris"},
			conceptVideo: mathengine.LocaleText{EN: "Keep, Flip & Multiply", ID: "Tetap, Balik, dan Kalikan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "div_frac_g6", text: mathengine.LocaleText{EN: "I can divide one fraction by another accurately.", ID: "Saya bisa membagi pecahan dengan pecahan dengan tepat."}},
			},
		},
		{
			code: "g6-sm-l1", topicCode: "g6-speed-motion", grade: 6, ageBand: "11-13",
			templateCode: "g6_speed_find_distance", skillCode: "rate-speed-distance",
			title:        mathengine.LocaleText{EN: "The Distance-Speed-Time Triangle", ID: "Segitiga Jarak-Kecepatan-Waktu"},
			storyVideo:   mathengine.LocaleText{EN: "Solar Shuttle Flight Plans", ID: "Rencana Terbang Pesawat Solaris"},
			conceptVideo: mathengine.LocaleText{EN: "Distance = Speed × Time", ID: "Jarak = Kecepatan × Waktu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "dst_dist", text: mathengine.LocaleText{EN: "I can find distance when speed and time are given.", ID: "Saya bisa menghitung jarak dari kecepatan dan waktu."}},
			},
		},
		{
			code: "g6-sm-l2", topicCode: "g6-speed-motion", grade: 6, ageBand: "11-13",
			templateCode: "g6_speed_meeting_time", skillCode: "rate-speed-meeting",
			title:        mathengine.LocaleText{EN: "Combined Speed & Meeting Time", ID: "Kecepatan Gabungan & Berpapasan"},
			storyVideo:   mathengine.LocaleText{EN: "Two Rovers Meet at Dawn", ID: "Dua Rover Bertemu di Fajar"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Speeds Toward Each Other", ID: "Menjumlahkan Kecepatan Saling Mendekat"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "dst_meet", text: mathengine.LocaleText{EN: "I can solve meeting-time problems using combined speed.", ID: "Saya bisa menghitung waktu berpapasan dua benda."}},
			},
		},
		{
			code: "g6-dp-l1", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_pie_chart_read", skillCode: "data-pie-chart",
			title:        mathengine.LocaleText{EN: "Interpreting Percentage Pie Charts", ID: "Membaca Diagram Lingkaran Persen"},
			storyVideo:   mathengine.LocaleText{EN: "Solaris Citizen Poll Results", ID: "Hasil Survei Warga Solaris"},
			conceptVideo: mathengine.LocaleText{EN: "Converting Slice Percentages to Counts", ID: "Mengubah Persen Juring ke Jumlah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "pie_read", text: mathengine.LocaleText{EN: "I can find exact counts from pie chart percentages.", ID: "Saya bisa mencari jumlah data dari persen diagram lingkaran."}},
			},
		},
		{
			code: "g6-as-l2", topicCode: "g6-algebra-speed", grade: 6, ageBand: "11-13",
			templateCode: "g6_algebra_evaluate", skillCode: "alg-evaluate-expr",
			title:        mathengine.LocaleText{EN: "Evaluating Algebraic Expressions", ID: "Menghitung Nilai Ekspresi Aljabar"},
			storyVideo:   mathengine.LocaleText{EN: "Powering Up the Zenith Console", ID: "Menyalakan Konsol Energi Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Substituting Values into Expressions", ID: "Mengganti Variabel dengan Nilai Bilangan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "alg_eval", text: mathengine.LocaleText{EN: "I can substitute a given number into an algebraic expression accurately.", ID: "Saya bisa mengganti variabel dengan angka dan menghitung nilainya dengan tepat."}},
			},
		},
		{
			code: "g6-as-l3", topicCode: "g6-algebra-speed", grade: 6, ageBand: "11-13",
			templateCode: "g6_algebra_simplify_mcq", skillCode: "alg-simplify-expr",
			title:        mathengine.LocaleText{EN: "Simplifying Algebraic Expressions", ID: "Menyederhanakan Ekspresi Aljabar"},
			storyVideo:   mathengine.LocaleText{EN: "Sorting Cargo Crates by Label", ID: "Mengelompokkan Peti Kargo Berdasarkan Label"},
			conceptVideo: mathengine.LocaleText{EN: "Combining Like Terms Safely", ID: "Menggabungkan Suku Sejenis dengan Benar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "alg_simp", text: mathengine.LocaleText{EN: "I can combine like terms without mixing variables and constants.", ID: "Saya bisa menggabungkan suku sejenis tanpa mencampur variabel dan konstanta."}},
			},
		},
		{
			code: "g6-as-l4", topicCode: "g6-algebra-speed", grade: 6, ageBand: "11-13",
			templateCode: "g6_algebra_word_problem", skillCode: "alg-word-problem",
			title:        mathengine.LocaleText{EN: "Solving Algebra Word Problems", ID: "Menyelesaikan Soal Cerita Aljabar"},
			storyVideo:   mathengine.LocaleText{EN: "Zenith Relay Team Totals", ID: "Total Skor Tim Estafet Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Translating Stories into Equations", ID: "Mengubah Cerita Menjadi Persamaan Aljabar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "alg_wp", text: mathengine.LocaleText{EN: "I can write and solve an algebraic equation from a word problem.", ID: "Saya bisa membuat dan menyelesaikan persamaan dari soal cerita."}},
			},
		},
		{
			code: "g6-fpr-l2", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_div_whole_by_frac", skillCode: "frac-div-whole",
			title:        mathengine.LocaleText{EN: "Dividing Whole Numbers by Fractions", ID: "Membagi Bilangan Bulat dengan Pecahan"},
			storyVideo:   mathengine.LocaleText{EN: "Slicing Ration Bars for Launch Crew", ID: "Memotong Bekal untuk Kru Peluncuran"},
			conceptVideo: mathengine.LocaleText{EN: "How Many Fractional Parts Fit in a Whole?", ID: "Berapa Banyak Bagian Pecahan dalam Bilangan Bulat?"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "frac_whole_div", text: mathengine.LocaleText{EN: "I can divide a whole number by a fraction using multiplication.", ID: "Saya bisa membagi bilangan bulat dengan pecahan memakai perkalian kebalikan."}},
			},
		},
		{
			code: "g6-fpr-l3", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_percent_increase", skillCode: "pct-increase-g6",
			title:        mathengine.LocaleText{EN: "Calculating Percentage Increase", ID: "Menghitung Kenaikan Persentase"},
			storyVideo:   mathengine.LocaleText{EN: "Growing the Zenith Solar Farm", ID: "Memperluas Ladang Surya Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Finding the Increase and Adding It to the Base", ID: "Menghitung Nilai Kenaikan lalu Menambahkannya ke Nilai Awal"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "pct_inc", text: mathengine.LocaleText{EN: "I can calculate the new value after a percentage increase.", ID: "Saya bisa menghitung nilai baru setelah mengalami kenaikan persen."}},
			},
		},
		{
			code: "g6-fpr-l4", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_percent_change", skillCode: "pct-change-rate",
			title:        mathengine.LocaleText{EN: "Finding Percentage Change", ID: "Menentukan Persentase Perubahan"},
			storyVideo:   mathengine.LocaleText{EN: "Tracking Shuttle Efficiency", ID: "Memantau Efisiensi Pesawat Ulang-Alik"},
			conceptVideo: mathengine.LocaleText{EN: "Change Divided by Original Times 100%", ID: "Selisih Dibagi Nilai Awal Dikali 100%"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "pct_chg", text: mathengine.LocaleText{EN: "I can find percentage increase or decrease using the original value as the base.", ID: "Saya bisa mencari persen naik atau turun dengan nilai awal sebagai basis."}},
			},
		},
		{
			code: "g6-fpr-l5", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_percent_discount_orig", skillCode: "pct-original-price",
			title:        mathengine.LocaleText{EN: "Finding the Original Price", ID: "Mencari Harga Awal Sebelum Diskon"},
			storyVideo:   mathengine.LocaleText{EN: "Decoding Market Tags on Zenith", ID: "Membaca Label Diskon di Pasar Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Working Back from the Discounted Percentage", ID: "Menghitung Balik dari Persentase Setelah Diskon"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "pct_orig", text: mathengine.LocaleText{EN: "I can recover 100% original price from a discounted price.", ID: "Saya bisa menemukan harga awal 100% dari harga setelah diskon."}},
			},
		},
		{
			code: "g6-fpr-l6", topicCode: "g6-frac-pct-ratio", grade: 6, ageBand: "11-13",
			templateCode: "g6_ratio_before_after", skillCode: "ratio-before-after",
			title:        mathengine.LocaleText{EN: "Before-and-After Ratio Problems", ID: "Masalah Rasio Sebelum dan Sesudah"},
			storyVideo:   mathengine.LocaleText{EN: "Rebalancing Supply Pods", ID: "Menyeimbangkan Ulang Kapsul Logistik"},
			conceptVideo: mathengine.LocaleText{EN: "Tracking What Stays Unchanged in Ratios", ID: "Menemukan Bagian Tetap pada Rasio Sebelum & Sesudah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "ratio_ba", text: mathengine.LocaleText{EN: "I can align before and after ratios using an unchanged quantity, total, or difference.", ID: "Saya bisa menyamakan rasio sebelum dan sesudah lewat jumlah tetap, total, atau selisih."}},
			},
		},
		{
			code: "g6-sm-l3", topicCode: "g6-speed-motion", grade: 6, ageBand: "11-13",
			templateCode: "g6_speed_distance_time", skillCode: "rate-speed-dst",
			title:        mathengine.LocaleText{EN: "Finding Speed, Distance & Time", ID: "Menghitung Kecepatan, Jarak & Waktu"},
			storyVideo:   mathengine.LocaleText{EN: "Zenith Express Timetable", ID: "Jadwal Kereta Ekspres Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Switching Between Speed, Distance, and Time", ID: "Memilih Rumus Kecepatan, Jarak, atau Waktu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "dst_all", text: mathengine.LocaleText{EN: "I can find speed, distance, or travel time with matching units.", ID: "Saya bisa menghitung kecepatan, jarak, atau waktu dengan satuan yang sesuai."}},
			},
		},
		{
			code: "g6-sm-l4", topicCode: "g6-speed-motion", grade: 6, ageBand: "11-13",
			templateCode: "g6_speed_average_trip", skillCode: "rate-avg-speed",
			title:        mathengine.LocaleText{EN: "Average Speed of a Journey", ID: "Kecepatan Rata-rata Perjalanan"},
			storyVideo:   mathengine.LocaleText{EN: "Out-and-Back Scout Run", ID: "Perjalanan Pergi-Pulang Tim Pengintai"},
			conceptVideo: mathengine.LocaleText{EN: "Total Distance Divided by Total Time", ID: "Total Jarak Dibagi Total Waktu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "avg_spd", text: mathengine.LocaleText{EN: "I know average speed equals total distance divided by total time (not the mean of speeds).", ID: "Saya tahu kecepatan rata-rata adalah total jarak dibagi total waktu."}},
			},
		},
		{
			code: "g6-ch-l2", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_circle_diameter_radius", skillCode: "geo-circle-radius-diameter",
			title:        mathengine.LocaleText{EN: "Radius & Diameter of a Circle", ID: "Jari-Jari & Diameter Lingkaran"},
			storyVideo:   mathengine.LocaleText{EN: "Inspecting Observatory Domes", ID: "Mengukur Kubah Observatorium"},
			conceptVideo: mathengine.LocaleText{EN: "Linking Diameter d = 2 × r", ID: "Hubungan Diameter d = 2 × r"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "circ_rd", text: mathengine.LocaleText{EN: "I can convert smoothly between radius and diameter.", ID: "Saya bisa mengubah jari-jari ke diameter dan sebaliknya dengan tepat."}},
			},
		},
		{
			code: "g6-ch-l3", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_circle_area", skillCode: "geo-circle-area",
			title:        mathengine.LocaleText{EN: "Finding the Area of a Circle", ID: "Menghitung Luas Lingkaran"},
			storyVideo:   mathengine.LocaleText{EN: "Tiling the Landing Pad", ID: "Memasang Ubin di Landasan Melingkar"},
			conceptVideo: mathengine.LocaleText{EN: "Using Area = π × r × r", ID: "Menggunakan Rumus Luas = π × r × r"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "circ_area", text: mathengine.LocaleText{EN: "I can find a circle's area using radius (halving diameter first when needed).", ID: "Saya bisa menghitung luas lingkaran memakai jari-jari."}},
			},
		},
		{
			code: "g6-ch-l4", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_semicircle_perimeter", skillCode: "geo-semicircle-perimeter",
			title:        mathengine.LocaleText{EN: "Perimeter of a Semicircle", ID: "Keliling Setengah Lingkaran"},
			storyVideo:   mathengine.LocaleText{EN: "Fencing the Half-Moon Courtyard", ID: "Memagari Halaman Setengah Lingkaran"},
			conceptVideo: mathengine.LocaleText{EN: "Curved Arc Plus the Straight Diameter", ID: "Busur Lengkung Ditambah Diameter Lurus"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "semi_perim", text: mathengine.LocaleText{EN: "I remember to add the straight diameter to the curved semicircle arc.", ID: "Saya ingat menambahkan diameter lurus pada panjang busur setengah lingkaran."}},
			},
		},
		{
			code: "g6-ch-l5", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_quarter_circle_area", skillCode: "geo-quarter-circle-area",
			title:        mathengine.LocaleText{EN: "Area of a Quarter Circle", ID: "Luas Seperempat Lingkaran"},
			storyVideo:   mathengine.LocaleText{EN: "Corner Gardens on Zenith", ID: "Taman Sudut di Planet Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Taking One-Quarter of π × r²", ID: "Menghitung Seperempat dari π × r²"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "quad_area", text: mathengine.LocaleText{EN: "I can compute the area of a quarter circle with π = 22/7 or 3.14.", ID: "Saya bisa menghitung luas seperempat lingkaran dengan π = 22/7 atau 3,14."}},
			},
		},
		{
			code: "g6-ch-l6", topicCode: "g6-circles-hots", grade: 6, ageBand: "11-13",
			templateCode: "g6_composite_circle", skillCode: "geo-composite-circles",
			title:        mathengine.LocaleText{EN: "Composite Circle Figures", ID: "Bangun Gabungan Lingkaran"},
			storyVideo:   mathengine.LocaleText{EN: "Designing Shaded Skylight Panels", ID: "Merancang Panel Kaca Berarsir"},
			conceptVideo: mathengine.LocaleText{EN: "Cut & Paste and Overlapping Shaded Regions", ID: "Metode Potong-Tempel & Tumpang Tindih"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "comp_circ", text: mathengine.LocaleText{EN: "I can find shaded area and perimeter by splitting or overlapping squares and quadrants.", ID: "Saya bisa mencari luas dan keliling arsiran dengan membagi atau tumpang tindih bangun."}},
			},
		},
		{
			code: "g6-gvc-l1", topicCode: "g6-geo-vol-coord", grade: 6, ageBand: "11-13",
			templateCode: "g6_composite_angles", skillCode: "geo-isosceles-angle",
			title:        mathengine.LocaleText{EN: "Angles in Isosceles Triangles", ID: "Sudut pada Segitiga Sama Kaki"},
			storyVideo:   mathengine.LocaleText{EN: "Aligning Satellite Wing Triangles", ID: "Menyelaraskan Sayap Segitiga Satelit"},
			conceptVideo: mathengine.LocaleText{EN: "Equal Base Angles & 180° Triangle Sum", ID: "Sudut Alas Sama Besar & Jumlah Sudut 180°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "iso_ang", text: mathengine.LocaleText{EN: "I can find missing vertex or base angles in an isosceles triangle.", ID: "Saya bisa mencari sudut puncak maupun alas pada segitiga sama kaki."}},
			},
		},
		{
			code: "g6-gvc-l2", topicCode: "g6-geo-vol-coord", grade: 6, ageBand: "11-13",
			templateCode: "g6_quad_angles", skillCode: "geo-quad-angles",
			title:        mathengine.LocaleText{EN: "Angles in Quadrilaterals", ID: "Sudut pada Segi Empat"},
			storyVideo:   mathengine.LocaleText{EN: "Solar Truss Parallelograms & Trapeziums", ID: "Rangka Surya Jajar Genjang & Trapesium"},
			conceptVideo: mathengine.LocaleText{EN: "Parallel-Side Pairs Add Up to 180°", ID: "Pasangan Sudut antara Sisi Sejajar Berjumlah 180°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "quad_ang", text: mathengine.LocaleText{EN: "I can find unknown angles in parallelograms, rhombuses, and trapeziums.", ID: "Saya bisa mencari sudut pada jajar genjang, belah ketupat, dan trapesium."}},
			},
		},
		{
			code: "g6-gvc-l3", topicCode: "g6-geo-vol-coord", grade: 6, ageBand: "11-13",
			templateCode: "g6_3d_nets_mcq", skillCode: "geo-3d-nets",
			title:        mathengine.LocaleText{EN: "Nets of Cubes & 3D Solids", ID: "Jaring-Jaring Kubus & Bangun Ruang"},
			storyVideo:   mathengine.LocaleText{EN: "Folding Flat Cargo Sheets into Boxes", ID: "Melipat Lembaran Datar Menjadi Kotak Kargo"},
			conceptVideo: mathengine.LocaleText{EN: "Visualizing Opposite Faces & Valid Nets", ID: "Membayangkan Sisi Berhadapan & Jaring-Jaring Valid"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "nets_3d", text: mathengine.LocaleText{EN: "I can identify valid 3D nets and opposite faces of a folded cube.", ID: "Saya bisa mengenali jaring-jaring valid dan sisi berhadapan pada kubus."}},
			},
		},
		{
			code: "g6-gvc-l4", topicCode: "g6-geo-vol-coord", grade: 6, ageBand: "11-13",
			templateCode: "g6_coord_grid", skillCode: "geo-coord-grid",
			title:        mathengine.LocaleText{EN: "Coordinates & Grid Routes", ID: "Koordinat & Rute pada Bidang Grid"},
			storyVideo:   mathengine.LocaleText{EN: "Plotting Checkpoints on Zenith Map", ID: "Memetakan Titik Patroli di Peta Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Reading (x, y) Pairs & Counting Grid Steps", ID: "Membaca Pasangan (x, y) & Menghitung Langkah Grid"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "coord_xy", text: mathengine.LocaleText{EN: "I can read (x, y) coordinates and compute shortest horizontal-vertical routes.", ID: "Saya bisa membaca koordinat (x, y) dan menghitung jarak rute grid."}},
			},
		},
		{
			code: "g6-gvc-l5", topicCode: "g6-geo-vol-coord", grade: 6, ageBand: "11-13",
			templateCode: "g6_water_tank_height", skillCode: "geo-water-level",
			title:        mathengine.LocaleText{EN: "Volume & Water Height in Tanks", ID: "Volume & Tinggi Air di dalam Tangki"},
			storyVideo:   mathengine.LocaleText{EN: "Filling Hydro Reservoirs", ID: "Mengisi Tangki Air Hidro"},
			conceptVideo: mathengine.LocaleText{EN: "Height = Volume ÷ (Length × Width)", ID: "Tinggi = Volume ÷ (Panjang × Lebar)"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "tank_h", text: mathengine.LocaleText{EN: "I can find water height, cube edge, or volume changes in rectangular tanks.", ID: "Saya bisa mencari tinggi air, rusuk kubus, atau perubahan volume tangki."}},
			},
		},
		{
			code: "g6-dp-l2", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_average_word_problem", skillCode: "data-average-g6",
			title:        mathengine.LocaleText{EN: "Average & Missing Data Problems", ID: "Rata-rata & Mencari Data Hilang"},
			storyVideo:   mathengine.LocaleText{EN: "Balancing Daily Energy Logs", ID: "Menyeimbangkan Catatan Energi Harian"},
			conceptVideo: mathengine.LocaleText{EN: "Using Total = Average × Count", ID: "Memakai Total = Rata-rata × Banyak Data"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "avg_miss", text: mathengine.LocaleText{EN: "I can find a missing value or combined average using total sums.", ID: "Saya bisa mencari nilai yang hilang maupun rata-rata gabungan lewat total."}},
			},
		},
		{
			code: "g6-dp-l3", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_probability_g6", skillCode: "data-probability-g6",
			title:        mathengine.LocaleText{EN: "Probability of Simple Events", ID: "Peluang Kejadian Sederhana"},
			storyVideo:   mathengine.LocaleText{EN: "Spinning the Fair Mission Wheel", ID: "Memutar Roda Misi yang Seimbang"},
			conceptVideo: mathengine.LocaleText{EN: "Favourable Outcomes Over Total Outcomes", ID: "Banyak Hasil yang Diminta Dibagi Total Hasil"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "prob_g6", text: mathengine.LocaleText{EN: "I can describe event likelihood and express probability as a simplified fraction.", ID: "Saya bisa menilai tingkat peluang dan menuliskannya sebagai pecahan sederhana."}},
			},
		},
		{
			code: "g6-dp-l4", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_hots_draw_models", skillCode: "hots-draw-models-g6",
			title:        mathengine.LocaleText{EN: "Remaining Fraction Bar Models", ID: "Model Batang Pecahan Sisa"},
			storyVideo:   mathengine.LocaleText{EN: "Branching Budget Plans", ID: "Memecah Rencana Anggaran Bertahap"},
			conceptVideo: mathengine.LocaleText{EN: "Drawing a Remainder Bar Step by Step", ID: "Menggambar Batang Sisa Secara Bertahap"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "hots_dm", text: mathengine.LocaleText{EN: "I can solve fraction-of-remainder problems with a branching bar model.", ID: "Saya bisa menyelesaikan soal pecahan dari sisa memakai model batang."}},
			},
		},
		{
			code: "g6-dp-l5", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_hots_look_patterns", skillCode: "hots-look-patterns-g6",
			title:        mathengine.LocaleText{EN: "Growing Patterns & Nth Term", ID: "Pola Bertumbuh & Suku ke-n"},
			storyVideo:   mathengine.LocaleText{EN: "Decoding Zenith Tile Sequences", ID: "Membaca Urutan Ubin Zenit"},
			conceptVideo: mathengine.LocaleText{EN: "Spotting the Constant Jump to Build a Rule", ID: "Menemukan Selisih Tetap untuk Membuat Rumus"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "hots_pat", text: mathengine.LocaleText{EN: "I can find a general rule to jump straight to any term in a growing pattern.", ID: "Saya bisa membuat aturan umum untuk mencari suku ke-n pada pola."}},
			},
		},
		{
			code: "g6-dp-l6", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_supposition_hots", skillCode: "hots-make-supposition",
			title:        mathengine.LocaleText{EN: "Make Supposition (Assumption Method)", ID: "Strategi Pengandaian (Asumsi)"},
			storyVideo:   mathengine.LocaleText{EN: "Counting Drones and Rovers in the Bay", ID: "Menghitung Drone dan Kendaraan di Hanggar"},
			conceptVideo: mathengine.LocaleText{EN: "Assume All One Type, Then Swap by the Gap", ID: "Andaikan Semua Satu Jenis, lalu Tukar dari Selisihnya"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "hots_sup", text: mathengine.LocaleText{EN: "I can solve two-type total puzzles using the assumption method.", ID: "Saya bisa menyelesaikan soal dua jenis benda dengan metode pengandaian."}},
			},
		},
		{
			code: "g6-dp-l7", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_hots_work_backwards", skillCode: "hots-work-backwards-g6",
			title:        mathengine.LocaleText{EN: "Working Backwards with Inverses", ID: "Bekerja Mundur dengan Operasi Kebalikan"},
			storyVideo:   mathengine.LocaleText{EN: "Tracing Fuel Reserves to Liftoff", ID: "Melacak Bahan Bakar dari Akhir ke Awal"},
			conceptVideo: mathengine.LocaleText{EN: "Reversing Every Step from End to Start", ID: "Membalik Setiap Langkah dari Akhir ke Awal"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "hots_wb", text: mathengine.LocaleText{EN: "I can reverse chained operations to find an unknown starting amount.", ID: "Saya bisa membalik langkah operasi berantai untuk mencari nilai awal."}},
			},
		},
		{
			code: "g6-dp-l8", topicCode: "g6-data-pie", grade: 6, ageBand: "11-13",
			templateCode: "g6_ratio_age_diff", skillCode: "wp-constant-age-diff",
			title:        mathengine.LocaleText{EN: "Constant Age Difference Problems", ID: "Masalah Selisih Umur Tetap"},
			storyVideo:   mathengine.LocaleText{EN: "Twin Mission Logs Across Years", ID: "Catatan Umur Astronot dari Tahun ke Tahun"},
			conceptVideo: mathengine.LocaleText{EN: "Why Age Difference Never Changes", ID: "Mengapa Selisih Umur Tidak Pernah Berubah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "age_diff", text: mathengine.LocaleText{EN: "I can use a constant age difference to match ratios across time.", ID: "Saya bisa memakai selisih umur tetap untuk menyamakan rasio di waktu berbeda."}},
			},
		},
		{
			code: "g1-n10-l2", topicCode: "g1-numbers-10", grade: 1, ageBand: "6-8",
			templateCode: "g1_count_to_zero", skillCode: "num-concept-zero",
			title:        mathengine.LocaleText{EN: "Understanding Zero", ID: "Mengenal Bilangan Nol"},
			storyVideo:   mathengine.LocaleText{EN: "Zero Fuel Pods Left", ID: "Tabung Bahan Bakar Kosong"},
			conceptVideo: mathengine.LocaleText{EN: "What Zero Means When Nothing Is Left", ID: "Arti Bilangan Nol Saat Semua Habis"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_zero", text: mathengine.LocaleText{EN: "I can tell when a group has zero objects left.", ID: "Saya bisa mengenali saat jumlah benda adalah nol."}},
			},
		},
		{
			code: "g1-n10-l3", topicCode: "g1-numbers-10", grade: 1, ageBand: "6-8",
			templateCode: "g1_one_more_less", skillCode: "num-one-more-less",
			title:        mathengine.LocaleText{EN: "1 More and 1 Less", ID: "1 Lebihnya dan 1 Kurangnya"},
			storyVideo:   mathengine.LocaleText{EN: "Stepping Stones on Moon Base", ID: "Batu Loncatan di Pangkalan Bulan"},
			conceptVideo: mathengine.LocaleText{EN: "Finding One More and One Less", ID: "Mencari 1 Lebihnya dan 1 Kurangnya"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_more_less", text: mathengine.LocaleText{EN: "I can find 1 more or 1 less than a number.", ID: "Saya bisa mencari 1 lebihnya dan 1 kurangnya dari suatu bilangan."}},
			},
		},
		{
			code: "g1-n10-l4", topicCode: "g1-numbers-10", grade: 1, ageBand: "6-8",
			templateCode: "g1_ordinal_position", skillCode: "num-ordinal-position",
			title:        mathengine.LocaleText{EN: "Ordinal Positions (1st to 10th)", ID: "Urutan Posisi (ke-1 sampai ke-10)"},
			storyVideo:   mathengine.LocaleText{EN: "Parade of Tiny Rockets", ID: "Parade Roket Kecil"},
			conceptVideo: mathengine.LocaleText{EN: "Reading First, Second, Third and Beyond", ID: "Membaca Posisi Pertama, Kedua, Ketiga, dst."},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_ordinal", text: mathengine.LocaleText{EN: "I can name the position of an object in a row.", ID: "Saya bisa menyebutkan urutan posisi benda dalam barisan."}},
			},
		},
		{
			code: "g1-n10-l5", topicCode: "g1-numbers-10", grade: 1, ageBand: "6-8",
			templateCode: "g1_number_words_10", skillCode: "num-words-10",
			title:        mathengine.LocaleText{EN: "Numbers to 10 in Words", ID: "Bilangan sampai 10 dalam Huruf"},
			storyVideo:   mathengine.LocaleText{EN: "Code Labels in the Pod", ID: "Label Kode di Kapsul"},
			conceptVideo: mathengine.LocaleText{EN: "Matching Digits to Number Words", ID: "Mencocokkan Angka dengan Kata Bilangan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_words_10", text: mathengine.LocaleText{EN: "I can read and write numbers 0 to 10 in words.", ID: "Saya bisa membaca dan menulis bilangan 0 sampai 10 dalam huruf."}},
			},
		},
		{
			code: "g1-wn-l3", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_before_after_20", skillCode: "num-before-after-20",
			title:        mathengine.LocaleText{EN: "Number Just Before & After", ID: "Bilangan Tepat Sebelum & Sesudah"},
			storyVideo:   mathengine.LocaleText{EN: "Number Markers on the Star Trail", ID: "Penanda Angka di Jalur Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Using the Number Line to Look Ahead and Back", ID: "Menggunakan Garis Bilangan ke Depan & Belakang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_before_after", text: mathengine.LocaleText{EN: "I can name the number just before and after up to 20.", ID: "Saya bisa menyebutkan bilangan sebelum dan sesudah sampai 20."}},
			},
		},
		{
			code: "g1-wn-l4", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_order_numbers_20", skillCode: "num-order-within-20",
			title:        mathengine.LocaleText{EN: "Greatest & Smallest within 20", ID: "Terbesar & Terkecil sampai 20"},
			storyVideo:   mathengine.LocaleText{EN: "Sorting Star Crystals by Size", ID: "Mengurutkan Kristal Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Comparing Numbers up to 20", ID: "Membandingkan Bilangan sampai 20"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_order_20", text: mathengine.LocaleText{EN: "I can find the greatest and smallest numbers up to 20.", ID: "Saya bisa menentukan bilangan terbesar dan terkecil sampai 20."}},
			},
		},
		{
			code: "g1-wn-l5", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_add_three_numbers", skillCode: "num-add-three-1digit",
			title:        mathengine.LocaleText{EN: "Adding Three Numbers", ID: "Menjumlahkan Tiga Bilangan"},
			storyVideo:   mathengine.LocaleText{EN: "Packing Three Crates of Gems", ID: "Mengemas Tiga Peti Permata"},
			conceptVideo: mathengine.LocaleText{EN: "Grouping Two Numbers First to Add", ID: "Mengelompokkan Dua Bilangan Lebih Dulu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_add_3", text: mathengine.LocaleText{EN: "I can add three small numbers cleanly.", ID: "Saya bisa menjumlahkan tiga bilangan kecil dengan tepat."}},
			},
		},
		{
			code: "g1-wn-l6", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_add_within_100_no_regroup", skillCode: "num-add-within-100",
			title:        mathengine.LocaleText{EN: "Addition within 100", ID: "Penjumlahan sampai 100"},
			storyVideo:   mathengine.LocaleText{EN: "Counting All Solar Panels", ID: "Menghitung Semua Panel Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Tens and Ones Separately", ID: "Menjumlahkan Puluhan dan Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_add_100", text: mathengine.LocaleText{EN: "I can add two-digit numbers within 100.", ID: "Saya bisa menjumlahkan bilangan sampai 100."}},
			},
		},
		{
			code: "g1-wn-l7", topicCode: "g1-whole-numbers-1", grade: 1, ageBand: "6-8",
			templateCode: "g1_make_10_add", skillCode: "num-make-10-strategy",
			title:        mathengine.LocaleText{EN: "Making 10 to Add", ID: "Strategi Membuat 10"},
			storyVideo:   mathengine.LocaleText{EN: "Filling the 10-Slot Energy Tray", ID: "Mengisi Baki Energi 10 Slot"},
			conceptVideo: mathengine.LocaleText{EN: "Split and Complete a Ten First", ID: "Pecah Angka untuk Melengkapi 10"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_make_10", text: mathengine.LocaleText{EN: "I can use the make-10 strategy to add faster.", ID: "Saya bisa memakai strategi membuat 10 saat menjumlah."}},
			},
		},
		{
			code: "g1-sp-l2", topicCode: "g1-sub-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_sub_within_100_no_regroup", skillCode: "num-sub-within-100",
			title:        mathengine.LocaleText{EN: "Subtraction within 100", ID: "Pengurangan sampai 100"},
			storyVideo:   mathengine.LocaleText{EN: "Sharing Moon Biscuits", ID: "Membagi Biskuit Bulan"},
			conceptVideo: mathengine.LocaleText{EN: "Subtracting Tens and Ones Separately", ID: "Mengurangi Puluhan dan Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_sub_100", text: mathengine.LocaleText{EN: "I can subtract two-digit numbers within 100.", ID: "Saya bisa mengurangkan bilangan sampai 100."}},
			},
		},
		{
			code: "g1-sp-l3", topicCode: "g1-sub-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_missing_addend_20", skillCode: "wp-missing-addend-20",
			title:        mathengine.LocaleText{EN: "Missing Addend within 20", ID: "Bilangan yang Hilang (Penjumlahan)"},
			storyVideo:   mathengine.LocaleText{EN: "How Many Stars Are Still Hidden?", ID: "Berapa Bintang yang Masih Tersembunyi?"},
			conceptVideo: mathengine.LocaleText{EN: "Counting On to Find the Missing Part", ID: "Hitung Maju untuk Mencari Bagian yang Hilang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_miss_add", text: mathengine.LocaleText{EN: "I can find a missing number in an addition sentence.", ID: "Saya bisa mencari angka yang hilang dalam penjumlahan."}},
			},
		},
		{
			code: "g1-sh-l2", topicCode: "g1-shapes-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_shapes_identify", skillCode: "geo-2d-shapes-identify",
			title:        mathengine.LocaleText{EN: "Identifying 2D Shapes", ID: "Mengenal Bangun Datar"},
			storyVideo:   mathengine.LocaleText{EN: "Windows of the Space Station", ID: "Jendela Stasiun Luar Angkasa"},
			conceptVideo: mathengine.LocaleText{EN: "Spotting Circles, Triangles, Squares and Rectangles", ID: "Mengenali Lingkaran, Segitiga, Persegi & Persegi Panjang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_shapes_id", text: mathengine.LocaleText{EN: "I can name common 2D shapes accurately.", ID: "Saya bisa menyebutkan nama bangun datar dengan tepat."}},
			},
		},
		{
			code: "g1-sh-l3", topicCode: "g1-shapes-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_hots_draw_diagram", skillCode: "hots-draw-diagram-g1",
			title:        mathengine.LocaleText{EN: "Line Queue Positions (Draw It)", ID: "Posisi Antrean (Gambar Diagram)"},
			storyVideo:   mathengine.LocaleText{EN: "Waiting for the Shuttle Bus", ID: "Mengantre Bus Ulang-Alik"},
			conceptVideo: mathengine.LocaleText{EN: "Drawing Dots to Count People in a Line", ID: "Menggambar Titik untuk Menghitung Antrean"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_queue", text: mathengine.LocaleText{EN: "I can draw a simple line diagram to solve queue problems.", ID: "Saya bisa menggambar diagram sederhana untuk soal antrean."}},
			},
		},
		{
			code: "g1-sh-l4", topicCode: "g1-shapes-patterns", grade: 1, ageBand: "6-8",
			templateCode: "g1_pattern_hots", skillCode: "hots-look-for-patterns-g1",
			title:        mathengine.LocaleText{EN: "Number Patterns", ID: "Pola Bilangan"},
			storyVideo:   mathengine.LocaleText{EN: "Blinking Signal Beacons", ID: "Lampu Sinyal Berkedip"},
			conceptVideo: mathengine.LocaleText{EN: "Finding the Repeating Step Rule", ID: "Menemukan Aturan Langkah yang Berulang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_pattern", text: mathengine.LocaleText{EN: "I can find the next number in a simple pattern.", ID: "Saya bisa menentukan bilangan berikutnya dalam pola."}},
			},
		},
		{
			code: "g1-mm-l1", topicCode: "g1-measurement-money", grade: 1, ageBand: "6-8",
			templateCode: "g1_clock_oclock_half", skillCode: "measure-clock-oclock-half",
			title:        mathengine.LocaleText{EN: "Telling Time (O'Clock & Half Past)", ID: "Membaca Jam (Tepat & Setengah)"},
			storyVideo:   mathengine.LocaleText{EN: "Launch Time at Star Dock", ID: "Waktu Peluncuran di Dermaga Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Reading the Hour and Minute Hands", ID: "Membaca Jarum Pendek dan Jarum Panjang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_clock", text: mathengine.LocaleText{EN: "I can read o'clock and half-past times on a clock.", ID: "Saya bisa membaca waktu tepat dan setengah pada jam."}},
			},
		},
		{
			code: "g1-mm-l2", topicCode: "g1-measurement-money", grade: 1, ageBand: "6-8",
			templateCode: "g1_length_units", skillCode: "measure-length-compare",
			title:        mathengine.LocaleText{EN: "Measuring Length in Units", ID: "Mengukur Panjang dengan Satuan"},
			storyVideo:   mathengine.LocaleText{EN: "Measuring Toy Satellites", ID: "Mengukur Satelit Mainan"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Equal Non-Standard Units End to End", ID: "Menghitung Satuan Sama Panjang Secara Berurutan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_length", text: mathengine.LocaleText{EN: "I can measure and compare lengths using units.", ID: "Saya bisa mengukur dan membandingkan panjang dengan satuan."}},
			},
		},
		{
			code: "g1-mm-l3", topicCode: "g1-measurement-money", grade: 1, ageBand: "6-8",
			templateCode: "g1_money_coins_total", skillCode: "measure-money-coins",
			title:        mathengine.LocaleText{EN: "Counting Coins Total", ID: "Menghitung Total Koin"},
			storyVideo:   mathengine.LocaleText{EN: "Snacks at the Orbit Cafe", ID: "Jajan di Kafe Orbit"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Coin Values Step by Step", ID: "Menjumlahkan Nilai Koin Langkah demi Langkah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_coins", text: mathengine.LocaleText{EN: "I can add coin values to find the total.", ID: "Saya bisa menjumlahkan nilai koin untuk mencari totalnya."}},
			},
		},
		{
			code: "g1-tg-l2", topicCode: "g1-time-graphs", grade: 1, ageBand: "6-8",
			templateCode: "g1_hots_act_it_out", skillCode: "hots-act-it-out-g1",
			title:        mathengine.LocaleText{EN: "Trading Tokens (Act It Out)", ID: "Menukar Token (Peragakan Langkah)"},
			storyVideo:   mathengine.LocaleText{EN: "Fair Swaps at Star Market", ID: "Tukar Adil di Pasar Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Acting Out Each Step One Trade at a Time", ID: "Memperagakan Setiap Langkah Tukar Menukar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_act_out", text: mathengine.LocaleText{EN: "I can solve simple trading problems step by step.", ID: "Saya bisa menyelesaikan soal tukar token langkah demi langkah."}},
			},
		},
		{
			code: "g1-tg-l3", topicCode: "g1-time-graphs", grade: 1, ageBand: "6-8",
			templateCode: "g1_equal_groups_mul", skillCode: "num-equal-groups",
			title:        mathengine.LocaleText{EN: "Equal Groups & Repeated Addition", ID: "Kelompok Sama & Penjumlahan Berulang"},
			storyVideo:   mathengine.LocaleText{EN: "Fruit Baskets on Cabin B", ID: "Keranjang Buah di Kabin B"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Equal Groups by Adding Again", ID: "Menghitung Kelompok Sama dengan Menjumlah Berulang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g1_groups", text: mathengine.LocaleText{EN: "I can find totals from equal groups.", ID: "Saya bisa mencari jumlah total dari kelompok yang sama."}},
			},
		},
		{
			code: "g2-a1k-l2", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_compare_order_1000", skillCode: "num-compare-1000",
			title:        mathengine.LocaleText{EN: "Comparing Numbers up to 1,000", ID: "Membandingkan Bilangan sampai 1.000"},
			storyVideo:   mathengine.LocaleText{EN: "Comparing Rocket Altitudes", ID: "Membandingkan Ketinggian Roket"},
			conceptVideo: mathengine.LocaleText{EN: "Check Hundreds, Then Tens, Then Ones", ID: "Bandingkan Ratusan, Puluhan, lalu Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_cmp_1k", text: mathengine.LocaleText{EN: "I can compare and order numbers up to 1,000.", ID: "Saya bisa membandingkan dan mengurutkan bilangan sampai 1.000."}},
			},
		},
		{
			code: "g2-a1k-l3", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_odd_even_mcq", skillCode: "num-odd-even",
			title:        mathengine.LocaleText{EN: "Odd and Even Numbers", ID: "Bilangan Ganjil & Genap"},
			storyVideo:   mathengine.LocaleText{EN: "Buddy Pairs for the Space Walk", ID: "Pasangan Jalan Luar Angkasa"},
			conceptVideo: mathengine.LocaleText{EN: "Even Numbers Pair Up with None Left Over", ID: "Bilangan Genap Selalu Habis Berpasangan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_odd_even", text: mathengine.LocaleText{EN: "I can tell whether any number is odd or even.", ID: "Saya bisa menentukan bilangan ganjil dan genap."}},
			},
		},
		{
			code: "g2-a1k-l4", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_place_value_1000", skillCode: "num-place-value-1000",
			title:        mathengine.LocaleText{EN: "Place Value (Hundreds, Tens, Ones)", ID: "Nilai Tempat (Ratusan, Puluhan, Satuan)"},
			storyVideo:   mathengine.LocaleText{EN: "Stacks of Galaxy Blocks", ID: "Tumpukan Balok Galaksi"},
			conceptVideo: mathengine.LocaleText{EN: "Reading the Value of Each Digit", ID: "Membaca Nilai Setiap Angka"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_pv_1k", text: mathengine.LocaleText{EN: "I can identify hundreds, tens, and ones in 3-digit numbers.", ID: "Saya bisa menentukan ratusan, puluhan, dan satuan."}},
			},
		},
		{
			code: "g2-a1k-l5", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_round_nearest_10", skillCode: "num-round-10",
			title:        mathengine.LocaleText{EN: "Rounding to the Nearest 10", ID: "Membulatkan ke Puluhan Terdekat"},
			storyVideo:   mathengine.LocaleText{EN: "Closest Charging Dock", ID: "Dermaga Pengisian Terdekat"},
			conceptVideo: mathengine.LocaleText{EN: "Checking the Ones Digit (5 Rounds Up)", ID: "Periksa Angka Satuan (5 ke Atas Dibulatkan Naik)"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_round_10", text: mathengine.LocaleText{EN: "I can round numbers to the nearest 10.", ID: "Saya bisa membulatkan bilangan ke puluhan terdekat."}},
			},
		},
		{
			code: "g2-a1k-l6", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_mental_add_tens", skillCode: "num-mental-add-tens",
			title:        mathengine.LocaleText{EN: "Mental Addition of Tens", ID: "Penjumlahan Puluhan Cepat"},
			storyVideo:   mathengine.LocaleText{EN: "Quick Jump Boosts on Orbit", ID: "Lompatan Cepat di Jalur Orbit"},
			conceptVideo: mathengine.LocaleText{EN: "Counting On by Tens in Your Head", ID: "Menghitung Maju per Puluhan di Kepala"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_ment_10", text: mathengine.LocaleText{EN: "I can add multiples of 10 mentally.", ID: "Saya bisa menjumlahkan kelipatan 10 secara cepat."}},
			},
		},
		{
			code: "g2-a1k-l7", topicCode: "g2-add-1000", grade: 2, ageBand: "7-9",
			templateCode: "g2_sub_within_1000", skillCode: "num-sub-1000",
			title:        mathengine.LocaleText{EN: "Subtraction within 1,000", ID: "Pengurangan sampai 1.000"},
			storyVideo:   mathengine.LocaleText{EN: "Energy Used on the Cargo Run", ID: "Energi Terpakai saat Antar Kargo"},
			conceptVideo: mathengine.LocaleText{EN: "Column Subtraction with Regrouping", ID: "Pengurangan Bersusun dengan Meminjam"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_sub_1k", text: mathengine.LocaleText{EN: "I can subtract 3-digit numbers accurately.", ID: "Saya bisa mengurangkan bilangan sampai 1.000 dengan tepat."}},
			},
		},
		{
			code: "g2-bm-l2", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_bar_model_part_whole", skillCode: "wp-bar-model-part-whole",
			title:        mathengine.LocaleText{EN: "Part-Whole Bar Model", ID: "Model Batang Bagian-Keseluruhan"},
			storyVideo:   mathengine.LocaleText{EN: "Two Pouches of Meteor Marbles", ID: "Dua Kantong Kelereng Meteor"},
			conceptVideo: mathengine.LocaleText{EN: "Joining Parts or Finding a Missing Part", ID: "Menggabung Bagian atau Mencari Bagian yang Hilang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_bm_pw", text: mathengine.LocaleText{EN: "I can use a part-whole bar model to solve word problems.", ID: "Saya bisa memakai model batang bagian-keseluruhan."}},
			},
		},
		{
			code: "g2-bm-l3", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_div_by_2_5_10", skillCode: "num-div-2-5-10",
			title:        mathengine.LocaleText{EN: "Division Facts (2, 5, 10)", ID: "Pembagian 2, 5, dan 10"},
			storyVideo:   mathengine.LocaleText{EN: "Sorting Pods into Equal Bays", ID: "Membagi Kapsul ke Hanggar Sama Banyak"},
			conceptVideo: mathengine.LocaleText{EN: "Using Multiplication Facts Backward to Divide", ID: "Memakai Perkalian Balik untuk Membagi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_div_2510", text: mathengine.LocaleText{EN: "I can solve division facts by 2, 5, and 10.", ID: "Saya bisa menyelesaikan pembagian dengan 2, 5, dan 10."}},
			},
		},
		{
			code: "g2-bm-l4", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_equal_sharing_div", skillCode: "num-div-equal-sharing",
			title:        mathengine.LocaleText{EN: "Equal Sharing Division", ID: "Pembagian Sama Rata"},
			storyVideo:   mathengine.LocaleText{EN: "Sharing Stickers Among Crewmates", ID: "Membagi Stiker untuk Teman Kru"},
			conceptVideo: mathengine.LocaleText{EN: "Dealing Out One by One Equally", ID: "Membagi Satu per Satu Secara Sama Rata"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_eq_share", text: mathengine.LocaleText{EN: "I can divide objects equally into groups.", ID: "Saya bisa membagi benda sama rata ke dalam kelompok."}},
			},
		},
		{
			code: "g2-bm-l5", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_missing_factor", skillCode: "num-missing-factor-g2",
			title:        mathengine.LocaleText{EN: "Missing Factor in Multiplication", ID: "Mencari Faktor Perkalian"},
			storyVideo:   mathengine.LocaleText{EN: "Mystery Rows in the Garden", ID: "Baris Misteri di Kebun Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Thinking How Many Groups Make the Product", ID: "Mencari Banyak Kelompok agar Sesuai Hasil Kali"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_miss_fac", text: mathengine.LocaleText{EN: "I can find the missing number in a multiplication fact.", ID: "Saya bisa mencari faktor yang hilang dalam perkalian."}},
			},
		},
		{
			code: "g2-bm-l6", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_mul_tables_2_5_10", skillCode: "num-mul-2-3-4-5-10",
			title:        mathengine.LocaleText{EN: "Multiplication Tables (2, 5, 10)", ID: "Perkalian 2, 5, dan 10"},
			storyVideo:   mathengine.LocaleText{EN: "Counting Twin Wings & Five-Star Badges", ID: "Menghitung Sayap Kembar & Lencana 5 Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Skip Counting to Master Times Tables", ID: "Hitung Loncat untuk Menguasai Tabel Perkalian"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_mul_2510", text: mathengine.LocaleText{EN: "I can recall multiplication facts for 2, 5, and 10.", ID: "Saya bisa mengingat tabel perkalian 2, 5, dan 10."}},
			},
		},
		{
			code: "g2-bm-l7", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_mul_table_3_4", skillCode: "num-mul-3-4",
			title:        mathengine.LocaleText{EN: "Multiplication Tables of 3 and 4", ID: "Perkalian 3 dan 4"},
			storyVideo:   mathengine.LocaleText{EN: "Tricycle & Rover Wheels Check", ID: "Cek Roda Tiga dan Empat Rover"},
			conceptVideo: mathengine.LocaleText{EN: "Skip Counting by 3s and 4s", ID: "Hitung Loncat 3 dan 4"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_mul_34", text: mathengine.LocaleText{EN: "I can solve multiplication facts for 3 and 4.", ID: "Saya bisa menyelesaikan perkalian 3 dan 4."}},
			},
		},
		{
			code: "g2-bm-l8", topicCode: "g2-bar-models", grade: 2, ageBand: "7-9",
			templateCode: "g2_mul_word_problem", skillCode: "wp-mul-groups-g2",
			title:        mathengine.LocaleText{EN: "Multiplication Word Problems", ID: "Soal Cerita Perkalian"},
			storyVideo:   mathengine.LocaleText{EN: "Crates of Glow Berries", ID: "Peti Buah Beri Bercahaya"},
			conceptVideo: mathengine.LocaleText{EN: "Turning Equal Groups Stories into Multiplication", ID: "Mengubah Cerita Kelompok Sama Jadi Perkalian"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_mul_wp", text: mathengine.LocaleText{EN: "I can solve equal-groups word problems with multiplication.", ID: "Saya bisa menyelesaikan soal cerita perkalian."}},
			},
		},
		{
			code: "g2-fr-l3", topicCode: "g2-fractions", grade: 2, ageBand: "7-9",
			templateCode: "g2_unit_fraction_mcq", skillCode: "frac-intro-compare",
			title:        mathengine.LocaleText{EN: "Comparing Unit Fractions", ID: "Membandingkan Pecahan Satuan"},
			storyVideo:   mathengine.LocaleText{EN: "Which Slice of Moon Pizza Is Bigger?", ID: "Potongan Pizza Bulan Mana Lebih Besar?"},
			conceptVideo: mathengine.LocaleText{EN: "More Equal Parts Means Smaller Slices", ID: "Makin Banyak Bagian Sama, Makin Kecil Potongannya"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_unit_cmp", text: mathengine.LocaleText{EN: "I can compare unit fractions like 1/3 and 1/5.", ID: "Saya bisa membandingkan pecahan satuan seperti 1/3 dan 1/5."}},
			},
		},
		{
			code: "g2-fr-l4", topicCode: "g2-fractions", grade: 2, ageBand: "7-9",
			templateCode: "g2_sub_like_fractions", skillCode: "frac-sub-like-g2",
			title:        mathengine.LocaleText{EN: "Subtracting Like Fractions", ID: "Pengurangan Pecahan Berpenyebut Sama"},
			storyVideo:   mathengine.LocaleText{EN: "Slices Left on the Tray", ID: "Potongan Tersisa di Nampan"},
			conceptVideo: mathengine.LocaleText{EN: "Subtract Numerators When Denominators Match", ID: "Kurangi Pembilang Saat Penyebut Sama"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_sub_frac", text: mathengine.LocaleText{EN: "I can subtract fractions with the same denominator.", ID: "Saya bisa mengurangkan pecahan berpenyebut sama."}},
			},
		},
		{
			code: "g2-fr-l5", topicCode: "g2-fractions", grade: 2, ageBand: "7-9",
			templateCode: "g2_fraction_build", skillCode: "frac-write",
			title:        mathengine.LocaleText{EN: "Writing Fractions from Models", ID: "Menulis Pecahan dari Gambar"},
			storyVideo:   mathengine.LocaleText{EN: "Coloring Tiles on the Floor", ID: "Mewarnai Ubin di Lantai"},
			conceptVideo: mathengine.LocaleText{EN: "Numerator on Top, Total Equal Parts Below", ID: "Pembilang di Atas, Total Bagian di Bawah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_frac_write", text: mathengine.LocaleText{EN: "I can write the fraction shown by a shaded shape.", ID: "Saya bisa menulis pecahan dari gambar yang diarsir."}},
			},
		},
		{
			code: "g2-tm-l2", topicCode: "g2-time", grade: 2, ageBand: "7-9",
			templateCode: "g2_clock_five_min", skillCode: "measure-clock-5min",
			title:        mathengine.LocaleText{EN: "Reading Clocks to 5 Minutes", ID: "Membaca Jam per 5 Menit"},
			storyVideo:   mathengine.LocaleText{EN: "Shuttle Departures Board", ID: "Papan Keberangkatan Pesawat"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Around the Clock by 5s", ID: "Menghitung Keliling Jam per 5 Menit"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_clock_5", text: mathengine.LocaleText{EN: "I can read time to the nearest 5 minutes.", ID: "Saya bisa membaca waktu sampai kelipatan 5 menit."}},
			},
		},
		{
			code: "g2-ms-l1", topicCode: "g2-measurement-shapes", grade: 2, ageBand: "7-9",
			templateCode: "g2_length_meters_cm", skillCode: "measure-length-m-cm",
			title:        mathengine.LocaleText{EN: "Meters & Centimeters", ID: "Meter & Sentimeter"},
			storyVideo:   mathengine.LocaleText{EN: "Measuring the Solar Sail", ID: "Mengukur Layar Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Remembering 1 m = 100 cm", ID: "Mengingat 1 m = 100 cm"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_m_cm", text: mathengine.LocaleText{EN: "I can measure and compare lengths in m and cm.", ID: "Saya bisa mengukur dan membandingkan panjang dalam m dan cm."}},
			},
		},
		{
			code: "g2-ms-l2", topicCode: "g2-measurement-shapes", grade: 2, ageBand: "7-9",
			templateCode: "g2_mass_compare_kg", skillCode: "measure-mass-kg-g2",
			title:        mathengine.LocaleText{EN: "Mass in Kilograms", ID: "Massa dalam Kilogram"},
			storyVideo:   mathengine.LocaleText{EN: "Weighing Moon Rocks", ID: "Menimbang Batu Bulan"},
			conceptVideo: mathengine.LocaleText{EN: "Reading Balance Scales in kg", ID: "Membaca Timbangan dalam kg"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_mass_kg", text: mathengine.LocaleText{EN: "I can read and compare masses in kilograms.", ID: "Saya bisa membaca dan membandingkan massa dalam kilogram."}},
			},
		},
		{
			code: "g2-ms-l3", topicCode: "g2-measurement-shapes", grade: 2, ageBand: "7-9",
			templateCode: "g2_volume_litres", skillCode: "measure-volume-litres",
			title:        mathengine.LocaleText{EN: "Volume in Litres", ID: "Volume dalam Liter"},
			storyVideo:   mathengine.LocaleText{EN: "Refilling the Hydroponics Tank", ID: "Mengisi Ulang Tangki Hidroponik"},
			conceptVideo: mathengine.LocaleText{EN: "Reading Litre Scales Accurately", ID: "Membaca Skala Liter dengan Tepat"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_vol_l", text: mathengine.LocaleText{EN: "I can measure and compare liquid volume in litres.", ID: "Saya bisa mengukur dan membandingkan volume dalam liter."}},
			},
		},
		{
			code: "g2-ms-l4", topicCode: "g2-measurement-shapes", grade: 2, ageBand: "7-9",
			templateCode: "g2_3d_shapes_faces", skillCode: "geo-3d-shapes-faces",
			title:        mathengine.LocaleText{EN: "3D Shapes & Flat Faces", ID: "Bangun Ruang & Sisi Datar"},
			storyVideo:   mathengine.LocaleText{EN: "Unpacking Cargo Boxes", ID: "Membongkar Kotak Kargo"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Flat Faces, Edges & Corners", ID: "Menghitung Sisi Datar, Rusuk & Titik Sudut"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_3d_faces", text: mathengine.LocaleText{EN: "I can identify 3D shapes and count their flat faces.", ID: "Saya bisa mengenali bangun ruang dan menghitung sisi datarnya."}},
			},
		},
		{
			code: "g2-mg-l2", topicCode: "g2-money-graphs", grade: 2, ageBand: "7-9",
			templateCode: "g2_money_change", skillCode: "measure-money-change",
			title:        mathengine.LocaleText{EN: "Making Change with Money", ID: "Menghitung Uang Kembalian"},
			storyVideo:   mathengine.LocaleText{EN: "Change from the Bookstall", ID: "Kembalian di Kios Buku"},
			conceptVideo: mathengine.LocaleText{EN: "Subtracting Price from Amount Paid", ID: "Mengurangi Harga dari Uang yang Dibayar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_change", text: mathengine.LocaleText{EN: "I can calculate change after buying an item.", ID: "Saya bisa menghitung uang kembalian setelah membeli barang."}},
			},
		},
		{
			code: "g2-mg-l3", topicCode: "g2-money-graphs", grade: 2, ageBand: "7-9",
			templateCode: "g2_two_step_coins", skillCode: "wp-add-sub-two-step",
			title:        mathengine.LocaleText{EN: "Two-Step Money Word Problems", ID: "Soal Cerita Uang Dua Langkah"},
			storyVideo:   mathengine.LocaleText{EN: "Saving for a Telescope Lens", ID: "Menabung untuk Lensa Teleskop"},
			conceptVideo: mathengine.LocaleText{EN: "Solving Step 1 First, Then Step 2", ID: "Selesaikan Langkah 1 Lalu Langkah 2"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_2step", text: mathengine.LocaleText{EN: "I can solve two-step addition and subtraction problems.", ID: "Saya bisa menyelesaikan soal cerita dua langkah."}},
			},
		},
		{
			code: "g2-mg-l4", topicCode: "g2-money-graphs", grade: 2, ageBand: "7-9",
			templateCode: "g2_hots_make_list", skillCode: "hots-make-list-g2",
			title:        mathengine.LocaleText{EN: "Counting Combinations (Make a List)", ID: "Menghitung Kombinasi (Buat Daftar)"},
			storyVideo:   mathengine.LocaleText{EN: "Helmet & Suit Color Combos", ID: "Kombinasi Warna Helm & Baju"},
			conceptVideo: mathengine.LocaleText{EN: "Listing Every Pair Without Skipping or Repeating", ID: "Mendaftar Semua Pasangan Tanpa Terlewat"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g2_list", text: mathengine.LocaleText{EN: "I can make an organized list to count combinations.", ID: "Saya bisa membuat daftar teratur untuk menghitung kombinasi."}},
			},
		},
		{
			code: "g3-n10k-l2", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_hots_simplify", skillCode: "hots-simplify-sum-g3",
			title:        mathengine.LocaleText{EN: "Sum Pairing (Simplify the Problem)", ID: "Pasangan Bilangan (Sederhanakan)"},
			storyVideo:   mathengine.LocaleText{EN: "Adding Star Fleet Scores Fast", ID: "Menjumlahkan Skor Armada Cepat"},
			conceptVideo: mathengine.LocaleText{EN: "Pairing Numbers That Make 10, 50, or 100", ID: "Memasangkan Angka yang Berjumlah Bulat"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_pair", text: mathengine.LocaleText{EN: "I can pair numbers to simplify long sums.", ID: "Saya bisa memasangkan angka untuk menyederhanakan penjumlahan."}},
			},
		},
		{
			code: "g3-n10k-l3", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_add_sub_4digit", skillCode: "num-add-4digit",
			title:        mathengine.LocaleText{EN: "4-Digit Addition", ID: "Penjumlahan 4 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Combining Supply Logs", ID: "Menggabungkan Catatan Pasokan"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Thousands to Ones with Regrouping", ID: "Penjumlahan Bersusun 4 Angka dengan Menyimpan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_add_4d", text: mathengine.LocaleText{EN: "I can add 4-digit numbers accurately.", ID: "Saya bisa menjumlahkan bilangan 4 angka dengan tepat."}},
			},
		},
		{
			code: "g3-n10k-l4", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_place_value_10000", skillCode: "num-place-value-10000",
			title:        mathengine.LocaleText{EN: "Place Value up to 10,000", ID: "Nilai Tempat sampai 10.000"},
			storyVideo:   mathengine.LocaleText{EN: "Reading Distant Orbit Codes", ID: "Membaca Kode Orbit Jauh"},
			conceptVideo: mathengine.LocaleText{EN: "Thousands, Hundreds, Tens and Ones", ID: "Ribuan, Ratusan, Puluhan dan Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_pv_10k", text: mathengine.LocaleText{EN: "I can tell the place value of any digit up to 10,000.", ID: "Saya bisa menentukan nilai tempat sampai 10.000."}},
			},
		},
		{
			code: "g3-n10k-l5", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_sub_4digit", skillCode: "num-sub-4digit",
			title:        mathengine.LocaleText{EN: "4-Digit Subtraction", ID: "Pengurangan 4 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Fuel Remaining After Warp", ID: "Bahan Bakar Tersisa Setelah Warp"},
			conceptVideo: mathengine.LocaleText{EN: "Borrowing Across Zeros Carefully", ID: "Meminjam Melewati Angka Nol dengan Teliti"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_sub_4d", text: mathengine.LocaleText{EN: "I can subtract 4-digit numbers with regrouping.", ID: "Saya bisa mengurangkan bilangan 4 angka dengan meminjam."}},
			},
		},
		{
			code: "g3-n10k-l6", topicCode: "g3-numbers-10000", grade: 3, ageBand: "8-10",
			templateCode: "g3_hots_sum_diff", skillCode: "wp-sum-difference",
			title:        mathengine.LocaleText{EN: "Sum & Difference Bar Model", ID: "Model Jumlah & Selisih"},
			storyVideo:   mathengine.LocaleText{EN: "Two Sisters Share Comet Cards", ID: "Dua Saudara Berbagi Kartu Komet"},
			conceptVideo: mathengine.LocaleText{EN: "Removing the Difference to Make Two Equal Units", ID: "Buang Selisih agar Dua Bagian Sama Besar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_sum_diff", text: mathengine.LocaleText{EN: "I can solve sum-and-difference problems using a bar model.", ID: "Saya bisa menyelesaikan soal jumlah & selisih dengan model batang."}},
			},
		},
		{
			code: "g3-md-l2", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_div_exact_3x1", skillCode: "num-div-3x1",
			title:        mathengine.LocaleText{EN: "Divide 3-Digit by 1-Digit", ID: "Pembagian 3 Angka dengan 1 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Packing Meteor Samples Equally", ID: "Mengemas Sampel Meteor Sama Banyak"},
			conceptVideo: mathengine.LocaleText{EN: "Step-by-Step Long Division", ID: "Pembagian Bersusun Langkah demi Langkah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_div_3x1", text: mathengine.LocaleText{EN: "I can divide a 3-digit number by a 1-digit number.", ID: "Saya bisa membagi bilangan 3 angka dengan 1 angka."}},
			},
		},
		{
			code: "g3-md-l3", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_multiple_mcq", skillCode: "num-identify-multiples",
			title:        mathengine.LocaleText{EN: "Multiples Check", ID: "Mengenal Kelipatan"},
			storyVideo:   mathengine.LocaleText{EN: "Docking Bays in Multiples", ID: "Hanggar Parkir Berpola Kelipatan"},
			conceptVideo: mathengine.LocaleText{EN: "Spotting Exact Multiples Quickly", ID: "Mengenali Kelipatan Suatu Bilangan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_multiples", text: mathengine.LocaleText{EN: "I can identify multiples of 2 to 10.", ID: "Saya bisa mengenali kelipatan suatu bilangan."}},
			},
		},
		{
			code: "g3-md-l4", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_mul_3x1", skillCode: "num-mul-3x1",
			title:        mathengine.LocaleText{EN: "Multiply 3-Digit by 1-Digit", ID: "Perkalian 3 Angka dengan 1 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Bulk Orders for Station Alpha", ID: "Pesanan Besar untuk Stasiun Alpha"},
			conceptVideo: mathengine.LocaleText{EN: "Multiplying Ones, Tens, Then Hundreds", ID: "Kalikan Satuan, Puluhan, lalu Ratusan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_mul_3x1", text: mathengine.LocaleText{EN: "I can multiply a 3-digit number by a 1-digit number.", ID: "Saya bisa mengalikan bilangan 3 angka dengan 1 angka."}},
			},
		},
		{
			code: "g3-md-l5", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_mul_6_to_9", skillCode: "num-mul-6-7-8-9",
			title:        mathengine.LocaleText{EN: "Multiplication Tables (6–9)", ID: "Perkalian 6–9"},
			storyVideo:   mathengine.LocaleText{EN: "Power Rings of 6, 7, 8 & 9", ID: "Cincin Daya 6, 7, 8 & 9"},
			conceptVideo: mathengine.LocaleText{EN: "Smart Tricks for Harder Times Tables", ID: "Trik Cerdas Tabel Perkalian 6 sampai 9"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_mul_69", text: mathengine.LocaleText{EN: "I can recall multiplication facts for 6, 7, 8, and 9.", ID: "Saya bisa mengingat tabel perkalian 6, 7, 8, dan 9."}},
			},
		},
		{
			code: "g3-md-l6", topicCode: "g3-mul-div", grade: 3, ageBand: "8-10",
			templateCode: "g3_two_step_mul_div", skillCode: "wp-two-step-mul-div",
			title:        mathengine.LocaleText{EN: "2-Step Multiply & Share", ID: "Soal Cerita 2 Langkah Kali & Bagi"},
			storyVideo:   mathengine.LocaleText{EN: "Repacking Glow Cubes", ID: "Mengemas Ulang Kubus Cahaya"},
			conceptVideo: mathengine.LocaleText{EN: "Find the Total First, Then Share Equally", ID: "Cari Jumlah Total Dulu lalu Bagi Sama Rata"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_2step_md", text: mathengine.LocaleText{EN: "I can solve two-step multiply-and-divide word problems.", ID: "Saya bisa menyelesaikan soal cerita 2 langkah kali & bagi."}},
			},
		},
		{
			code: "g3-fr-l3", topicCode: "g3-fractions", grade: 3, ageBand: "8-10",
			templateCode: "g3_equiv_fraction", skillCode: "frac-add-like",
			title:        mathengine.LocaleText{EN: "Adding Related Fractions", ID: "Penjumlahan Pecahan Terkait"},
			storyVideo:   mathengine.LocaleText{EN: "Combining Fuel Tanks", ID: "Menggabungkan Tangki Bahan Bakar"},
			conceptVideo: mathengine.LocaleText{EN: "Converting to a Common Denominator First", ID: "Samakan Penyebut Terlebih Dahulu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_add_rel", text: mathengine.LocaleText{EN: "I can add related fractions using equivalent forms.", ID: "Saya bisa menjumlahkan pecahan dengan menyamakan penyebut."}},
			},
		},
		{
			code: "g3-fr-l4", topicCode: "g3-fractions", grade: 3, ageBand: "8-10",
			templateCode: "g3_compare_unlike_frac_mcq", skillCode: "frac-compare-unlike",
			title:        mathengine.LocaleText{EN: "Comparing Unlike Fractions", ID: "Membandingkan Pecahan Berbeda"},
			storyVideo:   mathengine.LocaleText{EN: "Comparing Crystal Strips", ID: "Membandingkan Pita Kristal"},
			conceptVideo: mathengine.LocaleText{EN: "Same Numerator vs Equivalent Denominator", ID: "Bandingkan lewat Pembilang Sama atau Penyebut Sama"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_cmp_unlike", text: mathengine.LocaleText{EN: "I can compare fractions with different denominators.", ID: "Saya bisa membandingkan pecahan berbeda penyebut."}},
			},
		},
		{
			code: "g3-mt-l1", topicCode: "g3-measurement-time", grade: 3, ageBand: "8-10",
			templateCode: "g3_elapsed_hours_mins", skillCode: "measure-elapsed-hours",
			title:        mathengine.LocaleText{EN: "Duration in Hours & Minutes", ID: "Durasi Jam & Menit"},
			storyVideo:   mathengine.LocaleText{EN: "How Long Was the Spacewalk?", ID: "Berapa Lama Perjalanan Luar Angkasa?"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Whole Hours First, Then Minutes", ID: "Hitung Jam Penuh Dulu lalu Sisa Menit"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_dur_hm", text: mathengine.LocaleText{EN: "I can find elapsed time in hours and minutes.", ID: "Saya bisa menghitung durasi waktu dalam jam dan menit."}},
			},
		},
		{
			code: "g3-mt-l2", topicCode: "g3-measurement-time", grade: 3, ageBand: "8-10",
			templateCode: "g3_km_to_m", skillCode: "measure-km-m",
			title:        mathengine.LocaleText{EN: "Converting km & m to Meters", ID: "Konversi km & m ke Meter"},
			storyVideo:   mathengine.LocaleText{EN: "Mapping the Crater Trail", ID: "Memetakan Jalur Kawah"},
			conceptVideo: mathengine.LocaleText{EN: "Using 1 km = 1,000 m", ID: "Menggunakan 1 km = 1.000 m"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_km_m", text: mathengine.LocaleText{EN: "I can convert kilometers and meters into meters.", ID: "Saya bisa mengubah km dan m menjadi meter."}},
			},
		},
		{
			code: "g3-mt-l3", topicCode: "g3-measurement-time", grade: 3, ageBand: "8-10",
			templateCode: "g3_litres_ml_convert", skillCode: "measure-l-ml",
			title:        mathengine.LocaleText{EN: "Converting Litres & Millilitres", ID: "Konversi Liter & Mililiter"},
			storyVideo:   mathengine.LocaleText{EN: "Mixing Safe Rover Coolant", ID: "Mencampur Pendingin Rover"},
			conceptVideo: mathengine.LocaleText{EN: "Using 1 L = 1,000 mL", ID: "Menggunakan 1 L = 1.000 mL"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_l_ml", text: mathengine.LocaleText{EN: "I can convert between litres and millilitres.", ID: "Saya bisa mengubah liter dan mililiter."}},
			},
		},
		{
			code: "g3-mt-l4", topicCode: "g3-measurement-time", grade: 3, ageBand: "8-10",
			templateCode: "g3_mass_kg_g", skillCode: "measure-mass-kg-g",
			title:        mathengine.LocaleText{EN: "Mass in kg & g", ID: "Massa dalam kg & g"},
			storyVideo:   mathengine.LocaleText{EN: "Checking Parcel Weights", ID: "Memeriksa Berat Paket"},
			conceptVideo: mathengine.LocaleText{EN: "Using 1 kg = 1,000 g", ID: "Menggunakan 1 kg = 1.000 g"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_kg_g", text: mathengine.LocaleText{EN: "I can convert and read masses in kg and g.", ID: "Saya bisa membaca dan mengubah massa dalam kg dan g."}},
			},
		},
		{
			code: "g3-mt-l5", topicCode: "g3-measurement-time", grade: 3, ageBand: "8-10",
			templateCode: "g3_money_add_sub", skillCode: "measure-money-total-g3",
			title:        mathengine.LocaleText{EN: "Adding & Subtracting Prices", ID: "Menjumlahkan & Mengurangi Harga"},
			storyVideo:   mathengine.LocaleText{EN: "Receipt at the Gear Shop", ID: "Struk Belanja di Toko Alat"},
			conceptVideo: mathengine.LocaleText{EN: "Aligning Units and Cents When Adding Prices", ID: "Sejajarkan Nilai Uang Saat Menjumlah Harga"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_prices", text: mathengine.LocaleText{EN: "I can add and subtract prices accurately.", ID: "Saya bisa menjumlahkan dan mengurangkan harga."}},
			},
		},
		{
			code: "g3-ap-l2", topicCode: "g3-area-perim", grade: 3, ageBand: "8-10",
			templateCode: "g3_area_square", skillCode: "geo-area-square",
			title:        mathengine.LocaleText{EN: "Area of a Square", ID: "Luas Persegi"},
			storyVideo:   mathengine.LocaleText{EN: "Tiling the Solar Pad", ID: "Memasang Ubin Landasan Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Side × Side Equals Area", ID: "Sisi × Sisi Sama dengan Luas"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_area_sq", text: mathengine.LocaleText{EN: "I can calculate the area of a square.", ID: "Saya bisa menghitung luas persegi."}},
			},
		},
		{
			code: "g3-ap-l3", topicCode: "g3-area-perim", grade: 3, ageBand: "8-10",
			templateCode: "g3_perimeter_from_area", skillCode: "geo-perimeter-from-area",
			title:        mathengine.LocaleText{EN: "Perimeter from Area & Length", ID: "Keliling dari Luas & Panjang"},
			storyVideo:   mathengine.LocaleText{EN: "Fencing the Space Garden", ID: "Memagari Kebun Angkasa"},
			conceptVideo: mathengine.LocaleText{EN: "Find the Missing Width First, Then Perimeter", ID: "Cari Lebar Dulu lalu Hitung Keliling"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_perim_area", text: mathengine.LocaleText{EN: "I can find perimeter when given area and one side.", ID: "Saya bisa mencari keliling jika diketahui luas dan satu sisi."}},
			},
		},
		{
			code: "g3-ap-l4", topicCode: "g3-area-perim", grade: 3, ageBand: "8-10",
			templateCode: "g3_hots_draw_diagram", skillCode: "hots-fence-posts-g3",
			title:        mathengine.LocaleText{EN: "Lamp Posts & Intervals (Draw It)", ID: "Tiang & Jarak (Gambar Diagram)"},
			storyVideo:   mathengine.LocaleText{EN: "Lights Along the Landing Strip", ID: "Lampu di Sepanjang Landasan"},
			conceptVideo: mathengine.LocaleText{EN: "Counting Gaps = Posts − 1", ID: "Menghitung Jarak = Banyak Tiang − 1"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_posts", text: mathengine.LocaleText{EN: "I can solve post-and-interval problems by drawing a diagram.", ID: "Saya bisa menyelesaikan soal tiang dan jarak dengan diagram."}},
			},
		},
		{
			code: "g3-ag-l2", topicCode: "g3-angles-graphs", grade: 3, ageBand: "8-10",
			templateCode: "g3_bar_chart_read", skillCode: "data-bar-chart-read",
			title:        mathengine.LocaleText{EN: "Reading Bar Graphs", ID: "Membaca Diagram Batang"},
			storyVideo:   mathengine.LocaleText{EN: "Favorite Planets Survey", ID: "Survei Planet Favorit"},
			conceptVideo: mathengine.LocaleText{EN: "Matching Each Bar Top to the Vertical Scale", ID: "Membaca Tinggi Batang Sesuai Skala"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_bar_read", text: mathengine.LocaleText{EN: "I can read and compare values on a bar graph.", ID: "Saya bisa membaca dan membandingkan data diagram batang."}},
			},
		},
		{
			code: "g3-ag-l3", topicCode: "g3-angles-graphs", grade: 3, ageBand: "8-10",
			templateCode: "g3_parallel_perp_mcq", skillCode: "geo-parallel-perp",
			title:        mathengine.LocaleText{EN: "Parallel & Perpendicular Lines", ID: "Garis Sejajar & Tegak Lurus"},
			storyVideo:   mathengine.LocaleText{EN: "Rails & Crossbeams on Bridge 3", ID: "Rel & Palang di Jembatan 3"},
			conceptVideo: mathengine.LocaleText{EN: "Never Meeting vs Right-Angle Crossings", ID: "Tak Pernah Bertemu vs Berpotongan Siku-Siku"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g3_par_perp", text: mathengine.LocaleText{EN: "I can tell parallel and perpendicular lines apart.", ID: "Saya bisa membedakan garis sejajar dan tegak lurus."}},
			},
		},
		{
			code: "g4-fm-l2", topicCode: "g4-factors-multiples", grade: 4, ageBand: "9-11",
			templateCode: "g4_common_factors_count", skillCode: "num-count-factors",
			title:        mathengine.LocaleText{EN: "Counting Factors of a Number", ID: "Menghitung Banyak Faktor Bilangan"},
			storyVideo:   mathengine.LocaleText{EN: "Arranging Drone Squads", ID: "Menyusun Formasi Drone"},
			conceptVideo: mathengine.LocaleText{EN: "Listing Factor Pairs Systematically", ID: "Mendaftar Pasangan Faktor Secara Teratur"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_cnt_fac", text: mathengine.LocaleText{EN: "I can find and count all factors of a number.", ID: "Saya bisa mencari dan menghitung semua faktor bilangan."}},
			},
		},
		{
			code: "g4-fm-l3", topicCode: "g4-factors-multiples", grade: 4, ageBand: "9-11",
			templateCode: "g4_place_value_100k", skillCode: "num-place-value-100k",
			title:        mathengine.LocaleText{EN: "Place Value up to 100,000", ID: "Nilai Tempat sampai 100.000"},
			storyVideo:   mathengine.LocaleText{EN: "Distance Readouts to Mars", ID: "Pembacaan Jarak ke Mars"},
			conceptVideo: mathengine.LocaleText{EN: "Ten-Thousands, Thousands, Hundreds, Tens, Ones", ID: "Puluh Ribuan sampai Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_pv_100k", text: mathengine.LocaleText{EN: "I can identify digit values up to 100,000.", ID: "Saya bisa menentukan nilai tempat sampai 100.000."}},
			},
		},
		{
			code: "g4-fm-l4", topicCode: "g4-factors-multiples", grade: 4, ageBand: "9-11",
			templateCode: "g4_prime_composite_mcq", skillCode: "num-prime-numbers",
			title:        mathengine.LocaleText{EN: "Prime & Composite Numbers", ID: "Bilangan Prima & Komposit"},
			storyVideo:   mathengine.LocaleText{EN: "Unbreakable Signal Keys", ID: "Kunci Sinyal yang Tak Terpecah"},
			conceptVideo: mathengine.LocaleText{EN: "Exactly Two Factors Makes a Prime", ID: "Bilangan Prima Tepat Memiliki 2 Faktor"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_prime", text: mathengine.LocaleText{EN: "I can tell whether a number is prime or composite.", ID: "Saya bisa membedakan bilangan prima dan komposit."}},
			},
		},
		{
			code: "g4-fm-l5", topicCode: "g4-factors-multiples", grade: 4, ageBand: "9-11",
			templateCode: "g4_round_nearest_1000", skillCode: "num-round-1000",
			title:        mathengine.LocaleText{EN: "Rounding to the Nearest 1,000", ID: "Membulatkan ke Ribuan Terdekat"},
			storyVideo:   mathengine.LocaleText{EN: "Estimating Colony Population", ID: "Memperkirakan Jumlah Penduduk Koloni"},
			conceptVideo: mathengine.LocaleText{EN: "Checking the Hundreds Digit", ID: "Periksa Angka Ratusan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_round_1k", text: mathengine.LocaleText{EN: "I can round numbers to the nearest 1,000.", ID: "Saya bisa membulatkan bilangan ke ribuan terdekat."}},
			},
		},
		{
			code: "g4-wo-l2", topicCode: "g4-whole-ops", grade: 4, ageBand: "9-11",
			templateCode: "g4_challenging_remainder", skillCode: "num-div-quotient-remainder",
			title:        mathengine.LocaleText{EN: "Quotient & Remainder", ID: "Hasil Bagi & Sisa"},
			storyVideo:   mathengine.LocaleText{EN: "Leftover Cargo Crates", ID: "Peti Kargo yang Tersisa"},
			conceptVideo: mathengine.LocaleText{EN: "Interpreting What the Remainder Means", ID: "Memahami Arti Sisa Pembagian"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_rem", text: mathengine.LocaleText{EN: "I can find and interpret quotient and remainder.", ID: "Saya bisa mencari hasil bagi dan memahami sisanya."}},
			},
		},
		{
			code: "g4-wo-l3", topicCode: "g4-whole-ops", grade: 4, ageBand: "9-11",
			templateCode: "g4_mul_2digit", skillCode: "num-mul-2digit",
			title:        mathengine.LocaleText{EN: "2-Digit by 2-Digit Multiplication", ID: "Perkalian 2 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Solar Grid Rows & Columns", ID: "Baris & Kolom Panel Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Using Partial Products Cleanly", ID: "Menghitung Hasil Kali Parsial dengan Rapi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_mul_2d", text: mathengine.LocaleText{EN: "I can multiply two 2-digit numbers.", ID: "Saya bisa mengalikan dua bilangan 2 angka."}},
			},
		},
		{
			code: "g4-wo-l4", topicCode: "g4-whole-ops", grade: 4, ageBand: "9-11",
			templateCode: "g4_mul_4x1", skillCode: "num-mul-4x1",
			title:        mathengine.LocaleText{EN: "Multiply 4-Digit by 1-Digit", ID: "Perkalian 4 Angka dengan 1 Angka"},
			storyVideo:   mathengine.LocaleText{EN: "Annual Fuel Supply Count", ID: "Hitungan Pasokan Bahan Bakar Tahunan"},
			conceptVideo: mathengine.LocaleText{EN: "Carrying Digits Step by Step", ID: "Menyimpan Angka Langkah demi Langkah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_mul_4x1", text: mathengine.LocaleText{EN: "I can multiply a 4-digit number by a 1-digit number.", ID: "Saya bisa mengalikan bilangan 4 angka dengan 1 angka."}},
			},
		},
		{
			code: "g4-fr-l2", topicCode: "g4-fractions", grade: 4, ageBand: "9-11",
			templateCode: "g4_add_mixed_numbers", skillCode: "frac-add-mixed",
			title:        mathengine.LocaleText{EN: "Adding Mixed Numbers", ID: "Penjumlahan Pecahan Campuran"},
			storyVideo:   mathengine.LocaleText{EN: "Combining Partial Cargo Loads", ID: "Menggabungkan Muatan Kargo"},
			conceptVideo: mathengine.LocaleText{EN: "Add Wholes First, Then Fraction Parts", ID: "Jumlahkan Bilangan Bulat lalu Pecahannya"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_add_mix", text: mathengine.LocaleText{EN: "I can add mixed numbers with like denominators.", ID: "Saya bisa menjumlahkan pecahan campuran berpenyebut sama."}},
			},
		},
		{
			code: "g4-fr-l3", topicCode: "g4-fractions", grade: 4, ageBand: "9-11",
			templateCode: "g4_mixed_to_improper", skillCode: "frac-mixed-to-improper",
			title:        mathengine.LocaleText{EN: "Mixed to Improper Fractions", ID: "Pecahan Campuran ke Biasa"},
			storyVideo:   mathengine.LocaleText{EN: "Cutting Whole Cakes into Slices", ID: "Memotong Kue Utuh Menjadi Potongan"},
			conceptVideo: mathengine.LocaleText{EN: "Whole × Denominator + Numerator", ID: "Bilangan Bulat × Penyebut + Pembilang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_mix_imp", text: mathengine.LocaleText{EN: "I can convert mixed numbers to improper fractions.", ID: "Saya bisa mengubah pecahan campuran menjadi pecahan biasa."}},
			},
		},
		{
			code: "g4-fr-l4", topicCode: "g4-fractions", grade: 4, ageBand: "9-11",
			templateCode: "g4_fraction_of_set", skillCode: "frac-of-set",
			title:        mathengine.LocaleText{EN: "Fraction of a Set", ID: "Pecahan dari Sekumpulan Benda"},
			storyVideo:   mathengine.LocaleText{EN: "Dividing Crew Rations by Fraction", ID: "Membagi Jatah Kru Sesuai Pecahan"},
			conceptVideo: mathengine.LocaleText{EN: "Divide by Denominator, Multiply by Numerator", ID: "Bagi dengan Penyebut, Kalikan dengan Pembilang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_frac_set", text: mathengine.LocaleText{EN: "I can find a fraction of a whole-number set.", ID: "Saya bisa menghitung pecahan dari sekumpulan benda."}},
			},
		},
		{
			code: "g4-dec-l2", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_div_whole", skillCode: "dec-div-whole",
			title:        mathengine.LocaleText{EN: "Divide Decimals by Whole Numbers", ID: "Pembagian Desimal dengan Bilangan Bulat"},
			storyVideo:   mathengine.LocaleText{EN: "Splitting Cable Lengths Equally", ID: "Membagi Panjang Kabel Sama Rata"},
			conceptVideo: mathengine.LocaleText{EN: "Keep the Decimal Point Aligned Above", ID: "Sejajarkan Tanda Desimal di Hasil Bagi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_dec_div", text: mathengine.LocaleText{EN: "I can divide a decimal by a whole number.", ID: "Saya bisa membagi desimal dengan bilangan bulat."}},
			},
		},
		{
			code: "g4-dec-l3", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_mul_10", skillCode: "dec-mul-whole",
			title:        mathengine.LocaleText{EN: "Multiplying Decimals", ID: "Perkalian Desimal"},
			storyVideo:   mathengine.LocaleText{EN: "Scaling Lab Measurements", ID: "Menskalakan Ukuran Laboratorium"},
			conceptVideo: mathengine.LocaleText{EN: "Multiply, Then Place the Decimal Point", ID: "Kalikan Dulu lalu Letakkan Tanda Desimal"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_dec_mul", text: mathengine.LocaleText{EN: "I can multiply decimals by whole numbers and 10.", ID: "Saya bisa mengalikan desimal dengan bilangan bulat dan 10."}},
			},
		},
		{
			code: "g4-dec-l4", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_place_value", skillCode: "dec-place-value",
			title:        mathengine.LocaleText{EN: "Decimal Place Value (Tenths & Hundredths)", ID: "Nilai Tempat Desimal"},
			storyVideo:   mathengine.LocaleText{EN: "Micro-Readings on the Sensor", ID: "Pembacaan Sensor Presisi"},
			conceptVideo: mathengine.LocaleText{EN: "Reading Digits to the Right of the Point", ID: "Membaca Nilai Angka di Belakang Koma"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_dec_pv", text: mathengine.LocaleText{EN: "I can read tenths and hundredths place values.", ID: "Saya bisa menentukan nilai persepuluhan dan perseratusan."}},
			},
		},
		{
			code: "g4-dec-l5", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_round_tenth", skillCode: "dec-round-tenth",
			title:        mathengine.LocaleText{EN: "Round Decimals to 1 Decimal Place", ID: "Membulatkan Desimal ke 1 Tempat"},
			storyVideo:   mathengine.LocaleText{EN: "Quick Estimates for Launch Mass", ID: "Perkiraan Cepat Massa Peluncuran"},
			conceptVideo: mathengine.LocaleText{EN: "Checking the Hundredths Digit", ID: "Periksa Angka Perseratusan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_dec_rnd", text: mathengine.LocaleText{EN: "I can round decimals to the nearest tenth.", ID: "Saya bisa membulatkan desimal ke satu tempat desimal."}},
			},
		},
		{
			code: "g4-dec-l6", topicCode: "g4-decimals", grade: 4, ageBand: "9-11",
			templateCode: "g4_decimal_sub", skillCode: "dec-sub-g4",
			title:        mathengine.LocaleText{EN: "Subtracting Decimals", ID: "Pengurangan Desimal"},
			storyVideo:   mathengine.LocaleText{EN: "Measuring Leftover Wire", ID: "Mengukur Sisa Kabel"},
			conceptVideo: mathengine.LocaleText{EN: "Line Up Decimal Points Before Subtracting", ID: "Sejajarkan Tanda Desimal Sebelum Mengurangi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_dec_sub", text: mathengine.LocaleText{EN: "I can subtract decimals accurately.", ID: "Saya bisa mengurangkan bilangan desimal dengan tepat."}},
			},
		},
		{
			code: "g4-ga-l3", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_composite_rect_area", skillCode: "geo-composite-area",
			title:        mathengine.LocaleText{EN: "Area of Joined Rectangles", ID: "Luas Bangun Gabungan Persegi Panjang"},
			storyVideo:   mathengine.LocaleText{EN: "Blueprint of the Rover Hangar", ID: "Denah Hanggar Rover"},
			conceptVideo: mathengine.LocaleText{EN: "Split into Rectangles, Then Add Areas", ID: "Pecah Menjadi Persegi Panjang lalu Jumlahkan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_comp_area", text: mathengine.LocaleText{EN: "I can find the area of composite rectangles.", ID: "Saya bisa menghitung luas bangun gabungan persegi panjang."}},
			},
		},
		{
			code: "g4-ga-l4", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_right_angle_missing", skillCode: "geo-right-angle-split",
			title:        mathengine.LocaleText{EN: "Angles Inside a Right Angle (90°)", ID: "Sudut Berpenyiku (90°)"},
			storyVideo:   mathengine.LocaleText{EN: "Aiming the Twin Dish Antennas", ID: "Mengarahkan Antena Parabola Kembar"},
			conceptVideo: mathengine.LocaleText{EN: "Subtract the Known Angle from 90°", ID: "Kurangi Sudut yang Diketahui dari 90°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_rt_ang", text: mathengine.LocaleText{EN: "I can find a missing angle inside a 90° right angle.", ID: "Saya bisa mencari sudut yang hilang dalam sudut siku-siku 90°."}},
			},
		},
		{
			code: "g4-ga-l5", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_angles_triangle_mcq", skillCode: "geo-triangle-angles",
			title:        mathengine.LocaleText{EN: "Angles in a Triangle (180°)", ID: "Sudut pada Segitiga (180°)"},
			storyVideo:   mathengine.LocaleText{EN: "Bracing the Tower Frame", ID: "Menyangga Rangka Menara"},
			conceptVideo: mathengine.LocaleText{EN: "Triangle Angles Always Sum to 180°", ID: "Jumlah Sudut Segitiga Selalu 180°"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_tri_ang", text: mathengine.LocaleText{EN: "I can find the missing angle in a triangle.", ID: "Saya bisa mencari sudut yang hilang pada segitiga."}},
			},
		},
		{
			code: "g4-ga-l6", topicCode: "g4-geometry-angles", grade: 4, ageBand: "9-11",
			templateCode: "g4_24hour_clock", skillCode: "measure-24h-clock",
			title:        mathengine.LocaleText{EN: "24-Hour Clock Conversion", ID: "Konversi Waktu 24 Jam"},
			storyVideo:   mathengine.LocaleText{EN: "Syncing Mission Timetables", ID: "Menyelaraskan Jadwal Misi"},
			conceptVideo: mathengine.LocaleText{EN: "Add 12 Hours for PM Times After Noon", ID: "Tambah 12 Jam untuk Waktu Siang/Malam"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_24h", text: mathengine.LocaleText{EN: "I can convert between 12-hour and 24-hour clocks.", ID: "Saya bisa mengubah format jam 12 jam dan 24 jam."}},
			},
		},
		{
			code: "g4-dh-l1", topicCode: "g4-data-hots", grade: 4, ageBand: "9-11",
			templateCode: "g4_bar_chart_diff", skillCode: "data-bar-chart-diff",
			title:        mathengine.LocaleText{EN: "Comparing Bar Graph Data", ID: "Selisih Data Diagram Batang"},
			storyVideo:   mathengine.LocaleText{EN: "Weekly Asteroid Mining Report", ID: "Laporan Tambang Asteroid Mingguan"},
			conceptVideo: mathengine.LocaleText{EN: "Subtracting Bar Values to Compare", ID: "Kurangi Nilai Batang untuk Membandingkan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_bar_diff", text: mathengine.LocaleText{EN: "I can compare two bars and find their difference.", ID: "Saya bisa membandingkan dan mencari selisih data diagram batang."}},
			},
		},
		{
			code: "g4-dh-l2", topicCode: "g4-data-hots", grade: 4, ageBand: "9-11",
			templateCode: "g4_hots_guess_check", skillCode: "hots-guess-check-g4",
			title:        mathengine.LocaleText{EN: "Quiz Scoring (Guess & Check)", ID: "Skor Kuis (Tebak & Periksa)"},
			storyVideo:   mathengine.LocaleText{EN: "Decoding Bonus Round Scores", ID: "Membaca Skor Babak Bonus"},
			conceptVideo: mathengine.LocaleText{EN: "Making a Table to Test & Adjust Guesses", ID: "Membuat Tabel untuk Menguji Tebakan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_guess", text: mathengine.LocaleText{EN: "I can use organized guess-and-check tables.", ID: "Saya bisa memakai tabel tebak dan periksa."}},
			},
		},
		{
			code: "g4-dh-l3", topicCode: "g4-data-hots", grade: 4, ageBand: "9-11",
			templateCode: "g4_hots_make_list", skillCode: "hots-make-list-g4",
			title:        mathengine.LocaleText{EN: "2-Digit Codes (Make a List)", ID: "Kode 2 Angka (Membuat Daftar)"},
			storyVideo:   mathengine.LocaleText{EN: "Unlocking the Airlock Panel", ID: "Membuka Panel Pintu Udara"},
			conceptVideo: mathengine.LocaleText{EN: "Systematically Listing Every Valid Code", ID: "Mendaftar Semua Kode Valid Secara Teratur"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_make_list", text: mathengine.LocaleText{EN: "I can list all valid 2-digit codes cleanly.", ID: "Saya bisa mendaftar semua kemungkinan kode 2 angka."}},
			},
		},
		{
			code: "g4-dh-l4", topicCode: "g4-data-hots", grade: 4, ageBand: "9-11",
			templateCode: "g4_work_backwards_hots", skillCode: "hots-work-backwards",
			title:        mathengine.LocaleText{EN: "Working Backwards", ID: "Bekerja Mundur"},
			storyVideo:   mathengine.LocaleText{EN: "Tracing Missing Energy Coins", ID: "Melacak Koin Energi yang Hilang"},
			conceptVideo: mathengine.LocaleText{EN: "Flipping Each Operation in Reverse Order", ID: "Membalik Setiap Operasi dari Belakang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g4_backwards", text: mathengine.LocaleText{EN: "I can work backwards to find the starting amount.", ID: "Saya bisa bekerja mundur untuk mencari jumlah awal."}},
			},
		},
		{
			code: "g5-wo-l2", topicCode: "g5-whole-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_millions_place_value", skillCode: "num-millions-pv",
			title:        mathengine.LocaleText{EN: "Numbers up to 10 Million", ID: "Bilangan sampai 10 Juta"},
			storyVideo:   mathengine.LocaleText{EN: "Cataloging Stars in the Sector", ID: "Mendata Bintang di Sektor Galaksi"},
			conceptVideo: mathengine.LocaleText{EN: "Reading Millions, Thousands and Ones Periods", ID: "Membaca Kelompok Jutaan, Ribuan dan Satuan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_millions", text: mathengine.LocaleText{EN: "I can read and identify place values up to 10 million.", ID: "Saya bisa membaca nilai tempat sampai 10 juta."}},
			},
		},
		{
			code: "g5-fo-l2", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_dec_div_pow10", skillCode: "dec-div-pow10",
			title:        mathengine.LocaleText{EN: "Divide Decimals by 10 or 100", ID: "Pembagian Desimal dengan 10 atau 100"},
			storyVideo:   mathengine.LocaleText{EN: "Shrinking Blueprint Measurements", ID: "Memperkecil Ukuran Denah"},
			conceptVideo: mathengine.LocaleText{EN: "Shifting the Decimal Point Left", ID: "Menggeser Tanda Desimal ke Kiri"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_dec_div10", text: mathengine.LocaleText{EN: "I can divide decimals by 10 and 100 accurately.", ID: "Saya bisa membagi desimal dengan 10 dan 100."}},
			},
		},
		{
			code: "g5-fo-l3", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_dec_mul_pow10", skillCode: "dec-mul-pow10",
			title:        mathengine.LocaleText{EN: "Multiply Decimals by 10, 100, 1,000", ID: "Perkalian Desimal dengan 10/100/1000"},
			storyVideo:   mathengine.LocaleText{EN: "Scaling Solar Mirror Arrays", ID: "Menskalakan Deretan Cermin Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Shifting the Decimal Point Right", ID: "Menggeser Tanda Desimal ke Kanan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_dec_mul10", text: mathengine.LocaleText{EN: "I can multiply decimals by 10, 100, and 1,000.", ID: "Saya bisa mengalikan desimal dengan 10, 100, dan 1.000."}},
			},
		},
		{
			code: "g5-fo-l4", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_fraction_add_unlike", skillCode: "frac-add-unlike",
			title:        mathengine.LocaleText{EN: "Adding Unlike Fractions", ID: "Penjumlahan Pecahan Beda Penyebut"},
			storyVideo:   mathengine.LocaleText{EN: "Blending Two Rocket Fuels", ID: "Mencampur Dua Bahan Bakar Roket"},
			conceptVideo: mathengine.LocaleText{EN: "Finding the Least Common Denominator", ID: "Mencari Penyebut Persekutuan Terkecil"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_add_unlike", text: mathengine.LocaleText{EN: "I can add fractions with different denominators.", ID: "Saya bisa menjumlahkan pecahan berbeda penyebut."}},
			},
		},
		{
			code: "g5-fo-l5", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_mul_fraction_whole", skillCode: "frac-mul-whole",
			title:        mathengine.LocaleText{EN: "Multiply Fraction by Whole Number", ID: "Perkalian Pecahan dengan Bilangan Bulat"},
			storyVideo:   mathengine.LocaleText{EN: "Multiple Bags of Ration Flour", ID: "Beberapa Kantong Tepung Bekal"},
			conceptVideo: mathengine.LocaleText{EN: "Cancel Early or Multiply Numerator by Whole", ID: "Sederhanakan Dulu lalu Kalikan Pembilang"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_mul_fw", text: mathengine.LocaleText{EN: "I can multiply a fraction by a whole number.", ID: "Saya bisa mengalikan pecahan dengan bilangan bulat."}},
			},
		},
		{
			code: "g5-fo-l6", topicCode: "g5-fractions-ops", grade: 5, ageBand: "10-12",
			templateCode: "g5_sub_unlike_fractions", skillCode: "frac-sub-unlike",
			title:        mathengine.LocaleText{EN: "Subtracting Unlike Fractions", ID: "Pengurangan Pecahan Beda Penyebut"},
			storyVideo:   mathengine.LocaleText{EN: "Oxygen Tanks Comparison", ID: "Perbandingan Tabung Oksigen"},
			conceptVideo: mathengine.LocaleText{EN: "Converting Both Fractions Before Subtracting", ID: "Samakan Kedua Penyebut Sebelum Mengurangi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_sub_unlike", text: mathengine.LocaleText{EN: "I can subtract fractions with unlike denominators.", ID: "Saya bisa mengurangkan pecahan berbeda penyebut."}},
			},
		},
		{
			code: "g5-pct-l2", topicCode: "g5-percentage", grade: 5, ageBand: "10-12",
			templateCode: "g5_frac_to_percent", skillCode: "pct-from-fraction",
			title:        mathengine.LocaleText{EN: "Convert Fractions to Percentages", ID: "Ubah Pecahan ke Persentase"},
			storyVideo:   mathengine.LocaleText{EN: "Solar Efficiency Ratings", ID: "Skor Efisiensi Panel Surya"},
			conceptVideo: mathengine.LocaleText{EN: "Scaling Denominators to 100 or Multiplying by 100%", ID: "Ubah Penyebut ke 100 atau Kalikan 100%"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_f2p", text: mathengine.LocaleText{EN: "I can convert fractions into percentages.", ID: "Saya bisa mengubah pecahan menjadi persentase."}},
			},
		},
		{
			code: "g5-pct-l3", topicCode: "g5-percentage", grade: 5, ageBand: "10-12",
			templateCode: "g5_percent_of_quantity", skillCode: "pct-of-quantity",
			title:        mathengine.LocaleText{EN: "Percentage of a Quantity", ID: "Persentase dari Suatu Nilai"},
			storyVideo:   mathengine.LocaleText{EN: "Allocating Battery Reserves", ID: "Membagi Cadangan Baterai"},
			conceptVideo: mathengine.LocaleText{EN: "Finding 1% or 10% First to Build Up", ID: "Cari 1% atau 10% Dulu agar Mudah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_pct_of", text: mathengine.LocaleText{EN: "I can calculate a percentage of a quantity.", ID: "Saya bisa menghitung persentase dari suatu nilai."}},
			},
		},
		{
			code: "g5-pct-l4", topicCode: "g5-percentage", grade: 5, ageBand: "10-12",
			templateCode: "g5_percent_tax_total", skillCode: "pct-tax-total",
			title:        mathengine.LocaleText{EN: "Price Including Tax", ID: "Harga Termasuk Pajak"},
			storyVideo:   mathengine.LocaleText{EN: "Checkout at the Star Harbor Shop", ID: "Kasir di Toko Pelabuhan Bintang"},
			conceptVideo: mathengine.LocaleText{EN: "Adding Tax % to the Base Price (100% + Tax)", ID: "Menambahkan Persen Pajak ke Harga Awal"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_pct_tax", text: mathengine.LocaleText{EN: "I can compute total price including sales tax.", ID: "Saya bisa menghitung harga total termasuk pajak."}},
			},
		},
		{
			code: "g5-rv-l2", topicCode: "g5-ratio-volume", grade: 5, ageBand: "10-12",
			templateCode: "g5_equiv_ratio_missing", skillCode: "ratio-equivalent-missing",
			title:        mathengine.LocaleText{EN: "Equivalent Ratios (Find Missing)", ID: "Rasio Senilai"},
			storyVideo:   mathengine.LocaleText{EN: "Scaling Alloy Recipes", ID: "Menggandakan Resep Logam Paduan"},
			conceptVideo: mathengine.LocaleText{EN: "Multiplying or Dividing Both Terms Equally", ID: "Kalikan atau Bagi Kedua Sisi dengan Angka Sama"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_eq_ratio", text: mathengine.LocaleText{EN: "I can find a missing term in an equivalent ratio.", ID: "Saya bisa mencari nilai yang hilang pada rasio senilai."}},
			},
		},
		{
			code: "g5-rv-l3", topicCode: "g5-ratio-volume", grade: 5, ageBand: "10-12",
			templateCode: "g5_three_part_ratio", skillCode: "ratio-three-quantities",
			title:        mathengine.LocaleText{EN: "Three-Quantity Ratio Sharing", ID: "Rasio Tiga Kuantitas"},
			storyVideo:   mathengine.LocaleText{EN: "Dividing Crystals Among Three Labs", ID: "Membagi Kristal ke Tiga Laboratorium"},
			conceptVideo: mathengine.LocaleText{EN: "Summing All Ratio Units First", ID: "Jumlahkan Seluruh Unit Rasio Lebih Dulu"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_3ratio", text: mathengine.LocaleText{EN: "I can share quantities in a three-part ratio.", ID: "Saya bisa membagi jumlah berdasarkan rasio tiga bagian."}},
			},
		},
		{
			code: "g5-rv-l4", topicCode: "g5-ratio-volume", grade: 5, ageBand: "10-12",
			templateCode: "g5_cube_volume", skillCode: "geo-cube-volume",
			title:        mathengine.LocaleText{EN: "Volume of a Cube", ID: "Volume Kubus"},
			storyVideo:   mathengine.LocaleText{EN: "Stacking Unit Fuel Cubes", ID: "Menumpuk Kubus Bahan Bakar"},
			conceptVideo: mathengine.LocaleText{EN: "Edge × Edge × Edge", ID: "Rusuk × Rusuk × Rusuk"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_cube_vol", text: mathengine.LocaleText{EN: "I can calculate the volume of a cube.", ID: "Saya bisa menghitung volume kubus."}},
			},
		},
		{
			code: "g5-rv-l5", topicCode: "g5-ratio-volume", grade: 5, ageBand: "10-12",
			templateCode: "g5_volume_cuboid", skillCode: "geo-volume-cuboid",
			title:        mathengine.LocaleText{EN: "Volume of Cuboids", ID: "Volume Balok"},
			storyVideo:   mathengine.LocaleText{EN: "Packing the Freight Shuttle", ID: "Mengisi Kargo Pesawat Angkut"},
			conceptVideo: mathengine.LocaleText{EN: "Length × Width × Height", ID: "Panjang × Lebar × Tinggi"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_cuboid_vol", text: mathengine.LocaleText{EN: "I can calculate the volume of rectangular prisms.", ID: "Saya bisa menghitung volume balok."}},
			},
		},
		{
			code: "g5-aa-l3", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_quad_properties_mcq", skillCode: "geo-quadrilaterals",
			title:        mathengine.LocaleText{EN: "Properties of Quadrilaterals", ID: "Sifat Segi Empat"},
			storyVideo:   mathengine.LocaleText{EN: "Shield Plates on Hull 5", ID: "Pelat Perisai di Lambung 5"},
			conceptVideo: mathengine.LocaleText{EN: "Comparing Sides, Parallel Pairs & Angles", ID: "Membandingkan Sisi, Sejajar & Sudut Segi Empat"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_quad", text: mathengine.LocaleText{EN: "I can identify properties of parallelograms and trapeziums.", ID: "Saya bisa mengenali sifat bangun segi empat."}},
			},
		},
		{
			code: "g5-aa-l4", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_triangle_area", skillCode: "geo-triangle-area",
			title:        mathengine.LocaleText{EN: "Area of a Triangle", ID: "Luas Segitiga"},
			storyVideo:   mathengine.LocaleText{EN: "Cutting Triangular Solar Sails", ID: "Memotong Layar Surya Segitiga"},
			conceptVideo: mathengine.LocaleText{EN: "Half × Base × Perpendicular Height", ID: "Setengah × Alas × Tinggi Tegak Lurus"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_tri_area", text: mathengine.LocaleText{EN: "I can calculate the area of a triangle.", ID: "Saya bisa menghitung luas segitiga."}},
			},
		},
		{
			code: "g5-aa-l5", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_vertically_opp_angle", skillCode: "geo-vert-opp-angles",
			title:        mathengine.LocaleText{EN: "Vertically Opposite Angles", ID: "Sudut Bertolak Belakang"},
			storyVideo:   mathengine.LocaleText{EN: "Crossing Laser Guide Beams", ID: "Persilangan Sinar Laser Pemandu"},
			conceptVideo: mathengine.LocaleText{EN: "Opposite Angles Formed by Two Straight Lines Are Equal", ID: "Sudut yang Bertolak Belakang Sama Besar"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_vert_opp", text: mathengine.LocaleText{EN: "I can find unknown vertically opposite angles.", ID: "Saya bisa mencari sudut bertolak belakang."}},
			},
		},
		{
			code: "g5-aa-l6", topicCode: "g5-angles-average", grade: 5, ageBand: "10-12",
			templateCode: "g5_average_find_missing", skillCode: "data-average-missing",
			title:        mathengine.LocaleText{EN: "Find Missing Value from Average", ID: "Mencari Nilai dari Rata-rata"},
			storyVideo:   mathengine.LocaleText{EN: "Target Score for the Team Trial", ID: "Skor Target untuk Uji Tim"},
			conceptVideo: mathengine.LocaleText{EN: "Total = Average × Count, Then Subtract Knowns", ID: "Total = Rata-rata × Banyak Data lalu Kurangkan"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_avg_miss", text: mathengine.LocaleText{EN: "I can find a missing value given the average.", ID: "Saya bisa mencari data yang hilang dari nilai rata-rata."}},
			},
		},
		{
			code: "g5-rh-l1", topicCode: "g5-rates-heuristics", grade: 5, ageBand: "10-12",
			templateCode: "g5_unit_rate_cost", skillCode: "rate-unit-cost",
			title:        mathengine.LocaleText{EN: "Finding Unit Rate", ID: "Menghitung Laju Satuan"},
			storyVideo:   mathengine.LocaleText{EN: "Comparing Best Value Fuel Packs", ID: "Membandingkan Paket Bahan Bakar Terbaik"},
			conceptVideo: mathengine.LocaleText{EN: "Divide Total Cost by Quantity for 1 Unit", ID: "Bagi Total Harga dengan Jumlah untuk 1 Unit"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_unit_rate", text: mathengine.LocaleText{EN: "I can find unit rates and compare prices.", ID: "Saya bisa menghitung laju satuan dan membandingkan harga."}},
			},
		},
		{
			code: "g5-rh-l2", topicCode: "g5-rates-heuristics", grade: 5, ageBand: "10-12",
			templateCode: "g5_unit_conversion_rate", skillCode: "rate-volume-time",
			title:        mathengine.LocaleText{EN: "Water Tank Filling Rate", ID: "Debit Pengisian Tangki"},
			storyVideo:   mathengine.LocaleText{EN: "Filling the Dome Reservoir", ID: "Mengisi Waduk Kubah"},
			conceptVideo: mathengine.LocaleText{EN: "Volume ÷ Time Gives Flow Rate", ID: "Volume ÷ Waktu Menghasilkan Debit"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_flow_rate", text: mathengine.LocaleText{EN: "I can solve flow-rate tank filling problems.", ID: "Saya bisa menyelesaikan soal debit pengisian tangki."}},
			},
		},
		{
			code: "g5-rh-l3", topicCode: "g5-rates-heuristics", grade: 5, ageBand: "10-12",
			templateCode: "g5_hots_act_it_out", skillCode: "hots-act-it-out-g5",
			title:        mathengine.LocaleText{EN: "Sequential Transfers (Act It Out)", ID: "Perpindahan Berurutan (Peragakan)"},
			storyVideo:   mathengine.LocaleText{EN: "Moving Fuel Pods Between Ships", ID: "Memindahkan Tabung Bahan Bakar Antar Kapal"},
			conceptVideo: mathengine.LocaleText{EN: "Tracking Every Container After Each Step", ID: "Mencatat Isi Setiap Wadah di Tiap Langkah"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_act_g5", text: mathengine.LocaleText{EN: "I can track sequential transfers accurately.", ID: "Saya bisa melacak perpindahan berurutan dengan teliti."}},
			},
		},
		{
			code: "g5-rh-l4", topicCode: "g5-rates-heuristics", grade: 5, ageBand: "10-12",
			templateCode: "g5_hots_simplify", skillCode: "hots-simplify-handshakes-g5",
			title:        mathengine.LocaleText{EN: "Handshake Count (Simplify)", ID: "Banyak Jabat Tangan (Sederhanakan)"},
			storyVideo:   mathengine.LocaleText{EN: "Greeting Every Crew Ambassador", ID: "Menyapa Semua Duta Kru"},
			conceptVideo: mathengine.LocaleText{EN: "Testing Small Groups to Spot the n×(n−1)÷2 Rule", ID: "Coba Kelompok Kecil untuk Menemukan Pola"},
			selfCheck: []struct {
				key  string
				text mathengine.LocaleText
			}{
				{key: "g5_handshake", text: mathengine.LocaleText{EN: "I can simplify pairing problems to find the pattern.", ID: "Saya bisa menyederhanakan soal pasangan jabat tangan."}},
			},
		},
	}
	return topics, applyLessonMedia(lessons)
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type AuthIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
}

var authSecurity = []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}}

// resolveStudent returns the caller's ID and locale. Progress-changing calls require a student
// account: parents/teachers browsing the Academy must not create progress or trigger Star
// Scroll credits under their own IDs.
func (h *Handler) resolveStudent(ctx context.Context, in AuthIn, mutating bool) (string, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	if h.authSvc == nil {
		return "demo-pilot1", locale, nil
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if tok == "" {
		return "", locale, auth.ErrInvalidCredentials
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		return "", locale, err
	}
	if mutating && p.Role != auth.RoleStudent {
		return "", locale, auth.ErrForbidden
	}
	return p.ID, locale, nil
}

// toHTTPError maps service errors to responses without echoing internal (e.g. database) errors.
func toHTTPError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		return huma.Error401Unauthorized("authentication required")
	case errors.Is(err, auth.ErrForbidden):
		return huma.Error403Forbidden("student account required")
	case errors.Is(err, ErrLessonNotFound):
		return huma.Error404NotFound(err.Error())
	case errors.Is(err, ErrInvalidInput), errors.Is(err, reqguard.ErrInvalidAnswers):
		return huma.Error400BadRequest(err.Error())
	case errors.Is(err, ErrRewardUnavailable):
		slog.WarnContext(ctx, "academy reward credit failed", "err", err)
		return huma.Error503ServiceUnavailable(ErrRewardUnavailable.Error())
	default:
		slog.ErrorContext(ctx, "academy request failed", "err", err)
		return huma.Error500InternalServerError("internal error")
	}
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "academy-topics",
		Method:      http.MethodGet,
		Path:        "/api/v1/academy/topics",
		Summary:     "List Space Academy topics with Star Scroll progress",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Grade int `query:"grade" default:"1"`
	}) (*struct {
		Body struct {
			Topics []TopicSummary `json:"topics"`
		}
	}, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, false)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out := &struct {
			Body struct {
				Topics []TopicSummary `json:"topics"`
			}
		}{}
		topics, err := h.svc.ListTopics(ctx, id, in.Grade, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out.Body.Topics = topics
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-lesson-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/academy/lessons/{code}",
		Summary:     "Get a Space Academy lesson timeline (Story, Watch, Do & Learn, Self-Check)",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, false)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.GetLesson(ctx, id, in.Code, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body LessonDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-do-learn-save",
		Method:      http.MethodPost,
		Path:        "/api/v1/academy/do-learn/save",
		Summary:     "Save a draft answer inside Space Academy Do & Learn",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode    string            `json:"lessonCode"`
			QuestionIndex int               `json:"questionIndex" minimum:"1" maximum:"4"`
			Answers       map[string]string `json:"answers"`
		}
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.SaveDraft(ctx, id, in.Body.LessonCode, locale, in.Body.QuestionIndex, in.Body.Answers)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body LessonDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-do-learn-check",
		Method:      http.MethodPost,
		Path:        "/api/v1/academy/do-learn/check",
		Summary:     "Check a Do & Learn answer (supports Try Again & awards Star Scroll)",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode    string            `json:"lessonCode"`
			QuestionIndex int               `json:"questionIndex" minimum:"1" maximum:"4"`
			Answers       map[string]string `json:"answers"`
		}
	}) (*struct {
		Body struct {
			Result mathengine.GradeResult `json:"result"`
			Lesson LessonDetail           `json:"lesson"`
		}
	}, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		res, detail, err := h.svc.CheckAnswer(ctx, id, in.Body.LessonCode, locale, in.Body.QuestionIndex, in.Body.Answers)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out := &struct {
			Body struct {
				Result mathengine.GradeResult `json:"result"`
				Lesson LessonDetail           `json:"lesson"`
			}
		}{}
		out.Body.Result = res
		out.Body.Lesson = detail
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-scroll-retry",
		Method:      http.MethodPost,
		Path:        "/api/v1/academy/scroll/retry",
		Summary:     "Retry a failed Star Scroll award for an already-solved lesson",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode string `json:"lessonCode"`
		}
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.RetryScrollAward(ctx, id, in.Body.LessonCode, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body LessonDetail }{Body: detail}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-self-check",
		Method:      http.MethodPatch,
		Path:        "/api/v1/academy/self-check",
		Summary:     "Toggle a Space Academy Mission Self-Check learning objective",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode string `json:"lessonCode"`
			ItemKey    string `json:"itemKey"`
			Checked    bool   `json:"checked"`
		}
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.ToggleSelfCheck(ctx, id, in.Body.LessonCode, in.Body.ItemKey, in.Body.Checked, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body LessonDetail }{Body: detail}, nil
	})
}
