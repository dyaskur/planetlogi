package training

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
)

const (
	DifficultyAll       = "all"
	DifficultyEasy      = "easy"
	DifficultyMedium    = "medium"
	DifficultyHard      = "hard"
	DifficultyChallenge = "challenge"

	SpeedDrill2MinSec          = 120
	SpeedDrill5MinSec          = 300
	SpeedDrillMaxPauses        = 3
	SpeedDrillMaxSinglePause   = 30 * time.Minute
	SpeedDrillQuestionsFor2Min = 25
	SpeedDrillQuestionsFor5Min = 50

	SpeedDrillStatusActive    = "ACTIVE"
	SpeedDrillStatusPaused    = "PAUSED"
	SpeedDrillStatusCompleted = "COMPLETED"
	SpeedDrillStatusExpired   = "EXPIRED"

	WeeklyGoalTypeQuestions  = "QUESTIONS"
	WeeklyGoalTypeActiveDays = "ACTIVE_DAYS"
	DefaultWeeklyGoalTarget  = 30
	MinWeeklyQuestionsTarget = 5
	MaxWeeklyQuestionsTarget = 500
	MinWeeklyActiveDays      = 1
	MaxWeeklyActiveDays      = 7

	WeeklySourceDailyOrbit = "DAILY_ORBIT"
	WeeklySourceTraining   = "TRAINING"
	WeeklySourceSpeedDrill = "SPEED_DRILL"
)

var (
	ErrInvalidDifficulty     = errors.New("difficulty must be one of all, easy, medium, hard, challenge")
	ErrInvalidDrillDuration  = errors.New("speed drill duration must be 120 or 300 seconds")
	ErrSpeedDrillNotFound    = errors.New("speed drill not found")
	ErrSpeedDrillPaused      = errors.New("speed drill is paused; resume before submitting")
	ErrSpeedDrillNotActive   = errors.New("speed drill is not active")
	ErrSpeedDrillNotPaused   = errors.New("speed drill is not paused")
	ErrSpeedDrillFinished    = errors.New("speed drill already finished")
	ErrSpeedDrillExpired     = errors.New("speed drill deadline has passed")
	ErrSpeedDrillPauseLimit  = errors.New("maximum pause limit reached")
	ErrQuestionAlreadyLocked = errors.New("question already answered")
	ErrInvalidQuestionIndex  = errors.New("question index out of range")
	ErrInvalidWeeklyGoal     = errors.New("invalid weekly practice goal")
	ErrSessionNotFound       = errors.New("practice session not found")
	ErrSkillNotFound         = errors.New("skill not found")
)

// NormalizeDifficultyFilter validates and normalizes a difficulty tier filter.
func NormalizeDifficultyFilter(raw string) (string, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case "", DifficultyAll:
		return DifficultyAll, nil
	case DifficultyEasy, DifficultyMedium, DifficultyHard, DifficultyChallenge:
		return v, nil
	default:
		return "", ErrInvalidDifficulty
	}
}

// MatchesDifficulty maps 1..5 skill difficulty values to curated filter tiers.
func MatchesDifficulty(difficulty int, filter string) bool {
	switch filter {
	case "", DifficultyAll:
		return true
	case DifficultyEasy:
		return difficulty <= 2
	case DifficultyMedium:
		return difficulty == 3
	case DifficultyHard:
		return difficulty == 4
	case DifficultyChallenge:
		return difficulty >= 5
	default:
		return false
	}
}

// BookmarkResponse reports updated bookmark state for a practice or drill session.
type BookmarkResponse struct {
	SessionID         string `json:"sessionId"`
	QuestionIndex     int    `json:"questionIndex"`
	Bookmarked        bool   `json:"bookmarked"`
	BookmarkedIndexes []int  `json:"bookmarkedIndexes"`
}

