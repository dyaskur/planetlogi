package dailyorbit

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/dyaskur/planetlogi/apps/api/internal/mathengine"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/academy"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/auth"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/mistakes"
	"github.com/dyaskur/planetlogi/apps/api/internal/modules/streak"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/economy"
	"github.com/dyaskur/planetlogi/apps/api/internal/platform/timewindow"
	"github.com/dyaskur/planetlogi/apps/api/internal/practicebank"
)

const (
	MaxChangeQuestionsPerDay = 3
	CompletionBonusAC        = 5

	// recentDays is how many earlier paths are read to avoid their skills.
	recentDays = 14
	// seedStep gives a slot new numbers when its question is replaced.
	seedStep = 313
)

var (
	ErrOutsideOperatingHours  = errors.New("daily orbit is open 06:00-22:00 local time")
	ErrAlreadyAnswered        = errors.New("question already locked after submission or skip")
	ErrChangeLimitReached     = errors.New("daily change-question limit (3/day) reached")
	ErrTierLocked             = errors.New("difficulty tier requires more star points")
	ErrInvalidSlot            = errors.New("question slot must be 1..10")
	ErrQuestionReplaced       = errors.New("question was replaced; please refresh")
	ErrNoReplacementAvailable = errors.New("no replacement question available for this grade")
	ErrInvalidCurricula       = errors.New("at least one valid curriculum code is required")
	ErrNoEligibleQuestions    = errors.New("no eligible question available for the selected curricula")
)

var validCurriculaSet = map[string]bool{
	"KURIKULUM_MERDEKA": true,
	"SINGAPORE_MOE":     true,
	"CAMBRIDGE_0096":    true,
	"CHALLENGING_MATHS": true,
	"HOTS_WHEEL":        true,
	"EXPLORER_SERIES":   true,
}

type Tier string

const (
	TierElementary   Tier = "ELEMENTARY"
	TierIntermediate Tier = "INTERMEDIATE"
	TierAdvanced     Tier = "ADVANCED"
	TierMaster       Tier = "MASTER"
)

var TierUnlockSP = map[Tier]int64{
	TierElementary:   0,
	TierIntermediate: 15,
	TierAdvanced:     50,
	TierMaster:       100,
}

type SlotStatus string

const (
	SlotPending SlotStatus = "PENDING"
	SlotCorrect SlotStatus = "CORRECT"
	SlotWrong   SlotStatus = "WRONG"
	SlotSkipped SlotStatus = "SKIPPED"
)

type SlotView struct {
	Index              int                         `json:"index"`
	StageName          string                      `json:"stageName"`
	NodeShape          string                      `json:"nodeShape"` // circle | hexagon | star
	RewardSP           int                         `json:"rewardSp"`
	ReplacementOptions map[string]int              `json:"replacementOptions,omitempty"`
	ReplacementTokens  map[string]string           `json:"replacementTokens,omitempty"`
	Status             SlotStatus                  `json:"status"`
	EarnedSP           int                         `json:"earnedSp"`
	Question           mathengine.RenderedQuestion `json:"question"`
	SubmittedAnswer    map[string]string           `json:"submittedAnswer,omitempty"`
	WorkedSolution     *mathengine.WorkedSolution  `json:"workedSolution,omitempty"`
}

type SPBreakdown struct {
	DailyOrbit   int `json:"dailyOrbit"`
	StarDuels    int `json:"starDuels"`
	SundayMeteor int `json:"sundayMeteor"`
	TotalToday   int `json:"totalToday"`
}

type SessionView struct {
	PlacementAvailable   bool        `json:"placementAvailable,omitempty"`
	LocalDate            string      `json:"localDate"`
	IsOpen               bool        `json:"isOpen"`
	WindowNotice         string      `json:"windowNotice,omitempty"`
	NextOpenDate         string      `json:"nextOpenDate,omitempty" doc:"While closed: local date of the next opening in the student's timezone"`
	NextOpenTime         string      `json:"nextOpenTime,omitempty" doc:"While closed: local time (HH:MM) of the next opening"`
	Tier                 Tier        `json:"tier"`
	UnlockedTiers        []Tier      `json:"unlockedTiers"`
	ActiveCurricula      []string    `json:"activeCurricula"`
	ChangeQuestionUsed   int         `json:"changeQuestionUsed"`
	ChangeQuestionLimit  int         `json:"changeQuestionLimit"`
	CorrectCount         int         `json:"correctCount"`
	CompletedCount       int         `json:"completedCount"`
	TotalSPEarned        int         `json:"totalSpEarned"`
	CompletionBonusAward bool        `json:"completionBonusAwarded"`
	TodaySPBreakdown     SPBreakdown `json:"todaySpBreakdown"`
	Slots                []SlotView  `json:"slots"`
}

func (s *internalSlot) questionCode() string {
	if s.curated != nil {
		return s.curated.Code
	}
	return s.templateCode
}

type internalSlot struct {
	curated          *practicebank.Item
	index            int
	stageName        string
	nodeShape        string
	rewardSP         int
	templateCode     string
	generatorVersion int
	seed             int64
	status           SlotStatus
	earnedSP         int
	submitted        map[string]string
}

type studentPrefs struct {
	placement       Tier
	skills          map[string]skillEvidence
	grade           int
	tier            Tier
	activeCurricula []string
	totalSP         int64
}

type internalSession struct {
	localDate            string
	tier                 Tier
	slots                []*internalSlot
	changeQuestionUsed   int
	correctCount         int
	completedCount       int
	totalSPEarned        int
	completionBonusAward bool
	replaced             []string   // template codes swapped out today
	recent               [][]string // loaded under the student lock for preview and selection
}

type SkillAttemptRecorder interface {
	RecordSkillAttempt(ctx context.Context, studentID, attemptID, skillCode string, isCorrect bool) error
}

// txSkillAttemptRecorder joins the attempt to the caller's session transaction.
type txSkillAttemptRecorder interface {
	RecordSkillAttemptTx(ctx context.Context, tx pgx.Tx, studentID, attemptID, skillCode string, isCorrect bool) error
}

