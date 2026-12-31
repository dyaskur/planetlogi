package astroquiz

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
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
)

const WeeklySupplyPodRewardAC = 5

// SourceAstroQuiz identifies AstroQuiz submissions when recording skill attempts and weekly goal progress.
const SourceAstroQuiz = "ASTRO_QUIZ"

// AttemptRecorder records graded answers into student skill proficiency & weekly goal progress.
type AttemptRecorder interface {
	RecordSkillAttemptWithMeta(ctx context.Context, studentID, attemptID, skillCode, source, tz string, isCorrect bool) error
}

// maxElapsedSec bounds the server-measured paper timer (24h).
const maxElapsedSec = 24 * 60 * 60

const (
	// minPaperQuestions and maxPaperQuestions bound each paper's question count, which is
	// derived from the paper's template-code list (one question per entry).
	minPaperQuestions = 15
	maxPaperQuestions = 20
	// maxTickGapSec caps how much wall-clock time between two server ticks (open/save/submit)
	// counts toward the paper timer, so a tab left open overnight does not add hours.
	maxTickGapSec = 15 * 60
	// DefaultTimezone is used when the caller has no configured timezone.
	DefaultTimezone = "Asia/Jakarta"
)

var (
	ErrPaperNotFound = errors.New("paper not found")
	// ErrAnswerKeyLocked means the caller may not see this paper's answer key yet.
	ErrAnswerKeyLocked = errors.New("answer key is available only after submission")
	// ErrRewardUnavailable means the Supply Pod credit failed; re-submitting retries it.
	ErrRewardUnavailable = errors.New("supply pod could not be credited; please retry")
)

type tzKey struct{}

// WithTimezone attaches the caller's configured IANA timezone to ctx. The weekly Supply Pod
// window and deadline follow it (AGENTS.md guardrail #5).
func WithTimezone(ctx context.Context, tz string) context.Context {
	return context.WithValue(ctx, tzKey{}, tz)
}