// PracticeReviewItem represents a question in post-session review.
// WorkedSolution and SubmittedAnswer are populated strictly only for answered items
// so unsubmitted answers are never leaked before submission.
type PracticeReviewItem struct {
	QuestionIndex   int                         `json:"questionIndex"`
	Question        mathengine.RenderedQuestion `json:"question"`
	Bookmarked      bool                        `json:"bookmarked"`
	Answered        bool                        `json:"answered"`
	IsCorrect       *bool                       `json:"isCorrect,omitempty"`
	SubmittedAnswer map[string]string           `json:"submittedAnswer,omitempty"`
	WorkedSolution  *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

// PracticeReviewView holds the full review payload for a practice session.
type PracticeReviewView struct {
	SessionID         string               `json:"sessionId"`
	SkillCode         string               `json:"skillCode"`
	SkillName         string               `json:"skillName"`
	Answered          int                  `json:"answered"`
	Correct           int                  `json:"correct"`
	StarsEarned       int                  `json:"starsEarned"`
	TotalQuestions    int                  `json:"totalQuestions"`
	BookmarkedIndexes []int                `json:"bookmarkedIndexes"`
	Items             []PracticeReviewItem `json:"items"`
}

// SpeedDrillItemSpec freezes the exact generator version and seed for server-side grading.
type SpeedDrillItemSpec struct {
	Index            int    `json:"index"`
	SkillCode        string `json:"skillCode"`
	TemplateCode     string `json:"templateCode"`
	GeneratorVersion int    `json:"generatorVersion"`
	Seed             int64  `json:"seed"`
}

// SpeedDrillAnswerRecord stores a server-graded sprint answer.
type SpeedDrillAnswerRecord struct {
	Submitted   map[string]string `json:"submitted"`
	IsCorrect   bool              `json:"isCorrect"`
	SubmittedAt time.Time         `json:"submittedAt"`
}

type speedDrillState struct {
	id               string
	studentID        string
	grade            int
	curriculum       string
	difficultyFilter string
	skillCode        string
	durationSec      int
	status           string
	items            []SpeedDrillItemSpec
	answers          map[int]SpeedDrillAnswerRecord
	bookmarks        map[int]bool
	startedAt        time.Time
	pausedAt         *time.Time
	pauseCount       int
	elapsedPausedSec int
	deadlineAt       time.Time
	submittedAt      *time.Time
	totalAnswered    int
	correctCount     int
}

// SpeedDrillReviewItem describes a single sprint question in the post-drill review.
type SpeedDrillReviewItem struct {
	QuestionIndex   int                         `json:"questionIndex"`
	Question        mathengine.RenderedQuestion `json:"question"`
	Bookmarked      bool                        `json:"bookmarked"`
	Answered        bool                        `json:"answered"`
	IsCorrect       *bool                       `json:"isCorrect,omitempty"`
	SubmittedAnswer map[string]string           `json:"submittedAnswer,omitempty"`
	WorkedSolution  *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

// SpeedDrillView is the server-authoritative client representation of a timed speed drill.
type SpeedDrillView struct {
	DrillID           string                        `json:"drillId"`
	Grade             int                           `json:"grade"`
	Curriculum        string                        `json:"curriculum"`
	DifficultyFilter  string                        `json:"difficultyFilter"`
	SkillCode         string                        `json:"skillCode,omitempty"`
	Status            string                        `json:"status"`
	DurationSec       int                           `json:"durationSec"`
	RemainingSec      int                           `json:"remainingSec"`
	ElapsedSec        int                           `json:"elapsedSec"`
	ServerNow         string                        `json:"serverNow"`
	StartedAt         string                        `json:"startedAt"`
	DeadlineAt        string                        `json:"deadlineAt"`
	PausedAt          *string                       `json:"pausedAt,omitempty"`
	SubmittedAt       *string                       `json:"submittedAt,omitempty"`
	PauseCount        int                           `json:"pauseCount"`
	MaxPauses         int                           `json:"maxPauses"`
	TotalQuestions    int                           `json:"totalQuestions"`
	TotalAnswered     int                           `json:"totalAnswered"`
	CorrectCount      int                           `json:"correctCount"`
	AccuracyPct       int                           `json:"accuracyPct"`
	QuestionsPerMin   float64                       `json:"questionsPerMin"`
	AnsweredIndexes   []int                         `json:"answeredIndexes"`
	CorrectIndexes    []int                         `json:"correctIndexes"`
	BookmarkedIndexes []int                         `json:"bookmarkedIndexes"`
	Questions         []mathengine.RenderedQuestion `json:"questions"`
	ReviewItems       []SpeedDrillReviewItem        `json:"reviewItems,omitempty"`
}

// SpeedDrillAnswerResponse summarizes a single server-graded sprint answer submission.
type SpeedDrillAnswerResponse struct {
	DrillID       string            `json:"drillId"`
	QuestionIndex int               `json:"questionIndex"`
	IsCorrect     bool              `json:"isCorrect"`
	CorrectAnswer map[string]string `json:"correctAnswers"`
	Status        string            `json:"status"`
	RemainingSec  int               `json:"remainingSec"`
	ServerNow     string            `json:"serverNow"`
	TotalAnswered int               `json:"totalAnswered"`
	CorrectCount  int               `json:"correctCount"`
}

// WeeklyGoalDayEntry represents one day in the student's Monday-Sunday ISO week.
type WeeklyGoalDayEntry struct {
	Date            string `json:"date"`
	QuestionsSolved int    `json:"questionsSolved"`
	Active          bool   `json:"active"`
}

// WeeklyGoalView exposes the student's configurable weekly practice goal and live progress.
type WeeklyGoalView struct {
	WeekStartDate           string               `json:"weekStartDate"`
	WeekEndDate             string               `json:"weekEndDate"`
	LocalDate               string               `json:"localDate"`
	Timezone                string               `json:"timezone"`
	GoalType                string               `json:"goalType"`
	TargetValue             int                  `json:"targetValue"`
	CurrentValue            int                  `json:"currentValue"`
	ProgressPct             int                  `json:"progressPct"`
	IsCompleted             bool                 `json:"isCompleted"`
	QuestionsSolvedThisWeek int                  `json:"questionsSolvedThisWeek"`
	ActiveDaysThisWeek      int                  `json:"activeDaysThisWeek"`
	DailyOrbitQuestions     int                  `json:"dailyOrbitQuestions"`
	TrainingQuestions       int                  `json:"trainingQuestions"`
	SpeedDrillQuestions     int                  `json:"speedDrillQuestions"`
	UpdatedByRole           string               `json:"updatedByRole"`
	UpdatedAt               string               `json:"updatedAt,omitempty"`
	Days                    []WeeklyGoalDayEntry `json:"days"`
}

type weeklyGoalConfig struct {
	goalType      string
	targetValue   int
	updatedByRole string
	updatedAt     time.Time
}

type weeklyDayRecord struct {
	questionsSolved     int
	dailyOrbitQuestions int
	trainingQuestions   int
	speedDrillQuestions int
}

func sortedTrueIndexes(m map[int]bool) []int {
	if len(m) == 0 {
		return []int{}
	}
	out := make([]int, 0, len(m))
	for idx, v := range m {
		if v {
			out = append(out, idx)
		}
	}
	sort.Ints(out)
	return out
}

func cloneStringMap(in map[string]string) map[string]string {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string]string, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func (s *Service) nextSequence() int64 {
	return s.nextSeq.Add(1)
}

// SetStudentTimezone records a student's configured timezone for in-memory weekly goal bucketing.
func (s *Service) SetStudentTimezone(studentID, tz string) {
	tz = strings.TrimSpace(tz)
	if studentID == "" || tz == "" {
		return
	}
	s.mu.Lock()
	if s.studentTimezones == nil {
		s.studentTimezones = make(map[string]string)
	}
	s.studentTimezones[studentID] = tz
	s.mu.Unlock()
}

// SetStudentTimezoneLookup registers an authoritative resolver (e.g., auth.Service.LookupStudentTimezone)
// so cold in-memory parent requests resolve a child's real configured timezone.
func (s *Service) SetStudentTimezoneLookup(fn func(ctx context.Context, studentID string) string) {
	s.mu.Lock()
	s.studentTZLookup = fn
	s.mu.Unlock()
}

func isValidIANATZ(tz string) bool {
	if tz == "" {
		return false
	}
	_, err := time.LoadLocation(tz)
	return err == nil
}

func (s *Service) resolveStudentTimezoneMemory(ctx context.Context, studentID, fallbackTZ string) string {
	if tz := strings.TrimSpace(fallbackTZ); isValidIANATZ(tz) {
		return tz
	}
	s.mu.Lock()
	lookup := s.studentTZLookup
	s.mu.Unlock()
	if lookup != nil {
		if tz := strings.TrimSpace(lookup(ctx, studentID)); isValidIANATZ(tz) {
			return tz
		}
	}
	s.mu.Lock()
	var cached string
	if s.studentTimezones != nil {
		cached = strings.TrimSpace(s.studentTimezones[studentID])
	}
	s.mu.Unlock()
	if isValidIANATZ(cached) {
		return cached
	}
	return "Asia/Jakarta"
}

func (s *Service) lockMemoryForCtx(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.beforeMemLock != nil {
		s.beforeMemLock()
	}
	s.mu.Lock()
	if err := ctx.Err(); err != nil {
		s.mu.Unlock()
		return err
	}
	return nil
}

// TogglePracticeBookmark toggles a review flag on one question of a practice session.
func (s *Service) TogglePracticeBookmark(ctx context.Context, studentID, sessionID string, questionIndex int, bookmarked bool) (BookmarkResponse, error) {
	if err := ctx.Err(); err != nil {
		return BookmarkResponse{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return BookmarkResponse{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		sess, err := s.loadSessionPG(ctx, tx, sessionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return BookmarkResponse{}, ErrSessionNotFound
		}
		if err != nil {
			return BookmarkResponse{}, fmt.Errorf("load practice session: %w", err)
		}
		if sess == nil || sess.studentID != studentID {
			return BookmarkResponse{}, ErrSessionNotFound
		}
		if questionIndex < 1 || questionIndex > len(sess.seeds) {
			return BookmarkResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(sess.seeds))
		}
		if sess.bookmarked == nil {
			sess.bookmarked = make(map[int]bool)
		}
		if bookmarked {
			sess.bookmarked[questionIndex] = true
		} else {
			delete(sess.bookmarked, questionIndex)
		}
		bookmarkedRaw, err := json.Marshal(sess.bookmarked)
		if err != nil {
			return BookmarkResponse{}, err
		}
		if _, err := tx.Exec(ctx, `UPDATE training_practice_sessions
			SET answered = jsonb_set(COALESCE(answered, '{}'::jsonb), '{bookmarked}', $2::jsonb, true)
			WHERE id = $1`, sessionID, bookmarkedRaw); err != nil {
			return BookmarkResponse{}, fmt.Errorf("persist practice bookmark: %w", err)
		}
		if err := tx.Commit(ctx); err != nil {
			return BookmarkResponse{}, err
		}
		return BookmarkResponse{
			SessionID:         sess.sessionID,
			QuestionIndex:     questionIndex,
			Bookmarked:        bookmarked,
			BookmarkedIndexes: sortedTrueIndexes(sess.bookmarked),
		}, nil
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return BookmarkResponse{}, err
	}
	defer s.mu.Unlock()

	sess := s.sessions[sessionID]
	if sess == nil || sess.studentID != studentID {
		return BookmarkResponse{}, ErrSessionNotFound
	}
	if questionIndex < 1 || questionIndex > len(sess.seeds) {
		return BookmarkResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(sess.seeds))
	}
	if sess.bookmarked == nil {
		sess.bookmarked = make(map[int]bool)
	}
	if bookmarked {
		sess.bookmarked[questionIndex] = true
	} else {
		delete(sess.bookmarked, questionIndex)
	}
	return BookmarkResponse{
		SessionID:         sess.sessionID,
		QuestionIndex:     questionIndex,
		Bookmarked:        bookmarked,
		BookmarkedIndexes: sortedTrueIndexes(sess.bookmarked),
	}, nil
}

// GetPracticeReview returns the review view for a practice session without leaking
// answers or worked solutions for questions the student has not yet submitted.
func (s *Service) GetPracticeReview(ctx context.Context, studentID, sessionID, locale string) (PracticeReviewView, error) {
	if err := ctx.Err(); err != nil {
		return PracticeReviewView{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	var sess *activePractice
	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return PracticeReviewView{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		sess, err = s.loadSessionPG(ctx, tx, sessionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return PracticeReviewView{}, ErrSessionNotFound
		}
		if err != nil {
			return PracticeReviewView{}, fmt.Errorf("load practice session: %w", err)
		}
		if sess == nil || sess.studentID != studentID {
			return PracticeReviewView{}, ErrSessionNotFound
		}
		return s.buildPracticeReviewView(sess, locale)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return PracticeReviewView{}, err
	}
	defer s.mu.Unlock()
	sess = s.sessions[sessionID]
	if sess == nil || sess.studentID != studentID {
		return PracticeReviewView{}, ErrSessionNotFound
	}
	return s.buildPracticeReviewView(sess, locale)
}

func (s *Service) buildPracticeReviewView(sess *activePractice, locale string) (PracticeReviewView, error) {

	skillName := sess.skillCode
	for _, entry := range s.catalog {
		if entry.code == sess.skillCode {
			skillName = entry.name.For(locale)
			break
		}
	}

	items := make([]PracticeReviewItem, 0, len(sess.seeds))
	for i, seed := range sess.seeds {
		idx := i + 1
		prob, ok := sess.curated[i].Problem(sess.templateCode, sess.generatorVersion, seed, locale)
		if !ok {
			return PracticeReviewView{}, fmt.Errorf("generate review question: template %q not found", sess.templateCode)
		}
		q := prob.Question
		if lc := academy.LessonCodeForSkill(q.SkillCode); lc != "" {
			q.VideoTutorialID = lc
		}
		item := PracticeReviewItem{
			QuestionIndex: idx,
			Question:      q,
			Bookmarked:    sess.bookmarked[idx],
			Answered:      sess.answered[idx],
		}
		if item.Answered {
			sub := cloneStringMap(sess.submitted[idx])
			if len(sub) > 0 {
				gradeRes := mathengine.Grade(prob, sub)
				isCorrect := gradeRes.IsCorrect
				sol := gradeRes.WorkedSolution
				item.IsCorrect = &isCorrect
				item.SubmittedAnswer = sub
				item.WorkedSolution = &sol
			} else {
				// Legacy session row recorded before submitted answers were stored:
				// still safe to show worked solution since the question is already locked/answered.
				sol := prob.Solution
				item.WorkedSolution = &sol
			}
		}
		items = append(items, item)
	}

	return PracticeReviewView{
		SessionID:         sess.sessionID,
		SkillCode:         sess.skillCode,
		SkillName:         skillName,
		Answered:          len(sess.answered),
		Correct:           sess.correct,
		StarsEarned:       StarsForScore(sess.correct),
		TotalQuestions:    len(sess.seeds),
		BookmarkedIndexes: sortedTrueIndexes(sess.bookmarked),
		Items:             items,
	}, nil
}

// StartSpeedDrillInput defines server-validated options to start a timed speed drill.
type StartSpeedDrillInput struct {
	Grade            int
	Curriculum       string
	DifficultyFilter string
	SkillCode        string
	DurationSec      int
	Locale           string
}

func isFluencyFriendlyCategory(category string) bool {
	return category == "CORE" || category == "WORD_PROBLEM"
}

func (s *Service) pickSpeedDrillPool(in StartSpeedDrillInput, diffFilter string) ([]skillCatalogEntry, error) {
	if in.SkillCode != "" {
		for _, entry := range s.catalog {
			if entry.code == in.SkillCode {
				return []skillCatalogEntry{entry}, nil
			}
		}
		return nil, fmt.Errorf("skill %q not found", in.SkillCode)
	}

	grade := in.Grade
	if grade < 1 || grade > 6 {
		grade = 1
	}
	curriculum := strings.TrimSpace(in.Curriculum)
	if curriculum == "" {
		curriculum = "ALL"
	}

	var strict []skillCatalogEntry
	var byGradeAndDiff []skillCatalogEntry
	var byGrade []skillCatalogEntry
	for _, entry := range s.catalog {
		if entry.grade != grade {
			continue
		}
		byGrade = append(byGrade, entry)
		if !MatchesDifficulty(entry.difficulty, diffFilter) {
			continue
		}
		byGradeAndDiff = append(byGradeAndDiff, entry)
		if curriculum != "ALL" && !containsStr(entry.curricula, curriculum) {
			continue
		}
		if isFluencyFriendlyCategory(entry.category) {
			strict = append(strict, entry)
		}
	}
	if len(strict) > 0 {
		return strict, nil
	}
	if len(byGradeAndDiff) > 0 {
		return byGradeAndDiff, nil
	}
	if len(byGrade) > 0 {
		return byGrade, nil
	}
	return nil, fmt.Errorf("no skills available for grade %d", grade)
}

func (s *Service) generateSpeedDrillItems(pool []skillCatalogEntry, count int) ([]SpeedDrillItemSpec, error) {
	baseSeed := randomBaseSeed()
	items := make([]SpeedDrillItemSpec, 0, count)
	seen := make(map[string]bool, count)
	var offset int64
	lastFP := ""

	for i := 0; i < count; i++ {
		picked := false
		for attempt := 0; attempt < 60; attempt++ {
			offset++
			entry := pool[(i+attempt)%len(pool)]
			seed := baseSeed + offset
			ver := mathengine.CurrentTemplateVersion(entry.templateCode)
			prob, ok := mathengine.GenerateByCodeVersion(entry.templateCode, ver, seed, "en")
			if !ok {
				continue
			}
			fp := questionFingerprint(prob.Question)
			if seen[fp] {
				continue
			}
			seen[fp] = true
			lastFP = fp
			items = append(items, SpeedDrillItemSpec{
				Index:            i + 1,
				SkillCode:        entry.code,
				TemplateCode:     entry.templateCode,
				GeneratorVersion: ver,
				Seed:             seed,
			})
			picked = true
			break
		}
		if picked {
			continue
		}
		// Fallback for small single-skill pools: pick a valid seed avoiding adjacent duplicates when possible.
		chosen := pool[i%len(pool)]
		seed := baseSeed + offset + int64(i) + 1
		ver := mathengine.CurrentTemplateVersion(chosen.templateCode)
		if _, ok := mathengine.GenerateByCodeVersion(chosen.templateCode, ver, seed, "en"); !ok {
			continue
		}
		if lastFP != "" && len(items) > 0 {
			for alt := 1; alt <= 10; alt++ {
				altSeed := seed + int64(alt)*17
				prob, ok := mathengine.GenerateByCodeVersion(chosen.templateCode, ver, altSeed, "en")
				if ok && questionFingerprint(prob.Question) != lastFP {
					seed = altSeed
					lastFP = questionFingerprint(prob.Question)
					break
				}
			}
		}
		items = append(items, SpeedDrillItemSpec{
			Index:            i + 1,
			SkillCode:        chosen.code,
			TemplateCode:     chosen.templateCode,
			GeneratorVersion: ver,
			Seed:             seed,
		})
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("failed to generate speed drill questions")
	}
	return items, nil
}

func (s *Service) nowTime() time.Time {
	if s.nowClock != nil {
		return s.nowClock().UTC()
	}
	return time.Now().UTC()
}

func (s *Service) reconcileSpeedDrill(d *speedDrillState, now time.Time) bool {
	if d == nil {
		return false
	}
	if d.status == SpeedDrillStatusActive && !now.Before(d.deadlineAt) {
		d.status = SpeedDrillStatusExpired
		sub := d.deadlineAt
		d.submittedAt = &sub
		return true
	}
	if d.status == SpeedDrillStatusPaused && d.pausedAt != nil && now.Sub(*d.pausedAt) > SpeedDrillMaxSinglePause {
		d.status = SpeedDrillStatusExpired
		sub := *d.pausedAt
		d.submittedAt = &sub
		return true
	}
	return false
}

func (s *Service) speedDrillRemainingAndElapsed(d *speedDrillState, now time.Time) (remainingSec, elapsedSec int) {
	switch d.status {
	case SpeedDrillStatusPaused:
		ref := now
		if d.pausedAt != nil {
			ref = *d.pausedAt
		}
		rem := int(math.Ceil(d.deadlineAt.Sub(ref).Seconds()))
		if rem < 0 {
			rem = 0
		}
		if rem > d.durationSec {
			rem = d.durationSec
		}
		return rem, d.durationSec - rem
	case SpeedDrillStatusCompleted, SpeedDrillStatusExpired:
		end := now
		if d.submittedAt != nil {
			end = *d.submittedAt
		}
		rawElapsed := end.Sub(d.startedAt).Seconds() - float64(d.elapsedPausedSec)
		el := int(math.Round(rawElapsed))
		if el < 0 {
			el = 0
		}
		if el > d.durationSec {
			el = d.durationSec
		}
		return 0, el
	default:
		rem := int(math.Ceil(d.deadlineAt.Sub(now).Seconds()))
		if rem < 0 {
			rem = 0
		}
		if rem > d.durationSec {
			rem = d.durationSec
		}
		return rem, d.durationSec - rem
	}
}

func (s *Service) renderSpeedDrillView(d *speedDrillState, locale string, now time.Time) (SpeedDrillView, error) {
	remainingSec, elapsedSec := s.speedDrillRemainingAndElapsed(d, now)
	questions := make([]mathengine.RenderedQuestion, 0, len(d.items))
	finished := d.status == SpeedDrillStatusCompleted || d.status == SpeedDrillStatusExpired

	answeredIndexes := make([]int, 0, len(d.answers))
	correctIndexes := make([]int, 0, d.correctCount)
	var reviewItems []SpeedDrillReviewItem
	if finished {
		reviewItems = make([]SpeedDrillReviewItem, 0, len(d.items))
	}

	for _, item := range d.items {
		prob, ok := mathengine.GenerateByCodeVersion(item.TemplateCode, item.GeneratorVersion, item.Seed, locale)
		if !ok {
			return SpeedDrillView{}, fmt.Errorf("generate speed drill question %d: template %q not found", item.Index, item.TemplateCode)
		}
		q := prob.Question
		questions = append(questions, q)

		ansRec, isAnswered := d.answers[item.Index]
		if isAnswered {
			answeredIndexes = append(answeredIndexes, item.Index)
			if ansRec.IsCorrect {
				correctIndexes = append(correctIndexes, item.Index)
			}
		}

		if finished && (isAnswered || d.bookmarks[item.Index]) {
			ri := SpeedDrillReviewItem{
				QuestionIndex: item.Index,
				Question:      q,
				Bookmarked:    d.bookmarks[item.Index],
				Answered:      isAnswered,
			}
			if isAnswered {
				okCopy := ansRec.IsCorrect
				ri.IsCorrect = &okCopy
				ri.SubmittedAnswer = cloneStringMap(ansRec.Submitted)
				sol := prob.Solution
				ri.WorkedSolution = &sol
			} else {
				// Only include worked solutions for flagged questions after the drill is finished.
				sol := prob.Solution
				ri.WorkedSolution = &sol
			}
			reviewItems = append(reviewItems, ri)
		}
	}

	accuracy := 0
	if d.totalAnswered > 0 {
		accuracy = roundedPct(d.correctCount, d.totalAnswered)
	}
	qpm := 0.0
	if d.totalAnswered > 0 {
		mins := float64(elapsedSec) / 60.0
		if mins < 1.0/60.0 {
			mins = 1.0 / 60.0
		}
		qpm = math.Round((float64(d.totalAnswered)/mins)*10) / 10
	}

	var pausedAtStr, submittedAtStr *string
	if d.pausedAt != nil {
		v := d.pausedAt.UTC().Format(time.RFC3339)
		pausedAtStr = &v
	}
	if d.submittedAt != nil {
		v := d.submittedAt.UTC().Format(time.RFC3339)
		submittedAtStr = &v
	}

	return SpeedDrillView{
		DrillID:           d.id,
		Grade:             d.grade,
		Curriculum:        d.curriculum,
		DifficultyFilter:  d.difficultyFilter,
		SkillCode:         d.skillCode,
		Status:            d.status,
		DurationSec:       d.durationSec,
		RemainingSec:      remainingSec,
		ElapsedSec:        elapsedSec,
		ServerNow:         now.UTC().Format(time.RFC3339),
		StartedAt:         d.startedAt.UTC().Format(time.RFC3339),
		DeadlineAt:        d.deadlineAt.UTC().Format(time.RFC3339),
		PausedAt:          pausedAtStr,
		SubmittedAt:       submittedAtStr,
		PauseCount:        d.pauseCount,
		MaxPauses:         SpeedDrillMaxPauses,
		TotalQuestions:    len(d.items),
		TotalAnswered:     d.totalAnswered,
		CorrectCount:      d.correctCount,
		AccuracyPct:       accuracy,
		QuestionsPerMin:   qpm,
		AnsweredIndexes:   answeredIndexes,
		CorrectIndexes:    correctIndexes,
		BookmarkedIndexes: sortedTrueIndexes(d.bookmarks),
		Questions:         questions,
		ReviewItems:       reviewItems,
	}, nil
}

// StartSpeedDrill creates and persists a new server-timed 2-minute or 5-minute fluency sprint.
func (s *Service) StartSpeedDrill(ctx context.Context, studentID string, in StartSpeedDrillInput) (SpeedDrillView, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillView{}, err
	}
	if in.DurationSec != SpeedDrill2MinSec && in.DurationSec != SpeedDrill5MinSec {
		return SpeedDrillView{}, ErrInvalidDrillDuration
	}
	diffFilter, err := NormalizeDifficultyFilter(in.DifficultyFilter)
	if err != nil {
		return SpeedDrillView{}, err
	}
	grade := in.Grade
	if grade < 1 || grade > 6 {
		grade = 1
	}
	curriculum := strings.TrimSpace(in.Curriculum)
	if curriculum == "" {
		curriculum = "ALL"
	}
	qCount := SpeedDrillQuestionsFor2Min
	if in.DurationSec == SpeedDrill5MinSec {
		qCount = SpeedDrillQuestionsFor5Min
	}

	pool, err := s.pickSpeedDrillPool(StartSpeedDrillInput{
		Grade:            grade,
		Curriculum:       curriculum,
		DifficultyFilter: diffFilter,
		SkillCode:        in.SkillCode,
		DurationSec:      in.DurationSec,
		Locale:           in.Locale,
	}, diffFilter)
	if err != nil {
		return SpeedDrillView{}, err
	}
	items, err := s.generateSpeedDrillItems(pool, qCount)
	if err != nil {
		return SpeedDrillView{}, err
	}

	seq := s.nextSequence()
	var rnd [4]byte
	_, _ = rand.Read(rnd[:])
	now := s.nowTime()
	drillID := fmt.Sprintf("spd-%d-%s-%d", now.UnixMilli(), hex.EncodeToString(rnd[:]), seq)
	drill := &speedDrillState{
		id:               drillID,
		studentID:        studentID,
		grade:            grade,
		curriculum:       curriculum,
		difficultyFilter: diffFilter,
		skillCode:        in.SkillCode,
		durationSec:      in.DurationSec,
		status:           SpeedDrillStatusActive,
		items:            items,
		answers:          make(map[int]SpeedDrillAnswerRecord),
		bookmarks:        make(map[int]bool),
		startedAt:        now,
		deadlineAt:       now.Add(time.Duration(in.DurationSec) * time.Second),
	}

	usePG := s.pool != nil && isUUID(studentID)
	if usePG {
		if err := s.saveSpeedDrillPG(ctx, drill); err != nil {
			return SpeedDrillView{}, fmt.Errorf("persist speed drill: %w", err)
		}
		return s.renderSpeedDrillView(drill, in.Locale, now)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillView{}, err
	}
	defer s.mu.Unlock()
	if s.speedDrills == nil {
		s.speedDrills = make(map[string]*speedDrillState)
	}
	s.speedDrills[drillID] = drill
	return s.renderSpeedDrillView(drill, in.Locale, now)
}

// GetSpeedDrill fetches a speed drill, reconciling server clock expiry if needed.
func (s *Service) GetSpeedDrill(ctx context.Context, studentID, drillID, locale string) (SpeedDrillView, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillView{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SpeedDrillView{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillView{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		// Capture server timestamp strictly AFTER acquiring the FOR UPDATE row lock.
		now := s.nowTime()
		changed := s.reconcileSpeedDrill(drill, now)
		if changed {
			if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
				return SpeedDrillView{}, err
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return SpeedDrillView{}, err
		}
		return s.renderSpeedDrillView(drill, locale, now)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillView{}, err
	}
	defer s.mu.Unlock()
	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return SpeedDrillView{}, ErrSpeedDrillNotFound
	}
	now := s.nowTime()
	s.reconcileSpeedDrill(drill, now)
	return s.renderSpeedDrillView(drill, locale, now)
}

// ActiveSpeedDrill returns the latest drill that can still be continued, so that
// a student who left the page finds it again, on this device or another one.
func (s *Service) ActiveSpeedDrill(ctx context.Context, studentID, locale string) (SpeedDrillView, error) {
	now := s.nowTime()
	var id string
	if s.pool != nil && isUUID(studentID) {
		err := s.pool.QueryRow(ctx, `
			SELECT id FROM training_speed_drills
			WHERE student_id = $1::uuid
				AND ((status = 'ACTIVE' AND deadline_at > $2) OR (status = 'PAUSED' AND paused_at >= $3))
			ORDER BY started_at DESC LIMIT 1
		`, studentID, now, now.Add(-SpeedDrillMaxSinglePause)).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillView{}, err
		}
	} else {
		if err := s.lockMemoryForCtx(ctx); err != nil {
			return SpeedDrillView{}, err
		}
		var latest time.Time
		for _, d := range s.speedDrills {
			if d.studentID != studentID {
				continue
			}
			s.reconcileSpeedDrill(d, now)
			if (d.status == SpeedDrillStatusActive || d.status == SpeedDrillStatusPaused) && (id == "" || d.startedAt.After(latest)) {
				id, latest = d.id, d.startedAt
			}
		}
		s.mu.Unlock()
		if id == "" {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
	}
	return s.GetSpeedDrill(ctx, studentID, id, locale)
}

// PauseSpeedDrill pauses an active speed drill using the server clock.
func (s *Service) PauseSpeedDrill(ctx context.Context, studentID, drillID, locale string) (SpeedDrillView, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillView{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SpeedDrillView{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillView{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		// Capture server timestamp strictly AFTER acquiring the FOR UPDATE row lock.
		now := s.nowTime()
		if s.reconcileSpeedDrill(drill, now) {
			if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
				return SpeedDrillView{}, err
			}
			if err := tx.Commit(ctx); err != nil {
				return SpeedDrillView{}, err
			}
			return SpeedDrillView{}, ErrSpeedDrillExpired
		}
		if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
			return SpeedDrillView{}, ErrSpeedDrillFinished
		}
		if drill.status != SpeedDrillStatusActive {
			return SpeedDrillView{}, ErrSpeedDrillNotActive
		}
		if drill.pauseCount >= SpeedDrillMaxPauses {
			return SpeedDrillView{}, ErrSpeedDrillPauseLimit
		}
		drill.status = SpeedDrillStatusPaused
		drill.pausedAt = &now
		drill.pauseCount++
		if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
			return SpeedDrillView{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return SpeedDrillView{}, err
		}
		return s.renderSpeedDrillView(drill, locale, now)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillView{}, err
	}
	defer s.mu.Unlock()
	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return SpeedDrillView{}, ErrSpeedDrillNotFound
	}
	now := s.nowTime()
	if s.reconcileSpeedDrill(drill, now) {
		return SpeedDrillView{}, ErrSpeedDrillExpired
	}
	if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
		return SpeedDrillView{}, ErrSpeedDrillFinished
	}
	if drill.status != SpeedDrillStatusActive {
		return SpeedDrillView{}, ErrSpeedDrillNotActive
	}
	if drill.pauseCount >= SpeedDrillMaxPauses {
		return SpeedDrillView{}, ErrSpeedDrillPauseLimit
	}
	drill.status = SpeedDrillStatusPaused
	drill.pausedAt = &now
	drill.pauseCount++
	return s.renderSpeedDrillView(drill, locale, now)
}

// ResumeSpeedDrill resumes a paused speed drill and shifts the deadline by exact server-measured pause time.
func (s *Service) ResumeSpeedDrill(ctx context.Context, studentID, drillID, locale string) (SpeedDrillView, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillView{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SpeedDrillView{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillView{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		// Capture server timestamp strictly AFTER acquiring the FOR UPDATE row lock.
		now := s.nowTime()
		if s.reconcileSpeedDrill(drill, now) {
			if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
				return SpeedDrillView{}, err
			}
			if err := tx.Commit(ctx); err != nil {
				return SpeedDrillView{}, err
			}
			return SpeedDrillView{}, ErrSpeedDrillExpired
		}
		if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
			return SpeedDrillView{}, ErrSpeedDrillFinished
		}
		if drill.status != SpeedDrillStatusPaused || drill.pausedAt == nil {
			return SpeedDrillView{}, ErrSpeedDrillNotPaused
		}
		pauseDelta := now.Sub(*drill.pausedAt)
		if pauseDelta < 0 {
			pauseDelta = 0
		}
		drill.elapsedPausedSec += int(math.Round(pauseDelta.Seconds()))
		drill.deadlineAt = drill.deadlineAt.Add(pauseDelta)
		drill.pausedAt = nil
		drill.status = SpeedDrillStatusActive
		if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
			return SpeedDrillView{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return SpeedDrillView{}, err
		}
		return s.renderSpeedDrillView(drill, locale, now)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillView{}, err
	}
	defer s.mu.Unlock()
	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return SpeedDrillView{}, ErrSpeedDrillNotFound
	}
	now := s.nowTime()
	if s.reconcileSpeedDrill(drill, now) {
		return SpeedDrillView{}, ErrSpeedDrillExpired
	}
	if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
		return SpeedDrillView{}, ErrSpeedDrillFinished
	}
	if drill.status != SpeedDrillStatusPaused || drill.pausedAt == nil {
		return SpeedDrillView{}, ErrSpeedDrillNotPaused
	}
	pauseDelta := now.Sub(*drill.pausedAt)
	if pauseDelta < 0 {
		pauseDelta = 0
	}
	drill.elapsedPausedSec += int(math.Round(pauseDelta.Seconds()))
	drill.deadlineAt = drill.deadlineAt.Add(pauseDelta)
	drill.pausedAt = nil
	drill.status = SpeedDrillStatusActive
	return s.renderSpeedDrillView(drill, locale, now)
}