// metaSkillAttemptRecorder passes attempt source and student timezone so weekly goals stay in sync.
type metaSkillAttemptRecorder interface {
	RecordSkillAttemptWithMetaTx(ctx context.Context, tx pgx.Tx, studentID, attemptID, skillCode, source, tz string, isCorrect bool) error
	RecordSkillAttemptWithMeta(ctx context.Context, studentID, attemptID, skillCode, source, tz string, isCorrect bool) error
}

type Service struct {
	mu          sync.Mutex
	ledger      economy.Ledger
	streakSvc   *streak.Service
	attemptRec  SkillAttemptRecorder
	pool        *pgxpool.Pool
	tx          pgx.Tx
	subjectID   string
	sessions    map[string]*internalSession // key: studentID + ":" + localDate
	prefs       map[string]*studentPrefs
	nowClock    func() time.Time
	enforceOpen bool
}

func NewService(ledger economy.Ledger, streakSvc *streak.Service) *Service {
	return &Service{
		ledger:      ledger,
		streakSvc:   streakSvc,
		sessions:    make(map[string]*internalSession),
		prefs:       make(map[string]*studentPrefs),
		nowClock:    time.Now,
		enforceOpen: true,
	}
}

func NewServiceWithPG(pool *pgxpool.Pool, ledger economy.Ledger, streakSvc *streak.Service) *Service {
	svc := NewService(ledger, streakSvc)
	svc.pool = pool
	return svc
}

func (s *Service) SetAttemptRecorder(rec SkillAttemptRecorder) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.attemptRec = rec
}

func stageForIndex(idx int) (name, shape string, sp int) {
	switch {
	case idx <= 3:
		return "Launchpad Warmup", "circle", 1
	case idx <= 5:
		return "Asteroid Hop", "circle", 1
	case idx <= 8:
		return "Nebula Push", "hexagon", 2
	default:
		return "Supernova Finale", "star", 3
	}
}

func (s *Service) getPrefsLocked(ctx context.Context, studentID string, grade int) (*studentPrefs, error) {
	if s.pool != nil && isUUID(studentID) {
		// The student_profiles row is authoritative for grade and is locked here so
		// a concurrent academic rollover cannot be overwritten by a stale principal
		// grade carried by an in-flight Daily Orbit request.
		authoritativeGrade, locked, err := s.lockAuthoritativeGradePG(ctx, studentID)
		if err != nil {
			return nil, err
		}
		if !locked {
			authoritativeGrade = grade
		}
		if authoritativeGrade < 1 || authoritativeGrade > 6 {
			authoritativeGrade = 1
		}
		pgPrefs, err := s.loadPrefsPG(ctx, studentID)
		if err != nil {
			return nil, err
		}
		if pgPrefs != nil {
			previousGrade := pgPrefs.grade
			pgPrefs.grade = authoritativeGrade
			if previousGrade != authoritativeGrade {
				if err := s.savePrefsPG(ctx, studentID, pgPrefs); err != nil {
					return nil, err
				}
			}
			return pgPrefs, nil
		}
		p := &studentPrefs{
			grade:           authoritativeGrade,
			tier:            TierElementary,
			activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"},
			totalSP:         12,
		}
		if err := s.savePrefsPG(ctx, studentID, p); err != nil {
			return nil, err
		}
		return p, nil
	}
	p, ok := s.prefs[studentID]
	if !ok {
		if grade < 1 || grade > 6 {
			grade = 1
		}
		p = &studentPrefs{
			grade:           grade,
			tier:            TierElementary,
			activeCurricula: []string{"SINGAPORE_MOE", "HOTS_WHEEL"},
			totalSP:         12,
		}
		s.prefs[studentID] = p
	}
	return p, nil
}

func deriveSlotSeed(studentID, localDate string, slotIdx int, tier Tier) int64 {
	h := fnv.New64a()
	_, _ = fmt.Fprintf(h, "%s|%s|%d|%s", studentID, localDate, slotIdx, tier)
	// Keep seed within IEEE-754 53-bit safe integer range for JSON round-tripping in JS clients.
	return int64(h.Sum64()&0x000fffffffffffff) + 1
}

// tierLevels returns the difficulty range of a tier.
func tierLevels(tier Tier) (minLevel, maxLevel int) {
	switch tier {
	case TierElementary:
		return 1, 3
	case TierIntermediate:
		return 2, 4
	case TierAdvanced:
		return 3, 5
	case TierMaster:
		return 4, 5
	}
	return 1, 5
}

// templatesForPrefs returns the grade's templates that belong to the active
// curricula, or all of the grade when none does.
func templatesForPrefs(prefs *studentPrefs) []mathengine.TemplateMeta {
	pool := mathengine.TemplatesForGrade(prefs.grade)
	if len(prefs.activeCurricula) == 0 {
		return pool
	}
	out := make([]mathengine.TemplateMeta, 0, len(pool))
	for _, t := range pool {
		if t.CurriculumCode == "" || slices.Contains(prefs.activeCurricula, t.CurriculumCode) ||
			slices.ContainsFunc(t.Curricula, func(c string) bool { return slices.Contains(prefs.activeCurricula, c) }) {
			out = append(out, t)
		}
	}
	if len(out) == 0 {
		return pool
	}
	return out
}

// derivePickSeed seeds the choice of skills. It covers everything the student
// can set, so switching a tier or curriculum back and forth on one day leads to
// the same questions again.
func derivePickSeed(studentID, localDate string, prefs *studentPrefs) int64 {
	curricula := slices.Clone(prefs.activeCurricula)
	slices.Sort(curricula)
	h := fnv.New64a()
	_, _ = fmt.Fprintf(h, "pick|%s|%s|%d|%s|%s", studentID, localDate, prefs.grade, prefs.tier, strings.Join(curricula, ","))
	return int64(h.Sum64() >> 1)
}

