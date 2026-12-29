package academy

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/reqguard"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/state"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

var (
	ErrLessonNotFound = errors.New("lesson not found")
	ErrInvalidInput   = errors.New("invalid input")
	// ErrRewardUnavailable means the Star Scroll credit failed; it can be retried.
	ErrRewardUnavailable = errors.New("star scroll could not be credited; please retry")
	// ErrStaleSubmission means the answer belongs to a practice set that has been
	// superseded by a newer fresh set.
	ErrStaleSubmission = errors.New("practice set was replaced; reload the lesson")
)

type SelfCheckItem struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Checked bool   `json:"checked"`
}

type LessonSummary struct {
	Code              string `json:"code"`
	Title             string `json:"title"`
	AgeBand           string `json:"ageBand"`
	CompletionPct     int    `json:"completionPct"`
	ScrollEarned      bool   `json:"scrollEarned"`
	SkillCode         string `json:"skillCode"`
	Started           bool   `json:"started"`
	Completed         bool   `json:"completed"`
	NextStep          string `json:"nextStep,omitempty"`
	NextQuestionIndex int    `json:"nextQuestionIndex,omitempty"`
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

const (
	AcademyNextStepDoLearn   = "DO_LEARN"
	AcademyNextStepSelfCheck = "SELF_CHECK"
	AcademyNextStepComplete  = "COMPLETE"
)

type AcademyResume struct {
	LessonCode        string `json:"lessonCode"`
	TopicCode         string `json:"topicCode"`
	Title             string `json:"title"`
	Grade             int    `json:"grade"`
	AgeBand           string `json:"ageBand"`
	SkillCode         string `json:"skillCode"`
	NextStep          string `json:"nextStep"`
	NextQuestionIndex int    `json:"nextQuestionIndex,omitempty"`
	CompletionPct     int    `json:"completionPct"`
	ScrollEarned      bool   `json:"scrollEarned"`
	UpdatedAt         string `json:"updatedAt,omitempty"`
}

type AcademyProgressSummary struct {
	LessonsTotal     int  `json:"lessonsTotal"`
	LessonsStarted   int  `json:"lessonsStarted"`
	LessonsCompleted int  `json:"lessonsCompleted"`
	ScrollsEarned    int  `json:"scrollsEarned"`
	ScrollsTotal     int  `json:"scrollsTotal"`
	CompletionPct    *int `json:"completionPct"`
	HasEvidence      bool `json:"hasEvidence"`
}

type AcademySkillProgress struct {
	SkillCode        string `json:"skillCode"`
	SkillName        string `json:"skillName"`
	Grade            int    `json:"grade"`
	LessonsTotal     int    `json:"lessonsTotal"`
	LessonsStarted   int    `json:"lessonsStarted"`
	LessonsCompleted int    `json:"lessonsCompleted"`
	ScrollsEarned    int    `json:"scrollsEarned"`
	ScrollsTotal     int    `json:"scrollsTotal"`
	CompletionPct    *int   `json:"completionPct"`
	HasEvidence      bool   `json:"hasEvidence"`
}

type AcademyHub struct {
	Topics        []TopicSummary         `json:"topics"`
	Resume        *AcademyResume         `json:"resume"`
	Progress      AcademyProgressSummary `json:"progress"`
	SkillProgress []AcademySkillProgress `json:"skillProgress"`
}

var _ huma.SchemaTransformer = (*AcademyHub)(nil)

// TransformSchema marks resume as nullable in the generated OpenAPI schema.
// Huma v2.41.0 panics on nullable:"true" for object $ref fields, so the
// nullable object is expressed as anyOf [$ref, null] instead.
func (h *AcademyHub) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	if resume, ok := s.Properties["resume"]; ok && resume.Ref != "" {
		s.Properties["resume"] = &huma.Schema{
			AnyOf: []*huma.Schema{
				{Ref: resume.Ref},
				{Type: huma.TypeNull},
			},
		}
	}
	return s
}