// SubmitSpeedDrillAnswer grades a single speed drill answer strictly server-side.
// Submissions while paused or past the server deadline are rejected with sentinel errors.
func (s *Service) SubmitSpeedDrillAnswer(ctx context.Context, studentID, drillID, tz, locale string, questionIndex int, submitted map[string]string) (SpeedDrillAnswerResponse, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillAnswerResponse{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SpeedDrillAnswerResponse{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillAnswerResponse{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillAnswerResponse{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return SpeedDrillAnswerResponse{}, ErrSpeedDrillNotFound
		}
		// Capture server timestamp strictly AFTER acquiring the FOR UPDATE row lock.
		now := s.nowTime()
		if drill.status == SpeedDrillStatusPaused {
			return SpeedDrillAnswerResponse{}, ErrSpeedDrillPaused
		}
		if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
			return SpeedDrillAnswerResponse{}, ErrSpeedDrillFinished
		}
		if s.reconcileSpeedDrill(drill, now) {
			if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
				return SpeedDrillAnswerResponse{}, err
			}
			if err := tx.Commit(ctx); err != nil {
				return SpeedDrillAnswerResponse{}, err
			}
			return SpeedDrillAnswerResponse{}, ErrSpeedDrillExpired
		}
		if questionIndex < 1 || questionIndex > len(drill.items) {
			return SpeedDrillAnswerResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(drill.items))
		}
		if _, exists := drill.answers[questionIndex]; exists {
			return SpeedDrillAnswerResponse{}, ErrQuestionAlreadyLocked
		}

		item := drill.items[questionIndex-1]
		prob, ok := mathengine.GenerateByCodeVersion(item.TemplateCode, item.GeneratorVersion, item.Seed, locale)
		if !ok {
			return SpeedDrillAnswerResponse{}, fmt.Errorf("generate speed drill question %d: template %q not found", item.Index, item.TemplateCode)
		}
		if err := mathengine.ValidateSubmission(prob, submitted); err != nil {
			return SpeedDrillAnswerResponse{}, err
		}
		gradeRes := mathengine.Grade(prob, submitted)
		if !gradeRes.IsCorrect {
			if err := mistakes.Capture(ctx, tx, studentID, "training", "drill:"+drillID, questionIndex, item.TemplateCode, item.GeneratorVersion, item.Seed); err != nil {
				return SpeedDrillAnswerResponse{}, err
			}
		}

		if s.ledger != nil {
			xp := int64(1)
			if gradeRes.IsCorrect {
				xp = 2
			}
			req := economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyXP,
				Delta:          xp,
				SourceType:     "SPEED_DRILL",
				SourceID:       fmt.Sprintf("%s:q%d", drillID, questionIndex),
				IdempotencyKey: fmt.Sprintf("speed_drill:%s:%s:q%d", drillID, studentID, questionIndex),
			}
			if ledger, ok := s.ledger.(*economy.PGLedger); ok {
				_, err = ledger.ApplyBatchTx(ctx, tx, []economy.MutationRequest{req})
			} else {
				_, err = s.ledger.Apply(ctx, req)
			}
			if err != nil {
				return SpeedDrillAnswerResponse{}, fmt.Errorf("award speed drill XP: %w", err)
			}
		}

		if drill.answers == nil {
			drill.answers = make(map[int]SpeedDrillAnswerRecord)
		}
		drill.answers[questionIndex] = SpeedDrillAnswerRecord{
			Submitted:   cloneStringMap(submitted),
			IsCorrect:   gradeRes.IsCorrect,
			SubmittedAt: now,
		}
		drill.totalAnswered = len(drill.answers)
		if gradeRes.IsCorrect {
			drill.correctCount++
		}

		if err := recordSkillStatPG(ctx, tx, studentID, item.SkillCode, gradeRes.IsCorrect, noSessionScore); err != nil {
			return SpeedDrillAnswerResponse{}, fmt.Errorf("persist speed drill skill stats: %w", err)
		}
		if err := s.recordWeeklyProgressPG(ctx, tx, studentID, WeeklySourceSpeedDrill, tz, now); err != nil {
			return SpeedDrillAnswerResponse{}, fmt.Errorf("persist speed drill weekly progress: %w", err)
		}
		if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
			return SpeedDrillAnswerResponse{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return SpeedDrillAnswerResponse{}, err
		}

		rem, _ := s.speedDrillRemainingAndElapsed(drill, now)
		return SpeedDrillAnswerResponse{
			DrillID:       drill.id,
			QuestionIndex: questionIndex,
			IsCorrect:     gradeRes.IsCorrect,
			CorrectAnswer: gradeRes.CorrectAnswers,
			Status:        drill.status,
			RemainingSec:  rem,
			ServerNow:     now.UTC().Format(time.RFC3339),
			TotalAnswered: drill.totalAnswered,
			CorrectCount:  drill.correctCount,
		}, nil
	}

	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillAnswerResponse{}, err
	}
	defer s.mu.Unlock()

	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return SpeedDrillAnswerResponse{}, ErrSpeedDrillNotFound
	}
	now := s.nowTime()
	if drill.status == SpeedDrillStatusPaused {
		return SpeedDrillAnswerResponse{}, ErrSpeedDrillPaused
	}
	if drill.status == SpeedDrillStatusCompleted || drill.status == SpeedDrillStatusExpired {
		return SpeedDrillAnswerResponse{}, ErrSpeedDrillFinished
	}
	if s.reconcileSpeedDrill(drill, now) {
		return SpeedDrillAnswerResponse{}, ErrSpeedDrillExpired
	}
	if questionIndex < 1 || questionIndex > len(drill.items) {
		return SpeedDrillAnswerResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(drill.items))
	}
	if _, exists := drill.answers[questionIndex]; exists {
		return SpeedDrillAnswerResponse{}, ErrQuestionAlreadyLocked
	}

	item := drill.items[questionIndex-1]
	prob, ok := mathengine.GenerateByCodeVersion(item.TemplateCode, item.GeneratorVersion, item.Seed, locale)
	if !ok {
		return SpeedDrillAnswerResponse{}, fmt.Errorf("generate speed drill question %d: template %q not found", item.Index, item.TemplateCode)
	}
	if err := mathengine.ValidateSubmission(prob, submitted); err != nil {
		return SpeedDrillAnswerResponse{}, err
	}
	gradeRes := mathengine.Grade(prob, submitted)

	if s.ledger != nil {
		xp := int64(1)
		if gradeRes.IsCorrect {
			xp = 2
		}
		req := economy.MutationRequest{
			StudentID:      studentID,
			Currency:       economy.CurrencyXP,
			Delta:          xp,
			SourceType:     "SPEED_DRILL",
			SourceID:       fmt.Sprintf("%s:q%d", drillID, questionIndex),
			IdempotencyKey: fmt.Sprintf("speed_drill:%s:%s:q%d", drillID, studentID, questionIndex),
		}
		if _, err := s.ledger.Apply(ctx, req); err != nil {
			return SpeedDrillAnswerResponse{}, fmt.Errorf("award speed drill XP: %w", err)
		}
	}

	if drill.answers == nil {
		drill.answers = make(map[int]SpeedDrillAnswerRecord)
	}
	drill.answers[questionIndex] = SpeedDrillAnswerRecord{
		Submitted:   cloneStringMap(submitted),
		IsCorrect:   gradeRes.IsCorrect,
		SubmittedAt: now,
	}
	drill.totalAnswered = len(drill.answers)
	if gradeRes.IsCorrect {
		drill.correctCount++
	}
	if err := s.recordSkillAttemptLocked(ctx, studentID, "", item.SkillCode, gradeRes.IsCorrect, noSessionScore); err != nil {
		return SpeedDrillAnswerResponse{}, err
	}
	if isValidIANATZ(strings.TrimSpace(tz)) {
		if s.studentTimezones == nil {
			s.studentTimezones = make(map[string]string)
		}
		s.studentTimezones[studentID] = strings.TrimSpace(tz)
	}
	s.recordWeeklyProgressMemoryLocked(studentID, WeeklySourceSpeedDrill, resolvedTZ, now)

	rem, _ := s.speedDrillRemainingAndElapsed(drill, now)
	return SpeedDrillAnswerResponse{
		DrillID:       drill.id,
		QuestionIndex: questionIndex,
		IsCorrect:     gradeRes.IsCorrect,
		CorrectAnswer: gradeRes.CorrectAnswers,
		Status:        drill.status,
		RemainingSec:  rem,
		ServerNow:     now.UTC().Format(time.RFC3339),
		TotalAnswered: drill.totalAnswered,
		CorrectCount:  drill.correctCount,
	}, nil
}