// pickForPendingSlots chooses a template for every pending slot from the
// student's current tier and curricula. Answered slots stay as they are and
// count as used, so their skills do not come up again that day.
func pickForPendingSlots(studentID string, prefs *studentPrefs, sess *internalSession, recent [][]string) error {
	fixed := make(map[int]string)
	for i, sl := range sess.slots {
		if sl.status != SlotPending {
			fixed[i] = sl.templateCode
		}
	}
	if len(fixed) == len(sess.slots) {
		return nil
	}
	minLevel, maxLevel := tierLevels(prefs.tier)
	pool := slices.DeleteFunc(templatesForPrefs(prefs), func(t mathengine.TemplateMeta) bool { return slices.Contains(sess.replaced, t.Code) })
	if len(pool) == 0 {
		return ErrNoEligibleQuestions
	}
	picked := mathengine.PickTemplates(pool, mathengine.PickRules{
		Count:    len(sess.slots),
		Seed:     derivePickSeed(studentID, sess.localDate, prefs),
		MinLevel: minLevel,
		MaxLevel: maxLevel,
		Recent:   recent,
		Fixed:    fixed,
		Priority: skillPriority(prefs.skills),
	})
	changed := map[int]bool{}
	for i, sl := range sess.slots {
		// A slot that keeps its template keeps its generator version too: the
		// student may have the question on screen already.
		if sl.status == SlotPending && picked[i].Code != sl.templateCode {
			sl.curated = nil
			sl.templateCode = picked[i].Code
			_, _, sl.rewardSP = stageForIndex(sl.index)
			sl.generatorVersion = mathengine.CurrentTemplateVersion(picked[i].Code)
			changed[i] = true
		}
	}
	avoidRepeatedQuestions(sess, changed)
	return nil
}

// avoidRepeatedQuestions gives a changed slot new numbers while it shows the
// same question as another slot. Two slots share a template only when the
// chosen curricula have fewer templates than the path has slots.
func avoidRepeatedQuestions(sess *internalSession, changed map[int]bool) {
	question := func(sl *internalSlot) string {
		prob, _ := mathengine.GenerateByCodeVersion(sl.templateCode, sl.generatorVersion, sl.seed, "en")
		raw, _ := json.Marshal([]any{prob.Question.Stem, prob.Question.Diagram, prob.Solution.CorrectAnswers})
		return sl.templateCode + string(raw)
	}
	sharing := map[string]int{}
	for _, sl := range sess.slots {
		sharing[sl.templateCode]++
	}
	shown := map[string]bool{}
	for i, sl := range sess.slots {
		if !changed[i] && sharing[sl.templateCode] > 1 {
			shown[question(sl)] = true
		}
	}
	for i, sl := range sess.slots {
		if !changed[i] || sharing[sl.templateCode] < 2 {
			continue
		}
		for try := 0; try < 20 && shown[question(sl)]; try++ {
			sl.seed += seedStep
		}
		shown[question(sl)] = true
	}
}

func (s *Service) getOrCreateSessionLocked(ctx context.Context, studentID string, prefs *studentPrefs, localDate string) (*internalSession, error) {
	key := studentID + ":" + localDate
	if s.pool != nil && isUUID(studentID) {
		pgSess, err := s.loadSessionPG(ctx, studentID, localDate)
		if err != nil {
			return nil, err
		}
		if pgSess != nil {
			pgSess.recent, err = s.recentTemplatesPG(ctx, studentID, localDate)
			if err != nil {
				return nil, err
			}
			return pgSess, nil
		}
		recent, err := s.recentTemplatesPG(ctx, studentID, localDate)
		if err != nil {
			return nil, err
		}
		if err := s.loadSkills(ctx, studentID, localDate, prefs); err != nil {
			return nil, err
		}
		sess, err := s.newSessionLocked(studentID, prefs, localDate, recent)
		if err != nil {
			return nil, err
		}
		sess.recent = recent
		skills := []string{}
		for _, m := range mathengine.TemplatesForGrade(prefs.grade) {
			for _, slot := range sess.slots {
				if m.Code == slot.templateCode {
					skills = append(skills, m.SkillCode)
					break
				}
			}
		}
		items, err := practicebank.Load(ctx, s.dbPG(), prefs.grade, skills)
		if err != nil {
			return nil, err
		}
		used := map[string]bool{}
		for _, slot := range sess.slots {
			if len(used) >= len(sess.slots)/2 {
				break
			}
			slot.curated = practicebank.Pick(items, slot.templateCode, slot.seed, used)
			if slot.curated != nil {
				used[slot.curated.Code] = true
			}
		}
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return nil, err
		}
		return sess, nil
	}
	if sess, ok := s.sessions[key]; ok {
		sess.recent = s.recentTemplatesMemory(studentID, localDate)
		return sess, nil
	}
	recent := s.recentTemplatesMemory(studentID, localDate)
	sess, err := s.newSessionLocked(studentID, prefs, localDate, recent)
	if err != nil {
		return nil, err
	}
	sess.recent = recent
	s.sessions[key] = sess
	return sess, nil
}

// recentTemplates returns the template codes of the student's last days before
// localDate, newest first.
func (s *Service) recentTemplates(ctx context.Context, studentID, localDate string) ([][]string, error) {
	if s.pool != nil && isUUID(studentID) {
		return s.recentTemplatesPG(ctx, studentID, localDate)
	}
	return s.recentTemplatesMemory(studentID, localDate), nil
}

func (s *Service) recentTemplatesMemory(studentID, localDate string) [][]string {
	var dates []string
	for key, sess := range s.sessions {
		if key == studentID+":"+sess.localDate && sess.localDate < localDate {
			dates = append(dates, sess.localDate)
		}
	}
	slices.Sort(dates)
	slices.Reverse(dates)
	recent := make([][]string, 0, recentDays)
	for _, date := range dates[:min(len(dates), recentDays)] {
		recent = append(recent, slotTemplates(s.sessions[studentID+":"+date].slots))
	}
	return recent
}

func slotTemplates(slots []*internalSlot) []string {
	codes := make([]string, len(slots))
	for i, sl := range slots {
		codes[i] = sl.templateCode
	}
	return codes
}

func (s *Service) newSessionLocked(studentID string, prefs *studentPrefs, localDate string, recent [][]string) (*internalSession, error) {
	sess := &internalSession{
		localDate: localDate,
		tier:      prefs.tier,
		slots:     make([]*internalSlot, 10),
	}
	for i := range sess.slots {
		idx := i + 1
		stage, shape, sp := stageForIndex(idx)
		sess.slots[i] = &internalSlot{
			index:     idx,
			stageName: stage,
			nodeShape: shape,
			rewardSP:  sp,
			seed:      deriveSlotSeed(studentID, localDate, idx, prefs.tier),
			status:    SlotPending,
		}
	}
	if err := pickForPendingSlots(studentID, prefs, sess, recent); err != nil {
		return nil, err
	}
	return sess, nil
}