func locationFrom(ctx context.Context) *time.Location {
	if tz, _ := ctx.Value(tzKey{}).(string); tz != "" {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	return time.UTC
}

type Category string

const (
	CategoryEssential Category = "ESSENTIAL"
	CategoryTopSchool Category = "TOP_SCHOOL"
	CategoryHOTS      Category = "HOTS"
)

type PaperSummary struct {
	Code           string   `json:"code"`
	Grade          int      `json:"grade"`
	Category       Category `json:"category"`
	Title          string   `json:"title"`
	QuestionCount  int      `json:"questionCount"`
	Status         string   `json:"status"` // NOT_STARTED | IN_PROGRESS | SUBMITTED
	BestScore      int      `json:"bestScore"`
	LatestScore    int      `json:"latestScore"`
	AttemptCount   int      `json:"attemptCount"`
	WeeklyDeadline string   `json:"weeklyDeadline"`
}

type PaperQuestion struct {
	Index          int                         `json:"index"`
	Question       mathengine.RenderedQuestion `json:"question"`
	DraftAnswer    map[string]string           `json:"draftAnswer,omitempty"`
	IsCorrect      *bool                       `json:"isCorrect,omitempty"`
	WorkedSolution *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

type PaperAttemptView struct {
	PaperCode          string          `json:"paperCode"`
	Title              string          `json:"title"`
	Grade              int             `json:"grade"`
	Category           Category        `json:"category"`
	Status             string          `json:"status"` // IN_PROGRESS | SUBMITTED
	AttemptNumber      int             `json:"attemptNumber"`
	ElapsedSec         int             `json:"elapsedSec"`
	Score              int             `json:"score"`
	BestScore          int             `json:"bestScore"`
	LatestScore        int             `json:"latestScore"`
	TotalQuestions     int             `json:"totalQuestions"`
	SupplyPodAwarded   bool            `json:"supplyPodAwarded"`
	SupplyPodClaimedWk bool            `json:"supplyPodClaimedThisWeek"`
	SupplyPodRetryable bool            `json:"supplyPodRetryable"`
	SupplyPodPending   string          `json:"supplyPodPendingPaper,omitempty"`
	Questions          []PaperQuestion `json:"questions"`
}

type PrintablePaper struct {
	PaperCode string                        `json:"paperCode"`
	Title     string                        `json:"title"`
	Grade     int                           `json:"grade"`
	Category  Category                      `json:"category"`
	Questions []mathengine.RenderedQuestion `json:"questions"`
	// AnswerKeyAvailable tells the client whether requesting includeKey=true will succeed.
	AnswerKeyAvailable bool                `json:"answerKeyAvailable"`
	AnswerKeys         []map[string]string `json:"answerKeys,omitempty"`
}

type paperDef struct {
	code      string
	grade     int
	category  Category
	title     mathengine.LocaleText
	templates []string
}

type attemptState struct {
	status           string
	attemptNumber    int
	elapsedSec       int       // server-measured, see tickLocked
	lastTick         time.Time // last open/save/submit while IN_PROGRESS
	templateCodes    []string
	templateVersions []int
	questionSeeds    []int64
	drafts           map[int]map[string]string
	draftUpdatedAt   map[int]int64
	score            int
	bestScore        int
	latestScore      int
	supplyPodAwarded bool
	rewardClaimed    bool
	claimWeek        string
}

type Service struct {
	mu              sync.Mutex
	ledger          economy.Ledger
	recorder        AttemptRecorder
	store           state.Store
	loaded          map[string]bool
	papers          []paperDef
	attempts        map[string]map[string]*attemptState // studentID -> paperCode -> state
	weeklySupplyPod map[string]bool                     // studentID:weekKey -> claimed
	weeklyPaper     map[string]string                   // studentID:weekKey -> paper that earned it
	nowClock        func() time.Time
}

// SetAttemptRecorder attaches the skill proficiency & weekly goal recorder.
func (s *Service) SetAttemptRecorder(rec AttemptRecorder) {
	s.mu.Lock()
	s.recorder = rec
	s.mu.Unlock()
}

func NewService(ledger economy.Ledger) *Service {
	return &Service{
		ledger:          ledger,
		loaded:          make(map[string]bool),
		papers:          buildPapers(),
		attempts:        make(map[string]map[string]*attemptState),
		weeklySupplyPod: make(map[string]bool),
		weeklyPaper:     make(map[string]string),
		nowClock:        time.Now,
	}
}

func NewServiceWithStore(store state.Store, ledger economy.Ledger) *Service {
	svc := NewService(ledger)
	svc.store = store
	return svc
}

type quizState struct {
	Attempts    map[string]attemptStateDTO `json:"attempts"`
	Weekly      map[string]bool            `json:"weekly"`
	WeeklyPaper map[string]string          `json:"weeklyPaper,omitempty"`
}

type attemptStateDTO struct {
	Status           string                    `json:"status"`
	AttemptNumber    int                       `json:"attemptNumber,omitempty"`
	ElapsedSec       int                       `json:"elapsedSec"`
	LastTick         time.Time                 `json:"lastTick,omitempty"`
	TemplateCodes    []string                  `json:"templateCodes,omitempty"`
	TemplateVersions []int                     `json:"templateVersions,omitempty"`
	QuestionSeeds    []int64                   `json:"questionSeeds,omitempty"`
	Drafts           map[int]map[string]string `json:"drafts"`
	DraftUpdatedAt   map[int]int64             `json:"draftUpdatedAt,omitempty"`
	Score            int                       `json:"score"`
	BestScore        int                       `json:"bestScore,omitempty"`
	LatestScore      int                       `json:"latestScore,omitempty"`
	SupplyPodAwarded bool                      `json:"supplyPodAwarded"`
	RewardClaimed    bool                      `json:"rewardClaimed"`
	ClaimWeek        string                    `json:"claimWeek,omitempty"`
}

func (st *attemptState) toDTO() attemptStateDTO {
	drafts := make(map[int]map[string]string, len(st.drafts))
	for idx, answers := range st.drafts {
		copied := make(map[string]string, len(answers))
		for key, value := range answers {
			copied[key] = value
		}
		drafts[idx] = copied
	}
	draftUpdatedAt := make(map[int]int64, len(st.draftUpdatedAt))
	for idx, at := range st.draftUpdatedAt {
		draftUpdatedAt[idx] = at
	}
	var codes []string
	if st.templateCodes != nil {
		codes = append([]string(nil), st.templateCodes...)
	}
	var versions []int
	if st.templateVersions != nil {
		versions = append([]int(nil), st.templateVersions...)
	}
	var seeds []int64
	if st.questionSeeds != nil {
		seeds = append([]int64(nil), st.questionSeeds...)
	}
	return attemptStateDTO{
		Status: st.status, AttemptNumber: st.attemptNumber,
		ElapsedSec: st.elapsedSec, LastTick: st.lastTick,
		TemplateCodes: codes, TemplateVersions: versions, QuestionSeeds: seeds,
		Drafts: drafts, DraftUpdatedAt: draftUpdatedAt,
		Score: st.score, BestScore: st.bestScore, LatestScore: st.latestScore,
		SupplyPodAwarded: st.supplyPodAwarded, RewardClaimed: st.rewardClaimed,
		ClaimWeek: st.claimWeek,
	}
}

func (d attemptStateDTO) toState() *attemptState {
	var codes []string
	if d.TemplateCodes != nil {
		codes = append([]string(nil), d.TemplateCodes...)
	}
	var versions []int
	if d.TemplateVersions != nil {
		versions = append([]int(nil), d.TemplateVersions...)
	}
	var seeds []int64
	if d.QuestionSeeds != nil {
		seeds = append([]int64(nil), d.QuestionSeeds...)
	}
	st := &attemptState{
		status: d.Status, attemptNumber: d.AttemptNumber,
		elapsedSec: d.ElapsedSec, lastTick: d.LastTick,
		templateCodes: codes, templateVersions: versions, questionSeeds: seeds,
		drafts: d.Drafts, draftUpdatedAt: d.DraftUpdatedAt,
		score: d.Score, bestScore: d.BestScore, latestScore: d.LatestScore,
		supplyPodAwarded: d.SupplyPodAwarded, rewardClaimed: d.RewardClaimed,
		claimWeek: d.ClaimWeek,
	}
	if st.status == "" {
		st.status = "IN_PROGRESS"
	}
	if st.drafts == nil {
		st.drafts = make(map[int]map[string]string)
	}
	if st.draftUpdatedAt == nil {
		st.draftUpdatedAt = make(map[int]int64)
	}
	return st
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
	var st quizState
	if _, err := s.store.Load(ctx, studentID, "astroquiz", &st); err != nil {
		return err
	}
	s.mu.Lock()
	if s.loaded[studentID] {
		s.mu.Unlock()
		return nil
	}
	if s.attempts[studentID] == nil {
		s.attempts[studentID] = make(map[string]*attemptState)
	}
	for code, dto := range st.Attempts {
		s.attempts[studentID][code] = dto.toState()
	}
	for key, claimed := range st.Weekly {
		if claimed {
			s.weeklySupplyPod[key] = true
		}
	}
	for key, paper := range st.WeeklyPaper {
		s.weeklyPaper[key] = paper
	}
	s.loaded[studentID] = true
	s.mu.Unlock()
	return nil
}

func mergeQuizState(currentRaw []byte, snapshot quizState) (any, error) {
	current := quizState{
		Attempts: make(map[string]attemptStateDTO),
		Weekly:   make(map[string]bool),
	}
	if len(currentRaw) > 0 {
		if err := json.Unmarshal(currentRaw, &current); err != nil {
			return nil, err
		}
	}
	if current.Attempts == nil {
		current.Attempts = make(map[string]attemptStateDTO)
	}
	if current.Weekly == nil {
		current.Weekly = make(map[string]bool)
	}
	if current.WeeklyPaper == nil {
		current.WeeklyPaper = make(map[string]string)
	}
	for key, paper := range snapshot.WeeklyPaper {
		if current.WeeklyPaper[key] == "" {
			current.WeeklyPaper[key] = paper
		}
	}
	for code, snap := range snapshot.Attempts {
		existing, ok := current.Attempts[code]
		if !ok {
			current.Attempts[code] = snap
			continue
		}
		existingNum := effectiveAttemptNum(existing.Status, existing.AttemptNumber)
		snapNum := effectiveAttemptNum(snap.Status, snap.AttemptNumber)
		if snapNum > existingNum {
			// Incoming retake is strictly newer than existing attempt.
			merged := snap
			merged.BestScore = maxInt(merged.BestScore, existing.BestScore, existing.Score)
			if existing.Status == "SUBMITTED" && merged.LatestScore == 0 && merged.Status != "SUBMITTED" {
				merged.LatestScore = maxInt(existing.LatestScore, existing.Score)
			}
			merged.SupplyPodAwarded = existing.SupplyPodAwarded || snap.SupplyPodAwarded
			merged.RewardClaimed = existing.RewardClaimed || snap.RewardClaimed
			if existing.ClaimWeek != "" {
				merged.ClaimWeek = existing.ClaimWeek
			}
			current.Attempts[code] = merged
			continue
		}
		if existingNum > snapNum {
			// Stale snapshot from an earlier attempt; keep existing.
			existing.BestScore = maxInt(existing.BestScore, snap.BestScore, snap.Score)
			current.Attempts[code] = existing
			continue
		}
		merged := snap
		if existing.Status == "SUBMITTED" {
			// A submitted attempt is one immutable unit: keep its answers,
			// score, and status together even if the snapshot is stale.
			merged.Status = "SUBMITTED"
			merged.Score = existing.Score
			merged.LatestScore = maxInt(existing.LatestScore, existing.Score)
			merged.Drafts = existing.Drafts
			if existing.ElapsedSec > merged.ElapsedSec {
				merged.ElapsedSec = existing.ElapsedSec
			}
		} else if snap.Status == "SUBMITTED" {
			// The incoming submission is one immutable unit: keep its
			// answers, score, and status together instead of merging stale
			// in-progress drafts over them.
			merged.LatestScore = maxInt(snap.LatestScore, snap.Score)
			if existing.ElapsedSec > merged.ElapsedSec {
				merged.ElapsedSec = existing.ElapsedSec
			}
		} else {
			if snap.Score > merged.Score {
				merged.Score = snap.Score
			}
			merged.LatestScore = maxInt(existing.LatestScore, snap.LatestScore)
			if existing.ElapsedSec > merged.ElapsedSec {
				merged.ElapsedSec = existing.ElapsedSec
			}
			drafts := make(map[int]map[string]string, len(existing.Drafts)+len(snap.Drafts))
			draftUpdatedAt := make(map[int]int64, len(existing.DraftUpdatedAt)+len(snap.DraftUpdatedAt))
			for idx, answers := range existing.Drafts {
				drafts[idx] = answers
				draftUpdatedAt[idx] = existing.DraftUpdatedAt[idx]
			}
			for idx, answers := range snap.Drafts {
				if at, ok := existing.DraftUpdatedAt[idx]; !ok || snap.DraftUpdatedAt[idx] >= at {
					drafts[idx] = answers
					draftUpdatedAt[idx] = snap.DraftUpdatedAt[idx]
				}
			}
			merged.Drafts = drafts
			merged.DraftUpdatedAt = draftUpdatedAt
		}
		merged.BestScore = maxInt(existing.BestScore, snap.BestScore, merged.Score, existing.Score)
		merged.SupplyPodAwarded = existing.SupplyPodAwarded || snap.SupplyPodAwarded
		merged.RewardClaimed = existing.RewardClaimed || snap.RewardClaimed
		if existing.ClaimWeek != "" {
			merged.ClaimWeek = existing.ClaimWeek
		}
		switch {
		case existing.Status == "SUBMITTED":
			// A submitted attempt is immutable, including its generator versions, codes, and seeds.
			merged.TemplateCodes = existing.TemplateCodes
			merged.TemplateVersions = existing.TemplateVersions
			merged.QuestionSeeds = existing.QuestionSeeds
			merged.AttemptNumber = existing.AttemptNumber
		case snap.Status == "SUBMITTED":
			// The incoming submitted unit carries its own generator versions, codes, and seeds.
			merged.TemplateCodes = snap.TemplateCodes
			merged.TemplateVersions = snap.TemplateVersions
			merged.QuestionSeeds = snap.QuestionSeeds
			merged.AttemptNumber = snap.AttemptNumber
		default:
			// Both sides are in progress: the durable existing attempt owns its
			// generator versions, codes, and seeds. Never upgrade a legacy nil-version attempt from a
			// stale snapshot.
			merged.TemplateCodes = existing.TemplateCodes
			merged.TemplateVersions = existing.TemplateVersions
			merged.QuestionSeeds = existing.QuestionSeeds
			merged.AttemptNumber = existing.AttemptNumber
		}
		current.Attempts[code] = merged
	}
	for key, claimed := range snapshot.Weekly {
		current.Weekly[key] = current.Weekly[key] || claimed
	}
	return current, nil
}

func (s *Service) persistStudent(ctx context.Context, studentID string) error {
	if s.store == nil || !isUUID(studentID) {
		return nil
	}
	s.mu.Lock()
	st := quizState{
		Attempts:    make(map[string]attemptStateDTO),
		Weekly:      make(map[string]bool),
		WeeklyPaper: make(map[string]string),
	}
	for code, attempt := range s.attempts[studentID] {
		st.Attempts[code] = attempt.toDTO()
	}
	prefix := studentID + ":"
	for key, claimed := range s.weeklySupplyPod {
		if claimed && strings.HasPrefix(key, prefix) {
			st.Weekly[key] = true
		}
	}
	for key, paper := range s.weeklyPaper {
		if strings.HasPrefix(key, prefix) {
			st.WeeklyPaper[key] = paper
		}
	}
	s.mu.Unlock()
	if ms, ok := s.store.(state.MergeStore); ok {
		return ms.SaveMerged(ctx, studentID, "astroquiz", func(current []byte) (any, error) {
			return mergeQuizState(current, st)
		})
	}
	return s.store.Save(ctx, studentID, "astroquiz", st)
}

func (s *Service) currentWeekKey(ctx context.Context) string {
	yr, wk := s.nowClock().In(locationFrom(ctx)).ISOWeek()
	return fmt.Sprintf("%04d-W%02d", yr, wk)
}

func (s *Service) weeklyDeadlineStr(ctx context.Context) string {
	now := s.nowClock().In(locationFrom(ctx))
	daysUntilSun := (7 - int(now.Weekday())) % 7
	return now.AddDate(0, 0, daysUntilSun).Format("02 Jan 2006")
}

func (s *Service) findPaper(code string) (paperDef, bool) {
	for _, p := range s.papers {
		if p.code == code {
			return p, true
		}
	}
	return paperDef{}, false
}

// mergeDrafts copies client answers into the attempt and drops keys outside
// the paper's 1..n question range so ungraded data never accumulates.
func mergeDrafts(dst map[int]map[string]string, updatedAt map[int]int64, drafts map[int]map[string]string, questionCount int) {
	mergeDraftsAt(dst, updatedAt, drafts, questionCount, time.Now().UnixNano())
}

func mergeDraftsAt(dst map[int]map[string]string, updatedAt map[int]int64, drafts map[int]map[string]string, questionCount int, at int64) {
	for k, v := range drafts {
		if k < 1 || k > questionCount {
			continue
		}
		copied := make(map[string]string, len(v))
		for key, val := range v {
			copied[key] = val
		}
		dst[k] = copied
		updatedAt[k] = at
	}
}

func maxInt(vals ...int) int {
	best := 0
	for i, v := range vals {
		if i == 0 || v > best {
			best = v
		}
	}
	return best
}

func effectiveAttemptNum(status string, attemptNumber int) int {
	if status == "" {
		return 0
	}
	if attemptNumber < 1 {
		return 1
	}
	return attemptNumber
}

func effectiveTemplates(p paperDef, stored []string) []string {
	if len(stored) > 0 {
		return stored
	}
	if legacy, ok := legacyPaperTemplates[p.code]; ok {
		return legacy
	}
	return p.templates
}

func effectiveSeed(p paperDef, storedSeeds []int64, i int) int64 {
	if i >= 0 && i < len(storedSeeds) {
		return storedSeeds[i]
	}
	return seedForPaperQ(p.code, i+1)
}

func versionAt(versions []int, i int) int {
	if i < 0 || i >= len(versions) {
		return 0
	}
	return versions[i]
}

func templateVersionsFor(templates []string) []int {
	versions := make([]int, len(templates))
	for i, tpl := range templates {
		versions[i] = mathengine.CurrentTemplateVersion(tpl)
	}
	return versions
}

func questionSignature(q mathengine.RenderedQuestion) string {
	diag := ""
	if q.Diagram != nil {
		b, _ := json.Marshal(q.Diagram)
		diag = string(b)
	}
	return strings.TrimSpace(q.Stem) + "\x00" + diag
}

func computeAttemptSeeds(code string, templates []string, versions []int, attemptNumber int) []int64 {
	if attemptNumber < 1 {
		attemptNumber = 1
	}
	seeds := make([]int64, len(templates))
	seen := make(map[string]bool, len(templates)*2)
	for i, tpl := range templates {
		base := seedForAttemptQ(code, attemptNumber, i+1)
		ver := versionAt(versions, i)
		chosen := base
		for retry := int64(0); retry < 200; retry++ {
			candidate := base + retry*13
			probEN, ok := mathengine.GenerateByCodeVersion(tpl, ver, candidate, "en")
			if !ok {
				break
			}
			probID, _ := mathengine.GenerateByCodeVersion(tpl, ver, candidate, "id")
			sigEN := questionSignature(probEN.Question)
			sigID := questionSignature(probID.Question)
			if !seen[sigEN] && !seen[sigID] {
				seen[sigEN] = true
				seen[sigID] = true
				chosen = candidate
				break
			}
		}
		seeds[i] = chosen
	}
	return seeds
}

func gradePaperDrafts(p paperDef, templateCodes []string, templateVersions []int, questionSeeds []int64, drafts map[int]map[string]string, locale string) int {
	templates := effectiveTemplates(p, templateCodes)
	score := 0
	for i := 0; i < len(templates); i++ {
		idx := i + 1
		prob, _ := mathengine.GenerateByCodeVersion(templates[i], versionAt(templateVersions, i), effectiveSeed(p, questionSeeds, i), locale)
		if mathengine.Grade(prob, drafts[idx]).IsCorrect {
			score++
		}
	}
	return score
}

// mergeSubmissionAttempt grades the current durable drafts and freezes them as a
// submitted unit. It runs inside the state store's row lock so a stale instance
// cannot grade an older draft set and overwrite a newer save.
func mergeSubmissionAttempt(dto attemptStateDTO, p paperDef, drafts map[int]map[string]string, locale, claimWeek string, now time.Time) attemptStateDTO {
	if dto.Drafts == nil {
		dto.Drafts = make(map[int]map[string]string)
	}
	if dto.DraftUpdatedAt == nil {
		dto.DraftUpdatedAt = make(map[int]int64)
	}
	if dto.Status != "SUBMITTED" {
		if !dto.LastTick.IsZero() {
			gap := int(now.Sub(dto.LastTick).Seconds())
			if gap > maxTickGapSec {
				gap = maxTickGapSec
			}
			if gap > 0 {
				dto.ElapsedSec += gap
			}
			if dto.ElapsedSec > maxElapsedSec {
				dto.ElapsedSec = maxElapsedSec
			}
		}
		dto.LastTick = now
		if dto.Status == "" && dto.TemplateVersions == nil && dto.TemplateCodes == nil {
			dto.AttemptNumber = 1
			dto.TemplateCodes = append([]string(nil), p.templates...)
			dto.TemplateVersions = templateVersionsFor(dto.TemplateCodes)
			dto.QuestionSeeds = computeAttemptSeeds(p.code, dto.TemplateCodes, dto.TemplateVersions, dto.AttemptNumber)
		}
		templates := effectiveTemplates(p, dto.TemplateCodes)
		mergeDraftsAt(dto.Drafts, dto.DraftUpdatedAt, drafts, len(templates), now.UnixNano())
		dto.Score = gradePaperDrafts(p, dto.TemplateCodes, dto.TemplateVersions, dto.QuestionSeeds, dto.Drafts, locale)
		dto.LatestScore = dto.Score
		dto.BestScore = maxInt(dto.BestScore, dto.Score)
		dto.Status = "SUBMITTED"
	}
	if dto.ClaimWeek == "" {
		dto.ClaimWeek = claimWeek
	}
	return dto
}

func (s *Service) submitAtomic(ctx context.Context, studentID string, p paperDef, drafts map[int]map[string]string, locale, claimWeek string) (attemptStateDTO, map[string]bool, map[string]string, error) {
	ms, ok := s.store.(state.MergeStore)
	if !ok {
		return attemptStateDTO{}, nil, nil, fmt.Errorf("astroquiz store does not support atomic merges")
	}
	s.mu.Lock()
	snapshotWeekly := make(map[string]bool)
	prefix := studentID + ":"
	for key, claimed := range s.weeklySupplyPod {
		if claimed && strings.HasPrefix(key, prefix) {
			snapshotWeekly[key] = true
		}
	}
	snapshotWeeklyPaper := make(map[string]string)
	for key, paper := range s.weeklyPaper {
		if strings.HasPrefix(key, prefix) {
			snapshotWeeklyPaper[key] = paper
		}
	}
	var localAwarded bool
	var localClaimWeek string
	if attempts := s.attempts[studentID]; attempts != nil {
		if local := attempts[p.code]; local != nil {
			localAwarded = local.supplyPodAwarded
			localClaimWeek = local.claimWeek
		}
	}
	s.mu.Unlock()

	now := s.nowClock()
	var submitted attemptStateDTO
	firstSubmit := false
	var mergedWeekly map[string]bool
	var mergedWeeklyPaper map[string]string
	save := ms.SaveMerged
	if txStore, ok := s.store.(txMergeStore); ok {
		// The wrong answers reach the mistake bank together with the score.
		save = func(ctx context.Context, studentID, module string, merge func([]byte) (any, error)) error {
			return txStore.SaveMergedWith(ctx, studentID, module, merge, func(tx pgx.Tx, _ any) error {
				if !firstSubmit {
					return nil
				}
				return captureWrong(ctx, tx, studentID, p, submitted)
			})
		}
	}
	err := save(ctx, studentID, "astroquiz", func(currentRaw []byte) (any, error) {
		current := quizState{
			Attempts:    make(map[string]attemptStateDTO),
			Weekly:      make(map[string]bool),
			WeeklyPaper: make(map[string]string),
		}
		if len(currentRaw) > 0 {
			if err := json.Unmarshal(currentRaw, &current); err != nil {
				return nil, err
			}
		}
		if current.Attempts == nil {
			current.Attempts = make(map[string]attemptStateDTO)
		}
		if current.Weekly == nil {
			current.Weekly = make(map[string]bool)
		}
		if current.WeeklyPaper == nil {
			current.WeeklyPaper = make(map[string]string)
		}
		for key, claimed := range snapshotWeekly {
			current.Weekly[key] = current.Weekly[key] || claimed
		}
		for key, paper := range snapshotWeeklyPaper {
			if current.WeeklyPaper[key] == "" {
				current.WeeklyPaper[key] = paper
			}
		}
		firstSubmit = current.Attempts[p.code].Status != "SUBMITTED"
		submitted = mergeSubmissionAttempt(current.Attempts[p.code], p, drafts, locale, claimWeek, now)
		if localAwarded && localClaimWeek != "" && submitted.ClaimWeek == localClaimWeek {
			// The ledger already credited this paper before a failed final
			// write; keep its badge and weekly claim on retry.
			submitted.SupplyPodAwarded = true
			submitted.RewardClaimed = true
			current.Weekly[studentID+":"+localClaimWeek] = true
			current.WeeklyPaper[studentID+":"+localClaimWeek] = p.code
		}
		if submitted.ClaimWeek != "" {
			wkKey := studentID + ":" + submitted.ClaimWeek
			if !current.Weekly[wkKey] && current.WeeklyPaper[wkKey] == "" {
				current.WeeklyPaper[wkKey] = p.code
			}
		}
		current.Attempts[p.code] = submitted
		mergedWeekly = make(map[string]bool, len(current.Weekly))
		for key, claimed := range current.Weekly {
			mergedWeekly[key] = claimed
		}
		mergedWeeklyPaper = make(map[string]string, len(current.WeeklyPaper))
		for key, paper := range current.WeeklyPaper {
			mergedWeeklyPaper[key] = paper
		}
		return current, nil
	})
	if err != nil {
		return attemptStateDTO{}, nil, nil, err
	}
	return submitted, mergedWeekly, mergedWeeklyPaper, nil
}

type txMergeStore interface {
	SaveMergedWith(ctx context.Context, studentID, module string, merge func([]byte) (any, error), after func(pgx.Tx, any) error) error
}

func captureWrong(ctx context.Context, tx pgx.Tx, studentID string, p paperDef, dto attemptStateDTO) error {
	templates := effectiveTemplates(p, dto.TemplateCodes)
	answers := make([]mistakes.Answer, len(templates))
	for i, code := range templates {
		answers[i] = mistakes.Answer{
			Index: i + 1, Code: code, Version: versionAt(dto.TemplateVersions, i),
			Seed: effectiveSeed(p, dto.QuestionSeeds, i), Submitted: dto.Drafts[i+1],
		}
	}
	session := fmt.Sprintf("%s:a%d", p.code, effectiveAttemptNum(dto.Status, dto.AttemptNumber))
	return mistakes.CaptureWrong(ctx, tx, studentID, mistakes.SourceAstroQuiz, session, time.Time{}, answers)
}

func (s *Service) submitLocal(ctx context.Context, studentID string, p paperDef, drafts map[int]map[string]string, locale, claimWeek string) (attemptStateDTO, error) {
	s.mu.Lock()
	st := s.getOrCreateAttemptLocked(studentID, p)
	if st.status != "SUBMITTED" {
		s.tickLocked(st)
		templates := effectiveTemplates(p, st.templateCodes)
		mergeDrafts(st.drafts, st.draftUpdatedAt, drafts, len(templates))
		st.score = gradePaperDrafts(p, st.templateCodes, st.templateVersions, st.questionSeeds, st.drafts, locale)
		st.latestScore = st.score
		st.bestScore = maxInt(st.bestScore, st.score)
		st.status = "SUBMITTED"
	}
	if st.claimWeek == "" {
		st.claimWeek = claimWeek
	}
	dto := st.toDTO()
	s.mu.Unlock()
	if err := s.persistStudent(ctx, studentID); err != nil {
		return attemptStateDTO{}, err
	}
	return dto, nil
}

func seedForPaperQ(code string, idx int) int64 {
	return seedForAttemptQ(code, 1, idx)
}

func seedForAttemptQ(code string, attemptNumber, idx int) int64 {
	if attemptNumber < 1 {
		attemptNumber = 1
	}
	var h int64 = 900
	for _, ch := range code {
		h = h*37 + int64(ch)
	}
	if h < 0 {
		h = -h
	}
	return h%100000 + int64(idx*29) + int64(attemptNumber-1)*104729
}

func (s *Service) ListPapers(ctx context.Context, studentID string, grade int, category, locale string) ([]PaperSummary, bool, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return nil, false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	wkKey := studentID + ":" + s.currentWeekKey(ctx)
	claimed := s.weeklySupplyPod[wkKey]
	deadline := s.weeklyDeadlineStr(ctx)

	out := make([]PaperSummary, 0)
	for _, p := range s.papers {
		if grade > 0 && p.grade != grade {
			continue
		}
		if category != "" && category != "ALL" && string(p.category) != category {
			continue
		}
		status := "NOT_STARTED"
		bestScore := 0
		latestScore := 0
		attemptCount := 0
		if stMap := s.attempts[studentID]; stMap != nil {
			if st := stMap[p.code]; st != nil {
				status = st.status
				bestScore = maxInt(st.bestScore, st.score)
				if st.status == "SUBMITTED" {
					latestScore = maxInt(st.latestScore, st.score)
				} else {
					latestScore = st.latestScore
				}
				attemptCount = effectiveAttemptNum(st.status, st.attemptNumber)
			}
		}
		out = append(out, PaperSummary{
			Code:           p.code,
			Grade:          p.grade,
			Category:       p.category,
			Title:          p.title.For(locale),
			QuestionCount:  len(p.templates),
			Status:         status,
			BestScore:      bestScore,
			LatestScore:    latestScore,
			AttemptCount:   attemptCount,
			WeeklyDeadline: deadline,
		})
	}
	return out, claimed, nil
}

func (s *Service) OpenPaper(ctx context.Context, studentID, paperCode, locale string) (PaperAttemptView, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	s.mu.Lock()
	p, ok := s.findPaper(paperCode)
	if !ok {
		s.mu.Unlock()
		return PaperAttemptView{}, fmt.Errorf("%w: %q", ErrPaperNotFound, paperCode)
	}
	st := s.getOrCreateAttemptLocked(studentID, p)
	if st.status == "IN_PROGRESS" {
		// Opening/resuming starts a new timing window; time away is not counted.
		st.lastTick = s.nowClock()
	}
	view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
	s.mu.Unlock()
	if err := s.persistStudent(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	return view, nil
}

// RetakePaper starts a fresh attempt with new question seeds for a previously submitted paper.
// If the paper is not yet started, attempt 1 is opened. If an attempt is already IN_PROGRESS,
// it is returned unchanged.
func (s *Service) RetakePaper(ctx context.Context, studentID, paperCode, locale string) (PaperAttemptView, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	p, ok := s.findPaper(paperCode)
	if !ok {
		return PaperAttemptView{}, fmt.Errorf("%w: %q", ErrPaperNotFound, paperCode)
	}
	now := s.nowClock()
	if s.store != nil && isUUID(studentID) {
		if ms, ok := s.store.(state.MergeStore); ok {
			var nextDTO attemptStateDTO
			err := ms.SaveMerged(ctx, studentID, "astroquiz", func(currentRaw []byte) (any, error) {
				current := quizState{
					Attempts:    make(map[string]attemptStateDTO),
					Weekly:      make(map[string]bool),
					WeeklyPaper: make(map[string]string),
				}
				if len(currentRaw) > 0 {
					if err := json.Unmarshal(currentRaw, &current); err != nil {
						return nil, err
					}
				}
				if current.Attempts == nil {
					current.Attempts = make(map[string]attemptStateDTO)
				}
				if current.Weekly == nil {
					current.Weekly = make(map[string]bool)
				}
				if current.WeeklyPaper == nil {
					current.WeeklyPaper = make(map[string]string)
				}
				existing, exists := current.Attempts[p.code]
				if !exists || existing.Status == "" {
					codes := append([]string(nil), p.templates...)
					versions := templateVersionsFor(codes)
					nextDTO = attemptStateDTO{
						Status:           "IN_PROGRESS",
						AttemptNumber:    1,
						LastTick:         now,
						TemplateCodes:    codes,
						TemplateVersions: versions,
						QuestionSeeds:    computeAttemptSeeds(p.code, codes, versions, 1),
						Drafts:           make(map[int]map[string]string),
						DraftUpdatedAt:   make(map[int]int64),
					}
				} else if existing.Status == "SUBMITTED" {
					prevNum := effectiveAttemptNum(existing.Status, existing.AttemptNumber)
					nextNum := prevNum + 1
					prevBest := maxInt(existing.BestScore, existing.Score)
					prevLatest := maxInt(existing.LatestScore, existing.Score)
					codes := append([]string(nil), p.templates...)
					versions := templateVersionsFor(codes)
					nextDTO = attemptStateDTO{
						Status:           "IN_PROGRESS",
						AttemptNumber:    nextNum,
						LastTick:         now,
						TemplateCodes:    codes,
						TemplateVersions: versions,
						QuestionSeeds:    computeAttemptSeeds(p.code, codes, versions, nextNum),
						Drafts:           make(map[int]map[string]string),
						DraftUpdatedAt:   make(map[int]int64),
						Score:            0,
						BestScore:        prevBest,
						LatestScore:      prevLatest,
						SupplyPodAwarded: existing.SupplyPodAwarded,
						RewardClaimed:    existing.RewardClaimed,
						ClaimWeek:        existing.ClaimWeek,
					}
				} else {
					existing.LastTick = now
					nextDTO = existing
				}
				current.Attempts[p.code] = nextDTO
				return current, nil
			})
			if err != nil {
				return PaperAttemptView{}, err
			}
			s.mu.Lock()
			if s.attempts[studentID] == nil {
				s.attempts[studentID] = make(map[string]*attemptState)
			}
			st := nextDTO.toState()
			s.attempts[studentID][p.code] = st
			view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
			s.mu.Unlock()
			return view, nil
		}
	}

	s.mu.Lock()
	st := s.getOrCreateAttemptLocked(studentID, p)
	if st.status == "SUBMITTED" {
		prevNum := effectiveAttemptNum(st.status, st.attemptNumber)
		nextNum := prevNum + 1
		prevBest := maxInt(st.bestScore, st.score)
		prevLatest := maxInt(st.latestScore, st.score)
		codes := append([]string(nil), p.templates...)
		versions := templateVersionsFor(codes)
		st = &attemptState{
			status:           "IN_PROGRESS",
			attemptNumber:    nextNum,
			lastTick:         now,
			templateCodes:    codes,
			templateVersions: versions,
			questionSeeds:    computeAttemptSeeds(p.code, codes, versions, nextNum),
			drafts:           make(map[int]map[string]string),
			draftUpdatedAt:   make(map[int]int64),
			score:            0,
			bestScore:        prevBest,
			latestScore:      prevLatest,
			supplyPodAwarded: st.supplyPodAwarded,
			rewardClaimed:    st.rewardClaimed,
			claimWeek:        st.claimWeek,
		}
		s.attempts[studentID][p.code] = st
	} else {
		st.lastTick = now
	}
	view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
	s.mu.Unlock()
	if err := s.persistStudent(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	return view, nil
}

func (s *Service) SavePaper(ctx context.Context, studentID, paperCode, locale string, elapsedSec int, drafts map[int]map[string]string) (PaperAttemptView, error) {
	_ = elapsedSec // display-only on the client; the server measures elapsed time
	if err := reqguard.ValidateDrafts(drafts); err != nil {
		return PaperAttemptView{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	s.mu.Lock()
	p, ok := s.findPaper(paperCode)
	if !ok {
		s.mu.Unlock()
		return PaperAttemptView{}, fmt.Errorf("%w: %q", ErrPaperNotFound, paperCode)
	}
	st := s.getOrCreateAttemptLocked(studentID, p)
	if st.status == "SUBMITTED" {
		view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
		s.mu.Unlock()
		return view, nil
	}
	s.tickLocked(st)
	templates := effectiveTemplates(p, st.templateCodes)
	mergeDrafts(st.drafts, st.draftUpdatedAt, drafts, len(templates))
	view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
	s.mu.Unlock()
	if err := s.persistStudent(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	return view, nil
}

// SubmitPaper grades every paper question at once, reveals worked solutions, and awards
// 1 Weekly Supply Pod (+5 AC) max once per ISO week.
func (s *Service) SubmitPaper(ctx context.Context, studentID, paperCode, locale string, elapsedSec int, drafts map[int]map[string]string) (PaperAttemptView, error) {
	_ = elapsedSec // display-only on the client; the server measures elapsed time
	if err := reqguard.ValidateDrafts(drafts); err != nil {
		return PaperAttemptView{}, err
	}
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return PaperAttemptView{}, err
	}
	p, ok := s.findPaper(paperCode)
	if !ok {
		return PaperAttemptView{}, fmt.Errorf("%w: %q", ErrPaperNotFound, paperCode)
	}
	claimWeek := s.currentWeekKey(ctx)

	var submitted attemptStateDTO
	if s.store != nil && isUUID(studentID) {
		if _, ok := s.store.(state.MergeStore); ok {
			var mergedWeekly map[string]bool
			var mergedWeeklyPaper map[string]string
			var err error
			submitted, mergedWeekly, mergedWeeklyPaper, err = s.submitAtomic(ctx, studentID, p, drafts, locale, claimWeek)
			if err != nil {
				return PaperAttemptView{}, err
			}
			s.mu.Lock()
			if s.attempts[studentID] == nil {
				s.attempts[studentID] = make(map[string]*attemptState)
			}
			s.attempts[studentID][p.code] = submitted.toState()
			for key, claimed := range mergedWeekly {
				if claimed {
					s.weeklySupplyPod[key] = true
				}
			}
			for key, paper := range mergedWeeklyPaper {
				s.weeklyPaper[key] = paper
			}
			s.mu.Unlock()
		} else if _, err := s.submitLocal(ctx, studentID, p, drafts, locale, claimWeek); err != nil {
			return PaperAttemptView{}, err
		}
	} else if _, err := s.submitLocal(ctx, studentID, p, drafts, locale, claimWeek); err != nil {
		return PaperAttemptView{}, err
	}

	// The submitted attempt is durable now. Settle the weekly pod from the
	// canonical claim week and the paper that reserved it.
	s.mu.Lock()
	st := s.getOrCreateAttemptLocked(studentID, p)
	claimWeek = st.claimWeek
	wkKey := studentID + ":" + claimWeek
	weeklyClaimed := s.weeklySupplyPod[wkKey]
	weeklyPaper := s.weeklyPaper[wkKey]
	needsReward := !st.rewardClaimed || (weeklyPaper == p.code && !st.supplyPodAwarded)
	view := s.renderAttemptLocked(ctx, studentID, p, st, locale)
	s.mu.Unlock()

	if needsReward {
		switch {
		case weeklyPaper != "" && weeklyPaper != p.code:
			// Another paper earned this week; this paper may submit but
			// must not receive the pod badge.
			s.mu.Lock()
			st = s.getOrCreateAttemptLocked(studentID, p)
			st.rewardClaimed = true
			view = s.renderAttemptLocked(ctx, studentID, p, st, locale)
			s.mu.Unlock()
			if err := s.persistStudent(ctx, studentID); err != nil {
				return PaperAttemptView{}, err
			}
		case weeklyClaimed:
			// The credit is already settled. Only the paper that reserved
			// the week may carry the badge.
			s.mu.Lock()
			st = s.getOrCreateAttemptLocked(studentID, p)
			st.rewardClaimed = true
			if weeklyPaper == p.code {
				st.supplyPodAwarded = true
			}
			view = s.renderAttemptLocked(ctx, studentID, p, st, locale)
			s.mu.Unlock()
			if err := s.persistStudent(ctx, studentID); err != nil {
				return PaperAttemptView{}, err
			}
		default:
			if s.ledger == nil {
				s.mu.Lock()
				st = s.getOrCreateAttemptLocked(studentID, p)
				s.weeklySupplyPod[wkKey] = true
				s.weeklyPaper[wkKey] = p.code
				st.rewardClaimed = true
				st.supplyPodAwarded = true
				view = s.renderAttemptLocked(ctx, studentID, p, st, locale)
				s.mu.Unlock()
				if err := s.persistStudent(ctx, studentID); err != nil {
					return PaperAttemptView{}, err
				}
			} else {
				if _, err := s.ledger.Apply(ctx, economy.MutationRequest{
					StudentID:      studentID,
					Currency:       economy.CurrencyAC,
					Delta:          WeeklySupplyPodRewardAC,
					SourceType:     "ASTRO_QUIZ_SUPPLY_POD",
					SourceID:       p.code,
					IdempotencyKey: fmt.Sprintf("supply_pod:%s:%s", studentID, claimWeek),
				}); err != nil {
					return PaperAttemptView{}, fmt.Errorf("%w: %v", ErrRewardUnavailable, err)
				}
				s.mu.Lock()
				st = s.getOrCreateAttemptLocked(studentID, p)
				s.weeklySupplyPod[wkKey] = true
				s.weeklyPaper[wkKey] = p.code
				st.rewardClaimed = true
				st.supplyPodAwarded = true
				view = s.renderAttemptLocked(ctx, studentID, p, st, locale)
				s.mu.Unlock()
				if err := s.persistStudent(ctx, studentID); err != nil {
					return PaperAttemptView{}, err
				}
			}
		}
	}

	s.recordSubmittedAttempts(ctx, studentID, p, view)
	return view, nil
}

// recordSubmittedAttempts pushes each graded answer into skill proficiency and weekly goal
// tracking using a deterministic idempotency key per (student, paper, attempt, question).
func (s *Service) recordSubmittedAttempts(ctx context.Context, studentID string, p paperDef, view PaperAttemptView) {
	s.mu.Lock()
	rec := s.recorder
	s.mu.Unlock()
	if rec == nil || view.Status != "SUBMITTED" {
		return
	}
	tz := locationFrom(ctx).String()
	attemptNum := view.AttemptNumber
	if attemptNum < 1 {
		attemptNum = 1
	}
	for _, pq := range view.Questions {
		isCorrect := pq.IsCorrect != nil && *pq.IsCorrect
		attemptID := fmt.Sprintf("aq:%s:%s:a%d:q%d", studentID, p.code, attemptNum, pq.Index)
		if err := rec.RecordSkillAttemptWithMeta(ctx, studentID, attemptID, pq.Question.SkillCode, SourceAstroQuiz, tz, isCorrect); err != nil {
			slog.WarnContext(ctx, "astroquiz record skill attempt failed",
				"studentID", studentID, "paperCode", p.code, "attempt", attemptNum, "question", pq.Index, "err", err)
		}
	}
}

// GetPrintablePaper returns the A4 worksheet. Answer keys are included only when requested and
// allowed: adults (adult=true, for marking printed worksheets) always, a student only after
// submitting this paper.
func (s *Service) GetPrintablePaper(ctx context.Context, studentID, paperCode, locale string, includeKey, adult bool) (PrintablePaper, error) {
	if err := s.ensureStudentLoaded(ctx, studentID); err != nil {
		return PrintablePaper{}, err
	}
	p, ok := s.findPaper(paperCode)
	if !ok {
		return PrintablePaper{}, fmt.Errorf("%w: %q", ErrPaperNotFound, paperCode)
	}
	s.mu.Lock()
	st := s.attempts[studentID][paperCode]
	hasAttempt := st != nil
	var attemptCodes []string
	var attemptVersions []int
	var attemptSeeds []int64
	if hasAttempt {
		attemptCodes = append([]string(nil), st.templateCodes...)
		attemptVersions = append([]int(nil), st.templateVersions...)
		attemptSeeds = append([]int64(nil), st.questionSeeds...)
	}
	available := adult || (hasAttempt && st.status == "SUBMITTED")
	s.mu.Unlock()
	if includeKey && !available {
		return PrintablePaper{}, ErrAnswerKeyLocked
	}
	templates := p.templates
	var seeds []int64
	if hasAttempt {
		templates = effectiveTemplates(p, attemptCodes)
		seeds = attemptSeeds
	} else {
		seeds = computeAttemptSeeds(p.code, templates, templateVersionsFor(templates), 1)
	}
	qs := make([]mathengine.RenderedQuestion, len(templates))
	var keys []map[string]string
	if includeKey {
		keys = make([]map[string]string, len(templates))
	}
	for i := 0; i < len(templates); i++ {
		seed := effectiveSeed(p, seeds, i)
		var prob mathengine.GeneratedProblem
		if hasAttempt {
			prob, _ = mathengine.GenerateByCodeVersion(templates[i], versionAt(attemptVersions, i), seed, locale)
		} else {
			prob, _ = mathengine.GenerateByCode(templates[i], seed, locale)
		}
		qs[i] = prob.Question
		if includeKey {
			keys[i] = prob.Solution.CorrectAnswers
		}
	}
	return PrintablePaper{
		PaperCode:          p.code,
		Title:              p.title.For(locale),
		Grade:              p.grade,
		Category:           p.category,
		Questions:          qs,
		AnswerKeys:         keys,
		AnswerKeyAvailable: available,
	}, nil
}

func (s *Service) getOrCreateAttemptLocked(studentID string, p paperDef) *attemptState {
	if s.attempts[studentID] == nil {
		s.attempts[studentID] = make(map[string]*attemptState)
	}
	st := s.attempts[studentID][p.code]
	if st == nil {
		codes := append([]string(nil), p.templates...)
		versions := templateVersionsFor(codes)
		st = &attemptState{
			status:           "IN_PROGRESS",
			attemptNumber:    1,
			templateCodes:    codes,
			templateVersions: versions,
			questionSeeds:    computeAttemptSeeds(p.code, codes, versions, 1),
			drafts:           make(map[int]map[string]string),
			draftUpdatedAt:   make(map[int]int64),
		}
		s.attempts[studentID][p.code] = st
	}
	return st
}

// tickLocked adds the server-measured time since the previous tick (capped per gap and in
// total) to the attempt. The client-reported elapsedSec is never trusted.
func (s *Service) tickLocked(st *attemptState) {
	now := s.nowClock()
	if st.status == "IN_PROGRESS" && !st.lastTick.IsZero() {
		gap := int(now.Sub(st.lastTick).Seconds())
		if gap > maxTickGapSec {
			gap = maxTickGapSec
		}
		if gap > 0 {
			st.elapsedSec += gap
		}
		if st.elapsedSec > maxElapsedSec {
			st.elapsedSec = maxElapsedSec
		}
	}
	st.lastTick = now
}

func (s *Service) renderAttemptLocked(ctx context.Context, studentID string, p paperDef, st *attemptState, locale string) PaperAttemptView {
	templates := effectiveTemplates(p, st.templateCodes)
	qs := make([]PaperQuestion, len(templates))
	for i := 0; i < len(templates); i++ {
		idx := i + 1
		prob, _ := mathengine.GenerateByCodeVersion(templates[i], versionAt(st.templateVersions, i), effectiveSeed(p, st.questionSeeds, i), locale)
		pq := PaperQuestion{
			Index:       idx,
			Question:    prob.Question,
			DraftAnswer: st.drafts[idx],
		}
		// Solutions stay strictly hidden until full paper SUBMIT!
		if st.status == "SUBMITTED" {
			ok := mathengine.Grade(prob, st.drafts[idx]).IsCorrect
			pq.IsCorrect = &ok
			sol := prob.Solution
			pq.WorkedSolution = &sol
		}
		qs[i] = pq
	}

	retryable := st.status == "SUBMITTED" && !st.supplyPodAwarded
	pendingPaper := ""
	if retryable && st.claimWeek != "" {
		wkKey := studentID + ":" + st.claimWeek
		owner := s.weeklyPaper[wkKey]
		if owner != "" && owner != p.code {
			retryable = false
			if !s.weeklySupplyPod[wkKey] {
				pendingPaper = owner
			}
		} else if owner == "" && s.weeklySupplyPod[wkKey] {
			retryable = false
		}
	}
	bestScore := maxInt(st.bestScore, st.score)
	latestScore := st.latestScore
	if st.status == "SUBMITTED" {
		latestScore = maxInt(st.latestScore, st.score)
	}
	return PaperAttemptView{
		PaperCode:          p.code,
		Title:              p.title.For(locale),
		Grade:              p.grade,
		Category:           p.category,
		Status:             st.status,
		AttemptNumber:      effectiveAttemptNum(st.status, st.attemptNumber),
		ElapsedSec:         st.elapsedSec,
		Score:              st.score,
		BestScore:          bestScore,
		LatestScore:        latestScore,
		TotalQuestions:     len(templates),
		SupplyPodAwarded:   st.supplyPodAwarded,
		SupplyPodClaimedWk: s.weeklySupplyPod[studentID+":"+s.currentWeekKey(ctx)],
		SupplyPodRetryable: retryable,
		SupplyPodPending:   pendingPaper,
		Questions:          qs,
	}
}

// legacyPaperTemplates preserves the original template lists of the 18 "-01" papers
// so attempts created before templateCodes were persisted continue to render and grade
// their exact original questions, answers, and scores.
var legacyPaperTemplates = map[string][]string{
	"G1-ESS-01":  {"g1_add_within_20", "g1_sub_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_sub_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_sub_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_sub_within_20", "g1_place_value_tens_ones", "g1_pattern_hots"},
	"G1-TOP-01":  {"g1_add_within_20", "g1_place_value_tens_ones", "g1_sub_within_20", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_sub_within_20", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_sub_within_20", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_sub_within_20", "g1_pattern_hots"},
	"G1-HOTS-01": {"g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_pattern_hots", "g1_add_within_20", "g1_place_value_tens_ones", "g1_pattern_hots"},
	"G2-ESS-01":  {"g2_add_within_1000", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_bar_model_compare", "g2_add_within_1000", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_bar_model_compare", "g2_add_within_1000", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_bar_model_compare", "g2_add_within_1000", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_bar_model_compare"},
	"G2-TOP-01":  {"g2_add_within_1000", "g2_bar_model_compare", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_add_within_1000", "g2_bar_model_compare", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_add_within_1000", "g2_bar_model_compare", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq", "g2_add_within_1000", "g2_bar_model_compare", "g2_mul_tables_2_5_10", "g2_unit_fraction_mcq"},
	"G2-HOTS-01": {"g2_bar_model_compare", "g1_pattern_hots", "g2_mul_tables_2_5_10", "g2_bar_model_compare", "g1_pattern_hots", "g2_mul_tables_2_5_10", "g2_bar_model_compare", "g1_pattern_hots", "g2_mul_tables_2_5_10", "g2_bar_model_compare", "g1_pattern_hots", "g2_mul_tables_2_5_10", "g2_bar_model_compare", "g1_pattern_hots", "g2_mul_tables_2_5_10", "g2_bar_model_compare"},
	"G3-ESS-01":  {"g3_mul_6_to_9", "g3_div_with_remainder", "g3_area_perimeter_rect", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_div_with_remainder", "g3_area_perimeter_rect", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_div_with_remainder", "g3_area_perimeter_rect", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_div_with_remainder", "g3_area_perimeter_rect", "g3_equiv_fraction"},
	"G3-TOP-01":  {"g3_area_perimeter_rect", "g3_div_with_remainder", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_area_perimeter_rect", "g3_div_with_remainder", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_area_perimeter_rect", "g3_div_with_remainder", "g3_equiv_fraction", "g3_mul_6_to_9", "g3_area_perimeter_rect", "g3_div_with_remainder", "g3_equiv_fraction", "g3_mul_6_to_9"},
	"G3-HOTS-01": {"g3_div_with_remainder", "g3_area_perimeter_rect", "g2_bar_model_compare", "g3_div_with_remainder", "g3_area_perimeter_rect", "g2_bar_model_compare", "g3_div_with_remainder", "g3_area_perimeter_rect", "g2_bar_model_compare", "g3_div_with_remainder", "g3_area_perimeter_rect", "g2_bar_model_compare", "g3_div_with_remainder", "g3_area_perimeter_rect", "g2_bar_model_compare", "g3_div_with_remainder"},
	"G4-ESS-01":  {"g4_lcm_gcf", "g4_decimal_add_sub", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_decimal_add_sub", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_decimal_add_sub", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_decimal_add_sub", "g4_fraction_of_set", "g4_work_backwards_hots"},
	"G4-TOP-01":  {"g4_decimal_add_sub", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_decimal_add_sub", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_decimal_add_sub", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_decimal_add_sub", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots"},
	"G4-HOTS-01": {"g4_work_backwards_hots", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_lcm_gcf", "g4_fraction_of_set", "g4_work_backwards_hots"},
	"G5-ESS-01":  {"g5_percentage_discount", "g5_ratio_word_problem", "g5_volume_cuboid", "g5_average_mean", "g5_percentage_discount", "g5_ratio_word_problem", "g5_volume_cuboid", "g5_average_mean", "g5_percentage_discount", "g5_ratio_word_problem", "g5_volume_cuboid", "g5_average_mean", "g5_percentage_discount", "g5_ratio_word_problem", "g5_volume_cuboid", "g5_average_mean"},
	"G5-TOP-01":  {"g5_ratio_word_problem", "g5_percentage_discount", "g5_volume_cuboid", "g5_average_mean", "g5_ratio_word_problem", "g5_percentage_discount", "g5_volume_cuboid", "g5_average_mean", "g5_ratio_word_problem", "g5_percentage_discount", "g5_volume_cuboid", "g5_average_mean", "g5_ratio_word_problem", "g5_percentage_discount", "g5_volume_cuboid", "g5_average_mean"},
	"G5-HOTS-01": {"g5_ratio_word_problem", "g4_work_backwards_hots", "g5_percentage_discount", "g5_ratio_word_problem", "g4_work_backwards_hots", "g5_percentage_discount", "g5_ratio_word_problem", "g4_work_backwards_hots", "g5_percentage_discount", "g5_ratio_word_problem", "g4_work_backwards_hots", "g5_percentage_discount", "g5_ratio_word_problem", "g4_work_backwards_hots", "g5_percentage_discount", "g5_ratio_word_problem"},
	"G6-ESS-01":  {"g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots"},
	"G6-TOP-01":  {"g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_circle_circumference", "g6_supposition_hots"},
	"G6-HOTS-01": {"g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_supposition_hots", "g6_algebra_linear", "g6_speed_distance_time", "g6_supposition_hots"},
}

func buildPapers() []paperDef {
	return []paperDef{
		{code: "G1-ESS-01", grade: 1, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 1 Essential Revision: Numbers & Operations", ID: "Revisi Esensial Kelas 1: Bilangan & Operasi"}, templates: []string{"g1_count_objects_10", "g1_number_bonds_compose_10", "g1_missing_part_10", "g1_before_after_20", "g1_place_value_tens_ones", "g1_compare_numbers_mcq", "g1_add_within_20", "g1_sub_within_20", "g1_fact_family_10", "g1_shapes_identify", "g1_pattern_hots", "g1_clock_oclock_half", "g1_length_units", "g1_money_coins_total", "g1_equal_groups_mul", "g1_pictograph_read"}},
		{code: "G1-ESS-02", grade: 1, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 1 Essential Revision Set 2: Shapes & Core Math", ID: "Revisi Esensial Kelas 1 Paket 2: Bangun & Berhitung"}, templates: []string{"g1_order_numbers_20", "g1_place_value_tens_ones", "g1_compare_numbers_mcq", "g1_add_within_20", "g1_make_10_add", "g1_doubles_within_20", "g1_add_three_numbers", "g1_sub_within_20", "g1_number_bonds_10", "g1_ordinal_position", "g1_shapes_identify", "g1_count_objects_10", "g1_count_to_zero", "g1_number_words_10", "g1_one_more_less", "g1_before_after_20"}},
		{code: "G1-TOP-01", grade: 1, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 1 Top School Year-End Paper (Math-F1)", ID: "Ujian Akhir Tahun Sekolah Unggulan Kelas 1 (Math-F1)"}, templates: []string{"g1_number_words_10", "g1_one_more_less", "g1_sub_within_10_take_away", "g1_add_within_20", "g1_ordinal_position", "g1_order_numbers_20", "g1_place_value_tens_ones", "g1_add_within_100_no_regroup", "g1_sub_within_100_no_regroup", "g1_shapes_sides_corners", "g1_skip_count_5", "g1_clock_oclock_half", "g1_pictograph_compare", "g1_pictograph_story", "g1_missing_addend_20", "g1_hots_draw_diagram"}},
		{code: "G1-TOP-02", grade: 1, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 1 Term Review Challenge Paper (Math-F1B)", ID: "Ujian Latihan Semester Kelas 1 (Math-F1B)"}, templates: []string{"g1_pictograph_read", "g1_length_units", "g1_clock_oclock_half", "g1_money_coins_total", "g1_equal_groups_mul", "g1_skip_count_5", "g1_place_value_tens_ones", "g1_add_within_20", "g1_sub_within_20", "g1_order_numbers_20", "g1_shapes_identify", "g1_add_within_100_no_regroup", "g1_sub_within_100_no_regroup", "g1_missing_addend_20", "g1_missing_subtrahend", "g1_shapes_sides_corners"}},
		{code: "G1-HOTS-01", grade: 1, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 1 HOTS Heuristic Paper (Ages 6–9)", ID: "Kertas HOTS Heuristik Kelas 1 (Usia 6–9)"}, templates: []string{"g1_pattern_hots", "g1_hots_draw_diagram", "g1_hots_act_it_out", "g1_missing_subtrahend", "g1_missing_addend_20", "g1_skip_count_5", "g1_money_coins_total", "g1_ordinal_position", "g1_place_value_tens_ones", "g1_make_10_add", "g1_add_three_numbers", "g1_fact_family_10", "g1_pattern_hots", "g1_hots_draw_diagram", "g1_hots_act_it_out", "g1_missing_subtrahend"}},
		{code: "G1-HOTS-02", grade: 1, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 1 HOTS Visual Patterns & Queues", ID: "Kertas HOTS Kelas 1: Pola & Diagram Antrean"}, templates: []string{"g1_skip_count_5", "g1_equal_groups_mul", "g1_money_coins_total", "g1_pictograph_read", "g1_length_units", "g1_shapes_sides_corners", "g1_add_three_numbers", "g1_doubles_within_20", "g1_make_10_add", "g1_clock_oclock_half", "g1_ordinal_position", "g1_pattern_hots", "g1_hots_draw_diagram", "g1_hots_act_it_out", "g1_missing_addend_20", "g1_missing_subtrahend"}},
		{code: "G2-ESS-01", grade: 2, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 2 Essential Revision: Addition & Multiplication", ID: "Revisi Esensial Kelas 2: Penjumlahan & Perkalian"}, templates: []string{"g2_odd_even_mcq", "g2_place_value_1000", "g2_round_nearest_10", "g2_add_within_1000", "g2_sub_within_1000", "g2_mental_add_tens", "g2_mul_tables_2_5_10", "g2_mul_table_3_4", "g2_div_by_2_5_10", "g2_unit_fraction_mcq", "g2_fraction_shaded", "g2_add_like_fractions", "g2_length_meters_cm", "g2_clock_five_min", "g2_3d_shapes_faces", "g2_scaled_pictograph_key"}},
		{code: "G2-ESS-02", grade: 2, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 2 Essential Revision Set 2: Fractions & Measurement", ID: "Revisi Esensial Kelas 2 Paket 2: Pecahan & Pengukuran"}, templates: []string{"g2_sub_within_1000", "g2_mental_add_tens", "g2_mul_tables_2_5_10", "g2_mul_table_3_4", "g2_div_by_2_5_10", "g2_equal_sharing_div", "g2_fraction_shaded", "g2_fraction_build", "g2_add_like_fractions", "g2_sub_like_fractions", "g2_length_meters_cm", "g2_place_value_1000", "g2_compare_order_1000", "g2_odd_even_mcq", "g2_round_nearest_10", "g2_add_within_1000"}},
		{code: "G2-TOP-01", grade: 2, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 2 Top School Year-End Paper (Math-F2)", ID: "Ujian Akhir Tahun Sekolah Unggulan Kelas 2 (Math-F2)"}, templates: []string{"g2_odd_even_mcq", "g2_compare_order_1000", "g2_add_within_1000", "g2_bar_model_part_whole", "g2_equal_sharing_div", "g2_mul_word_problem", "g2_fraction_build", "g2_sub_like_fractions", "g2_mass_compare_kg", "g2_volume_litres", "g2_bar_model_compare", "g2_missing_factor", "g2_clock_minutes", "g2_money_change", "g2_scaled_pictograph_compare", "g2_two_step_coins"}},
		{code: "G2-TOP-02", grade: 2, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 2 Term Review Challenge Paper (Math-F2B)", ID: "Ujian Latihan Semester Kelas 2 (Math-F2B)"}, templates: []string{"g2_mass_compare_kg", "g2_volume_litres", "g2_clock_five_min", "g2_clock_minutes", "g2_money_change", "g2_two_step_coins", "g2_3d_shapes_faces", "g2_scaled_pictograph", "g2_add_within_1000", "g2_sub_within_1000", "g2_mul_table_3_4", "g2_bar_model_compare", "g2_bar_model_part_whole", "g2_mul_word_problem", "g2_missing_factor", "g2_unit_fraction_mcq"}},
		{code: "G2-HOTS-01", grade: 2, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 2 HOTS Heuristic Paper: Draw Models", ID: "Kertas HOTS Kelas 2: Menggambar Model Batang"}, templates: []string{"g2_hots_make_list", "g2_missing_factor", "g2_two_step_coins", "g1_pattern_hots", "g1_hots_draw_diagram", "g1_hots_act_it_out", "g1_missing_subtrahend", "g2_bar_model_compare", "g2_bar_model_part_whole", "g2_mul_word_problem", "g2_clock_minutes", "g2_money_change", "g2_scaled_pictograph_compare", "g2_scaled_pictograph_missing", "g2_hots_make_list", "g2_two_step_coins"}},
		{code: "G2-HOTS-02", grade: 2, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 2 HOTS Combinations & Two-Step Stories", ID: "Kertas HOTS Kelas 2: Kombinasi & Soal 2 Langkah"}, templates: []string{"g2_scaled_pictograph", "g2_money_change", "g2_clock_minutes", "g2_mul_word_problem", "g2_3d_shapes_faces", "g2_add_like_fractions", "g2_sub_like_fractions", "g2_round_nearest_10", "g2_compare_order_1000", "g2_odd_even_mcq", "g2_equal_sharing_div", "g2_hots_make_list", "g2_bar_model_compare", "g2_bar_model_part_whole", "g2_two_step_coins", "g2_missing_factor"}},
		{code: "G3-ESS-01", grade: 3, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 3 Essential Revision: Area, Division & Fractions", ID: "Revisi Esensial Kelas 3: Luas, Pembagian & Pecahan"}, templates: []string{"g3_place_value_10000", "g3_add_sub_4digit", "g3_round_nearest_100", "g3_mul_6_to_9", "g3_mul_3x1", "g3_div_with_remainder", "g3_equiv_fraction", "g3_fraction_add_input", "g3_simplify_fraction", "g3_km_to_m", "g3_litres_ml_convert", "g3_area_square", "g3_perimeter_square", "g3_area_perimeter_rect", "g3_angle_types_mcq", "g3_bar_chart_read"}},
		{code: "G3-ESS-02", grade: 3, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 3 Essential Revision Set 2: 4-Digit & Metric Units", ID: "Revisi Esensial Kelas 3 Paket 2: 4 Angka & Satuan"}, templates: []string{"g3_mul_3x1", "g3_div_exact_3x1", "g3_div_with_remainder", "g3_equiv_fraction", "g3_fraction_add_input", "g3_simplify_fraction", "g3_sub_related_fractions", "g3_km_to_m", "g3_mass_kg_g", "g3_litres_ml_convert", "g3_area_square", "g3_place_value_10000", "g3_round_nearest_100", "g3_add_sub_4digit", "g3_sub_4digit", "g3_mul_6_to_9"}},
		{code: "G3-TOP-01", grade: 3, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 3 Top School Year-End Paper (Math-I1)", ID: "Ujian Akhir Tahun Sekolah Unggulan Kelas 3 (Math-I1)"}, templates: []string{"g3_place_value_10000", "g3_mul_6_to_9", "g3_money_add_sub", "g3_area_square", "g3_parallel_perp_mcq", "g3_bar_chart_horizontal", "g3_sub_4digit", "g3_div_exact_3x1", "g3_two_step_mul_div", "g3_compare_unlike_frac_mcq", "g3_sub_related_fractions", "g3_elapsed_hours_mins", "g3_mass_kg_g", "g3_bar_chart_compare", "g3_perimeter_from_area", "g3_hots_draw_diagram"}},
		{code: "G3-TOP-02", grade: 3, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 3 Term Review Challenge Paper (Math-I1B)", ID: "Ujian Latihan Semester Kelas 3 (Math-I1B)"}, templates: []string{"g3_elapsed_hours_mins", "g3_money_add_sub", "g3_angle_types_mcq", "g3_parallel_perp_mcq", "g3_bar_chart_read", "g3_multiple_mcq", "g3_div_with_remainder", "g3_mul_3x1", "g3_sub_4digit", "g3_round_nearest_100", "g3_simplify_fraction", "g3_area_perimeter_rect", "g3_perimeter_square", "g3_perimeter_from_area", "g3_two_step_mul_div", "g3_compare_unlike_frac_mcq"}},
		{code: "G3-HOTS-01", grade: 3, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 3 HOTS Heuristic Paper (Ages 8–11)", ID: "Kertas HOTS Heuristik Kelas 3 (Usia 8–11)"}, templates: []string{"g3_hots_draw_diagram", "g3_hots_simplify", "g3_hots_sum_diff", "g3_perimeter_from_area", "g3_multiple_mcq", "g2_hots_make_list", "g2_two_step_coins", "g2_missing_factor", "g3_two_step_mul_div", "g3_elapsed_hours_mins", "g3_mass_kg_g", "g3_money_add_sub", "g2_bar_model_compare", "g3_div_with_remainder", "g3_area_perimeter_rect", "g3_compare_unlike_frac_mcq"}},
		{code: "G3-HOTS-02", grade: 3, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 3 HOTS Intervals, Sums & Angles", ID: "Kertas HOTS Kelas 3: Jarak Tiang, Pola & Sudut"}, templates: []string{"g3_multiple_mcq", "g3_elapsed_hours_mins", "g3_bar_chart_read", "g3_div_with_remainder", "g3_compare_unlike_frac_mcq", "g3_area_perimeter_rect", "g3_parallel_perp_mcq", "g3_angle_types_mcq", "g3_money_add_sub", "g3_litres_ml_convert", "g3_sub_related_fractions", "g3_hots_sum_diff", "g3_hots_draw_diagram", "g3_hots_simplify", "g3_perimeter_from_area", "g3_two_step_mul_div"}},
		{code: "G4-ESS-01", grade: 4, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 4 Essential Revision: LCM, Decimals & Fractions", ID: "Revisi Esensial Kelas 4: KPK, Desimal & Pecahan"}, templates: []string{"g4_place_value_100k", "g4_round_nearest_1000", "g4_lcm_gcf", "g4_mul_2digit", "g4_mul_4x1", "g4_order_ops_basic", "g4_mixed_to_improper", "g4_add_mixed_numbers", "g4_fraction_of_set", "g4_decimal_place_value", "g4_decimal_add_sub", "g4_decimal_round_tenth", "g4_24hour_clock", "g4_composite_rect_area", "g4_angles_triangle_mcq", "g4_bar_chart_diff"}},
		{code: "G4-ESS-02", grade: 4, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 4 Essential Revision Set 2: Primes & Mixed Numbers", ID: "Revisi Esensial Kelas 4 Paket 2: Prima & Pecahan Campuran"}, templates: []string{"g4_prime_composite_mcq", "g4_mul_2digit", "g4_mul_4x1", "g4_order_ops_basic", "g4_mixed_to_improper", "g4_improper_to_mixed", "g4_add_mixed_numbers", "g4_fraction_of_set", "g4_decimal_place_value", "g4_decimal_add_sub", "g4_decimal_sub", "g4_place_value_100k", "g4_round_nearest_1000", "g4_lcm_gcf", "g4_gcf_two_numbers", "g4_common_factors_count"}},
		{code: "G4-TOP-01", grade: 4, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 4 Top School Year-End Paper (Math-I2)", ID: "Ujian Akhir Tahun Sekolah Unggulan Kelas 4 (Math-I2)"}, templates: []string{"g4_place_value_100k", "g4_decimal_place_value", "g4_24hour_clock", "g4_prime_composite_mcq", "g4_gcf_two_numbers", "g4_order_ops_basic", "g4_improper_to_mixed", "g4_fraction_of_set", "g4_decimal_sub", "g4_straight_line_angle", "g4_right_angle_missing", "g4_symmetry_lines_mcq", "g4_bar_chart_diff", "g4_challenging_remainder", "g4_decimal_div_whole", "g4_work_backwards_hots"}},
		{code: "G4-TOP-02", grade: 4, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 4 Term Review Challenge Paper (Math-I2B)", ID: "Ujian Latihan Semester Kelas 4 (Math-I2B)"}, templates: []string{"g4_composite_rect_area", "g4_angles_triangle_mcq", "g4_straight_line_angle", "g4_right_angle_missing", "g4_symmetry_lines_mcq", "g4_bar_chart_diff", "g4_mul_2digit", "g4_order_ops_basic", "g4_add_mixed_numbers", "g4_fraction_of_set", "g4_lcm_gcf", "g4_decimal_round_tenth", "g4_decimal_mul_10", "g4_decimal_div_whole", "g4_challenging_remainder", "g4_24hour_clock"}},
		{code: "G4-HOTS-01", grade: 4, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 4 HOTS Heuristic Paper: Work Backwards", ID: "Kertas HOTS Kelas 4: Strategi Bekerja Mundur"}, templates: []string{"g4_work_backwards_hots", "g4_hots_guess_check", "g4_hots_make_list", "g4_challenging_remainder", "g3_hots_draw_diagram", "g3_hots_simplify", "g3_hots_sum_diff", "g3_perimeter_from_area", "g3_multiple_mcq", "g4_fraction_of_set", "g4_decimal_div_whole", "g4_decimal_mul_10", "g4_lcm_gcf", "g4_order_ops_basic", "g4_composite_rect_area", "g4_angles_triangle_mcq"}},
		{code: "G4-HOTS-02", grade: 4, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 4 HOTS Guess & Check & Ordered Lists", ID: "Kertas HOTS Kelas 4: Tebak & Periksa serta Daftar"}, templates: []string{"g4_bar_chart_diff", "g4_decimal_div_whole", "g4_common_factors_count", "g4_prime_composite_mcq", "g4_straight_line_angle", "g4_right_angle_missing", "g4_angles_triangle_mcq", "g4_symmetry_lines_mcq", "g4_24hour_clock", "g4_improper_to_mixed", "g4_fraction_of_set", "g4_work_backwards_hots", "g4_hots_make_list", "g4_hots_guess_check", "g4_challenging_remainder", "g4_composite_rect_area"}},
		{code: "G5-ESS-01", grade: 5, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 5 Essential Revision: Percentage, Ratio & Volume", ID: "Revisi Esensial Kelas 5: Persentase, Rasio & Volume"}, templates: []string{"g5_millions_place_value", "g5_order_ops_brackets", "g5_dec_mul_pow10", "g5_fraction_add_unlike", "g5_mul_fraction_whole", "g5_frac_to_percent", "g5_percent_of_quantity", "g5_percentage_discount", "g5_equiv_ratio_missing", "g5_unit_rate_cost", "g5_ratio_word_problem", "g5_triangle_area", "g5_volume_cuboid", "g5_angles_at_point", "g5_average_mean", "g5_average_total"}},
		{code: "G5-ESS-02", grade: 5, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 5 Essential Revision Set 2: Millions & Fractions", ID: "Revisi Esensial Kelas 5 Paket 2: Jutaan & Pecahan"}, templates: []string{"g5_mul_two_fractions", "g5_dec_mul_pow10", "g5_dec_div_pow10", "g5_frac_to_percent", "g5_percent_of_quantity", "g5_equiv_ratio_missing", "g5_ratio_simplify_mcq", "g5_unit_rate_cost", "g5_triangle_area", "g5_volume_cuboid", "g5_cube_volume", "g5_millions_place_value", "g5_order_ops_brackets", "g5_fraction_add_unlike", "g5_sub_unlike_fractions", "g5_mul_fraction_whole"}},
		{code: "G5-TOP-01", grade: 5, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 5 Top School Year-End Paper (Math-A1)", ID: "Ujian Akhir Tahun Sekolah Unggulan Kelas 5 (Math-A1)"}, templates: []string{"g5_millions_place_value", "g5_dec_mul_pow10", "g5_order_ops_brackets", "g5_dec_div_pow10", "g5_sub_unlike_fractions", "g5_mul_two_fractions", "g5_ratio_simplify_mcq", "g5_cube_volume", "g5_quad_properties_mcq", "g5_vertically_opp_angle", "g5_percent_tax_total", "g5_percentage_increase", "g5_three_part_ratio", "g5_unit_conversion_rate", "g5_average_find_missing", "g5_hots_simplify"}},
		{code: "G5-TOP-02", grade: 5, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 5 Term Review Challenge Paper (Math-A1B)", ID: "Ujian Latihan Semester Kelas 5 (Math-A1B)"}, templates: []string{"g5_unit_conversion_rate", "g5_vertically_opp_angle", "g5_angles_at_point", "g5_quad_properties_mcq", "g5_average_mean", "g5_average_total", "g5_average_find_missing", "g5_order_ops_brackets", "g5_mul_two_fractions", "g5_sub_unlike_fractions", "g5_volume_cuboid", "g5_percentage_discount", "g5_percentage_increase", "g5_percent_tax_total", "g5_ratio_word_problem", "g5_three_part_ratio"}},
		{code: "G5-HOTS-01", grade: 5, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 5 HOTS Heuristic Paper: Ratio & Models", ID: "Kertas HOTS Kelas 5: Rasio & Model Batang"}, templates: []string{"g5_hots_act_it_out", "g5_hots_simplify", "g5_average_find_missing", "g5_average_total", "g4_work_backwards_hots", "g4_hots_guess_check", "g4_hots_make_list", "g4_challenging_remainder", "g5_ratio_word_problem", "g5_three_part_ratio", "g5_percentage_discount", "g5_percentage_increase", "g5_percent_tax_total", "g5_unit_conversion_rate", "g5_unit_rate_cost", "g5_order_ops_brackets"}},
		{code: "G5-HOTS-02", grade: 5, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 5 HOTS Transfers, Handshakes & Averages", ID: "Kertas HOTS Kelas 5: Perpindahan & Rata-rata"}, templates: []string{"g5_average_total", "g5_percent_tax_total", "g5_percentage_increase", "g5_unit_conversion_rate", "g5_angles_at_point", "g5_vertically_opp_angle", "g5_quad_properties_mcq", "g5_cube_volume", "g5_triangle_area", "g5_dec_div_pow10", "g5_order_ops_brackets", "g5_hots_act_it_out", "g5_hots_simplify", "g5_three_part_ratio", "g5_ratio_word_problem", "g5_average_find_missing"}},
		{code: "G6-ESS-01", grade: 6, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 6 Essential Revision: Algebra, Speed & Circles", ID: "Revisi Esensial Kelas 6: Aljabar, Kecepatan & Lingkaran"}, templates: []string{"g6_algebra_evaluate", "g6_algebra_simplify_mcq", "g6_algebra_linear", "g6_div_whole_by_frac", "g6_fraction_divide", "g6_percent_increase", "g6_speed_find_distance", "g6_speed_distance_time", "g6_circle_diameter_radius", "g6_circle_circumference", "g6_circle_area", "g6_3d_nets_mcq", "g6_coord_grid", "g6_quad_angles", "g6_pie_chart_read", "g6_probability_g6"}},
		{code: "G6-ESS-02", grade: 6, category: CategoryEssential, title: mathengine.LocaleText{EN: "Grade 6 Essential Revision Set 2: Fractions & Pie Charts", ID: "Revisi Esensial Kelas 6 Paket 2: Pecahan & Diagram Lingkaran"}, templates: []string{"g6_div_whole_by_frac", "g6_percent_increase", "g6_percent_change", "g6_speed_find_distance", "g6_speed_distance_time", "g6_speed_time_mcq", "g6_circle_diameter_radius", "g6_circle_circumference", "g6_circle_area", "g6_3d_nets_mcq", "g6_pie_chart_read", "g6_algebra_simplify_mcq", "g6_algebra_evaluate", "g6_algebra_linear", "g6_algebra_two_step", "g6_fraction_divide"}},
		{code: "G6-TOP-01", grade: 6, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 6 Final Exam Mock Paper (Math-M1)", ID: "Tryout Ujian Akhir SD Kelas 6 (Math-M1)"}, templates: []string{"g6_circle_diameter_radius", "g6_algebra_evaluate", "g6_div_whole_by_frac", "g6_coord_grid", "g6_probability_g6", "g6_algebra_two_step", "g6_algebra_word_problem", "g6_percent_change", "g6_speed_time_mcq", "g6_speed_average_trip", "g6_semicircle_perimeter", "g6_quarter_circle_area", "g6_composite_angles", "g6_water_tank_height", "g6_average_word_problem", "g6_supposition_hots"}},
		{code: "G6-TOP-02", grade: 6, category: CategoryTopSchool, title: mathengine.LocaleText{EN: "Grade 6 Final Exam Mock Paper 2 (Math-M2)", ID: "Tryout Ujian Akhir SD Kelas 6 Paket 2 (Math-M2)"}, templates: []string{"g6_water_tank_height", "g6_semicircle_perimeter", "g6_quarter_circle_area", "g6_composite_angles", "g6_pie_chart_read", "g6_algebra_two_step", "g6_fraction_divide", "g6_circle_area", "g6_percent_change", "g6_3d_nets_mcq", "g6_speed_distance_time", "g6_algebra_word_problem", "g6_ratio_before_after", "g6_percent_discount_orig", "g6_speed_average_trip", "g6_speed_meeting_time"}},
		{code: "G6-HOTS-01", grade: 6, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 6 HOTS Heuristic Paper: Supposition Method", ID: "Kertas HOTS Kelas 6: Metode Pengandaian"}, templates: []string{"g6_supposition_hots", "g6_hots_draw_models", "g6_hots_look_patterns", "g6_hots_work_backwards", "g6_percent_discount_orig", "g6_composite_circle", "g6_ratio_before_after", "g6_ratio_age_diff", "g6_speed_meeting_time", "g5_hots_act_it_out", "g5_hots_simplify", "g5_average_find_missing", "g6_algebra_word_problem", "g6_water_tank_height", "g6_speed_average_trip", "g6_percent_change"}},
		{code: "G6-HOTS-02", grade: 6, category: CategoryHOTS, title: mathengine.LocaleText{EN: "Grade 6 HOTS Before-After, Speed & Patterns", ID: "Kertas HOTS Kelas 6: Sebelum-Sesudah, Kecepatan & Pola"}, templates: []string{"g6_ratio_before_after", "g6_percent_discount_orig", "g6_speed_meeting_time", "g6_speed_average_trip", "g6_water_tank_height", "g6_semicircle_perimeter", "g6_quarter_circle_area", "g6_composite_angles", "g6_algebra_word_problem", "g6_pie_chart_read", "g6_3d_nets_mcq", "g6_supposition_hots", "g6_hots_draw_models", "g6_hots_look_patterns", "g6_hots_work_backwards", "g6_ratio_age_diff"}},
	}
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

// resolve returns the caller, a ctx carrying their timezone, and the locale. Attempt-changing
// calls (open/save/submit) require a student account.
func (h *Handler) resolve(ctx context.Context, in AuthIn, mutating bool) (auth.Principal, context.Context, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	if h.authSvc == nil {
		p := auth.Principal{ID: "demo-pilot1", Role: auth.RoleStudent, Timezone: DefaultTimezone}
		return p, WithTimezone(ctx, p.Timezone), locale, nil
	}
	tok := reqguard.Token(in.CookieAccess, in.Authorization)
	if tok == "" {
		return auth.Principal{}, ctx, locale, auth.ErrInvalidCredentials
	}
	p, err := h.authSvc.ResolvePrincipal(ctx, tok)
	if err != nil {
		return auth.Principal{}, ctx, locale, auth.ErrInvalidCredentials
	}
	if mutating && p.Role != auth.RoleStudent {
		return auth.Principal{}, ctx, locale, auth.ErrForbidden
	}
	tz := p.Timezone
	if tz == "" {
		tz = DefaultTimezone
	}
	return *p, WithTimezone(ctx, tz), locale, nil
}

// toHTTPError maps service errors to responses without echoing internal (e.g. database) errors.
func toHTTPError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		return huma.Error401Unauthorized("authentication required")
	case errors.Is(err, auth.ErrForbidden):
		return huma.Error403Forbidden("student account required")
	case errors.Is(err, ErrAnswerKeyLocked):
		return huma.Error403Forbidden(err.Error())
	case errors.Is(err, ErrPaperNotFound):
		return huma.Error404NotFound(err.Error())
	case errors.Is(err, reqguard.ErrInvalidAnswers):
		return huma.Error400BadRequest(err.Error())
	case errors.Is(err, ErrRewardUnavailable):
		slog.WarnContext(ctx, "astroquiz reward credit failed", "err", err)
		return huma.Error503ServiceUnavailable(ErrRewardUnavailable.Error())
	default:
		slog.ErrorContext(ctx, "astroquiz request failed", "err", err)
		return huma.Error500InternalServerError("internal error")
	}
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-list",
		Method:      http.MethodGet,
		Path:        "/api/v1/astro-quiz/papers",
		Summary:     "List AstroQuiz papers across Essential, Top School, and HOTS categories",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Grade    int    `query:"grade" default:"1"`
		Category string `query:"category" default:"ALL"`
	}) (*struct {
		Body struct {
			Papers                   []PaperSummary `json:"papers"`
			SupplyPodClaimedThisWeek bool           `json:"supplyPodClaimedThisWeek"`
		}
	}, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, false)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		id := p.ID
		papers, claimed, err := h.svc.ListPapers(ctx, id, in.Grade, in.Category, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		out := &struct {
			Body struct {
				Papers                   []PaperSummary `json:"papers"`
				SupplyPodClaimedThisWeek bool           `json:"supplyPodClaimedThisWeek"`
			}
		}{}
		out.Body.Papers = papers
		out.Body.SupplyPodClaimedThisWeek = claimed
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-open",
		Method:      http.MethodGet,
		Path:        "/api/v1/astro-quiz/papers/{code}",
		Summary:     "Open or resume an AstroQuiz paper attempt",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
	}) (*struct{ Body PaperAttemptView }, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		id := p.ID
		view, err := h.svc.OpenPaper(ctx, id, in.Code, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body PaperAttemptView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-save",
		Method:      http.MethodPost,
		Path:        "/api/v1/astro-quiz/papers/{code}/save",
		Summary:     "Save in-progress AstroQuiz answers and elapsed timer",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
		Body struct {
			ElapsedSec int                       `json:"elapsedSec"`
			Drafts     map[int]map[string]string `json:"drafts"`
		}
	}) (*struct{ Body PaperAttemptView }, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		id := p.ID
		view, err := h.svc.SavePaper(ctx, id, in.Code, locale, in.Body.ElapsedSec, in.Body.Drafts)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body PaperAttemptView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/astro-quiz/papers/{code}/submit",
		Summary:     "Submit full AstroQuiz paper to reveal solutions and claim Weekly Supply Pod",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
		Body struct {
			ElapsedSec int                       `json:"elapsedSec"`
			Drafts     map[int]map[string]string `json:"drafts"`
		}
	}) (*struct{ Body PaperAttemptView }, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		id := p.ID
		view, err := h.svc.SubmitPaper(ctx, id, in.Code, locale, in.Body.ElapsedSec, in.Body.Drafts)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body PaperAttemptView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-retake",
		Method:      http.MethodPost,
		Path:        "/api/v1/astro-quiz/papers/{code}/retake",
		Summary:     "Start a new attempt for a previously submitted AstroQuiz paper",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code string `path:"code"`
	}) (*struct{ Body PaperAttemptView }, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, true)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		view, err := h.svc.RetakePaper(ctx, p.ID, in.Code, locale)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body PaperAttemptView }{Body: view}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "astroquiz-print",
		Method:      http.MethodGet,
		Path:        "/api/v1/astro-quiz/papers/{code}/print",
		Summary:     "Get ink-friendly A4 printable payload for an AstroQuiz paper",
		Tags:        []string{"AstroQuiz"},
		Security:    authSecurity,
	}, func(ctx context.Context, in *struct {
		AuthIn
		Code       string `path:"code"`
		IncludeKey bool   `query:"includeKey" default:"false"`
	}) (*struct{ Body PrintablePaper }, error) {
		p, ctx, locale, err := h.resolve(ctx, in.AuthIn, false)
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		if p.Role == auth.RoleParent && p.SessionLocked {
			return nil, huma.Error403Forbidden("parent session locked; reauthentication required")
		}
		id := p.ID
		view, err := h.svc.GetPrintablePaper(ctx, id, in.Code, locale, in.IncludeKey,
			auth.HasAllowedRole(p.Role, auth.RoleParent, auth.RoleTeacher, auth.RoleSchoolAdmin, auth.RoleAdmin, auth.RoleContentEditor))
		if err != nil {
			return nil, toHTTPError(ctx, err)
		}
		return &struct{ Body PrintablePaper }{Body: view}, nil
	})
}