// ToggleSpeedDrillBookmark flags or unflags a question for review in the sprint summary.
func (s *Service) ToggleSpeedDrillBookmark(ctx context.Context, studentID, drillID string, questionIndex int, bookmarked bool) (BookmarkResponse, error) {
	if err := ctx.Err(); err != nil {
		return BookmarkResponse{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return BookmarkResponse{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return BookmarkResponse{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return BookmarkResponse{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return BookmarkResponse{}, ErrSpeedDrillNotFound
		}
		if questionIndex < 1 || questionIndex > len(drill.items) {
			return BookmarkResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(drill.items))
		}
		if drill.bookmarks == nil {
			drill.bookmarks = make(map[int]bool)
		}
		if bookmarked {
			drill.bookmarks[questionIndex] = true
		} else {
			delete(drill.bookmarks, questionIndex)
		}
		if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
			return BookmarkResponse{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return BookmarkResponse{}, err
		}
		return BookmarkResponse{
			SessionID:         drill.id,
			QuestionIndex:     questionIndex,
			Bookmarked:        bookmarked,
			BookmarkedIndexes: sortedTrueIndexes(drill.bookmarks),
		}, nil
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return BookmarkResponse{}, err
	}
	defer s.mu.Unlock()
	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return BookmarkResponse{}, ErrSpeedDrillNotFound
	}
	if questionIndex < 1 || questionIndex > len(drill.items) {
		return BookmarkResponse{}, fmt.Errorf("%w: must be 1..%d", ErrInvalidQuestionIndex, len(drill.items))
	}
	if drill.bookmarks == nil {
		drill.bookmarks = make(map[int]bool)
	}
	if bookmarked {
		drill.bookmarks[questionIndex] = true
	} else {
		delete(drill.bookmarks, questionIndex)
	}
	return BookmarkResponse{
		SessionID:         drill.id,
		QuestionIndex:     questionIndex,
		Bookmarked:        bookmarked,
		BookmarkedIndexes: sortedTrueIndexes(drill.bookmarks),
	}, nil
}

// FinishSpeedDrill finalizes a sprint idempotently and returns the server-computed summary.
func (s *Service) FinishSpeedDrill(ctx context.Context, studentID, drillID, locale string) (SpeedDrillView, error) {
	if err := ctx.Err(); err != nil {
		return SpeedDrillView{}, err
	}
	usePG := s.pool != nil && isUUID(studentID)

	if usePG {
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return SpeedDrillView{}, err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		drill, err := s.loadSpeedDrillPG(ctx, tx, drillID)
		if errors.Is(err, pgx.ErrNoRows) {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		if err != nil {
			return SpeedDrillView{}, err
		}
		if drill == nil || drill.studentID != studentID {
			return SpeedDrillView{}, ErrSpeedDrillNotFound
		}
		// Capture server timestamp strictly AFTER acquiring the FOR UPDATE row lock.
		now := s.nowTime()
		if drill.status != SpeedDrillStatusCompleted && drill.status != SpeedDrillStatusExpired {
			if !s.reconcileSpeedDrill(drill, now) {
				end := now
				if drill.status == SpeedDrillStatusPaused && drill.pausedAt != nil {
					end = *drill.pausedAt
					drill.pausedAt = nil
				}
				drill.status = SpeedDrillStatusCompleted
				drill.submittedAt = &end
			}
			if err := s.updateSpeedDrillPG(ctx, tx, drill); err != nil {
				return SpeedDrillView{}, err
			}
			if err := tx.Commit(ctx); err != nil {
				return SpeedDrillView{}, err
			}
		}
		return s.renderSpeedDrillView(drill, locale, now)
	}

	if err := s.lockMemoryForCtx(ctx); err != nil {
		return SpeedDrillView{}, err
	}
	defer s.mu.Unlock()
	drill := s.speedDrills[drillID]
	if drill == nil || drill.studentID != studentID {
		return SpeedDrillView{}, ErrSpeedDrillNotFound
	}
	now := s.nowTime()
	if drill.status != SpeedDrillStatusCompleted && drill.status != SpeedDrillStatusExpired {
		if !s.reconcileSpeedDrill(drill, now) {
			end := now
			if drill.status == SpeedDrillStatusPaused && drill.pausedAt != nil {
				end = *drill.pausedAt
				drill.pausedAt = nil
			}
			drill.status = SpeedDrillStatusCompleted
			drill.submittedAt = &end
		}
	}
	return s.renderSpeedDrillView(drill, locale, now)
}

func weekBounds(now time.Time, tz string) (weekStart, weekEnd, localDate string, weekDates []string) {
	loc := timewindow.LoadLocationSafe(tz)
	local := now.In(loc)
	localDate = local.Format("2006-01-02")
	offset := (int(local.Weekday()) + 6) % 7 // Monday = 0, Sunday = 6
	monday := time.Date(local.Year(), local.Month(), local.Day()-offset, 0, 0, 0, 0, loc)
	weekDates = make([]string, 7)
	for i := 0; i < 7; i++ {
		weekDates[i] = monday.AddDate(0, 0, i).Format("2006-01-02")
	}
	return weekDates[0], weekDates[6], localDate, weekDates
}

func validateWeeklyGoal(goalType string, targetValue int) (string, int, error) {
	gt := strings.ToUpper(strings.TrimSpace(goalType))
	switch gt {
	case WeeklyGoalTypeQuestions:
		if targetValue < MinWeeklyQuestionsTarget || targetValue > MaxWeeklyQuestionsTarget {
			return "", 0, fmt.Errorf("%w: question target must be %d..%d", ErrInvalidWeeklyGoal, MinWeeklyQuestionsTarget, MaxWeeklyQuestionsTarget)
		}
		return gt, targetValue, nil
	case WeeklyGoalTypeActiveDays:
		if targetValue < MinWeeklyActiveDays || targetValue > MaxWeeklyActiveDays {
			return "", 0, fmt.Errorf("%w: active days target must be %d..%d", ErrInvalidWeeklyGoal, MinWeeklyActiveDays, MaxWeeklyActiveDays)
		}
		return gt, targetValue, nil
	default:
		return "", 0, fmt.Errorf("%w: goalType must be QUESTIONS or ACTIVE_DAYS", ErrInvalidWeeklyGoal)
	}
}

func (s *Service) recordWeeklyProgressMemoryLocked(studentID, source, tz string, now time.Time) {
	localDate := timewindow.LocalDateString(now, tz)
	if s.weeklyProgress == nil {
		s.weeklyProgress = make(map[string]map[string]*weeklyDayRecord)
	}
	byDate := s.weeklyProgress[studentID]
	if byDate == nil {
		byDate = make(map[string]*weeklyDayRecord)
		s.weeklyProgress[studentID] = byDate
	}
	rec := byDate[localDate]
	if rec == nil {
		rec = &weeklyDayRecord{}
		byDate[localDate] = rec
	}
	rec.questionsSolved++
	switch source {
	case WeeklySourceDailyOrbit:
		rec.dailyOrbitQuestions++
	case WeeklySourceSpeedDrill:
		rec.speedDrillQuestions++
	default:
		rec.trainingQuestions++
	}
}

func (s *Service) buildWeeklyGoalView(cfg weeklyGoalConfig, dayMap map[string]*weeklyDayRecord, tz string, now time.Time) WeeklyGoalView {
	if tz == "" {
		tz = "Asia/Jakarta"
	}
	weekStart, weekEnd, localDate, weekDates := weekBounds(now, tz)
	days := make([]WeeklyGoalDayEntry, 7)
	totalQ, activeDays, orbitQ, trainQ, speedQ := 0, 0, 0, 0, 0
	for i, d := range weekDates {
		rec := dayMap[d]
		q := 0
		if rec != nil {
			q = rec.questionsSolved
			orbitQ += rec.dailyOrbitQuestions
			trainQ += rec.trainingQuestions
			speedQ += rec.speedDrillQuestions
		}
		active := q > 0
		if active {
			activeDays++
		}
		totalQ += q
		days[i] = WeeklyGoalDayEntry{
			Date:            d,
			QuestionsSolved: q,
			Active:          active,
		}
	}
	goalType := cfg.goalType
	target := cfg.targetValue
	if goalType == "" || target <= 0 {
		goalType = WeeklyGoalTypeQuestions
		target = DefaultWeeklyGoalTarget
	}
	current := totalQ
	if goalType == WeeklyGoalTypeActiveDays {
		current = activeDays
	}
	pct := 0
	if target > 0 {
		pct = (current * 100) / target
		if pct > 100 {
			pct = 100
		}
	}
	updatedAt := ""
	if !cfg.updatedAt.IsZero() {
		updatedAt = cfg.updatedAt.UTC().Format(time.RFC3339)
	}
	role := cfg.updatedByRole
	if role == "" {
		role = "SYSTEM"
	}
	return WeeklyGoalView{
		WeekStartDate:           weekStart,
		WeekEndDate:             weekEnd,
		LocalDate:               localDate,
		Timezone:                tz,
		GoalType:                goalType,
		TargetValue:             target,
		CurrentValue:            current,
		ProgressPct:             pct,
		IsCompleted:             current >= target,
		QuestionsSolvedThisWeek: totalQ,
		ActiveDaysThisWeek:      activeDays,
		DailyOrbitQuestions:     orbitQ,
		TrainingQuestions:       trainQ,
		SpeedDrillQuestions:     speedQ,
		UpdatedByRole:           role,
		UpdatedAt:               updatedAt,
		Days:                    days,
	}
}

// GetWeeklyGoal returns the student's current ISO-week practice goal and daily breakdown.
func (s *Service) GetWeeklyGoal(ctx context.Context, studentID, tz string) (WeeklyGoalView, error) {
	if err := ctx.Err(); err != nil {
		return WeeklyGoalView{}, err
	}
	now := s.nowTime()
	usePG := s.pool != nil && isUUID(studentID)
	if usePG {
		resolvedTZ, err := s.resolveStudentTimezonePG(ctx, s.pool, studentID, tz)
		if err != nil {
			return WeeklyGoalView{}, err
		}
		weekStart, weekEnd, _, _ := weekBounds(now, resolvedTZ)
		cfg, dayMap, err := s.loadWeeklyGoalAndProgressPG(ctx, studentID, weekStart, weekEnd)
		if err != nil {
			if isUndefinedTableErr(err) && ctx.Err() == nil {
				slog.WarnContext(ctx, "weekly goal table unavailable; returning defaults", "err", err)
				return s.buildWeeklyGoalView(weeklyGoalConfig{goalType: WeeklyGoalTypeQuestions, targetValue: DefaultWeeklyGoalTarget}, nil, resolvedTZ, now), nil
			}
			return WeeklyGoalView{}, err
		}
		return s.buildWeeklyGoalView(cfg, dayMap, resolvedTZ, now), nil
	}

	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return WeeklyGoalView{}, err
	}
	defer s.mu.Unlock()
	if isValidIANATZ(strings.TrimSpace(tz)) {
		if s.studentTimezones == nil {
			s.studentTimezones = make(map[string]string)
		}
		s.studentTimezones[studentID] = strings.TrimSpace(tz)
	}
	var cfg weeklyGoalConfig
	if s.weeklyGoals != nil {
		cfg = s.weeklyGoals[studentID]
	}
	var dayMap map[string]*weeklyDayRecord
	if s.weeklyProgress != nil {
		dayMap = s.weeklyProgress[studentID]
	}
	return s.buildWeeklyGoalView(cfg, dayMap, resolvedTZ, now), nil
}

// UpdateWeeklyGoal saves a student's or linked parent's weekly practice goal target.
func (s *Service) UpdateWeeklyGoal(ctx context.Context, studentID, tz, actorRole, goalType string, targetValue int) (WeeklyGoalView, error) {
	if err := ctx.Err(); err != nil {
		return WeeklyGoalView{}, err
	}
	gt, target, err := validateWeeklyGoal(goalType, targetValue)
	if err != nil {
		return WeeklyGoalView{}, err
	}
	now := s.nowTime()
	role := strings.ToUpper(strings.TrimSpace(actorRole))
	if role == "" {
		role = "STUDENT"
	}
	cfg := weeklyGoalConfig{
		goalType:      gt,
		targetValue:   target,
		updatedByRole: role,
		updatedAt:     now,
	}

	usePG := s.pool != nil && isUUID(studentID)
	if usePG {
		resolvedTZ, err := s.resolveStudentTimezonePG(ctx, s.pool, studentID, tz)
		if err != nil {
			return WeeklyGoalView{}, err
		}
		if err := s.saveWeeklyGoalPG(ctx, studentID, cfg); err != nil {
			return WeeklyGoalView{}, err
		}
		weekStart, weekEnd, _, _ := weekBounds(now, resolvedTZ)
		loadedCfg, dayMap, err := s.loadWeeklyGoalAndProgressPG(ctx, studentID, weekStart, weekEnd)
		if err != nil {
			if isUndefinedTableErr(err) && ctx.Err() == nil {
				slog.WarnContext(ctx, "weekly progress table unavailable; returning saved goal", "err", err)
				return s.buildWeeklyGoalView(cfg, nil, resolvedTZ, now), nil
			}
			return WeeklyGoalView{}, err
		}
		return s.buildWeeklyGoalView(loadedCfg, dayMap, resolvedTZ, now), nil
	}

	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return WeeklyGoalView{}, err
	}
	defer s.mu.Unlock()
	if isValidIANATZ(strings.TrimSpace(tz)) {
		if s.studentTimezones == nil {
			s.studentTimezones = make(map[string]string)
		}
		s.studentTimezones[studentID] = strings.TrimSpace(tz)
	}
	if s.weeklyGoals == nil {
		s.weeklyGoals = make(map[string]weeklyGoalConfig)
	}
	s.weeklyGoals[studentID] = cfg
	var dayMap map[string]*weeklyDayRecord
	if s.weeklyProgress != nil {
		dayMap = s.weeklyProgress[studentID]
	}
	return s.buildWeeklyGoalView(cfg, dayMap, resolvedTZ, now), nil
}