func (s *Service) GetToday(ctx context.Context, studentID string, grade int, tz, locale string) (SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.DailyOrbitWindow)
	var view SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		var renderErr error
		view, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		return nil
	})
	return view, err
}

func (s *Service) SubmitAnswer(ctx context.Context, studentID string, grade int, tz, locale string, slotIndex int, submitted map[string]string, templateCode string, seed int64) (SlotView, SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.DailyOrbitWindow)
	if s.enforceOpen && !eval.IsOpen {
		return SlotView{}, SessionView{}, ErrOutsideOperatingHours
	}
	if slotIndex < 1 || slotIndex > 10 {
		return SlotView{}, SessionView{}, ErrInvalidSlot
	}

	var slotView SlotView
	var sessionView SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		slot := sess.slots[slotIndex-1]
		if slot.status != SlotPending {
			return ErrAlreadyAnswered
		}
		if templateCode == "" || seed == 0 || slot.questionCode() != templateCode || slot.seed != seed {
			return ErrQuestionReplaced
		}

		prob, _ := slot.curated.Problem(slot.templateCode, slot.generatorVersion, slot.seed, locale)
		if err := mathengine.ValidateSubmission(prob, submitted); err != nil {
			return err
		}
		gradeRes := mathengine.Grade(prob, submitted)
		if !gradeRes.IsCorrect && s.tx != nil {
			if err := mistakes.CaptureCurated(ctx, s.tx, studentID, "daily-orbit", sess.localDate, slot.index, slot.templateCode, slot.generatorVersion, slot.seed, slot.curated); err != nil {
				return err
			}
		}

		xpDelta := int64(1)
		if gradeRes.IsCorrect {
			xpDelta = 3
		}
		awardCompletionBonus := sess.completedCount+1 == 10 && !sess.completionBonusAward

		if s.ledger != nil {
			ledgerReqs := make([]economy.MutationRequest, 0, 3)
			if gradeRes.IsCorrect {
				ledgerReqs = append(ledgerReqs, economy.MutationRequest{
					StudentID:      studentID,
					Currency:       economy.CurrencySP,
					Delta:          int64(slot.rewardSP),
					SourceType:     "DAILY_ORBIT",
					SourceID:       fmt.Sprintf("%s:q%d", sess.localDate, slot.index),
					IdempotencyKey: fmt.Sprintf("daily_orbit:%s:%s:q%d:sp", sess.localDate, studentID, slot.index),
				})
			}
			ledgerReqs = append(ledgerReqs, economy.MutationRequest{
				StudentID:      studentID,
				Currency:       economy.CurrencyXP,
				Delta:          xpDelta,
				SourceType:     "DAILY_ORBIT",
				SourceID:       fmt.Sprintf("%s:q%d", sess.localDate, slot.index),
				IdempotencyKey: fmt.Sprintf("daily_orbit:%s:%s:q%d:xp", sess.localDate, studentID, slot.index),
			})
			if awardCompletionBonus {
				ledgerReqs = append(ledgerReqs, economy.MutationRequest{
					StudentID:      studentID,
					Currency:       economy.CurrencyAC,
					Delta:          CompletionBonusAC,
					SourceType:     "DAILY_ORBIT_BONUS",
					SourceID:       sess.localDate,
					IdempotencyKey: fmt.Sprintf("daily_orbit:%s:%s:bonus_ac", sess.localDate, studentID),
				})
			}
			if err := s.applyLedgerLocked(ctx, ledgerReqs); err != nil {
				return fmt.Errorf("award daily orbit rewards: %w", err)
			}
		}
		if awardCompletionBonus {
			sess.completionBonusAward = true
		}

		slot.submitted = submitted
		sess.completedCount++
		if gradeRes.IsCorrect {
			slot.status = SlotCorrect
			slot.earnedSP = slot.rewardSP
			sess.correctCount++
			sess.totalSPEarned += slot.rewardSP
			prefs.totalSP += int64(slot.rewardSP)
			if s.streakSvc != nil {
				var err error
				if s.tx != nil {
					_, err = s.streakSvc.RecordDailyOrbitProgressTx(ctx, s.tx, studentID, tz, now, sess.correctCount)
				} else {
					_, err = s.streakSvc.RecordDailyOrbitProgress(studentID, tz, now, sess.correctCount)
				}
				if err != nil {
					return fmt.Errorf("record streak progress: %w", err)
				}
			}
		} else {
			slot.status = SlotWrong
		}
		if s.attemptRec != nil && prob.Question.SkillCode != "" {
			attemptID := fmt.Sprintf("daily_orbit:%s:q%d", sess.localDate, slot.index)
			var err error
			if metaRec, ok := s.attemptRec.(metaSkillAttemptRecorder); ok {
				if s.tx != nil {
					err = metaRec.RecordSkillAttemptWithMetaTx(ctx, s.tx, studentID, attemptID, prob.Question.SkillCode, "DAILY_ORBIT", tz, gradeRes.IsCorrect)
				} else {
					err = metaRec.RecordSkillAttemptWithMeta(ctx, studentID, attemptID, prob.Question.SkillCode, "DAILY_ORBIT", tz, gradeRes.IsCorrect)
				}
			} else if txRec, ok := s.attemptRec.(txSkillAttemptRecorder); ok && s.tx != nil {
				err = txRec.RecordSkillAttemptTx(ctx, s.tx, studentID, attemptID, prob.Question.SkillCode, gradeRes.IsCorrect)
			} else {
				err = s.attemptRec.RecordSkillAttempt(ctx, studentID, attemptID, prob.Question.SkillCode, gradeRes.IsCorrect)
			}
			if err != nil {
				return fmt.Errorf("record skill attempt: %w", err)
			}
		}
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return fmt.Errorf("persist daily orbit session: %w", err)
		}
		if err := s.savePrefsPG(ctx, studentID, prefs); err != nil {
			return fmt.Errorf("persist daily orbit prefs: %w", err)
		}

		var renderErr error
		sessionView, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		slotView = sessionView.Slots[slotIndex-1]
		return nil
	})
	if err != nil {
		return SlotView{}, SessionView{}, err
	}
	return slotView, sessionView, nil
}