type DoLearnQuestion struct {
	Index          int                         `json:"index"`
	Question       mathengine.RenderedQuestion `json:"question"`
	DraftAnswer    map[string]string           `json:"draftAnswer,omitempty"`
	Solved         bool                        `json:"solved"`
	LastWrong      bool                        `json:"lastWrong"`
	Assisted       bool                        `json:"assisted"`
	HintStage      int                         `json:"hintStage"`
	WorkedSolution *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

type HintRevealResult struct {
	QuestionIndex int    `json:"questionIndex"`
	HintStage     int    `json:"hintStage"`
	TotalStages   int    `json:"totalStages"`
	Assisted      bool   `json:"assisted"`
	Hint          string `json:"hint,omitempty"`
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
	SetID            string            `json:"setId"`
	SetVersion       int               `json:"setVersion"`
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

type selfCheckDef struct {
	key  string
	text mathengine.LocaleText
}

type lessonDef struct {
	code         string
	topicCode    string
	grade        int
	ageBand      string
	templateCode string
	templatePool []string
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
	selfCheck          []selfCheckDef
}

type topicDef struct {
	code    string
	grade   int
	ageBand string
	title   mathengine.LocaleText
}

type curriculumTopicDef struct {
	code  string
	grade int
	order int
	title mathengine.LocaleText
}

type skillCurriculumDef struct {
	topicCode string
	curricula []string
}

func (sc skillCurriculumDef) hasCurriculum(code string) bool {
	for _, c := range sc.curricula {
		if c == code {
			return true
		}
	}
	return false
}

const (
	currentLessonSeedVersion     = 1
	maxFreshSetSelectionAttempts = 200
	maxSeenQuestionFingerprints  = 512
)

type practiceQuestion struct {
	curated          *practicebank.Item
	templateCode     string
	seed             int64
	generatorVersion int
}

type practiceSet struct {
	id        string
	version   int
	questions [4]practiceQuestion
}

type practiceQuestionDTO struct {
	Curated          *practicebank.Item `json:"curated,omitempty"`
	TemplateCode     string             `json:"templateCode"`
	Seed             int64              `json:"seed"`
	GeneratorVersion int                `json:"generatorVersion"`
}

type lessonProgress struct {
	generatorVersion   int
	seedVersion        int
	drafts             map[int]map[string]string
	draftUpdatedAt     map[int]int64
	solved             map[int]bool
	lastWrong          map[int]bool
	assisted           map[int]bool
	hintStage          map[int]int
	selfChecked        map[string]bool
	selfCheckUpdatedAt map[string]int64
	scrollEarned       bool
	lastActivityAt     int64
	setID              string
	setVersion         int
	setQuestions       []practiceQuestion
	setUnsaved         bool
	seenFingerprints   []string
}

type Service struct {
	bank                  practicebank.Reader
	MistakeWriter         mistakes.Writer
	mu                    sync.Mutex
	ledger                economy.Ledger
	store                 state.Store
	loaded                map[string]bool
	topics                []topicDef
	lessons               []lessonDef
	curriculumTopics      []curriculumTopicDef
	curriculumTopicByCode map[string]curriculumTopicDef
	skillCurriculum       map[string]skillCurriculumDef
	progress              map[string]map[string]*lessonProgress // studentID -> lessonCode -> progress
	lastStamp             int64
}

var (
	lessonBySkillOnce sync.Once
	lessonBySkillMap  map[string]string
	skillNameOnce     sync.Once
	skillNameMap      map[string]mathengine.LocaleText
	templateMetaOnce  sync.Once
	templateMetaMap   map[string]mathengine.TemplateMeta
)

func templateMetaFor(code string) (mathengine.TemplateMeta, bool) {
	templateMetaOnce.Do(func() {
		registry := mathengine.Registry()
		templateMetaMap = make(map[string]mathengine.TemplateMeta, len(registry))
		for _, tm := range registry {
			templateMetaMap[tm.Code] = tm
		}
	})
	tm, ok := templateMetaMap[code]
	return tm, ok
}

func skillNameFor(skillCode, locale, fallback string) string {
	skillNameOnce.Do(func() {
		registry := mathengine.Registry()
		skillNameMap = make(map[string]mathengine.LocaleText, len(registry))
		for _, tm := range registry {
			if tm.SkillCode == "" {
				continue
			}
			if _, exists := skillNameMap[tm.SkillCode]; !exists {
				skillNameMap[tm.SkillCode] = tm.SkillName
			}
		}
	})
	if name, ok := skillNameMap[skillCode]; ok {
		if localized := name.For(locale); localized != "" {
			return localized
		}
	}
	return fallback
}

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
	ct, sc := buildCurriculumIndexData()
	ctByCode := make(map[string]curriculumTopicDef, len(ct))
	for _, topic := range ct {
		ctByCode[topic.code] = topic
	}
	return &Service{
		ledger:                ledger,
		loaded:                make(map[string]bool),
		topics:                t,
		lessons:               l,
		curriculumTopics:      ct,
		curriculumTopicByCode: ctByCode,
		skillCurriculum:       sc,
		progress:              make(map[string]map[string]*lessonProgress),
	}
}

func (s *Service) SetPracticeBank(db practicebank.Reader) { s.bank = db }

func NewServiceWithStore(store state.Store, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.store = store
	return svc
}

type academyState struct {
	Lessons map[string]lessonProgressDTO `json:"lessons"`
}

type lessonProgressDTO struct {
	GeneratorVersion   int                       `json:"generatorVersion,omitempty"`
	SeedVersion        int                       `json:"seedVersion,omitempty"`
	Drafts             map[int]map[string]string `json:"drafts"`
	DraftUpdatedAt     map[int]int64             `json:"draftUpdatedAt,omitempty"`
	Solved             map[int]bool              `json:"solved"`
	LastWrong          map[int]bool              `json:"lastWrong"`
	Assisted           map[int]bool              `json:"assisted,omitempty"`
	HintStage          map[int]int               `json:"hintStage,omitempty"`
	SelfChecked        map[string]bool           `json:"selfChecked"`
	SelfCheckUpdatedAt map[string]int64          `json:"selfCheckUpdatedAt,omitempty"`
	ScrollEarned       bool                      `json:"scrollEarned"`
	LastActivityAt     int64                     `json:"lastActivityAt,omitempty"`
	SetID              string                    `json:"setId,omitempty"`
	SetVersion         int                       `json:"setVersion,omitempty"`
	SetQuestions       []practiceQuestionDTO     `json:"setQuestions,omitempty"`
	SeenFingerprints   []string                  `json:"seenFingerprints,omitempty"`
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
	assisted := make(map[int]bool, len(p.assisted))
	for idx, used := range p.assisted {
		assisted[idx] = used
	}
	hintStage := make(map[int]int, len(p.hintStage))
	for idx, stage := range p.hintStage {
		hintStage[idx] = stage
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
	setQuestions := make([]practiceQuestion, 0, len(p.setQuestions))
	for _, q := range p.setQuestions {
		setQuestions = append(setQuestions, q)
	}
	seen := append([]string(nil), p.seenFingerprints...)
	return lessonProgressDTO{
		GeneratorVersion: p.generatorVersion,
		SeedVersion:      p.seedVersion,
		Drafts:           drafts, DraftUpdatedAt: draftUpdatedAt, Solved: solved, LastWrong: lastWrong,
		Assisted: assisted, HintStage: hintStage,
		SelfChecked: selfChecked, SelfCheckUpdatedAt: selfCheckUpdatedAt, ScrollEarned: p.scrollEarned,
		LastActivityAt:   p.lastActivityAt,
		SetID:            p.setID,
		SetVersion:       p.setVersion,
		SetQuestions:     practiceQuestionsToDTO(setQuestions),
		SeenFingerprints: seen,
	}
}

func practiceQuestionsToDTO(questions []practiceQuestion) []practiceQuestionDTO {
	if len(questions) == 0 {
		return nil
	}
	out := make([]practiceQuestionDTO, len(questions))
	for i, q := range questions {
		out[i] = practiceQuestionDTO{
			TemplateCode:     q.templateCode,
			Curated:          q.curated,
			Seed:             q.seed,
			GeneratorVersion: q.generatorVersion,
		}
	}
	return out
}

func practiceQuestionsFromDTO(questions []practiceQuestionDTO) []practiceQuestion {
	if len(questions) == 0 {
		return nil
	}
	out := make([]practiceQuestion, len(questions))
	for i, q := range questions {
		out[i] = practiceQuestion{
			templateCode:     q.TemplateCode,
			curated:          q.Curated,
			seed:             q.Seed,
			generatorVersion: q.GeneratorVersion,
		}
	}
	return out
}

func (d lessonProgressDTO) toProgress() *lessonProgress {
	p := &lessonProgress{
		generatorVersion: d.GeneratorVersion,
		seedVersion:      d.SeedVersion,
		drafts:           d.Drafts, draftUpdatedAt: d.DraftUpdatedAt, solved: d.Solved, lastWrong: d.LastWrong,
		assisted: d.Assisted, hintStage: d.HintStage,
		selfChecked: d.SelfChecked, selfCheckUpdatedAt: d.SelfCheckUpdatedAt, scrollEarned: d.ScrollEarned,
		lastActivityAt:   d.LastActivityAt,
		setID:            d.SetID,
		setVersion:       d.SetVersion,
		setQuestions:     practiceQuestionsFromDTO(d.SetQuestions),
		seenFingerprints: append([]string(nil), d.SeenFingerprints...),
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
	if p.assisted == nil {
		p.assisted = make(map[int]bool)
	}
	if p.hintStage == nil {
		p.hintStage = make(map[int]int)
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
		p := dto.toProgress()
		s.progress[studentID][code] = p
		if at := p.activityAt(); at > s.lastStamp {
			s.lastStamp = at
		}
	}
	s.loaded[studentID] = true
	s.mu.Unlock()
	return nil
}

func cloneDraftMap(src map[int]map[string]string) map[int]map[string]string {
	out := make(map[int]map[string]string, len(src))
	for idx, answers := range src {
		copied := make(map[string]string, len(answers))
		for k, v := range answers {
			copied[k] = v
		}
		out[idx] = copied
	}
	return out
}

func cloneBoolMap[K comparable](src map[K]bool) map[K]bool {
	out := make(map[K]bool, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func cloneInt64Map(src map[int]int64) map[int]int64 {
	out := make(map[int]int64, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func cloneIntMap(src map[int]int) map[int]int {
	out := make(map[int]int, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func mergeSeenFingerprints(current, snapshot []string) []string {
	return appendSeenFingerprints(current, snapshot)
}

func appendSeenFingerprints(existing, extra []string) []string {
	seen := make(map[string]bool, len(existing)+len(extra))
	out := make([]string, 0, len(existing)+len(extra))
	add := func(values []string) {
		for _, fp := range values {
			if fp == "" || seen[fp] {
				continue
			}
			seen[fp] = true
			out = append(out, fp)
		}
	}
	add(existing)
	add(extra)
	if len(out) > maxSeenQuestionFingerprints {
		out = out[len(out)-maxSeenQuestionFingerprints:]
	}
	return out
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
	if out.Assisted == nil {
		out.Assisted = make(map[int]bool)
	}
	if out.HintStage == nil {
		out.HintStage = make(map[int]int)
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

	curVersion := current.SetVersion
	if curVersion == 0 && len(current.SetQuestions) > 0 {
		curVersion = 1
	}
	snapVersion := snapshot.SetVersion
	if snapVersion == 0 && len(snapshot.SetQuestions) > 0 {
		snapVersion = 1
	}
	snapshotWins := false
	currentWinsStrict := false
	switch {
	case snapVersion > curVersion:
		snapshotWins = true
	case curVersion > snapVersion:
		currentWinsStrict = true
	case curVersion > 0 && curVersion == snapVersion &&
		current.SetID != "" && snapshot.SetID != "" && current.SetID != snapshot.SetID:
		if snapshot.SetID > current.SetID {
			snapshotWins = true
		} else {
			currentWinsStrict = true
		}
	}

	if snapshotWins {
		out.SetID = snapshot.SetID
		out.SetVersion = snapshot.SetVersion
		out.SetQuestions = append([]practiceQuestionDTO(nil), snapshot.SetQuestions...)
		out.Drafts = cloneDraftMap(snapshot.Drafts)
		out.DraftUpdatedAt = cloneInt64Map(snapshot.DraftUpdatedAt)
		out.Solved = cloneBoolMap(snapshot.Solved)
		out.LastWrong = cloneBoolMap(snapshot.LastWrong)
		out.Assisted = cloneBoolMap(snapshot.Assisted)
		out.HintStage = cloneIntMap(snapshot.HintStage)
	} else if !currentWinsStrict {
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
		for idx, assisted := range snapshot.Assisted {
			out.Assisted[idx] = out.Assisted[idx] || assisted
		}
		for idx, stage := range snapshot.HintStage {
			if stage > out.HintStage[idx] {
				out.HintStage[idx] = stage
			}
		}
	}
	out.SeenFingerprints = mergeSeenFingerprints(current.SeenFingerprints, snapshot.SeenFingerprints)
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
	if snapshot.LastActivityAt > out.LastActivityAt {
		out.LastActivityAt = snapshot.LastActivityAt
	}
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
	return s.persistStudentWith(ctx, studentID, nil, nil)
}

func (s *Service) persistStudentWith(ctx context.Context, studentID string, override *struct {
	code string
	dto  lessonProgressDTO
}, capture func(pgx.Tx, any) error) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	s.mu.Lock()
	st := academyState{Lessons: make(map[string]lessonProgressDTO)}
	for code, p := range s.progress[studentID] {
		st.Lessons[code] = p.toDTO()
	}
	if override != nil {
		if existing, ok := st.Lessons[override.code]; ok {
			st.Lessons[override.code] = mergeLessonProgress(existing, override.dto)
		} else {
			st.Lessons[override.code] = override.dto
		}
	}
	s.mu.Unlock()
	merge := func(current []byte) (any, error) { return mergeAcademyState(current, st) }
	if pg, ok := s.store.(*state.PGStore); ok && s.MistakeWriter != nil && capture != nil {
		return pg.SaveMergedWith(ctx, studentID, "academy", merge, capture)
	}
	if ms, ok := s.store.(state.MergeStore); ok {
		return ms.SaveMerged(ctx, studentID, "academy", merge)
	}
	return s.store.Save(ctx, studentID, "academy", st)
}

func (s *Service) refreshStudent(ctx context.Context, studentID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	var st academyState
	found, err := s.store.Load(ctx, studentID, "academy", &st)
	if err != nil || !found {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.progress[studentID] == nil {
		s.progress[studentID] = make(map[string]*lessonProgress)
	}
	for code, durable := range st.Lessons {
		if local, ok := s.progress[studentID][code]; ok {
			merged := mergeLessonProgress(local.toDTO(), durable).toProgress()
			s.progress[studentID][code] = merged
			if at := merged.activityAt(); at > s.lastStamp {
				s.lastStamp = at
			}
		} else {
			p := durable.toProgress()
			s.progress[studentID][code] = p
			if at := p.activityAt(); at > s.lastStamp {
				s.lastStamp = at
			}
		}
	}
	s.loaded[studentID] = true
	return nil
}

func (s *Service) getProgLocked(studentID string, l lessonDef) *lessonProgress {
	if s.progress[studentID] == nil {
		s.progress[studentID] = make(map[string]*lessonProgress)
	}
	p := s.progress[studentID][l.code]
	if p == nil {
		p = &lessonProgress{
			generatorVersion:   mathengine.CurrentTemplateVersion(l.templateCode),
			seedVersion:        currentLessonSeedVersion,
			drafts:             make(map[int]map[string]string),
			draftUpdatedAt:     make(map[int]int64),
			solved:             make(map[int]bool),
			lastWrong:          make(map[int]bool),
			assisted:           make(map[int]bool),
			hintStage:          make(map[int]int),
			selfChecked:        make(map[string]bool),
			selfCheckUpdatedAt: make(map[string]int64),
		}
		s.progress[studentID][l.code] = p
	}
	return p
}

func (s *Service) nextActivityStampLocked() int64 {
	now := time.Now().UnixNano()
	if now <= s.lastStamp {
		now = s.lastStamp + 1
	}
	s.lastStamp = now
	return now
}

func (p *lessonProgress) activityAt() int64 {
	at := p.lastActivityAt
	for _, stamp := range p.draftUpdatedAt {
		if stamp > at {
			at = stamp
		}
	}
	for _, stamp := range p.selfCheckUpdatedAt {
		if stamp > at {
			at = stamp
		}
	}
	return at
}

func (p *lessonProgress) hasMeaningfulProgress() bool {
	return p.lastActivityAt > 0 ||
		len(p.drafts) > 0 ||
		len(p.draftUpdatedAt) > 0 ||
		len(p.solved) > 0 ||
		len(p.lastWrong) > 0 ||
		len(p.assisted) > 0 ||
		len(p.hintStage) > 0 ||
		len(p.selfChecked) > 0 ||
		len(p.selfCheckUpdatedAt) > 0 ||
		p.scrollEarned
}

func nextStepFor(l lessonDef, p *lessonProgress) (string, int) {
	for idx := 1; idx <= 4; idx++ {
		if !p.solved[idx] {
			return AcademyNextStepDoLearn, idx
		}
	}
	for _, item := range l.selfCheck {
		if !p.selfChecked[item.key] {
			return AcademyNextStepSelfCheck, 0
		}
	}
	return AcademyNextStepComplete, 0
}

func (s *Service) lessonSummaryLocked(studentID string, l lessonDef, locale string) LessonSummary {
	p := s.getProgLocked(studentID, l)
	step, questionIndex := nextStepFor(l, p)
	started := p.hasMeaningfulProgress()
	summary := LessonSummary{
		Code:          l.code,
		Title:         l.title.For(locale),
		AgeBand:       l.ageBand,
		CompletionPct: completionPctFor(l, p),
		ScrollEarned:  p.scrollEarned,
		SkillCode:     l.skillCode,
		Started:       started,
	}
	if started {
		summary.Completed = step == AcademyNextStepComplete
		summary.NextStep = step
		if step == AcademyNextStepDoLearn {
			summary.NextQuestionIndex = questionIndex
		}
	}
	return summary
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
	return s.ListTopicsForCurriculum(ctx, studentID, grade, "", locale)
}

// ListTopicsForCurriculum returns Space Academy topics ordered either by the
// default grade catalog (curriculum empty or "ALL") or by the selected
// curriculum track's topic order. Filtered views drop empty topic groups,
// count visible Star Scrolls only, and reuse the same lesson progress records
// across tracks without duplicating lessons or rewards.
func (s *Service) ListTopicsForCurriculum(ctx context.Context, studentID string, grade int, curriculum, locale string) ([]TopicSummary, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.listTopicsForCurriculumLocked(studentID, grade, curriculum, locale), nil
}

// ListHub returns the Academy topic hub, the latest unfinished lesson resume
// metadata, and skill progress aggregated from the same in-memory snapshot so
// the hub and dashboard never need a request per card.
func (s *Service) ListHub(ctx context.Context, studentID string, grade int, curriculum, locale string) (AcademyHub, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return AcademyHub{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	topics := s.listTopicsForCurriculumLocked(studentID, grade, curriculum, locale)
	progress, skillProgress := summarizeTopicsProgress(topics, locale)
	return AcademyHub{
		Topics:        topics,
		Resume:        s.resumeLocked(studentID, locale),
		Progress:      progress,
		SkillProgress: skillProgress,
	}, nil
}

func (s *Service) listTopicsForCurriculumLocked(studentID string, grade int, curriculum, locale string) []TopicSummary {
	track := strings.TrimSpace(curriculum)
	if track == "" || track == "ALL" {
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
				summary := s.lessonSummaryLocked(studentID, l, locale)
				if summary.ScrollEarned {
					earned++
				}
				lessons = append(lessons, summary)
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
		return out
	}

	type groupedLessons struct {
		topic   curriculumTopicDef
		lessons []LessonSummary
		earned  int
		ageBand string
	}
	groups := make(map[string]*groupedLessons)
	for _, l := range s.lessons {
		if grade > 0 && l.grade != grade {
			continue
		}
		meta, ok := s.skillCurriculum[l.skillCode]
		if !ok || !meta.hasCurriculum(track) {
			continue
		}
		topicMeta, ok := s.curriculumTopicByCode[meta.topicCode]
		if !ok {
			continue
		}
		grp, exists := groups[topicMeta.code]
		if !exists {
			grp = &groupedLessons{
				topic:   topicMeta,
				lessons: make([]LessonSummary, 0),
				ageBand: l.ageBand,
			}
			groups[topicMeta.code] = grp
		}
		summary := s.lessonSummaryLocked(studentID, l, locale)
		if summary.ScrollEarned {
			grp.earned++
		}
		grp.lessons = append(grp.lessons, summary)
	}

	ordered := make([]*groupedLessons, 0, len(groups))
	for _, grp := range groups {
		if len(grp.lessons) == 0 {
			continue
		}
		ordered = append(ordered, grp)
	}
	sort.Slice(ordered, func(i, j int) bool {
		if ordered[i].topic.grade != ordered[j].topic.grade {
			return ordered[i].topic.grade < ordered[j].topic.grade
		}
		if ordered[i].topic.order != ordered[j].topic.order {
			return ordered[i].topic.order < ordered[j].topic.order
		}
		return ordered[i].topic.code < ordered[j].topic.code
	})

	out := make([]TopicSummary, 0, len(ordered))
	for _, grp := range ordered {
		out = append(out, TopicSummary{
			Code:          grp.topic.code,
			Grade:         grp.topic.grade,
			Title:         grp.topic.title.For(locale),
			AgeBand:       grp.ageBand,
			ScrollsEarned: grp.earned,
			TotalScrolls:  len(grp.lessons),
			Lessons:       grp.lessons,
		})
	}
	return out
}

func (s *Service) resumeLocked(studentID, locale string) *AcademyResume {
	var best *AcademyResume
	var bestAt int64
	for _, l := range s.lessons {
		p := s.progress[studentID][l.code]
		if p == nil || !p.hasMeaningfulProgress() {
			continue
		}
		step, questionIndex := nextStepFor(l, p)
		if step == AcademyNextStepComplete {
			continue
		}
		at := p.activityAt()
		if best == nil || at > bestAt || (at == bestAt && l.code < best.LessonCode) {
			resume := &AcademyResume{
				LessonCode:        l.code,
				TopicCode:         l.topicCode,
				Title:             l.title.For(locale),
				Grade:             l.grade,
				AgeBand:           l.ageBand,
				SkillCode:         l.skillCode,
				NextStep:          step,
				NextQuestionIndex: questionIndex,
				CompletionPct:     completionPctFor(l, p),
				ScrollEarned:      p.scrollEarned,
			}
			if at > 0 {
				resume.UpdatedAt = time.Unix(0, at).UTC().Format(time.RFC3339Nano)
			}
			best = resume
			bestAt = at
		}
	}
	return best
}

type skillProgressAggregate struct {
	skillCode        string
	fallbackTitle    string
	grade            int
	lessonsTotal     int
	lessonsStarted   int
	lessonsCompleted int
	scrollsEarned    int
	scrollsTotal     int
	completionSum    int
	hasEvidence      bool
}

func summarizeTopicsProgress(topics []TopicSummary, locale string) (AcademyProgressSummary, []AcademySkillProgress) {
	progress := AcademyProgressSummary{}
	skillOrder := make([]string, 0)
	aggregates := make(map[string]*skillProgressAggregate)
	totalCompletion := 0
	for _, topic := range topics {
		for _, lesson := range topic.Lessons {
			progress.LessonsTotal++
			progress.ScrollsTotal++
			totalCompletion += lesson.CompletionPct
			if lesson.Started {
				progress.LessonsStarted++
				progress.HasEvidence = true
			}
			if lesson.Completed {
				progress.LessonsCompleted++
			}
			if lesson.ScrollEarned {
				progress.ScrollsEarned++
			}

			agg, ok := aggregates[lesson.SkillCode]
			if !ok {
				agg = &skillProgressAggregate{
					skillCode:     lesson.SkillCode,
					fallbackTitle: lesson.Title,
					grade:         topic.Grade,
				}
				aggregates[lesson.SkillCode] = agg
				skillOrder = append(skillOrder, lesson.SkillCode)
			}
			agg.lessonsTotal++
			agg.scrollsTotal++
			agg.completionSum += lesson.CompletionPct
			if lesson.Started {
				agg.lessonsStarted++
				agg.hasEvidence = true
			}
			if lesson.Completed {
				agg.lessonsCompleted++
			}
			if lesson.ScrollEarned {
				agg.scrollsEarned++
			}
		}
	}

	if progress.HasEvidence && progress.LessonsTotal > 0 {
		pct := totalCompletion / progress.LessonsTotal
		progress.CompletionPct = &pct
	}

	skillProgress := make([]AcademySkillProgress, 0, len(skillOrder))
	for _, skillCode := range skillOrder {
		agg := aggregates[skillCode]
		var completionPct *int
		if agg.hasEvidence && agg.lessonsTotal > 0 {
			pct := agg.completionSum / agg.lessonsTotal
			completionPct = &pct
		}
		skillProgress = append(skillProgress, AcademySkillProgress{
			SkillCode:        agg.skillCode,
			SkillName:        skillNameFor(agg.skillCode, locale, agg.fallbackTitle),
			Grade:            agg.grade,
			LessonsTotal:     agg.lessonsTotal,
			LessonsStarted:   agg.lessonsStarted,
			LessonsCompleted: agg.lessonsCompleted,
			ScrollsEarned:    agg.scrollsEarned,
			ScrollsTotal:     agg.scrollsTotal,
			CompletionPct:    completionPct,
			HasEvidence:      agg.hasEvidence,
		})
	}
	return progress, skillProgress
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

func normalizeFingerprintText(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}

func questionFingerprint(q mathengine.RenderedQuestion) string {
	options := make([]string, 0, len(q.Options))
	for _, opt := range q.Options {
		options = append(options, normalizeFingerprintText(opt.Label))
	}
	sort.Strings(options)
	diagram := ""
	if q.Diagram != nil {
		if raw, err := json.Marshal(q.Diagram); err == nil {
			diagram = string(raw)
		} else {
			diagram = fmt.Sprintf("%+v", q.Diagram)
		}
	}
	stem := normalizeFingerprintText(q.Stem)
	raw, err := json.Marshal(struct {
		Stem    string   `json:"stem"`
		Options []string `json:"options"`
		Diagram string   `json:"diagram"`
	}{Stem: stem, Options: options, Diagram: diagram})
	if err != nil {
		return fmt.Sprintf("%s|%v|%s", stem, options, diagram)
	}
	return string(raw)
}

const maxLessonSeedDedupAttempts = 200

// lessonQuestionSeeds returns the 4 Do & Learn seeds for a lesson.
// Legacy progress (seedVersion < currentLessonSeedVersion) keeps the original
// fixed formula; new progress keeps each non-colliding seed and advances any
// colliding slot deterministically until all 4 canonical-EN fingerprints differ.
func lessonQuestionSeeds(lessonCode, templateCode string, generatorVersion, seedVersion int) [4]int64 {
	var seeds [4]int64
	if seedVersion < currentLessonSeedVersion {
		for i := 0; i < 4; i++ {
			seeds[i] = seedForLessonQuestion(lessonCode, i+1)
		}
		return seeds
	}
	seenFP := make(map[string]bool, 4)
	usedSeed := make(map[int64]bool, 4)
	for i := 0; i < 4; i++ {
		base := seedForLessonQuestion(lessonCode, i+1)
		chosen := base
		for attempt := 0; attempt < maxLessonSeedDedupAttempts; attempt++ {
			cand := base + int64(attempt)
			if usedSeed[cand] {
				continue
			}
			prob, ok := mathengine.GenerateByCodeVersion(templateCode, generatorVersion, cand, "en")
			if !ok {
				chosen = cand
				break
			}
			fp := questionFingerprint(prob.Question)
			if !seenFP[fp] {
				chosen = cand
				seenFP[fp] = true
				break
			}
		}
		usedSeed[chosen] = true
		seeds[i] = chosen
	}
	return seeds
}

func lessonSetID(lessonCode string, version int) string {
	return fmt.Sprintf("%s:v%d", lessonCode, version)
}

// effectiveTemplatePool returns the validated ordered template pool for a
// lesson. Entries must exist in mathengine and match the lesson grade and skill;
// lessons without a pool keep the legacy templateCode fallback.
func effectiveTemplatePool(l lessonDef) []string {
	if len(l.templatePool) == 0 {
		return []string{l.templateCode}
	}
	out := make([]string, 0, len(l.templatePool))
	seen := make(map[string]bool, len(l.templatePool))
	for _, code := range l.templatePool {
		if code == "" || seen[code] {
			continue
		}
		tm, ok := templateMetaFor(code)
		if !ok || tm.Grade != l.grade || tm.SkillCode != l.skillCode {
			continue
		}
		seen[code] = true
		out = append(out, code)
	}
	if len(out) == 0 {
		return []string{l.templateCode}
	}
	return out
}

// activeSetLocked resolves the practice set currently shown to a student.
// Persisted new sets are used verbatim; pre-change progress keeps the original
// deterministic set derived from lessonQuestionSeeds.
func activeSetLocked(l lessonDef, p *lessonProgress) practiceSet {
	if len(p.setQuestions) == 4 {
		version := p.setVersion
		if version < 1 {
			version = 1
		}
		id := p.setID
		if id == "" {
			id = lessonSetID(l.code, version)
		}
		var questions [4]practiceQuestion
		copy(questions[:], p.setQuestions[:4])
		return practiceSet{id: id, version: version, questions: questions}
	}
	seeds := lessonQuestionSeeds(l.code, l.templateCode, p.generatorVersion, p.seedVersion)
	var questions [4]practiceQuestion
	for i := 0; i < 4; i++ {
		questions[i] = practiceQuestion{
			templateCode:     l.templateCode,
			seed:             seeds[i],
			generatorVersion: p.generatorVersion,
		}
	}
	return practiceSet{id: lessonSetID(l.code, 1), version: 1, questions: questions}
}

func storeActiveSetLocked(p *lessonProgress, set practiceSet) {
	p.setID = set.id
	p.setVersion = set.version
	p.setQuestions = make([]practiceQuestion, len(set.questions))
	copy(p.setQuestions, set.questions[:])
}

func fingerprintForChoice(choice practiceQuestion) (string, bool) {
	prob, ok := choice.curated.Problem(choice.templateCode, choice.generatorVersion, choice.seed, "en")
	if !ok {
		return "", false
	}
	return questionFingerprint(prob.Question), true
}

func allLessonQuestionsSolved(p *lessonProgress) bool {
	for idx := 1; idx <= 4; idx++ {
		if !p.solved[idx] {
			return false
		}
	}
	return true
}

func freshSeedBase(lessonCode, templateCode string, version, slot int) int64 {
	var h int64 = 104729
	for _, ch := range lessonCode + "|" + templateCode {
		h = (h*31 + int64(ch)) % 1_000_000_007
	}
	h = (h*31 + int64(version)*1009 + int64(slot)*17) % 1_000_000_007
	if h < 0 {
		h = -h
	}
	return h + int64(version)*100_003 + int64(slot)*101
}

// selectFreshSetQuestions builds four server-owned template/seed choices for a
// new practice set. It prefers unseen rendered questions, avoids internal
// duplicates, and relaxes those preferences in bounded passes for tiny pools.
func selectFreshSetQuestions(l lessonDef, version int, seen map[string]bool) [4]practiceQuestion {
	pool := effectiveTemplatePool(l)
	var result [4]practiceQuestion
	used := make(map[string]bool, 4)
	for slot := 0; slot < 4; slot++ {
		chosen := false
		for pass := 0; pass < 3 && !chosen; pass++ {
			requireUnseen := pass == 0
			allowDuplicate := pass == 2
			for attempt := 0; attempt < maxFreshSetSelectionAttempts && !chosen; attempt++ {
				templateCode := pool[(slot+attempt)%len(pool)]
				genVersion := mathengine.CurrentTemplateVersion(templateCode)
				seed := freshSeedBase(l.code, templateCode, version, slot) + int64(attempt)
				prob, ok := mathengine.GenerateByCodeVersion(templateCode, genVersion, seed, "en")
				if !ok {
					continue
				}
				fp := questionFingerprint(prob.Question)
				if !allowDuplicate && used[fp] {
					continue
				}
				if requireUnseen && seen[fp] {
					continue
				}
				if !allowDuplicate {
					used[fp] = true
				}
				result[slot] = practiceQuestion{
					templateCode:     templateCode,
					seed:             seed,
					generatorVersion: genVersion,
				}
				chosen = true
			}
		}
		if !chosen {
			templateCode := pool[slot%len(pool)]
			result[slot] = practiceQuestion{
				templateCode:     templateCode,
				seed:             freshSeedBase(l.code, templateCode, version, slot),
				generatorVersion: mathengine.CurrentTemplateVersion(templateCode),
			}
		}
	}
	return result
}

func mixCurated(items []practicebank.Item, questions *[4]practiceQuestion, seen map[string]bool) {
	for j := range questions {
		choice := &questions[j]
		used := map[string]bool{}
		for {
			item := practicebank.Pick(items, choice.templateCode, choice.seed, used)
			if item == nil {
				break
			}
			choice.curated = item
			fp, ok := fingerprintForChoice(*choice)
			if ok && !seen[fp] {
				return
			}
			choice.curated = nil
			used[item.Code] = true
		}
	}
}

func (s *Service) GetLesson(ctx context.Context, studentID, lessonCode, locale string) (LessonDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	l, ok := s.findLesson(lessonCode)
	if !ok {
		return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
	}
	s.mu.Lock()
	p := s.getProgLocked(studentID, l)
	if p.setUnsaved {
		detail := s.buildLessonDetailLocked(l, p, locale)
		s.mu.Unlock()
		if err := s.persistStudent(ctx, studentID); err != nil {
			return LessonDetail{}, err
		}
		s.mu.Lock()
		p.setUnsaved = false
		s.mu.Unlock()
		return detail, nil
	}
	if s.bank == nil || len(p.setQuestions) > 0 || p.hasMeaningfulProgress() {
		defer s.mu.Unlock()
		return s.buildLessonDetailLocked(l, p, locale), nil
	}
	s.mu.Unlock()
	items, err := practicebank.Load(ctx, s.bank, l.grade, []string{l.skillCode})
	if err != nil {
		return LessonDetail{}, err
	}
	s.mu.Lock()
	p = s.getProgLocked(studentID, l)
	created := len(p.setQuestions) == 0 && !p.hasMeaningfulProgress()
	if created {
		set := activeSetLocked(l, p)
		mixCurated(items, &set.questions, nil)
		storeActiveSetLocked(p, set)
		p.setUnsaved = true
	}
	needPersist := created || p.setUnsaved
	detail := s.buildLessonDetailLocked(l, p, locale)
	s.mu.Unlock()
	if needPersist {
		if err := s.persistStudent(ctx, studentID); err != nil {
			return LessonDetail{}, err
		}
		s.mu.Lock()
		p.setUnsaved = false
		s.mu.Unlock()
	}
	return detail, nil
}

func (s *Service) SaveDraft(ctx context.Context, studentID, lessonCode, locale string, questionIndex int, answers map[string]string) (LessonDetail, error) {
	return s.SaveDraftWithSetID(ctx, studentID, lessonCode, locale, "", questionIndex, answers)
}

func (s *Service) SaveDraftWithSetID(ctx context.Context, studentID, lessonCode, locale, setID string, questionIndex int, answers map[string]string) (LessonDetail, error) {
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
		p := s.getProgLocked(studentID, l)
		active := activeSetLocked(l, p)
		if setID != "" && setID != active.id {
			return LessonDetail{}, fmt.Errorf("%w: supplied %q, active %q", ErrStaleSubmission, setID, active.id)
		}
		storeActiveSetLocked(p, active)
		copied := make(map[string]string, len(answers))
		for k, v := range answers {
			copied[k] = v
		}
		stamp := s.nextActivityStampLocked()
		p.drafts[questionIndex] = copied
		p.draftUpdatedAt[questionIndex] = stamp
		p.lastActivityAt = stamp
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
	return s.CheckAnswerWithSetID(ctx, studentID, lessonCode, locale, "", questionIndex, answers)
}

func (s *Service) CheckAnswerWithSetID(ctx context.Context, studentID, lessonCode, locale, setID string, questionIndex int, answers map[string]string) (mathengine.GradeResult, LessonDetail, error) {
	if err := reqguard.ValidateAnswers(answers); err != nil {
		return mathengine.GradeResult{}, LessonDetail{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return mathengine.GradeResult{}, LessonDetail{}, err
	}
	if _, ok := s.findLesson(lessonCode); !ok {
		return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
	}
	if questionIndex < 1 || questionIndex > 4 {
		return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: questionIndex must be 1..4", ErrInvalidInput)
	}
	// Refresh durable state after basic input validation so an already-loaded
	// instance sees a newer set advanced on another instance before grading.
	if err := s.refreshStudent(ctx, studentID); err != nil {
		return mathengine.GradeResult{}, LessonDetail{}, err
	}

	s.mu.Lock()
	var attempt practiceQuestion
	var attemptSet string
	var shouldAward bool
	var candidateDTO lessonProgressDTO
	res, detail, err := func() (mathengine.GradeResult, LessonDetail, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		p := s.getProgLocked(studentID, l)
		// Clone before mutating so a failed persistence or mistake capture
		// cannot leave rolled-back state in memory.
		candidate := p.toDTO().toProgress()
		active := activeSetLocked(l, candidate)
		if setID != "" && setID != active.id {
			return mathengine.GradeResult{}, LessonDetail{}, fmt.Errorf("%w: supplied %q, active %q", ErrStaleSubmission, setID, active.id)
		}
		storeActiveSetLocked(candidate, active)
		choice := active.questions[questionIndex-1]
		prob, _ := choice.curated.Problem(choice.templateCode, choice.generatorVersion, choice.seed, locale)
		if err := mathengine.ValidateSubmission(prob, answers); err != nil {
			return mathengine.GradeResult{}, LessonDetail{}, err
		}
		copied := make(map[string]string, len(answers))
		for k, v := range answers {
			copied[k] = v
		}
		stamp := s.nextActivityStampLocked()
		candidate.drafts[questionIndex] = copied
		candidate.draftUpdatedAt[questionIndex] = stamp
		candidate.lastActivityAt = stamp

		gradeRes := mathengine.Grade(prob, answers)
		attempt, attemptSet = choice, active.id

		if gradeRes.IsCorrect {
			candidate.solved[questionIndex] = true
			candidate.lastWrong[questionIndex] = false
		} else {
			candidate.lastWrong[questionIndex] = true
		}

		// Award 1 Star Scroll once all 4 guided Do & Learn questions are solved.
		if allLessonQuestionsSolved(candidate) && !candidate.scrollEarned {
			if s.ledger == nil {
				candidate.scrollEarned = true
			} else {
				shouldAward = true
			}
		}
		candidateDTO = candidate.toDTO()
		return gradeRes, s.buildLessonDetailLocked(l, candidate, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return res, detail, err
	}

	override := &struct {
		code string
		dto  lessonProgressDTO
	}{code: lessonCode, dto: candidateDTO}
	var capture func(pgx.Tx, any) error
	if !res.IsCorrect && s.MistakeWriter != nil && isUUID(studentID) {
		capture = func(tx pgx.Tx, value any) error {
			if st, ok := value.(academyState); ok {
				if lesson, found := st.Lessons[lessonCode]; found && attemptSet != "" && lesson.SetID != "" && lesson.SetID != attemptSet {
					return nil
				}
			}
			return mistakes.CaptureCurated(ctx, tx, studentID, "academy", lessonCode+":"+attemptSet, questionIndex, attempt.templateCode, attempt.generatorVersion, attempt.seed, attempt.curated)
		}
	}
	applyCandidate := func(dto lessonProgressDTO) LessonDetail {
		s.mu.Lock()
		defer s.mu.Unlock()
		l, _ := s.findLesson(lessonCode)
		if s.progress[studentID] == nil {
			s.progress[studentID] = make(map[string]*lessonProgress)
		}
		if existing, ok := s.progress[studentID][lessonCode]; ok {
			merged := mergeLessonProgress(existing.toDTO(), dto).toProgress()
			s.progress[studentID][lessonCode] = merged
			return s.buildLessonDetailLocked(l, merged, locale)
		}
		p := dto.toProgress()
		s.progress[studentID][lessonCode] = p
		return s.buildLessonDetailLocked(l, p, locale)
	}

	_, transactional := s.store.(*state.PGStore)
	nonTxCapture := !res.IsCorrect && s.MistakeWriter != nil && !transactional && isUUID(studentID)
	var awardErr error
	if shouldAward {
		// Make the four solved answers durable before crediting: a crash after the credit must
		// never lose the progress that earned it. The scroll-retry path then only re-attempts the
		// (idempotent) credit.
		if err := s.persistStudentWith(ctx, studentID, override, capture); err != nil {
			if capture == nil {
				detail = applyCandidate(candidateDTO)
			}
			return res, detail, err
		}
		if nonTxCapture {
			if err := mistakes.CaptureCurated(ctx, s.MistakeWriter, studentID, "academy", lessonCode+":"+attemptSet, questionIndex, attempt.templateCode, attempt.generatorVersion, attempt.seed, attempt.curated); err != nil {
				return res, detail, err
			}
		}
		detail = applyCandidate(candidateDTO)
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
			if l, ok := s.findLesson(lessonCode); ok {
				p := s.getProgLocked(studentID, l)
				p.scrollEarned = true
				detail = s.buildLessonDetailLocked(l, p, locale)
			}
			s.mu.Unlock()
			if err := s.persistStudent(ctx, studentID); err != nil {
				return res, detail, err
			}
		}
	} else {
		if err := s.persistStudentWith(ctx, studentID, override, capture); err != nil {
			if capture == nil {
				detail = applyCandidate(candidateDTO)
			}
			return res, detail, err
		}
		if nonTxCapture {
			if err := mistakes.CaptureCurated(ctx, s.MistakeWriter, studentID, "academy", lessonCode+":"+attemptSet, questionIndex, attempt.templateCode, attempt.generatorVersion, attempt.seed, attempt.curated); err != nil {
				return res, detail, err
			}
		}
		detail = applyCandidate(candidateDTO)
	}
	if awardErr != nil {
		return res, detail, awardErr
	}
	return res, detail, nil
}

// RevealHint advances one staged hint for a Do & Learn question, records
// server-side assistance, and never reveals more than one stage per accepted
// activation. Replayed or out-of-order calls return the current state so rapid
// double clicks cannot skip a stage or award lesson progress.
func (s *Service) RevealHint(ctx context.Context, studentID, lessonCode, locale, setID string, questionIndex, expectedStage int) (HintRevealResult, error) {
	if questionIndex < 1 || questionIndex > 4 {
		return HintRevealResult{}, fmt.Errorf("%w: questionIndex must be 1..4", ErrInvalidInput)
	}
	if expectedStage < 0 || expectedStage > 3 {
		return HintRevealResult{}, fmt.Errorf("%w: expectedStage must be 0..3", ErrInvalidInput)
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return HintRevealResult{}, err
	}
	s.mu.Lock()
	mutated := false
	var (
		progress        *lessonProgress
		prevStage       int
		prevAssisted    bool
		prevUpdatedAt   int64
		stageExisted    bool
		assistedExisted bool
		nextStage       int
	)
	result, err := func() (HintRevealResult, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return HintRevealResult{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		p := s.getProgLocked(studentID, l)
		active := activeSetLocked(l, p)
		if setID != "" && setID != active.id {
			return HintRevealResult{}, fmt.Errorf("%w: supplied %q, active %q", ErrStaleSubmission, setID, active.id)
		}
		choice := active.questions[questionIndex-1]
		prob, _ := choice.curated.Problem(choice.templateCode, choice.generatorVersion, choice.seed, locale)
		stages := prob.Question.StagedHints
		if len(stages) == 0 {
			return HintRevealResult{}, fmt.Errorf("%w: staged hints are unavailable for this question", ErrInvalidInput)
		}
		current := p.hintStage[questionIndex]
		if current > len(stages) {
			current = len(stages)
		}
		out := HintRevealResult{
			QuestionIndex: questionIndex,
			HintStage:     current,
			TotalStages:   len(stages),
			Assisted:      p.assisted[questionIndex],
		}
		if p.solved[questionIndex] {
			// Once solved, hints are read-only: never mutate assistance or stage
			// and never persist a dirty progress change.
			if current > 0 {
				out.Hint = stages[current-1]
			}
			return out, nil
		}
		storeActiveSetLocked(p, active)
		if expectedStage != current || current >= len(stages) {
			if current > 0 {
				out.Hint = stages[current-1]
			}
			return out, nil
		}
		prevStage, stageExisted = p.hintStage[questionIndex]
		prevAssisted, assistedExisted = p.assisted[questionIndex]
		prevUpdatedAt = p.lastActivityAt
		progress = p
		nextStage = current + 1
		p.hintStage[questionIndex] = nextStage
		p.assisted[questionIndex] = true
		p.lastActivityAt = s.nextActivityStampLocked()
		out.HintStage = nextStage
		out.Assisted = true
		out.Hint = stages[nextStage-1]
		mutated = true
		return out, nil
	}()
	s.mu.Unlock()
	if err != nil {
		return HintRevealResult{}, err
	}
	if mutated {
		if err := s.persistStudent(ctx, studentID); err != nil {
			s.mu.Lock()
			if progress != nil && progress.hintStage[questionIndex] == nextStage && progress.assisted[questionIndex] {
				if stageExisted {
					progress.hintStage[questionIndex] = prevStage
				} else {
					delete(progress.hintStage, questionIndex)
				}
				if assistedExisted {
					progress.assisted[questionIndex] = prevAssisted
				} else {
					delete(progress.assisted, questionIndex)
				}
				progress.lastActivityAt = prevUpdatedAt
			}
			s.mu.Unlock()
			return HintRevealResult{}, err
		}
	}
	return result, nil
}

// FreshSet starts a new server-generated practice set after the current lesson
// set is completed and its Star Scroll is settled. Passing the set ID being
// replaced makes duplicate/simultaneous requests idempotent.
func (s *Service) FreshSet(ctx context.Context, studentID, lessonCode, locale, fromSetID string) (LessonDetail, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return LessonDetail{}, err
	}
	var items []practicebank.Item
	if l, ok := s.findLesson(lessonCode); ok && s.bank != nil {
		loaded, err := practicebank.Load(ctx, s.bank, l.grade, []string{l.skillCode})
		if err != nil {
			return LessonDetail{}, err
		}
		items = loaded
	}
	s.mu.Lock()
	mutated := false
	detail, err := func() (LessonDetail, error) {
		l, ok := s.findLesson(lessonCode)
		if !ok {
			return LessonDetail{}, fmt.Errorf("%w: %q", ErrLessonNotFound, lessonCode)
		}
		p := s.getProgLocked(studentID, l)
		active := activeSetLocked(l, p)
		if fromSetID != "" && fromSetID != active.id {
			// Another fresh-set request already advanced this lesson. Return the
			// active set instead of rolling again.
			return s.buildLessonDetailLocked(l, p, locale), nil
		}
		if !allLessonQuestionsSolved(p) || !p.scrollEarned {
			return LessonDetail{}, fmt.Errorf("%w: complete the lesson and earn its Star Scroll before starting a fresh set", ErrInvalidInput)
		}
		seen := make(map[string]bool, len(p.seenFingerprints)+8)
		for _, fp := range p.seenFingerprints {
			seen[fp] = true
		}
		toRecord := make([]string, 0, 8)
		for _, choice := range active.questions {
			if fp, ok := fingerprintForChoice(choice); ok {
				seen[fp] = true
				toRecord = append(toRecord, fp)
			}
		}
		newVersion := active.version + 1
		newQuestions := selectFreshSetQuestions(l, newVersion, seen)
		mixCurated(items, &newQuestions, seen)
		for _, choice := range newQuestions {
			if fp, ok := fingerprintForChoice(choice); ok {
				toRecord = append(toRecord, fp)
			}
		}
		newSet := practiceSet{
			id:        lessonSetID(l.code, newVersion),
			version:   newVersion,
			questions: newQuestions,
		}
		p.drafts = make(map[int]map[string]string)
		p.draftUpdatedAt = make(map[int]int64)
		p.solved = make(map[int]bool)
		p.lastWrong = make(map[int]bool)
		p.assisted = make(map[int]bool)
		p.hintStage = make(map[int]int)
		storeActiveSetLocked(p, newSet)
		p.seenFingerprints = appendSeenFingerprints(p.seenFingerprints, toRecord)
		stamp := s.nextActivityStampLocked()
		p.lastActivityAt = stamp
		mutated = true
		return s.buildLessonDetailLocked(l, p, locale), nil
	}()
	s.mu.Unlock()
	if err != nil {
		return LessonDetail{}, err
	}
	if mutated {
		if err := s.persistStudent(ctx, studentID); err != nil {
			return LessonDetail{}, err
		}
	}
	return detail, nil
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
	p := s.getProgLocked(studentID, l)
	if !allLessonQuestionsSolved(p) {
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
		progress := s.getProgLocked(studentID, l)
		progress.scrollEarned = true
		progress.lastActivityAt = s.nextActivityStampLocked()
		detail = s.buildLessonDetailLocked(l, progress, locale)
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
			p = s.getProgLocked(studentID, l)
			p.scrollEarned = true
			p.lastActivityAt = s.nextActivityStampLocked()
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
		p := s.getProgLocked(studentID, l)
		stamp := s.nextActivityStampLocked()
		p.selfChecked[itemKey] = checked
		p.selfCheckUpdatedAt[itemKey] = stamp
		p.lastActivityAt = stamp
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
	set := activeSetLocked(l, p)
	for i := 0; i < 4; i++ {
		idx := i + 1
		choice := set.questions[i]
		prob, _ := choice.curated.Problem(choice.templateCode, choice.generatorVersion, choice.seed, locale)
		item := DoLearnQuestion{
			Index:       idx,
			Question:    prob.Question,
			DraftAnswer: p.drafts[idx],
			Solved:      p.solved[idx],
			LastWrong:   p.lastWrong[idx],
			Assisted:    p.assisted[idx],
			HintStage:   p.hintStage[idx],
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
		SetID:              set.id,
		SetVersion:         set.version,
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

//go:generate go run ./gen -manifest ../../../../../content/academy/g1-g6-lessons.json -curricula ../../../../../content/curricula/g1-g6-curricula.json -out catalog_gen.go

func buildCatalog() ([]topicDef, []lessonDef) {
	topics, lessons := buildCatalogData()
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
	case errors.Is(err, ErrInvalidInput), errors.Is(err, reqguard.ErrInvalidAnswers), errors.Is(err, mathengine.ErrBlankAnswer):
		return huma.Error400BadRequest(err.Error())
	case errors.Is(err, ErrStaleSubmission):
		return huma.Error409Conflict(err.Error())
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
		Grade      int    `query:"grade" default:"1"`
		Curriculum string `query:"curriculum,omitempty"`
	}) (*struct{ Body AcademyHub }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, false)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		hub, err := h.svc.ListHub(ctx, id, in.Grade, in.Curriculum, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body AcademyHub }{Body: hub}, nil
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
			SetID         string            `json:"setId,omitempty"`
		}
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.SaveDraftWithSetID(ctx, id, in.Body.LessonCode, locale, in.Body.SetID, in.Body.QuestionIndex, in.Body.Answers)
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
			SetID         string            `json:"setId,omitempty"`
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
		res, detail, err := h.svc.CheckAnswerWithSetID(ctx, id, in.Body.LessonCode, locale, in.Body.SetID, in.Body.QuestionIndex, in.Body.Answers)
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
		OperationID: "academy-do-learn-hint",
		Method:      http.MethodPost,
		Path:        "/api/v1/academy/do-learn/hint",
		Summary:     "Reveal the next staged Do & Learn hint and record assistance",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode    string `json:"lessonCode"`
			QuestionIndex int    `json:"questionIndex" minimum:"1" maximum:"4"`
			SetID         string `json:"setId,omitempty"`
			ExpectedStage int    `json:"expectedStage" minimum:"0" maximum:"3"`
		}
	}) (*struct{ Body HintRevealResult }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		res, err := h.svc.RevealHint(ctx, id, in.Body.LessonCode, locale, in.Body.SetID, in.Body.QuestionIndex, in.Body.ExpectedStage)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body HintRevealResult }{Body: res}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "academy-do-learn-fresh-set",
		Method:      http.MethodPost,
		Path:        "/api/v1/academy/do-learn/fresh-set",
		Summary:     "Start a fresh server-generated Do & Learn practice set for a completed lesson",
		Tags:        []string{"SpaceAcademy"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Body struct {
			LessonCode string `json:"lessonCode"`
			SetID      string `json:"setId,omitempty"`
		}
	}) (*struct{ Body LessonDetail }, error) {
		id, locale, err := h.resolveStudent(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		detail, err := h.svc.FreshSet(ctx, id, in.Body.LessonCode, locale, in.Body.SetID)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body LessonDetail }{Body: detail}, nil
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