// RecordSkillAttemptWithMeta records a deduplicated external skill attempt along with its
// originating source (e.g., DAILY_ORBIT) and timezone so weekly goals stay in sync.
func (s *Service) RecordSkillAttemptWithMeta(ctx context.Context, studentID, attemptID, skillCode, source, tz string, isCorrect bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if s.pool != nil && isUUID(studentID) {
		return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			return s.RecordSkillAttemptWithMetaTx(ctx, tx, studentID, attemptID, skillCode, source, tz, isCorrect)
		})
	}
	resolvedTZ := s.resolveStudentTimezoneMemory(ctx, studentID, tz)
	if err := s.lockMemoryForCtx(ctx); err != nil {
		return err
	}
	defer s.mu.Unlock()
	key := [2]string{studentID, attemptID}
	if attemptID != "" {
		if _, seen := s.receipts[key]; seen {
			return nil
		}
	}
	if err := s.recordSkillAttemptLocked(ctx, studentID, attemptID, skillCode, isCorrect, noSessionScore); err != nil {
		return err
	}
	if isValidIANATZ(strings.TrimSpace(tz)) {
		if s.studentTimezones == nil {
			s.studentTimezones = make(map[string]string)
		}
		s.studentTimezones[studentID] = strings.TrimSpace(tz)
	}
	s.recordWeeklyProgressMemoryLocked(studentID, source, resolvedTZ, s.nowTime())
	if err := s.applySpacedReviewOutcomeMemoryLocked(studentID, attemptID, skillCode, resolvedTZ, isCorrect); err != nil {
		return err
	}
	return nil
}

// RecordSkillAttemptWithMetaTx joins both proficiency and weekly goal progress to the caller's transaction.
func (s *Service) RecordSkillAttemptWithMetaTx(ctx context.Context, tx pgx.Tx, studentID, attemptID, skillCode, source, tz string, isCorrect bool) error {
	inserted, err := recordSkillAttemptTxFlag(ctx, tx, studentID, attemptID, skillCode, isCorrect, noSessionScore)
	if err != nil {
		return err
	}
	if inserted {
		if err := s.recordWeeklyProgressPG(ctx, tx, studentID, source, tz, s.nowTime()); err != nil {
			return err
		}
		if err := s.applySpacedReviewOutcomeTx(ctx, tx, studentID, attemptID, skillCode, tz, isCorrect); err != nil {
			return err
		}
	}
	return nil
}