func (s *Service) applyLedgerLocked(ctx context.Context, reqs []economy.MutationRequest) error {
	if len(reqs) == 0 {
		return nil
	}
	if pgLedger, ok := s.ledger.(*economy.PGLedger); ok && s.tx != nil {
		_, err := pgLedger.ApplyBatchTx(ctx, s.tx, reqs)
		return err
	}
	_, err := s.ledger.ApplyBatch(ctx, reqs)
	return err
}

func (s *Service) withStudentTx(ctx context.Context, studentID string, fn func() error) error {
	if err := s.beginStudentPG(ctx, studentID); err != nil {
		return err
	}
	defer s.rollbackPG()
	if err := fn(); err != nil {
		return err
	}
	return s.commitPG(ctx)
}

func (s *Service) SkipSlot(ctx context.Context, studentID string, grade int, tz, locale string, slotIndex int) (SlotView, SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.DailyOrbitWindow)
	if s.enforceOpen && !eval.IsOpen {
		return SlotView{}, SessionView{}, ErrOutsideOperatingHours
	}
	if slotIndex < 1 || slotIndex > 10 {
		return SlotView{}, SessionView{}, ErrInvalidSlot
	}
	var slotView SlotView
	var sessionView SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		slot := sess.slots[slotIndex-1]
		if slot.status != SlotPending {
			return ErrAlreadyAnswered
		}

		if sess.completedCount+1 == 10 && !sess.completionBonusAward {
			if s.ledger != nil {
				if err := s.applyLedgerLocked(ctx, []economy.MutationRequest{{
					StudentID:      studentID,
					Currency:       economy.CurrencyAC,
					Delta:          CompletionBonusAC,
					SourceType:     "DAILY_ORBIT_BONUS",
					SourceID:       sess.localDate,
					IdempotencyKey: fmt.Sprintf("daily_orbit:%s:%s:bonus_ac", sess.localDate, studentID),
				}}); err != nil {
					return fmt.Errorf("award daily orbit bonus: %w", err)
				}
			}
			sess.completionBonusAward = true
		}
		slot.status = SlotSkipped
		slot.earnedSP = 0
		sess.completedCount++
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return fmt.Errorf("persist daily orbit session: %w", err)
		}

		var renderErr error
		sessionView, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		slotView = sessionView.Slots[slotIndex-1]
		return nil
	})
	if err != nil {
		return SlotView{}, SessionView{}, err
	}
	return slotView, sessionView, nil
}

// pickReplacement selects only unused templates that satisfy the requested relation.
func pickReplacement(studentID string, prefs *studentPrefs, sess *internalSession, pos int, mode string) (mathengine.TemplateMeta, bool) {
	var current mathengine.TemplateMeta
	used := map[string]bool{}
	for _, slot := range sess.slots {
		used[slot.templateCode] = true
	}
	for _, code := range sess.replaced {
		used[code] = true
	}
	for _, t := range mathengine.Registry() {
		if t.Code == sess.slots[pos].templateCode {
			current = t
			break
		}
	}
	if current.Code == "" {
		return mathengine.TemplateMeta{}, false
	}
	minLevel, maxLevel := tierLevels(prefs.tier)
	var candidates []mathengine.TemplateMeta
	nearest := 100
	for _, t := range templatesForPrefs(prefs) {
		if len(prefs.activeCurricula) > 0 && t.CurriculumCode != "" && !slices.Contains(prefs.activeCurricula, t.CurriculumCode) && !slices.ContainsFunc(t.Curricula, func(c string) bool { return slices.Contains(prefs.activeCurricula, c) }) {
			continue
		}
		if used[t.Code] {
			continue
		}
		distance := t.Difficulty - current.Difficulty
		switch mode {
		case "easier":
			if distance >= 0 || t.Difficulty < minLevel-1 || t.Difficulty > maxLevel {
				continue
			}
			distance = -distance
		case "harder":
			if distance <= 0 || t.Difficulty > maxLevel+1 || t.Difficulty < minLevel {
				continue
			}
		case "topic":
			if t.TopicCode == current.TopicCode || distance != 0 || t.Difficulty < minLevel || t.Difficulty > maxLevel {
				continue
			}
		default:
			return mathengine.TemplateMeta{}, false
		}
		if distance < nearest {
			candidates = nil
			nearest = distance
		}
		if distance == nearest {
			candidates = append(candidates, t)
		}
	}
	if len(candidates) == 0 {
		return mathengine.TemplateMeta{}, false
	}
	// Among equally close candidates, prefer a new skill and a less crowded topic,
	// then the skill least recently seen. Never relax the requested relation.
	skills := map[string]bool{}
	topics := map[string]int{}
	metas := map[string]mathengine.TemplateMeta{}
	for _, m := range mathengine.Registry() {
		metas[m.Code] = m
	}
	for i, sl := range sess.slots {
		if i != pos {
			m := metas[sl.templateCode]
			skills[m.SkillCode] = true
			topics[m.TopicCode]++
		}
	}
	bestSkill, bestTopic, bestAge := 2, 100, -1
	var preferred []mathengine.TemplateMeta
	for _, c := range candidates {
		repeated := 0
		if skills[c.SkillCode] {
			repeated = 1
		}
		topic := topics[c.TopicCode]
		age := len(sess.recent) + 1
		for day, codes := range sess.recent {
			found := false
			for _, code := range codes {
				if metas[code].SkillCode == c.SkillCode {
					found = true
					break
				}
			}
			if found {
				age = day
				break
			}
		}
		if repeated < bestSkill || (repeated == bestSkill && topic < bestTopic) || (repeated == bestSkill && topic == bestTopic && age > bestAge) {
			preferred = nil
			bestSkill, bestTopic, bestAge = repeated, topic, age
		}
		if repeated == bestSkill && topic == bestTopic && age == bestAge {
			preferred = append(preferred, c)
		}
	}
	candidates = preferred
	h := fnv.New64a()
	_, _ = fmt.Fprintf(h, "%s|%s|%d|%d|%s", studentID, sess.localDate, pos, sess.changeQuestionUsed, mode)
	return candidates[h.Sum64()%uint64(len(candidates))], true
}

func replacementReward(slot *internalSlot, difficulty int) int {
	_, _, stageReward := stageForIndex(slot.index)
	return min(stageReward, max(1, difficulty))
}

func replacementToken(sess *internalSession, slot *internalSlot, mode string, candidate mathengine.TemplateMeta) string {
	value := fmt.Sprintf("%s|%d|%s|%d|%d|%s|%s|%d", sess.localDate, slot.index, slot.templateCode, slot.seed, sess.changeQuestionUsed, mode, candidate.Code, replacementReward(slot, candidate.Difficulty))
	return fmt.Sprintf("%x", sha256.Sum256([]byte(value)))
}

func (s *Service) ChangeQuestion(ctx context.Context, studentID string, grade int, tz, locale string, slotIndex int, mode, previewToken string) (SlotView, SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.nowClock()
	eval := timewindow.Evaluate(now, tz, timewindow.DailyOrbitWindow)
	if s.enforceOpen && !eval.IsOpen {
		return SlotView{}, SessionView{}, ErrOutsideOperatingHours
	}
	if slotIndex < 1 || slotIndex > 10 {
		return SlotView{}, SessionView{}, ErrInvalidSlot
	}
	var slotView SlotView
	var sessionView SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		if sess.changeQuestionUsed >= MaxChangeQuestionsPerDay {
			return ErrChangeLimitReached
		}
		slot := sess.slots[slotIndex-1]
		if slot.status != SlotPending {
			return ErrAlreadyAnswered
		}

		picked, ok := pickReplacement(studentID, prefs, sess, slotIndex-1, mode)
		if !ok {
			return ErrNoReplacementAvailable
		}
		if previewToken == "" || previewToken != replacementToken(sess, slot, mode, picked) {
			return ErrQuestionReplaced
		}
		slot.curated = nil
		if picked.Code != slot.templateCode {
			sess.replaced = append(sess.replaced, slot.templateCode)
		}
		slot.templateCode = picked.Code
		slot.rewardSP = replacementReward(slot, picked.Difficulty)
		slot.generatorVersion = mathengine.CurrentTemplateVersion(picked.Code)
		slot.seed += seedStep
		avoidRepeatedQuestions(sess, map[int]bool{slotIndex - 1: true})
		sess.changeQuestionUsed++
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return fmt.Errorf("persist daily orbit session: %w", err)
		}

		var renderErr error
		sessionView, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		slotView = sessionView.Slots[slotIndex-1]
		return nil
	})
	if err != nil {
		return SlotView{}, SessionView{}, err
	}
	return slotView, sessionView, nil
}

func (s *Service) SetTier(ctx context.Context, studentID string, grade int, tz, locale string, tier Tier) (SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	eval := timewindow.Evaluate(s.nowClock(), tz, timewindow.DailyOrbitWindow)
	var view SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		reqSP, ok := TierUnlockSP[tier]
		if !ok || prefs.unlockedSP() < reqSP {
			return ErrTierLocked
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		// Choosing the tier that is already active leaves today's path alone.
		changed := sess.tier != tier || prefs.tier != tier
		if changed {
			recent, err := s.recentTemplates(ctx, studentID, sess.localDate)
			if err != nil {
				return err
			}
			updated := *prefs
			updated.tier = tier
			if err := s.loadSkills(ctx, studentID, sess.localDate, &updated); err != nil {
				return err
			}
			if err := pickForPendingSlots(studentID, &updated, sess, recent); err != nil {
				return err
			}
		}
		prefs.tier = tier
		sess.tier = tier
		if err := s.savePrefsPG(ctx, studentID, prefs); err != nil {
			return fmt.Errorf("persist daily orbit prefs: %w", err)
		}
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return fmt.Errorf("persist daily orbit session: %w", err)
		}
		var renderErr error
		view, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		return nil
	})
	return view, err
}

func sameCurricula(a, b []string) bool {
	a, b = slices.Clone(a), slices.Clone(b)
	slices.Sort(a)
	slices.Sort(b)
	return slices.Equal(slices.Compact(a), slices.Compact(b))
}

func (s *Service) SetCurricula(ctx context.Context, studentID string, grade int, tz, locale string, curricula []string) (SessionView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	valid := make([]string, 0, len(curricula))
	for _, c := range curricula {
		if validCurriculaSet[c] {
			valid = append(valid, c)
		}
	}
	if len(valid) == 0 {
		return SessionView{}, ErrInvalidCurricula
	}
	eval := timewindow.Evaluate(s.nowClock(), tz, timewindow.DailyOrbitWindow)
	var view SessionView
	err := s.withStudentTx(ctx, studentID, func() error {
		prefs, err := s.getPrefsLocked(ctx, studentID, grade)
		if err != nil {
			return err
		}
		sess, err := s.getOrCreateSessionLocked(ctx, studentID, prefs, eval.LocalDate)
		if err != nil {
			return err
		}
		changed := !sameCurricula(prefs.activeCurricula, valid)
		if changed {
			recent, err := s.recentTemplates(ctx, studentID, sess.localDate)
			if err != nil {
				return err
			}
			updated := *prefs
			updated.activeCurricula = valid
			if err := s.loadSkills(ctx, studentID, sess.localDate, &updated); err != nil {
				return err
			}
			if err := pickForPendingSlots(studentID, &updated, sess, recent); err != nil {
				return err
			}
		}
		prefs.activeCurricula = valid
		if err := s.savePrefsPG(ctx, studentID, prefs); err != nil {
			return fmt.Errorf("persist daily orbit prefs: %w", err)
		}
		if err := s.saveSessionPG(ctx, studentID, sess); err != nil {
			return fmt.Errorf("persist daily orbit session: %w", err)
		}
		var renderErr error
		view, renderErr = s.renderViewLocked(ctx, studentID, sess, prefs, eval, tz, locale)
		if renderErr != nil {
			return renderErr
		}
		return nil
	})
	return view, err
}

func (s *Service) todaySPBreakdownLocked(ctx context.Context, studentID, tz, localDate string, dailyOrbitSP int) (SPBreakdown, error) {
	var starDuels, sundayMeteor int
	loc := timewindow.LoadLocationSafe(tz)
	if s.pool != nil && isUUID(studentID) {
		sd, sm, err := s.loadTodaySPBreakdownPG(ctx, studentID, loc.String(), localDate)
		if err != nil {
			return SPBreakdown{}, fmt.Errorf("load today SP breakdown: %w", err)
		}
		starDuels = sd
		sundayMeteor = sm
	} else if mem, ok := s.ledger.(*economy.MemoryLedger); ok && mem != nil {
		if day, err := time.ParseInLocation("2006-01-02", localDate, loc); err == nil {
			sums := mem.SumSPBySource(studentID, day, day.AddDate(0, 0, 1))
			starDuels = int(sums["STAR_DUEL_WIN"] + sums["STAR_DUEL_DRAW"] + sums["STAR_DUEL_LOSS"] + sums["STAR_DUELS"])
			sundayMeteor = int(sums["SUNDAY_METEOR"])
		}
	}
	return SPBreakdown{
		DailyOrbit:   dailyOrbitSP,
		StarDuels:    starDuels,
		SundayMeteor: sundayMeteor,
		TotalToday:   dailyOrbitSP + starDuels + sundayMeteor,
	}, nil
}

func (s *Service) renderViewLocked(ctx context.Context, studentID string, sess *internalSession, prefs *studentPrefs, eval timewindow.Evaluation, tz, locale string) (SessionView, error) {
	unlocked := make([]Tier, 0, 4)
	for _, t := range []Tier{TierElementary, TierIntermediate, TierAdvanced, TierMaster} {
		if prefs.unlockedSP() >= TierUnlockSP[t] {
			unlocked = append(unlocked, t)
		}
	}

	slots := make([]SlotView, len(sess.slots))
	for i, sl := range sess.slots {
		prob, _ := sl.curated.Problem(sl.templateCode, sl.generatorVersion, sl.seed, locale)
		q := prob.Question
		q.StagedHints = orbitHints(q, locale)
		if lc := academy.LessonCodeForSkill(q.SkillCode); lc != "" {
			q.VideoTutorialID = lc
		}
		sv := SlotView{
			Index:           sl.index,
			StageName:       sl.stageName,
			NodeShape:       sl.nodeShape,
			RewardSP:        sl.rewardSP,
			Status:          sl.status,
			EarnedSP:        sl.earnedSP,
			Question:        q,
			SubmittedAnswer: sl.submitted,
		}
		if sl.status == SlotPending && sess.changeQuestionUsed < MaxChangeQuestionsPerDay {
			sv.ReplacementOptions = map[string]int{}
			sv.ReplacementTokens = map[string]string{}
			for _, mode := range []string{"easier", "harder", "topic"} {
				if candidate, ok := pickReplacement(studentID, prefs, sess, i, mode); ok {
					sv.ReplacementOptions[mode] = replacementReward(sl, candidate.Difficulty)
					sv.ReplacementTokens[mode] = replacementToken(sess, sl, mode, candidate)
				}
			}
		}
		// Never expose WorkedSolution while slot is still PENDING!
		if sl.status != SlotPending {
			sol := prob.Solution
			sv.WorkedSolution = &sol
		}
		slots[i] = sv
	}

	breakdown, err := s.todaySPBreakdownLocked(ctx, studentID, tz, sess.localDate, sess.totalSPEarned)
	if err != nil {
		return SessionView{}, err
	}
	isOpen := !s.enforceOpen || eval.IsOpen
	var nextOpenDate, nextOpenTime string
	if !isOpen {
		next := timewindow.NextOpenTime(eval.LocalTime, tz, timewindow.DailyOrbitWindow)
		nextOpenDate, nextOpenTime = next.Format("2006-01-02"), next.Format("15:04")
	}
	return SessionView{
		LocalDate:            sess.localDate,
		IsOpen:               isOpen,
		NextOpenDate:         nextOpenDate,
		NextOpenTime:         nextOpenTime,
		WindowNotice:         eval.Reason,
		Tier:                 sess.tier,
		PlacementAvailable:   canPlace(prefs, sess),
		UnlockedTiers:        unlocked,
		ActiveCurricula:      prefs.activeCurricula,
		ChangeQuestionUsed:   sess.changeQuestionUsed,
		ChangeQuestionLimit:  MaxChangeQuestionsPerDay,
		CorrectCount:         sess.correctCount,
		CompletedCount:       sess.completedCount,
		TotalSPEarned:        sess.totalSPEarned,
		CompletionBonusAward: sess.completionBonusAward,
		TodaySPBreakdown:     breakdown,
		Slots:                slots,
	}, nil
}

type Handler struct {
	svc     *Service
	authSvc *auth.Service
}

func NewHandler(svc *Service, authSvc *auth.Service) *Handler {
	return &Handler{svc: svc, authSvc: authSvc}
}

type CommonIn struct {
	CookieAccess  string `cookie:"pl_access"`
	Authorization string `header:"Authorization"`
	Locale        string `query:"locale" default:"en"`
	Grade         int    `query:"grade" default:"1"`
}

func (h *Handler) resolveUser(ctx context.Context, in CommonIn) (string, int, string, string, error) {
	locale := in.Locale
	if locale != "id" {
		locale = "en"
	}
	grade := in.Grade
	if grade < 1 || grade > 6 {
		grade = 1
	}
	tok := in.CookieAccess
	if tok == "" && len(in.Authorization) > 7 {
		tok = in.Authorization[7:]
	}
	if h.authSvc != nil {
		if tok != "" {
			p, err := h.authSvc.ResolvePrincipal(ctx, tok)
			if err != nil || p.Role != auth.RoleStudent {
				return "", 0, "", "", auth.ErrInvalidCredentials
			}
			g := p.Grade
			if g < 1 || g > 6 {
				g = grade
			}
			return p.ID, g, p.Timezone, locale, nil
		}
		return "", 0, "", "", auth.ErrInvalidCredentials
	}
	return "demo-pilot1", grade, "Asia/Jakarta", locale, nil
}

func (h *Handler) RegisterRoutes(_ chi.Router, api huma.API) {
	h.registerPlacement(api)
	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-today",
		Method:      http.MethodGet,
		Path:        "/api/v1/daily-orbit/today",
		Summary:     "Get today's 10-question Daily Orbit progression path",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, in *CommonIn) (*struct{ Body SessionView }, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, *in)
		if err != nil {
			return nil, huma.Error401Unauthorized("unauthenticated")
		}
		session, err := h.svc.GetToday(ctx, id, grade, tz, locale)
		if err != nil {
			return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
		}
		return &struct{ Body SessionView }{Body: session}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-submit",
		Method:      http.MethodPost,
		Path:        "/api/v1/daily-orbit/submit",
		Summary:     "Submit a single-attempt answer for a Daily Orbit slot",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			SlotIndex    int               `json:"slotIndex" minimum:"1" maximum:"10"`
			Answers      map[string]string `json:"answers"`
			TemplateCode string            `json:"templateCode,omitempty"`
			Seed         int64             `json:"seed,omitempty"`
		}
	}) (*struct {
		Body struct {
			Slot    SlotView    `json:"slot"`
			Session SessionView `json:"session"`
		}
	}, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, in.CommonIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		slot, sess, err := h.svc.SubmitAnswer(ctx, id, grade, tz, locale, in.Body.SlotIndex, in.Body.Answers, in.Body.TemplateCode, in.Body.Seed)
		if err != nil {
			switch {
			case errors.Is(err, ErrAlreadyAnswered), errors.Is(err, ErrQuestionReplaced):
				return nil, huma.Error409Conflict(err.Error())
			case errors.Is(err, ErrOutsideOperatingHours):
				return nil, huma.Error403Forbidden(err.Error())
			case errors.Is(err, ErrInvalidSlot), errors.Is(err, mathengine.ErrBlankAnswer):
				return nil, huma.Error400BadRequest(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
			}
		}
		out := &struct {
			Body struct {
				Slot    SlotView    `json:"slot"`
				Session SessionView `json:"session"`
			}
		}{}
		out.Body.Slot = slot
		out.Body.Session = sess
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-skip",
		Method:      http.MethodPost,
		Path:        "/api/v1/daily-orbit/skip",
		Summary:     "Skip a Daily Orbit question (0 SP) and reveal its worked solution",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			SlotIndex int `json:"slotIndex" minimum:"1" maximum:"10"`
		}
	}) (*struct {
		Body struct {
			Slot    SlotView    `json:"slot"`
			Session SessionView `json:"session"`
		}
	}, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, in.CommonIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		slot, sess, err := h.svc.SkipSlot(ctx, id, grade, tz, locale, in.Body.SlotIndex)
		if err != nil {
			if errors.Is(err, ErrAlreadyAnswered) {
				return nil, huma.Error409Conflict(err.Error())
			}
			if errors.Is(err, ErrInvalidSlot) || errors.Is(err, ErrOutsideOperatingHours) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
		}
		out := &struct {
			Body struct {
				Slot    SlotView    `json:"slot"`
				Session SessionView `json:"session"`
			}
		}{}
		out.Body.Slot = slot
		out.Body.Session = sess
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-change-question",
		Method:      http.MethodPost,
		Path:        "/api/v1/daily-orbit/change-question",
		Summary:     "Replace a pending Daily Orbit question (max 3 edits/day)",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			SlotIndex    int    `json:"slotIndex" minimum:"1" maximum:"10"`
			Mode         string `json:"mode" enum:"easier,harder,topic"`
			PreviewToken string `json:"previewToken" minLength:"1"`
		}
	}) (*struct {
		Body struct {
			Slot    SlotView    `json:"slot"`
			Session SessionView `json:"session"`
		}
	}, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, in.CommonIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		slot, sess, err := h.svc.ChangeQuestion(ctx, id, grade, tz, locale, in.Body.SlotIndex, in.Body.Mode, in.Body.PreviewToken)
		if err != nil {
			switch err {
			case ErrQuestionReplaced:
				return nil, huma.Error409Conflict(err.Error())
			case ErrOutsideOperatingHours, ErrInvalidSlot, ErrChangeLimitReached, ErrAlreadyAnswered, ErrNoReplacementAvailable:
				return nil, huma.Error400BadRequest(err.Error())
			default:
				return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
			}
		}
		out := &struct {
			Body struct {
				Slot    SlotView    `json:"slot"`
				Session SessionView `json:"session"`
			}
		}{}
		out.Body.Slot = slot
		out.Body.Session = sess
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-set-tier",
		Method:      http.MethodPatch,
		Path:        "/api/v1/daily-orbit/tier",
		Summary:     "Switch unlocked Daily Orbit difficulty tier",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			Tier Tier `json:"tier" enum:"ELEMENTARY,INTERMEDIATE,ADVANCED,MASTER"`
		}
	}) (*struct{ Body SessionView }, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, in.CommonIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		sess, err := h.svc.SetTier(ctx, id, grade, tz, locale, in.Body.Tier)
		if err != nil {
			if errors.Is(err, ErrTierLocked) {
				return nil, huma.Error403Forbidden(err.Error())
			}
			if errors.Is(err, ErrNoEligibleQuestions) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
		}
		return &struct{ Body SessionView }{Body: sess}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "daily-orbit-set-curricula",
		Method:      http.MethodPatch,
		Path:        "/api/v1/daily-orbit/curricula",
		Summary:     "Update active Daily Orbit curriculum pools",
		Tags:        []string{"DailyOrbit"},
		Security:    []map[string][]string{{"accessCookie": {}}, {"bearerAuth": {}}},
	}, func(ctx context.Context, in *struct {
		CommonIn
		Body struct {
			Curricula []string `json:"curricula" minItems:"1"`
		}
	}) (*struct{ Body SessionView }, error) {
		id, grade, tz, locale, err := h.resolveUser(ctx, in.CommonIn)
		if err != nil {
			return nil, huma.Error401Unauthorized("authentication required")
		}
		sess, err := h.svc.SetCurricula(ctx, id, grade, tz, locale, in.Body.Curricula)
		if err != nil {
			if errors.Is(err, ErrInvalidCurricula) || errors.Is(err, ErrNoEligibleQuestions) {
				return nil, huma.Error400BadRequest(err.Error())
			}
			return nil, huma.Error503ServiceUnavailable("daily orbit unavailable")
		}
		return &struct{ Body SessionView }{Body: sess}, nil
	})
}
